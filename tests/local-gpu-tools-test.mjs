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


test('actual 8K local slots use a minimal tool catalog and preserve role boundaries and explicit extras',()=>{
 const tightMain=[...localToolNames('main',[],{tight:true})].sort();
 assert.deepEqual(tightMain,['apply_patch','background_output','bash','edit','glob','grep','look_at','ls','read','scrum_report','scrum_review','scrum_status','scrum_verify_goal','skill','task','task_create','task_get','task_list','task_update','write']);
 assert(!localToolNames('main',[],{tight:true}).has('web_search'));
 assert(!localToolNames('main',[],{tight:true}).has('subagent'));
 assert(!localToolNames('main',[],{tight:true}).has('lsp_diagnostics'));
 assert(!localToolNames('designer',[],{tight:true}).has('web_search'));
 assert(localToolNames('designer',[],{tight:true}).has('computer'));
 assert(localToolNames('designer',[],{tight:true}).has('computer_stop'));
 assert(!localToolNames('researcher',[],{tight:true}).has('write'));
 assert(localToolNames('researcher',[],{tight:true}).has('look_at'));
 for(const name of ['custom_tool','lsp_diagnostics'])assert(localToolNames('main',[name],{tight:true}).has(name));
 assert(localToolNames('main').has('web_search'));
 assert(localToolNames('main').has('subagent'));
});

test('tool catalog applies the tight profile from the contextWindow callback and expanded overrides it',()=>{
 const names=[...new Set([...localToolNames('main'),'custom_tool','lsp_diagnostics','run_code','computer','computer_stop'])];
 const hooks=new Map(),masks=[];
 let command;
 const makeAgent=model=>({session:{id:model},status:'idle',model:{current:()=>({provider:'local-muse',model})},ctx:{tools:{
  restrict({allow}){const mask=new Set(allow);masks.push(mask);return ()=>masks.splice(masks.indexOf(mask),1);},
 }}});
 const small=makeAgent('small'),large=makeAgent('large');
 const ctx={
  tools:{schemas:()=>names.map(name=>({name}))},
  agents:{get:id=>[small,large].find(agent=>agent.session.id===id)},
  commands:{register:value=>{command=value;}},
  on:(event,fn)=>{if(event==='agent/status')hooks.set(event,fn);},
 };
 registerLocalGpuToolCatalog(ctx,{
  providers:{'local-muse':{}},
  toolCatalog:{extraTools:['custom_tool']},
  contextWindow:(provider,model)=>provider==='local-muse'?(model==='small'?8192:32768):undefined,
 });
 bindAgentRole(small,'main');bindAgentRole(large,'main');
 hooks.get('agent/status')({agent:small,status:'running'});
 const expectedTight=new Set([...localToolNames('main',[],{tight:true}),'custom_tool']);
 assert.deepEqual(masks[0],expectedTight);
 assert(!masks[0].has('web_search'));assert(!masks[0].has('lsp_diagnostics'));assert(!masks[0].has('run_code'));
 small.status='idle';
 assert.equal(command.handler({agent:small,rawInput:'expanded'}).kind,'success');
 small.status='running';
 hooks.get('agent/status')({agent:small,status:'running'});
 assert.equal(masks.length,0,'expanded releases the local mask so host permissions apply');
 small.status='idle';
 assert.equal(command.handler({agent:small,rawInput:'compact'}).kind,'success');
 small.status='running';
 hooks.get('agent/status')({agent:small,status:'running'});
 assert.deepEqual(masks[0],expectedTight);
 hooks.get('agent/status')({agent:large,status:'running'});
 assert(masks.at(-1).has('web_search'));assert(masks.at(-1).has('subagent'));
 assert(!masks.at(-1).has('lsp_diagnostics'));
 assert(masks.at(-1).has('custom_tool'));
 keepLocalGpuTools(small,['computer']);
 small.status='idle';hooks.get('agent/status')({agent:small,status:'idle'});
 small.status='running';hooks.get('agent/status')({agent:small,status:'running'});
 assert(masks.at(-1).has('computer'),'explicit kept tools survive the tight profile');
});
