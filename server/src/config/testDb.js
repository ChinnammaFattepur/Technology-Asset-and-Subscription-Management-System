import mongoose from 'mongoose';
import ConnectionString from 'mongodb-connection-string-url';

const ALLOWED_DATABASE = 'primepro_test';
const ALLOWED_REPLICA_SET = 'rs0';
const FORBIDDEN_DATABASES = new Set(['primepro', 'expense_management']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function validateTestMongoUri(uri) {
  let parsed;
  try {
    parsed = new ConnectionString(uri);
  } catch {
    throw new Error('The test MongoDB URI is invalid.');
  }

  if (parsed.protocol !== 'mongodb:') {
    throw new Error('The test MongoDB URI must use MongoDB protocol.');
  }

  if (!Array.isArray(parsed.hosts) || !parsed.hosts.length || parsed.hosts.some(host => !host)) {
    throw new Error('The test MongoDB URI must include a valid host list.');
  }
  if (parsed.isSRV && parsed.hosts.length !== 1) {
    throw new Error('An SRV test MongoDB URI must contain exactly one host.');
  }

  const hosts = parsed.hosts.map(host => {
    if (host.endsWith(':')) {
      throw new Error('The test MongoDB URI must include a valid host list.');
    }

    let hostUrl;
    try {
      hostUrl = new URL(`${parsed.protocol}//${host}/`);
    } catch {
      throw new Error('The test MongoDB URI must include a valid host list.');
    }

    if (!hostUrl.hostname || hostUrl.username || hostUrl.password || hostUrl.pathname !== '/' || hostUrl.search || hostUrl.hash) {
      throw new Error('The test MongoDB URI must include a valid host list.');
    }

    const hostname = hostUrl.hostname.toLowerCase();
    if (!LOOPBACK_HOSTS.has(hostname)) throw new Error('Test MongoDB connections are restricted to loopback hosts.');
    return hostname;
  });

  const encodedDatabasePath = parsed.pathname.replace(/^\//, '');
  if (!encodedDatabasePath || encodedDatabasePath.includes('/')) {
    throw new Error('Integration tests require the isolated primepro_test database.');
  }

  let database;
  try {
    database = decodeURIComponent(encodedDatabasePath);
  } catch {
    throw new Error('The test MongoDB URI is invalid.');
  }
  const databaseOverrides = parsed.searchParams.getAll('dbName');
  const replicaSetNames = parsed.searchParams.getAll('replicaSet');
  const overrideDatabase = databaseOverrides[0];
  const replicaSetName = replicaSetNames[0];
  const authDatabase = parsed.searchParams.get('authSource');
  if (
    FORBIDDEN_DATABASES.has(database) ||
    FORBIDDEN_DATABASES.has(overrideDatabase) ||
    FORBIDDEN_DATABASES.has(authDatabase) ||
    database !== ALLOWED_DATABASE ||
    databaseOverrides.length > 1 ||
    (parsed.searchParams.has('dbName') && overrideDatabase !== ALLOWED_DATABASE) ||
    replicaSetNames.length !== 1 ||
    replicaSetName !== ALLOWED_REPLICA_SET
  ) {
    throw new Error('Integration tests require the isolated primepro_test database.');
  }

  return { database, host: hosts[0] };
}

async function connect(uri) {
  validateTestMongoUri(uri);
  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 3000,
      connectTimeoutMS: 3000
    });

    const database = mongoose.connection.name;
    const host = mongoose.connection.host;
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (
      database !== ALLOWED_DATABASE || FORBIDDEN_DATABASES.has(database) ||
      !LOOPBACK_HOSTS.has(String(host).toLowerCase()) ||
      hello.setName !== ALLOWED_REPLICA_SET
    ) {
      throw new Error('MongoDB did not resolve to the approved local primepro_test replica set.');
    }

    return { database, host, replicaSet: hello.setName };
  } catch {
    await mongoose.disconnect().catch(() => {});
    throw new Error('The approved local transaction-capable test database could not be verified.');
  }
}

export async function connectIsolatedTestDB() {
  const configuredUri = process.env.MONGO_TEST_URI?.trim();
  if (!configuredUri) {
    throw new Error('MONGO_TEST_URI is required for integration tests. Configure server/.env.test first.');
  }
  validateTestMongoUri(configuredUri);

  // Only loopback URIs and the isolated test database can pass validation;
  // MONGO_URI is never consulted.
  return connect(configuredUri);
}

// Seeding must use the explicitly configured test target. Unlike integration
// tests, it must never silently fall back to a local MongoDB instance.
export async function connectConfiguredTestDB() {
  const configuredUri = process.env.MONGO_TEST_URI?.trim();
  if (!configuredUri) {
    throw new Error('MONGO_TEST_URI is required for test seeding. Configure server/.env.test first.');
  }

  validateTestMongoUri(configuredUri);
  try {
    return await connect(configuredUri);
  } catch {
    await mongoose.disconnect().catch(() => {});
    throw new Error('The configured isolated MongoDB test database could not be verified.');
  }
}
