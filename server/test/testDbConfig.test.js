import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import ConnectionString from 'mongodb-connection-string-url';
import { connectIsolatedTestDB, validateTestMongoUri } from '../src/config/testDb.js';

describe('isolated test database URI validation (no connection)', () => {
  it('fails closed when the isolated test URI is missing and never uses MONGO_URI', async () => {
    const previousTestUri = process.env.MONGO_TEST_URI;
    const previousProductionUri = process.env.MONGO_URI;
    delete process.env.MONGO_TEST_URI;
    process.env.MONGO_URI = 'deliberately-not-a-connection-string';
    try {
      await assert.rejects(connectIsolatedTestDB(), /MONGO_TEST_URI is required/);
    } finally {
      if (previousTestUri === undefined) delete process.env.MONGO_TEST_URI;
      else process.env.MONGO_TEST_URI = previousTestUri;
      if (previousProductionUri === undefined) delete process.env.MONGO_URI;
      else process.env.MONGO_URI = previousProductionUri;
    }
  });

  it('rejects remote Atlas SRV URIs even when they name primepro_test', () => {
    assert.throws(() => validateTestMongoUri('mongodb+srv://cluster.example.test/primepro_test?retryWrites=true&w=majority&authSource=admin&replicaSet=atlasExample'));
  });

  it('accepts a standard single-host MongoDB URI', () => {
    assert.deepEqual(
      validateTestMongoUri('mongodb://127.0.0.1:27017/primepro_test?replicaSet=rs0'),
      { database: 'primepro_test', host: '127.0.0.1' }
    );
  });

  it('accepts a multi-host loopback seed list', () => {
    const uri = 'mongodb://127.0.0.1:27017,localhost:27018/primepro_test?authSource=admin&retryWrites=false&replicaSet=rs0';

    assert.deepEqual(
      validateTestMongoUri(uri),
      { database: 'primepro_test', host: '127.0.0.1' }
    );
  });

  it('rejects production and other database paths', () => {
    for (const database of ['primepro', 'expense_management', 'another_test_db']) {
      assert.throws(() => validateTestMongoUri(`mongodb://localhost/${database}`));
    }
  });

  it('requires the designated local replica set', () => {
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test'));
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test?replicaSet=other'));
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test?replicaSet=rs0&replicaSet=other'));
  });

  it('rejects a missing database name and extra database path segments', () => {
    assert.throws(() => validateTestMongoUri('mongodb://localhost'));
    assert.throws(() => validateTestMongoUri('mongodb://localhost/'));
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test/other'));
  });

  it('rejects unsupported schemes and malformed URI syntax', () => {
    assert.throws(() => validateTestMongoUri('https://localhost/primepro_test'));
    assert.throws(() => validateTestMongoUri('not a MongoDB URI'));
  });

  it('rejects empty or malformed standard host lists', () => {
    for (const uri of [
      'mongodb:///primepro_test',
      'mongodb://,/primepro_test',
      'mongodb://node-00.example.test:27017,,node-01.example.test:27017/primepro_test',
      'mongodb://:27017/primepro_test',
      'mongodb://node.example.test:/primepro_test',
      'mongodb://node.example.test:not-a-port/primepro_test',
      'mongodb://node.example.test:70000/primepro_test'
    ]) {
      assert.throws(() => validateTestMongoUri(uri), uri);
    }
  });

  it('rejects all SRV host lists and SRV ports for tests', () => {
    assert.throws(() => validateTestMongoUri('mongodb+srv:///primepro_test'));
    assert.throws(() => validateTestMongoUri('mongodb+srv://one.example.test,two.example.test/primepro_test'));
    assert.throws(() => validateTestMongoUri('mongodb+srv://cluster.example.test:27017/primepro_test'));
  });

  it('rejects a conflicting or empty dbName override and accepts the matching override', () => {
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test?dbName=primepro'));
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test?dbName='));
    assert.equal(
      validateTestMongoUri('mongodb://localhost/primepro_test?dbName=primepro_test&replicaSet=rs0').database,
      'primepro_test'
    );
  });

  it('preserves authentication-source restrictions', () => {
    const safe = validateTestMongoUri('mongodb://localhost/primepro_test?authSource=admin&replicaSet=rs0');
    assert.equal(safe.database, 'primepro_test');
    for (const source of ['primepro', 'expense_management']) {
      assert.throws(() => validateTestMongoUri(`mongodb://localhost/primepro_test?authSource=${source}`));
    }
  });

  it('preserves retry/write concern options for loopback tests', () => {
    const uri = 'mongodb://127.0.0.1:27017,localhost:27018/primepro_test?authSource=admin&retryWrites=false&replicaSet=rs0';
    const target = validateTestMongoUri(uri);
    const parsed = new ConnectionString(uri);

    assert.equal(target.database, 'primepro_test');
    assert.equal(parsed.searchParams.get('authSource'), 'admin');
    assert.equal(parsed.searchParams.get('retryWrites'), 'false');
  });
});
