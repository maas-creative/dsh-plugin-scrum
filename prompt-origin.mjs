import {resolveDefaultModel} from './models.mjs';
// The stdio bridge is host-owned. Model tool inputs never select human authority.
export function promptSource({planner,origin},sessionId){
 if(origin!==undefined&&!['human','coordinator','scheduler','worker'].includes(origin))throw Error('Unknown prompt origin');
 if(origin==='human'||origin===undefined&&!planner)return {kind:'user'};
 return {kind:'agent-message',form:'relay',senderSessionId:sessionId};
}
export function lowModel(selected={},options={}){
 if(selected.reasoningEffort!==undefined&&selected.reasoningEffort!==null&&(typeof selected.reasoningEffort!=='string'||!selected.reasoningEffort.trim()||selected.reasoningEffort.length>64))throw Error('Invalid reasoning effort');
 if(selected.provider!==undefined&&(typeof selected.provider!=='string'||!selected.provider.trim()))throw Error('Invalid provider');
 if(selected.model!==undefined&&(typeof selected.model!=='string'||!selected.model.trim()))throw Error('Invalid model');
 const base=resolveDefaultModel({settings:options.settings,config:options.config,env:options.env,parentAgent:options.parentAgent,role:options.role,category:options.category});
 const effort=selected.reasoningEffort===null?'off':(selected.reasoningEffort??base.reasoningEffort??'low');
 return {...base,...selected,provider:selected.provider||base.provider,model:selected.model||base.model,reasoningEffort:effort};
}
