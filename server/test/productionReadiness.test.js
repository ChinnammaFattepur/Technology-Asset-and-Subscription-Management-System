import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveProductionDatabaseName, createDatabaseConnector } from '../src/config/db.js';
import { validateTestMongoUri } from '../src/config/testDb.js';
import { configuredClientOrigins, isAllowedClientOrigin } from '../src/config/cors.js';
import { assertProductionEnvironment } from '../src/config/productionConfig.js';
import { isPublicRegistrationEnabled, register } from '../src/controllers/authController.js';
import { verifyCronSecret } from '../src/routes/internalCronRoutes.js';
import { createDocumentStorageCleanupJob } from '../src/services/documentStorageCleanupJobService.js';
import { createDatabaseDiagnosticHandler } from '../src/controllers/databaseDiagnosticController.js';

test('database diagnostic reports only connection metadata and target collection existence', async () => {
  const queries = [];
  const connection = {
    readyState: 1,
    name: 'primepro',
    db: {
      listCollections(filter, options) {
        queries.push({ filter, options });
        return { async hasNext() { return filter.name === 'purchaserequests'; } };
      }
    },
    host: 'sensitive-host.example.invalid'
  };
  let payload;
  const handler = createDatabaseDiagnosticHandler(connection);
  await handler({}, { json(value) { payload = value; return value; } });

  assert.deepEqual(payload, {
    connectionStatus: 'connected',
    connectedDatabaseName: 'primepro',
    mongoHostStatus: 'connected',
    collections: { purchaserequests: true, approvalhistories: false }
  });
  assert.deepEqual(queries, [
    { filter: { name: 'purchaserequests' }, options: { nameOnly: true } },
    { filter: { name: 'approvalhistories' }, options: { nameOnly: true } }
  ]);
  assert.equal(JSON.stringify(payload).includes('sensitive-host'), false);
  assert.deepEqual(Object.keys(payload).sort(), ['collections', 'connectedDatabaseName', 'connectionStatus', 'mongoHostStatus'].sort());
});

test('database diagnostic reports disconnected state without inspecting or exposing a database', async () => {
  const connection = { readyState: 0, name: 'stale-db-name', db: null, host: 'sensitive-host.example.invalid' };
  let payload;
  await createDatabaseDiagnosticHandler(connection)({}, { json(value) { payload = value; return value; } });
  assert.deepEqual(payload, {
    connectionStatus: 'disconnected',
    connectedDatabaseName: null,
    mongoHostStatus: 'disconnected',
    collections: { purchaserequests: null, approvalhistories: null }
  });
});

test('production database parsing strictly accepts primepro and unambiguous names', () => {
  assert.equal(resolveProductionDatabaseName('mongodb://localhost/primepro'), 'primepro');
  assert.equal(resolveProductionDatabaseName('mongodb://localhost/?dbName=primepro'), 'primepro');
  for (const uri of ['mongodb://localhost/primepro_test', 'mongodb://localhost/other', 'mongodb://localhost/', 'mongodb://localhost/primepro?dbName=other', 'mongodb://localhost/primepro?dbName=primepro&dbName=primepro']) {
    assert.throws(() => resolveProductionDatabaseName(uri));
  }
});

test('production and Preview configuration require primepro, secrets and private Blob', () => {
  const env = { NODE_ENV: 'production', MONGO_URI: 'mongodb://localhost/primepro', JWT_SECRET: 'x'.repeat(48), CLIENT_URL: 'https://primepro.example.invalid', DOCUMENT_STORAGE_PROVIDER: 'vercel-blob', CRON_SECRET: 'c'.repeat(48), BLOB_STORE_ID: 'store', VERCEL: '1' };
  assert.equal(assertProductionEnvironment(env), true);
  assert.equal(assertProductionEnvironment({ ...env, VERCEL_ENV: 'production' }), true);
  assert.throws(() => assertProductionEnvironment({ ...env, MONGO_URI: undefined }), /MONGO_URI/);
  assert.throws(() => assertProductionEnvironment({ ...env, MONGO_URI: 'mongodb://localhost/primepro_test' }), /primepro database/);
  assert.throws(() => assertProductionEnvironment({ ...env, JWT_SECRET: 'short' }), /JWT_SECRET/);
  assert.throws(() => assertProductionEnvironment({ ...env, CLIENT_URL: '' }), /CLIENT_URL/);
  assert.throws(() => assertProductionEnvironment({ ...env, DOCUMENT_STORAGE_PROVIDER: 'local' }), /DOCUMENT_STORAGE_PROVIDER/);
  assert.throws(() => assertProductionEnvironment({ ...env, CRON_SECRET: 'short' }), /CRON_SECRET/);
  assert.throws(() => assertProductionEnvironment({ ...env, BLOB_STORE_ID: '', VERCEL: undefined }), /Blob/);
  const preview = { ...env, VERCEL_ENV: 'preview', MONGO_URI: 'mongodb://localhost/primepro' };
  assert.equal(assertProductionEnvironment(preview), true);
  assert.throws(() => assertProductionEnvironment({ ...preview, MONGO_URI: 'mongodb://localhost/primepro_test' }), /primepro database/);
  assert.throws(() => assertProductionEnvironment({ ...preview, MONGO_URI: 'mongodb://localhost/other' }), /primepro database/);
});

