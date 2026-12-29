import {createHash} from 'node:crypto';
import {getSupportedThinkingLevels} from '@earendil-works/pi-ai';
import {lazyStream} from '@earendil-works/pi-ai/api/lazy';

function waitForChange(changes, signal) {
 return new Promise((resolve, reject) => {
  signal.throwIfAborted();
  const wake = () => { cleanup(); resolve(); };
  const abort = () => { cleanup(); reject(signal.reason); };
  const cleanup = () => {
   changes.delete(wake);
   signal.removeEventListener('abort', abort);
  };
  changes.add(wake);
  signal.addEventListener('abort', abort, {once:true});
 });
}

// Some compatible servers return a JSON completion even when streaming is requested.
async function asCompletionStream(response) {
 if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))return response;
 const payload=await response.json();
 if(!Array.isArray(payload.choices))throw Error('Invalid local GPU completion response');
 const {id,model,created,usage}=payload;
 const frame=choices=>'data: '+JSON.stringify({id,model,created,object:'chat.completion.chunk',choices})+'\n\n';
 const data=frame(payload.choices.map(({index,message})=>({index,delta:{
  role:message?.role,
  content:message?.content,
  reasoning_content:message?.reasoning_content,
  tool_calls:message?.tool_calls?.map((tool,index)=>({...tool,index})),
 },finish_reason:null})))+
 'data: '+JSON.stringify({id,model,created,object:'chat.completion.chunk',usage,choices:payload.choices.map(({index,finish_reason})=>({index,delta:{},finish_reason}))})+'\n\ndata: [DONE]\n\n';
 const headers=new Headers(response.headers);
 headers.delete('content-length');
 headers.delete('content-encoding');
 headers.set('content-type','text/event-stream');
 return new Response(data,{status:response.status,headers});
}

async function unsupportedCacheFields(response) {
 const reader=response.clone().body?.getReader();
 if(!reader)return false;
 let details='',bytes=0;
 const decoder=new TextDecoder();
 try{
  while(bytes<16384){
   const {done,value}=await reader.read();
   if(done){
    details+=decoder.decode();
    return /unknown|unsupported|unexpected|extra (?:field|input)|unrecogni[sz]ed|not (?:permitted|allowed)/i.test(details)&&
     /cache_prompt|prompt_cache_key|id_slot|x-scrum|x-session-affinity/i.test(details);
   }
   bytes+=value.byteLength;
   details+=decoder.decode(value.subarray(0,16384),{stream:true});
  }
  return false;
 }finally{
  void reader.cancel().catch(()=>{});
 }
}

export function localGpuCapacity({concurrency=2,slots=0}={}) {
 // Two-slot servers use auto allocation. A single pinned slot serializes requests.
 return slots===1?1:concurrency;
}

