import test from 'node:test';
import assert from 'node:assert/strict';
import {registerAutomaticLocalGpu} from '../automatic-local-gpu.mjs';
import {localOpenAiEndpoint} from '../local-endpoint.mjs';
import {registerAutomaticCompaction} from '../automatic-local-compaction.mjs';
import {localToolNames} from '../local-gpu-tools.mjs';
import {resolveWorkerRoute} from '../models.mjs';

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
