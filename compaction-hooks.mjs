import {z} from 'zod';
import {BasicCompactionEngine} from '@deepseek-ai/dsh-compaction-basic';
import {shouldDeferForCache} from './cache-pressure.mjs';
import {compactionModeFor,isSacSession} from './compaction-mode.mjs';
import {beginCompaction,endCompaction} from './compaction-state.mjs';
import {compactLedgerSnapshots} from './ledger-snapshot-delta.mjs';
import {installSemanticStateTracking,ensureSemanticState,sacRangeFor,latestSacBoundary,markSacBoundary} from './semantic-state.mjs';
import {sourceHookEnabled} from './source-hook-policy.mjs';
import {loadClaudeHooksFor,claudeHookPayload,runClaudeHooks} from './claude-hooks.mjs';
import {defaultModel,isLocalGpuProvider,resolveEnvDefaultModel} from './models.mjs';

const DEFAULT_THRESHOLD_RATIO=0.65;
const DEFAULT_COOLDOWN_MS=60_000;
const LOCAL_CONTEXT_CEILING=131_072;
const GLM_DEFAULT_ROUTE=Object.freeze({provider:'local-glm',model:'glm53-fast',maxTokens:8192});

export function modelPressurePolicy(route,contextWindow,reservedTokens,explicitPolicy={},defaultMaxTokens){
 const windowTokens=Number.isSafeInteger(contextWindow)&&contextWindow>0?contextWindow:LOCAL_CONTEXT_CEILING;
 const baseReserved=Number.isSafeInteger(reservedTokens)&&reservedTokens>0?reservedTokens:(Number.isSafeInteger(defaultMaxTokens)&&defaultMaxTokens>0?defaultMaxTokens:Math.max(1,Math.floor(windowTokens*0.125)));
 const maxBound=Math.max(1,Math.min(baseReserved,Math.floor(windowTokens*0.5)));
 const explicitMax=explicitPolicy?.maxTokens;
 const maxTokens=Number.isSafeInteger(explicitMax)&&explicitMax>0&&explicitMax<=baseReserved&&explicitMax<windowTokens?explicitMax:maxBound;
 const effectiveReserved=Math.max(baseReserved,maxTokens);
 const headroomLimit=Math.max(0,windowTokens-effectiveReserved-1);
 const explicitHeadroom=explicitPolicy?.headroomTokens;
 const defaultHeadroom=Math.min(65536,headroomLimit,Math.max(256,Math.floor((windowTokens-effectiveReserved)*0.15)));
 const headroomTokens=Number.isSafeInteger(explicitHeadroom)&&explicitHeadroom>=0&&explicitHeadroom<=headroomLimit?explicitHeadroom:Math.min(defaultHeadroom,headroomLimit);
 const thresholdRatio=typeof explicitPolicy?.thresholdRatio==='number'&&explicitPolicy.thresholdRatio>0&&explicitPolicy.thresholdRatio<1?explicitPolicy.thresholdRatio:(windowTokens<=LOCAL_CONTEXT_CEILING?DEFAULT_THRESHOLD_RATIO:undefined);
 const retainRatio=typeof explicitPolicy?.retainRatio==='number'&&explicitPolicy.retainRatio>0&&explicitPolicy.retainRatio<1?explicitPolicy.retainRatio:(windowTokens<=LOCAL_CONTEXT_CEILING?0.15:undefined);
 return {
  provider:route?.provider||'',
  model:route?.model||'',
  headroomTokens,
  maxTokens,
  ...(thresholdRatio!==undefined?{thresholdRatio}:{}),
  ...(retainRatio!==undefined?{retainRatio}:{}),
 };
}

export async function prepareCompactionInput(ctx,input,agent,{signal}={}){
 if(!ctx||!agent?.session)return input;
 let hooks;
 try{hooks=await loadClaudeHooksFor(ctx,agent);}catch{return input;}
 if(!hooks?.PreCompact?.length)return input;
 const result=await runClaudeHooks(hooks,'PreCompact',claudeHookPayload(ctx,agent),{signal});
 const pieces=[...(result.contexts||[]),...(result.warnings||[])].map(text=>String(text).replace(/\r\n/g,'\n').trim()).filter(Boolean);
 if(!pieces.length)return input;
 const extra={role:'user',content:[{type:'text',text:'PreCompact hook guidance:\n'+pieces.join('\n\n')}]};
 return {...input,messages:[...(input.messages||[]),extra]};
}

