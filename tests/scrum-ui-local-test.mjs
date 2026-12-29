import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ScrumCoordinator} from '../runtime.mjs';
import {ExecutionStore} from '../execution-store.mjs';
import {nativeExecution} from '../native-runtime.mjs';
import {registerAutomaticLocalGpu} from '../automatic-local-gpu.mjs';
import {createSessionStore} from '../client-session.mjs';
import {messages} from '../client-messages.mjs';
import {registerLocalGpuToolCatalog} from '../local-gpu-tools.mjs';
import {createLocalGpuApi} from '../local-gpu-transport.mjs';
import {createScrumLocalStatus,localMetrics} from '../scrum-local-status.mjs';
import {ScrumUiService} from '../scrum-ui-host.mjs';
import {formatScrumPanel} from '../scrum-panel.mjs';

const agent=(id,provider='lm-studio',model='muse')=>({
 session:{id},status:'idle',model:{current:()=>({provider,model,reasoningEffort:'off'})},
});

function setup(t){
 const provider='lm-studio';
 const models=['muse','qwen4-35b-a3b','edama','flash'].map(id=>({
  id,provider,api:'openai-completions',baseUrl:'http://127.0.0.1:1234/private/v1',
  contextWindow:32768,maxTokens:2048,input:id==='muse'?['text','image']:['text'],
 }));
 const profile={apiKeyEnv:'PRIVATE_KEY',headers:{authorization:'private-token'},piProvider:{id:provider,auth:{}}};
 const registry={profiles:new Map([[provider,profile]]),models:{getModels:()=>models,setProvider(){}}};
 const adapter={config:{profiles:()=>registry.profiles},current:()=>registry};
 const commands=new Map();
 const ctx={
  llm:{adapters:new Map([[provider,{adapter}]]),listProviders:()=>[{id:provider}],listModels:()=>models},
  commands:{register:c=>commands.set(c.name,c)},on(){},effect:fn=>t.after(fn()),
 };
 let saved;
 const runtime={s:{
  setting:(_,fallback)=>structuredClone(saved??fallback),set:(_,value)=>{saved=value},
 }};
 const automatic=registerAutomaticLocalGpu(ctx,{compaction:false});
 const tools=registerLocalGpuToolCatalog(ctx,{isLocal:automatic});
 const localStatus=createScrumLocalStatus({automatic,tools,runtime});
 const remote=async()=>({active:true,workerModels:{default:{provider:'legacy',model:'display-only'}}});
 const service=Object.assign(Object.create(ScrumUiService.prototype),{ctx,runtime,remote,localStatus});
 return {models,commands,service,read:()=>saved};
}

test('UI computes reported KV ratio and mean time, and distinguishes no measurement from zero hits',()=>{
 assert.equal(localMetrics().hitRate,null);
 assert.equal(localMetrics().averageTtftMs,null);
 assert.equal(localMetrics({promptTokens:50,cachedTokens:0}).hitRate,0);
 const m=localMetrics({requests:5,promptTokens:600,cachedTokens:450,firstTokenCount:4,
  firstTokenMs:160,active:1,capacity:2,waited:6,singleFlightWaited:3,singleFlightWaiting:1,extensionsSupported:false});
 assert.equal(m.hitRate,.75);
 assert.equal(m.averageTtftMs,40);
 assert.equal(m.singleFlightWaited,3);
 assert.equal(m.singleFlightWaiting,1);
 assert.equal(m.standardOnly,true);
 assert.equal(m.active,1);
 const panel=formatScrumPanel({localGpu:{enabled:true,source:'automatic',provider:'studio',kind:'LM Studio',model:'muse',metrics:m}});
 assert.match(panel,/75\.0%.*40 ms/);
 assert.match(panel,/1 waiting.*3 total.*1\/2/);
});

test('automatic UI uses the selected local model catalog, with no URL, headers, or cloud crossover',async t=>{
 const {service,models}=setup(t);
 const parent=agent('a');
 const current=async()=>(await service.snapshot(parent)).localGpu;
 const local=await current();
 assert.equal(local.enabled,true);
 assert.equal(local.source,'automatic');
 assert.equal(local.kind,'LM Studio');
 assert.equal(local.modelCount,4);
 assert.equal(local.routes.main.model,'muse');
 assert.equal(local.routes.executor.model,'qwen4-35b-a3b');
 assert.equal(local.routes.planner.model,'flash');
 assert.equal(local.routes.reviewer.model,'edama');
 assert.equal(local.routes.designer.model,'muse');
 assert.equal(local.metrics.requests,0);
 assert.equal(local.metrics.capacity,2);
 assert.doesNotMatch(JSON.stringify(local),/PRIVATE_KEY|127\.0\.0\.1|private-token|legacy/);
 models.splice(1);
 assert.equal((await current()).modelCount,1);
 assert.deepEqual([...new Set(Object.values((await current()).routes).map(m=>m.model))],['muse']);
 models[0].baseUrl='https://api.openai.com/v1';
 assert.equal((await current()).enabled,false);
 assert.equal((await current()).metrics,undefined);
 await assert.rejects(service.action(parent,'expanded'),/unavailable/);
});

