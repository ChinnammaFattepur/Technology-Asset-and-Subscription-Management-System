import {lazy,Suspense} from 'react';
import {BrowserRouter,Routes,Route,Navigate,useLocation} from 'react-router-dom';
import {MotionConfig} from 'framer-motion';
import {AuthProvider} from './context/AuthContext';
import {ProtectedRoute,PermissionGuard} from './components/RouteAccess';
import AppLayout from './layouts/AppLayout';
import Dashboard from './pages/Dashboard';
import Services from './pages/Services';
import Renewals from './pages/Renewals';
import Purchases from './pages/Purchases';
import Approvals from './pages/Approvals';
import Payments from './pages/Payments';
import Login from './pages/Login';
import Register from './pages/Register';
import LandingPage from './pages/LandingPage';
import './styles/theme.css';
import './styles/route-access.css';

const Documents=lazy(()=>import('./pages/Documents'));
const Reports=lazy(()=>import('./pages/Reports'));
const Providers=lazy(()=>import('./pages/Providers'));
const UserManagement=lazy(()=>import('./pages/UserManagement'));
const AuditLogs=lazy(()=>import('./pages/AuditLogs'));
const SettingsPage=lazy(()=>import('./pages/Settings'));
const NotificationsPage=lazy(()=>import('./pages/Notifications'));
const allowed=(resource,element,action='view')=><PermissionGuard resource={resource} action={action}>{element}</PermissionGuard>;

function LegacyDashboardRedirect({section}){
  const location=useLocation();
  const suffix=location.pathname.slice(section.length+1);
  return <Navigate replace to={`/dashboard/${section}${suffix}${location.search}${location.hash}`}/>;
}

function Shell(){
  return <AuthProvider><Routes>
    <Route path="/" element={<LandingPage/>}/>
    <Route path="/login" element={<Login/>}/>
    <Route path="/register" element={<Register/>}/>
    <Route path="/dashboard" element={<ProtectedRoute><AppLayout/></ProtectedRoute>}>
      <Route index element={allowed('dashboard',<Dashboard/>)} />
      <Route path="services" element={allowed('services',<Services/>)} />
      <Route path="renewals" element={allowed('renewals',<Renewals/>)} />
      <Route path="purchases" element={allowed('purchases',<Purchases/>)} />
      <Route path="approvals" element={allowed('approvals',<Approvals/>)} />
      <Route path="payments" element={allowed('payments',<Payments/>)} />
      <Route path="documents" element={allowed('documents',<Suspense fallback={<div className="documents-page" aria-live="polite">Loading Documents…</div>}><Documents/></Suspense>)} />
      <Route path="reports" element={allowed('reports',<Suspense fallback={<div className="reports-page" aria-live="polite">Loading reports…</div>}><Reports/></Suspense>)} />
      <Route path="providers" element={allowed('providers',<Suspense fallback={<div className="providers-page" aria-live="polite">Loading providers…</div>}><Providers/></Suspense>)} />
      <Route path="users" element={allowed('users',<Suspense fallback={<div className="users-page" aria-live="polite">Loading user management…</div>}><UserManagement/></Suspense>)} />
      <Route path="audit-logs" element={allowed('audit',<Suspense fallback={<div className="audit-page" aria-live="polite">Loading audit activity…</div>}><AuditLogs/></Suspense>)} />
      <Route path="settings" element={allowed('settings',<Suspense fallback={<div className="settings-page" aria-live="polite">Loading Settings…</div>}><SettingsPage/></Suspense>)} />
      <Route path="notifications" element={allowed('notifications',<Suspense fallback={<div className="notifications-page" aria-live="polite">Loading notifications…</div>}><NotificationsPage/></Suspense>)} />
    </Route>
    {['services','renewals','purchases','approvals','payments','documents','reports','providers','users','audit-logs','notifications','settings'].map(section=>(
      <Route key={section} path={`/${section}/*`} element={<LegacyDashboardRedirect section={section}/>}/>
    ))}
    <Route path="*" element={<Navigate to="/" replace/>}/>
  </Routes></AuthProvider>;
}

export default function App(){return <MotionConfig reducedMotion="user"><BrowserRouter><Shell/></BrowserRouter></MotionConfig>;}