const routeOf=agent=>agent?.model?.current?.()||agent?.session?.requestHeader?.()?.config||agent?.options||null;
const tokenMeterOf=ctx=>ctx?.tokenMeter||ctx?.get?.('tokenMeter');
const llmOf=ctx=>ctx?.llm||ctx?.get?.('llm');
const isToolCallEvent=event=>event?.type==='assistant/message'&&Array.isArray(event?.data?.message?.content)&&event.data.message.content.some(block=>block?.type==='tool-call');
const isOverflowError=error=>error?.code==='CONTEXT_WINDOW_EXCEEDED'||/context.?window|too long|maximum context/i.test(String(error?.message||''));

function upsertPolicy(list,policy){
 const next=Array.isArray(list)?[...list]:[];
 const index=next.findIndex(item=>item.provider===policy.provider&&item.model===policy.model);
 if(index>=0)next[index]={...next[index],...policy};
 else next.push(policy);
 return next;
}

function withKvSafeContext(ctx,preserveKvCache){
 if(!preserveKvCache||!ctx||typeof ctx.get!=='function')return ctx;
 return new Proxy(ctx,{
  get(target,prop,receiver){
   if(prop==='get')return name=>name==='toolResultPruner'?undefined:target.get(name);
   const value=Reflect.get(target,prop,receiver);
   return typeof value==='function'?value.bind(target):value;
  }
 });
}

const compactionOptions=z.object({
 sacNonMain:z.boolean().optional(),
 sacMinTokens:z.number().int().positive().optional(),
 cooldownMs:z.number().int().nonnegative().optional(),
 preserveKvCache:z.boolean().optional(),
 deferWarmCache:z.boolean().optional(),
 allowAllCacheDeferRoutes:z.boolean().optional(),
 preferWorkRouteForSummary:z.boolean().optional(),
});

const nativeOptions=new Set(['thresholdRatio','headroomTokens','retainRatio','retainTokens','summarizationProvider','summarizationModel','maxTokens','compactionRetries','maxOverflowRetries','modelPolicies','auto']);
function splitCompactionOptions(config) {
 if(config!==undefined&&(config===null||typeof config!=='object'||Array.isArray(config)))throw Error('Compaction settings must be an object');
 const native={},extra={};
 for(const [key,value] of Object.entries(config??{})){
  if(Object.hasOwn(compactionOptions.shape,key))extra[key]=value;
  else if(nativeOptions.has(key))native[key]=value;
  else throw Error('Unknown compaction setting: '+key);
 }
 return {native,extra};
}

export class ScrumCompactionEngine extends BasicCompactionEngine {
 static inject=[...new Set([...BasicCompactionEngine.inject,'sessionProjections'])];
 static Config={
  '~standard':{
   version:1,
   vendor:'scrum',
   validate(value){
    let parts;
    try{parts=splitCompactionOptions(value)}catch(error){return {issues:[{message:error.message}]}}
    const native=BasicCompactionEngine.Config['~standard'].validate(parts.native);
    if(native.issues)return native;
    const extra=compactionOptions['~standard'].validate(parts.extra);
    return extra.issues?extra:{value:{...native.value,...extra.value}};
   },
  },
 };
 constructor(ctx,config={}){
  const {native:normalized}=splitCompactionOptions(config);
  if(normalized.thresholdRatio===undefined)normalized.thresholdRatio=DEFAULT_THRESHOLD_RATIO;
  const policies=Array.isArray(normalized.modelPolicies)?normalized.modelPolicies.map(p=>({...p})):[];
  if(normalized.maxTokens===undefined&&!policies.some(p=>p.provider===GLM_DEFAULT_ROUTE.provider&&p.model===GLM_DEFAULT_ROUTE.model)){
   policies.push({...GLM_DEFAULT_ROUTE});
  }
  normalized.modelPolicies=policies;
  const hostCtx=ctx?.sessionProjections?ctx:{...ctx,sessionProjections:{register:async()=>({stateOf:()=>undefined})}};
  super(hostCtx,normalized);
  this.ctx=withKvSafeContext(ctx,config.preserveKvCache!==false);
  this.explicitPressure={
   ...(config.headroomTokens!==undefined?{headroomTokens:config.headroomTokens}:{}),
   ...(config.maxTokens!==undefined?{maxTokens:config.maxTokens}:{}),
   ...(config.thresholdRatio!==undefined?{thresholdRatio:config.thresholdRatio}:{}),
   ...(config.retainRatio!==undefined?{retainRatio:config.retainRatio}:{}),
  };
  this.triggers=new WeakMap();
  this.pressureInFlight=new WeakSet();
  this.lastPressure=new WeakMap();
  this.cacheDeferred=new WeakSet();
  this.sacInFlight=new WeakSet();
  this.sacNonMain=config.sacNonMain===true;
  this.sacMinTokens=Number.isSafeInteger(config.sacMinTokens)&&config.sacMinTokens>0?config.sacMinTokens:4096;
  this.cooldownMs=Number.isSafeInteger(config.cooldownMs)&&config.cooldownMs>=0?config.cooldownMs:DEFAULT_COOLDOWN_MS;
  this.deferWarmCache=config.deferWarmCache!==false;
  this.allowAllCacheDeferRoutes=config.allowAllCacheDeferRoutes===true;
  this.preferWorkRouteForSummary=config.preferWorkRouteForSummary===true;
  this.semanticTracker=ctx?.on?installSemanticStateTracking(ctx):null;
 }

