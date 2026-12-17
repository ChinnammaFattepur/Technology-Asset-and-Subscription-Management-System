export function resolveApiBaseURL({ mode, viteApiUrl } = {}) {
  if (mode === 'test') return 'http://127.0.0.1:5001/api';
  const configured = String(viteApiUrl || '').trim();
  if (!configured && mode === 'production') throw new Error('VITE_API_URL must be configured for production builds.');
  const value = (configured || 'http://localhost:5000').replace(/\/+$/, '');
  return value.endsWith('/api') ? value : `${value}/api`;
}
