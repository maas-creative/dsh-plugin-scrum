import {messages} from './client-messages.mjs';

const icons={
 workers:'M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2 M12.5 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M17 14a5 5 0 0 1 4 5v1',
 gpu:'M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
 models:'M6 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5 M6 9v6.5a2 2 0 0 0 2 2h7 M8.5 6.5H15 M20 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0 M20 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 play:'M7 4.5 19 12 7 19.5Z',stop:'M6 6h12v12H6z',right:'m9 6 6 6-6 6',close:'M6 6l12 12M18 6 6 18',
 reload:'M4 5v5h5 M4 10a8 8 0 1 1 1 7',
 document:'M6 3h8l5 5v13H6z M14 3v6h5M9 13h7m-7 4h4',
 warning:'M12 3 2 20h20L12 3ZM12 9v4m0 3v.1',
 check:'m5 12 4 4L19 6',
 goal:'M19 10a8 8 0 1 1-5-5 M15 12a4 4 0 1 1-3-4 M11.5 12.5 21 3m-4 0v4h4',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
};
const display=value=>typeof value==='object'?JSON.stringify(value,null,2):String(value);
const num=n=>n.toLocaleString(undefined,{maximumFractionDigits:1});
const tabs=['open','gpu','models'];
const needsAttention=a=>a.error||a.waitReason||a.waitingFor||['blocked','error','failed','conflict','uncertain'].includes(a.status);
const modelKey=model=>model?JSON.stringify([model.provider,model.model]):'';
const roleName=(t,role)=>Object.hasOwn(messages.en,role)?t(role):role;
const statusName=(t,key)=>Object.hasOwn(messages.en,'phase_'+key)?t('phase_'+key):key;

