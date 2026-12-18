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
