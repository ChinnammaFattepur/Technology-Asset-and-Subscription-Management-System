import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import mongoose from 'mongoose';
import { runWithOptionalTransaction } from '../src/utils/purchaseWorkflow.js';

async function withFakeSession(fakeSession, callback) {
  const original = mongoose.startSession;
  mongoose.startSession = async () => fakeSession;
  try {
    await callback();
  } finally {
    mongoose.startSession = original;
  }
}

async function withEnvironment(values, callback) {
  const names = ['NODE_ENV', 'VERCEL', 'VERCEL_ENV'];
  const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
  for (const name of names) {
    if (values[name] === undefined) delete process.env[name];
    else process.env[name] = values[name];
  }
  try {
    await callback();
  } finally {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
}

describe('purchase approval transaction handling', () => {
  it('rethrows arbitrary transaction errors without retrying work without a session', async () => {
    const failure = new Error('Only servers in a sharded cluster can start a new transaction at the active transaction number');
    const session = {
      withTransaction: async callback => { await callback(); throw failure; },
      endSession: async () => { session.ended = true; },
      ended: false
    };
    let workCalls = 0;

    await withFakeSession(session, async () => {
      await assert.rejects(runWithOptionalTransaction(async currentSession => {
        workCalls++;
        assert.equal(currentSession, session);
      }), error => error === failure);
    });

    assert.equal(workCalls, 1, 'approval work is not executed again without a session');
    assert.equal(session.ended, true);
  });

  it('allows the verified unsupported-transaction fallback in local development', async () => {
    const session = {
      withTransaction: async () => {
        const error = new Error('Only servers in a sharded cluster can start a new transaction at the active transaction number');
        error.code = 20;
        error.codeName = 'IllegalOperation';
        throw error;
      },
      endSession: async () => { session.ended = true; },
      ended: false
    };
    const sessionsSeen = [];

    let result;
    await withEnvironment({ NODE_ENV: 'development' }, async () => {
      await withFakeSession(session, async () => {
        result = await runWithOptionalTransaction(async currentSession => {
          sessionsSeen.push(currentSession);
          return 'completed';
        });
      });
    });

    assert.equal(result, 'completed');
    assert.deepEqual(sessionsSeen, [null]);
    assert.equal(session.ended, true);
  });

  it('closes the session after a successful transaction', async () => {
    const session = {
      withTransaction: async callback => callback(),
      endSession: async () => { session.ended = true; },
      ended: false
    };
    let receivedSession;

    await withFakeSession(session, async () => {
      const result = await runWithOptionalTransaction(async currentSession => {
        receivedSession = currentSession;
        return 'completed';
      });
      assert.equal(result, 'completed');
    });

    assert.equal(receivedSession, session);
    assert.equal(session.ended, true);
  });

  it('closes the session when transactional work fails', async () => {
    const failure = new Error('transaction work failed');
    const session = {
      withTransaction: async callback => callback(),
      endSession: async () => { session.ended = true; },
      ended: false
    };

    await withFakeSession(session, async () => {
      await assert.rejects(
        runWithOptionalTransaction(async () => { throw failure; }),
        error => error === failure
      );
    });

    assert.equal(session.ended, true);
  });

  for (const vercelEnv of ['preview', 'production']) {
    it(`${vercelEnv} rethrows unsupported-transaction errors without fallback work`, async () => {
      const failure = new Error('Only servers in a sharded cluster can start a new transaction at the active transaction number');
      failure.code = 20;
      failure.codeName = 'IllegalOperation';
      const session = {
        withTransaction: async () => { throw failure; },
        endSession: async () => { session.ended = true; },
        ended: false
      };
      let workCalls = 0;

      await withEnvironment({ NODE_ENV: 'development', VERCEL: '1', VERCEL_ENV: vercelEnv }, async () => {
        await withFakeSession(session, async () => {
          await assert.rejects(runWithOptionalTransaction(async () => { workCalls++; }), error => error === failure);
        });
      });

      assert.equal(workCalls, 0);
      assert.equal(session.ended, true);
    });
  }

  for (const [action, nextAction] of [
    ['approveRequest', 'rejectRequest'],
    ['rejectRequest', 'requestChanges'],
    ['requestChanges', 'resubmitRequest']
  ]) {
    it(`keeps ${action} session lookups sequential and awaited`, async () => {
      const source = await readFile(new URL('../src/controllers/approvalController.js', import.meta.url), 'utf8');
      const start = source.indexOf(`export async function ${action}`);
      const end = source.indexOf(`export async function ${nextAction}`, start);
      const handler = source.slice(start, end);
      assert.match(handler, /runWithOptionalTransaction\(async session=>\{/);
      assert.match(handler, /const purchase=await PurchaseRequest\.findById\(req\.params\.id\)\.session\(session\|\|null\);\s*const config=await getApprovalConfig\(session\);/);
      assert.doesNotMatch(handler, /Promise\.all/);
    });
  }
});
