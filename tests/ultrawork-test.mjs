import test from 'node:test';import assert from 'node:assert/strict';import {ultraworkState,visibleRequest,ultraworkSessionState} from "../ultrawork.mjs";
const user=text=>({role:'user',source:{kind:'user'},content:text});
test('ULW directive arming ignores code and nonhuman traffic and never starts a goal',()=>{
 for(const text of ['`ulw`','```\nulw\n```','~~~\nulw','<ultrawork-mode>ulw</ultrawork-mode>'])assert(!/\bulw\b/.test(visibleRequest(text)));
 assert(!ultraworkState([{...user('ulw'),source:{kind:'agent-message'}}]).armed);
 assert(ultraworkState([user('ulw implement')]).armed);
 assert.equal(ultraworkState([user('ulw implemented?')]).startsGoal,false);
 assert(!ultraworkState([user('ulw implement'),user('/stop-continuation')]).armed);
});
test('continuation commands persist only after successful runtime control',async()=>{
 const {registerUltrawork}=await import("../ultrawork.mjs"),commands=[],messages=[],calls=[],agent={session:{id:'parent',deriveMessages:()=>messages},inject:m=>messages.push(m)},ctx={systemPrompt:{section:()=>{}},commands:{register:c=>commands.push(c)}};
 registerUltrawork(ctx,async(...args)=>{calls.push(args);return {phase:args[0]==='resume'?'planning':'stopped'}});
 assert.equal((await commands.find(c=>c.name==='stop-continuation').handler({agent})).kind,'success');messages.push(user('keep discussing'));assert.equal(ultraworkState(messages).armed,false);
 assert.equal((await commands.find(c=>c.name==='resume-continuation').handler({agent})).kind,'success');assert.equal(ultraworkState(messages).armed,true);assert.deepEqual(calls,[['stop-continuation',{},'parent'],['resume',{},'parent']]);
 const failed=[];registerUltrawork({systemPrompt:{section:()=>{}},commands:{register:c=>failed.push(c)}},async()=>{throw Error('disconnected')});const count=messages.length;assert.equal((await failed.find(c=>c.name==='stop-continuation').handler({agent})).kind,'error');assert.equal(messages.length,count);
});

test('ULW arming survives compacted model context but a persisted human stop retires it',()=>{const events=[{type:'user/message',data:user('ulw implement complete plan')}],session={snapshotEvents:()=>events,deriveMessages:()=>[user('recent compacted followup')]};assert.equal(ultraworkSessionState(session).armed,true);events.push({type:'user/message',data:{...user('ulw reminder'),source:{kind:'agent-message'}}});assert.equal(ultraworkSessionState(session).armed,true);events.push({type:'user/message',data:user('/stop-continuation')});assert.equal(ultraworkSessionState(session).armed,false);events.push({type:'user/message',data:user('discuss `ulw` only')});assert.equal(ultraworkSessionState(session).armed,false);events.push({type:'user/message',data:user('ulw resume explicit work')});assert.equal(ultraworkSessionState(session).armed,true);});

