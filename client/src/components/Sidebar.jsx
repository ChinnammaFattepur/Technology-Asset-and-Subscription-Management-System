import {useEffect,useRef,useState} from 'react';
import {NavLink,useLocation,useNavigate} from 'react-router-dom';
import {useAuth} from '../context/AuthContext';
import {can} from '../permissions';
import {AnimatePresence,motion} from 'framer-motion';
import {
  Home,
  Layers,
  CalendarDays,
  ShoppingCart,
  ShieldCheck,
  CreditCard,
  Folder,
  ChartNoAxesCombined,
  Users,
  Network,
  FileText,
  Bell,
  Settings,
  ChevronDown,
  X
} from 'lucide-react';

const links=[
  {name:'Dashboard',path:'/',icon:Home},
  {
    name:'Services & Subscriptions',
    path:'/services',
    icon:Layers,
    children:[
      {name:'All Services',path:'/services'},
      {name:'Add Subscription',path:'/services?new=1'}
    ]
  },
  {
    name:'Renewals',
    path:'/renewals',
    icon:CalendarDays,
    children:[
      {name:'Upcoming (30 Days)',path:'/renewals'},
      {name:'Renewal Schedule',path:'/renewals?view=schedule'}
    ]
  },
  {
    name:'Purchase Management',
    path:'/purchases',
    icon:ShoppingCart,
    children:[
      {name:'Purchase Requests',path:'/purchases'},
      {name:'Purchase Orders',path:'/purchases?view=orders'}
    ]
  },
  {
    name:'Approval Workflow',
    path:'/approvals',
    icon:ShieldCheck
  },
  {
    name:'Payments & Billing',
    path:'/payments',
    icon:CreditCard,
    children:[
      {name:'Invoices',path:'/payments'},
      {name:'Payment History',path:'/payments?view=history'}
    ]
  },
  {
    name:'Documents',
    path:'/documents',
    icon:Folder,
    children:[
      {name:'Contracts & SLAs',path:'/documents'},
      {name:'Compliance Files',path:'/documents?view=compliance'}
    ]
  },
  {
    name:'Reports & Analytics',
    path:'/reports',
    icon:ChartNoAxesCombined,
    children:[
      {name:'Spend Analytics',path:'/reports'},
      {name:'Usage Reports',path:'/reports?section=services'}
    ]
  },
  {
    name:'User Management',
    path:'/users',
    icon:Users,
    children:[
      {name:'Directory',path:'/users'},
      {name:'Roles & Access',path:'/users?view=roles'}
    ]
  },
  {
    name:'Providers & Categories',
    path:'/providers',
    icon:Network,
    children:[
      {name:'Providers',path:'/providers'},
      {name:'Categories',path:'/providers?view=categories'}
    ]
  },
  {name:'Audit Logs',path:'/audit-logs',icon:FileText},
  {name:'Notifications',path:'/notifications',icon:Bell,showBadge:true},
  {name:'Settings',path:'/settings',icon:Settings}
];

