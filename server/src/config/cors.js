const LOCAL_ORIGINS = new Set([
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://[::1]:5173'
]);

const TEST_ORIGINS = new Set([
  'http://localhost:5175',
  'http://127.0.0.1:5175',
  'http://localhost:5176',
  'http://127.0.0.1:5176'
]);

const PRODUCTION_FRONTEND_ORIGIN = 'https://primepro-web.vercel.app';

export function configuredClientOrigins(env = process.env) {
  const isVercelPreview = env.VERCEL_ENV === 'preview';
  const configured = (env.CLIENT_URL || (env.NODE_ENV === 'production' || isVercelPreview ? '' : 'http://localhost:5173'))
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);

  if (isVercelPreview && configured.length === 0) {
    throw new Error('Preview requires CLIENT_URL.');
  }

  if (env.NODE_ENV === 'production' && configured.length === 0) {
    throw new Error('Production requires CLIENT_URL.');
  }

  for (const value of configured) {
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      throw new Error('CLIENT_URL must contain valid origin URLs.');
    }

    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.origin !== value ||
      parsed.username ||
      parsed.password
    ) {
      throw new Error('CLIENT_URL entries must be exact origins without paths or credentials.');
    }
  }

  if (isVercelPreview) return new Set(configured);

  return new Set([
    ...configured,
    ...(env.NODE_ENV === 'production'
      ? [PRODUCTION_FRONTEND_ORIGIN]
      : LOCAL_ORIGINS),
    ...(env.NODE_ENV === 'test' ? TEST_ORIGINS : [])
  ]);
}

export function isAllowedClientOrigin(origin, allowedOrigins) {
  return !origin || allowedOrigins.has(origin);
}
