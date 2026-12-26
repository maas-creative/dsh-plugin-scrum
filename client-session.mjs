// One poll per visible session, shared by the conversation header and the sidebar.
export function createSessionStore(id,remote) {
 let value={state:null,busy:false,error:null,actionError:null};
 let epoch=0,poll=null,timer,closed=false;
 const listeners=new Set();
 const publish=patch=>{
  value={...value,...patch};
  for(const notify of listeners)notify();
 };
 function checked(reply){
  if(!reply?.ok)throw Error(reply?.error?.message||'Scrum request failed');
  if(reply.value?.sessionId!==id)throw Error('Session state mismatch');
  return reply.value;
 }
 async function refresh({force=false}={}){
  if(closed||value.busy||(!force&&poll!==null))return;
  const revision=++epoch;
  poll=revision;
  try{
   const state=checked(await remote.snapshot(id));
   if(revision===epoch)publish({state,error:null});
  }catch(error){
   if(revision===epoch)publish({state:null,error:error.message});
  }finally{
   if(poll===revision)poll=null;
  }
 }
 async function action(verb){
  if(value.busy||closed)return;
  const revision=++epoch;
  // A slow, pre-action poll cannot replace the server's confirmation.
  poll=null;
  publish({busy:true,actionError:null});
  try{
   const reply=await remote.action(id,verb);
   if(revision!==epoch)return;
   if(!reply?.ok){
    publish({actionError:reply?.error?.message||'Scrum action failed'});
    return;
   }
   publish({state:checked(reply),error:null});
  }catch(error){
   if(revision===epoch)publish({state:{sessionId:id,connected:false},error:error.message});
  }finally{
   if(!closed){
    publish({busy:false});
    if(revision!==epoch&&listeners.size)void refresh();
   }
  }
 }
 function stop(){
  clearInterval(timer);
  epoch++;
  poll=null;
 }
 function subscribe(listener){
  listeners.add(listener);
  if(listeners.size===1){
   void refresh();
   timer=setInterval(refresh,1500);
  }
  return ()=>{
   listeners.delete(listener);
   if(!listeners.size)stop();
  };
 }
 return {
  getSnapshot:()=>value,subscribe,refresh,action,isIdle:()=>!listeners.size&&!value.busy,
  dismiss:()=>publish({actionError:null}),
  dispose(){closed=true;stop();listeners.clear()},
 };
}