 async ensureModelPressurePolicy(route,reservedHint,signal){
  const llm=llmOf(this.ctx);
  if(!llm?.resolveModelInfo||!route?.provider||!route?.model)return null;
  const info=await llm.resolveModelInfo(route.provider,route.model,signal);
  const contextWindow=info?.context?.contextWindow;
  if(!Number.isSafeInteger(contextWindow)||contextWindow<=0)return null;
  const existing=(this.config?.modelPolicies||[]).find(p=>p.provider===route.provider&&p.model===route.model)||{};
  const explicit={...(this.explicitPressure||{}),...existing};
  const policy=modelPressurePolicy(route,contextWindow,reservedHint??info.defaultMaxTokens,explicit,info.defaultMaxTokens);
  this.config={...(this.config||{}),modelPolicies:upsertPolicy(this.config?.modelPolicies,policy)};
  return {policy,info,contextWindow};
 }

 async compactPressure(agent,header,signal,requireBelowThreshold){
  const target=header?.config;
  if(target?.provider&&target?.model){
   try{await this.ensureModelPressurePolicy(target,target.maxTokens,signal);}catch{}
  }
  return super.compactPressure(agent,header,signal,requireBelowThreshold);
 }

 async deferWarmPressure(agent,signal){
  if(this.deferWarmCache===false)return false;
  if(this.cacheDeferred?.has(agent))return false;
  const route=routeOf(agent);
  const meter=tokenMeterOf(this.ctx),llm=llmOf(this.ctx);
  if(!route?.provider||!route?.model||!meter?.measure||!llm?.resolveModelInfo)return false;
  let info;
  try{info=await llm.resolveModelInfo(route.provider,route.model,signal);}catch{return false;}
  const contextWindow=info?.context?.contextWindow;
  if(!Number.isSafeInteger(contextWindow)||contextWindow<=0)return false;
  const reserved=route.maxTokens||info.defaultMaxTokens||4096;
  const existing=(this.config?.modelPolicies||[]).find(p=>p.provider===route.provider&&p.model===route.model)||{};
  const policy=modelPressurePolicy(route,contextWindow,reserved,{...(this.explicitPressure||{}),...(this.config?.headroomTokens!==undefined?{headroomTokens:this.config.headroomTokens}:{}),...existing},info.defaultMaxTokens);
  const thresholdRatio=policy.thresholdRatio??this.config?.thresholdRatio??DEFAULT_THRESHOLD_RATIO;
  const messageBudget=contextWindow-reserved;
  const pressureBudget=messageBudget-policy.headroomTokens;
  const pressureThreshold=Math.max(1,Math.floor(Math.min(contextWindow*thresholdRatio,pressureBudget)));
  const measured=meter.measure(agent.session);
  const currentTokens=measured?.totalTokens;
  const events=agent.session?.snapshotEvents?.()||[];
  const defer=shouldDeferForCache({
   route,
   events,
   currentTokens,
   contextWindow,
   maxTokens:policy.maxTokens,
   pressureThreshold,
   alreadyDeferred:this.cacheDeferred?.has(agent)===true,
   allowAllRoutes:this.allowAllCacheDeferRoutes===true,
  });
  if(defer){
   this.cacheDeferred||=new WeakSet();
   this.cacheDeferred.add(agent);
  }
  return defer;
 }

