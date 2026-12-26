import test from 'node:test';
import assert from 'node:assert/strict';
import {registerContext} from '../context.mjs';

test('goal usage changes preserve the serialized runtime snapshot and accepted request prefix',async()=>{
 const session={id:'prefix',header:{cwd:process.cwd()}}, agent={session};
 const hooks=new Map();
 const ctx={on:(name,fn)=>hooks.set(name,fn),commands:{list:()=>[],register(){}},
  tools:{schemas:()=>[{name:'scrum_status'}]},systemPrompt:{context(){},section(){}}};
 let state={goal:'Verify GPU use',startedAt:123,tokensUsed:100,timeUsedSeconds:1,usageAvailability:'complete'};
 let unavailable=false;
 registerContext(ctx,async()=>{if(unavailable)throw Error('Transient ledger error');return state;});
 const snapshot=async()=>JSON.stringify((await hooks.get('system-prompt/assemble')({}, {agent},async()=>({
  contexts:[{name:'fixed',text:'Project context'},{name:'scrum:goal-usage-status',text:'stale'}],
 }))).contexts);
 const history=[];
 let prior;
 const step=async()=>{
  const current=await snapshot();
  if(current!==prior){history.push(current);prior=current;}
  history.push('step');
  return Buffer.from(history.join('\n'));
 };
 const first=await step();
 state={...state,tokensUsed:780,timeUsedSeconds:3,usageAvailability:'partial'};
 const next=await step();
 assert.ok(next.subarray(0,first.length).equals(first));
 assert.equal(history.filter(value=>value.includes('Project context')).length,1);
 assert.doesNotMatch(next.toString(),/stale|tokensUsed|timeUsedSeconds/);
 unavailable=true;
 assert.ok((await step()).subarray(0,next.length).equals(next));
 assert.equal(history.filter(value=>value.includes('Project context')).length,1);
 unavailable=false;
 state={...state,goal:'Verify refreshed route',startedAt:456};
 assert.match((await step()).toString(),/Verify refreshed route/);
 assert.equal(history.filter(value=>value.includes('Project context')).length,2);
 prior=undefined;
 history.length=0;
 assert.match((await step()).toString(),/Verify refreshed route/);
 assert.equal(history.filter(value=>value.includes('Project context')).length,1);
});
