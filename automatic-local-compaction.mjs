import {modelPressurePolicy} from './compaction-hooks.mjs';

// Use a call-local receiver so simultaneous cloud calls retain native settings.
export function registerAutomaticCompaction(ctx,isLocal) {
 const engine=ctx.get?ctx.get('compaction'):ctx.compaction;
 if(!engine?.ctx||typeof engine.compactPressure!=='function'||!engine.config)return;
 const pressure=engine.compactPressure,compact=engine.compactIfNeeded;
 const receiver=async(route,signal)=>{
  const info=await ctx.llm.resolveModelInfo(route.provider,route.model,signal);
  const original=engine.config;
  const policies=original.modelPolicies||[];
  const match=item=>item.provider===route.provider&&item.model===route.model;
  const explicit=policies.find(match)||{};
  const inherited={
   ...(original.headroomTokens!==65536?{headroomTokens:original.headroomTokens}:{}),
   ...(original.thresholdRatio!==0.8?{thresholdRatio:original.thresholdRatio}:{}),
   ...explicit,
  };
  const budget=modelPressurePolicy(route,info.context?.contextWindow,route.maxTokens,inherited,info.defaultMaxTokens);
  const scoped=Object.create(engine);
  scoped.config={...original,modelPolicies:[...policies.filter(item=>!match(item)),{...explicit,...budget}]};
  scoped.ctx=new Proxy(engine.ctx,{
   get(target,name){
    if(name==='get')return key=>key==='toolResultPruner'?undefined:target.get(key);
    return Reflect.get(target,name,target);
   },
  });
  scoped.compactPressure=pressure;
  return scoped;
 };
 engine.compactPressure=async function scrumLocalPressure(agent,header,signal,below){
  const route=header?.config;
  if(!isLocal(route?.provider,route?.model))return pressure.call(this,agent,header,signal,below);
  return pressure.call(await receiver(route,signal),agent,header,signal,below);
 };
 engine.compactIfNeeded=async function(agent,trigger,signal){
  const route=agent.session.requestHeader()?.config;
  if(trigger!=='context-overflow'||!isLocal(route?.provider,route?.model))return compact.call(this,agent,trigger,signal);
  return compact.call(await receiver(route,signal),agent,trigger,signal);
 };
 ctx.effect?.(()=>()=>{engine.compactPressure=pressure;engine.compactIfNeeded=compact;});
}
