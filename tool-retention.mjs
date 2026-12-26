import {apply as applySpillPolicy} from '@deepseek-ai/dsh-spill-policy';
import {formatSpillNotice} from '@deepseek-ai/dsh-spill-policy/notice';
import {loadScrumConfiguration,configurationAllows} from './configuration.mjs';
import {DEFAULT_MAX_TOKENS,TRUNCATABLE_TOOLS,TOOL_SPECIFIC_MAX_TOKENS} from './independent/tool-retention-policy.mjs';
import {isLocalGpuProvider} from './models.mjs';
const registered=new WeakSet();
export const LOCAL_GPU_CONTEXT_THRESHOLD=131072;
export const LOCAL_KV_SAFE_MAX_INLINE_TOKENS=3000;
export function localKvSafeCap(config,contextWindow,route,env=process.env){
 const explicit=config?.local_gpu?.max_inline_tokens??config?.experimental?.max_inline_tokens??(env?.SCRUM_MAX_INLINE_TOKENS?Number(env.SCRUM_MAX_INLINE_TOKENS):undefined);
 if(Number.isSafeInteger(explicit)&&explicit>0)return explicit;
 const forced=config?.local_gpu?.kv_safe_retention===true||['1','true'].includes(String(env?.SCRUM_LOCAL_GPU_MODE||'').toLowerCase());
 const smallWindow=Number.isFinite(contextWindow)&&contextWindow>0&&contextWindow<=LOCAL_GPU_CONTEXT_THRESHOLD;
 const localRoute=isLocalGpuProvider(route?.provider);
 if(!forced&&!smallWindow&&!localRoute)return null;
 // Keep spilled tool results below DSH tool-result-pruner's 8192-char (~2048-4096 token) threshold
 // so history stays append-only and never triggers in-place KV-cache-breaking pruning.
 const windowBound=Number.isFinite(contextWindow)&&contextWindow>0?Math.max(512,Math.floor(contextWindow*0.08)):LOCAL_KV_SAFE_MAX_INLINE_TOKENS;
 return Math.min(LOCAL_KV_SAFE_MAX_INLINE_TOKENS,windowBound);
}
export function sourceToolBudget(config,name){const originalName=name==='web_fetch'?'webfetch':name;return configurationAllows(config,'hooks','tool-output-truncator')&&(config.experimental?.truncate_all_tool_outputs===true||config.local_gpu?.kv_safe_retention===true||TRUNCATABLE_TOOLS.includes(originalName))?(TOOL_SPECIFIC_MAX_TOKENS[originalName]??DEFAULT_MAX_TOKENS):null}
export function registerToolRetention(ctx,{configuration=exec=>loadScrumConfiguration({cwd:exec.agent?.session.header.cwd||process.cwd()}).config,env=process.env}={}){
 if(registered.has(ctx))return {registered:false};registered.add(ctx);const policies=new Map();
 const budget=async exec=>{
  const config=configuration(exec);
  if(!configurationAllows(config,'hooks','tool-output-truncator'))return null;
  let cap=sourceToolBudget(config,exec.name);
  let contextWindow,used,route;
  try{
   const meter=ctx.get('tokenMeter'),llm=ctx.get('llm'),agent=exec.agent;
   route=agent?.session.requestHeader?.()?.config||agent?.options;
   if(meter&&llm&&agent&&route?.provider&&route.model){
    const model=await llm.resolveModelInfo(route.provider,route.model,exec.signal);
    contextWindow=model.context?.contextWindow;
    used=meter.measure(agent.session).totalTokens;
   }
  }catch(error){ctx.logger?.warn('Scrum retention context usage unavailable: '+error.message)}
  const kvSafe=localKvSafeCap(config,contextWindow,route,env);
  // In local GPU KV-safe mode, apply pre-history spill retention to ALL tools (including bash/read)
  // so oversized tool outputs never enter history and never trigger in-place tool-result-pruner mutations.
  if(cap===null&&kvSafe!==null)cap=kvSafe;
  if(cap===null)return null;
  if(kvSafe!==null)cap=Math.min(cap,kvSafe);
  if(Number.isFinite(contextWindow)&&Number.isFinite(used))cap=Math.min(cap,Math.max(0,Math.floor((contextWindow-used)*0.5)));
  return cap;
 };
 const handlers=(cap,readAlias=false)=>{const key=cap+':'+readAlias;if(!policies.has(key)){const callbacks={};applySpillPolicy({get:name=>{const service=ctx.get(name);return name==='spillStore'&&readAlias&&service?{saveText:input=>service.saveText({...input,source:{...input.source,toolName:input.source.toolName==='Read'?'read':input.source.toolName}})}:service},logger:ctx.logger,on:(name,handler)=>callbacks[name]=handler},{maxInlineTokens:cap});if(policies.size>=32)policies.delete(policies.keys().next().value);policies.set(key,callbacks)}return policies.get(key)};
 const exhausted=async(exec,content,name,callId)=>{if(!content.every(block=>block.type==='text'))return content;try{const full=content.map(block=>block.text).join(''),ref=await ctx.get('spillStore').saveText({owner:{sessionId:exec.agent.session.header.id},source:{kind:'tool',toolName:name,callId,label:'context-exhausted'},suggestedName:name+'.txt',content:full});return [{type:'text',text:'[Output suppressed - context window exhausted]\n'+formatSpillNotice({kind:'exact',count:Buffer.byteLength(full)},ref)}]}catch(error){ctx.logger?.warn('Scrum exhausted retention unavailable: '+error.message);return content}};
 // Append: the native prepended baseline wraps this source projection, retaining
 // its own deployment budget when this hook is disabled or ineligible.
 ctx.on('tools/post-execute',async(exec,result,next)=>{const cap=await budget(exec);if(cap===null)return next();if(cap===0){const decision=await next();return decision.kind!=='accept'||Object.hasOwn(decision,'value')||exec.parent!==undefined?decision:{...decision,content:await exhausted(exec,decision.content??result.content,exec.name,exec.callId)}}return handlers(cap,exec.name==='read')['tools/post-execute'](exec.name==='read'?{...exec,name:'Read'}:exec,result,next)});
 ctx.on('tools/ptc-dispatch-log',async(dispatch,next)=>{const cap=await budget({...dispatch.exec,name:dispatch.name});return cap===null?next():cap===0?exhausted(dispatch.exec,await next(),dispatch.name,dispatch.subCallId):handlers(cap)['tools/ptc-dispatch-log'](dispatch,next)});
 ctx.effect?.(()=>()=>policies.clear());return {registered:true};
}
