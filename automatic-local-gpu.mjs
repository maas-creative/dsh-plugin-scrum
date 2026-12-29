import {createLocalGpuApi,localGpuCapacity} from './local-gpu-transport.mjs';
import {localOpenAiEndpoint} from './local-endpoint.mjs';
import {registerAutomaticCompaction} from './automatic-local-compaction.mjs';
import {registerAutomaticWorkerCatalog} from './models.mjs';

function modelEndpoint(model) {
 return model?.api==='openai-completions'?localOpenAiEndpoint(model.baseUrl):null;
}

const nativeRoutes=new WeakMap(),localContextWindows=new WeakMap();
export function automaticLocalWorkerConfig(ctx,provider,modelId) {
 return nativeRoutes.get(ctx.llm)?.(provider,modelId);
}
export function automaticLocalContextWindow(ctx,provider,modelId) {
 return localContextWindows.get(ctx?.llm)?.(provider,modelId);
}

function localLimits(model,profile) {
 // DSH populates the profile defaults even for a registration containing just an ID.
 const defaultWindow=(profile.defaultContextWindow??1000000)===1000000;
 const defaultOutput=(profile.defaultMaxTokens??128000)===128000;
 const contextWindow=model.contextWindow===1000000&&defaultWindow&&!profile.modelOverrides?.[model.id]?.contextWindow?32768:model.contextWindow;
 const maxTokens=model.maxTokens===128000&&defaultOutput&&!profile.configuredMaxTokens?.has(model.id)?2048:model.maxTokens;
 return {contextWindow,maxTokens:Math.min(maxTokens,contextWindow-1)};
}