 async safeDuringCooldown(agent,signal){
  const last=this.lastPressure?.get(agent),cooldown=this.cooldownMs??DEFAULT_COOLDOWN_MS;
  if(!last||Date.now()-last>=cooldown)return false;
  const route=routeOf(agent),meter=tokenMeterOf(this.ctx),llm=llmOf(this.ctx);
  if(!route?.provider||!route?.model||!meter?.measure||!llm?.resolveModelInfo)return false;
  try{
   const info=await llm.resolveModelInfo(route.provider,route.model,signal);
   const contextWindow=info?.context?.contextWindow;
   if(!Number.isSafeInteger(contextWindow)||contextWindow<=0)return false;
   const reserved=route.maxTokens||info.defaultMaxTokens||4096;
   const existing=(this.config?.modelPolicies||[]).find(p=>p.provider===route.provider&&p.model===route.model)||{};
   const policy=modelPressurePolicy(route,contextWindow,reserved,{...(this.explicitPressure||{}),...(this.config?.headroomTokens!==undefined?{headroomTokens:this.config.headroomTokens}:{}),...existing},info.defaultMaxTokens);
   const headroom=this.config?.headroomTokens??policy.headroomTokens;
   const currentTokens=meter.measure(agent.session)?.totalTokens;
   if(!Number.isSafeInteger(currentTokens))return false;
   const effectiveHeadroom=Math.min(headroom,Math.max(256,contextWindow-reserved-1));
   return currentTokens+effectiveHeadroom+reserved<contextWindow;
  }catch{
   return false;
  }
 }

 async compactSacStep(agent,signal){
  if(!this.sacNonMain||!isSacSession(agent)||this.sacInFlight?.has(agent))return null;
  const session=agent?.session;if(!session)return null;
  const events=session.snapshotEvents?.()||[];
  const lastEnd=events.findLast(event=>event.type==='step/end');
  if(!lastEnd)return null;
  const boundary=latestSacBoundary(session);
  if(boundary&&Number(boundary.stepEndSeq)>=Number(lastEnd.seq))return null;
  const meter=tokenMeterOf(this.ctx);
  const measured=meter?.measure?.(session);
  const minTokens=this.sacMinTokens??4096;
  if(measured&&Number.isFinite(measured.totalTokens)&&measured.totalTokens<minTokens)return null;
  const range=sacRangeFor(session,lastEnd.seq,boundary?.checkpointSeq);
  if(!range)return null;
  this.sacInFlight||=new WeakSet();
  this.sacInFlight.add(agent);
  try{
   await ensureSemanticState(this.semanticTracker,session);
   const result=await this.compactRegion(range.start,range.end,agent,signal);
   const nodes=session.surface?.nodes||[];
   const checkpointSeq=nodes.find(seq=>seq>range.end)||nodes.at(-1);
   await markSacBoundary(session,{stepEndSeq:lastEnd.seq,checkpointSeq});
   return result;
  }finally{
   this.sacInFlight.delete(agent);
  }
 }