export default function Sidebar({collapsed=false,mobileOpen=false,onCloseMobile,notificationCount=0}){
  const [openMenu,setOpenMenu]=useState(null);
  const location=useLocation();
  const navigate=useNavigate();
  const {user}=useAuth();
  const wasMobileOpen=useRef(false);
  const [mobileViewport,setMobileViewport]=useState(()=>typeof window!=='undefined'&&window.innerWidth<=850);
  useEffect(()=>{
    const media=window.matchMedia('(max-width: 850px)');
    const update=()=>setMobileViewport(media.matches);
    update();
    media.addEventListener?.('change',update);
    return ()=>media.removeEventListener?.('change',update);
  },[]);
  useEffect(()=>{
    if(mobileOpen) document.querySelector('.sidebar .mobile-close')?.focus();
    else if(wasMobileOpen.current) document.getElementById('sidebar-toggle')?.focus();
    wasMobileOpen.current=mobileOpen;
  },[mobileOpen]);
  const resourceByPath={'/':'dashboard','/services':'services','/renewals':'renewals','/purchases':'purchases','/approvals':'approvals','/payments':'payments','/documents':'documents','/reports':'reports','/users':'users','/providers':'providers','/audit-logs':'audit','/notifications':'notifications','/settings':'settings'};
  const dashboardPath=path=>path==='/'?'/dashboard':`/dashboard${path}`;
  const visibleLinks=links.filter(item=>can(user,resourceByPath[item.path]||'dashboard','view'));

  function toggleSubmenu(e,name){
    e.preventDefault();
    e.stopPropagation();
    if(collapsed) return;
    setOpenMenu(prev=>prev===name?null:name);
  }

  return (
    <aside id="primary-sidebar" inert={mobileViewport&&!mobileOpen?'':undefined} className={`sidebar${collapsed?' collapsed':''}${mobileOpen?' open':''}`} aria-label="Primary Navigation">
      <div className="sidebar-glow" aria-hidden="true">
        <svg viewBox="0 0 260 140" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M-20 120C35 88 78 112 130 78C174 49 214 60 260 22" stroke="url(#goldWave1)" strokeWidth="1.5" strokeOpacity="0.35"/>
          <path d="M-20 135C44 96 92 126 154 88C198 60 228 72 268 42" stroke="url(#goldWave1)" strokeWidth="1.1" strokeOpacity="0.22"/>
          <defs>
            <linearGradient id="goldWave1" x1="0" y1="120" x2="260" y2="20" gradientUnits="userSpaceOnUse">
              <stop stopColor="#E5AD43"/>
              <stop offset="1" stopColor="#E5AD43" stopOpacity="0"/>
            </linearGradient>
          </defs>
        </svg>
      </div>

      <div className="brand">
        <div className="brand-mark" aria-hidden="true">
          <svg viewBox="0 0 40 40" width="32" height="32" fill="none">
            <defs>
              <linearGradient id="primeGold" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FCE09B"/>
                <stop offset="50%" stopColor="#E5AD43"/>
                <stop offset="100%" stopColor="#B87A1E"/>
              </linearGradient>
            </defs>
            <path d="M10 33L15.5 8H24.5C29.8 8 33 10.9 32.1 16C31.2 21.1 26.9 23.8 21.5 23.8H16.8L14.9 33H10ZM17.8 19.2H21.7C24.6 19.2 26.6 17.9 27.1 15.6C27.5 13.4 26 12.2 23.1 12.2H19.3L17.8 19.2Z" fill="url(#primeGold)"/>
          </svg>
        </div>
        {!collapsed&&(
          <div className="brand-copy">
            <b>PrimePro</b>
            <span>Technologies</span>
          </div>
        )}
        {mobileOpen&&(
          <button type="button" className="icon-btn mobile-close" onClick={onCloseMobile} aria-label="Close navigation">
            <X size={18}/>
          </button>
        )}
      </div>

      <nav>
        {visibleLinks.map(item=>{
          const Icon=item.icon;
          const hasChildren=Boolean(item.children?.length);
          const isExpanded=openMenu===item.name&&!collapsed;
          const itemPath=dashboardPath(item.path);
          const isActivePath=itemPath==='/dashboard'?location.pathname==='/dashboard':location.pathname===itemPath;

          return (
            <div key={item.name} className={`nav-group${isExpanded?' expanded':''}`}>
              <div className={`nav-row${isActivePath?' active':''}`}>
                {isActivePath&&(
                  <motion.span
                    layoutId="activeNavIndicator"
                    className="nav-active-bg"
                    transition={{type:'spring',stiffness:380,damping:34}}
                  />
                )}
                <NavLink
                  to={itemPath}
                  end={item.path==='/'}
                  title={collapsed?(item.showBadge&&notificationCount>0?`${item.name} (${notificationCount})`:item.name):undefined}
                  onClick={()=>{
                    if(mobileOpen&&onCloseMobile) onCloseMobile();
                  }}
                  className={({isActive})=>`nav-link${isActive?' active':''}`}
                >
                  <Icon size={17} className="nav-icon"/>
                  {!collapsed&&<span className="nav-label">{item.name}</span>}
                  {!collapsed&&item.showBadge&&notificationCount>0&&(
                    <span className="nav-badge">{notificationCount}</span>
                  )}
                </NavLink>
                {!collapsed&&hasChildren&&(
                  <button
                    type="button"
                    className={`nav-chevron-btn${isExpanded?' rotated':''}`}
                    onClick={e=>toggleSubmenu(e,item.name)}
                    aria-label={`Toggle ${item.name} submenu`}
                    aria-expanded={isExpanded}
                  >
                    <ChevronDown size={13}/>
                  </button>
                )}
              </div>

              <AnimatePresence initial={false}>
                {isExpanded&&hasChildren&&(
                  <motion.div
                    className="nav-submenu"
                    initial={{height:0,opacity:0}}
                    animate={{height:'auto',opacity:1}}
                    exit={{height:0,opacity:0}}
                    transition={{duration:0.2,ease:'easeInOut'}}
                  >
                    {item.children.map(sub=>(
                      <button
                        key={sub.name}
                        type="button"
                        className="nav-sublink"
                        onClick={()=>{
                          navigate(dashboardPath(sub.path.split('?')[0])+sub.path.slice(sub.path.indexOf('?')===-1?sub.path.length:sub.path.indexOf('?')));
                          if(mobileOpen&&onCloseMobile) onCloseMobile();
                        }}
                      >
                        <i/>
                        <span>{sub.name}</span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
