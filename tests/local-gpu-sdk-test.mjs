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
test('SDK starts Scrum and its compaction plugin and streams through the built-in local carrier',async()=>{
const root=fileURLToPath(new URL('../',import.meta.url)),dir=mkdtempSync(join(tmpdir(),'scrum-gpu-sdk-'));
const native=join(dirname(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json')),'lib','bin.js');
const home=dir+'/dsh';
mkdirSync(home,{recursive:true});
const seen=[];
const server=createServer(async(req,res)=>{
 let raw='';
 for await(const data of req)raw+=data;
 seen.push(JSON.parse(raw));
 res.writeHead(200,{'content-type':'text/event-stream'});
 const frame=(delta,finish_reason)=>'data: '+JSON.stringify({id:'fixture',object:'chat.completion.chunk',model:'fixture',choices:[{index:0,delta,finish_reason}]})+'\n\n';
 res.end(frame({content:'MOCK_RUNTIME_STREAM_OK'},null)+frame({},'stop')+'data: [DONE]\n\n');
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
    - id: scrum
      name: ${JSON.stringify(root+'/lifecycle-entry.mjs')}
      config:
        standalone: false
        lifecycle:
          onboardingDisabled: true
          interactive: false
          telemetry:
            enabled: false
        localGpu:
          providers:
            local-scrum-fixture:
              baseURL: http://127.0.0.1:${server.address().port}/v1
              models:
                - id: fixture
                  preset: qwen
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
  await call('initialize',{cwd:dir,provider:'local-scrum-fixture',model:'fixture',reasoningEffort:'off',maxTokens:256});
  await call('session/prompt',{sessionId:'local-gpu-fixture',contentBlocks:[{type:'text',text:'Return the fixture answer.'}]});
  await replyReceived;
 })(),end,timeout]);
 assert.equal(seen.length,1);
 assert.equal(seen[0].cache_prompt,true);
 assert.match(seen[0].prompt_cache_key,/^[a-f0-9]{64}$/);
 assert.equal(reply,true);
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
});
