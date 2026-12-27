import test from 'node:test';
import assert from 'node:assert/strict';
import {bindAgentRole} from '../agent-role.mjs';
import {keepLocalGpuTools,localToolNames,registerLocalGpuToolCatalog} from '../local-gpu-tools.mjs';

test('local masks are role-specific and expansion leaves prior permissions intact',()=>{
 const names=['read','bash','write','web_search','subagent','memory_projection','run_code'];
 const prior=new Set(['read','web_search','subagent','memory_projection']);
 const masks=new Set(),hooks=new Map();
 let command;
 const agent={session:{id:'agent'},status:'running',model:{current:()=>({provider:'local-muse'})},ctx:{tools:{
  restrict({allow}){
   const mask=new Set(allow);
   masks.add(mask);
   return ()=>masks.delete(mask);
  }
 }}};
 const ctx={
  tools:{schemas:()=>names.map(name=>({name}))},
  agents:{get:()=>agent},
  commands:{register:value=>{command=value;}},
  on:(event,fn)=>hooks.set(event,fn),
 };
 const visible=()=>[...prior].filter(name=>[...masks].every(mask=>mask.has(name)));
 registerLocalGpuToolCatalog(ctx,{providers:{'local-muse':{}}});
 bindAgentRole(agent,'researcher');
 hooks.get('agent/status')({agent,status:'running'});
 assert.deepEqual([...masks][0],new Set(['read','web_search','subagent']));
 assert.deepEqual(visible(),['read','web_search','subagent']);
 keepLocalGpuTools(agent,['memory_projection','write']);
 hooks.get('agent/status')({agent,status:'running'});
 assert.deepEqual(visible(),['read','web_search','subagent','memory_projection']);
 assert.equal(command.handler({agent,rawInput:'expanded'}).kind,'error');
 hooks.get('session/event')(agent.session,{type:'model/selection',data:{provider:'cloud'}});
 assert.deepEqual(visible(),[...prior]);
 hooks.get('agent/status')({agent,status:'idle'});
 agent.status='idle';
 assert.equal(command.handler({agent,rawInput:'expanded'}).kind,'success');
 hooks.get('agent/status')({agent,status:'running'});
 assert.deepEqual(visible(),[...prior]);
});


test('compact main delegates language-server diagnostics to specialist roles with explicit access available',()=>{
 assert.ok(localToolNames('main').has('wait_agent'));
 assert.ok(!localToolNames('main').has('lsp_diagnostics'));
 for(const role of ['executor','front-end-engineer','designer','reviewer','validator']){
  assert.ok(localToolNames(role).has('lsp_diagnostics'),role);
 }
 assert.ok(localToolNames('main',['lsp_diagnostics']).has('lsp_diagnostics'));
});
