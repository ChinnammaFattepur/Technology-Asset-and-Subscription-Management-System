import {useEffect,useState} from 'react';
import {Outlet} from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import Header from '../components/Header';
import api from '../services/api';

export default function AppLayout(){
  const [collapsed,setCollapsed]=useState(false);
  const [mobileOpen,setMobileOpen]=useState(false);
  const [notificationCount,setNotificationCount]=useState(0);

  useEffect(()=>{
    let active=true;
    const loadNotificationCount=()=>api.get('/notifications/summary')
      .then(r=>{
        if(active){
          setNotificationCount(Number(r.data?.unread||0));
        }
      })
      .catch(()=>{});
    loadNotificationCount();
    const onFocus=()=>loadNotificationCount();
    const interval=window.setInterval(loadNotificationCount,60000);
    window.addEventListener('focus',onFocus);
    return ()=>{active=false;window.clearInterval(interval);window.removeEventListener('focus',onFocus)};
  },[]);

  useEffect(()=>{
    const onResize=()=>{
      if(window.innerWidth>850) setMobileOpen(false);
    };
    window.addEventListener('resize',onResize);
    return ()=>window.removeEventListener('resize',onResize);
  },[]);

  useEffect(()=>{
    if(!mobileOpen||window.innerWidth>850) return undefined;
    const previousOverflow=document.body.style.overflow;
    const mainShell=document.querySelector('.main-shell');
    const previousShellOverflow=mainShell?.style.overflowY;
    document.body.style.overflow='hidden';
    if(mainShell) mainShell.style.overflowY='hidden';
    const onKeyDown=event=>{
      if(event.key==='Escape'){
        setMobileOpen(false);
        document.getElementById('sidebar-toggle')?.focus();
        return;
      }
      if(event.key==='Tab'){
        const sidebar=document.getElementById('primary-sidebar');
        const focusable=[...sidebar.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter(element=>!element.closest('[inert]')&&!element.hasAttribute('hidden'));
        if(!focusable.length){
          event.preventDefault();
          return;
        }
        const first=focusable[0];
        const last=focusable[focusable.length-1];
        if(!sidebar.contains(document.activeElement)){
          event.preventDefault();
          (event.shiftKey?last:first).focus();
        }else if(event.shiftKey&&document.activeElement===first){
          event.preventDefault();
          last.focus();
        }else if(!event.shiftKey&&document.activeElement===last){
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown',onKeyDown);
    return ()=>{
      document.body.style.overflow=previousOverflow;
      if(mainShell) mainShell.style.overflowY=previousShellOverflow;
      window.removeEventListener('keydown',onKeyDown);
    };
  },[mobileOpen]);

  return (
    <div className={`app-shell${collapsed?' is-collapsed':''}${mobileOpen?' mobile-nav-open':''}`}>
      {mobileOpen&&<div className="sidebar-backdrop" onClick={()=>setMobileOpen(false)} aria-hidden="true"/>}
      <Sidebar
        collapsed={collapsed}
        mobileOpen={mobileOpen}
        onCloseMobile={()=>setMobileOpen(false)}
        notificationCount={notificationCount}
      />
      <section className="main-shell">
        <Header
          collapsed={collapsed}
          mobileOpen={mobileOpen}
          onToggleSidebar={()=>{
            if(window.innerWidth<=850) setMobileOpen(v=>!v);
            else setCollapsed(v=>!v);
          }}
          notificationCount={notificationCount}
        />
        <main className="page-content">
          <Outlet/>
        </main>
      </section>
    </div>
  );
}
