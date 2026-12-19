const PRODUCTION_API_HOST = 'primepro-api.vercel.app';

export function resolveApiBaseURL({ mode, viteApiUrl, vercelEnv } = {}) {
  if (mode === 'test') return 'http://127.0.0.1:5001/api';
  const configured = String(viteApiUrl || '').trim();
  if (!configured && mode === 'production') throw new Error('VITE_API_URL must be configured for production builds.');
  const value = (configured || 'http://localhost:5000').replace(/\/+$/, '');
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('VITE_API_URL must be a valid absolute HTTP or HTTPS URL.');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('VITE_API_URL must use HTTP or HTTPS.');
  }
  if (vercelEnv === 'preview' && parsed.hostname === PRODUCTION_API_HOST) {
    throw new Error('Preview builds must not use the Production API. Set VITE_API_URL to the Preview API.');
  }
  const normalized = value.replace(/\/+$/, '');
  return normalized.endsWith('/api') ? normalized : `${normalized}/api`;
}
