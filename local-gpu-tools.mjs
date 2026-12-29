import {agentRole} from './agent-role.mjs';
import {resolveRole} from './roles.mjs';

const common='read glob grep pwd ls skill todo_write todowrite ask_user_question enter_plan_mode exit_plan_mode goal scrum_status scrum_report session_search memory_search'.split(' ');
const coding='bash write edit apply_patch hashline_read hashline_edit look_at'.split(' ');
const research='web_search web_fetch fetch_content get_search_content project_search look_at'.split(' ');
const delegation='subagent subagent_fork send_message interrupt_agent list_agents wait_agent task task_create task_get task_list task_update background_output background_cancel workpool call_omo_agent native_workflow scrum_review scrum_verify_goal team_create team_list team_get team_send team_messages team_shutdown team_delete'.split(' ');
const visual=new Set(['designer','front-end-engineer','multimodal-looker']);
const diagnostics=new Set(['executor','front-end-engineer','designer','reviewer','validator']);
const readers=new Set(['researcher','librarian','explore','reviewer','architect','validator','plan-reviewer','plan-consultant']);
const tightSelection='read glob grep ls skill bash write edit apply_patch look_at task task_create task_update task_get task_list background_output scrum_review scrum_verify_goal scrum_status scrum_report computer computer_stop'.split(' ');

export function localToolNames(role, extra=[], {tight=false}={}) {
 const canonical=resolveRole(role);
 const work=readers.has(canonical)?(canonical==='validator'?['bash']:[]):coding;
 const base=new Set([...common,...work,...research,...delegation,...(diagnostics.has(canonical)?['lsp_diagnostics']:[]),...(visual.has(canonical)?['computer','computer_stop']:[]),...extra]);
 if(!tight)return base;
 const allowed=new Set([...tightSelection.filter(name=>base.has(name)),...extra]);
 return new Set([...base].filter(name=>allowed.has(name)));
}

const selectedTools=new WeakMap();
export function keepLocalGpuTools(agent,names) {
 if(names)selectedTools.set(agent,[...names]);
 else selectedTools.delete(agent);
}

export function registerLocalGpuToolCatalog(ctx,{providers,isLocal=provider=>Object.hasOwn(providers||{},provider??''),toolCatalog={},contextWindow}) {
 if(toolCatalog===false)return;
 const active=new WeakMap(),expanded=new WeakSet();
 const extra=toolCatalog.extraTools??[];
 if(!Array.isArray(extra)||extra.some(name=>typeof name!=='string'||!name))throw Error('Local extraTools must contain tool names');
 const release=agent=>{
  const dispose=active.get(agent);
  active.delete(agent);
  dispose?.();
 };
 const refresh=(agent,status,route)=>{
  release(agent);
  if(status!=='running'||expanded.has(agent)||!isLocal(route?.provider,route?.model))return;
  // Actual 8K local slots automatically use a minimal catalog; /expanded overrides it.
  const window=contextWindow?.(route?.provider,route?.model);
  const tight=Number.isFinite(window)&&window>0&&window<=8192;
  const selected=localToolNames(agentRole(agent,'main'),[...extra,...(selectedTools.get(agent)||[])],{tight});
  // Scope-native masks intersect with existing permissions and preserve scoped tools.
  const allow=ctx.tools.schemas().map(tool=>tool.name).filter(name=>name!=='run_code'&&selected.has(name));
  active.set(agent,agent.ctx.tools.restrict({allow}));
 };
 ctx.on('agent/status',({agent,status})=>refresh(agent,status,agent.model?.current?.()));
 ctx.on('session/event',(session,event)=>{
  if(event.type!=='model/selection')return;
  const agent=ctx.agents?.get(session.id);
  if(agent?.session===session&&agent.status==='running')refresh(agent,'running',event.data);
 });
 ctx.on('agent/disposed',({agent})=>release(agent));
 function setMode(agent,mode) {
  if(!agent||!['compact','expanded'].includes(mode)||agent.status==='running')
   throw Error('Use /scrum-local-tools compact or expanded while idle.');
  if(mode==='expanded')expanded.add(agent);else expanded.delete(agent);
  return mode;
 }
 ctx.commands?.register({
  name:'scrum-local-tools',
  description:'Select compact or expanded local tool catalog for subsequent turns.',
  handler:({agent,rawInput})=>{
   try{return {kind:'success',text:'Local tool catalog: '+setMode(agent,rawInput?.trim())}}
   catch(error){return {kind:'error',text:error.message}}
  },
 });
 return {modeFor:agent=>expanded.has(agent)?'expanded':'compact',setMode};
}
