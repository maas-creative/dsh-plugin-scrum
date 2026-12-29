import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticLocalContextWindow,automaticLocalWorkerConfig,registerAutomaticLocalGpu} from '../automatic-local-gpu.mjs';
import {localOpenAiEndpoint} from '../local-endpoint.mjs';
import {registerAutomaticCompaction} from '../automatic-local-compaction.mjs';
import {localToolNames} from '../local-gpu-tools.mjs';
import {registerAutomaticWorkerCatalog,resolveWorkerRoute} from '../models.mjs';
import {localGpuPreset} from '../roles.mjs';
import {createModels} from '@earendil-works/pi-ai';

test('automatic endpoint detection uses literal local addresses and only expected URL forms',()=>{
 for(const url of ['http://localhost:1234/v1','http://127.0.0.1/v1','http://10.2.3.4/v1','http://172.31.1.1/v1','http://192.168.1.1/v1','http://[::1]/v1','https://[fd12::abcd]/v1'])assert.ok(localOpenAiEndpoint(url),url);
 for(const url of ['https://localhost.evil.example/v1','https://evil.example/localhost','http://localhost@evil.example','http://localhost:1234/v1?secret=x','http://%6cocalhost/v1','http://2130706433/v1','http://127.1/v1','http://172.32.1.1','http://[2001:db8::1]/v1','file://localhost/v1','http://localhost\\@example.net'])assert.equal(localOpenAiEndpoint(url),null,url);
});

test('mixed standard routes preserve cloud dispatch and update same-provider role candidates',()=>{
 const chosen={id:'qwen',provider:'desk',api:'openai-completions',baseUrl:'http://localhost:1234/v1'};
 const muse={...chosen,id:'muse',input:['text','image']};
 const fake={id:'gpt',provider:'cloud',api:'openai-completions',baseUrl:'https://localhost.evil.example/v1'};
 const returned={unchanged:true},calls=[];
 const make=initial=>{
  let declared=[...initial];
  const byId=new Map();
  const descriptor=provider=>({id:provider,auth:{},streamSimple(...args){calls.push(args);return returned;}});
  const profiles=new Map([...new Set(declared.map(model=>model.provider))].map(provider=>[provider,{piProvider:descriptor(provider)}]));
  const models={
   getModels:provider=>declared.filter(model=>model.provider===provider),
   getModel:(provider,id)=>declared.find(model=>model.provider===provider&&model.id===id),
   setProvider:provider=>byId.set(provider.id,provider),
  };
  for(const {piProvider} of profiles.values())models.setProvider(piProvider);
  const snapshot={profiles,models},adapter={current:()=>snapshot,config:{profiles:()=>profiles},modelInfo:()=>({}),};
  return {adapter,byId,profiles,snapshot,update:items=>{declared=items;}};
 };
 const mixed=make([chosen,muse,fake]);
 const llm={adapters:new Map([['desk',{adapter:mixed.adapter}],['cloud',{adapter:mixed.adapter}]])};
 let dispose;
 const listeners=new Map(),ctx={llm,on:(event,handler)=>listeners.set(event,handler),effect:fn=>{dispose=fn();}};
 const enabled=registerAutomaticLocalGpu(ctx,{compaction:false});
 try{
  mixed.adapter.current();
  const cloud=mixed.byId.get('cloud');
  assert.equal(cloud,mixed.profiles.get('cloud').piProvider);
  const options={reasoning:'high'};
  assert.equal(cloud.streamSimple(fake,{},options),returned);
  assert.equal(calls[0][2],options);
  assert.equal(enabled('cloud','gpt'),false);
  const parent=options=>({options});
  const resolve=(selected,role)=>resolveWorkerRoute({parentAgent:parent(selected),role,env:{}});
  assert.equal(resolve({provider:'desk',model:'qwen'},'designer').model,'muse');
  assert.equal(resolve({provider:'cloud',model:'gpt',reasoningEffort:'high'},'designer').provider,'cloud');
  mixed.update([chosen,fake]);
  assert.equal(resolve({provider:'desk',model:'qwen'},'designer').model,'qwen');
  assert.equal(enabled('desk','unknown'),false);
  assert.equal(localToolNames('executor').has('wait_agent'),true);
 }finally{dispose();}
});

