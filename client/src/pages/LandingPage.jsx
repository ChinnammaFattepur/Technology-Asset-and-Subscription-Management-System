import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {animate,motion,useInView,useMotionValue,useReducedMotion,useTransform} from 'framer-motion';
import {ArrowDown,ArrowRight,BarChart3,Check,ChevronDown,ClipboardCheck,FileText,Layers3,LockKeyhole,Mail,Menu,Monitor,Phone,Play,RefreshCw,ShieldCheck,ShoppingCart,Users,Wallet,X,Zap} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import api from '../services/api';
import '../styles/landing.css';

const modules=[
  [Monitor,'Assets & Services','Keep technology assets, service ownership and key records organized.'],
  [Layers3,'Subscription Management','See subscriptions and renewals together across your organization.'],
  [ShoppingCart,'Purchases & Approvals','Coordinate purchase requests through the approval workflow.'],
  [Wallet,'Payments & Billing','Track invoices and payment activity from one workspace.'],
  [RefreshCw,'Renewals','Review upcoming renewals and plan follow up in advance.'],
  [FileText,'Documents & Compliance','Keep supporting documents and compliance files accessible.'],
  [BarChart3,'Reports & Analytics','Explore operational reports for better visibility.'],
  [Users,'User & Access Management','Manage user access with role based permissions.']
];
const questions=[
  ['What is PrimePro?','PrimePro brings technology assets, subscriptions, procurement, payments, renewals and related records into one workspace.'],
  ['Which teams can use PrimePro?','The application supports role based access for Super Admin, Manager, Employee and MD roles. Available actions depend on assigned permissions.'],
  ['What can I manage in PrimePro?','Available areas include services, renewals, purchases, approvals, payments, documents, reports, providers, users, audit logs, notifications and settings.'],
  ['How can I get access?','Use the existing registration flow or sign in with your organization account. Access to modules is controlled by your assigned role.']
];
const NAVBAR_CONTACT={emailHref:'mailto:sales@primepro.example',phoneHref:'tel:+919999999999',whatsappNumber:'919999999999',whatsappMessage:'Hello PrimePro, I am interested in your Technology Asset & Subscription Management System. Please share more details.'};
const footerContact={email:'sales@primepro.example',phone:'+91 99999 99999',phoneHref:'+919999999999'};

function Brand(){return <a className="lp-brand" href="#home" aria-label="PrimePro home"><span className="lp-mark">P</span><span>Prime<span>Pro</span><sup>™</sup></span></a>}
function DashboardPreview(){return <div className="lp-device" aria-label="Illustration of the PrimePro management dashboard">
  <div className="lp-screen"><aside className="lp-preview-nav"><span className="lp-preview-mark">P</span>{['Overview','Services','Renewals','Purchases','Payments','Reports'].map((x,i)=><span className={i===0?'selected':''} key={x}><i/>{x}</span>)}</aside>
    <div className="lp-preview-main"><div className="lp-preview-top"><b>Workspace overview</b><span>Product preview</span></div><h3>Technology operations</h3><p>Everything in view, all in one place.</p>
      <div className="lp-kpis"><div><small>Assets tracked</small><b>Organization wide</b><i>Updated as your team works</i></div><div><small>Subscriptions</small><b>One clear view</b><i>Owners and renewals</i></div><div><small>Pending actions</small><b>Ready to review</b><i>Requests and approvals</i></div></div>
      <div className="lp-preview-bottom"><div className="lp-chart"><b>Activity overview</b><div className="lp-chart-lines"><span/><span/><span/><svg viewBox="0 0 400 100" preserveAspectRatio="none"><path d="M0 76 C45 65 55 72 90 48 S150 68 190 40 S245 55 290 27 S350 40 400 12"/></svg></div><div className="lp-chart-labels"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Today</span></div></div><div className="lp-preview-check"><ShieldCheck/><b>Access controls</b><span>Role based workspace</span><small><Check size={13}/> Activity logging</small><small><Check size={13}/> Managed permissions</small></div></div>
    </div>
  </div><div className="lp-device-base"/><span className="lp-device-shadow"/>
</div>}

