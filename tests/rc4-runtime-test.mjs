import test from 'node:test';
import assert from 'node:assert/strict';
import {inject} from '../index.mjs';
import {registerWebTools} from '../web-tools.mjs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,mkdirSync,symlinkSync,rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createInterface} from 'node:readline';

test('web profile activates without the optional compaction engine',()=>{
 assert.ok(!inject.includes('compaction'));
 for(const service of ['sandbox','sandboxPolicy','credentials'])assert.ok(inject.includes(service));
});

test('web tools respect existing rc.4 registry entries',()=>{
 const registered=[];
 const tools={getAll:()=>registered,register:tool=>registered.push(tool)};
 registerWebTools({tools});
 const names=registered.map(t=>t.name);
 assert.ok(names.length>0);
 registerWebTools({tools});
 assert.deepEqual(registered.map(t=>t.name),names);
});


test('stock rc.4 web profile serves an authenticated Scrum snapshot',async t=>{
 const root=dirname(import.meta.dirname),home=mkdtempSync(join(tmpdir(),'scrum-web-rc4-'));
 const cli=join(dirname(createRequire(import.meta.url).resolve('@deepseek-ai/dsh/package.json')),'lib/bin.js');
 const modules=join(home,'profiles/web/node_modules');
 mkdirSync(modules,{recursive:true});
 symlinkSync(root,join(modules,'dsh-plugin-scrum'),'dir');
 const child=spawn(process.execPath,[cli,'web','--patch',join(root,'cordis.patch.yml'),'--no-open','--host','127.0.0.1','--port','0'],{
  cwd:home,env:{...process.env,HOME:home,DSH_HOME:home,DSH_WORK_CWD:home,DSH_SCRUM_SOCKET:'',DSH_SCRUM_TOKEN:''},stdio:['ignore','pipe','pipe']
 });
 const exit=once(child,'exit');
 t.after(async()=>{
  if(child.exitCode===null&&child.signalCode===null)child.kill();
  await exit;
  rmSync(home,{recursive:true,force:true});
 });
 const signal=AbortSignal.timeout(30000);
 const url=await new Promise((resolve,reject)=>{
  signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
  exit.then(()=>reject(Error('DSH exited before web startup')));
  for(const input of [child.stdout,child.stderr])createInterface({input}).on('line',line=>{
   if(/did not activate|waiting for service|failed to import/i.test(line))reject(Error(line));
   const match=line.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/);
   if(match)resolve(new URL(match[0]));
  });
 });
 const login=await fetch(url.origin+'/connect'+url.search,{redirect:'manual',signal});
 assert.equal(login.status,302);
 const cookie=login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
 async function rpc(method,args){
  const response=await fetch(url.origin+'/api/'+method,{method:'POST',signal,
   headers:{cookie,origin:url.origin,'content-type':'application/json'},
   body:JSON.stringify({type:'client-request',rpcId:method,method,payload:{args}})});
  assert.equal(response.status,200);
  const {result}=await response.json();
  assert.equal(result.ok,true,result.error?.message);
  return result.value;
 }
 const {sessionId}=await rpc('session/create',{request:{}});
 const snapshot=await rpc('scrumUi/snapshot',{agentId:sessionId});
 assert.equal(snapshot.sessionId,sessionId);
 assert.equal(snapshot.connected,true);
 assert.deepEqual(snapshot.assignments,[]);
 assert.deepEqual(snapshot.reports,[]);
});
