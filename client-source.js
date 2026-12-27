import {z} from 'zod';
import {createSessionStore} from './client-session.mjs';
import {createScrumViews} from './client-view.jsx';
import {messages} from './client-messages.mjs';
import {styles} from './client-style.mjs';

const ns='scrum.ui',tabId='dsh-plugin-scrum.monitor';
const codec={mode:'strict',create:()=>z.unknown(),typeSymbol:'dsh-plugin-scrum#json'};
const parameter=(name,lookup=false)=>({
 name,wire:lookup?'agentId':name,source:lookup?'lookup':'json',
 ...(lookup?{lookup:'agent'}:{}),
 codec:{
  mode:'strict',typeSymbol:'dsh-plugin-scrum#'+name,
  create:()=>name==='body'?z.object({role:z.string(),reset:z.boolean(),model:z.unknown()}).strict():z.string(),
 },
});
const descriptors=[
 ['snapshot',[parameter('agent',true)]],
 ['action',[parameter('agent',true),parameter('verb')]],
 ['settings',[]],
 ['saveModel',[parameter('body')]],
].map(([method,parameters])=>({
 id:'dsh-plugin-scrum#scrumUi/'+method,service:'scrumUi',namespace:'scrumUi',method,
 invocation:{kind:'direct'},...(parameters.some(p=>p.lookup)?{scope:{context:'agent',wire:'agentId'}}:{}),
 parameters,result:codec,
}));

window.__ModuleLoader__.load({id:'dsh-plugin-scrum',factory(require){
 const React=require('react');
 return {inject:['slots','remote','locale','sidebarRight','sidebarRightTabs'],async apply(ctx){
  ctx.effect(()=>ctx.locale.register(ns,messages));
  const unmount=await ctx.remote.$mount({package:'dsh-plugin-scrum',descriptors});
  ctx.effect(()=>unmount);
  ctx.inject(['remote.scrumUi'],ctx=>{
   const stores=new Map();
   function useSession(id){
    const store=React.useMemo(()=>{
     if(!stores.has(id)){
      // Avoid retaining the history of every session ever visited.
      if(stores.size>=32)for(const [key,candidate] of stores){
       if(candidate.isIdle()){candidate.dispose();stores.delete(key)}
       if(stores.size<32)break;
      }
      stores.set(id,createSessionStore(id,ctx.remote.scrumUi));
     }
     return stores.get(id);
    },[id]);
    return {...React.useSyncExternalStore(store.subscribe,store.getSnapshot),store};
   }
   ctx.effect(()=>()=>{
    for(const store of stores.values())store.dispose();
    stores.clear();
   });
   if(typeof document!=='undefined')ctx.effect(()=>{
    const sheet=document.createElement('style');
    sheet.textContent=styles;
    document.head.append(sheet);
    return ()=>sheet.remove();
   });
   const {Header,Monitor,Settings}=createScrumViews(React,ctx,useSession);
   const register=(name,options,component)=>ctx.effect(()=>ctx.slots.inject(name,()=>
    ctx.slots.register({name,locale:ns,...options},component)));
   register('conversation.session.header.actions',{id:'scrum-status',order:40},Header);
   ctx.effect(()=>ctx.sidebarRightTabs.register({
    id:tabId,kind:'scrum',title:()=>ctx.locale.bind(ns)('title'),
    guide:[{id:'scrum',order:40,title:()=>ctx.locale.bind(ns)('title'),description:()=>ctx.locale.bind(ns)('open')}],
   }));
   register('sidebar.right.pane.tab',{key:tabId},Monitor);
   register('plugins.bundle.config',{key:'dsh-plugin-scrum'},Settings);
  });
 }};
}});