 async compactWithBoundedInput(agent,trigger,signal,onProgress){
  const session=agent?.session;
  const meter=tokenMeterOf(this.ctx),llm=llmOf(this.ctx);
  if(!session||!meter?.measure||!llm?.resolveModelInfo)return super.compactIfNeeded(agent,trigger,signal);
  const route=routeOf(agent);
  if(!route?.provider||!route?.model)return super.compactIfNeeded(agent,trigger,signal);
  const info=await llm.resolveModelInfo(route.provider,route.model,signal);
  const contextWindow=info?.context?.contextWindow;
  if(!Number.isSafeInteger(contextWindow)||contextWindow<=0)return null;
  const reserved=route.maxTokens||info.defaultMaxTokens||4096;
  const existing=(this.config?.modelPolicies||[]).find(p=>p.provider===route.provider&&p.model===route.model)||{};
  const policy=modelPressurePolicy(route,contextWindow,reserved,{...(this.explicitPressure||{}),...(this.config?.headroomTokens!==undefined?{headroomTokens:this.config.headroomTokens}:{}),...existing},info.defaultMaxTokens);
  const thresholdRatio=policy.thresholdRatio??this.config?.thresholdRatio??DEFAULT_THRESHOLD_RATIO;
  const messageBudget=Math.max(1,contextWindow-reserved);
  const pressureThreshold=Math.max(1,Math.floor(Math.min(contextWindow*thresholdRatio,messageBudget-policy.headroomTokens)));
  const maxChunkTokens=Math.max(1024,Math.min(Math.floor((messageBudget-policy.headroomTokens)*0.5),80_000));
  const priceNodes=()=>{
   const measured=meter.measure(session);
   const nodes=(measured.nodes||[]).map(n=>({...n}));
   if(typeof session.deriveEventMessage==='function'&&typeof meter.estimateMessage==='function'){
    const raw=nodes.map(n=>session.deriveEventMessage(session.eventAt(n.seq)));
    const delta=compactLedgerSnapshots(raw);
    for(let i=0;i<nodes.length;i++){
     if(delta[i]&&delta[i]!==raw[i]){
      const est=meter.estimateMessage(delta[i]);
      if(Number.isFinite(est)&&est>=0)nodes[i].tokens=Math.min(nodes[i].tokens,est);
     }
    }
   }
   return {nodes,totalTokens:measured.totalTokens};
  };
  let lastResult=null;
  const maxRounds=16;
  for(let round=0;round<maxRounds;round++){
   const {nodes,totalTokens}=priceNodes();
   if(trigger==='pressure'&&lastResult&&totalTokens<pressureThreshold)break;
   const firstIdx=nodes.length&&session.eventAt(nodes[0].seq)?.type==='system/message'?1:0;
   // Retain the last node (latest user instruction / active tail) untouched.
   const lastCompactableIdx=nodes.length-2;
   if(lastCompactableIdx<firstIdx)break;
   let endIdx=firstIdx,sum=0;
   for(let i=firstIdx;i<=lastCompactableIdx;i++){
    const nextSum=sum+(nodes[i].tokens||0);
    if(i>firstIdx&&nextSum>maxChunkTokens)break;
    sum=nextSum;endIdx=i;
   }
   // Keep tool-call + tool-result pairs balanced.
   while(endIdx>=firstIdx&&isToolCallEvent(session.eventAt(nodes[endIdx].seq))){
    if(endIdx+1<=lastCompactableIdx&&session.eventAt(nodes[endIdx+1].seq)?.type==='tool/result'){
     endIdx++;
     break;
    }
    endIdx--;
   }
   if(endIdx<firstIdx){
    // If single tool-call+result pair exceeded chunk budget, include the pair when possible.
    if(firstIdx+1<=lastCompactableIdx&&isToolCallEvent(session.eventAt(nodes[firstIdx].seq))&&session.eventAt(nodes[firstIdx+1].seq)?.type==='tool/result'){
     endIdx=firstIdx+1;
    }else break;
   }
   let candidateEnd=endIdx,compacted=false;
   while(candidateEnd>=firstIdx){
    while(candidateEnd>=firstIdx&&isToolCallEvent(session.eventAt(nodes[candidateEnd].seq))){
     if(candidateEnd+1<=lastCompactableIdx&&session.eventAt(nodes[candidateEnd+1].seq)?.type==='tool/result')break;
     candidateEnd--;
    }
    if(candidateEnd<firstIdx)break;
    try{
     lastResult=await this.compactRegion(nodes[firstIdx].seq,nodes[candidateEnd].seq,agent,signal);
     compacted=true;
     onProgress?.(lastResult);
     break;
    }catch(error){
     if(!isOverflowError(error)||candidateEnd===firstIdx)throw error;
     const span=candidateEnd-firstIdx+1;
     candidateEnd=firstIdx+Math.max(0,Math.floor(span/2)-1);
    }
   }
   if(!compacted)break;
   if(trigger==='context-overflow'){
    const after=meter.measure(session).totalTokens;
    if(after<messageBudget)break;
   }
  }
  return lastResult;
 }

