import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import mongoose from 'mongoose';
import Department from '../src/models/Department.js';
import Document from '../src/models/Document.js';
import PurchaseRequest from '../src/models/PurchaseRequest.js';
import { getOne, update, replaceFile, download, remove } from '../src/controllers/documentController.js';
import { deletePurchase } from '../src/controllers/purchaseController.js';
import { errorHandler } from '../src/middleware/errors.js';

const restorers = [];

function stub(target, key, value) {
  const original = target[key];
  target[key] = value;
  restorers.push(() => { target[key] = original; });
}

afterEach(() => {
  while (restorers.length) restorers.pop()();
});

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

describe('DEF-301 document identifier handling (no database)', () => {
  it('returns 400 for malformed IDs before any document query', async () => {
    let queryCount = 0;
    stub(Document, 'findById', () => { queryCount += 1; throw new Error('query should not run'); });

    for (const handler of [getOne, update, replaceFile, download, remove]) {
      const res = response();
      await handler({ params: { id: 'not-an-object-id' }, user: { role: 'Super Admin' }, body: {}, query: {} }, res);
      assert.equal(res.statusCode, 400, `${handler.name} should reject an invalid ID`);
      assert.deepEqual(res.body, { message: 'Invalid document identifier.' });
    }

    assert.equal(queryCount, 0);
  });

  it('returns 404 for a valid but missing document ID', async () => {
    const id = new mongoose.Types.ObjectId().toString();
    stub(Document, 'findById', () => ({ populate: () => ({ lean: async () => null }) }));
    const res = response();

    await getOne({ params: { id }, user: { role: 'Super Admin' } }, res);

    assert.equal(res.statusCode, 404);
    assert.deepEqual(res.body, { message: 'Document not found' });
  });

  it('converts a Mongoose CastError to a generic 400 response', () => {
    const res = response();
    const err = Object.assign(new Error('Cast to ObjectId failed with internal query details'), { name: 'CastError' });

    errorHandler(err, {}, res, () => {});

    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, { message: 'Invalid identifier format.' });
    assert.equal(JSON.stringify(res.body).includes('Cast to ObjectId'), false);
    assert.equal(JSON.stringify(res.body).includes('stack'), false);
  });
});

describe('DEF-302 purchase draft deletion authorization (no database)', () => {
  function installPurchase(existing, deleted = []) {
    stub(PurchaseRequest, 'findById', async () => existing);
    stub(PurchaseRequest, 'findByIdAndDelete', async id => { deleted.push(String(id)); });
    return deleted;
  }

  async function runDelete(user, purchase) {
    const deleted = installPurchase(purchase);
    if (user.role === 'Manager') {
      stub(Department, 'findById', () => ({ select: () => ({ lean: async () => ({ name: user.departmentName }) }) }));
      user.department = new mongoose.Types.ObjectId();
    }
    const res = response();
    let forwardedError;
    await deletePurchase({ params: { id: 'request-id' }, user }, res, error => { forwardedError = error; });
    assert.equal(forwardedError, undefined);
    return { res, deleted };
  }

  it('allows an employee to delete only their own Draft', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    const own = await runDelete({ _id: ownerId, role: 'Employee' }, { _id: 'draft-1', requestedBy: ownerId, status: 'Draft' });
    assert.equal(own.res.statusCode, 200);
    assert.deepEqual(own.deleted, ['draft-1']);

    const peer = await runDelete({ _id: new mongoose.Types.ObjectId(), role: 'Employee' }, { _id: 'draft-2', requestedBy: ownerId, status: 'Draft' });
    assert.equal(peer.res.statusCode, 403);
    assert.deepEqual(peer.deleted, []);
  });

  it('allows an owner manager only within their own department', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    const manager = { _id: ownerId, role: 'Manager', departmentName: 'Finance' };
    const ownDepartment = await runDelete(manager, { _id: 'draft-fin', requestedBy: ownerId, department: 'Finance', status: 'Draft' });
    assert.equal(ownDepartment.res.statusCode, 200);
    assert.deepEqual(ownDepartment.deleted, ['draft-fin']);

    const otherDepartment = await runDelete(manager, { _id: 'draft-ops', requestedBy: ownerId, department: 'Operations', status: 'Draft' });
    assert.equal(otherDepartment.res.statusCode, 403);
    assert.deepEqual(otherDepartment.deleted, []);
  });

  it('blocks viewers and refuses deletion of non-Draft purchases', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    const viewer = await runDelete({ _id: ownerId, role: 'MD / Executive Viewer' }, { _id: 'draft-3', requestedBy: ownerId, status: 'Draft' });
    assert.equal(viewer.res.statusCode, 403);
    assert.deepEqual(viewer.deleted, []);

    const submitted = await runDelete({ _id: ownerId, role: 'Employee' }, { _id: 'purchase-4', requestedBy: ownerId, status: 'Pending Approval' });
    assert.equal(submitted.res.statusCode, 400);
    assert.deepEqual(submitted.deleted, []);
  });

  it('allows a Super Admin to delete an eligible Draft', async () => {
    const ownerId = new mongoose.Types.ObjectId();
    const admin = await runDelete({ _id: new mongoose.Types.ObjectId(), role: 'Super Admin' }, { _id: 'draft-admin', requestedBy: ownerId, status: 'Draft' });
    assert.equal(admin.res.statusCode, 200);
    assert.deepEqual(admin.deleted, ['draft-admin']);
  });
});
