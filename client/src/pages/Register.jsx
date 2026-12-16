import {useState} from 'react';
import {Link,useNavigate} from 'react-router-dom';
import {ArrowRight,LockKeyhole,Mail,UserRound} from 'lucide-react';
import api from '../services/api';
import {useAuth} from '../context/AuthContext';
import '../styles/register.css';

export default function Register(){
  const [name,setName]=useState('');
  const [email,setEmail]=useState('');
  const [password,setPassword]=useState('');
  const [error,setError]=useState('');
  const [submitting,setSubmitting]=useState(false);
  const {login}=useAuth();
  const navigate=useNavigate();
  async function submit(event){
    event.preventDefault();setError('');setSubmitting(true);
    try{await api.post('/auth/register',{name,email,password});await login(email,password);navigate('/dashboard');}
    catch(err){setError(err.response?.data?.message||'Registration failed. Please try again.');}
    finally{setSubmitting(false);}
  }
  return <main className="register-screen"><form className="register-card" onSubmit={submit}>
    <span className="register-mark" aria-hidden="true">P</span>
    <svg className="register-ribbon" viewBox="0 0 280 220" aria-hidden="true"><defs><linearGradient id="ribbonGold" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff8bd"/><stop offset=".28" stopColor="#ffd02c"/><stop offset=".7" stopColor="#e99a00"/><stop offset="1" stopColor="#fff27c"/></linearGradient><linearGradient id="ribbonShade" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#855000"/><stop offset=".52" stopColor="#151923"/><stop offset="1" stopColor="#5e3907"/></linearGradient></defs><path d="M48 0h42c34 0 53 31 79 61 28 32 66 53 111 75v35c-49-23-85-45-113-76-27-30-43-64-77-64H72C58 31 48 18 48 0Z" fill="url(#ribbonGold)"/><path d="M90 0h37c31 0 47 28 71 57 24 28 49 47 82 64v25c-43-20-65-41-91-70-25-28-39-56-65-56h-17C97 20 90 11 90 0Z" fill="url(#ribbonShade)"/><path d="M145 0h18c29 0 43 22 63 45 16 18 34 31 54 41v25c-27-14-51-30-71-52-20-22-34-40-52-40h-6C148 19 145 10 145 0Z" fill="url(#ribbonGold)"/></svg>
    <h1 className="register-title"><span>Create your</span> <span className="register-title-brand">PrimePro</span> <span>account</span></h1><span className="register-title-rule" aria-hidden="true"/><p>Register to access your workspace.</p>
    <label><span><UserRound size={20}/>Full name</span><span className="register-field"><UserRound size={30} aria-hidden="true"/><input value={name} onChange={e=>setName(e.target.value)} autoComplete="name" minLength="2" maxLength="120" placeholder="Enter your full name" required/></span></label>
    <label><span><Mail size={20}/>Email address</span><span className="register-field"><Mail size={30} aria-hidden="true"/><input type="email" value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" placeholder="Enter your email address" required/></span></label>
    <label><span><LockKeyhole size={20}/>Password</span><span className="register-field"><LockKeyhole size={30} aria-hidden="true"/><input type="password" value={password} onChange={e=>setPassword(e.target.value)} autoComplete="new-password" minLength="8" placeholder="Create a password" required/></span></label>
    {error&&<div className="register-error" role="alert">{error}</div>}
    <button type="submit" disabled={submitting}>{submitting?'Creating account…':'Create account'}<ArrowRight size={18}/></button>
    <p className="register-login-prompt">Already have an account? <Link to="/login">Sign in</Link></p>
  </form></main>;
}
