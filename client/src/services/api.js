import axios from 'axios';
import { resolveApiBaseURL } from './apiConfig.js';

const apiBaseURL=resolveApiBaseURL({mode:import.meta.env.MODE,viteApiUrl:import.meta.env.VITE_API_URL,vercelEnv:import.meta.env.VERCEL_ENV});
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
