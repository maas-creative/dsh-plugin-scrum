import {registerAutomaticWorkerCatalog} from './models.mjs';
import {localOpenAiEndpoint} from './local-endpoint.mjs';
import {isIP} from 'node:net';
import {localGpuPreset} from './roles.mjs';
import {readFileSync} from 'node:fs';import {execFile} from 'node:child_process';import {promisify} from 'node:util';import {join} from 'node:path';import {PiAiAdapter} from '@deepseek-ai/dsh-llm-pi-ai';import {LlmError,resolveRetryPolicy} from '@deepseek-ai/dsh-llm';import {createProvider,InMemoryCredentialStore,defaultProviderAuthContext} from '@earendil-works/pi-ai';import {openAICompletionsApi} from '@earendil-works/pi-ai/api/openai-completions.lazy';
// rc.3 calls these optional adapter capabilities even for direct routes.
class GatewayAdapter extends PiAiAdapter {
 alternateRoute(...args){return super.alternateRoute?.(...args);}
 imageRequestPricing(...args){return super.imageRequestPricing?.(...args);}
}
const catalog=JSON.parse(readFileSync(new URL('./vendor/gateway-independent/models.json',import.meta.url),'utf8')),record=v=>v&&typeof v==='object'&&!Array.isArray(v);
const execFileAsync=promisify(execFile);
async function stored(authPath){try{const {stdout}=await execFileAsync(process.execPath,['-e',"process.stdout.write(require('node:fs').readFileSync(process.argv[1],'utf8'))",authPath],{timeout:1500,maxBuffer:1024*1024,windowsHide:true});return JSON.parse(stdout).opengateway}catch{return undefined}}
function fill(target,defaults){for(const[k,v]of Object.entries(defaults)){if(target[k]===undefined)target[k]=structuredClone(v);else if(record(target[k])&&record(v))fill(target[k],v)}}
export function applyOpenGatewayDefaults(config,{credential=false}={}){if(!credential)return config;config.provider=record(config.provider)?config.provider:{};const p=config.provider.opengateway=record(config.provider.opengateway)?config.provider.opengateway:{};fill(p,{name:'OpenGateway',npm:'@ai-sdk/openai-compatible',env:['OPENGATEWAY_API_KEY'],options:{baseURL:'https://apis.opengateway.ai/v1'}});p.models=record(p.models)?p.models:{};for(const[id,m]of Object.entries(catalog))if(p.models[id]===undefined)p.models[id]=structuredClone(m);return config}
export async function registerOpenGateway(ctx,{config={},env=process.env,authPath=join(env.XDG_DATA_HOME||join(env.HOME||'','.local','share'),'opencode','auth.json')}={}){
 const credential=async()=>{const native=ctx.credentials?.resolve?await ctx.credentials.resolve('OPENGATEWAY_API_KEY'):undefined;const entry=native?.value||env.OPENGATEWAY_API_KEY?undefined:await stored(authPath);return native?.value||env.OPENGATEWAY_API_KEY||((entry?.type==='api'||entry?.type==='api_key')?(entry.key||entry.apiKey):undefined)};
 if(!await credential())return {registered:false};const resolved=applyOpenGatewayDefaults(structuredClone(config),{credential:true}),p=resolved.provider.opengateway,api=openAICompletionsApi();
 // The installed DSH adapter omits pricing from public model info and does not report spend.
 // Zero-valued SDK cost fields are compatibility placeholders, not verified free pricing.
 // Route-specific quotes and unknown limit provenance remain in config metadata.
 const models=Object.entries(p.models).map(([id,m])=>({id,name:m.name||id,api:'openai-completions',provider:'opengateway',baseUrl:p.options.baseURL,reasoning:m.reasoning===true,input:(m.modalities?.input||['text']).filter(x=>['text','image'].includes(x)),cost:{input:m.cost?.input||0,output:m.cost?.output||0,cacheRead:m.cost?.cache_read||0,cacheWrite:m.cost?.cache_write||0},contextWindow:m.limit?.context||262144,maxTokens:m.limit?.output||32768}));
 const piProvider=createProvider({id:'opengateway',name:p.name,baseUrl:p.options.baseURL,auth:{apiKey:{name:p.name,resolve:async({credential})=>({auth:credential?.key?{apiKey:credential.key}:{},source:p.name})}},models,api});
 const profile={provider:'opengateway',displayName:p.name,baseURL:p.options.baseURL,piProvider,headers:p.options.headers,streamIdleTimeoutMs:300000,maxRequestImageBytes:20*1024*1024,requestImagePixelBudget:2048*2048,requestImageMaxBytes:1024*1024,retryPolicy:resolveRetryPolicy(),modelErrors:new Map(),configuredMaxTokens:new Map(),peak:new Map()},profiles=new Map([['opengateway',profile]]);
 const adapter=new GatewayAdapter({profiles:()=>profiles,resolveApiKey:async()=>{const key=await credential();if(!key)throw new LlmError('OpenGateway credential unavailable','MISSING_CREDENTIAL');return key},auth:{credentials:new InMemoryCredentialStore(),authContext:defaultProviderAuthContext()},resolveAttachments:()=>ctx.get?.('attachments')});
 const directory=ctx.llm.registerConfigurableProviders([{provider:'opengateway',displayName:p.name,settingsNs:'scrum',settingsPath:['provider','opengateway'],declared:true}]),registration=ctx.llm.registerAdapter(['opengateway'],adapter);ctx.effect?.(()=>()=>{registration();directory()});return {registered:true,config:resolved,adapter};
}

