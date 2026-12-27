import {categories} from './categories.mjs';
import {roles,localGpuPresetForRole} from './roles.mjs';
export const defaultModel={provider:'openai-codex',model:'gpt-6.1-sol',reasoningEffort:'low'};
const LOCAL_PROVIDER_PATTERN=/^(?:local(?:-|$)|smalltide(?:-|$)|gb10(?:-|$)|spark(?:-|$)|ollama(?:-|$)|vllm(?:-|$)|sglang(?:-|$)|llama(?:-|$)|mlx(?:-|$)|lmstudio(?:-|$)|openai-compatible(?:-|$))/i;
export function isLocalGpuProvider(provider){return typeof provider==='string'&&LOCAL_PROVIDER_PATTERN.test(provider.trim());}
export function parseModelSpec(value,fallbackProvider){
 if(!value)return null;
 if(typeof value==='string'){
  const trimmed=value.trim();if(!trimmed)return null;
  const slash=trimmed.indexOf('/');
  if(slash>0&&slash<trimmed.length-1)return {provider:trimmed.slice(0,slash).trim(),model:trimmed.slice(slash+1).trim()};
  return fallbackProvider?{provider:fallbackProvider,model:trimmed}:{model:trimmed};
 }
 if(typeof value==='object'&&!Array.isArray(value)){
  const provider=typeof value.provider==='string'&&value.provider.trim()?value.provider.trim():fallbackProvider;
  const modelId=typeof value.model==='string'&&value.model.trim()?value.model.trim():typeof value.id==='string'&&value.id.trim()?value.id.trim():undefined;
  const reasoningEffort=typeof value.reasoningEffort==='string'&&value.reasoningEffort.trim()?value.reasoningEffort.trim():typeof value.reasoning_effort==='string'&&value.reasoning_effort.trim()?value.reasoning_effort.trim():undefined;
  if(!modelId&&!provider)return null;
  return {...(provider?{provider}:{}),...(modelId?{model:modelId}:{}),...(reasoningEffort!==undefined?{reasoningEffort}:{})};
 }
 return null;
}
export function normalizeReasoningEfforts(modelEntry){
 const raw=modelEntry?.reasoningEfforts??modelEntry?.reasoning?.efforts;
 if(Array.isArray(raw)){
  const list=raw.map(item=>typeof item==='string'?item:typeof item?.id==='string'?item.id:null).filter(Boolean);
  return list.length?list:null;
 }
 if(raw&&typeof raw==='object'){
  const list=Object.keys(raw).filter(Boolean);
  return list.length?list:null;
 }
 return null;
}
export function resolveEnvDefaultModel(env=process.env){
 if(!env||typeof env!=='object')return null;
 if(typeof env.DSH_MODEL==='string'&&env.DSH_MODEL.trim()){
  try{
   const parsed=JSON.parse(env.DSH_MODEL);
   const spec=parseModelSpec(parsed);
   if(spec?.model)return {provider:spec.provider||env.SCRUM_DEFAULT_PROVIDER||defaultModel.provider,model:spec.model,reasoningEffort:spec.reasoningEffort??env.SCRUM_DEFAULT_REASONING_EFFORT??(isLocalGpuProvider(spec.provider||env.SCRUM_DEFAULT_PROVIDER)?'off':defaultModel.reasoningEffort)};
  }catch{
   const spec=parseModelSpec(env.DSH_MODEL,env.SCRUM_DEFAULT_PROVIDER);
   if(spec?.model)return {provider:spec.provider||defaultModel.provider,model:spec.model,reasoningEffort:env.SCRUM_DEFAULT_REASONING_EFFORT??(isLocalGpuProvider(spec.provider)?'off':defaultModel.reasoningEffort)};
  }
 }
 const rawModel=env.SCRUM_DEFAULT_MODEL||env.SCRUM_MODEL;
 const rawProvider=env.SCRUM_DEFAULT_PROVIDER;
 const rawEffort=env.SCRUM_DEFAULT_REASONING_EFFORT;
 if(rawModel||rawProvider){
  const spec=parseModelSpec(rawModel,rawProvider);
  if(spec?.model||rawProvider){
   const provider=spec?.provider||rawProvider||defaultModel.provider;
   const model=spec?.model||defaultModel.model;
   const effort=rawEffort??spec?.reasoningEffort??(isLocalGpuProvider(provider)?'off':defaultModel.reasoningEffort);
   return {provider,model,reasoningEffort:effort};
  }
 }
 return null;
}
export function routeFromAgent(agent){
 if(!agent)return null;
 const selected=agent.model?.current?.()||agent.session?.requestHeader?.()?.config||agent.options;
 if(!selected||typeof selected!=='object')return null;
 const provider=typeof selected.provider==='string'&&selected.provider.trim()?selected.provider.trim():undefined;
 const model=typeof selected.model==='string'&&selected.model.trim()?selected.model.trim():undefined;
 if(!provider&&!model)return null;
 const reasoningEffort=typeof selected.reasoningEffort==='string'&&selected.reasoningEffort.trim()?selected.reasoningEffort.trim():undefined;
 return {...(provider?{provider}:{}),...(model?{model}:{}),...(reasoningEffort!==undefined?{reasoningEffort}:{})};
}
export function resolveDefaultModel({settings,config,env=process.env,parentAgent,role,category,taskId,model,provider,reasoningEffort}={}){
 const envRoute=resolveEnvDefaultModel(env);
 const agentRoute=routeFromAgent(parentAgent);
 const settingsRoute=settings?(settings.tasks?.[taskId]||(role==='main'?settings.main:settings.roles?.[role])||settings.categories?.[category]||settings.default||null):null;
 const configRaw=config?.agents?.[role]?.model||config?.categories?.[category]?.model||config?.local_gpu?.default_model||config?.default_model;
 const configRoute=parseModelSpec(configRaw,config?.local_gpu?.default_provider||config?.default_provider);
 const explicit=parseModelSpec(model,provider);
 const base=explicit||settingsRoute||configRoute||envRoute||agentRoute||defaultModel;
 const resolvedProvider=provider||explicit?.provider||base.provider||settingsRoute?.provider||configRoute?.provider||envRoute?.provider||agentRoute?.provider||defaultModel.provider;
 const resolvedModel=explicit?.model||base.model||settingsRoute?.model||configRoute?.model||envRoute?.model||agentRoute?.model||defaultModel.model;
 const resolvedEffort=reasoningEffort??explicit?.reasoningEffort??base.reasoningEffort??(resolvedModel===defaultModel.model&&resolvedProvider===defaultModel.provider?defaultModel.reasoningEffort:(env?.SCRUM_DEFAULT_REASONING_EFFORT||(isLocalGpuProvider(resolvedProvider)||isAutomaticLocalGpuProvider(resolvedProvider,resolvedModel)?'off':defaultModel.reasoningEffort)));
 return {provider:resolvedProvider,model:resolvedModel,reasoningEffort:resolvedEffort};
}
export function isCustomModelAllowed({candidate,settings,catalog,config,env=process.env,parentAgent}={}){
 const parsed=parseModelSpec(candidate);
 if(!parsed?.model)return false;
 if(['1','true'].includes(String(env?.SCRUM_ALLOW_CUSTOM_MODELS||'').toLowerCase())||config?.allow_custom_models===true)return true;
 const match=entry=>{
  if(!entry)return false;
  const spec=parseModelSpec(entry);
  if(!spec?.model)return false;
  if(parsed.provider&&spec.provider&&parsed.provider!==spec.provider)return false;
  return spec.model===parsed.model;
 };
 const resolved=resolveDefaultModel({settings,config,env,parentAgent});
 if(match(resolved))return true;
 if(match(routeFromAgent(parentAgent)))return true;
 const parent=routeFromAgent(parentAgent);
 if(parent?.provider&&(!parsed.provider||parsed.provider===parent.provider)&&isAutomaticLocalGpuProvider(parent.provider,parent.model)&&isAutomaticLocalGpuProvider(parent.provider,parsed.model))return true;
 for(const key of ['muse','qwen','edama','flash'])if(match(localPresetRoute(key,env)))return true;
 if(settings&&typeof settings==='object'){
  for(const entry of [settings.default,settings.main,...Object.values(settings.roles||{}),...Object.values(settings.categories||{}),...Object.values(settings.tasks||{}),...(settings.fallbacks?.default||[]),...(settings.fallbacks?.main||[]),...Object.values(settings.fallbacks?.roles||{}).flat(),...Object.values(settings.fallbacks?.categories||{}).flat(),...Object.values(settings.fallbacks?.tasks||{}).flat()]){
   if(match(entry))return true;
  }
 }
 if(Array.isArray(catalog)){
  for(const p of catalog){
   if(parsed.provider&&p?.provider!==parsed.provider)continue;
   if(Array.isArray(p?.models)&&p.models.some(m=>m?.id===parsed.model))return true;
  }
 }
 return false;
}
// Task overrides take priority over role overrides and the shared default.
export function selectModel(settings={},role='executor',taskId,category,options={}){
 const configured=settings.tasks?.[taskId]||(role==='main'?settings.main:settings.roles?.[role])||settings.categories?.[category]||settings.default;
 const env=options.env??process.env;
 if(configured)return configured;
 if(options.parentAgent||env.SCRUM_LOCAL_GPU_ROUTES||env.SCRUM_ROLE_MODELS)return resolveWorkerRoute({role,taskId,category,env,parentAgent:options.parentAgent});
 return resolveEnvDefaultModel(env)||defaultModel;
}
export function fallbackModels(settings={},role,taskId,category,{env=process.env}={}){
 const configured=settings.fallbacks?.tasks?.[taskId]||(role==='main'?settings.fallbacks?.main:settings.fallbacks?.roles?.[role])||settings.fallbacks?.categories?.[category]||settings.fallbacks?.default;
 if(configured)return configured;
 const primary=resolveWorkerRoute({settings,role,taskId,category,env}),flash=localPresetRoute('flash',env);
 return flash&&isLocalGpuProvider(primary.provider)&&!(primary.provider===flash.provider&&primary.model===flash.model)?[flash]:[];
}
export function mayRetryModel(operation){const error=operation.error||'';return !operation.toolStarted&&!operation.toolEvidence?.length&&!/401|403|authenticat|permission|api.?key|unauthori[sz]ed|forbidden/i.test(error)&&/429|503|rate.?limit|overloaded|model.*(unavailable|not found)|provider.*unavailable|ECONNREFUSED|ECONNRESET|ENETUNREACH|ETIMEDOUT|fetch failed/i.test(error);}
export function saveModel(store,body,catalog){
 const role=body.role||'',category=body.category||'',target=body.taskId||'';
 const main=role==='main';
 if(role&&!main&&!roles[role])throw Error('担当役割がありません');
 if(category&&!categories[category]&&!store.setting('scrumCategories',{})[category])throw Error('担当カテゴリがありません');
 if([role,category,target].filter(Boolean).length>1)throw Error('割り当て先は一つだけ指定してください');
 if(target&&!store.get('SELECT id FROM tasks WHERE id=?',target))throw Error('タスクがありません');
 // Saving one role must leave automatic selection active for the other roles.
 const settings=store.setting('workerModels',{}),group=target?'tasks':(!main&&role)?'roles':category?'categories':null,key=target||role||category;
 if(group)settings[group]||={};
 if(body.reset===true){
  const field=main?'main':'default';
  if(group){delete settings[group][key];if(settings.fallbacks?.[group])delete settings.fallbacks[group][key]}
  else{delete settings[field];if(settings.fallbacks)delete settings.fallbacks[field]}
  store.set('workerModels',settings);
  return settings;
 }
 const valid=m=>m&&catalog.some(p=>p.provider===m.provider&&p.models.some(x=>{
  if(x.id!==m.model)return false;
  const efforts=normalizeReasoningEfforts(x);
  if(!efforts)return m.reasoningEffort===undefined||m.reasoningEffort==='low'||m.reasoningEffort==='off';
  return efforts.includes(m.reasoningEffort);
 }));
 if(!valid(body.model))throw Error('利用可能なモデルと対応する推論強度を選択してください');
 if(body.fallbacks!==undefined){
  if(!Array.isArray(body.fallbacks)||body.fallbacks.some(m=>!valid(m)))throw Error('利用可能な代替モデルを指定してください');
  settings.fallbacks||={};const chain=body.fallbacks.map(m=>({provider:m.provider,model:m.model,reasoningEffort:m.reasoningEffort}));
  if(group){settings.fallbacks[group]||={};settings.fallbacks[group][key]=chain}else settings.fallbacks[main?'main':'default']=chain;
 }
 const selected={provider:body.model.provider,model:body.model.model,reasoningEffort:body.model.reasoningEffort};
 if(group)settings[group][key]=selected;else settings[main?'main':'default']=selected;store.set('workerModels',settings);return settings;
}

