import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {motion} from 'framer-motion';
import {CheckCircle2,CircleUserRound,Clock3,Command,Database,Info,MonitorCog,RefreshCw,Search,Server,ShieldCheck,SlidersHorizontal,XCircle} from 'lucide-react';
import api from '../services/api';
import '../styles/settings.css';

const SECTIONS=[
 {id:'account',title:'Account & access',description:'Your authenticated PrimePro account details.',icon:CircleUserRound},
 {id:'system',title:'System information',description:'Live connectivity and application service health.',icon:Server}
];
const checkedAt=value=>value?new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(value):'Not checked';

export default function Settings(){
 const [activeSection,setActiveSection]=useState('account');
 const [search,setSearch]=useState('');
 const [account,setAccount]=useState(null);
 const [system,setSystem]=useState(null);
 const [accountState,setAccountState]=useState('loading');
 const [systemState,setSystemState]=useState('loading');
 const [checked,setChecked]=useState(null);
 const searchRef=useRef(null);

 const refresh=useCallback(async()=>{
  setAccountState('loading');setSystemState('loading');
  const now=new Date();setChecked(now);
  const [accountResult,systemResult]=await Promise.allSettled([api.get('/auth/me'),api.get('/health')]);
  if(accountResult.status==='fulfilled'){
   setAccount(accountResult.value.data?.user||null);setAccountState('ready');
  }else{setAccount(null);setAccountState('error');}
  if(systemResult.status==='fulfilled'){
   setSystem(systemResult.value.data||null);setSystemState('ready');
  }else{setSystem(null);setSystemState('error');}
 },[]);
 useEffect(()=>{refresh();},[refresh]);
 useEffect(()=>{const onShortcut=event=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){event.preventDefault();searchRef.current?.focus();}};window.addEventListener('keydown',onShortcut);return()=>window.removeEventListener('keydown',onShortcut);},[]);

 const sections=useMemo(()=>SECTIONS.filter(section=>`${section.title} ${section.description}`.toLowerCase().includes(search.trim().toLowerCase())),[search]);
 const current=SECTIONS.find(section=>section.id===activeSection)||SECTIONS[0];
 const AccountIcon=current.icon;

 return <main className="settings-page">
  <motion.div className="settings-content" initial={{opacity:0,y:9}} animate={{opacity:1,y:0}} transition={{duration:.24}}>
   <header className="settings-heading">
    <div className="settings-title-block"><span className="settings-eyebrow"><SlidersHorizontal size={14}/> WORKSPACE CONTROL</span><div className="settings-title-line"><div><h1>Settings</h1><p>Manage your PrimePro workspace preferences and configurations.</p></div><span className="settings-current"><i/> {current.title}</span></div></div>
    <div className="settings-actions"><label className="settings-search"><Search size={16}/><input ref={searchRef} value={search} onChange={event=>{const value=event.target.value;setSearch(value);const match=SECTIONS.find(section=>`${section.title} ${section.description}`.toLowerCase().includes(value.trim().toLowerCase()));if(match)setActiveSection(match.id);}} placeholder="Find a settings area" aria-label="Search settings areas"/>{search?<button type="button" onClick={()=>setSearch('')} aria-label="Clear search"><XCircle size={14}/></button>:<kbd><Command size={11}/> K</kbd>}</label><button type="button" className="settings-refresh" onClick={refresh} disabled={accountState==='loading'||systemState==='loading'}><RefreshCw size={15} className={accountState==='loading'||systemState==='loading'?'settings-spinning':''}/>Refresh</button></div>
   </header>

   <div className="settings-workspace">
    <nav className="settings-nav" aria-label="Settings sections">
     <span className="settings-nav-label">SETTINGS</span>
     {sections.map(section=>{const Icon=section.icon;return <button type="button" key={section.id} className={`settings-nav-item${activeSection===section.id?' active':''}`} onClick={()=>setActiveSection(section.id)}><Icon size={17}/><span><b>{section.title}</b><small>{section.description}</small></span></button>;})}
     {sections.length===0&&<p className="settings-nav-empty">No settings areas match this search.</p>}
     <div className="settings-nav-foot"><ShieldCheck size={16}/><span><b>Protected workspace</b><small>Account data is loaded through your authenticated session.</small></span></div>
    </nav>

    <section className="settings-section" aria-live="polite">
     <header className="settings-section-heading"><span className="settings-section-icon"><AccountIcon size={19}/></span><div><span className="settings-section-kicker">CURRENT SECTION</span><h2>{current.title}</h2><p>{current.description}</p></div></header>
     {activeSection==='account'?<>
      {accountState==='loading'?<div className="settings-loading"><div/><div/><div/></div>:accountState==='error'?<div className="settings-state settings-state-error"><span><XCircle size={20}/></span><h3>Account details unavailable</h3><p>PrimePro could not verify your account with the authentication service.</p><button type="button" onClick={refresh}>Try again</button></div>:<>
       <article className="settings-account-card"><div className="settings-card-top"><div className="settings-user-mark">{String(account?.name||'').split(/\s+/).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'—'}</div><div className="settings-account-intro"><span className="settings-verified"><CheckCircle2 size={13}/> AUTHENTICATED</span><h3>{account?.name||'Name unavailable'}</h3><p>{account?.email||'Email unavailable'}</p></div><span className="settings-role-pill">{account?.role||'Role unavailable'}</span></div><div className="settings-account-fields"><div><span>Display name</span><b>{account?.name||'Unavailable'}</b></div><div><span>Email address</span><b>{account?.email||'Unavailable'}</b></div><div><span>Access role</span><b>{account?.role||'Unavailable'}</b></div><div><span>Department assignment</span><b>{account?.department?'Assigned':'Not assigned'}</b></div></div><footer><span><ShieldCheck size={14}/> Account verified by PrimePro authentication</span><span>Checked {checkedAt(checked)}</span></footer></article>
       <article className="settings-capability-card"><div className="settings-capability-icon"><Info size={17}/></div><div><h3>Workspace preferences</h3><p>This installation does not expose editable organization, notification, appearance, regional, or password preferences through a Settings API. No unsaved or default values are shown here.</p></div><span className="settings-readonly-tag">READ ONLY</span></article>
      </>}
     </>:<>
      {systemState==='loading'?<div className="settings-loading"><div/><div/><div/></div>:systemState==='error'?<div className="settings-state settings-state-error"><span><XCircle size={20}/></span><h3>System information unavailable</h3><p>The PrimePro API health endpoint did not return a response.</p><button type="button" onClick={refresh}>Try again</button></div>:<>
       <article className="settings-system-card"><div className="settings-system-head"><div className="settings-service-icon"><MonitorCog size={20}/></div><div><span className="settings-section-kicker">APPLICATION SERVICE</span><h3>{system?.service||'PrimePro API'}</h3><p>Runtime information provided by the existing health endpoint.</p></div><span className={`settings-health-pill ${system?.status==='ok'?'is-online':'is-unknown'}`}><i/>{system?.status==='ok'?'Operational':'Status unknown'}</span></div><div className="settings-system-facts"><div><span>API health</span><b>{system?.status||'—'}</b></div><div><span>Service name</span><b>{system?.service||'—'}</b></div><div><span>Last checked</span><b>{checkedAt(checked)}</b></div></div></article>
       <article className="settings-system-note"><Database size={18}/><div><b>Configuration remains protected</b><p>Environment values, credentials, tokens, and private service configuration are not exposed in Settings.</p></div></article>
      </>}
     </>}
     <footer className="settings-section-footer"><span><Clock3 size={13}/> Information reflects the latest successful API response.</span><button type="button" onClick={refresh} disabled={accountState==='loading'||systemState==='loading'}>Refresh data</button></footer>
    </section>
   </div>
  </motion.div>
 </main>;
}
