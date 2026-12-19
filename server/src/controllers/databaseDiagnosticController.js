import mongoose from 'mongoose';

const COLLECTIONS = ['purchaserequests', 'approvalhistories'];

export function createDatabaseDiagnosticHandler(connection = mongoose.connection) {
  return async function databaseDiagnostic(_req, res) {
    const connected = connection.readyState === 1;
    const collections = Object.fromEntries(COLLECTIONS.map(name => [name, null]));

    if (connected && connection.db) {
      try {
        await Promise.all(COLLECTIONS.map(async name => {
          collections[name] = await connection.db.listCollections({ name }, { nameOnly: true }).hasNext();
        }));
      } catch {
        // Keep diagnostics free of driver errors, which may contain host details.
      }
    }

    return res.json({
      connectionStatus: connected ? 'connected' : 'disconnected',
      connectedDatabaseName: connected ? connection.name || null : null,
      mongoHostStatus: connected ? 'connected' : 'disconnected',
      collections
    });
  };
}

export const databaseDiagnostic = createDatabaseDiagnosticHandler();

export function createDatabaseTopologyHandler(connection = mongoose.connection) {
  return async function databaseTopology(_req, res) {
    if (connection.readyState !== 1 || !connection.db) {
      return res.status(503).json({ message: 'Database topology is unavailable.' });
    }

    let hello;
    try {
      hello = await connection.db.admin().command({ hello: 1 });
    } catch {
      // Do not return driver errors that may contain host or connection details.
      return res.status(503).json({ message: 'Database topology is unavailable.' });
    }

    const servers = connection.client?.topology?.description?.servers;
    const discoveredServerCount = servers && typeof servers.size === 'number' ? servers.size : null;

    return res.json({
      readyState: connection.readyState,
      databaseName: connection.name || null,
      replicaSetName: typeof hello.setName === 'string' ? hello.setName : null,
      isPrimary: typeof hello.isWritablePrimary === 'boolean' ? hello.isWritablePrimary : null,
      discoveredServerCount,
      supportsLogicalSessions: hello.logicalSessionTimeoutMinutes != null
    });
  };
}

export const databaseTopology = createDatabaseTopologyHandler();
