import {createServer} from 'node:http';
import {writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
async function runSdk(compact){
const root=fileURLToPath(new URL('../',import.meta.url)),dir=mkdtempSync(join(tmpdir(),'scrum-gpu-sdk-'));
const native=join(dirname(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json')),'lib','bin.js');
const home=dir+'/dsh';
mkdirSync(home,{recursive:true});
const seen=[];
writeFileSync(join(dir,'fixture-data.txt'),'SDK_NATIVE_READ_FIXTURE_721');
const server=createServer(async(req,res)=>{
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
writeFileSync(patch,`- id: agent-default-model
  config:
    provider: local-scrum-fixture
    model: fixture
- id: compaction-basic
  disabled: true
- id: credentials
  disabled: false
- insert:
    - id: scrum-compaction
      name: ${JSON.stringify(root+'/compaction-hooks.mjs')}
      config:
        preserveKvCache: false
        preferWorkRouteForSummary: true
        deferWarmCache: false
        allowAllCacheDeferRoutes: true
    - id: scrum
      name: ${JSON.stringify(root+'/lifecycle-entry.mjs')}
      config:
        standalone: true
        lifecycle:
          onboardingDisabled: true
          interactive: false
          telemetry:
            enabled: false
        localGpu:
          toolCatalog: ${compact?"{}":"false"}
          providers:
            local-scrum-fixture:
              baseURL: http://127.0.0.1:${server.address().port}/v1
              models:
                - id: fixture
                  preset: muse
                  reasoning: true
                  reasoningEfforts: {low: low}
                  compat: {supportsReasoningEffort: true, thinkingFormat: openai}
                  contextWindow: 32768
                  maxTokens: 2048
`);
const child=spawn(process.execPath,[native,'--profile','sdk','--patch',patch],{cwd:dir,env:{...process.env,DSH_HOME:home,DSH_WORK_CWD:dir,DSH_SCRUM_SOCKET:'',DSH_SCRUM_TOKEN:'',SCRUM_LOCAL_GPU_ROUTES:'{"qwen":"local-scrum-fixture/fixture"}'},stdio:['pipe','pipe','pipe']});
const pending=new Map();
let stderr='',buffer='',reply=false,signalReply;
const replyReceived=new Promise(resolve=>signalReply=resolve);
let num=0;
child.stderr.on('data',data=>stderr+=data);
child.stdout.on('data',data=>{
 buffer+=data;
 for(let nl;(nl=buffer.indexOf('\n'))>=0;){
  const line=buffer.slice(0,nl);buffer=buffer.slice(nl+1);
  let message;
  try{message=JSON.parse(line)}catch{continue;}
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
const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('native smoke timed out')),18000);});
try{
 await Promise.race([(async()=>{
  await call('initialize',{cwd:dir,provider:'local-scrum-fixture',model:'fixture',reasoningEffort:'low',maxTokens:256});
  await call('session/prompt',{sessionId:'local-gpu-fixture',contentBlocks:[{type:'text',text:'Return the fixture answer.'}]});
  await replyReceived;
 })(),end,timeout]);
 assert.equal(seen.length,2);
 assert.equal(seen[0].reasoning_effort,'low');
 assert.equal(seen[1].reasoning_effort,'low');
 assert.ok(seen[1].messages.some(message=>message.role==='tool'&&JSON.stringify(message).includes('SDK_NATIVE_READ_FIXTURE_721')));
 assert.deepEqual(seen[1].tools,seen[0].tools);
 const prefix=value=>JSON.stringify(value.messages.slice(0,1));
 assert.equal(prefix(seen[1]),prefix(seen[0]));
 assert.equal(seen[1].prompt_cache_key,seen[0].prompt_cache_key);
 assert.equal(seen[0].cache_prompt,true);
 assert.match(seen[0].prompt_cache_key,/^[a-f0-9]{64}$/);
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