test('UI and slash command share session tool state and cannot switch while running',async t=>{
 const {service,commands}=setup(t);
 const first=agent('first'),other=agent('other');
 const current=async a=>(await service.snapshot(a)).localGpu;
 assert.equal((await service.action(first,'expanded')).localGpu.toolMode,'expanded');
 assert.equal((await current(other)).toolMode,'compact');
 first.status='running';
 assert.equal((await current(first)).canSwitch,false);
 await assert.rejects(service.action(first,'compact'),/idle/);
 assert.equal((await current(first)).toolMode,'expanded');
 first.status='idle';
 assert.equal(commands.get('scrum-local-tools').handler({agent:first,rawInput:'compact'}).kind,'success');
 assert.equal((await current(first)).toolMode,'compact');
 await assert.rejects(service.action(first,'arbitrary'),/Unknown/);
});

test('saving and resetting a role or shared default retains zero-config and independent overrides',async t=>{
 const {service,read}=setup(t),parent=agent('settings');
 const role=async r=>(await service.snapshot(parent)).localGpu.routes[r].model;
 const choose=(role,model)=>service.saveModel({role,reset:false,model:{provider:'lm-studio',model,reasoningEffort:'off'}});
 const reset=role=>service.saveModel({role,reset:true,model:null});
 await choose('reviewer','muse');
 assert.equal(read().default,undefined);
 assert.equal(await role('reviewer'),'muse');
 assert.equal(await role('executor'),'qwen4-35b-a3b');
 await choose('','flash');
 assert.equal(await role('executor'),'flash');
 assert.equal(await role('reviewer'),'muse');
 await reset('');
 assert.equal(await role('executor'),'qwen4-35b-a3b');
 assert.equal(await role('reviewer'),'muse');
 await reset('reviewer');
 assert.equal(await role('reviewer'),'edama');
 assert.equal((await service.snapshot(parent)).localGpu.overridden,false);
});

test('manual provider metrics are projected without private configuration and honor a disabled catalog',()=>{
 const manual={inspect:()=>({modelCount:1,headers:{SECRET:'do not expose'},metrics:{capacity:1,active:1,secret:'secret'}})};
 const local=createScrumLocalStatus({manual});
 const selected=agent('manual','ollama');
 const status=local.snapshot(selected);
 assert.equal(status.kind,'Ollama');
 assert.equal(status.source,'manual');
 assert.equal(status.metrics.active,1);
 assert.equal(status.toolMode,null);
 assert.equal(status.canSwitch,false);
 assert.doesNotMatch(JSON.stringify(status),/secret|do not expose/i);
 assert.throws(()=>local.setToolMode(selected,'compact'),/unavailable/);
});

test('the settings view and local routing omit task overrides and private provider fields',async t=>{
 const {service}=setup(t);
 const settings={roles:{reviewer:{model:'muse',provider:'lm-studio',headers:{authorization:'private-value'}}},
  tasks:{'unrelated-task':{provider:'other',model:'sensitive'}}};
 service.runtime.s.setting=()=>structuredClone(settings);
 service.remote=async()=>({workerModels:settings});
 const view=await service.settings(),snapshot=await service.snapshot(agent('parent'));
 assert.equal(view.models.roles.reviewer.model,'muse');
 assert.equal(snapshot.localGpu.routes.reviewer.model,'muse');
 assert.doesNotMatch(JSON.stringify([view,snapshot]),/private-value|unrelated-task|sensitive/);
 await assert.rejects(service.saveModel({reset:true}),/explicit shared default/);
});

test('model controls normalize supported reasoning levels even without a model-info service',async t=>{
 const {service,models}=setup(t);
 models[0].reasoningEfforts=[{id:'off'},{id:'low'},'low'];
 models[1].reasoning={efforts:{medium:{},high:{}}};
 const catalog=async()=>(await service.settings()).catalog[0].models;
 assert.deepEqual((await catalog())[0].reasoningEfforts,['off','low']);
 assert.deepEqual((await catalog())[1].reasoningEfforts,['medium','high']);
 service.ctx.llm.resolveModelInfo=async(_,id)=>{
  if(id==='muse')throw Error('offline');
  return {reasoning:{efforts:[{id:'high'}]}};
 };
 assert.deepEqual((await catalog())[0].reasoningEfforts,['off','low']);
 assert.deepEqual((await catalog())[1].reasoningEfforts,['high']);
 await assert.rejects(service.saveModel({role:'planner',model:{
  provider:'lm-studio',model:models[1].id,reasoningEffort:'medium',
 }}),/利用可能/);
});

