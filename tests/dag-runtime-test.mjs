import test from 'node:test';import assert from 'node:assert/strict';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {Store} from "../ledger.mjs";import {createDagFileStore} from "../independent/dag-engine.mjs";import {createNativeDagRuntime} from "../dag-runtime.mjs";
test('native DAG runtime exposes dependency execution and retains cleanup as completion gate',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dag-runtime-')),s=new Store(join(dir,'db'));let child=0;const runtime={s,dir,state:()=>({}),parentCwd:()=>dir,threadAdapter:{create:async()=>({sessionId:'child-'+(++child),cwd:dir}),send:async()=>({accepted:true}),waitForIdle:async()=>{},read:async()=>({messages:[{role:'assistant',content:'Observed output'}]}),interrupt:async()=>({stopped:true})}};const dag=createNativeDagRuntime(runtime);
 try{const handle=args=>dag.handle({args,parentSession:'parent'}),result=await handle({action:'start',definition:{key:'flow',name:'Flow',nodes:[{id:'a',category:'general',prompt:'Produce'},{id:'b',category:'general',prompt:'Verify',dependsOn:['a']}]}}),id=result.snapshot.runId;
 for(let n=0;n<100;n++){if((await handle({action:'inspect',run_id:id})).status==='completed')break;await new Promise(resolve=>setTimeout(resolve,10))}
 assert.equal((await handle({action:'inspect',run_id:id})).status,'completed');assert.equal(child,2);assert.equal(dag.snapshot('parent')[0].status,'verification');await handle({action:'cleanup',run_id:id});assert.equal(dag.snapshot('parent')[0].status,'done');const reopened=createNativeDagRuntime(runtime);await reopened.handle({args:{action:'attach',run_id:id},parentSession:'parent'});assert.equal(child,2);assert.equal(reopened.snapshot('parent')[0].status,'done');const pending=await reopened.manager.start({definition:{key:'recovered',name:'Recovered',nodes:[{id:'recover',category:'general',prompt:'Recover pending phase'}]},parentSessionId:'parent',rootSessionId:'parent'});createDagFileStore({project_dir:dir,task:{state_dir:join(dir,'native-dag')}}).writeCheckpoint(pending.snapshot.runId,{...reopened.manager.record(pending.snapshot.runId,'parent'),status:'paused'});await reopened.handle({args:{action:'recover'},parentSession:'parent'});let receipt;for(let n=0;n<100;n++){receipt=await reopened.handle({args:{action:'recovery_status'},parentSession:'parent'});if(receipt.status!=='running')break;await new Promise(resolve=>setTimeout(resolve,10))}assert.equal(receipt.status,'completed');assert.equal(reopened.manager.snapshot(pending.snapshot.runId,'parent').status,'completed');assert.equal(child,3);await reopened.handle({args:{action:'cleanup',run_id:pending.snapshot.runId},parentSession:'parent'});await reopened.close();await assert.rejects(dag.handle({args:{action:'inspect',run_id:id},parentSession:'other'}),/another session/);
 }finally{await dag.close();s.close();rmSync(dir,{recursive:true,force:true})}
});

test('closing host persists active DAG as paused and restart preserves owned child',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dag-shutdown-')),s=new Store(join(dir,'db'));let release;const gate=new Promise(resolve=>release=resolve);let children=0;const native={create:async()=>({sessionId:'child-'+(++children),cwd:dir}),send:async()=>({accepted:true}),waitForIdle:async()=>gate,read:async()=>({messages:[{role:'assistant',content:'Finished'}]}),interrupt:async()=>({stopped:true}),residentHandle:()=>({loaded:true})};const runtime={s,dir,state:()=>({}),parentCwd:()=>dir,threadAdapter:native},first=createNativeDagRuntime(runtime);let second;
 try{const run=await first.handle({parentSession:'parent',args:{action:'start',definition:{key:'pause',name:'Pause',nodes:[{id:'a',category:'general',prompt:'Produce'}]}}});const id=run.snapshot.runId;for(let n=0;n<100;n++){if(first.manager.record(id,'parent').nodes[0].state==='running')break;await new Promise(resolve=>setTimeout(resolve,5))}assert.equal(children,1);await first.close();assert.equal(first.manager.record(id,'parent').status,'paused');second=createNativeDagRuntime(runtime);await second.handle({parentSession:'parent',args:{action:'recover'}});release();let receipt;for(let n=0;n<100;n++){receipt=await second.handle({parentSession:'parent',args:{action:'recovery_status'}});if(receipt.status!=='running')break;await new Promise(resolve=>setTimeout(resolve,5))}assert.equal(receipt.status,'completed');assert.equal(second.manager.snapshot(id,'parent').status,'completed');assert.equal(children,1);await second.handle({parentSession:'parent',args:{action:'cleanup',run_id:id}});
 }finally{release();await second?.close();await first.close();await new Promise(resolve=>setTimeout(resolve,10));s.close();rmSync(dir,{recursive:true,force:true})}
});

