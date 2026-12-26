import {Remote,TypertRemoteService} from '@deepseek-ai/dsh-typert-protocol';
import {roles,workerRoles} from './roles.mjs';
import {normalizeReasoningEfforts,saveModel,selectModel} from './models.mjs';
import {uiModel,uiWorkerModels} from './scrum-local-status.mjs';

// Public Remote markers use the SDK's decorator API, without a transpilation step.
const initializers=[];
export class ScrumUiService extends TypertRemoteService {
 constructor(ctx,remote,runtime,localStatus){super(ctx,'scrumUi');this.remote=remote;this.runtime=runtime;this.localStatus=localStatus;for(const initialize of initializers)initialize.call(this);}
 async snapshot(agent){
  if(!agent?.session?.id)throw Error('A selected session is required');
  if(!this.remote)return {connected:false,sessionId:agent.session.id};
  const state=await this.remote('status',{},agent.session.id);
  const local=this.localStatus?.snapshot(agent);
  return {
   ...state,...(state?.workerModels?{workerModels:uiWorkerModels(state.workerModels)}:{}),
   ...(local?{localGpu:local}:{}),connected:true,sessionId:agent.session.id,
  };
 }
 async action(agent,verb){
  if(!agent?.session?.id||!this.remote)throw Error('Scrum execution runtime required');
  if(verb==='compact'||verb==='expanded'){
   if(!this.localStatus)throw Error('Local tool selection unavailable');
   this.localStatus.setToolMode(agent,verb);
   return this.snapshot(agent);
  }
  const command=new Map([['enable','/hdt'],['stop','/stop-continuation'],['resume','/resume-continuation']]).get(verb);
  if(!command)throw Error('Unknown Scrum action');
  const execution=await this.ctx.commands.execute(agent,command,[],this.ctx.invocation?.signal||new AbortController().signal);
  if(execution?.result?.kind!=='success')throw Error(execution?.result.text||'Scrum command failed');
  return this.snapshot(agent);
 }
 async settings(){
  const catalog=[];
  for(const provider of this.ctx.llm.listProviders()){
   const id=provider.id||provider.name||provider.provider;
   if(!id)continue;
   try{
    const models=[];
    for(const m of await this.ctx.llm.listModels(id)){
     let reasoningEfforts=normalizeReasoningEfforts(m)??[];
     if(this.ctx.llm.resolveModelInfo){
      try{
       const info=await this.ctx.llm.resolveModelInfo(id,m.id);
       if(info?.reasoning?.efforts!=null||info?.reasoningEfforts!=null)
        reasoningEfforts=normalizeReasoningEfforts(info)??[];
      }catch{/* Retain the levels advertised by listModels when a provider is offline. */}
     }
     models.push({id:m.id,name:m.name||m.id,reasoningEfforts:[...new Set(reasoningEfforts)]});
    }
    catalog.push({provider:id,models});
   }catch{catalog.push({provider:id,models:[],unavailable:true})}
  }
  return this.modelSettings(catalog);
 }
 modelSettings(catalog){
  const models=this.runtime?.s?.setting('workerModels',{})??{};
  return {roles:workerRoles(models),mainWorker:uiModel(selectModel(models,'main')),models:uiWorkerModels(models),catalog,writable:!!this.runtime?.s};
 }
 async saveModel(body){
  if(!this.runtime?.s)throw Error('Model settings are owned by the connected Scrum host');
  if(!body||typeof body!=='object'||Array.isArray(body)||body.taskId||body.category||body.fallbacks)throw Error('This settings page accepts one role or the default model');
  if(body.reset===true&&typeof body.role!=='string')throw Error('Specify a role or an explicit shared default to reset');
  if(body.role!==undefined&&(typeof body.role!=='string'||(body.role&&body.role!=='main'&&!Object.hasOwn(roles,body.role))))throw Error('Unknown Scrum role');
  const config=await this.settings();
  saveModel(this.runtime.s,{role:body.role,reset:body.reset,model:body.model},config.catalog);
  return this.modelSettings(config.catalog);
 }
}
for(const name of ['snapshot','action','settings','saveModel'])Remote(ScrumUiService.prototype[name],{kind:'method',name,static:false,private:false,addInitializer:fn=>initializers.push(fn)});
export function registerScrumUi(ctx,remote,runtime,localStatus){return new ScrumUiService(ctx,remote,runtime,localStatus);}
