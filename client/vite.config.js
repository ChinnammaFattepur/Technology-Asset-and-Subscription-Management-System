import {defineConfig} from 'vite';import react from '@vitejs/plugin-react';export default defineConfig(({mode})=>({plugins:[react()],server:{port:mode==='test'?5175:5173}}));
