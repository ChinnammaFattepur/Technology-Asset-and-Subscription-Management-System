import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import ConnectionString from 'mongodb-connection-string-url';
import { validateTestMongoUri } from '../src/config/testDb.js';

describe('isolated test database URI validation (no connection)', () => {
  it('accepts the existing SRV URI shape for primepro_test', () => {
    assert.deepEqual(
      validateTestMongoUri('mongodb+srv://cluster.example.test/primepro_test?retryWrites=true&w=majority&authSource=admin&replicaSet=atlasExample'),
      { database: 'primepro_test', host: 'cluster.example.test' }
    );
  });

  it('accepts a standard single-host MongoDB URI', () => {
    assert.deepEqual(
      validateTestMongoUri('mongodb://node.example.test:27017/primepro_test'),
      { database: 'primepro_test', host: 'node.example.test' }
    );
  });

  it('accepts a standard multi-host Atlas-style seed list', () => {
    const uri = 'mongodb://node-00.example.test:27017,node-01.example.test:27017,node-02.example.test:27017/primepro_test?replicaSet=atlasExample&authSource=admin&tls=true&retryWrites=true&w=majority';

    assert.deepEqual(
      validateTestMongoUri(uri),
      { database: 'primepro_test', host: 'node-00.example.test' }
    );
  });

  it('rejects production and other database paths', () => {
    for (const database of ['primepro', 'expense_management', 'another_test_db']) {
      assert.throws(() => validateTestMongoUri(`mongodb://localhost/${database}`));
    }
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

  it('rejects malformed SRV host lists and SRV ports', () => {
    assert.throws(() => validateTestMongoUri('mongodb+srv:///primepro_test'));
    assert.throws(() => validateTestMongoUri('mongodb+srv://one.example.test,two.example.test/primepro_test'));
    assert.throws(() => validateTestMongoUri('mongodb+srv://cluster.example.test:27017/primepro_test'));
  });

  it('rejects a conflicting or empty dbName override and accepts the matching override', () => {
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test?dbName=primepro'));
    assert.throws(() => validateTestMongoUri('mongodb://localhost/primepro_test?dbName='));
    assert.equal(
      validateTestMongoUri('mongodb://localhost/primepro_test?dbName=primepro_test').database,
      'primepro_test'
    );
  });

  it('preserves authentication-source restrictions', () => {
    const safe = validateTestMongoUri('mongodb://localhost/primepro_test?authSource=admin');
    assert.equal(safe.database, 'primepro_test');
    for (const source of ['primepro', 'expense_management']) {
      assert.throws(() => validateTestMongoUri(`mongodb://localhost/primepro_test?authSource=${source}`));
    }
  });

  it('accepts TLS and required retry/write concern options unchanged', () => {
    const uri = 'mongodb://node-00.example.test:27017,node-01.example.test:27017/primepro_test?replicaSet=atlasExample&authSource=admin&tls=true&retryWrites=true&w=majority';
    const target = validateTestMongoUri(uri);
    const parsed = new ConnectionString(uri);

    assert.equal(target.database, 'primepro_test');
    assert.equal(parsed.searchParams.get('tls'), 'true');
    assert.equal(parsed.searchParams.get('authSource'), 'admin');
    assert.equal(parsed.searchParams.get('retryWrites'), 'true');
    assert.equal(parsed.searchParams.get('w'), 'majority');
    assert.equal(parsed.searchParams.get('replicaSet'), 'atlasExample');
  });
});
