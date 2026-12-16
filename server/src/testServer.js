import dotenv from 'dotenv';
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectConfiguredTestDB } from './config/testDb.js';
import { notFound } from './middleware/errors.js';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(serverDirectory, '../.env.test'), override: true, quiet: true });
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= randomBytes(48).toString('hex');

const port = 5001;
const identity = await connectConfiguredTestDB();
if (identity.database !== 'primepro_test') {
  await mongoose.disconnect();
  throw new Error('Test server refused to start because the resolved database is not primepro_test.');
}

const { default: app } = await import('./app.js');
if (process.env.NODE_ENV === 'test') {
  const readinessPath = '/__test/db-readiness';
  app.get(readinessPath, async (req, res) => {
    const peer = req.socket.remoteAddress;
    if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer)) {
      return res.status(403).json({ error: 'Local test access only' });
    }

    const connected = mongoose.connection.readyState === 1;
    const database = connected ? mongoose.connection.name : null;
    let ping = false;

    if (connected) {
      try {
        await mongoose.connection.db.admin().command({ ping: 1 });
        ping = true;
      } catch {
        // Keep diagnostics limited to connection state; do not expose driver details.
      }
    }

    const databaseMatches = database === 'primepro_test';
    const ready = connected && databaseMatches && ping;
    return res.status(ready ? 200 : 503).json({
      connected,
      database,
      databaseMatches,
      ping
    });
  });

  const stack = app._router?.stack;
  const readinessIndex = stack?.findIndex(layer => layer.route?.path === readinessPath) ?? -1;
  const notFoundIndex = stack?.findIndex(layer => layer.handle === notFound) ?? -1;
  if (readinessIndex < 0 || notFoundIndex < 0) {
    throw new Error('Test database-readiness route could not be placed before the not-found handler.');
  }

  if (readinessIndex > notFoundIndex) {
    const [readinessLayer] = stack.splice(readinessIndex, 1);
    stack.splice(notFoundIndex, 0, readinessLayer);
  }
}

const server = app.listen(port, '127.0.0.1', () => {
  console.log(`PrimePro test API connected to ${identity.database} on port ${port}`);
});

async function shutdown() {
  server.close(async () => {
    await mongoose.disconnect();
    process.exit(0);
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