export function registerAutomaticLocalGpu(ctx,options={}) {
 if(options===false||!(ctx.llm?.adapters instanceof Map))return;
 const llm=ctx.llm,decorated=new Map();
 const allModels=provider=>{
  if(typeof provider!=='string')return [];
  const adapter=llm.adapters.get(provider)?.adapter;
  if(!decorated.has(adapter))return [];
  const snapshot=adapter.current();
  return snapshot.profiles.get(provider)?.piProvider?.auth?.oauth?[]:snapshot.models.getModels(provider).filter(model=>modelEndpoint(model)&&!adapter.alternateRoute?.(provider,model.id));
 };
 const isLocal=(provider,model)=>allModels(provider).some(entry=>!model||entry.id===model);
 // Inspect only the selected endpoint. Never expose the adapter, URL or credentials.
 isLocal.inspect=(provider,model,sessionId)=>{
  const models=allModels(provider);
  const selected=models.find(entry=>entry.id===model);
  if(!selected)return null;
  const key=JSON.stringify([provider,modelEndpoint(selected)]);
  const transport=decorated.get(llm.adapters.get(provider).adapter)?.transports.get(key);
  return {modelCount:models.length,metrics:transport?.metrics()??{capacity:localGpuCapacity(options)},
   lastToolCount:transport?.lastToolCount(sessionId,model)??null};
 };
 const removeCatalog=registerAutomaticWorkerCatalog(allModels);
 nativeRoutes.set(llm,(provider,id)=>{
  const model=allModels(provider).find(entry=>entry.id===id);
  if(!model)return null;
  const profile=llm.adapters.get(provider).adapter.current().profiles.get(provider);
  return {baseURL:modelEndpoint(model),apiKeyEnv:profile.apiKeyEnv,headers:profile.headers,models:[{
   id:model.id,input:model.input,compat:model.compat,reasoning:model.reasoning,thinkingLevelMap:model.thinkingLevelMap,
   ...localLimits(model,profile),
  }]};
 });
 const contextWindow=(provider,id)=>{
  const model=allModels(provider).find(entry=>entry.id===id);
  if(!model)return undefined;
  const profile=llm.adapters.get(provider).adapter.current().profiles.get(provider);
  return localLimits(model,profile).contextWindow;
 };
 localContextWindows.set(llm,contextWindow);
 function restore(adapter,state){
  // PiAiAdapter memoizes its model registry until the profile set changes.
  for(const [id,{wrapped,previous}] of state.providers){
   if(state.registry.getProvider?.(id)===wrapped)state.registry.setProvider(previous);
  }
  if(adapter.current===state.current)adapter.current=state.original;
  if(adapter.modelInfo===state.modelInfo)adapter.modelInfo=state.originalInfo;
  if(state.prepareCall&&adapter.prepareCall===state.prepareCall)adapter.prepareCall=state.originalPrepareCall;
 }
 function reconcile(){
  const desired=new Set();
  for(const {adapter} of llm.adapters.values()){
   if(typeof adapter?.current!=='function'||typeof adapter?.config?.profiles!=='function')continue;
   const snapshot=adapter.current();
   if(!snapshot?.models?.setProvider||!snapshot.profiles)continue;
   if([...snapshot.profiles.keys()].some(provider=>options.manualProviders?.includes(provider)))continue;
   const eligible=[...snapshot.profiles].some(([provider,profile])=>
    !profile.piProvider?.auth?.oauth&&snapshot.models.getModels(provider).some(modelEndpoint));
   if(!eligible)continue;
   desired.add(adapter);
   if(decorated.has(adapter))continue;
   const original=adapter.current,originalInfo=adapter.modelInfo,originalPrepareCall=adapter.prepareCall;
   const transports=new Map();
   const state={original,originalInfo,originalPrepareCall,transports,providers:new Map()};
   state.current=function(){
    const value=original.call(this);
    const models=value.models;
    if(state.registry===models)return value;
    state.registry=models;
    state.providers.clear();
    for(const profile of value.profiles.values()){
     const provider=profile.piProvider;
     if(!provider||provider.auth?.oauth||!models.getModels(provider.id).some(modelEndpoint))continue;
     const previous=models.getProvider?.(provider.id)??provider;
     const wrapped={...previous,streamSimple(model,context,streamOptions){
      const baseURL=modelEndpoint(model);
      if(!baseURL)return previous.streamSimple(model,context,streamOptions);
      const key=JSON.stringify([model.provider,baseURL]);
      if(!transports.has(key))transports.set(key,createLocalGpuApi({
       streamSimple:previous.streamSimple.bind(previous),
      },{...options,allowAnonymous:true}));
      return transports.get(key).streamSimple({...model,...localLimits(model,profile)},context,streamOptions);
     }};
     models.setProvider(wrapped);
     state.providers.set(provider.id,{previous,wrapped});
    }
    return value;
   };
   state.modelInfo=function(snapshot,provider,model){
    const info=originalInfo.call(this,snapshot,provider,model);
    const descriptor=snapshot.models.getModel(provider,model),profile=snapshot.profiles.get(provider);
    if(!modelEndpoint(descriptor)||profile?.piProvider?.auth?.oauth)return info;
    const limits=localLimits(descriptor,profile);
    return {...info,context:{...info.context,contextWindow:limits.contextWindow},defaultMaxTokens:Math.min(info.defaultMaxTokens??limits.maxTokens,limits.maxTokens),
     reasoning:info.reasoning??{efforts:[{id:'off',name:'Off'}],defaultEffort:'off'}};

   };
   adapter.current=state.current;
   adapter.modelInfo=state.modelInfo;
   // DSH rc.3 resolves prepared calls directly from its descriptor and skips
   // modelInfo, so apply the same local limits and reasoning fallback there.
   if(typeof originalPrepareCall==='function')state.prepareCall=async function(provider,model,signal){
    const prepared=await originalPrepareCall.call(this,provider,model,signal),info=prepared?.model;
    if(!info||typeof info!=='object')return prepared;
    const snapshot=this.current?.();
    const descriptor=snapshot?.models?.getModel?.(provider,model),profile=snapshot?.profiles?.get(provider);
    if(!modelEndpoint(descriptor)||profile?.piProvider?.auth?.oauth)return prepared;
    const limits=localLimits(descriptor,profile);
    return {...prepared,model:{...info,context:{...info.context,contextWindow:limits.contextWindow},
     defaultMaxTokens:Math.min(info.defaultMaxTokens??limits.maxTokens,limits.maxTokens),
     reasoning:info.reasoning??{efforts:[{id:'off',name:'Off'}],defaultEffort:'off'}}};
   };
   if(state.prepareCall)adapter.prepareCall=state.prepareCall;
   decorated.set(adapter,state);
  }
  for(const [adapter,state] of decorated)if(!desired.has(adapter)){
   restore(adapter,state);
   decorated.delete(adapter);
  }
 }
 reconcile();
 ctx.on('llm/adapters-updated',reconcile);
 ctx.on('llm-pi-ai/request-headers',(request,headers,next)=>{
  const result=next();
  if(request.purpose==='session-title'&&localOpenAiEndpoint(request.baseURL)&&isLocal(request.provider,request.model)){
   result.set('x-scrum-internal-purpose','session-title');
  }
  return result;
 });
 if(options.compaction!==false)registerAutomaticCompaction(ctx,isLocal);
 ctx.commands?.register({
  name:'scrum-auto-local-metrics',
  description:'Show optimization counters for standard local OpenAI providers.',
  handler:()=>({kind:'success',text:JSON.stringify([...decorated.values()].flatMap(({transports})=>
   [...transports.entries()].map(([key,api])=>({provider:JSON.parse(key)[0],...api.metrics()}))))}),
 });
 ctx.effect?.(()=>()=>{
  removeCatalog();
  nativeRoutes.delete(llm);
  if(localContextWindows.get(llm)===contextWindow)localContextWindows.delete(llm);
  for(const [adapter,state] of decorated)restore(adapter,state);
  decorated.clear();
 });
 return isLocal;
}