class LocalGpuAdapter extends GatewayAdapter {
 modelInfo(...args){
  const info=super.modelInfo(...args);
  // Existing Scrum selections use off; on disabled models this is a wire no-op.
  return info.reasoning?info:{...info,reasoning:{efforts:[{id:'off',name:'Off'}],defaultEffort:'off'}};
 }
 async prepareCall(...args){
  const prepared=await super.prepareCall(...args),info=prepared?.model;
  // rc.3 prepares calls from the raw descriptor, bypassing modelInfo above.
  if(!info||info.reasoning)return prepared;
  return {...prepared,model:{...info,reasoning:{efforts:[{id:'off',name:'Off'}],defaultEffort:'off'}}};
 }
}

const localProvidersByAdapter=new WeakMap();

export function localGpuProviderConfig(ctx,provider) {
 return localProvidersByAdapter.get(ctx.llm)?.[provider];
}

// The local adapter owns its outgoing transport. OpenGateway keeps its cloud API.
function localHostname(host) {
 const name=host.toLowerCase().replace(/^\[|\]$/g,'').replace(/\.$/,'');
 const version=isIP(name);
 if(version===4){
  const [first,second]=name.split('.').map(Number);
  return first===127||first===10||first===192&&second===168||first===172&&second>=16&&second<=31||
   first===169&&second===254||first===100&&second>=64&&second<=127;
 }
 if(version===6)return name==='::1'||/^(?:f[cd]|fe[89ab])[0-9a-f]+:/.test(name);
 return /^[a-z0-9-]+$/.test(name)||/\.(?:local|internal|ts\.net)$/.test(name);
}

const offOnly={minimal:null,low:null,medium:null,high:null,xhigh:null,max:null};
function localReasoning({reasoning,reasoningEfforts,thinkingLevelMap}) {
 if(reasoning!==undefined&&typeof reasoning!=='boolean')throw Error('Local reasoning must be a boolean');
 if(reasoning===false||reasoningEfforts===false)return {reasoning:false};
 if(reasoningEfforts!==undefined&&!record(reasoningEfforts))throw Error('Local reasoningEfforts must be a level mapping or false');
 if(thinkingLevelMap!==undefined&&!record(thinkingLevelMap))throw Error('Local thinkingLevelMap must be a level mapping');
 const implicit=reasoning===true&&reasoningEfforts===undefined&&thinkingLevelMap===undefined?{low:'low',medium:'medium',high:'high'}:{};
 const declared={...implicit,...reasoningEfforts,...thinkingLevelMap};
 for(const [level,value] of Object.entries(declared)){
  if(level!=='off'&&!Object.hasOwn(offOnly,level)||value!==null&&(typeof value!=='string'||!value.trim()))
   throw Error('Invalid local reasoning level: '+level);
 }
 // Keep the pre-existing off selection available on unspecified local routes.
 if(declared.off===null)delete declared.off;
 return {reasoning:true,thinkingLevelMap:{...offOnly,...declared}};
}

