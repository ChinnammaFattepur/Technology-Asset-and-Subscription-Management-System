import {useEffect,useRef,useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {AnimatePresence,motion} from 'framer-motion';
import {Search,Bell,HelpCircle,ChevronDown,LogOut,Settings,Layers,ShoppingCart,ShieldCheck,Menu} from 'lucide-react';
import {useAuth} from '../context/AuthContext';

function getInitials(user){
  const source=user?.name||user?.role||'Super Admin';
  const parts=source.trim().split(/\s+/);
  if(parts.length>=2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return source.slice(0,2).toUpperCase();
}

export default function Header({collapsed=false,mobileOpen=false,onToggleSidebar,notificationCount=0}){
  const {user,logout}=useAuth();
  const navigate=useNavigate();
  const searchRef=useRef(null);
  const profileRef=useRef(null);
  const helpRef=useRef(null);

  const [query,setQuery]=useState('');
  const [profileOpen,setProfileOpen]=useState(false);
  const [helpOpen,setHelpOpen]=useState(false);
  const [mobileViewport,setMobileViewport]=useState(()=>typeof window!=='undefined'&&window.innerWidth<=850);

  useEffect(()=>{
    const media=window.matchMedia('(max-width: 850px)');
    const update=()=>setMobileViewport(media.matches);
    update();
    media.addEventListener?.('change',update);
    return ()=>media.removeEventListener?.('change',update);
  },[]);

  useEffect(()=>{
    const onKeyDown=e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault();
        searchRef.current?.focus();
      }else if(e.key==='Escape'){
        setProfileOpen(false);
        setHelpOpen(false);
      }
    };
    const onClickOutside=e=>{
      if(profileRef.current&&!profileRef.current.contains(e.target)) setProfileOpen(false);
      if(helpRef.current&&!helpRef.current.contains(e.target)) setHelpOpen(false);
    };
    window.addEventListener('keydown',onKeyDown);
    document.addEventListener('mousedown',onClickOutside);
    return ()=>{
      window.removeEventListener('keydown',onKeyDown);
      document.removeEventListener('mousedown',onClickOutside);
    };
  },[]);

  function handleSearchSubmit(e){
    e.preventDefault();
    const trimmed=query.trim();
    navigate(trimmed?`/dashboard/services?search=${encodeURIComponent(trimmed)}`:'/dashboard/services');
  }

  return (
    <header className="topbar">
      <motion.button
        type="button"
        className="icon-btn sidebar-toggle"
        onClick={onToggleSidebar}
        whileTap={{scale:0.94}}
        id="sidebar-toggle"
        aria-label={mobileViewport?(mobileOpen?'Close navigation':'Open navigation'):(collapsed?'Expand sidebar':'Collapse sidebar')}
        aria-expanded={mobileViewport?mobileOpen:!collapsed}
        aria-controls="primary-sidebar"
        title={mobileViewport?(mobileOpen?'Close navigation':'Open navigation'):(collapsed?'Expand sidebar':'Collapse sidebar')}
      >
        <Menu size={23}/>
      </motion.button>

      <form className="search" onSubmit={handleSearchSubmit} role="search">
        <Search size={18} className="search-icon"/>
        <input
          ref={searchRef}
          value={query}
          onChange={e=>setQuery(e.target.value)}
          placeholder="Search services, providers, invoices..."
          aria-label="Search services, providers, invoices"
        />
        <kbd>Ctrl + K</kbd>
      </form>

      <div className="top-actions">
        <motion.button
          type="button"
          className="icon-btn notification"
          onClick={()=>navigate('/dashboard/notifications')}
          whileTap={{scale:0.94}}
          aria-label={notificationCount>0?`Notifications (${notificationCount} upcoming renewals)`:'Notifications'}
          title={notificationCount>0?`Notifications (${notificationCount})`:'Notifications'}
        >
          <Bell size={22}/>
          {notificationCount>0&&<span className="notif-dot" aria-hidden="true"/>}
        </motion.button>

        <div className="header-popover-wrap" ref={helpRef}>
          <motion.button
            type="button"
            className="icon-btn"
            onClick={()=>{
              setHelpOpen(v=>!v);
              setProfileOpen(false);
            }}
            whileTap={{scale:0.94}}
            aria-label="Help and shortcuts"
            aria-expanded={helpOpen}
            title="Help"
          >
            <HelpCircle size={22}/>
          </motion.button>

          <AnimatePresence>
            {helpOpen&&(
              <motion.div
                className="header-dropdown help-dropdown"
                initial={{opacity:0,y:6,scale:0.97}}
                animate={{opacity:1,y:0,scale:1}}
                exit={{opacity:0,y:6,scale:0.97}}
                transition={{duration:0.18,ease:'easeInOut'}}
              >
                <div className="dropdown-header">
                  <b>Quick Help</b>
                  <span>PrimePro Workspace</span>
                </div>
                <div className="help-shortcut-row">
                  <span>Quick Search</span>
                  <kbd>Ctrl + K</kbd>
                </div>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={()=>{
                    setHelpOpen(false);
                    navigate('/dashboard/services');
                  }}
                >
                  <Layers size={14}/>
                  <span>Manage Services</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={()=>{
                    setHelpOpen(false);
                    navigate('/dashboard/purchases');
                  }}
                >
                  <ShoppingCart size={14}/>
                  <span>Purchase Requests</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item"
                  onClick={()=>{
                    setHelpOpen(false);
                    navigate('/dashboard/approvals');
                  }}
                >
                  <ShieldCheck size={14}/>
                  <span>Approval Workflow</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="header-divider" aria-hidden="true"/>

        <div className="header-popover-wrap" ref={profileRef}>
          <motion.button
            type="button"
            className="profile-trigger"
            onClick={()=>{
              setProfileOpen(v=>!v);
              setHelpOpen(false);
            }}
            whileTap={{scale:0.98}}
            aria-expanded={profileOpen}
            aria-haspopup="menu"
          >
            <div className="avatar">{getInitials(user)}</div>
            <span className="profile-role">{user?.role||'Super Admin'}</span>
            <ChevronDown size={15} className={`profile-chevron${profileOpen?' open':''}`}/>
          </motion.button>

          <AnimatePresence>
            {profileOpen&&(
              <motion.div
                className="header-dropdown profile-dropdown"
                role="menu"
                initial={{opacity:0,y:8,scale:0.97}}
                animate={{opacity:1,y:0,scale:1}}
                exit={{opacity:0,y:8,scale:0.97}}
                transition={{duration:0.18,ease:'easeInOut'}}
              >
                <div className="dropdown-header">
                  <b>{user?.name||'Super Admin'}</b>
                  <span>{user?.email||'admin@primepro.local'}</span>
                </div>
                <button
                  type="button"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={()=>{
                    setProfileOpen(false);
                    navigate('/dashboard/settings');
                  }}
                >
                  <Settings size={14}/>
                  <span>Settings</span>
                </button>
                <button
                  type="button"
                  className="dropdown-item danger"
                  role="menuitem"
                  onClick={()=>{
                    setProfileOpen(false);
                    logout();
                  }}
                >
                  <LogOut size={14}/>
                  <span>Logout</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </header>
  );
}