function localPresetRoute(key,env) {
 if(!env?.SCRUM_LOCAL_GPU_ROUTES)return null;
 const route=parseModelSpec(JSON.parse(env.SCRUM_LOCAL_GPU_ROUTES)?.[key]);
 if(!route?.model||!isLocalGpuProvider(route.provider))return null;
 return {...route,reasoningEffort:route.reasoningEffort??'off'};
}

const automaticCatalogs=new Set();
export const isAutomaticLocalGpuProvider=(provider,model)=>[...automaticCatalogs].some(read=>read(provider).some(entry=>!model||entry.id===model));
export function isRuntimeLocalGpuAgent(agent) {
 const route=routeFromAgent(agent);
 return Boolean(route?.model&&isAutomaticLocalGpuProvider(route.provider,route.model));
}
export function registerAutomaticWorkerCatalog(read) {
 automaticCatalogs.add(read);
 return ()=>automaticCatalogs.delete(read);
}
function automaticWorkerRoute(inherited,role) {
 if(!inherited?.provider||!inherited.model)return null;
 for(const read of automaticCatalogs){
  const models=read(inherited.provider);
  if(!models.some(model=>model.id===inherited.model))continue;
  const preset=localGpuPresetForRole(role);
  const names={muse:/muse|glimmer/i,qwen:/qwen/i,edama:/edama/i,flash:/flash|reason/i};
  const sorted=[...models].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  const candidates=preset==='muse'?sorted.filter(model=>model.input?.includes('image')||names.muse.test(model.id)):sorted;
  const index={qwen:0,muse:0,edama:1,flash:2}[preset];
  // Both coding and reasoning presets can be served under the Qwen family name.
  const matches=candidates.filter(model=>names[preset].test(model.id));
  const preferred=preset==='qwen'
   ?matches.find(model=>/qwen[ _.-]*4[ _.-]*35b[ _.-]*a3b/i.test(model.id))
     ??matches.find(model=>!names.flash.test(model.id))
   :preset==='flash'?matches.find(model=>/flash/i.test(model.id)):undefined;
  const picked=role==='main'?null:preferred??matches[0]??candidates[index%candidates.length];
  return picked&&picked.id!==inherited.model?{provider:inherited.provider,model:picked.id,reasoningEffort:'off'}:{...inherited,reasoningEffort:inherited.reasoningEffort??'off'};
 }
 return null;
}

export function resolveWorkerRoute({parentAgent,role,category,taskId,settings,model,provider,reasoningEffort,env=process.env}={}) {
 const inherited=routeFromAgent(parentAgent);
 const configured=settings?.tasks?.[taskId]||(role==='main'?settings?.main:settings?.roles?.[role])||settings?.categories?.[category]||settings?.default;
 const roles=env.SCRUM_ROLE_MODELS?JSON.parse(env.SCRUM_ROLE_MODELS):null;
 const preset=localPresetRoute(localGpuPresetForRole(role),env);
 const roleRoute=parseModelSpec(roles?.[role],preset?.provider||resolveEnvDefaultModel(env)?.provider||inherited?.provider);
 const selected=configured||roleRoute||preset||(!resolveEnvDefaultModel(env)&&automaticWorkerRoute(inherited,role));
 return resolveDefaultModel({parentAgent,role,taskId,category,settings:selected?{default:selected}:undefined,model,provider,reasoningEffort,env});
}

export function matchesWorkerRoute(actual,expected) {
 return actual?.model===expected.model&&
  (actual.provider===undefined||actual.provider===expected.provider)&&
  (actual.reasoningEffort??'off')===expected.reasoningEffort;
}