test('test MongoDB URIs are isolated to local primepro_test replica set and reject Atlas', () => {
  assert.equal(validateTestMongoUri('mongodb://127.0.0.1:27017/primepro_test?replicaSet=rs0').database, 'primepro_test');
  for (const uri of ['mongodb+srv://cluster.example.invalid/primepro_test', 'mongodb://atlas.example.invalid/primepro_test', 'mongodb://localhost/primepro', 'mongodb://localhost/primepro_test?dbName=other']) {
    assert.throws(() => validateTestMongoUri(uri));
  }
});

test('database connector validates before connect, coalesces and checks actual database', async () => {
  let resolveConnect;
  let calls = 0;
  const fake = { connection: { readyState: 0, name: '' }, connect(uri, options) { calls++; assert.match(uri, /primepro$/); assert.equal(options.serverSelectionTimeoutMS, 8000); return new Promise(resolve => { resolveConnect = () => { this.connection.readyState = 1; this.connection.name = 'primepro'; resolve(); }; }); }, async disconnect() {} };
  const connect = createDatabaseConnector({ mongooseClient: fake, environment: () => ({ NODE_ENV: 'production', MONGO_URI: 'mongodb://localhost/primepro' }) });
  const first = connect(); const second = connect();
  assert.equal(calls, 1);
  resolveConnect();
  assert.equal(await first, fake.connection); assert.equal(await second, fake.connection);
  const bad = createDatabaseConnector({ mongooseClient: { connection: { readyState: 0, name: '' }, async connect() { this.connection.readyState = 1; this.connection.name = 'wrong'; }, async disconnect() {} }, environment: () => ({ NODE_ENV: 'production', MONGO_URI: 'mongodb://localhost/primepro' }) });
  await assert.rejects(bad(), /does not match/);
  await assert.rejects(createDatabaseConnector({ mongooseClient: fake, environment: () => ({ NODE_ENV: 'test', MONGO_URI: 'mongodb://localhost/primepro' }) })(), /disabled in test/);
});

test('Preview and Production database connectors accept only primepro before connecting', async () => {
  for (const environment of [
    { NODE_ENV: 'production', VERCEL_ENV: 'preview', MONGO_URI: 'mongodb://localhost/primepro' },
    { NODE_ENV: 'production', VERCEL_ENV: 'production', MONGO_URI: 'mongodb://localhost/primepro' }
  ]) {
    const fake = { connection: { readyState: 0, name: '' }, async connect() { this.connection.readyState = 1; this.connection.name = 'primepro'; }, async disconnect() {} };
    assert.equal(await createDatabaseConnector({ mongooseClient: fake, environment: () => environment })(), fake.connection);
  }

  for (const environment of [
    { NODE_ENV: 'production', VERCEL_ENV: 'preview', MONGO_URI: 'mongodb://localhost/primepro_test' },
    { NODE_ENV: 'production', VERCEL_ENV: 'production', MONGO_URI: 'mongodb://localhost/primepro_test' },
    { NODE_ENV: 'production', VERCEL_ENV: 'preview', MONGO_URI: 'mongodb://localhost/other' },
    { NODE_ENV: 'production', VERCEL_ENV: 'preview' }
  ]) {
    let connectCalled = false;
    const fake = { connection: { readyState: 0, name: '' }, async connect() { connectCalled = true; }, async disconnect() {} };
    await assert.rejects(createDatabaseConnector({ mongooseClient: fake, environment: () => environment })());
    assert.equal(connectCalled, false);
  }
});