test('automatic role selection distinguishes Qwen4 from Qwen Flash regardless of catalog order',()=>{
 const provider='desk-four';
 let entries=Object.values(localGpuPreset).map(({name,input})=>({provider,id:name,input}));
 const parentAgent={options:{provider,model:localGpuPreset.muse.name}};
 const remove=registerAutomaticWorkerCatalog(name=>name===provider?entries:[]);
 const select=(role,overrides)=>resolveWorkerRoute({role,parentAgent,env:{},...overrides}).model;
 try{
  for(const order of [entries,entries.slice().reverse()]){
   entries=order;
   for(const {name,roles} of Object.values(localGpuPreset)){
    for(const role of roles)assert.equal(select(role),role==='main'?parentAgent.options.model:name,role);
   }
   assert.equal(select('executor',{model:localGpuPreset.edama.name}),localGpuPreset.edama.name);
  }
  entries=['Qwen3.8-Flash-Next-Q4','Qwen4-35B-A3B-BooksAll-v3-Q4_K_M.gguf'].map(id=>({provider,id}));
  parentAgent.options.model=entries[0].id;
  assert.equal(select('executor'),entries[1].id);
  assert.equal(select('architect'),entries[0].id);
 }finally{remove();}
});

test('automatic worker and parent limits preserve model settings independently of generic DSH defaults',()=>{
 const id='desk-limits';
 const entries=[
  {id:'default',contextWindow:1000000,maxTokens:128000},
  {id:'output-only',contextWindow:1000000,maxTokens:512},
  {id:'small',contextWindow:8192,maxTokens:128000},
  {id:'long',contextWindow:262144,maxTokens:4096},
  {id:'custom',contextWindow:1000000,maxTokens:128000},
 ].map(entry=>({...entry,api:'openai-completions',baseUrl:'http://localhost:1234/v1',provider:id}));
 const models=createModels(),piProvider={id,getModels:()=>entries};
 models.setProvider(piProvider);
 const configuredMaxTokens=new Map([['output-only',512],['long',4096],['custom',128000]]);
 const profiles=new Map([[id,{piProvider,defaultContextWindow:1000000,defaultMaxTokens:128000,configuredMaxTokens,modelOverrides:{custom:{contextWindow:1000000}}}]]);
 const snapshot={models,profiles};
 const adapter={current:()=>snapshot,config:{profiles:()=>profiles},modelInfo:(_snapshot,_id,model)=>({defaultMaxTokens:configuredMaxTokens.get(model)})};
 const llm={adapters:new Map([[id,{adapter}]])};
 let dispose;
 const ctx={llm,on:()=>{},effect:install=>{dispose=install();}};
 registerAutomaticLocalGpu(ctx,{compaction:false});
 try{
  for(const [name,window,output] of [['default',32768,2048],['output-only',32768,512],['small',8192,2048],['long',262144,4096],['custom',1000000,128000]]){
   const parent=adapter.modelInfo(adapter.current(),id,name);
   const [worker]=automaticLocalWorkerConfig(ctx,id,name).models;
   assert.deepEqual([parent.context.contextWindow,parent.defaultMaxTokens],[window,output],name);
   assert.deepEqual([worker.contextWindow,worker.maxTokens],[window,output],name);
  }
 }finally{dispose();}
});

test('disabling automatic optimization restores the live model registry without overwriting a newer provider',()=>{
 const descriptor={provider:'desk',id:'model',api:'openai-completions',baseUrl:'http://localhost:1234/v1'};
 const native={id:descriptor.provider,getModels:()=>[descriptor],streamSimple(){throw Error('no network expected');}};
 const profiles=new Map([[native.id,{piProvider:native}]]);
 const models=createModels();
 models.setProvider(native);
 const snapshot={models,profiles},current=()=>snapshot;
 const adapter={current,config:{profiles:()=>profiles},modelInfo:()=>({})};
 const llm={adapters:new Map([[native.id,{adapter}]])};
 let dispose;
 const ctx={llm,on:()=>{},effect:install=>{dispose=install();}};
 for(const changed of [false,true]){
  registerAutomaticLocalGpu(ctx,{compaction:false});
  const wrapped=adapter.current().models.getProvider(native.id);
  assert.notEqual(wrapped,native);
  const replacement=changed?{...native,name:'updated by host'}:native;
  if(changed)models.setProvider(replacement);
  dispose();
  assert.equal(adapter.current,current);
  assert.equal(adapter.current().models.getProvider(native.id),replacement);
 }
});

test('native compaction receives local pressure headroom and skips only the local pruner',async()=>{
 const marker={kind:'pruner'},seen=[];
 const engine={
  ctx:{get:()=>marker},
  config:{thresholdRatio:.8,headroomTokens:65536,modelPolicies:[]},
  async compactPressure(_agent,header){
   seen.push({target:header.config,pruner:this.ctx.get('toolResultPruner'),policies:this.config.modelPolicies});
   return null;
  },
  async compactIfNeeded(agent,trigger,signal){
   return this.compactPressure(agent,agent.session.requestHeader(),signal);
  },
 };
 const ctx={compaction:engine,llm:{resolveModelInfo:async()=>({context:{contextWindow:32768},defaultMaxTokens:1024})}};
 registerAutomaticCompaction(ctx,provider=>provider==='desk');
 const request=provider=>({session:{requestHeader:()=>({config:{provider,model:'test',maxTokens:1024}})}});
 await Promise.all(['desk','cloud'].map(provider=>engine.compactIfNeeded(request(provider),'pressure')));
 assert.equal(seen.find(item=>item.target.provider==='desk').pruner,undefined);
 const [policy]=seen.find(item=>item.target.provider==='desk').policies;
 assert.ok(policy.headroomTokens<32768-1024);
 assert.equal(seen.find(item=>item.target.provider==='cloud').pruner,marker);
 assert.deepEqual(engine.config.modelPolicies,[]);
});


