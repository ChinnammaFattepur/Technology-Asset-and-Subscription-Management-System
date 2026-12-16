import {useState} from 'react';
import {Link,useLocation,useNavigate} from 'react-router-dom';
import {motion} from 'framer-motion';
import {ArrowRight, CalendarDays, ChartNoAxesColumnIncreasing, Check, Eye, EyeOff, Layers3, LockKeyhole, Mail, ShoppingCart} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import '../styles/login.css';

function PrimeProMark({className=''}){
  return <span className={`login-mark ${className}`} aria-hidden="true"><svg viewBox="0 0 40 40" width="38" height="38" fill="none"><path d="M10 33L15.5 8H24.5C29.8 8 33 10.9 32.1 16C31.2 21.1 26.9 23.8 21.5 23.8H16.8L14.9 33H10ZM17.8 19.2H21.7C24.6 19.2 26.6 17.9 27.1 15.6C27.5 13.4 26 12.2 23.1 12.2H19.3L17.8 19.2Z" fill="url(#primeGoldLogin)"/><defs><linearGradient id="primeGoldLogin" x1="4" y1="4" x2="36" y2="36"><stop stopColor="#FFE08A"/><stop offset=".52" stopColor="#F2B83F"/><stop offset="1" stopColor="#C77C18"/></linearGradient></defs></svg></span>;
}