export function createLocalGpuApi(api, {concurrency=2, slots=0, timeoutMs=120000, warmMs=30000,titleReasoning=true,allowAnonymous=false}={}) {
 if(!Number.isSafeInteger(concurrency)||concurrency<1||!Number.isSafeInteger(slots)||slots<0||
    !Number.isSafeInteger(timeoutMs)||timeoutMs<1||!Number.isSafeInteger(warmMs)||warmMs<1)
  throw new Error('Invalid Scrum local GPU capacity or timeout');
 const warm = new Map(), warming = new Set(), occupied = new Set(), slotPrefixes = new Map(), changes = new Set();
 const toolCounts=new Map();
 const toolKey=(id,model)=>createHash('sha256').update(JSON.stringify([String(id),model])).digest('hex');
 const stats = {requests:0, warmups:0, waited:0, singleFlightWaited:0, singleFlightWaiting:0,
  failed:0, active:0, capacity:localGpuCapacity({concurrency,slots}), peak:0,
  firstTokenMs:0, firstTokenCount:0, cachedTokens:0, promptTokens:0};
 let extensionsSupported=true;
 const notify = () => { for(const wake of changes) wake(); };
 function stream(method, model, context, options={}) {
  return lazyStream(model, async () => {
   const timeout = AbortSignal.timeout(timeoutMs);
   const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
   const started = performance.now();
   const incoming=new Headers(options.headers);
   const titleCall=incoming.get('x-scrum-internal-purpose')==='session-title';
   const session=options.sessionId?toolKey(options.sessionId,model.id):null;
   let toolCount;
   const anonymous=allowAnonymous&&!options.apiKey&&!incoming.has('authorization')&&!incoming.has('cf-aig-authorization');
   const placeholder='scrum-anonymous-local';
   let key, slot, leader=false, admitted=false, first=false, done=false, extendedPayload=false;
   const releaseWarmup = success => {
    if(!leader) return;
    leader=false;
    warming.delete(key);
    if(success) {
     if(warm.size>=1024) warm.delete(warm.keys().next().value);
     warm.set(key,performance.now()+warmMs);
    }
    notify();
   };
   // pi-ai reserves 4096 safety tokens before clamping output. Compensate only
   // for the inner runtime so DSH still reports and budgets the actual window.
   const innerModel=Number.isFinite(model.contextWindow)&&model.contextWindow>0?{...model,contextWindow:model.contextWindow+4096}:model;
   const inner = api[method](innerModel, context, {
    ...options, signal,
    ...(anonymous?{apiKey:placeholder}:{}),
    ...(titleCall&&titleReasoning&&getSupportedThinkingLevels(model).includes('low')?{reasoning:'low'}:{}),
    maxTokens:Math.min(options.maxTokens??model.maxTokens,model.maxTokens),
    onPayload:async (original, selected) => {
     const payload = await options.onPayload?.(original, selected) ?? original;
     if(!titleCall&&Array.isArray(payload.tools))toolCount=payload.tools.length;
     const prefix = [];
     for(const message of payload.messages ?? []) {
      if(!['system','developer'].includes(message.role)) {
       if(!prefix.length&&!payload.tools?.length)prefix.push(message);
       break;
      }
      prefix.push(message);
     }
     const auxiliary=titleCall&&!payload.tools?.length;
     key = createHash('sha256').update(JSON.stringify([
      auxiliary, model.provider, model.baseUrl, payload.model, prefix, payload.tools, payload.tool_choice
     ])).digest('hex');
     slot=slots>2&&!auxiliary?Number.parseInt(key.slice(0,8),16)%slots:slots===1?0:undefined;
     const blocked = () => warming.has(key)||stats.active>=concurrency||occupied.has(slot);
     if(blocked()) stats.waited++;
     let counted=false;
     while(blocked()) {
      const behindPrefix=warming.has(key);
      if(behindPrefix) {
       if(!counted)stats.singleFlightWaited++;
       counted=true;
       stats.singleFlightWaiting++;
      }
      try{await waitForChange(changes,signal)}
      finally{if(behindPrefix)stats.singleFlightWaiting--}
     }
     signal.throwIfAborted();
     if(slot!==undefined) {
      const previous=slotPrefixes.get(slot);
      if(previous&&previous!==key)warm.delete(previous);
      slotPrefixes.set(slot,key);
     }
     const cachePrompt=!auxiliary;
     if(cachePrompt&&!(warm.get(key)>performance.now())) {
      leader=true;
      warming.add(key);
      stats.warmups++;
     }
     if(slot!==undefined) occupied.add(slot);
     admitted=true;
     stats.requests++;
     stats.active++;
     stats.peak=Math.max(stats.peak,stats.active);
     extendedPayload=extensionsSupported;
     return extendedPayload?{...payload,cache_prompt:cachePrompt,prompt_cache_key:key,...(slot===undefined?{}:{id_slot:slot})}:payload;
    },
    fetch:async (input, init) => {
     const headers = new Headers(init?.headers ?? input?.headers);
     headers.delete('x-scrum-internal-purpose');
     if(anonymous&&headers.get('authorization')==='Bearer '+placeholder)headers.delete('authorization');
     if(extendedPayload&&extensionsSupported) {
      headers.set('x-session-affinity',key);
      headers.set('x-scrum-prefix',key);
      if(session)headers.set('x-scrum-session',session);
      if(slot!==undefined) headers.set('x-scrum-slot',String(slot));
     }
     const send=options.fetch??globalThis.fetch;
     const outgoing={...init,headers,redirect:'error'};
     const sendStandard=async()=>{
      const body=JSON.parse(init.body);
      for(const field of ['cache_prompt','prompt_cache_key','id_slot'])delete body[field];
      const plainHeaders=new Headers(headers);
      for(const field of ['x-session-affinity','x-scrum-prefix','x-scrum-session','x-scrum-slot'])plainHeaders.delete(field);
      return asCompletionStream(await send(input,{...outgoing,headers:plainHeaders,body:JSON.stringify(body)}));
     };
     // A sibling may have learned the endpoint is strict while this request was in flight.
     const canDowngrade=extendedPayload&&typeof init?.body==='string';
     if(canDowngrade&&!extensionsSupported)return sendStandard();
     const response=await send(input,outgoing);
     if(canDowngrade&&[400,422].includes(response.status)&&await unsupportedCacheFields(response)){
      extensionsSupported=false;
      await response.body?.cancel().catch(()=>{});
      return sendStandard();
     }
     return asCompletionStream(response);
    },
   });
   return {
    async *[Symbol.asyncIterator]() {
     try {
      for await(const event of inner) {
       if(!first&&['text_delta','thinking_delta','toolcall_delta','done'].includes(event.type)) {
        first=true;
        stats.firstTokenMs+=performance.now()-started;
        stats.firstTokenCount++;
        releaseWarmup(true);
       }
       if(event.type==='done') {
        done=true;
        // Count the actual post-ACL catalog only for a finished, tool-bearing turn.
        if(session&&toolCount!==undefined){
         toolCounts.delete(session);
         if(toolCounts.size>=128)toolCounts.delete(toolCounts.keys().next().value);
         toolCounts.set(session,toolCount);
        }
        const usage=event.message?.usage;
        stats.cachedTokens+=usage?.cacheRead||0;
        stats.promptTokens+=(usage?.input||0)+(usage?.cacheRead||0);
       }
       yield event;
      }
     } finally {
      if(!done) stats.failed++;
      releaseWarmup(false);
      if(!done&&key)warm.delete(key);
      if(admitted) {
       stats.active--;
       if(slot!==undefined) occupied.delete(slot);
       notify();
      }
     }
    },
    result:()=>inner.result()
   };
  });
 }
 return {
  stream:(...args)=>stream('stream',...args),
  streamSimple:(...args)=>stream('streamSimple',...args),
  lastToolCount:(sessionId,model)=>sessionId?toolCounts.get(toolKey(sessionId,model))??null:null,
  metrics:()=>({...stats,extensionsSupported}),
 };
}