export async function registerLocalGpuGateway(ctx,{providers={},env=process.env,isolatedStandard=false}={}) {
 const {createLocalGpuApi}=await import('./local-gpu-transport.mjs');
 const profiles=new Map(), transports=new Map(), keys=new Map(), endpoints=new Set();
 for(const [provider,config] of Object.entries(providers)) {
  if(!(isolatedStandard&&localOpenAiEndpoint(config.baseURL))&&!/^local-[a-z0-9][a-z0-9-]*$/.test(provider)) throw Error('Local GPU provider IDs must start with local-');
  const endpoint=new URL(config.baseURL);
  if(!['http:','https:'].includes(endpoint.protocol)||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||!localHostname(endpoint.hostname))
   throw Error('Invalid local GPU base URL');
  const baseURL=endpoint.href.replace(/\/+$/,'');
  if(endpoints.has(baseURL))throw Error('Declare models sharing a local endpoint under one provider');
  endpoints.add(baseURL);
  if(!Array.isArray(config.models)||!config.models.length) throw Error('Local GPU models must be declared');
  const ids=new Set();
  const models=config.models.map(({id,preset,name,contextWindow,maxTokens,input,compat,reasoning,reasoningEfforts,thinkingLevelMap})=>{
   if(typeof id!=='string'||!id||ids.has(id)||!Number.isSafeInteger(contextWindow)||!Number.isSafeInteger(maxTokens)||maxTokens<1||contextWindow<=maxTokens)
    throw Error('Local GPU model requires a unique id and explicit context and completion limits');
   ids.add(id);
   const entry=preset&&Object.hasOwn(localGpuPreset,preset)?localGpuPreset[preset]:null;
   if(preset&&!entry)throw Error('Unknown Scrum local GPU preset');
   return {id,name:name||entry?.name||id,api:'openai-completions',provider,baseUrl:baseURL,compat:{supportsReasoningEffort:Boolean(reasoning===true||thinkingLevelMap||reasoningEfforts),supportsDeveloperRole:false,supportsUsageInStreaming:true,...config.compat,...compat},...localReasoning({reasoning,reasoningEfforts,thinkingLevelMap}),input:input||entry?.input||['text'],contextWindow,maxTokens,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}};
  });
  const api=createLocalGpuApi(openAICompletionsApi(),{...config,allowAnonymous:isolatedStandard});
  const piProvider=createProvider({id:provider,name:provider,baseUrl:baseURL,auth:{apiKey:{name:provider,resolve:async({credential})=>({auth:credential?.key?{apiKey:credential.key}:{},source:provider})}},models,api});
  profiles.set(provider,{provider,displayName:provider,baseURL,piProvider,headers:config.headers,reasoning:'off',streamIdleTimeoutMs:config.timeoutMs??120000,maxRequestImageBytes:20*1024*1024,requestImagePixelBudget:2048*2048,requestImageMaxBytes:1024*1024,retryPolicy:resolveRetryPolicy(),modelErrors:new Map(),configuredMaxTokens:new Map(models.map(model=>[model.id,model.maxTokens])),peak:new Map()});
  transports.set(provider,api);
  keys.set(provider,config.apiKeyEnv);
 }
 if(!profiles.size) return {registered:false};
 const adapter=new LocalGpuAdapter({
  profiles:()=>profiles,
  prepareHeaders:(request,headers)=>{
   if(request.purpose==='session-title')headers.set('x-scrum-internal-purpose','session-title');
   return headers;
  },
  resolveApiKey:async provider=>{
   const variable=keys.get(provider);
   if(variable&&!env[variable]) throw new LlmError('Local GPU credential unavailable','MISSING_CREDENTIAL');
   return variable?env[variable]:isolatedStandard?undefined:'scrum-local';
  },
  auth:{credentials:new InMemoryCredentialStore(),authContext:defaultProviderAuthContext()},
  resolveAttachments:()=>ctx.get?.('attachments'),
 });
 const unregister=ctx.llm.registerAdapter([...profiles.keys()],adapter);
 localProvidersByAdapter.set(ctx.llm,structuredClone(providers));
 const removeCatalog=registerAutomaticWorkerCatalog(provider=>profiles.has(provider)?adapter.current().models.getModels(provider):[]);
 ctx.effect?.(()=>()=>{removeCatalog();unregister();localProvidersByAdapter.delete(ctx.llm);});
 const metrics=()=>Object.fromEntries(Array.from(transports,([id,transport])=>[id,transport.metrics()]));
 ctx.commands?.register({name:'scrum-local-gpu-metrics',description:'Show aggregate local GPU request and cache counters',handler:()=>({kind:'success',text:JSON.stringify(metrics())})});
 const inspect=(provider,model,sessionId)=>{
  if(!transports.has(provider))return null;
  const models=adapter.current().models.getModels(provider);
  const transport=transports.get(provider);
  return models.some(entry=>entry.id===model)?{modelCount:models.length,metrics:transport.metrics(),
   lastToolCount:transport.lastToolCount(sessionId,model)}:null;
 };
 return {registered:true,adapter,metrics,inspect};
}
