import {Navigate,useLocation} from 'react-router-dom';
import {ShieldAlert} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {can} from '../permissions';

export function ProtectedRoute({children}){
  const {user}=useAuth();
  const location=useLocation();
  return user?children:<Navigate to="/login" state={{from:location}} replace/>;
}

export function AccessDenied(){
  return <section className="route-access-denied" role="alert">
    <ShieldAlert size={24}/><h1>Access denied</h1>
    <p>Your account does not have permission to view this page.</p>
  </section>;
}

export function PermissionGuard({resource,action='view',children}){
  const {user}=useAuth();
  return can(user,resource,action)?children:<AccessDenied/>;
}

export function RoleBasedAccess({resource,action='view',children,fallback=null}){
  const {user}=useAuth();
  return can(user,resource,action)?children:fallback;
}
