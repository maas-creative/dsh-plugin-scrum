import {isLocalGpuProvider} from './models.mjs';
// One conservative deferral avoids discarding a demonstrably warm prefix.
// Missing measurements never count as a hit; overflow and manual paths bypass this.
export function isCacheDeferEligibleRoute(route,{eligibleRoutes,allowAllRoutes=false}={}){
 if(!route||typeof route.provider!=='string'||!route.provider.trim()||typeof route.model!=='string'||!route.model.trim())return false;
 if(allowAllRoutes===true)return true;
 if(typeof eligibleRoutes==='function')return Boolean(eligibleRoutes(route));
 if(Array.isArray(eligibleRoutes)&&eligibleRoutes.length)return eligibleRoutes.some(entry=>entry&&(!entry.provider||entry.provider===route.provider)&&(!entry.model||entry.model===route.model));
 return isLocalGpuProvider(route.provider);
}
export function shouldDeferForCache({route,events,currentTokens,contextWindow,maxTokens,pressureThreshold,alreadyDeferred,eligibleRoutes,allowAllRoutes=false}){
 if(alreadyDeferred||!isCacheDeferEligibleRoute(route,{eligibleRoutes,allowAllRoutes})||!Number.isSafeInteger(currentTokens)||currentTokens<0||!Number.isSafeInteger(contextWindow)||contextWindow<=0||!Number.isSafeInteger(maxTokens)||maxTokens<=0||!Number.isSafeInteger(pressureThreshold)||currentTokens<pressureThreshold||!Array.isArray(events))return false;
 const boundary=events.findLastIndex(e=>e.type==='compaction/end'||e.type==='request/header');
 if(boundary>=0&&events[boundary]?.type==='request/header'){
  const headerConfig=events[boundary]?.data?.config;
  if(headerConfig?.provider&&headerConfig.provider!==route.provider||headerConfig?.model&&headerConfig.model!==route.model)return false;
 }
 const calls=events.slice(boundary+1).filter(e=>e.type==='assistant/message'&&e.data?.usage).slice(-2);
 if(calls.length!==2)return false;
 const [previous,last]=calls.map(e=>e.data.usage),valid=u=>Number.isSafeInteger(u.totalTokens)&&Number.isSafeInteger(u.outputTokens)&&Number.isSafeInteger(u.inputTokens)&&u.totalTokens>=u.outputTokens&&u.inputTokens>=0;
 if(!valid(previous)||!valid(last)||!Number.isSafeInteger(last.cacheReadTokens)||last.cacheReadTokens<=last.inputTokens)return false;
 const previousPrompt=previous.totalTokens-previous.outputTokens,lastPrompt=last.totalTokens-last.outputTokens;
 if(last.cacheReadTokens>lastPrompt||last.inputTokens+last.cacheReadTokens>lastPrompt)return false;
 const growth=Math.max(0,lastPrompt-previousPrompt,currentTokens-lastPrompt);
 const reserve=maxTokens+Math.max(maxTokens,growth);
 return Number.isSafeInteger(reserve)&&currentTokens+reserve<contextWindow;
}