 async compactIfNeeded(agent,trigger,signal){
  this.triggers||=new WeakMap();
  this.pressureInFlight||=new WeakSet();
  this.lastPressure||=new WeakMap();
  this.cacheDeferred||=new WeakSet();
  if(trigger==='pressure'){
   if(agent?.session?.header?.cwd&&!sourceHookEnabled(agent,'preemptive-compaction'))return null;
   if(this.sacNonMain&&isSacSession(agent)){
    const sacResult=await this.compactSacStep(agent,signal);
    if(sacResult)return sacResult;
   }
   if(this.pressureInFlight.has(agent))return null;
   this.pressureInFlight.add(agent);
   this.triggers.set(agent,trigger);
   try{
    const inCooldown=this.lastPressure.has(agent);
    if(inCooldown&&await this.safeDuringCooldown(agent,signal))return null;
    if(!inCooldown&&await this.deferWarmPressure(agent,signal))return null;
    const useBounded=this.compactWithBoundedInput!==ScrumCompactionEngine.prototype.compactWithBoundedInput;
    const result=useBounded
     ?await this.compactWithBoundedInput(agent,trigger,signal)
     :await super.compactIfNeeded(agent,trigger,signal);
    if(result){
     this.lastPressure.set(agent,Date.now());
     this.cacheDeferred.delete(agent);
    }
    return result;
   }finally{
    this.pressureInFlight.delete(agent);
    this.triggers.delete(agent);
   }
  }
  this.triggers.set(agent,trigger);
  try{
   const result=await super.compactIfNeeded(agent,trigger,signal);
   if(result)this.cacheDeferred.delete(agent);
   return result;
  }finally{
   this.triggers.delete(agent);
  }
 }

 async summarize(input,agent,signal){
  const epoch=await beginCompaction(agent,{ctx:this.ctx});
  const baseConfig=this.config||{};
  const originalConfig=this.config;
  let swappedConfig=false;
  try{
   let prepared=input;
   if(Array.isArray(prepared?.messages)){
    const deltaMessages=compactLedgerSnapshots(prepared.messages);
    if(deltaMessages.some((m,i)=>m!==prepared.messages[i]))prepared={...prepared,messages:deltaMessages};
   }
   prepared=await prepareCompactionInput(this.ctx,prepared,agent,{signal});
   const route=routeOf(agent);
   const envDefault=resolveEnvDefaultModel();
   const preferWork=this.preferWorkRouteForSummary||Boolean(process.env.SCRUM_LOCAL_GPU_ROUTES)||Boolean(envDefault&&isLocalGpuProvider(envDefault.provider));
   if(route?.provider==='local-deepseek'&&!preferWork&&!baseConfig.summarizationProvider&&!baseConfig.summarizationModel){
    const existing=(baseConfig.modelPolicies||[]).find(p=>p.provider===route.provider&&p.model===route.model);
    if(!existing?.summarizationProvider&&!existing?.summarizationModel){
     const llm=llmOf(this.ctx);
     let useDefaultSummarizer=true;
     if(llm?.resolveModelInfo){
      try{
       await llm.resolveModelInfo(defaultModel.provider,defaultModel.model,signal);
      }catch{
       useDefaultSummarizer=false;
       try{await llm.resolveModelInfo(route.provider,route.model,signal);}catch{}
      }
     }
     swappedConfig=true;
     if(useDefaultSummarizer){
      const policies=upsertPolicy(baseConfig.modelPolicies,{provider:route.provider,model:route.model,summarizationProvider:defaultModel.provider,summarizationModel:defaultModel.model});
      this.config={...baseConfig,modelPolicies:policies};
      try{
       return await super.summarize(prepared,agent,signal);
      }catch(error){
       this.ctx?.logger?.warn?.('Default summarizer failed, retrying on work route: '+(error?.message||String(error)));
       this.config={...baseConfig,summarizationProvider:'',summarizationModel:'',modelPolicies:(baseConfig.modelPolicies||[]).map(p=>({...p}))};
       return await super.summarize(prepared,agent,signal);
      }
     }
     this.config={...baseConfig,summarizationProvider:'',summarizationModel:'',modelPolicies:(baseConfig.modelPolicies||[]).map(p=>({...p}))};
     return await super.summarize(prepared,agent,signal);
    }
   }
   return await super.summarize(prepared,agent,signal);
  }finally{
   // Native pressure may discover additional model policies during summarization.
   if(swappedConfig)this.config=originalConfig;
   await endCompaction(agent,epoch);
  }
 }
}

export {BasicCompactionEngine};
export default ScrumCompactionEngine;
