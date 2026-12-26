import {routeFromAgent,selectModel} from './models.mjs';
import {workerRoles} from './roles.mjs';

// Worker settings can also include unrelated task overrides and provider metadata.
export function uiModel(route){
 if(!route)return null;
 const {provider,model,reasoningEffort}=route;
 return {provider,model,reasoningEffort};
}

export function uiWorkerModels(settings={}){
 return {
  default:uiModel(settings.default),main:uiModel(settings.main),
  roles:Object.fromEntries(workerRoles(settings)
   .filter(role=>settings.roles?.[role]).map(role=>[role,uiModel(settings.roles[role])])),
 };
}

// A provider name is a label, never evidence that the local transport is active.
// Only a registered adapter may confirm the current model and endpoint.
function providerKind(provider) {
 const name=provider.toLowerCase().replace(/[ ._-]/g,'');
 if(name.includes('lmstudio'))return 'LM Studio';
 if(name.includes('ollama'))return 'Ollama';
 if(name.includes('llamacpp'))return 'llama.cpp';
 if(name.includes('vllm'))return 'vLLM';
 return 'OpenAI-compatible';
}

export function localMetrics(stats={}) {
 const count=key=>Number.isFinite(stats[key])&&stats[key]>=0?stats[key]:0;
 const promptTokens=count('promptTokens'),cachedTokens=count('cachedTokens');
 const samples=count('firstTokenCount');
 return {
  requests:count('requests'),active:count('active'),capacity:count('capacity'),
  singleFlightWaiting:count('singleFlightWaiting'),singleFlightWaited:count('singleFlightWaited'),
  cachedTokens,promptTokens,hitRate:promptTokens?cachedTokens/promptTokens:null,
  samples,averageTtftMs:samples?count('firstTokenMs')/samples:null,
  standardOnly:stats.extensionsSupported===false,
 };
}

export function createScrumLocalStatus({automatic,manual,tools,runtime}) {
 function inspect(agent) {
  const {provider,model}=routeFromAgent(agent)??{};
  if(!provider||!model)return {enabled:false,provider,model};
  const explicit=manual?.inspect(provider,model,agent.session?.id);
  const route=explicit??automatic?.inspect(provider,model,agent.session?.id);
  if(!route)return {enabled:false,provider,model};
  return {
   enabled:true,source:explicit?'manual':'automatic',provider,model,kind:providerKind(provider),
   modelCount:route.modelCount,metrics:localMetrics(route.metrics),lastToolCount:route.lastToolCount,
   toolMode:tools?.modeFor(agent)??null,canSwitch:!!tools&&agent.status!=='running',
  };
 }
 return {
  snapshot(agent){
   const local=inspect(agent);
   if(!local.enabled||!runtime?.s)return local;
   // The status API supplies a legacy display default even when no default was saved.
   // Resolve from the same persisted settings and selected agent as new workers.
   const settings=runtime.s.setting('workerModels',{});
   const roles=new Set(['main',...workerRoles(settings),'designer']);
   const routes=Object.fromEntries([...roles].map(role=>[
    role,uiModel(selectModel(settings,role,undefined,undefined,{parentAgent:agent})),
   ]));
   const overridden=!!(settings.main||settings.default||Object.keys(settings.roles??{}).length||
    process.env.SCRUM_LOCAL_GPU_ROUTES||process.env.SCRUM_ROLE_MODELS);
   return {...local,routes,defaultModel:uiModel(settings.default),overridden};
  },
  setToolMode(agent,mode){
   if(!tools||!inspect(agent).enabled)throw Error('Local tool selection is unavailable for this model');
   tools.setMode(agent,mode);
  },
 };
}
