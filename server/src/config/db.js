import mongoose from 'mongoose';
import ConnectionString from 'mongodb-connection-string-url';

const PRODUCTION_DATABASE = 'primepro';
const TEST_DATABASE = 'primepro_test';
const CONNECTION_OPTIONS = { serverSelectionTimeoutMS: 8000, connectTimeoutMS: 5000 };
let connectionPromise;

export function resolveMongoDatabaseName(uri) {
  let parsed;
  try {
    parsed = new ConnectionString(uri);
  } catch {
    throw new Error('MONGO_URI is not a valid MongoDB connection string.');
  }
  if (!['mongodb:', 'mongodb+srv:'].includes(parsed.protocol)) throw new Error('MONGO_URI must use MongoDB protocol.');
  const path = parsed.pathname.replace(/^\//, '');
  let pathDatabase;
  try { pathDatabase = decodeURIComponent(path); } catch { throw new Error('MONGO_URI has an invalid database name.'); }
  const names = parsed.searchParams.getAll('dbName');
  if (names.length > 1 || names.some(name => !name.trim())) throw new Error('MONGO_URI has an ambiguous database name.');
  const queryDatabase = names[0];
  if (pathDatabase && queryDatabase && pathDatabase !== queryDatabase) throw new Error('MONGO_URI database path and dbName must match.');
  const database = queryDatabase || pathDatabase;
  if (!database) throw new Error('MONGO_URI must explicitly name the production database.');
  return database;
}

export function resolveProductionDatabaseName(uri) {
  const database = resolveMongoDatabaseName(uri);
  if (database !== PRODUCTION_DATABASE) throw new Error('MONGO_URI must target the primepro database.');
  return database;
}

export function createDatabaseConnector({ mongooseClient = mongoose, environment = () => process.env } = {}) {
  let inFlight;
  return async function connectDB() {
    const env = environment();
    if (env.NODE_ENV === 'test') throw new Error('Production MongoDB connection is disabled in test mode.');
    const uri = env.MONGO_URI?.trim();
    if (!uri) throw new Error('MONGO_URI is missing. Configure the server environment.');
    const preview = env.VERCEL_ENV === 'preview';
    const resolvedDatabase = resolveMongoDatabaseName(uri);
    const isProduction = env.NODE_ENV === 'production';
    const expectedDatabase = preview ? env.PRIMEPRO_PREVIEW_DATABASE?.trim() : isProduction ? PRODUCTION_DATABASE : resolvedDatabase;
    if (preview && (!expectedDatabase || [PRODUCTION_DATABASE, TEST_DATABASE].includes(expectedDatabase))) {
      throw new Error('Preview requires PRIMEPRO_PREVIEW_DATABASE set to a dedicated non-production database name.');
    }
    if (!preview && isProduction) resolveProductionDatabaseName(uri);
    if (!preview && resolvedDatabase === TEST_DATABASE) throw new Error('MONGO_URI cannot target the isolated test database.');
    if (resolvedDatabase !== expectedDatabase) {
      throw new Error(preview ? 'MONGO_URI must target PRIMEPRO_PREVIEW_DATABASE.' : 'MONGO_URI must target the primepro database.');
    }

    if (mongooseClient.connection.readyState === 1) {
      if (mongooseClient.connection.name !== expectedDatabase) throw new Error('Connected database does not match the required database.');
      return mongooseClient.connection;
    }
    if (inFlight) return inFlight;
    inFlight = mongooseClient.connect(uri, CONNECTION_OPTIONS)
      .then(() => {
        if (mongooseClient.connection.name !== expectedDatabase) throw new Error('Connected database does not match the required database.');
        return mongooseClient.connection;
      })
      .catch(async error => {
        await mongooseClient.disconnect().catch(() => {});
        throw error;
      })
      .finally(() => { inFlight = undefined; });
    return inFlight;
  };
}

const connectDB = createDatabaseConnector();
export default connectDB;
