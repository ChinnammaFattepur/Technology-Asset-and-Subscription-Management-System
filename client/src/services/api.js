import axios from 'axios';

const apiBaseURL=import.meta.env.MODE==='test'
  ?'http://127.0.0.1:5001/api'
  :import.meta.env.VITE_API_URL||'http://localhost:5000/api';
const api=axios.create({baseURL:apiBaseURL});
let redirectingToLogin=false;

api.interceptors.request.use(config=>{
  const token=localStorage.getItem('primepro_token');
  if(token) config.headers.Authorization=`Bearer ${token}`;
  else if(config.headers) delete config.headers.Authorization;
  return config;
});

api.interceptors.response.use(response=>{
  if(response.config?.url?.replace(/\/$/,'').endsWith('/auth/login')) redirectingToLogin=false;
  return response;
},error=>{
  const isLoginRequest=error.config?.url?.replace(/\/$/,'').endsWith('/auth/login');
  if(error.response?.status===401&&!isLoginRequest){
    localStorage.removeItem('primepro_token');
    localStorage.removeItem('primepro_user');
    if(!redirectingToLogin&&window.location.pathname!=='/login'){
      redirectingToLogin=true;
      const returnTo=`${window.location.pathname}${window.location.search}${window.location.hash}`;
      window.location.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    }
  }
  return Promise.reject(error);
});

export default api;
