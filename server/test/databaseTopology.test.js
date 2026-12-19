import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import AuditLog from '../src/models/AuditLog.js';
import { createDatabaseTopologyHandler } from '../src/controllers/databaseDiagnosticController.js';
import databaseDiagnosticRoutes from '../src/routes/databaseDiagnosticRoutes.js';

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

describe('MongoDB topology diagnostic', () => {
  it('keeps the endpoint behind authentication and denies non-admin roles', async () => {
    const route = databaseDiagnosticRoutes.stack.find(layer => layer.route?.path === '/topology')?.route;
    assert.ok(route);
    assert.equal(route.methods.get, true);
    assert.equal(route.stack[0].name, 'protect');
    assert.equal(route.stack.length, 3);

    const originalCreate = AuditLog.create;
    AuditLog.create = async () => null;
    try {
      const authorize = route.stack[1].handle;
      for (const role of ['Employee', 'Manager', 'MD / Executive Viewer']) {
        const res = response();
        let continued = false;
        authorize({ user: { role } }, res, () => { continued = true; });
        assert.equal(res.statusCode, 403, `${role} must be denied`);
        assert.equal(continued, false);
      }

      const res = response();
      let continued = false;
      authorize({ user: { role: 'Super Admin' } }, res, () => { continued = true; });
      assert.equal(continued, true);
    } finally {
      AuditLog.create = originalCreate;
    }
  });

  it('returns only safe topology fields using the existing connection', async () => {
    let helloCalls = 0;
    const connection = {
      readyState: 1,
      name: 'primepro_test',
      client: { topology: { description: { servers: new Map([['internal-host-a', {}], ['internal-host-b', {}]]) } } },
      db: { admin: () => ({ command: async command => {
        helloCalls++;
        assert.deepEqual(command, { hello: 1 });
        return { setName: 'rs0', isWritablePrimary: true, logicalSessionTimeoutMinutes: 30, hosts: ['internal-host-a', 'internal-host-b'] };
      } }) }
    };
    const res = response();

    await createDatabaseTopologyHandler(connection)({}, res);

    assert.equal(helloCalls, 1);
    assert.deepEqual(res.body, {
      readyState: 1,
      databaseName: 'primepro_test',
      replicaSetName: 'rs0',
      isPrimary: true,
      discoveredServerCount: 2,
      supportsLogicalSessions: true
    });
    assert.equal(JSON.stringify(res.body).includes('internal-host'), false);
  });

  it('does not query an inactive connection', async () => {
    let helloCalls = 0;
    const res = response();
    await createDatabaseTopologyHandler({ readyState: 0, name: 'primepro_test', db: { admin: () => ({ command: async () => { helloCalls++; } }) } })({}, res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { message: 'Database topology is unavailable.' });
    assert.equal(helloCalls, 0);
  });

  it('does not expose driver errors or internal connection details', async () => {
    const res = response();
    const connection = {
      readyState: 1,
      name: 'primepro_test',
      db: { admin: () => ({ command: async () => { throw new Error('mongodb://user:password@private-host/primepro_test'); } }) }
    };
    await createDatabaseTopologyHandler(connection)({}, res);
    assert.equal(res.statusCode, 503);
    assert.deepEqual(res.body, { message: 'Database topology is unavailable.' });
    assert.doesNotMatch(JSON.stringify(res.body), /mongodb|password|private-host/i);
  });
});
