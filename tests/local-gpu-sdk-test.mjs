import {createServer} from 'node:http';
import {writeFileSync,readFileSync,existsSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
async function runSdk(compact,{standard=false,multiple=false,authenticated=false,limits=true}={}){
const root=fileURLToPath(new URL('../',import.meta.url)),dir=mkdtempSync(join(tmpdir(),'scrum-gpu-sdk-'));
const provider=standard?'workstation':'local-scrum-fixture';
const native=join(dirname(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json')),'lib','bin.js');
const home=dir+'/dsh';
mkdirSync(home,{recursive:true});
const seen=[],listing=[],requestHeaders=[];
const standardCompact=standard&&compact;
const advertised=[{id:'fixture'},...(multiple?[{id:'muse-render'}]:[])];
writeFileSync(join(dir,'fixture-data.txt'),'SDK_NATIVE_READ_FIXTURE_721');
const server=createServer(async(req,res)=>{
 if(req.method==='GET'&&req.url==='/v1/models'){listing.push(req.headers.authorization);res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({data:advertised}));return;}
 requestHeaders.push(req.headers);
 const chunks=[];
 for await(const data of req)chunks.push(data);
 seen.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
 res.writeHead(200,{'content-type':'text/event-stream'});
 const frame=(delta,finish_reason)=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n';
 if(seen.length===1){
  const tool_calls=[{index:0,id:'fixture-read',type:'function',function:{name:'read',arguments:JSON.stringify({file_path:join(dir,'fixture-data.txt')})}}];
  res.end(frame({tool_calls},null)+frame({},'tool_calls')+'data: [DONE]\n\n');
 }else res.end(frame({content:'MOCK_RUNTIME_STREAM_OK'},null)+frame({},'stop')+'data: [DONE]\n\n');
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const patch=dir+'/patch.yml';
const baseURL='http://127.0.0.1:'+server.address().port+'/v1';
const standardConfig=standard?`- id: llm-pi-ai
  config:
    providers:
      workstation:
        api: openai-completions
        baseURL: ${baseURL}
        ${authenticated?'apiKeyEnv: SCRUM_FIXTURE_KEY':''}
        models:
          ${limits?'- {id: fixture, contextWindow: 32768, maxTokens: 2048, reasoningEfforts: {off: null, low: low}}':'- {id: fixture}'}
          ${multiple?'- {id: muse-render, contextWindow: 32768, maxTokens: 2048}':''}
`:'';
const compactionConfig=standard?'':`- id: compaction-basic
  disabled: true
`;
const witness=join(dir,'witness.mjs'),proof=join(dir,'witness.json');
if(standard)writeFileSync(witness,`
import {writeFileSync} from 'node:fs';
import {roles,localGpuPreset} from ${JSON.stringify(new URL('../roles.mjs',import.meta.url).href)};
import {resolveWorkerRoute} from ${JSON.stringify(new URL('../models.mjs',import.meta.url).href)};
export const inject=['llm','compaction'];
export function apply(ctx){
 let checked=false;
 ctx.on('agent/status',({agent,status})=>{
  if(checked||status!=='running'||agent.model.current()?.provider!=='workstation')return;
  checked=true;
  void (async()=>{
   const models=await ctx.llm.discoverModels('llm-pi-ai',{provider:'workstation',baseURL:${JSON.stringify(baseURL)},api:'openai-completions'});
   const designer=resolveWorkerRoute({parentAgent:agent,role:'designer'});
   const executor=resolveWorkerRoute({parentAgent:agent,role:'executor'});
   const allRoles=[...new Set([...Object.keys(roles),...Object.values(localGpuPreset).flatMap(preset=>preset.roles)])];
   const allRoutes=allRoles.map(role=>resolveWorkerRoute({parentAgent:agent,role}));
   const info=await ctx.llm.resolveModelInfo('workstation','fixture');
   writeFileSync(${JSON.stringify(proof)},JSON.stringify({models:models.map(item=>item.id),designer,executor,allRoutes,pressure:ctx.compaction.compactPressure.name,contextWindow:info.context.contextWindow,maxTokens:info.defaultMaxTokens}));
  })();
 });
}
`);
const witnessPlugin=standard?`    - id: local-fixture-witness
      name: ${JSON.stringify(witness)}
`:'';
const ready=join(dir,'ready'),readyPlugin=join(dir,'ready.mjs');
writeFileSync(readyPlugin,`
import {writeFileSync} from 'node:fs';
export const inject=['commands','llm'];
export function apply(ctx){
 const timer=setInterval(()=>{
  if(ctx.llm.listProviders().some(p=>p.id===${JSON.stringify(provider)})&&ctx.commands.list().some(c=>c.name==='scrum-roles')){
   writeFileSync(${JSON.stringify(ready)},'ready');
   clearInterval(timer);
  }
 },10);
 timer.unref();
 ctx.effect(()=>()=>clearInterval(timer));
}
`);
const readyEntry=`    - id: local-fixture-ready
      name: ${JSON.stringify(readyPlugin)}
`;
const compactionPlugin=standard?'':`    - id: scrum-compaction
      name: ${JSON.stringify(root+'/compaction-hooks.mjs')}
      config:
        preserveKvCache: false
        preferWorkRouteForSummary: true
        deferWarmCache: false
        allowAllCacheDeferRoutes: true
`;
const localConfig=standard?(compact?'':'        localOptimization: false'):`        localGpu:
          toolCatalog: ${compact?'{}':'false'}
          providers:
            local-scrum-fixture:
              baseURL: ${baseURL}
              models:
                - id: fixture
                  preset: muse
                  reasoning: true
                  reasoningEfforts: {low: low}
                  compat: {supportsReasoningEffort: true, thinkingFormat: openai}
                  contextWindow: 32768
                  maxTokens: 2048`;
writeFileSync(patch,`${standardConfig}- id: agent-default-model
  config:
    provider: ${provider}
    model: fixture
${compactionConfig}- id: credentials
  disabled: false
- insert:
${compactionPlugin}    - id: scrum
      name: ${JSON.stringify(root+'/lifecycle-entry.mjs')}
      config:
        standalone: true
        lifecycle:
          onboardingDisabled: true
          interactive: false
          telemetry:
            enabled: false
${localConfig}
${witnessPlugin}${readyEntry}`);
const child=spawn(process.execPath,[native,'--profile','sdk','--patch',patch],{cwd:dir,env:{...process.env,HOME:home,DSH_HOME:home,DSH_WORK_CWD:dir,DSH_SCRUM_SOCKET:'',DSH_SCRUM_TOKEN:'',SCRUM_FIXTURE_KEY:'fixture-only-key'},stdio:['pipe','pipe','pipe']});
const pending=new Map();
let stderr='',buffer='',reply=false,signalReply;
const replyReceived=new Promise(resolve=>signalReply=resolve);
let num=0,turns=0;
child.stderr.on('data',data=>stderr+=data);
child.stdout.on('data',data=>{
 buffer+=data;
 for(let nl;(nl=buffer.indexOf('\n'))>=0;){
  const line=buffer.slice(0,nl);buffer=buffer.slice(nl+1);
  let message;
  try{message=JSON.parse(line)}catch{continue;}
  if(message.params?.event?.type==='turn/end')turns++;
  if(line.includes('MOCK_RUNTIME_STREAM_OK')){reply=true;signalReply();}
  const callbacks=pending.get(message.id);
  if(callbacks){pending.delete(message.id);if(message.error)callbacks.reject(Error(message.error.message));else callbacks.resolve(message.result);}
 }
});
const call=(method,params)=>new Promise((resolve,reject)=>{
 const id=++num;
 pending.set(id,{resolve,reject});
 child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
});
const stopped=once(child,'exit');
const end=new Promise((_,reject)=>{
 stopped.then(([code])=>reject(Error('native DSH exited '+code)));
});
let timer;
const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('native smoke timed out')),26000);});
try{
 await Promise.race([(async()=>{
  for(let attempt=0;attempt<500&&!existsSync(ready);attempt++)await new Promise(resolve=>setTimeout(resolve,10));
  assert.ok(existsSync(ready),'SDK loaded Scrum and the configured provider');
  await call('initialize',{cwd:dir,provider,model:'fixture',...(limits?{reasoningEffort:'low',maxTokens:256}:{})});
  await call('session/prompt',{sessionId:'local-gpu-fixture',contentBlocks:[{type:'text',text:'Return the fixture answer.'}]});
  await replyReceived;
  if(standard&&compact){
   for(let attempt=0;attempt<300&&turns<1;attempt++)await new Promise(resolve=>setTimeout(resolve,10));
   assert.equal(turns,1);
   await call('session/prompt',{sessionId:'local-gpu-fixture',contentBlocks:[{type:'text',text:'Confirm again.'}]});
   for(let attempt=0;attempt<300&&turns<2;attempt++)await new Promise(resolve=>setTimeout(resolve,10));
   assert.equal(turns,2);
  }
 })(),end,timeout]);
 assert.equal(seen.length,standardCompact?3:2);
 if(standard){
  for(const headers of requestHeaders)assert.equal(headers.authorization,authenticated?'Bearer fixture-only-key':undefined);
 }
 if(standard){
  const witness=JSON.parse(readFileSync(proof,'utf8'));
  assert.deepEqual(witness.models,advertised.map(model=>model.id));
  assert.equal(witness.designer.model,multiple?'muse-render':'fixture');
  assert.equal(witness.executor.model,'fixture');
  if(!limits){
   assert.equal(witness.contextWindow,32768);
   assert.equal(witness.maxTokens,2048);
   assert.equal(seen[0].max_tokens??seen[0].max_completion_tokens,2048);
  }
  if(compact)assert.equal(witness.pressure,'scrumLocalPressure');
  else assert.notEqual(witness.pressure,'scrumLocalPressure');
  if(!multiple)for(const route of witness.allRoutes)assert.deepEqual([route.provider,route.model],['workstation','fixture']);
  assert.deepEqual(listing,[authenticated?'Bearer fixture-only-key':undefined]);
 }

 if(standardCompact){
  const names=seen[0].tools.map(tool=>tool.function.name);
  assert.equal(names.length,45);
  for(const name of ['read','edit','bash','subagent','list_agents'])assert.ok(names.includes(name),name);
  assert.ok(!names.includes('lsp_diagnostics'));
 }
 if(!standard){assert.equal(seen[0].reasoning_effort,'low');assert.equal(seen[1].reasoning_effort,'low');}
 assert.ok(seen[1].messages.some(message=>message.role==='tool'&&JSON.stringify(message).includes('SDK_NATIVE_READ_FIXTURE_721')));
 for(const request of seen.slice(1))assert.deepEqual(request.tools,seen[0].tools);
 const prefix=value=>JSON.stringify(value.messages.slice(0,1));
 for(const request of seen.slice(1)){
  assert.equal(prefix(request),prefix(seen[0]));
  assert.equal(request.prompt_cache_key,seen[0].prompt_cache_key);
 }
 if(!standard||compact){assert.equal(seen[0].cache_prompt,true);assert.match(seen[0].prompt_cache_key,/^[a-f0-9]{64}$/);}
 else assert.equal(seen[0].cache_prompt,undefined);
 assert.equal(reply,true);
 return {tools:seen[0].tools.length,toolBytes:Buffer.byteLength(JSON.stringify(seen[0].tools)),bodyBytes:Buffer.byteLength(JSON.stringify(seen[0]))};
}catch(error){
 throw Error(error.message+(stderr?'\n'+stderr:''),{cause:error});
}finally{
 clearTimeout(timer);
 child.kill();
 await stopped;
 server.closeAllConnections();
 await new Promise(resolve=>server.close(resolve));
 rmSync(dir,{recursive:true,force:true});
}
}
test('SDK transmits Muse low, executes read and preserves the compact catalog across steps',async t=>{
 const full=await runSdk(false),compact=await runSdk(true);
 t.diagnostic(JSON.stringify({full,compact}));
 assert.ok(compact.tools<full.tools/2);
 assert.ok(compact.toolBytes<full.toolBytes/2);
 assert.ok(compact.bodyBytes<full.bodyBytes);
});

test('SDK standard OpenAI registration automatically optimizes only when enabled',async t=>{
 const full=await runSdk(false,{standard:true,authenticated:true}),compact=await runSdk(true,{standard:true,authenticated:true});
 t.diagnostic(JSON.stringify({full,compact}));
 assert.ok(compact.tools<full.tools/2);
});

test('SDK standard unauthenticated provider uses its live multimodel discovery and same-provider role routes',async()=>{
 await runSdk(true,{standard:true,multiple:true});
});

test('SDK standard local registration with only a model ID gets a 32K window and bounded output',async()=>{
 await runSdk(true,{standard:true,limits:false});
});
