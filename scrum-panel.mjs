import {selectModel} from './models.mjs';

const modelLabel=model=>model?[model.provider,model.model].filter(Boolean).join('/')+' · '+(model.reasoningEffort||'auto'):'—';
const stringify=value=>typeof value==='object'?JSON.stringify(value):String(value);

function localRows(local) {
 if(!local)return [];
 if(!local.enabled)return ['Local GPU: OFF · '+(local.provider||'no model selected')];
 const {metrics:m}=local;
 return [
  'Local GPU: ON · '+[local.kind,local.source,local.provider,local.model].join(' · '),
  'KV hit rate: '+(m.hitRate==null?'—':(m.hitRate*100).toFixed(1)+'%')+
   ' · Mean TTFT: '+(m.averageTtftMs==null?'—':Math.round(m.averageTtftMs)+' ms'),
  'Single-flight: '+m.singleFlightWaiting+' waiting · '+m.singleFlightWaited+' total · Active: '+m.active+'/'+m.capacity,
  'Tools: '+(local.toolMode||'host default')+(local.toolMode?' · /scrum-local-tools compact|expanded':''),
  ...Object.entries(local.routes||{}).filter(([role])=>role!=='main').map(([role,model])=>role+' → '+modelLabel(model)),
 ];
}

// Native DSH command result, shared by Web and TUI. Keep the same evidence as the sidebar.
export function formatScrumPanel(state={}){
 const local=state.localGpu;
 const main=local?.routes?.main||selectModel(state.workerModels,'main');
 const rows=[
  'Scrum · HardTackle',
  'Mode: '+(state.active?'HardTackle':'normal / inactive')+' · '+(state.phase||'idle'),
  'Goal: '+(state.goal||'(none)'),
  'Concurrent workers: '+(state.concurrency||1),
  'Main Worker: '+modelLabel(main)+' · chat entry / compaction',
  'Default model: '+(local?.enabled?(local.defaultModel?modelLabel(local.defaultModel):'automatic'):modelLabel(state.workerModels?.default||selectModel())),
  'Roles: /scrum-roles',
  ...localRows(local),
 ];
 for(const a of state.assignments||[]){
  rows.push('','Execution '+(a.taskId||a.id)+' · assignment '+a.id);
  if(a.title)rows.push(a.title);
  rows.push('Role: '+(a.role||'executor')+' · model: '+modelLabel(a.model),
   'Status: '+a.status+(a.error?' · reason: '+stringify(a.error):''));
  if(a.waitReason||a.waitingFor)rows.push('Waiting: '+[a.waitReason,a.waitingFor].filter(Boolean).map(stringify).join(' · '));
  if(a.activity)rows.push('Activity: '+stringify(a.activity));
  if(a.verification)rows.push('Verification: '+stringify(a.verification));
  if(a.artifact)rows.push('Artifact: '+a.artifact.path,'SHA256: '+a.artifact.hash);
  if(a.result)rows.push('Result: '+stringify(a.result).slice(0,2000));
 }
 if(!state.assignments?.length)rows.push('No delegated workers.');
 rows.push('','Start: /hdt request','Inspect: /scrum-panel','Stop: /stop-continuation','Resume: /resume-continuation',
  'Retry: /scrum retry {"assignmentId":"ID"}','Review: /scrum-review {"assignmentId":"ID","accept":true,"hash":"SHA256","reason":"checked evidence"}',
  'Worker report and review/ready do not mean verified completion.');
 return rows.join('\n');
}

export function registerScrumPanel(ctx,remote,localStatus){
 ctx.commands.register({
  name:'scrum-panel',
  description:'Show Scrum workers, artifacts, model routing and local GPU metrics in the DSH conversation',
  handler:async({agent})=>{
   if(!agent||!remote)return {kind:'error',text:'Scrum execution runtime required'};
   try{
    const state=await remote('status',{},agent.session.id);
    return {kind:'success',text:formatScrumPanel({...state,localGpu:localStatus?.snapshot(agent)})};
   }catch(error){return {kind:'error',text:error.message}}
  },
 });
}