function AnimatedMetric({value}){
  const ref=useRef(null);
  const inView=useInView(ref,{once:false,amount:.5});
  const reduceMotion=useReducedMotion();
  const count=useMotionValue(0);
  const display=useTransform(count,current=>Math.round(current).toLocaleString());
  useEffect(()=>{
    if(value===null||value===undefined){count.set(0);return;}
    if(!inView)return;
    if(reduceMotion){count.set(value);return;}
    count.set(0);
    const controls=animate(count,value,{duration:.9,ease:'easeOut'});
    return()=>controls.stop();
  },[count,inView,reduceMotion,value]);
  return <strong className="lp-glance-value" ref={ref} aria-live="polite">{value===null||value===undefined?'—':<motion.span>{display}</motion.span>}</strong>;
}

export default function LandingPage(){
  const {user}=useAuth();
  const [menuOpen,setMenuOpen]=useState(false);
  const [activeSection,setActiveSection]=useState('home');
  const [openFaq,setOpenFaq]=useState(-1);
  const [overview,setOverview]=useState({loading:false,error:false,metrics:{assets:null,subscriptions:null,approvals:null,renewals:null}});
  const closeMenu=()=>setMenuOpen(false);
  useEffect(()=>{
    if(!menuOpen||window.innerWidth>1050)return undefined;
    const previousOverflow=document.body.style.overflow;
    const closeOnEscape=event=>{
      if(event.key==='Escape')setMenuOpen(false);
    };
    const closeOnDesktopResize=()=>{
      if(window.innerWidth>1050)setMenuOpen(false);
    };
    document.body.style.overflow='hidden';
    window.addEventListener('keydown',closeOnEscape);
    window.addEventListener('resize',closeOnDesktopResize);
    return()=>{
      document.body.style.overflow=previousOverflow;
      window.removeEventListener('keydown',closeOnEscape);
      window.removeEventListener('resize',closeOnDesktopResize);
    };
  },[menuOpen]);
  useEffect(()=>{
    if(!user){setOverview({loading:false,error:false,metrics:{assets:null,subscriptions:null,approvals:null,renewals:null}});return;}
    let active=true;
    setOverview({loading:true,error:false,metrics:{assets:null,subscriptions:null,approvals:null,renewals:null}});
    Promise.allSettled([api.get('/dashboard/summary'),api.get('/approvals/summary')]).then(([dashboard,approvals])=>{
      if(!active)return;
      const dashboardData=dashboard.status==='fulfilled'?dashboard.value.data:{};
      const approvalData=approvals.status==='fulfilled'?approvals.value.data:{};
      setOverview({loading:false,error:dashboard.status==='rejected'||approvals.status==='rejected',metrics:{
        assets:dashboardData.totalServices??null,
        subscriptions:dashboardData.activeSubscriptions??null,
        approvals:approvalData.totalPendingApprovals??null,
        renewals:dashboardData.upcomingRenewals??null
      }});
    });
    return()=>{active=false;};
  },[user]);
  useEffect(()=>{
    if(!('IntersectionObserver' in window))return;
    const sectionIds=['home','features','modules','benefits','preview','faq'];
    const sections=sectionIds.map(id=>document.getElementById(id)).filter(Boolean);
    const observer=new IntersectionObserver(entries=>{
      const visible=entries.filter(entry=>entry.isIntersecting);
      if(!visible.length)return;
      visible.sort((a,b)=>Math.abs(a.boundingClientRect.top-76)-Math.abs(b.boundingClientRect.top-76));
      setActiveSection(visible[0].target.id);
    },{rootMargin:'-76px 0px -62% 0px',threshold:0});
    sections.forEach(section=>observer.observe(section));
    return()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||!('IntersectionObserver' in window))return;
    const page=document.querySelector('.landing-page');
    if(!page)return;
    const revealTimers=new Map();
    const resetTargets=new Set();
    let resetFrame=0;
    const targets=page.querySelectorAll('.lp-brand,.lp-nav > a,.lp-header-actions > *,.lp-menu-toggle,.lp-hero-copy > *,.lp-hero-art,.lp-section-copy > *,.lp-why-image,.lp-module-tiles > .lp-tile,.lp-centered-heading > *,.lp-feature-card,.lp-module-card,.lp-glance-heading > *,.lp-glance-card,.lp-role-heading > *,.lp-role-card,.lp-preview-grid > div:first-child > *,.lp-preview-small,.lp-faq-copy > *,.lp-accordion article,.lp-footer-main > div,.lp-footer-bottom > *');
    const siblingCounts=new Map();
    targets.forEach(target=>{
      const parent=target.parentElement;
      const siblingIndex=siblingCounts.get(parent)||0;
      siblingCounts.set(parent,siblingIndex+1);
      target.style.setProperty('--lp-enter-delay',`${Math.min(siblingIndex,7)*100}ms`);
      target.classList.add('lp-reveal');
    });
    const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
      const target=entry.target;
      if(entry.isIntersecting){
        if(target.classList.contains('lp-revealed'))return;
        resetTargets.delete(target);
        target.classList.remove('lp-reveal-reset');
        target.classList.add('lp-revealed');
        const delay=parseFloat(target.style.getPropertyValue('--lp-enter-delay'))||0;
        const timer=window.setTimeout(()=>{target.classList.add('lp-reveal-settled');revealTimers.delete(target);},620+delay+30);
        revealTimers.set(target,timer);
      }else{
        const timer=revealTimers.get(target);
        if(timer!==undefined){window.clearTimeout(timer);revealTimers.delete(target);}
        target.classList.add('lp-reveal-reset');
        target.classList.remove('lp-revealed','lp-reveal-settled');
        resetTargets.add(target);
        if(!resetFrame)resetFrame=window.requestAnimationFrame(()=>{
          resetFrame=0;
          resetTargets.forEach(resetTarget=>resetTarget.classList.remove('lp-reveal-reset'));
          resetTargets.clear();
        });
      }
    }),{threshold:.12,rootMargin:'0px 0px -24px 0px'});
    targets.forEach(target=>observer.observe(target));
    page.classList.add('lp-motion-ready');
    const canParallax=window.matchMedia('(min-width: 761px)').matches;
    const parallaxTargets=canParallax?page.querySelectorAll('[data-lp-parallax]'):[];
    let parallaxFrame=0;
    const updateParallax=()=>{
      parallaxFrame=0;
      const viewportHeight=window.innerHeight;
      parallaxTargets.forEach(target=>{
        const bounds=target.getBoundingClientRect();
        if(bounds.bottom<0||bounds.top>viewportHeight){target.style.setProperty('--lp-parallax-offset','0px');return;}
        const speed=Number(target.dataset.lpParallax)||0;
        const midpoint=bounds.top+bounds.height/2;
        const offset=Math.max(-14,Math.min(14,(viewportHeight/2-midpoint)*speed));
        target.style.setProperty('--lp-parallax-offset',`${offset.toFixed(1)}px`);
      });
    };
    const requestParallaxUpdate=()=>{if(!parallaxFrame)parallaxFrame=window.requestAnimationFrame(updateParallax);};
    if(parallaxTargets.length){
      window.addEventListener('scroll',requestParallaxUpdate,{passive:true});
      window.addEventListener('resize',requestParallaxUpdate);
      requestParallaxUpdate();
    }
    return()=>{
      observer.disconnect();
      revealTimers.forEach(timer=>window.clearTimeout(timer));
      page.classList.remove('lp-motion-ready');
      if(resetFrame)window.cancelAnimationFrame(resetFrame);
      resetTargets.clear();
      if(parallaxFrame)window.cancelAnimationFrame(parallaxFrame);
      window.removeEventListener('scroll',requestParallaxUpdate);
      window.removeEventListener('resize',requestParallaxUpdate);
    };
  },[]);
  return <main className="landing-page">
    <header className="lp-header"><div className="lp-nav-wrap"><div className="lp-header-brand"><Brand/><span className="lp-header-divider" aria-hidden="true"/></div><button className="lp-menu-toggle" aria-label={menuOpen?'Close menu':'Open menu'} aria-expanded={menuOpen} onClick={()=>setMenuOpen(v=>!v)}>{menuOpen?<X/>:<Menu/>}</button>
      <nav className={menuOpen?'lp-nav open':'lp-nav'} aria-label="Main navigation">{[['Home','#home'],['Features','#features'],['Modules','#modules'],['Benefits','#benefits'],['Preview','#preview'],['FAQ','#faq']].map(([label,to])=><a className={activeSection===to.slice(1)?'active':''} href={to} key={label} onClick={()=>{setActiveSection(to.slice(1));closeMenu();}}>{label}</a>)}<div className="lp-mobile-actions"><div className="lp-mobile-contact"><a href={NAVBAR_CONTACT.emailHref} aria-label="Email Us" title="Email Us"><Mail size={17}/></a><a href={NAVBAR_CONTACT.phoneHref} aria-label="Call Us" title="Call Us"><Phone size={17}/></a></div><div className="lp-mobile-auth"><Link to="/login" onClick={closeMenu}>Login</Link><Link className="lp-button gold" to="/register" onClick={closeMenu}>Get Started <ArrowRight size={16}/></Link></div></div></nav>
      <div className="lp-header-actions"><div className="lp-header-contact"><a href={NAVBAR_CONTACT.emailHref} aria-label="Email Us" title="Email Us"><Mail size={17}/></a><a href={NAVBAR_CONTACT.phoneHref} aria-label="Call Us" title="Call Us"><Phone size={17}/></a></div><div className="lp-header-cta"><Link className="lp-login" to="/login">Login</Link><Link className="lp-button gold" to="/register">Get Started <ArrowRight size={16}/></Link></div></div>
    </div></header>
    <a className="lp-whatsapp-float" href={`https://wa.me/${NAVBAR_CONTACT.whatsappNumber}?text=${encodeURIComponent(NAVBAR_CONTACT.whatsappMessage)}`} target="_blank" rel="noopener noreferrer" aria-label="Chat with us on WhatsApp"><svg className="lp-whatsapp-mark" viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3a12.7 12.7 0 0 0-10.9 19.2L3.4 29l7-1.8A12.8 12.8 0 1 0 16 3Zm0 23.3h-.1a10.5 10.5 0 0 1-5.3-1.4l-.4-.2-4.1 1.1 1.1-4-.3-.4a10.5 10.5 0 1 1 9.1 4.9Z"/><path fill="currentColor" d="M21.8 18.2c-.3-.2-1.8-.9-2.1-1s-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1-.3-.2-1.3-.5-2.5-1.6-.9-.8-1.6-1.8-1.8-2.1-.2-.3 0-.5.2-.6l.5-.6.3-.5c.1-.2 0-.4 0-.6l-1-2.3c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.8.4-.3.3-1.1 1.1-1.1 2.6s1.1 3 1.3 3.2c.2.2 2.2 3.4 5.3 4.7.8.3 1.3.5 1.8.7.8.2 1.4.2 2 .1.6-.1 1.9-.8 2.1-1.5.3-.7.3-1.4.2-1.5-.1-.2-.3-.2-.6-.4Z"/></svg></a>
    <section className="lp-hero" id="home">
      <div className="lp-hero-orbit" aria-hidden="true"/><div className="lp-container lp-hero-grid">
        <div className="lp-hero-copy"><span className="lp-eyebrow"><Layers3 size={17}/> Technology Management Made Simple</span><h1>Technology Asset &amp; Subscription <em>Management System</em></h1><p>A comprehensive, secure and role based platform to manage your technology assets, subscriptions, purchases, payments and renewals across departments — all in one place.</p><div className="lp-hero-actions"><Link className="lp-button green" to="/register">Get Started Now <ArrowRight size={19}/></Link><a className="lp-button outline" href="#preview"><span className="lp-play"><Play size={13} fill="currentColor"/></span> Watch Demo</a></div>
          <div className="lp-trust"><span><ShieldCheck/>Secure &amp; Compliant</span><i/><span><Layers3/>Unified Management</span><i/><span><BarChart3/>Real time Insights</span></div>
        </div><div className="lp-hero-art" data-lp-parallax="0.012"><div className="lp-art-halo" data-lp-parallax="0.03"/><DashboardPreview/><div className="lp-art-leaf leaf-one" data-lp-parallax="0.045"/><div className="lp-art-leaf leaf-two" data-lp-parallax="0.055"/></div>
      </div>
      <div className="lp-container lp-stats">
        <motion.article className="lp-stat lp-stat--roles" initial={{opacity:0,y:12}} whileInView={{opacity:1,y:0}} viewport={{once:false,amount:.35}} transition={{duration:.62,delay:0}} whileHover={{y:-3}}>
          <Users/><div className="lp-stat-copy"><div className="lp-stat-heading"><b>4</b><strong>User Roles</strong></div><p>Super Admin, Manager, Employee, MD</p></div>
        </motion.article>
        <motion.article className="lp-stat lp-stat--modules" initial={{opacity:0,y:12}} whileInView={{opacity:1,y:0}} viewport={{once:false,amount:.35}} transition={{duration:.62,delay:.1}} whileHover={{y:-3}}>
          <Layers3/><div className="lp-stat-copy"><div className="lp-stat-heading"><b>15+</b><strong>Integrated Modules</strong></div><p>Assets, Subscriptions, Purchases &amp; More</p></div>
        </motion.article>
        <motion.article className="lp-stat lp-stat--access" initial={{opacity:0,y:12}} whileInView={{opacity:1,y:0}} viewport={{once:false,amount:.35}} transition={{duration:.62,delay:.2}} whileHover={{y:-3}}>
          <ShieldCheck/><div className="lp-stat-copy"><div className="lp-stat-heading"><b>Role based</b><strong>Data Access</strong></div><p>Permissions &amp; audit activity</p></div>
        </motion.article>
        <motion.article className="lp-stat lp-stat--visibility" initial={{opacity:0,y:12}} whileInView={{opacity:1,y:0}} viewport={{once:false,amount:.35}} transition={{duration:.62,delay:.3}} whileHover={{y:-3}}>
          <BarChart3/><div className="lp-stat-copy"><div className="lp-stat-heading"><b>360°</b><strong>Operational Visibility</strong></div><p>Reports and activity in one place</p></div>
        </motion.article>
      </div>
    </section>
    <section className="lp-why lp-section" id="benefits"><div className="lp-container lp-why-grid"><div className="lp-section-copy"><span className="lp-kicker">Why PrimePro?</span><h2>A Complete Solution for Your Technology Operations</h2><p>Streamline asset and subscription management, coordinate procurement and approvals, track payments, and keep records organized with one easy to use platform.</p><a className="lp-text-link" href="#modules">Explore the platform <ArrowRight size={17}/></a></div><div className="lp-module-tiles">{[[Monitor,'Asset Tracking'],[Layers3,'Subscription Management'],[ShoppingCart,'Purchases & Approvals'],[Wallet,'Payments & Billing'],[RefreshCw,'Renewals'],[FileText,'Documents & Compliance'],[BarChart3,'Reports & Analytics'],[Users,'Role Based Access']].map(([Icon,title])=><a className="lp-tile" href="#modules" key={title}><Icon/><b>{title}</b></a>)}</div><img className="lp-why-image" data-lp-parallax="0.018" src="/images/primepro-why.png" alt="PrimePro workspace displayed on a laptop, surrounded by icons for connected technology operations" /></div></section>
    <section className="lp-glance-section" aria-labelledby="lp-glance-title"><div className="lp-container"><div className="lp-glance-heading"><span className="lp-glance-eyebrow">Your workspace, at a glance</span><h2 id="lp-glance-title">Technology at a Glance</h2><p>A quick look at your technology environment and subscription health.</p></div>{overview.error&&<p className="lp-glance-status" role="status">Some workspace values are currently unavailable.</p>}{!user&&<p className="lp-glance-status">Sign in to view your workspace metrics.</p>}<div className="lp-glance-grid">{[[Monitor,'Technology Assets',overview.metrics.assets],[Layers3,'Active Subscriptions',overview.metrics.subscriptions],[ClipboardCheck,'Pending Approvals',overview.metrics.approvals],[RefreshCw,'Upcoming Renewals',overview.metrics.renewals]].map(([Icon,label,value],index)=><motion.article className="lp-glance-card" key={label} transition={{duration:.3,delay:index*.06}} whileHover={{y:-4}}><span className="lp-glance-icon"><Icon size={21}/></span><span className="lp-glance-label">{label}</span><AnimatedMetric value={value}/><span className="lp-glance-footnote">{overview.loading?'Loading current data':user?'Based on your access':'Workspace data'}</span></motion.article>)}</div></div></section>
    <section className="lp-role-section" aria-labelledby="lp-role-title"><div className="lp-container"><div className="lp-role-heading"><span className="lp-kicker">Access shaped around your work</span><h2 id="lp-role-title">Built for Every Role</h2><p>Role-based access and department-level control for your entire organization.</p></div><div className="lp-role-grid">{[[ShieldCheck,'01','Super Admin','Manage platform settings, user access and organization-wide operations.'],[Layers3,'02','Department Manager','Manage department services and renewals, and review eligible purchase approvals.'],[Users,'03','Employee','View assigned services and renewals, create purchase requests and access reports.'],[BarChart3,'04','MD / Executive Viewer','Review services, renewals, purchases and reports with view access.']].map(([Icon,number,title,description])=><motion.article className="lp-role-card" key={number} transition={{duration:.3}} whileHover={{y:-4}}><div className="lp-role-card-top"><span className="lp-role-number">{number}</span><span className="lp-role-icon"><Icon size={21}/></span></div><h3>{title}</h3><p>{description}</p></motion.article>)}</div></div></section>
    <section className="lp-section lp-features" id="features"><div className="lp-container"><div className="lp-centered-heading"><span className="lp-kicker">Built for connected operations</span><h2>Clarity across every technology workflow</h2><p>Keep teams aligned from the first purchase request through ongoing service and renewal management.</p></div><div className="lp-feature-grid">{[[Zap,'A more connected workflow','Bring service records, subscriptions, requests and payments into one place.'],[ClipboardCheck,'Clear approvals','Give teams a consistent way to create, review and follow purchase requests.'],[LockKeyhole,'Role based access','Use your organization’s configured permissions to control access by role.'],[BarChart3,'Useful visibility','Review operational activity and reports without piecing together separate records.']].map(([Icon,title,desc])=><article className="lp-feature-card" key={title}><span><Icon/></span><h3>{title}</h3><p>{desc}</p></article>)}</div></div></section>
    <section className="lp-section lp-modules" id="modules"><div className="lp-container"><div className="lp-centered-heading"><span className="lp-kicker">One workspace, connected modules</span><h2>Manage the details that keep work moving</h2><p>Explore the application areas available to your team, based on role permissions.</p></div><div className="lp-module-grid">{modules.map(([Icon,title,desc])=><article className="lp-module-card" key={title}><span><Icon/></span><h3>{title}</h3><p>{desc}</p><ArrowRight className="lp-card-arrow" size={17}/></article>)}</div></div></section>
    <section className="lp-section lp-preview-section" id="preview"><div className="lp-container lp-preview-grid"><div><span className="lp-kicker">A considered workspace</span><h2>See the whole picture.<br/><em>Make the next move.</em></h2><p>PrimePro brings the day to day tools into a clear workspace, with access shaped by your organization’s roles and permissions.</p><ul><li><Check/>A central view of technology operations</li><li><Check/>Connected service, purchasing and renewal workflows</li><li><Check/>Reports and activity records for your team</li></ul><Link to="/login" className="lp-text-link lp-workspace-signin-cta">Sign in to your workspace <ArrowRight size={17}/></Link></div><div className="lp-preview-small" data-lp-parallax="0.018"><DashboardPreview/></div></div></section>
    <section className="lp-section lp-faq" id="faq"><div className="lp-container lp-faq-grid"><div className="lp-faq-copy"><span className="lp-kicker">Frequently asked questions</span><h2>Good to know before you begin.</h2><p>Learn how PrimePro organizes technology operations and workspace access.</p></div><div className="lp-accordion">{questions.map(([q,a],index)=>{const isOpen=openFaq===index;const answerId=`lp-faq-answer-${index}`;return <article className={isOpen?'open':''} key={q} style={{'--faq-index':index}}><button id={`lp-faq-question-${index}`} onClick={()=>setOpenFaq(isOpen?-1:index)} aria-expanded={isOpen} aria-controls={answerId}><span>{q}</span><span className="lp-faq-chevron"><ChevronDown size={19}/></span></button><div className="lp-faq-answer" id={answerId} role="region" aria-labelledby={`lp-faq-question-${index}`} aria-hidden={!isOpen}><div><p>{a}</p></div></div></article>})}</div></div></section>
    <footer className="lp-footer"><div className="lp-footer-main lp-container"><div className="lp-footer-brand"><Brand/><p>Technology asset and subscription management for connected teams.</p></div><div><b>Explore</b><a href="#features">Features</a><a href="#modules">Modules</a><a href="#benefits">Benefits</a></div><div><b>Resources</b><a href="#preview">Product preview</a><a href="#faq">FAQ</a></div><div className="lp-footer-contact"><b>Contact</b><a className="lp-footer-contact-link" href={`mailto:${footerContact.email}`} aria-label={`Email Us at ${footerContact.email}`}><Mail size={24} aria-hidden="true"/><span><strong>Email Us</strong><small>{footerContact.email}</small></span></a><a className="lp-footer-contact-link" href={`tel:${footerContact.phoneHref}`} aria-label={`Call Us at ${footerContact.phone}`}><Phone size={24} aria-hidden="true"/><span><strong>Call Us</strong><small>{footerContact.phone}</small></span></a></div><div><b>Workspace</b><Link to="/login">Login</Link><Link to="/register">Get Started</Link></div></div><div className="lp-footer-copyright"><div className="lp-container lp-footer-bottom"><span>© 2026 PrimePro. All rights reserved.</span><a href="#home" onClick={event=>{event.preventDefault();const reduceMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;window.scrollTo({top:0,behavior:reduceMotion?'auto':'smooth'});}}>Back to top <ArrowDown size={14}/></a></div></div></footer>
  </main>
}
