import {createLocalGpuApi} from './local-gpu-transport.mjs';
import {localOpenAiEndpoint} from './local-endpoint.mjs';
import {registerAutomaticCompaction} from './automatic-local-compaction.mjs';
import {registerAutomaticWorkerCatalog} from './models.mjs';

function modelEndpoint(model) {
 return model?.api==='openai-completions'?localOpenAiEndpoint(model.baseUrl):null;
}

const nativeRoutes=new WeakMap();
export function automaticLocalWorkerConfig(ctx,provider,modelId) {
 return nativeRoutes.get(ctx.llm)?.(provider,modelId);
}

function localLimits(model,profile) {
 const configured=profile.configuredMaxTokens?.has(model.id);
 const contextWindow=model.contextWindow===1000000&&!profile.defaultContextWindow&&!configured?32768:model.contextWindow;
 const maxTokens=model.maxTokens===128000&&!profile.defaultMaxTokens&&!configured?2048:model.maxTokens;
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
 function restore(adapter,state){
  adapter.current=state.original;
  adapter.modelInfo=state.originalInfo;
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
   const original=adapter.current,originalInfo=adapter.modelInfo;
   const snapshots=new WeakSet(),transports=new Map();
   adapter.current=function(){
    const value=original.call(this);
    const models=value.models;
    if(snapshots.has(models))return value;
    snapshots.add(models);
    for(const profile of value.profiles.values()){
     const provider=profile.piProvider;
     if(!provider||provider.auth?.oauth||!models.getModels(provider.id).some(modelEndpoint))continue;
     models.setProvider({...provider,streamSimple(model,context,streamOptions){
      const baseURL=modelEndpoint(model);
      if(!baseURL)return provider.streamSimple(model,context,streamOptions);
      const key=JSON.stringify([model.provider,baseURL]);
      if(!transports.has(key))transports.set(key,createLocalGpuApi({
       streamSimple:provider.streamSimple.bind(provider),
      },{...options,allowAnonymous:true}));
      return transports.get(key).streamSimple({...model,...localLimits(model,profile)},context,streamOptions);
     }});
    }
    return value;
   };
   adapter.modelInfo=function(snapshot,provider,model){
    const info=originalInfo.call(this,snapshot,provider,model);
    const descriptor=snapshot.models.getModel(provider,model),profile=snapshot.profiles.get(provider);
    if(!modelEndpoint(descriptor)||profile?.piProvider?.auth?.oauth)return info;
    const limits=localLimits(descriptor,profile);
    return {...info,context:{...info.context,contextWindow:limits.contextWindow},defaultMaxTokens:info.defaultMaxTokens??limits.maxTokens,
     reasoning:info.reasoning??{efforts:[{id:'off',name:'Off'}],defaultEffort:'off'}};

   };
   decorated.set(adapter,{original,originalInfo,transports});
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
  for(const [adapter,state] of decorated)restore(adapter,state);
  decorated.clear();
 });
 return isLocal;
}