test('prepared calls apply automatic local limits and reasoning fallback for rc.3 adapters',async()=>{
 const id='desk-rc3';
 const descriptor={id:'model',provider:id,api:'openai-completions',baseUrl:'http://localhost:1234/v1',contextWindow:1000000,maxTokens:128000};
 const curated={id:'curated',provider:id,api:'openai-completions',baseUrl:'http://localhost:1234/v1',contextWindow:65536,maxTokens:4096};
 const native={id,getModels:()=>[descriptor,curated],streamSimple(){throw Error('no network expected');}};
 const profiles=new Map([[id,{piProvider:native,defaultContextWindow:1000000,defaultMaxTokens:128000}]]);
 const models=createModels();
 models.setProvider(native);
 const snapshot={models,profiles};
 const originalPrepareCall=async function(provider,model){
  return {model:{context:{contextWindow:1000000},defaultMaxTokens:128000,reasoning:undefined},target:[provider,model]};
 };
 const adapter={current:()=>snapshot,config:{profiles:()=>profiles},modelInfo:()=>({}),prepareCall:originalPrepareCall};
 const llm={adapters:new Map([[id,{adapter}]])};
 let dispose;
 const ctx={llm,on:()=>{},effect:install=>{dispose=install();}};
 registerAutomaticLocalGpu(ctx,{compaction:false});
 try{
  assert.notEqual(adapter.prepareCall,originalPrepareCall);
  const prepared=await adapter.prepareCall(id,'model');
  assert.deepEqual(prepared.target,[id,'model']);
  assert.equal(prepared.model.context.contextWindow,32768);
  assert.equal(prepared.model.defaultMaxTokens,2048);
  assert.deepEqual(prepared.model.reasoning,{efforts:[{id:'off',name:'Off'}],defaultEffort:'off'});
  assert.equal(automaticLocalContextWindow(ctx,id,'model'),32768);
  assert.equal(automaticLocalContextWindow(ctx,id,'curated'),65536);
  assert.equal(automaticLocalContextWindow(ctx,id,'missing'),undefined);
 }finally{dispose();}
 assert.equal(adapter.prepareCall,originalPrepareCall);
 assert.equal(automaticLocalContextWindow(ctx,id,'model'),undefined);
});

test('prepared call wrapping preserves existing reasoning metadata and skips cloud routes',async()=>{
 const id='desk-reasoning';
 const local={id:'local',provider:id,api:'openai-completions',baseUrl:'http://localhost:1234/v1',contextWindow:65536,maxTokens:4096};
 const cloud={id:'cloud',provider:id,api:'openai-completions',baseUrl:'https://api.example.com/v1',contextWindow:65536,maxTokens:4096};
 const native={id,getModels:()=>[local,cloud],streamSimple(){throw Error('no network expected');}};
 const profiles=new Map([[id,{piProvider:native,defaultContextWindow:1000000,defaultMaxTokens:128000}]]);
 const models=createModels();models.setProvider(native);
 const snapshot={models,profiles};
 const reasoning={efforts:[{id:'low',name:'Low'}],defaultEffort:'low'};
 const originalPrepareCall=async function(provider,model){
  return {model:{context:{contextWindow:1000000},defaultMaxTokens:128000,...(model==='local'?{reasoning}:{})}};
 };
 const adapter={current:()=>snapshot,config:{profiles:()=>profiles},modelInfo:()=>({}),prepareCall:originalPrepareCall};
 const llm={adapters:new Map([[id,{adapter}]])};
 let dispose;
 const ctx={llm,on:()=>{},effect:install=>{dispose=install();}};
 registerAutomaticLocalGpu(ctx,{compaction:false});
 try{
  const localPrepared=await adapter.prepareCall(id,'local');
  assert.equal(localPrepared.model.context.contextWindow,65536);
  assert.equal(localPrepared.model.defaultMaxTokens,4096);
  assert.equal(localPrepared.model.reasoning,reasoning);
  const cloudPrepared=await adapter.prepareCall(id,'cloud');
  assert.equal(cloudPrepared.model.context.contextWindow,1000000);
  assert.equal(cloudPrepared.model.defaultMaxTokens,128000);
  assert.equal(cloudPrepared.model.reasoning,undefined);
 }finally{dispose();}
});
