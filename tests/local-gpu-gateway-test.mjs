import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {setTimeout as delay} from 'node:timers/promises';
import {registerLocalGpuGateway,registerOpenGateway} from '../opengateway.mjs';
import {resolveWorkerRoute,fallbackModels,mayRetryModel} from '../models.mjs';

test('every in-flight request rejected for cache extensions retries once on a strict endpoint',async t=>{
 const attempts=[],pending=[];
 const rejectExtensions=res=>{res.writeHead(422);res.end('unexpected field prompt_cache_key');};
 const server=createServer(async(req,res)=>{
  let raw='';
  for await(const chunk of req)raw+=chunk;
  const body=JSON.parse(raw),task=body.messages.at(-1).content[0].text;
  attempts.push({task,body,headers:req.headers});
  if('cache_prompt' in body){
   pending.push(res);
   // Reject the second request only after the first plain retry reaches the server.
   if(pending.length===2)rejectExtensions(pending.shift());
   return;
  }
  if(pending.length)rejectExtensions(pending.shift());
  res.writeHead(200,{'content-type':'application/json'});
  res.end(JSON.stringify({id:task,model:body.model,choices:[{index:0,message:{role:'assistant',content:'answer '+task},finish_reason:'stop'}]}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
 const provider='local-strict',model='strict-model',ctx={llm:{registerAdapter:()=>()=>{}},effect:install=>t.after(install())};
 const {adapter,metrics}=await registerLocalGpuGateway(ctx,{providers:{
  [provider]:{baseURL:'http://127.0.0.1:'+server.address().port+'/v1',concurrency:2,timeoutMs:3000,models:[{id:model,contextWindow:32768,maxTokens:2048}]},
 }});
 const ask=async task=>{
  const result=[];
  for await(const chunk of adapter.stream({provider,model,sessionId:task,messages:[
   {role:'system',content:[{type:'text',text:'prefix '+task}]},
   {role:'user',content:[{type:'text',text:task}]},
  ]}))result.push(chunk);
  return JSON.stringify(result);
 };
 const replies=await Promise.all(['one','two'].map(ask));
 assert.match(replies[0],/answer one/);
 assert.match(replies[1],/answer two/);
 assert.match(await ask('next'),/answer next/);
 assert.deepEqual(attempts.map(row=>'cache_prompt' in row.body),[true,true,false,false,false]);
 for(const row of attempts.slice(2)){
  assert.equal(row.body.prompt_cache_key,undefined);
  assert.equal(row.headers['x-scrum-prefix'],undefined);
  assert.equal(row.headers['x-session-affinity'],undefined);
  assert.equal(row.headers['x-scrum-session'],undefined);
  assert.equal(row.headers.authorization,attempts[0].headers.authorization);
 }
 assert.equal(metrics()[provider].requests,3);
 assert.equal(metrics()[provider].active,0);
 assert.equal(metrics()[provider].failed,0);
});

test('native Scrum local gateway gates HTTP streams and preserves each response',async t=>{
 const seen=[];
 let active=0,peak=0;
 const server=createServer(async(req,res)=>{
  let raw='';
  for await(const data of req)raw+=data;
  const payload=JSON.parse(raw), task=payload.messages.at(-1).content[0].text;
  seen.push({payload,headers:req.headers,task});
  if(task==='strict'&&payload.cache_prompt!==undefined){res.writeHead(400);res.end('unsupported field cache_prompt');return;}
  if(task==='json'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({id:'json',model:payload.model,choices:[{index:0,message:{role:'assistant',content:'plain completion'},finish_reason:'stop'}]}));return;}
  if(task==='fail'){await delay(40);res.writeHead(400);res.end('fixture rejection');return;}
  active++;
  peak=Math.max(peak,active);
  res.once('close',()=>active--);
  if(task==='stall')return;
  await delay(65);
  if(res.destroyed)return;
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const frame=(delta,finish_reason,usage)=>'data: '+JSON.stringify({
   id:'fixture',object:'chat.completion.chunk',model:payload.model,
   choices:[{index:0,delta,finish_reason}],usage,
  })+'\n\n';
  res.write(frame({content:'reply '+task},null));
  await delay(25);
  res.end(frame({},'stop',{prompt_tokens:9,completion_tokens:1,total_tokens:10,prompt_tokens_details:{cached_tokens:3}})+'data: [DONE]\n\n');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();return new Promise(resolve=>server.close(resolve));});
 const adapters=new Map();
 const ctx={llm:{registerAdapter:(routes,adapter)=>{for(const route of routes)adapters.set(route,adapter);return ()=>{};}}};
 const {metrics}=await registerLocalGpuGateway(ctx,{providers:{
  'local-fixture':{baseURL:'http://127.0.0.1:'+server.address().port+'/v1',concurrency:2,timeoutMs:500,models:[
   {id:'executor-model',preset:'qwen',contextWindow:32768,maxTokens:2048},
   {id:'review-model',preset:'edama',contextWindow:262144,maxTokens:4096},
   {id:'visual-model',preset:'muse',contextWindow:32768,maxTokens:2048},
  ]},
  'local-pair':{baseURL:'http://127.0.0.1:'+server.address().port+'/pair/v1',concurrency:2,slots:2,timeoutMs:500,models:[
   {id:'executor-model',contextWindow:32768,maxTokens:2048},
   {id:'mapped-thinking',reasoningEfforts:{off:null,low:'mapped-low'},thinkingLevelMap:{low:'wire-low'},contextWindow:32768,maxTokens:2048},
   {id:'no-thinking',reasoning:false,thinkingLevelMap:{low:'low'},contextWindow:32768,maxTokens:2048},
  ]},
  'local-triple':{baseURL:'http://127.0.0.1:'+server.address().port+'/triple/v1',concurrency:3,slots:3,timeoutMs:500,models:[
   {id:'executor-model',contextWindow:32768,maxTokens:2048},
  ]},
  'local-second':{baseURL:'http://127.0.0.1:'+server.address().port+'/second/v1',concurrency:2,slots:1,timeoutMs:400,models:[
   {id:'executor-model',preset:'flash',contextWindow:65536,maxTokens:4096},
  ]},
 }});
 const env={SCRUM_LOCAL_GPU_ROUTES:JSON.stringify({muse:'local-fixture/visual-model',qwen:'local-fixture/executor-model',edama:'local-fixture/review-model',flash:'local-second/executor-model'})};
 const request=async(task,role='executor',signal,overrides)=>{
  const route=resolveWorkerRoute({env,role,...overrides});
  const chunks=[];
  for await(const chunk of adapters.get(route.provider).stream({...route,signal,purpose:overrides?.purpose,sessionId:overrides?.sessionId??'fixture-session',messages:[
   {role:'system',content:[{type:'text',text:overrides?.system??'Shared private prefix'}]},
   {role:'user',content:[{type:'text',text:task}]},
  ]}))chunks.push(chunk);
  const finish=chunks.find(chunk=>chunk.type==='finish');
  if(finish?.reason?.kind==='error')throw Error(finish.reason.failure.message);
  signal?.throwIfAborted();
  return JSON.stringify(chunks);
 };
 const lead=request('alpha');
 await Promise.race([lead.then(output=>assert.ok(seen.length,output)),(async()=>{for(let i=0;i<30&&!seen.length;i++)await delay(2);})()]);
 assert.ok(seen.length);
 const more=['beta','gamma','delta'].map(task=>request(task,'executor',undefined,task==='beta'?{sessionId:'second-fixture-session'}:undefined));
 await delay(15);
 assert.equal(seen.length,1);
 assert.equal(metrics()['local-fixture'].singleFlightWaiting,3);
 assert.equal(metrics()['local-fixture'].active,1);
 const outputs=await Promise.all([lead,...more]);
 assert.deepEqual(outputs.map((output,i)=>output.includes('reply '+['alpha','beta','gamma','delta'][i])),[true,true,true,true]);
 assert.equal(peak,2);
 for(const {headers,payload} of seen) {
  assert.equal(payload.cache_prompt,true);
  assert.equal(payload.prompt_cache_key,seen[0].payload.prompt_cache_key);
  assert.equal(headers['x-session-affinity'],payload.prompt_cache_key);
  assert.equal(headers['x-scrum-prefix'],payload.prompt_cache_key);
  assert.match(headers['x-scrum-session'],/^[a-f0-9]{64}$/);
 }
 assert.notEqual(seen.find(row=>row.task==='beta').headers['x-scrum-session'],seen[0].headers['x-scrum-session']);
 assert.equal(seen.find(row=>row.task==='gamma').headers['x-scrum-session'],seen[0].headers['x-scrum-session']);
 assert.equal(metrics()['local-fixture'].warmups,1);
 assert.equal(metrics()['local-fixture'].singleFlightWaited,3);
 assert.equal(metrics()['local-fixture'].singleFlightWaiting,0);
 assert.equal(metrics()['local-fixture'].capacity,2);
 assert.equal(metrics()['local-fixture'].cachedTokens,12);
 assert.doesNotMatch(JSON.stringify(metrics()),/Shared private prefix|scrum-local|alpha/);
 const failing=assert.rejects(request('fail','reviewer'));
 for(let i=0;i<50&&seen.at(-1).task!=='fail';i++)await delay(2);
 assert.equal(seen.at(-1).task,'fail');
 const retry=request('retry','reviewer');
 await delay(10);
 assert.equal(seen.at(-1).task,'fail');
 await failing;
 assert.match(await retry,/reply retry/);
 assert.equal(seen.at(-1).payload.model,'review-model');
 assert.notEqual(seen.at(-1).payload.prompt_cache_key,seen[0].payload.prompt_cache_key);
 const controller=new AbortController();
 const aborted=assert.rejects(request('stall','reviewer',controller.signal));
 while(seen.at(-1).task!=='stall')await delay(2);
 controller.abort();
 await aborted;
 assert.match(await request('after abort','reviewer'),/reply after abort/);
 assert.equal(metrics()['local-fixture'].active,0);
 assert.equal((await adapters.get('local-fixture').prepareCall('local-fixture','review-model')).model.context.contextWindow,262144);
 assert.match(await request('visual','designer'),/reply visual/);
 assert.equal(seen.at(-1).payload.model,'visual-model');
 const [flash]=fallbackModels({},'executor',undefined,undefined,{env});
 assert.equal(flash.provider,'local-second');
 assert.equal(mayRetryModel({error:'503 overloaded'}),true);
 assert.equal(mayRetryModel({error:'503 overloaded',toolStarted:true}),false);
 assert.match(await request('hard problem','architect'),/reply hard problem/);
 assert.equal(seen.at(-1).payload.model,'executor-model');
 assert.notEqual(seen.at(-1).payload.prompt_cache_key,seen[0].payload.prompt_cache_key);
 assert.equal(seen.at(-1).payload.id_slot,0);
 assert.equal(seen.at(-1).headers['x-scrum-slot'],'0');
 assert.match(await request('explicit override','architect',undefined,{model:'local-fixture/visual-model'}),/reply explicit override/);
 assert.equal(seen.at(-1).payload.model,'visual-model');
 const timeout=assert.rejects(request('stall','architect'),/abort|timeout/i);
 await timeout;
 assert.match(await request('after timeout','architect'),/reply after timeout/);
 assert.equal(metrics()['local-second'].active,0);
 assert.equal(metrics()['local-second'].capacity,1);
 assert.match(await request('json'),/plain completion/);
 assert.match(await request('changed',undefined,undefined,{system:'Different prefix'}),/reply changed/);
 assert.notEqual(seen.at(-1).payload.prompt_cache_key,seen[0].payload.prompt_cache_key);
 await assert.rejects(registerLocalGpuGateway(ctx,{providers:{
  'local-invalid':{baseURL:'https://api.openai.com/v1',models:[{id:'fixture',contextWindow:32768,maxTokens:2048}]},
 }}),/Invalid local GPU base URL/);

 const pair={model:'local-pair/executor-model'};
 const title={...pair,purpose:'session-title'};
 const offset=seen.length;
 const main=request('isolated',undefined,undefined,pair);
 const auxiliary=request('isolated',undefined,undefined,title);
 await Promise.all([main,auxiliary]);
 const [primary,helper]=seen.slice(offset).sort((a,b)=>Number(b.payload.cache_prompt)-Number(a.payload.cache_prompt));
 // Identical prompt and model would have had the same previous hash/slot.
 assert.deepEqual(primary.payload.messages,helper.payload.messages);
 assert.deepEqual([primary.payload.id_slot,helper.payload.id_slot],[undefined,undefined]);
 assert.notEqual(primary.payload.prompt_cache_key,helper.payload.prompt_cache_key);
 assert.equal(helper.headers['x-scrum-internal-purpose'],undefined);
 assert.equal(helper.payload.cache_prompt,false);
 assert.equal(metrics()['local-pair'].peak,2);
 await request('unassigned title',undefined,undefined,{purpose:'session-title'});
 assert.equal(seen.at(-1).payload.id_slot,undefined);
 assert.equal(seen.at(-1).payload.cache_prompt,false);
 await request('one-slot title','architect',undefined,{purpose:'session-title'});
 assert.equal(seen.at(-1).payload.id_slot,0);
 assert.equal(seen.at(-1).payload.cache_prompt,false);
 const owner=new AbortController(),waiter=new AbortController(),coldPair={...pair,system:'Cold parent prefix'};
 const primaryStopped=assert.rejects(request('stall',undefined,owner.signal,coldPair));
 for(let i=0;i<50&&seen.at(-1).task!=='stall';i++)await delay(2);
 assert.equal(seen.at(-1).task,'stall');
 const queued=assert.rejects(request('queued',undefined,waiter.signal,coldPair));
 await delay(5);
 waiter.abort();
 await queued;
 assert.equal(seen.some(row=>row.task==='queued'),false);
 assert.match(await request('child while parent active',undefined,undefined,{...pair,system:'Different child prefix'}),/reply child while parent active/);
 assert.match(await request('title while main active',undefined,undefined,title),/reply title while main active/);
 owner.abort();
 await primaryStopped;
 assert.match(await request('main released',undefined,undefined,pair),/reply main released/);
 await assert.rejects(request('fail',undefined,undefined,pair));
 assert.match(await request('main after HTTP failure',undefined,undefined,pair),/reply main after HTTP failure/);
 await request('wire reasoning override',undefined,undefined,{model:'local-pair/mapped-thinking',reasoningEffort:'low'});
 assert.equal(seen.at(-1).payload.reasoning_effort,'wire-low');
 await request('title uses low',undefined,undefined,{model:'local-pair/mapped-thinking',purpose:'session-title'});
 assert.equal(seen.at(-1).payload.reasoning_effort,'wire-low');
 await request('explicitly disabled',undefined,undefined,{model:'local-pair/no-thinking'});
 assert.equal(seen.at(-1).payload.reasoning_effort,undefined);
 const disabled=(await adapters.get('local-pair').prepareCall('local-pair','no-thinking')).model;
 assert.deepEqual(disabled.reasoning.efforts.map(option=>option.id),['off']);
 await assert.rejects(request('unsupported',undefined,undefined,{model:'local-pair/no-thinking',reasoningEffort:'low'}),/does not support reasoning effort/);
 const ordinary=(await adapters.get('local-pair').prepareCall('local-pair','executor-model')).model;
 assert.deepEqual(ordinary.reasoning.efforts.map(option=>option.id),['off']);

 const triple={model:'local-triple/executor-model'};
 await request('triple main',undefined,undefined,triple);
 assert.ok([0,1,2].includes(seen.at(-1).payload.id_slot));
 await request('triple helper',undefined,undefined,{...triple,purpose:'session-title'});
 assert.equal(seen.at(-1).payload.id_slot,undefined);
 await request('strict',undefined,undefined,pair);
 assert.equal(seen.at(-2).payload.cache_prompt,true);
 assert.equal(seen.at(-1).payload.cache_prompt,undefined);
 assert.equal(seen.at(-1).headers['x-scrum-prefix'],undefined);
 await request('still strict',undefined,undefined,pair);
 assert.equal(seen.at(-1).payload.cache_prompt,undefined);
 // Compare the same four concurrent prompts on the ordinary ungated carrier.
 peak=0;
 const before=seen.length;
 const {adapter:plain}=await registerOpenGateway({llm:{
  registerAdapter:()=>()=>{},registerConfigurableProviders:()=>()=>{},
 }},{env:{OPENGATEWAY_API_KEY:'fixture-cloud-key'},config:{provider:{opengateway:{
  options:{baseURL:'http://127.0.0.1:'+server.address().port+'/ungated/v1'},
  models:{'executor-model':{limit:{context:32768,output:2048}}},
 }}}});
 await Promise.all(['alpha','beta','gamma','delta'].map(async task=>{
  const chunks=[];
  for await(const chunk of plain.stream({provider:'opengateway',model:'executor-model',messages:[
   {role:'system',content:[{type:'text',text:'Shared private prefix'}]},
   {role:'user',content:[{type:'text',text:task}]},
  ]}))chunks.push(chunk);
  assert.match(JSON.stringify(chunks),new RegExp('reply '+task));
 }));
 assert.equal(peak,4);
 assert.equal(seen.length-before,4);
 assert.equal(seen.slice(before).filter(({payload})=>Object.hasOwn(payload,'cache_prompt')).length,0);

});