export default function Login(){
  const [email,setEmail]=useState(import.meta.env.MODE==='test'?'qa.admin@primepro-test.invalid':'');
  const [password,setPassword]=useState('');
  const [showPassword,setShowPassword]=useState(false);
  const [submitting,setSubmitting]=useState(false);
  const [error,setError]=useState('');
  const {login}=useAuth();
  const nav=useNavigate();
  const location=useLocation();

  async function submit(e){
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try{
      await login(email,password);
      const queryDestination=new URLSearchParams(location.search).get('returnTo');
      const requestedDestination=location.state?.from?.pathname
        ?`${location.state.from.pathname}${location.state.from.search||''}${location.state.from.hash||''}`
        :queryDestination;
      const isDashboardDestination=requestedDestination==='/dashboard'||requestedDestination?.startsWith('/dashboard/');
      const destination=isDashboardDestination?requestedDestination:'/dashboard';
      nav(destination,{replace:true});
    }catch(err){
      const responseMessage=err.response?.data?.message;
      setError(responseMessage||(!err.response
        ?import.meta.env.MODE==='test'
          ?'Unable to reach the test API at 127.0.0.1:5001. Check test API startup and connectivity.'
          :'Unable to reach PrimePro. Check your connection and try again.'
        :'Login could not be completed. Please try again.'));
    }finally{
      setSubmitting(false);
    }
  }

  const features=[['Assets',Layers3],['Procurement',ShoppingCart],['Renewals',CalendarDays],['Insights',ChartNoAxesColumnIncreasing]];
  return <main className="login-screen">
    <div className="login-atmosphere" aria-hidden="true">
      <span className="login-orbit login-orbit-one"/><span className="login-orbit login-orbit-two"/>
      <svg className="login-wave-art" viewBox="0 0 1000 390" preserveAspectRatio="none">
        <defs>
          <linearGradient id="waveGold" x1="0" y1=".2" x2="1" y2=".8"><stop stopColor="#ffb51f"/><stop offset=".22" stopColor="#fff0a0"/><stop offset=".42" stopColor="#ffc12d"/><stop offset=".72" stopColor="#b97110"/><stop offset="1" stopColor="#ffd966"/></linearGradient>
          <linearGradient id="waveFill" x1="0" y1="0" x2=".8" y2="1"><stop stopColor="#f9a91c" stopOpacity=".55"/><stop offset=".3" stopColor="#c47716" stopOpacity=".15"/><stop offset="1" stopColor="#090d15" stopOpacity="0"/></linearGradient>
          <pattern id="waveDots" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r=".8" fill="#ffbd38" opacity=".75"/></pattern>
          <filter id="waveGlow" x="-30%" y="-50%" width="160%" height="200%"><feGaussianBlur stdDeviation="7" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        </defs>
        <path d="M-80 110 C120 240 210 350 400 340 C590 330 640 220 850 270 C940 290 1010 350 1090 390 L-80 390Z" fill="url(#waveFill)"/>
        <path d="M-70 112 C90 230 190 365 392 345 C585 325 650 218 842 264 C940 288 1005 350 1080 386" fill="none" stroke="url(#waveGold)" strokeWidth="3" filter="url(#waveGlow)"/>
        <path d="M-50 130 C120 254 225 374 410 357 C600 340 680 250 850 292 C958 318 1020 368 1080 400" fill="none" stroke="#f3a51e" strokeOpacity=".72" strokeWidth="1.4"/>
        <path d="M-80 95 C120 230 250 330 430 320 C650 308 715 200 900 255 C990 282 1040 330 1100 365 L1100 420 L-80 420Z" fill="url(#waveDots)" opacity=".65"/>
        <path d="M-80 170 C100 270 240 390 455 375 C650 360 740 280 900 325 C1000 350 1040 390 1100 420" fill="none" stroke="#e79417" strokeOpacity=".4" strokeWidth="1"/>
      </svg>
      <span className="login-dots login-dots-left"/><span className="login-dots login-dots-right"/>
    </div>
    <div className="login-layout">
      <motion.section className="login-intro" initial={{opacity:0,x:-14}} animate={{opacity:1,x:0}} transition={{duration:.48,ease:'easeOut'}} aria-label="PrimePro introduction">
        <div className="login-wordmark"><PrimeProMark/><span className="login-wordmark-divider"/><span><b>Prime<span>Pro</span></b><small>Technologies</small></span></div>
        <div className="login-intro-copy"><h1>Manage. Procure. Renew.<br/><em>All in One Place.</em></h1><span className="login-title-stroke"/><p>A unified platform to manage your technology assets, subscriptions, approvals, and renewals with complete visibility and control.</p></div>
        <div className="login-features">{features.map(([label,Icon],index)=><motion.div className="login-feature" key={label} initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay:.2+index*.07,duration:.32}}><Icon size={23}/><span>{label}</span></motion.div>)}</div>
      </motion.section>

      <motion.form className="login-card" onSubmit={submit} initial={{opacity:0,y:18,scale:.99}} animate={{opacity:1,y:0,scale:1}} transition={{duration:.48,delay:.08,ease:'easeOut'}}>
        <span className="login-card-ribbon" aria-hidden="true"><svg viewBox="0 0 200 158" preserveAspectRatio="none"><defs><linearGradient id="ribbonBase" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff064"/><stop offset=".36" stopColor="#ffb80e"/><stop offset=".7" stopColor="#df8700"/><stop offset="1" stopColor="#ffc936"/></linearGradient><linearGradient id="ribbonFold" x1="0" y1="0" x2="1" y2=".8"><stop stopColor="#ffc41f"/><stop offset=".42" stopColor="#ffe65a"/><stop offset=".7" stopColor="#f4a500"/><stop offset="1" stopColor="#cf7900"/></linearGradient></defs><path d="M0 0H200V158C181 123 158 96 130 68C98 36 60 8 0 0Z" fill="url(#ribbonBase)"/><path d="M35 0C96 0 145 37 200 101V132C144 66 96 17 35 0Z" fill="url(#ribbonFold)"/><path d="M79 0C128 2 168 34 200 73V96C158 49 123 15 79 0Z" fill="#ffc122"/><path d="M108 3C147 8 177 35 200 62V76C164 38 137 13 108 3Z" fill="#d98706" opacity=".8"/><path d="M15 0C83 4 139 47 200 119" fill="none" stroke="#fff3a0" strokeOpacity=".72" strokeWidth="3"/></svg></span>
        <div className="login-card-logo"><PrimeProMark/></div>
        <div className="login-card-heading"><span className="login-welcome-rule"/><span>Welcome to</span><span className="login-welcome-rule"/></div>
        <h2 className="login-brand-title">PrimePro</h2>
        <span className="login-gold-underline"/>
        <p className="login-subtitle">Sign in to your workspace</p>

        <label className="login-field"><span><Mail size={17}/>Email Address</span><div className="login-input-wrap"><input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" required/><i><Mail size={18}/></i></div></label>
        <label className="login-field"><span><LockKeyhole size={17}/>Password</span><div className="login-input-wrap"><input type={showPassword?'text':'password'} value={password} onChange={e=>setPassword(e.target.value)} autoComplete="current-password" required/><i><LockKeyhole size={18}/></i><button type="button" className="login-password-toggle" onClick={()=>setShowPassword(v=>!v)} aria-label={showPassword?'Hide password':'Show password'}>{showPassword?<EyeOff size={19}/>:<Eye size={19}/>}</button></div></label>
        <div className="login-account-options" aria-label="Account options"><span className="login-remember"><i aria-hidden="true"><Check size={15}/></i>Remember me</span><span className="login-forgot">Forgot password?</span></div>
        {error&&<div className="login-error" role="alert">{error}</div>}
        <button type="submit" className="login-submit" disabled={submitting}><LockKeyhole size={21}/><span>{submitting?'Signing in…':'Sign In'}</span><ArrowRight size={22}/></button>
        <p className="login-register-prompt">New to PrimePro? <Link to="/register">Register</Link></p>
      </motion.form>
    </div>
  </main>;
}