test('/api/ready reports ready only for primepro in Preview and Production', async () => {
  const names = ['NODE_ENV', 'VERCEL_ENV', 'MONGO_URI', 'JWT_SECRET', 'CLIENT_URL', 'DOCUMENT_STORAGE_PROVIDER', 'CRON_SECRET', 'BLOB_STORE_ID', 'VERCEL'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  Object.assign(process.env, {
    NODE_ENV: 'production', VERCEL_ENV: 'preview', MONGO_URI: 'mongodb://localhost/primepro',
    JWT_SECRET: 'r'.repeat(48), CLIENT_URL: 'https://preview.example.invalid',
    DOCUMENT_STORAGE_PROVIDER: 'vercel-blob', CRON_SECRET: 'c'.repeat(48), BLOB_STORE_ID: 'store', VERCEL: '1'
  });
  try {
    const { createReadinessHandler } = await import(`../src/app.js?ready-test=${Date.now()}`);
    const connection = {
      readyState: 1,
      name: 'primepro',
      db: { admin: () => ({ async command() { return { ok: 1 }; } }) }
    };
    for (const vercelEnv of ['preview', 'production']) {
      const handler = createReadinessHandler(connection, () => ({ NODE_ENV: 'production', VERCEL_ENV: vercelEnv }));
      const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
      await handler({}, response);
      assert.deepEqual(response.body, { status: 'ready' });
    }

    const wrongDatabaseHandler = createReadinessHandler({
      readyState: 1,
      name: 'primepro_test',
      db: { admin: () => ({ async command() { return { ok: 1 }; } }) }
    }, () => ({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }));
    const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
    await wrongDatabaseHandler({}, response);
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.body, { status: 'not_ready' });
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name];
    }
  }
});

test('CORS permits only configured exact origins in production and local origins in development', () => {
  const production = configuredClientOrigins({ NODE_ENV: 'production', VERCEL_ENV: 'production', CLIENT_URL: 'https://backend.example.invalid' });
  assert.equal(production.has('https://primepro-web.vercel.app'), true);
  assert.equal(isAllowedClientOrigin('https://backend.example.invalid', production), true);
  assert.equal(isAllowedClientOrigin('https://unknown.example.invalid', production), false);
  assert.equal(isAllowedClientOrigin('http://localhost:5173', production), false);
  assert.throws(() => configuredClientOrigins({ NODE_ENV: 'production', CLIENT_URL: 'https://primepro-web.vercel.app/path' }), /exact origins/);
  const development = configuredClientOrigins({ NODE_ENV: 'development' });
  assert.equal(isAllowedClientOrigin('http://localhost:5173', development), true);
  assert.equal(isAllowedClientOrigin('http://127.0.0.1:5173', development), true);
  assert.equal(isAllowedClientOrigin('https://unknown.example.invalid', development), false);
});

test('Preview CORS allows only its exact configured frontend origin', () => {
  const preview = configuredClientOrigins({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    CLIENT_URL: 'https://primepro-preview.example.invalid'
  });

  assert.deepEqual([...preview], ['https://primepro-preview.example.invalid']);
  assert.equal(isAllowedClientOrigin('https://primepro-preview.example.invalid', preview), true);
  assert.equal(isAllowedClientOrigin('https://primepro-web.vercel.app', preview), false);
  assert.equal(isAllowedClientOrigin('https://unknown.example.invalid', preview), false);
  assert.throws(() => configuredClientOrigins({ NODE_ENV: 'production', VERCEL_ENV: 'preview' }), /Preview requires CLIENT_URL/);
  assert.throws(() => configuredClientOrigins({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    CLIENT_URL: 'https://primepro-preview.example.invalid/path'
  }), /exact origins/);
});

test('production OPTIONS preflight returns CORS headers before API middleware', async () => {
  const testEnvironment = ['NODE_ENV', 'VERCEL_ENV', 'CLIENT_URL', 'MONGO_URI', 'JWT_SECRET', 'DOCUMENT_STORAGE_PROVIDER', 'CRON_SECRET', 'BLOB_STORE_ID', 'VERCEL'];
  const previous = Object.fromEntries(testEnvironment.map(name => [name, process.env[name]]));
  process.env.NODE_ENV = 'production';
  process.env.VERCEL_ENV = 'production';
  process.env.CLIENT_URL = 'https://primepro-web.vercel.app';
  process.env.MONGO_URI = 'mongodb://localhost/primepro';
  process.env.JWT_SECRET = 'test-secret-'.repeat(4);
  process.env.DOCUMENT_STORAGE_PROVIDER = 'vercel-blob';
  process.env.CRON_SECRET = 'test-cron-secret-'.repeat(3);
  process.env.BLOB_STORE_ID = 'test-store';
  process.env.VERCEL = '1';
  try {
    const { default: app } = await import(`../src/app.js?cors-test=${Date.now()}`);
    const server = app.listen(0);
    try {
      const address = server.address();
      const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://primepro-web.vercel.app',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization'
        }
      });
      assert.equal(response.status, 204);
      assert.equal(response.headers.get('access-control-allow-origin'), 'https://primepro-web.vercel.app');
      assert.match(response.headers.get('access-control-allow-methods'), /POST/);
      assert.match(response.headers.get('access-control-allow-headers'), /Content-Type/i);
      assert.match(response.headers.get('access-control-allow-headers'), /Authorization/i);
    } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  } finally {
    for (const name of testEnvironment) {
      if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name];
    }
  }
});

