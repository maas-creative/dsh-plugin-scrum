// Optional end-to-end check. Runs the packaged client in DSH Web, without an inference server.
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

async function startDemo(t,local){
 const script=fileURLToPath(new URL('../scripts/readme-demo.mjs',import.meta.url));
 const child=spawn(process.execPath,[script,...(local?['--local']:[])],{
  stdio:['ignore','pipe','pipe'],env:{...process.env,SCRUM_UI_COMPANION:'',SCRUM_UI_DEMO_LOCAL:'',
   SCRUM_ROLE_MODELS:'',SCRUM_LOCAL_GPU_ROUTES:'',SCRUM_DEFAULT_MODEL:'',SCRUM_MODEL:'',
   SCRUM_DEFAULT_PROVIDER:'',DSH_MODEL:''},
 });
 const stopped=once(child,'exit');
 t.after(async()=>{
  if(child.exitCode===null&&child.signalCode===null)child.kill('SIGTERM');
  await stopped;
 });
 const stdout=createInterface({input:child.stdout});
 // The launch URL grants access to the temporary profile. Keep it out of test logs.
 child.stderr.resume();
 const timeout=setTimeout(()=>child.kill('SIGTERM'),30000);
 try{
  for await(const line of stdout){
   const url=line.match(/^dsh web: (http:\/\/127\.0\.0\.1:\d+\S*)/u)?.[1];
   if(url)return url;
  }
  throw Error('Isolated DSH Web did not start');
 }finally{clearTimeout(timeout)}
}

async function openPanel(t,local){
 const url=await startDemo(t,local);
 const browser=await chromium.launch({headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage({
  locale:'en-US',viewport:local?{width:390,height:844}:{width:1600,height:900},
  colorScheme:local?'dark':'light',reducedMotion:local?'reduce':'no-preference',
 });
 const errors=[];
 page.on('pageerror',error=>errors.push(error.name));
 t.after(()=>assert.deepEqual(errors,[]));
 await page.goto(url).catch(()=>{throw Error('Could not open the isolated DSH Web session')});
 await page.getByRole('dialog').getByRole('button',{name:'Continue',exact:true}).click();
 const header=page.getByTestId('scrum-status');
 await header.getByRole('status',{name:'Scrum connected'}).waitFor();
 if(!local){
  await header.getByRole('button',{name:'Enable hdt'}).click();
  await header.getByRole('button',{name:'Stop hdt'}).click();
  await header.getByRole('button',{name:'Resume'}).click();
  await header.getByRole('button',{name:'Stop hdt'}).waitFor();
 }
 await header.getByRole('button',{name:'Workers'}).click();
 const panel=page.getByTestId('scrum-monitor');
 const worker=panel.getByTestId('scrum-worker');
 await worker.getByText('Waiting for source material').waitFor();
 await worker.locator('summary').focus();
 await page.keyboard.press('Enter');
 await worker.getByText(/SHA256/).waitFor();
 await panel.getByRole('tab',{name:'Workers'}).focus();
 await page.keyboard.press('ArrowRight');
 await panel.getByRole('tab',{name:'GPU',selected:true}).waitFor();
 return {panel,page};
}

test('DSH Web shows the cloud route without local controls and operates hdt', {timeout:70000},async t=>{
 const {panel}=await openPanel(t,false);
 await panel.getByText('OFF',{exact:true}).waitFor();
 assert.equal(await panel.getByRole('button',{name:/Compact/}).count(),0);
});

test('DSH Web gates tools, persists a role, and restores automatic routing on mobile', {timeout:90000},async t=>{
 const {panel,page}=await openPanel(t,true);
 await panel.getByText('ON',{exact:true}).waitFor();
 assert.equal(await panel.getByTestId('gpu-hit').innerText(),'—');
 assert.equal(await panel.getByTestId('gpu-ttft').innerText(),'—');
 const compact=panel.getByRole('button',{name:/Compact/}),expanded=panel.getByRole('button',{name:/Expanded/});
 const box=await expanded.boundingBox();
 await page.mouse.move(box.x+10,box.y+12);
 await page.mouse.down();
 await page.mouse.move(5,5);
 await page.mouse.up();
 assert.equal(await compact.getAttribute('aria-pressed'),'true');
 await expanded.focus();
 await page.keyboard.press('Space');
 await panel.getByRole('button',{name:/Expanded/,pressed:true}).waitFor();
 await compact.click();
 await panel.getByRole('button',{name:/Compact/,pressed:true}).waitFor();
 await panel.getByRole('tab',{name:'Models'}).click();
 const reviewer=panel.getByRole('button',{name:/^Reviewer/});
 await reviewer.filter({hasText:'edama'}).click();
 const model=panel.getByRole('combobox',{name:'Reviewer Model'});
 await model.selectOption({label:'lm-studio / Qwen4-35B-A3B'});
 await reviewer.filter({hasText:'Qwen4'}).waitFor();
 await panel.getByRole('tab',{name:'GPU'}).click();
 await panel.getByRole('tab',{name:'Models'}).click();
 await reviewer.filter({hasText:'Qwen4'}).click();
 await panel.getByRole('button',{name:'Reset'}).click();
 await reviewer.filter({hasText:'edama'}).waitFor();
 await panel.getByRole('button',{name:/^Planner.*Flash/}).waitFor();
 await panel.getByRole('button',{name:/^Designer.*Muse/}).waitFor();
 const view=panel.getByRole('tabpanel');
 assert.ok(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 assert.equal(await panel.evaluate(el=>el.getAnimations({subtree:true}).length),0);
});