test('HardTackle is the default and hdt/legacy entry masks quotes questions notifications and ordinary work',async()=>{const {parseHardTackleRequest,registerHardTackle}=await import("../ultrawork.mjs");for(const text of ['hdt build','/hdt build','ulw build','/ulw build','ultrawork build'])assert.deepEqual(parseHardTackleRequest(text),{goal:'build'});for(const text of ['hdtとは？','hdt what is this','"hdt build"','`hdt build`','> hdt build','```\nhdt build\n```','ordinary request','HardTackle is a mode'])assert.equal(parseHardTackleRequest(text),null,text);assert.equal(ultraworkState([{...user('hdt build'),source:{kind:'agent-message'}}]).armed,false);assert.equal(ultraworkState([user('hdt build'),user('/stop-continuation'),user('ordinary request')]).armed,false);const commands=[],sections=[],messages=[];registerHardTackle({commands:{register:c=>commands.push(c)},systemPrompt:{section:s=>sections.push(s)}},async()=>({active:true}));const agent={session:{id:'parent',deriveMessages:()=>messages},inject:m=>messages.push(m),followup:async m=>messages.push(m)};assert.equal((await commands.find(c=>c.name==='hdt').handler({agent,rawInput:'build'})).text,'HardTackle request activated');assert.equal(messages[0].content[0].text,'hdt build');const explanation=await commands.find(c=>c.name==='hdt').handler({agent,rawInput:'what is this?'});assert.match(explanation.text,/HardTackle:/);assert.equal(messages.length,1);assert(commands.some(c=>c.name==='ulw'));assert(commands.some(c=>c.name==='scrum-hdt-state'));assert.equal(sections[0].name,'scrum:hardtackle');assert.match(sections[0].text({agent}),/# HardTackle execution/);assert.match(sections[0].text({agent}),/An explicit human stop suspends continuation/);assert.match(sections[0].text({agent}),/entire authorized request and required cleanup are verified/);});


test('hdt and ulw work requests wake idle agents with followup while bare mode uses inject',async()=>{
 const {registerUltrawork}=await import("../ultrawork.mjs");
 const commands=[],calls=[],followups=[],injects=[];
 registerUltrawork({systemPrompt:{section:()=>{}},commands:{register:c=>commands.push(c)}},async(...args)=>{calls.push(args);return {active:true};});
 const agent={session:{id:'parent',deriveMessages:()=>[]},followup:async m=>followups.push(m),inject:m=>injects.push(m)};
 for(const name of ['hdt','ulw']){
  const result=await commands.find(c=>c.name===name).handler({agent,rawInput:'build release'});
  assert.equal(result.kind,'success');
  assert.equal(result.text,'HardTackle request activated');
  assert.equal(calls.at(-1)[1].goal,'build release');
  assert.equal(followups.at(-1).content[0].text,'hdt build release');
 }
 assert.equal(followups.length,2);assert.equal(injects.length,0);
 const bare=await commands.find(c=>c.name==='hdt').handler({agent,rawInput:''});
 assert.equal(bare.kind,'success');
 assert.equal(bare.text,'HardTackle mode enabled');
 assert.equal(followups.length,2);
 assert.equal(injects.length,1);
 assert.equal(injects[0].content[0].text,'hdt ');
 assert.equal(calls.at(-1)[1].goal,'');
});

test('claimed Turn 1 inbox messages activate HardTackle before user/message append with a stable activationId',async()=>{
 const {registerUltrawork,ultraworkSessionState}=await import("../ultrawork.mjs");
 const message={id:'human-1',source:{kind:'user'},content:[{type:'text',text:'hdt build release'}]};
 const events=[
  {type:'agent/inbox/spliced',data:{target:'next-turn',start:0,inserted:[message]}},
  {type:'agent/inbox/spliced',data:{target:'next-turn',start:0,removedCount:1,inserted:[]}},
 ];
 assert.equal(ultraworkSessionState({snapshotEvents:()=>events}).armed,true);
 const hooks=new Map(),calls=[];
 registerUltrawork({on:(name,fn)=>hooks.set(name,fn),systemPrompt:{section:()=>{}},commands:{register(){}}},async(...args)=>{calls.push(args);return {active:true};});
 const agent={session:{id:'parent',snapshotEvents:()=>events}};
 const assemble=()=>hooks.get('system-prompt/assemble')({system:'base'},{agent},async()=>({system:'base'}));
 await assemble();
 assert.equal(calls.length,1);
 assert.deepEqual(calls[0],['activate',{goal:'build release',humanCount:1,activationId:JSON.stringify({count:1,text:'hdt build release'})},'parent']);
 events.push({type:'user/message',data:{...message,role:'user'}});
 await assemble();
 assert.equal(calls.length,2);
 assert.deepEqual(calls[1][1],calls[0][1]);
 const canceled=[
  {type:'agent/inbox/spliced',data:{target:'next-turn',start:0,inserted:[{...message,id:'human-2'}]}},
  {type:'agent/inbox/spliced',data:{target:'next-turn',start:0,removedCount:1,inserted:[],outcome:'canceled'}},
 ];
 assert.equal(ultraworkSessionState({snapshotEvents:()=>canceled}).armed,false);
});