test('production OPTIONS preflight rejects unauthorized origins', async () => {
  const testEnvironment = ['NODE_ENV', 'CLIENT_URL', 'MONGO_URI', 'JWT_SECRET', 'DOCUMENT_STORAGE_PROVIDER', 'CRON_SECRET', 'BLOB_STORE_ID', 'VERCEL'];
  const previous = Object.fromEntries(testEnvironment.map(name => [name, process.env[name]]));
  process.env.NODE_ENV = 'production';
  process.env.CLIENT_URL = 'https://primepro-web.vercel.app';
  process.env.MONGO_URI = 'mongodb://localhost/primepro';
  process.env.JWT_SECRET = 'test-secret-'.repeat(4);
  process.env.DOCUMENT_STORAGE_PROVIDER = 'vercel-blob';
  process.env.CRON_SECRET = 'test-cron-secret-'.repeat(3);
  process.env.BLOB_STORE_ID = 'test-store';
  process.env.VERCEL = '1';
  try {
    const { default: app } = await import(`../src/app.js?cors-unauthorized-test=${Date.now()}`);
    const server = app.listen(0);
    try {
      const address = server.address();
      const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/login`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://unauthorized.example.com',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type,authorization'
        }
      });
      assert.equal(response.status, 403);
      assert.equal(response.headers.has('access-control-allow-origin'), false);
    } finally {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  } finally {
    for (const name of testEnvironment) {
      if (previous[name] === undefined) delete process.env[name]; else process.env[name] = previous[name];
    }
  }
});

test('public registration defaults off in production and only enables explicitly', () => {
  assert.equal(isPublicRegistrationEnabled({ NODE_ENV: 'production' }), false);
  assert.equal(isPublicRegistrationEnabled({ NODE_ENV: 'production', ALLOW_PUBLIC_REGISTRATION: 'true' }), true);
  assert.equal(isPublicRegistrationEnabled({ NODE_ENV: 'development' }), true);
});

test('disabled production registration responds before database access', async () => {
  const original = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  try {
    await register({ body: {} }, response, error => { throw error; });
    assert.equal(response.statusCode, 403);
    assert.match(response.body.message, /registration is disabled/i);
  } finally {
    if (original === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = original;
  }
});

test('cron handler rejects absent and incorrect bearer credentials without continuing', () => {
  const original = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'c'.repeat(40);
  let nextCalled = false;
  const response = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  verifyCronSecret({ get: () => 'Bearer wrong' }, response, () => { nextCalled = true; });
  assert.equal(response.statusCode, 401); assert.equal(nextCalled, false);
  verifyCronSecret({ get: () => `Bearer ${process.env.CRON_SECRET}` }, { ...response, status(code) { this.statusCode = code; return this; } }, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  if (original === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = original;
});

test('cleanup job bounds work and releases its atomic lease', async () => {
  const ids = Array.from({ length: 27 }, (_, index) => ({ _id: String(index) }));
  let released = false; let processed = 0;
  const lockModel = {
    async updateOne(_filter, update) { if (update.$set?.leaseId === '') released = true; },
    async findOneAndUpdate() { return { leaseId: 'claimed' }; }
  };
  const query = { sort() { return this; }, limit(value) { assert.equal(value, 20); return this; }, select() { return this; }, async lean() { return ids.slice(0, 20); } };
  const run = createDocumentStorageCleanupJob({ cleanupModel: { find() { return query; } }, lockModel, processor: { async process() { processed++; return { status: 'complete' }; } } });
  const result = await run();
  assert.equal(result.selected, 20); assert.equal(result.completed, 20); assert.equal(processed, 20); assert.equal(released, true);
});

test('cleanup job skips when another invocation owns the global lease', async () => {
  let queried = false;
  const run = createDocumentStorageCleanupJob({ cleanupModel: { find() { queried = true; } }, lockModel: { async updateOne() {}, async findOneAndUpdate() { return null; } }, processor: { process() {} } });
  assert.deepEqual(await run(), { status: 'already_running', selected: 0, completed: 0, failed: 0, skipped: 0 });
  assert.equal(queried, false);
});