// The host owns React. All views are mounted through public DSH slots.
export function createScrumViews(React,ctx,useSession){
 const {useState,useRef,useId,useEffect}=React;
 function Icon({name,size=18}){
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
   stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]}/></svg>;
 }
 function Alert({children,t,retry,dismiss}){
  return <div role="alert" className="sc-alert">
   <Icon name="warning"/><span>{children}</span>
   {retry&&<button type="button" onClick={retry}>{t('reload')}</button>}
   {dismiss&&<button type="button" onClick={dismiss} aria-label={t('dismiss')}><Icon name="close"/></button>}
  </div>;
 }
 function Header({sessionId,t}){
  const {state,error,busy,store,actionError}=useSession(sessionId);
  const connected=state?.connected&&!error;
  const connection=t(error?'error':!state?'connecting':connected?'connected':'disconnected');
  const command=state?.active?'stop':state?.phase==='stopped'?'resume':'enable';
  return <div className="scrum-ui sc-header" data-testid="scrum-status">
   <span className="sc-connection" data-tone={connected?'good':error?'bad':'muted'} role="status" title={connection} aria-label={connection}>
    <span className="sc-connection-icon"><Icon name={connected?'check':!error&&!state?'clock':'close'} size={13}/></span>
    <span className="sc-full">{connection}</span><span className="sc-brief" aria-hidden="true">Scrum</span>
   </span>
   <div className="sc-controls" data-testid="scrum-controls" aria-busy={busy}>
    {connected&&<button type="button" className="sc-hdt" disabled={busy} data-on={!!state.active} aria-pressed={command==='resume'?undefined:!!state.active}
     onClick={()=>store.action(command)} aria-label={t(command)} title={t(command)}>
     {command==='resume'?<Icon name="play" size={15}/>:<span aria-hidden="true" className="sc-switch"/>}
     {t(command==='resume'?'resumeHdt':state.active?'on':'off')}
    </button>}
    {(error||state&&!connected)&&<button type="button" onClick={()=>store.refresh()} aria-label={t('reload')} title={t('reload')}><Icon name="reload"/></button>}
   </div>
   <button type="button" className="sc-open" aria-label={t('open')} title={t('open')}
    onClick={()=>ctx.sidebarRight.openTabIn(sessionId,'scrum')}>
    <Icon name="workers" size={17}/><span className="sc-full">{t('open')}</span>
    {!!state?.assignments?.length&&<span className="sc-count">{state.assignments.length}</span>}
   </button>
   {actionError&&<Alert t={t} dismiss={store.dismiss}>{actionError}</Alert>}
  </div>;
 }
 function Monitor({sessionId,t}){
  const session=useSession(sessionId);
  return <Sidebar key={sessionId} t={t} session={session}/>;
 }
 function Sidebar({session,t}){
  const {state,store,error,actionError}=session;
  const [tab,choose]=useState('open');
  const uid=useId(),buttons=useRef([]);
  const local=state?.localGpu;
  const tabIndex=tabs.indexOf(tab);
  const select=index=>{choose(tabs[index]);buttons.current[index]?.focus()};
  const onKey=event=>{
   const target={ArrowLeft:(tabIndex+2)%3,ArrowRight:(tabIndex+1)%3,Home:0,End:2}[event.key];
   if(typeof target==='number'){event.preventDefault();select(target)}
  };
  return <section className="scrum-ui sc-monitor" aria-label={t('title')} data-testid="scrum-monitor">
   <div className="sc-tabs" role="tablist" aria-label={t('title')} onKeyDown={onKey} style={{'--tab':tabIndex}}>
    {tabs.map((key,i)=><button type="button" key={key} role="tab" id={uid+key} aria-controls={uid+'-panel'}
     tabIndex={tab===key?0:-1} aria-selected={tab===key} ref={el=>{buttons.current[i]=el}} onClick={()=>choose(key)}>
     <Icon name={i===0?'workers':key}/>{t(key)}
     {key==='gpu'&&local?.enabled&&<i className="sc-dot" data-tone="good"/>}
    </button>)}
   </div>
   <div role="tabpanel" tabIndex={0} id={uid+'-panel'} aria-labelledby={uid+tab} className="sc-scroll" key={tab}>
    <div className="sc-body">
     {actionError&&<Alert t={t} dismiss={store.dismiss}>{actionError}</Alert>}
     {error&&<Alert t={t} retry={()=>store.refresh()}>{error}</Alert>}
     {state&&!state.connected&&!error&&<Alert t={t} retry={()=>store.refresh()}>{t('disconnected')}</Alert>}
     {!state&&!error&&<p className="sc-muted" role="status">{t('loading')}</p>}
     {state?.connected&&tab==='open'&&<WorkerList t={t} state={state} showGpu={()=>select(1)}/>}
     {state?.connected&&tab==='gpu'&&<Gpu t={t} session={session} showModels={()=>select(2)}/>}
     {state?.connected&&tab==='models'&&<Settings t={t} view="sidebar" local={local} afterSave={()=>store.refresh({force:true})}/>}
    </div>
   </div>
  </section>;
 }
 function LocalLabel({local,t}){
  return <span className="sc-local">
   <Icon name="gpu"/>{t('local')}
   <span className="sc-status" data-tone={local.enabled?'good':'muted'}>{local.enabled?'ON':'OFF'}</span>
   <span className="sc-muted">{local.kind||local.provider}</span>
  </span>;
 }
 function WorkerList({t,state,showGpu}){
  const [filter,setFilter]=useState('all');
  const jobs=state.assignments??[],local=state.localGpu;
  const visible=filter==='all'?jobs:jobs.filter(filter==='artifacts'?a=>a.artifact:needsAttention);
  return <>
   <div className="sc-row"><h2>{t('workers')} <span className="sc-total">{jobs.length}</span></h2>
    {state.phase&&<span className="sc-phase" title={t('phase')}><i className="sc-dot"/>{statusName(t,state.phase)}</span>}
   </div>
   {state.goal&&<div className="sc-goal"><Icon name="goal"/><div><span className="sc-label">{t('goal')}</span><p>{display(state.goal)}</p></div></div>}
   {local&&<button type="button" className="sc-link" onClick={showGpu}><LocalLabel t={t} local={local}/><Icon name="right" size={16}/></button>}
   {(jobs.length>1||filter!=='all')&&<div className="sc-filters" role="group" aria-label={t('workers')}>
    {['all','reason','artifacts'].map(key=><button type="button" key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{t(key)}</button>)}
   </div>}
   {!jobs.length?<div className="sc-empty"><Icon name="workers" size={30}/><h3>{t('none')}</h3>
    <p>{t(state.active?'noGoal':'normal')}</p></div>:!visible.length?<p>{t('noMatch')}</p>:
    visible.map(a=><Worker key={a.id} a={a} t={t}/>)}
  </>;
 }
 function Worker({a,t}){
  const reasons=[...new Set([a.error,a.waitReason,a.waitingFor].filter(Boolean).map(display))];
  const details=[['result',a.result],['artifact',a.artifact],['activity',a.activity]].filter(([,v])=>v!=null&&v!=='');
  const tone=needsAttention(a)?'warn':a.status==='running'?'blue':a.status==='done'?'good':'muted';
  return <article className="sc-worker" data-testid="scrum-worker">
   <div className="sc-row">
    <h3>{a.title||a.taskId||a.id}</h3><span className="sc-status" title={a.status} data-tone={tone}><i className="sc-dot"/>{statusName(t,a.status||'idle')}</span>
   </div>
   <p className="sc-byline"><span>{roleName(t,a.role||'executor')}</span>
    {a.model&&<span>{[a.model.provider,a.model.model,a.model.reasoningEffort].filter(Boolean).join(' / ')}</span>}</p>
   {reasons.length>0&&<div className="sc-reason"><Icon name="warning" size={17}/><div>{reasons.map(text=><p key={text}>{text}</p>)}</div></div>}
   <div className="sc-evidence"><span>{t('verification')}</span><span>{a.verification?display(a.verification):t('unverified')}</span></div>
   {!!details.length&&<details className="sc-details">
    <summary><Icon name="document"/>{t('details')}<Icon name="right" size={16}/></summary>
    <dl>{details.map(([key,v])=><div key={key}>
     <dt>{t(key)}</dt>
     <dd>{key==='artifact'&&v.path?<><code>{v.path}</code>{v.hash&&<code>SHA256 · {v.hash}</code>}</>:display(v)}</dd>
    </div>)}</dl>
   </details>}
  </article>;
 }
 function RoutingLabel({local,t}){
  const models=new Set(Object.values(local.routes??{}).map(modelKey));
  const mode=!local.routes?'route':local.modelCount===1&&models.size<=1?'shared':local.overridden?'assigned':'split';
  return <span className="sc-route-mode">
   <Icon name="models"/><span>{t(mode)}</span>{mode!=='shared'&&<span className="sc-number" title={t('models')}>{local.modelCount}</span>}
  </span>;
 }
 function CacheGauge({m,t}){
  const ratio=m.hitRate==null?null:Math.min(1,m.hitRate);
  return <div className="sc-cache">
   <svg viewBox="0 0 112 112" aria-hidden="true" className="sc-gauge">
    <circle cx="56" cy="56" r="46" fill="none" stroke="var(--sc-track)" strokeWidth="12"/>
    <circle cx="56" cy="56" r="46" pathLength="100" transform="rotate(-90 56 56)" fill="none"
     stroke="var(--sc-blue)" strokeWidth="12" strokeDasharray="100" strokeDashoffset={100-(ratio??0)*100}/>
    <g stroke="var(--sc-bg)" strokeWidth="1.5">
     {Array.from({length:24},(_,i)=><path key={i} d="M56 3v14" transform={'rotate('+i*15+' 56 56)'}/>)}
    </g>
    <g transform="translate(39 39) scale(1.42)" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
     <path d="m12 3 10 5-10 5L2 8Z M2 12l10 5 10-5 M2 16l10 5 10-5"/>
    </g>
   </svg>
   <div><span className="sc-label">{t('hit')}</span>
    <div className="sc-big" data-testid="gpu-hit">{ratio==null?'—':<>{num(ratio*100)}<small>%</small></>}</div>
    <div className="sc-muted">{ratio==null?t('unsampled'):num(m.cachedTokens)+' / '+num(m.promptTokens)+' '+t('cached')}</div>
   </div>
  </div>;
 }
 function Gpu({t,session,showModels}){
  const {state,busy,store}=session,local=state.localGpu;
  if(!local)return <p className="sc-muted">{t('unknown')}</p>;
  if(!local.enabled)return <>
   <h2>{t('optimization')}</h2>
   <div className="sc-provider"><LocalLabel t={t} local={local}/><span className="sc-muted">{local.model}</span></div>
   <p>{t('inactive')}</p><p className="sc-muted">{t('inactiveDetail')}</p>
  </>;
  const m=local.metrics;
  return <>
   <div className="sc-row"><h2>{t('optimization')}</h2>
    <span className="sc-status" data-tone="good"><i className="sc-dot"/>ON</span>
   </div>
   <div className="sc-provider">
    <span className="sc-backend"><Icon name="gpu"/>{local.kind}<span className="sc-muted">{t(local.source==='manual'?'manualLocal':'autoLocal')}</span></span>
    <span className="sc-muted">{local.provider} / {local.model}</span>
   </div>
   <CacheGauge m={m} t={t}/>
   <dl className="sc-meters">
    <div><dt title={t('firstToken')}>{t('ttft')}</dt><dd data-testid="gpu-ttft">
     {m.averageTtftMs==null?'—':<>{num(Math.round(m.averageTtftMs))} <small>ms</small></>}</dd></div>
    <div><dt>{t('waiting')}</dt><dd data-testid="gpu-waits">{num(m.singleFlightWaited)}</dd>
     <span>{t('waitingNow')} · {num(m.singleFlightWaiting)}</span></div>
    <div><dt title={t('limit')}>{t('active')}</dt><dd data-testid="gpu-active">{num(m.active)}<small> / {num(m.capacity)}</small></dd>
     {m.capacity>0&&<div className="sc-track" aria-hidden="true"><span style={{transform:'scaleX('+Math.min(1,m.active/m.capacity)+')'}}/></div>}</div>
   </dl>
   <p className="sc-foot">{num(m.requests)} {t(m.requests===1?'request':'requests')} · {t('aggregate')}</p>
   {m.standardOnly&&<p className="sc-reason">{t('strict')}</p>}
   <section className="sc-tools">
    <div className="sc-row"><h3>{t('tools')}</h3>
     {local.lastToolCount!=null&&<span className="sc-muted" data-testid="gpu-tools-last">{t('lastSent')} · {num(local.lastToolCount)}</span>}
    </div>
    {local.toolMode?<><div className="sc-segment" role="group" aria-label={t('tools')} aria-busy={busy} data-mode={local.toolMode}>
     {['compact','expanded'].map(mode=><button key={mode} type="button" disabled={busy||!local.canSwitch}
      aria-pressed={local.toolMode===mode} onClick={()=>{if(mode!==local.toolMode)void store.action(mode)}}>
      {t(mode)}<span>{t(mode==='compact'?'compactCount':'fullCount')}</span>
     </button>)}
    </div>
    <p className="sc-muted" role="status">{t(local.canSwitch?'nextTurn':'locked')}</p></>:<p className="sc-muted">{t('noCatalog')}</p>}
   </section>
   <button type="button" className="sc-link" onClick={showModels}>
    <RoutingLabel local={local} t={t}/><Icon name="right" size={16}/>
   </button>
  </>;
 }
 function Settings({t,view,local,afterSave}){
  const [config,setConfig]=useState(null),[error,setError]=useState('');
  const [busy,setBusy]=useState(false),[saved,setSaved]=useState(null);
  const [expanded,setExpanded]=useState(null),[reload,setReload]=useState(0);
  const alive=useRef(false),saving=useRef(false);
  useEffect(()=>{
   if(view==='summary')return;
   let current=true;
   alive.current=true;
   setError('');
   ctx.remote.scrumUi.settings().then(r=>{
    if(!current)return;
    if(r.ok)setConfig(r.value);
    else setError(r.error?.message||t('unknown'));
   }).catch(e=>{if(current)setError(e.message)});
   return ()=>{current=false;alive.current=false};
  },[view,reload]);
  if(view==='summary')return <span>{t('settingsSummary')}</span>;
  const change=async(role,model)=>{
   if(saving.current||!config?.writable)return;
   saving.current=true;
   setBusy(true);setError('');setSaved(null);
   try{
    const reply=await ctx.remote.scrumUi.saveModel({role,reset:model===null,model});
    if(!reply.ok)throw Error(reply.error?.message||t('unknown'));
    await afterSave?.();
    if(alive.current){setConfig(reply.value);setSaved(role)}
   }catch(error){if(alive.current)setError(error.message)}
   finally{saving.current=false;if(alive.current)setBusy(false)}
  };
  const catalog=(config?.catalog??[]).flatMap(p=>p.models.map(m=>({
   ...m,provider:p.provider,model:m.id,label:p.provider+' / '+(m.name||m.id),
  })));
  const unavailable=(config?.catalog??[]).filter(p=>p.unavailable).map(p=>p.provider);
  const roles=config?new Set(['','main',...config.roles,...Object.keys(local?.routes??{})]):[];
  const route=role=>role==='main'?config.models.main:role?config.models.roles?.[role]:config.models.default;
  return <section data-testid="scrum-settings" className={'scrum-ui sc-settings'+(view==='sidebar'?'':' sc-standalone')}>
   <h2>{t('settings')}</h2>
   {local?.enabled&&<div className="sc-provider"><RoutingLabel local={local} t={t}/><span className="sc-muted">{local.kind} · {local.provider}</span></div>}
   <p className="sc-muted">{t(config&&!config.writable?'readonly':'future')}</p>
   {error&&<Alert t={t} retry={()=>setReload(v=>v+1)}>{error}</Alert>}
   {!config&&!error&&<p role="status">{t('loading')}</p>}
   {config&&!catalog.length&&<p>{t('missing')}</p>}
   {unavailable.length>0&&<p className="sc-foot">{t('unavailable')} · {unavailable.join(', ')}</p>}
   <div className="sc-routing" aria-busy={busy}>
    {[...roles].map(role=>{
     const override=route(role);
     const model=override||config.models.default||local?.routes?.[role];
     return <ModelRow key={role} t={t} role={role} model={model} catalog={catalog} custom={!!override}
      open={expanded===role} saved={role===saved} busy={busy} writable={config.writable}
      toggle={()=>{setExpanded(expanded===role?null:role);setSaved(null)}} change={change}/>;
    })}
   </div>
  </section>;
 }
 function ModelRow({t,role,model,custom,catalog,open,saved,busy,writable,toggle,change}){
  const id=useId(),label=role?roleName(t,role):t('default');
  const selected=catalog.find(entry=>modelKey(entry)===modelKey(model));
  const efforts=selected?.reasoningEfforts?.length?selected.reasoningEfforts:['off','low'];
  const effort=efforts.includes(model?.reasoningEffort)?model.reasoningEffort:'';
  const choose=event=>{
   const entry=catalog.find(x=>modelKey(x)===event.target.value);
   if(!entry)return;
   const allowed=entry.reasoningEfforts;
   const reasoningEffort=allowed.includes(effort)?effort:allowed.includes('off')?'off':allowed[0]||'low';
   void change(role,{provider:entry.provider,model:entry.model,reasoningEffort});
  };
  return <div className="sc-role" data-open={open}>
   <button className="sc-assignment" type="button" aria-expanded={open} aria-controls={id} onClick={toggle}>
    <span className="sc-role-name">{label}</span>
    <svg aria-hidden="true" className="sc-wire" viewBox="0 0 32 14" fill="none">
     <path d="M1 7h26" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/><circle cx="27" cy="7" r="3" fill="currentColor"/>
    </svg>
    <span className="sc-model">{selected?.name||model?.model||t('auto')}
     {model&&<span>{[model.provider,model.reasoningEffort,custom&&t('custom')].filter(Boolean).join(' · ')}</span>}</span>
    <Icon name="right" size={16}/>
   </button>
   <div id={id} hidden={!open}>
    {open&&<div className="sc-edit">
     <label>{t('model')}
      <select aria-label={label+' '+t('model')} disabled={busy||!writable||!catalog.length} value={modelKey(model)} onChange={choose}>
       {!selected&&<option disabled value={modelKey(model)}>{model?[model.provider,model.model].join(' / '):t('auto')}</option>}
       {catalog.map(entry=><option key={modelKey(entry)} value={modelKey(entry)}>{entry.label}</option>)}
      </select>
     </label>
     <label>{t('reasoning')}
      <select aria-label={label+' '+t('reasoning')} disabled={!selected||busy||!writable} value={effort}
       onChange={e=>change(role,{provider:model.provider,model:model.model,reasoningEffort:e.target.value})}>
       {!effort&&<option disabled value="">{t('auto')}</option>}
       {efforts.map(level=><option key={level} value={level}>{level}</option>)}
      </select>
     </label>
     <div className="sc-row">
      <span role="status" className="sc-saved">{busy?t('saving'):saved?<><Icon name="check" size={16}/>{t('saved')}</>:null}</span>
      {custom&&writable&&<button type="button" disabled={busy} onClick={()=>change(role,null)}>{t('reset')}</button>}
     </div>
    </div>}
   </div>
  </div>;
 }
 return {Header,Monitor,Settings};
}