test('only completed tool catalogs for the same session and model are reported',async()=>{
 const api=createLocalGpuApi({
  async *streamSimple(model,payload,options){
   await options.onPayload(payload,model);
   yield {type:'done',message:{usage:{input:1,cacheRead:0}}};
  },
 });
 const call=async(sessionId,n,model='muse')=>{
  for await(const chunk of api.streamSimple({id:model,maxTokens:32,provider:'studio'},
   {model,messages:[],...(n===null?{}:{tools:Array.from({length:n},()=>({type:'function'}))})},
   {sessionId}))assert.equal(chunk.type,'done');
 };
 await call('client-a',44);
 await call('client-b',194);
 await call('client-a',null);
 await call('client-a',0,'flash');
 assert.equal(api.lastToolCount('client-a','flash'),0);
 assert.equal(api.lastToolCount('client-a','muse'),44);
 assert.equal(api.lastToolCount('client-b','muse'),194);
 assert.equal(api.lastToolCount('client-a','other'),null);
 assert.equal(api.lastToolCount('unknown','muse'),null);
 assert.doesNotMatch(JSON.stringify(api.metrics()),/client-a|client-b/);
});

test('local transport compensates pi-ai safety reservation only for the inner call',async()=>{
 const seen=[];
 const api=createLocalGpuApi({async *streamSimple(model){
  seen.push(model);
  yield {type:'done',message:{usage:{input:1,cacheRead:0}}};
 }});
 const original={id:'muse',provider:'studio',api:'openai-completions',baseUrl:'http://127.0.0.1:1234/v1',contextWindow:8192,maxTokens:1024};
 const chunks=[];
 for await(const chunk of api.streamSimple(original,{model:'muse',messages:[]},{sessionId:'small'}))chunks.push(chunk);
 assert.equal(chunks[0].type,'done');
 assert.equal(seen.length,1);
 assert.equal(seen[0].contextWindow,12288);
 assert.equal(seen[0].maxTokens,1024);
 assert.equal(original.contextWindow,8192);
});

test('a late poll cannot overwrite an action, and rapid repeat input sends only one action',async t=>{
 const slow=Promise.withResolvers(),saving=Promise.withResolvers();
 let calls=0;
 const store=createSessionStore('session',{snapshot:()=>slow.promise,action:()=>{calls++;return saving.promise}});
 t.after(()=>store.dispose());
 store.subscribe(()=>{});
 const first=store.action('expanded');
 await store.action('compact');
 assert.equal(calls,1);
 saving.resolve({ok:true,value:{sessionId:'session',toolMode:'expanded'}});
 await first;
 slow.resolve({ok:true,value:{sessionId:'session',toolMode:'compact'}});
 await slow.promise;
 assert.equal(store.getSnapshot().state.toolMode,'expanded');
 assert.equal(store.getSnapshot().busy,false);
});

test('a rejected action stays visible across polls, and a failed connection removes stale activity',async t=>{
 let connected=true;
 const store=createSessionStore('session',{
  snapshot:async()=>connected?{ok:true,value:{sessionId:'session',active:true}}:{ok:false,error:{message:'lost'}},
  action:async()=>({ok:false,error:{message:'busy'}}),
 });
 t.after(()=>store.dispose());
 await store.refresh();
 await store.action('compact');
 await store.refresh();
 assert.equal(store.getSnapshot().actionError,'busy');
 assert.equal(store.getSnapshot().state.active,true);
 store.dismiss();
 assert.equal(store.getSnapshot().actionError,null);
 connected=false;
 await store.refresh();
 assert.equal(store.getSnapshot().state,null);
 assert.equal(store.getSnapshot().error,'lost');
});

test('the UI ships complete English, Japanese and Chinese copy',()=>{
 for(const locale of ['ja','zh']){
  assert.deepEqual(Object.keys(messages[locale]),Object.keys(messages.en));
  for(const text of Object.values(messages[locale]))assert.ok(text?.trim());
 }
});

test('coordinator keeps assignment-level blocking evidence when the task has empty wait fields',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'scrum-ui-status-'));
 const store=new ExecutionStore(join(dir,'db'));
 t.after(async()=>{store.close();await rm(dir,{recursive:true,force:true})});
 const {pi,io}=nativeExecution({on(){}},store);
 const runtime=new ScrumCoordinator(store,dir,pi,io);
 const parentSession='parent';
 const taskId=store.task({parentSession,cwd:dir,title:'Check notes',body:'Read source',output:'notes.md',completionCriteria:'reviewed',status:'todo'});
 const row={id:'worker',parentSession,taskId,status:'blocked',waitReason:'missing source',waitingFor:'owner'};
 store.run('INSERT INTO assignments VALUES(?,?,?,?,?,?,?,?,?)',row.id,taskId,parentSession,null,1,row.status,JSON.stringify(row),1,1);
 const read=async()=>(await runtime.handle({method:'status',parentSession})).assignments[0];
 assert.equal((await read()).waitReason,'missing source');
 assert.equal((await read()).waitingFor,'owner');
 store.run('UPDATE tasks SET waitReason=? WHERE id=?','waiting for review',taskId);
 assert.equal((await read()).waitReason,'waiting for review');
 store.run('UPDATE assignments SET status=? WHERE id=?','done',row.id);
 assert.ok(!(await read()).waitingFor);
});
