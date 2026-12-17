import { resolveMongoDatabaseName, resolveProductionDatabaseName } from './db.js';

const insecureSecrets = new Set(['changeme', 'secret', 'password', 'your-secret-here', 'replace-me']);

export function assertProductionEnvironment(env = process.env) {
  if (env.NODE_ENV !== 'production') return true;
  if (!env.MONGO_URI?.trim()) throw new Error('Production requires MONGO_URI.');
  if (env.VERCEL_ENV === 'preview') {
    const previewDatabase = env.PRIMEPRO_PREVIEW_DATABASE?.trim();
    if (!previewDatabase || ['primepro', 'primepro_test'].includes(previewDatabase) || resolveMongoDatabaseName(env.MONGO_URI.trim()) !== previewDatabase) {
      throw new Error('Preview MONGO_URI must target the explicitly configured non-production PRIMEPRO_PREVIEW_DATABASE.');
    }
  } else {
    resolveProductionDatabaseName(env.MONGO_URI.trim());
  }
  const jwt = env.JWT_SECRET || '';
  if (Buffer.byteLength(jwt, 'utf8') < 32 || insecureSecrets.has(jwt.toLowerCase())) throw new Error('Production requires a strong JWT_SECRET of at least 32 bytes.');
  if (!env.CLIENT_URL?.trim()) throw new Error('Production requires CLIENT_URL.');
  if (env.DOCUMENT_STORAGE_PROVIDER !== 'vercel-blob') throw new Error('Production requires DOCUMENT_STORAGE_PROVIDER=vercel-blob.');
  if (!env.CRON_SECRET || Buffer.byteLength(env.CRON_SECRET, 'utf8') < 32) throw new Error('Production requires a CRON_SECRET of at least 32 bytes.');
  const blobConfigured = Boolean(env.BLOB_READ_WRITE_TOKEN?.trim() || (env.BLOB_STORE_ID?.trim() && (env.VERCEL_OIDC_TOKEN?.trim() || env.VERCEL === '1')));
  if (!blobConfigured) throw new Error('Production requires private Vercel Blob credentials.');
  return true;
}