test('recovery refuses a vanished child rather than accepting stale completed text',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dag-orphan-')),s=new Store(join(dir,'db'));let release;const gate=new Promise(resolve=>release=resolve);let children=0;
 const runtime={s,dir,state:()=>({}),parentCwd:()=>dir,threadAdapter:{create:async()=>({sessionId:'child-'+(++children),cwd:dir}),send:async()=>({accepted:true}),waitForIdle:async()=>gate,read:async()=>({messages:[{role:'assistant',content:'Old text'}]}),interrupt:async()=>({stopped:true})}};const first=createNativeDagRuntime(runtime);let second;
 try{const started=await first.handle({parentSession:'parent',args:{action:'start',definition:{key:'orphan',name:'Orphan',nodes:[{id:'a',category:'general',prompt:'Produce'}]}}}),id=started.snapshot.runId;for(let n=0;n<100;n++){if(first.manager.record(id,'parent').nodes[0].state==='running')break;await new Promise(resolve=>setTimeout(resolve,5))}await first.close();second=createNativeDagRuntime(runtime);await second.handle({parentSession:'parent',args:{action:'recover'}});let receipt;for(let n=0;n<100;n++){receipt=await second.handle({parentSession:'parent',args:{action:'recovery_status'}});if(receipt.status!=='running')break;await new Promise(resolve=>setTimeout(resolve,5))}assert.equal(receipt.status,'completed');const record=second.manager.snapshot(id,'parent');assert.equal(record.status,'failed');assert.equal(record.nodes[0].state,'failed');assert.equal(children,1);release();await second.handle({parentSession:'parent',args:{action:'retry',run_id:id,node_ids:['a']}});for(let n=0;n<100;n++){if(second.manager.snapshot(id,'parent').status==='completed')break;await new Promise(resolve=>setTimeout(resolve,5))}assert.equal(second.manager.snapshot(id,'parent').status,'completed');assert.equal(children,2);await second.handle({parentSession:'parent',args:{action:'cleanup',run_id:id}});
 }finally{release();await second?.close();await first.close();await new Promise(resolve=>setTimeout(resolve,10));s.close();rmSync(dir,{recursive:true,force:true})}
});

test('native DAG counts admitted independent nodes against the configured capacity',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'dag-capacity-')),s=new Store(join(dir,'db'));
 const releases=new Map();
 let children=0;
 const routes=[];
 const runtime={s,dir,state:()=>({concurrency:1}),parentCwd:()=>dir,threadAdapter:{
  create:async args=>{routes.push(args.model);return {sessionId:'child-'+(++children),cwd:dir};},
  send:async()=>({accepted:true}),
  waitForIdle:id=>new Promise(resolve=>releases.set(id,resolve)),
  read:async()=>({messages:[{role:'assistant',content:'Verified'}]}),
  interrupt:async()=>({stopped:true}),
 }};
 const dag=createNativeDagRuntime(runtime);
 const handle=args=>dag.handle({args,parentSession:'parent'});
 const until=async predicate=>{
  for(let n=0;n<100&&!predicate();n++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(predicate());
 };
 try{
  const {snapshot}=await handle({action:'start',definition:{key:'capacity',nodes:[
   {id:'a',category:'general',prompt:'One',model:'local-test/fixture'},{id:'b',category:'general',prompt:'Two'},
  ]}});
  await until(()=>releases.has('child-1'));
  assert.equal(children,1);
  releases.get('child-1')();
  await until(()=>releases.has('child-2'));
  releases.get('child-2')();
  await until(()=>dag.manager.snapshot(snapshot.runId,'parent').status==='completed');
  assert.equal(children,2);
  assert.deepEqual(routes,['local-test/fixture',undefined]);
 }finally{
  for(const release of releases.values())release();
  await dag.close();
  s.close();
  rmSync(dir,{recursive:true,force:true});
 }
});
