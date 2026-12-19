import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import ApprovalConfiguration from '../src/models/ApprovalConfiguration.js';
import ApprovalHistory from '../src/models/ApprovalHistory.js';
import AuditLog from '../src/models/AuditLog.js';
import Category from '../src/models/Category.js';
import Department from '../src/models/Department.js';
import Document from '../src/models/Document.js';
import DocumentActivity from '../src/models/DocumentActivity.js';
import Invoice from '../src/models/Invoice.js';
import Notification from '../src/models/Notification.js';
import Payment from '../src/models/Payment.js';
import PaymentTransaction from '../src/models/PaymentTransaction.js';
import Provider from '../src/models/Provider.js';
import PurchaseRequest from '../src/models/PurchaseRequest.js';
import Service from '../src/models/Service.js';
import User from '../src/models/User.js';
import { connectIsolatedTestDB, validateTestMongoUri } from '../src/config/testDb.js';

dotenv.config({
  path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.env.test'),
  override: true,
  quiet: true
});
process.env.NODE_ENV = 'test';
if (!process.env.MONGO_TEST_URI?.trim()) {
  throw new Error('MONGO_TEST_URI is required for integration tests. Configure server/.env.test first.');
}
validateTestMongoUri(process.env.MONGO_TEST_URI.trim());
process.env.JWT_SECRET = randomUUID() + randomUUID();
process.env.JWT_EXPIRES_IN = '15m';
const documentStorageDir = path.join(os.tmpdir(), `primepro-phase15-documents-${randomUUID()}`);
process.env.DOCUMENT_STORAGE_DIR = documentStorageDir;
const { default: app } = await import('../src/app.js');

const roles = ['Super Admin', 'Manager', 'Employee', 'MD / Executive Viewer'];
const password = 'PrimeProTest!2026';
const testUserIds = [];
const testEmails = [];
const testServiceIds = [];
const testServiceNames = [];
const testPurchaseIds = [];
const testPurchaseTitles = [];
const testInvoiceIds = [];
const testInvoiceNumbers = [];
const testPaymentIds = [];
const testPaymentCodes = [];
const testProviderIds = [];
const testProviderNames = [];
const testCategoryIds = [];
const testCategoryNames = [];
const testDocumentIds = [];
const testDocumentNames = [];
const testDepartmentIds = [];
const testDepartmentNames = [];
let phase15Actors;
let server;
let baseUrl;
let verifiedHost;
let priorAuditIds = [];
let priorNotificationIds = [];
let priorApprovalConfigId = null;
let priorApprovalConfig = null;
let auditBaselineReady = false;

function assertTestDatabaseActive() {
  assert.equal(mongoose.connection.readyState, 1, 'test database connection must remain open');
  assert.equal(mongoose.connection.name, 'primepro_test', 'refusing database write outside primepro_test');
  assert.notEqual(mongoose.connection.name, 'primepro');
  assert.notEqual(mongoose.connection.name, 'expense_management');
  if (verifiedHost) assert.equal(mongoose.connection.host, verifiedHost, 'test database host changed during the run');
}

async function request(path, { token, method = 'GET', body } = {}) {
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) assertTestDatabaseActive();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let data = {};
  try { data = await response.json(); } catch {}
  return { status: response.status, data };
}

async function requestRaw(path, { token, method = 'GET', body } = {}) {
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) assertTestDatabaseActive();
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, headers: response.headers, text: await response.text() };
}

async function loginAs(userId, loginPassword = password) {
  const user = await User.findById(userId);
  const result = await request('/auth/login', { method: 'POST', body: { email: user.email, password: loginPassword } });
  assert.equal(result.status, 200, 'test actor login should succeed');
  return result.data.token;
}

async function waitForAudit(filter, timeoutMs = 1500) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const item = await AuditLog.findOne(filter).sort({ occurredAt: -1 });
    if (item) return item;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  return null;
}

describe('PrimePro isolated API integration', () => {
  before(async () => {
    const resolved = await connectIsolatedTestDB();
    verifiedHost = resolved.host;
    assert.equal(resolved.database, 'primepro_test', 'refusing to write outside primepro_test');
    assert.equal(resolved.replicaSet, 'rs0', 'refusing to run without the local transaction-capable replica set');
    assert.notEqual(resolved.database, 'primepro');
    assert.notEqual(resolved.database, 'expense_management');
    priorAuditIds = await AuditLog.distinct('_id');
    priorNotificationIds = await Notification.distinct('_id');
    const existingApprovalConfig = await ApprovalConfiguration.findOne({ key: 'default' }).lean();
    priorApprovalConfigId = existingApprovalConfig?._id || null;
    priorApprovalConfig = existingApprovalConfig;
    auditBaselineReady = true;

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}/api`;

    const passwordHash = await bcrypt.hash(password, 4);
    const suffix = randomUUID();
    for (let index = 0; index < roles.length; index += 1) {
      const email = `phase14-${index}-${suffix}@example.invalid`;
      testEmails.push(email);
      assertTestDatabaseActive();
      const user = await User.create({
        name: `Phase 14 ${roles[index]}`,
        email,
        password: passwordHash,
        role: roles[index],
        active: true
      });
      testUserIds.push(user._id);
    }

    const suffix15 = randomUUID();
    const departmentAName = `Phase 15 Department A ${suffix15}`;
    const departmentBName = `Phase 15 Department B ${suffix15}`;
    testDepartmentNames.push(departmentAName, departmentBName);
    assertTestDatabaseActive();
    const departmentA = await Department.create({ name: departmentAName, code: `P15A-${suffix15.slice(0, 8)}`, active: true });
    testDepartmentIds.push(departmentA._id);
    assertTestDatabaseActive();
    const departmentB = await Department.create({ name: departmentBName, code: `P15B-${suffix15.slice(0, 8)}`, active: true });
    testDepartmentIds.push(departmentB._id);

    phase15Actors = { departmentAId: departmentA._id, departmentAName, departmentBId: departmentB._id, departmentBName, password: 'PrimeProPhase15!2026' };
    const phase15Hash = await bcrypt.hash(phase15Actors.password, 4);
    for (const [name, role, department, suffix] of [
      ['Phase 15 Manager', 'Manager', departmentA._id, 'manager'],
      ['Phase 15 Requester', 'Employee', departmentA._id, 'requester'],
      ['Phase 15 Other Employee', 'Employee', departmentB._id, 'other']
    ]) {
      const email = `phase15-${suffix}-${suffix15}@example.invalid`;
      testEmails.push(email);
      assertTestDatabaseActive();
      const user = await User.create({ name, email, role, department, password: phase15Hash, active: true });
      testUserIds.push(user._id);
      phase15Actors[`${suffix}Id`] = user._id;
    }
  });

  after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      if (mongoose.connection.readyState !== 1) return;
      assertTestDatabaseActive();
      if (testUserIds.length || testEmails.length) {
        assertTestDatabaseActive();
        await User.deleteMany({ $or: [{ _id: { $in: testUserIds } }, { email: { $in: testEmails } }] });
      }
      if (testServiceIds.length || testServiceNames.length) {
        assertTestDatabaseActive();
        await Service.deleteMany({ $or: [{ _id: { $in: testServiceIds } }, { name: { $in: testServiceNames } }] });
      }
      const purchaseDocs = await PurchaseRequest.find({ $or: [{ _id: { $in: testPurchaseIds } }, { title: { $in: testPurchaseTitles } }] }).select('_id').lean();
      const purchaseIds = [...new Set([...testPurchaseIds.map(String), ...purchaseDocs.map(item => String(item._id))])];
      if (purchaseIds.length) {
        assertTestDatabaseActive();
        await ApprovalHistory.deleteMany({ purchaseRequest: { $in: purchaseIds } });
        await PurchaseRequest.deleteMany({ _id: { $in: purchaseIds } });
      }
      if (testPaymentIds.length || testPaymentCodes.length) {
        const paymentDocs = await Payment.find({ $or: [{ _id: { $in: testPaymentIds } }, { paymentId: { $in: testPaymentCodes } }] }).select('_id').lean();
        const paymentIds = [...new Set([...testPaymentIds.map(String), ...paymentDocs.map(item => String(item._id))])];
        assertTestDatabaseActive();
        await PaymentTransaction.deleteMany({ payment: { $in: paymentIds } });
        await Payment.deleteMany({ _id: { $in: paymentIds } });
      }
      if (testInvoiceIds.length || testInvoiceNumbers.length || purchaseIds.length) {
        assertTestDatabaseActive();
        await Invoice.deleteMany({ $or: [{ _id: { $in: testInvoiceIds } }, { invoiceNumber: { $in: testInvoiceNumbers } }, { relatedPurchase: { $in: purchaseIds } }] });
      }
      if (testDocumentIds.length || testDocumentNames.length) {
        const documentDocs = await Document.find({ $or: [{ _id: { $in: testDocumentIds } }, { name: { $in: testDocumentNames } }] }).select('_id').lean();
        const documentIds = [...new Set([...testDocumentIds.map(String), ...documentDocs.map(item => String(item._id))])];
        assertTestDatabaseActive();
        await DocumentActivity.deleteMany({ $or: [{ document: { $in: documentIds } }, { documentName: { $in: testDocumentNames } }] });
        await Document.deleteMany({ _id: { $in: documentIds } });
      }
      if (testProviderIds.length || testProviderNames.length) {
        assertTestDatabaseActive();
        await Provider.deleteMany({ $or: [{ _id: { $in: testProviderIds } }, { name: { $in: testProviderNames } }] });
      }
      if (testCategoryIds.length || testCategoryNames.length) {
        assertTestDatabaseActive();
        await Category.deleteMany({ $or: [{ _id: { $in: testCategoryIds } }, { normalizedName: { $in: testCategoryNames.map(value => value.toLocaleLowerCase('en')) } }] });
      }
      if (testDepartmentIds.length || testDepartmentNames.length) {
        assertTestDatabaseActive();
        await Department.deleteMany({ $or: [{ _id: { $in: testDepartmentIds } }, { name: { $in: testDepartmentNames } }] });
      }
      await new Promise(resolve => setTimeout(resolve, 100));
      assert.equal(await User.countDocuments({ email: { $in: testEmails } }), 0, 'test users should be cleaned up');
      if (testServiceIds.length || testServiceNames.length) assert.equal(await Service.countDocuments({ $or: [{ _id: { $in: testServiceIds } }, { name: { $in: testServiceNames } }] }), 0, 'test services should be cleaned up');
      if (auditBaselineReady) {
        const generatedAuditIds = await AuditLog.find({ _id: { $nin: priorAuditIds } }).distinct('_id');
        if (generatedAuditIds.length) assertTestDatabaseActive();
        if (generatedAuditIds.length) await AuditLog.deleteMany({ _id: { $in: generatedAuditIds } });
        if (generatedAuditIds.length) assert.equal(await AuditLog.countDocuments({ _id: { $in: generatedAuditIds } }), 0, 'test audit events should be cleaned up');
      }
      const newNotificationIds = await Notification.find({ _id: { $nin: priorNotificationIds } }).distinct('_id');
      if (newNotificationIds.length) {
        assertTestDatabaseActive();
        await Notification.deleteMany({ _id: { $in: newNotificationIds } });
        assert.equal(await Notification.countDocuments({ _id: { $in: newNotificationIds } }), 0, 'test notifications should be cleaned up');
      }
      if (priorApprovalConfigId && priorApprovalConfig) {
        assertTestDatabaseActive();
        await ApprovalConfiguration.updateOne({ _id: priorApprovalConfigId }, { $set: {
          singleLevelMaxAmount: priorApprovalConfig.singleLevelMaxAmount,
          overdueDays: priorApprovalConfig.overdueDays,
          urgentRequiresFinalAdmin: priorApprovalConfig.urgentRequiresFinalAdmin,
          allowSelfApproval: priorApprovalConfig.allowSelfApproval
        } });
      } else {
        const generatedConfig = await ApprovalConfiguration.findOne({ key: 'default' }).select('_id').lean();
        if (generatedConfig) {
          assertTestDatabaseActive();
          await ApprovalConfiguration.deleteOne({ _id: generatedConfig._id });
        }
      }
      await fs.rm(documentStorageDir, { recursive: true, force: true });
      assert.equal(await User.countDocuments({ email: { $in: testEmails } }), 0, 'test users should be cleaned up');
      assert.equal(await PurchaseRequest.countDocuments({ $or: [{ _id: { $in: testPurchaseIds } }, { title: { $in: testPurchaseTitles } }] }), 0, 'test purchase requests should be cleaned up');
      assert.equal(await Notification.countDocuments({ _id: { $nin: priorNotificationIds } }), 0, 'new test notifications should be cleaned up');
    } finally {
      await mongoose.disconnect();
      assert.equal(mongoose.connection.readyState, 0, 'test database connection should be closed');
    }
  });

  it('rejects production and legacy database names before connection', () => {
    assert.throws(() => validateTestMongoUri('mongodb://127.0.0.1:27017/primepro'), /isolated primepro_test/);
    assert.throws(() => validateTestMongoUri('mongodb://127.0.0.1:27017/expense_management'), /isolated primepro_test/);
    assert.throws(() => validateTestMongoUri('mongodb://127.0.0.1:27017/primepro_test?dbName=primepro'), /isolated primepro_test/);
    assert.throws(() => validateTestMongoUri('mongodb://127.0.0.1:27017/primepro_test?authSource=primepro'), /isolated primepro_test/);
    assert.equal(validateTestMongoUri('mongodb://127.0.0.1:27017/primepro_test?replicaSet=rs0').database, 'primepro_test');
  });

  it('authenticates all four roles without returning password fields', async () => {
    assertTestDatabaseActive();
    for (let index = 0; index < roles.length; index += 1) {
      const user = await User.findById(testUserIds[index]).select('+password');
      const result = await request('/auth/login', { method: 'POST', body: { email: user.email, password } });
      assert.equal(result.status, 200, `login should succeed for ${roles[index]}`);
      assert.equal(typeof result.data.token, 'string');
      assert.equal(Object.hasOwn(result.data.user, 'password'), false);
      assert.equal(Object.hasOwn(result.data.user, 'tokenVersion'), false);
      const current = await request('/auth/me', { token: result.data.token });
      assert.equal(current.status, 200, `/auth/me should accept ${roles[index]} token`);
      assert.equal(current.data.user.role, roles[index]);
    }
  });

  it('rejects invalid and missing login credentials', async () => {
    assertTestDatabaseActive();
    const admin = await User.findById(testUserIds[0]).select('+password');
    assert.equal((await request('/auth/login', { method: 'POST', body: { email: admin.email, password: 'incorrect' } })).status, 401);
    assert.equal((await request('/auth/login', { method: 'POST', body: {} })).status, 401);
  });

  it('enforces user administration and audit permissions at the API layer', async () => {
    assertTestDatabaseActive();
    const tokens = [];
    for (const id of testUserIds.slice(0, roles.length)) {
      const user = await User.findById(id).select('+password');
      const result = await request('/auth/login', { method: 'POST', body: { email: user.email, password } });
      assert.equal(result.status, 200);
      tokens.push(result.data.token);
    }

    assert.equal((await request('/users', { token: tokens[0] })).status, 200);
    for (const index of [1, 2, 3]) assert.equal((await request('/users', { token: tokens[index] })).status, 403);
    assert.equal((await request('/audit-logs', { token: tokens[0] })).status, 200);
    assert.equal((await request('/audit-logs', { token: tokens[3] })).status, 200);
    for (const index of [1, 2]) assert.equal((await request('/audit-logs', { token: tokens[index] })).status, 403);
  });

  it('rejects missing, invalid, and expired bearer tokens', async () => {
    assertTestDatabaseActive();
    assert.equal((await request('/auth/me')).status, 401);
    assert.equal((await request('/auth/me', { token: 'not-a-valid-jwt' })).status, 401);
    const expired = jwt.sign({ id: testUserIds[0], tokenVersion: 0 }, process.env.JWT_SECRET, { expiresIn: -1 });
    assert.equal((await request('/auth/me', { token: expired })).status, 401);
  });

  it('invalidates the old session after an administrator resets a test user password', async () => {
    assertTestDatabaseActive();
    const admin = await User.findById(testUserIds[0]).select('+password');
    const target = await User.findById(testUserIds[2]).select('+password');
    const adminLogin = await request('/auth/login', { method: 'POST', body: { email: admin.email, password } });
    const targetLogin = await request('/auth/login', { method: 'POST', body: { email: target.email, password } });
    assert.equal(adminLogin.status, 200);
    assert.equal(targetLogin.status, 200);

    const reset = await request(`/users/${target._id}/reset-password`, {
      method: 'POST', token: adminLogin.data.token,
      body: { password: 'ResetPrimePro!2026' }
    });
    assert.equal(reset.status, 200);
    assert.equal((await request('/auth/me', { token: targetLogin.data.token })).status, 401);
  });

  it('blocks deactivated test accounts from login and existing sessions', async () => {
    assertTestDatabaseActive();
    const admin = await User.findById(testUserIds[0]).select('+password');
    const target = await User.findById(testUserIds[1]).select('+password');
    const adminLogin = await request('/auth/login', { method: 'POST', body: { email: admin.email, password } });
    const targetLogin = await request('/auth/login', { method: 'POST', body: { email: target.email, password } });
    assert.equal(adminLogin.status, 200);
    assert.equal(targetLogin.status, 200);

    const deactivated = await request(`/users/${target._id}/status`, {
      method: 'PATCH', token: adminLogin.data.token, body: { active: false }
    });
    assert.equal(deactivated.status, 200);
    assert.equal((await request('/auth/me', { token: targetLogin.data.token })).status, 401);
    assert.equal((await request('/auth/login', { method: 'POST', body: { email: target.email, password } })).status, 401);
  });

  it('persists a test service and reflects its changes in the dashboard', async () => {
    assertTestDatabaseActive();
    const admin = await User.findById(testUserIds[0]).select('+password');
    const login = await request('/auth/login', { method: 'POST', body: { email: admin.email, password } });
    assert.equal(login.status, 200);
    const before = await request('/dashboard/summary', { token: login.data.token });
    assert.equal(before.status, 200);

    const unique = randomUUID();
    const serviceName = `Phase 14 Service ${unique}`;
    testServiceNames.push(serviceName);
    const created = await request('/services', {
      method: 'POST', token: login.data.token,
      body: {
        name: serviceName,
        provider: `Phase 14 Provider ${unique}`,
        category: `Phase 14 Category ${unique}`,
        department: `Phase 14 Department ${unique}`,
        amount: 123.45,
        billingCycle: 'Monthly',
        status: 'Active',
        startDate: '2026-01-01',
        renewalDate: '2027-01-01',
        autoRenew: true
      }
    });
    assert.equal(created.status, 201);
    testServiceIds.push(created.data._id);
    assert.equal(created.data.amount, 123.45);

    const listed = await request(`/services?search=${encodeURIComponent(unique)}`, { token: login.data.token });
    assert.equal(listed.status, 200);
    assert.equal(listed.data.items.some(item => item._id === created.data._id), true);

    const updated = await request(`/services/${created.data._id}`, {
      method: 'PATCH', token: login.data.token, body: { amount: 234.56 }
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.amount, 234.56);

    const after = await request('/dashboard/summary', { token: login.data.token });
    assert.equal(after.status, 200);
    assert.equal(after.data.totalServices, before.data.totalServices + 1);
    assert.equal(after.data.activeSubscriptions, before.data.activeSubscriptions + 1);
    assert.ok(Math.abs(after.data.monthlyExpenditure - before.data.monthlyExpenditure - 234.56) < 0.01);
  });

  it('creates users with bcrypt-hashed passwords and omits sensitive fields', async () => {
    assertTestDatabaseActive();
    const admin = await User.findById(testUserIds[0]).select('+password');
    const login = await request('/auth/login', { method: 'POST', body: { email: admin.email, password } });
    assert.equal(login.status, 200);

    const email = `phase14-created-${randomUUID()}@example.invalid`;
    testEmails.push(email);
    const newPassword = 'AddedPrimePro!2026';
    const created = await request('/users', {
      method: 'POST', token: login.data.token,
      body: { name: 'Phase 14 Created User', email, role: 'Employee', password: newPassword }
    });
    assert.equal(created.status, 201);
    testUserIds.push(created.data.item._id);
    assert.equal(Object.hasOwn(created.data.item, 'password'), false);
    assert.equal(Object.hasOwn(created.data.item, 'tokenVersion'), false);

    const stored = await User.findById(created.data.item._id).select('+password');
    assert.notEqual(stored.password, newPassword);
    assert.equal(await bcrypt.compare(newPassword, stored.password), true);
    const createdLogin = await request('/auth/login', { method: 'POST', body: { email, password: newPassword } });
    assert.equal(createdLogin.status, 200);
    assert.equal(Object.hasOwn(createdLogin.data.user, 'password'), false);
  });

  it('creates active departments for Super Admins, rejects case-insensitive duplicates, and assigns them to users', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const employeeToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    assert.equal((await request('/users/departments', { method: 'POST', token: employeeToken, body: { name: 'Human Resources' } })).status, 403);

    const name = `Phase Department ${randomUUID()}`;
    testDepartmentNames.push(name);
    const createdDepartment = await request('/users/departments', {
      method: 'POST', token: adminToken,
      body: { name, description: 'Integration test department' }
    });
    assert.equal(createdDepartment.status, 201);
    assert.equal(createdDepartment.data.item.active, true);
    assert.equal((await Department.findById(createdDepartment.data.item._id)).description, 'Integration test department');
    assert.equal((await request('/users/departments', { method: 'POST', token: adminToken, body: { name: name.toUpperCase() } })).status, 409);

    const summary = await request('/users/summary', { token: adminToken });
    assert.ok(summary.data.departments.some(item => item._id === createdDepartment.data.item._id));
    const email = `phase-department-${randomUUID()}@example.invalid`;
    testEmails.push(email);
    const createdUser = await request('/users', {
      method: 'POST', token: adminToken,
      body: { name: 'Department Assignment User', email, role: 'Employee', password: 'AddedPrimePro!2026', department: createdDepartment.data.item._id }
    });
    assert.equal(createdUser.status, 201);
    assert.equal(String((await User.findById(createdUser.data.item._id)).department), createdDepartment.data.item._id);
  });

  it('runs purchase, staged approval, notification, payment, invoice, audit, and purchase-report workflow', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const requesterToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const otherEmployeeToken = await loginAs(phase15Actors.otherId, phase15Actors.password);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const requester = await User.findById(phase15Actors.requesterId);
    assert.equal((await request('/auth/login', { method: 'POST', body: { email: requester.email, password: 'wrong-phase15-password' } })).status, 401);
    const title = `Phase 15 Purchase ${randomUUID()}`;
    testPurchaseTitles.push(title);
    const expectedPurchaseDate = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    const purchasePayload = {
      title,
      description: 'Isolated integration workflow record',
      department: phase15Actors.departmentAName,
      provider: `Phase 15 Procurement ${randomUUID()}`,
      category: 'Software Licenses',
      itemName: 'QA workstation licenses',
      quantity: 2,
      unitPrice: 30000,
      priority: 'High',
      expectedPurchaseDate,
      businessJustification: 'Validate staged purchase and billing flow.'
    };

    const invalid = await request('/purchases', { method: 'POST', token: requesterToken, body: { ...purchasePayload, quantity: 0, unitPrice: -1 } });
    assert.equal(invalid.status, 400, 'invalid quantity and price must be rejected');
    const reportBefore = await request('/reports/purchases?range=this-month', { token: adminToken });
    assert.equal(reportBefore.status, 200);
    const draft = await request('/purchases', { method: 'POST', token: requesterToken, body: purchasePayload });
    assert.equal(draft.status, 201);
    testPurchaseIds.push(draft.data._id);
    assert.equal(draft.data.status, 'Draft');
    assert.equal(draft.data.estimatedAmount, 60000);
    assert.equal((await request(`/purchases/${draft.data._id}`, { token: otherEmployeeToken })).status, 403, 'another employee must not read this private request');

    const updatedDraft = await request(`/purchases/${draft.data._id}`, {
      method: 'PATCH', token: requesterToken, body: { description: 'Updated isolated draft details' }
    });
    assert.equal(updatedDraft.status, 200);
    assert.equal(updatedDraft.data.description, 'Updated isolated draft details');

    const pendingInvoice = await request('/payments/invoices', {
      method: 'POST', token: adminToken,
      body: {
        provider: purchasePayload.provider, department: phase15Actors.departmentAName,
        dueDate: expectedPurchaseDate, relatedPurchase: draft.data._id,
        items: [{ description: 'Purchase item', quantity: 2, unitPrice: 30000 }], taxRate: 0
      }
    });
    assert.equal(pendingInvoice.status, 400, 'an invoice must not link to an unapproved purchase');
    const pendingPayment = await request('/payments', {
      method: 'POST', token: managerToken,
      body: { provider: purchasePayload.provider, department: phase15Actors.departmentAName, paymentAmount: 60000, dueDate: expectedPurchaseDate, paymentMethod: 'Bank Transfer', relatedPurchase: draft.data._id }
    });
    assert.equal(pendingPayment.status, 400, 'a payment must not link to an unapproved purchase');

    const submitted = await request(`/purchases/${draft.data._id}/submit`, { method: 'POST', token: requesterToken, body: { comments: 'Please review this request.' } });
    assert.equal(submitted.status, 200);
    assert.equal(submitted.data.status, 'Pending Approval');
    assert.deepEqual(submitted.data.approvalChain.map(stage => stage.role), ['Manager', 'Super Admin']);
    assert.equal((await request(`/approvals/${draft.data._id}/approve`, { method: 'POST', token: requesterToken, body: { comments: 'Self approval is prohibited.' } })).status, 403);

    const managerNotice = await Notification.findOne({ user: phase15Actors.managerId, title: { $regex: submitted.data.requestId } });
    assert.ok(managerNotice, 'submission should create an approval notification for the assigned manager');
    const otherUserNotifications = await request(`/notifications?search=${encodeURIComponent(submitted.data.requestId)}`, { token: otherEmployeeToken });
    assert.equal(otherUserNotifications.status, 200);
    assert.equal(otherUserNotifications.data.total, 0, 'notifications must be isolated by recipient');
    assert.equal((await request(`/notifications/${managerNotice._id}/read`, { method: 'PATCH', token: otherEmployeeToken })).status, 404);
    const readNotice = await request(`/notifications/${managerNotice._id}/read`, { method: 'PATCH', token: managerToken });
    assert.equal(readNotice.status, 200);
    assert.equal(readNotice.data.item.read, true);
    const persistedRead = await Notification.findById(managerNotice._id);
    assert.equal(persistedRead.read, true);

    const changes = await request(`/approvals/${draft.data._id}/request-changes`, {
      method: 'POST', token: managerToken, body: { comments: 'Please add the department cost center.' }
    });
    assert.equal(changes.status, 200);
    assert.equal(changes.data.status, 'Changes Requested');
    const resubmitted = await request(`/approvals/${draft.data._id}/resubmit`, {
      method: 'POST', token: requesterToken, body: { comments: 'Cost center has been added.' }
    });
    assert.equal(resubmitted.status, 200);
    const managerApproved = await request(`/approvals/${draft.data._id}/approve`, {
      method: 'POST', token: managerToken, body: { comments: 'Manager stage approved.' }
    });
    assert.equal(managerApproved.status, 200);
    assert.equal(managerApproved.data.status, 'Pending Approval');
    assert.equal(managerApproved.data.currentApproverRole, 'Super Admin');
    assert.equal((await request(`/approvals/${draft.data._id}/approve`, { method: 'POST', token: managerToken, body: {} })).status, 403, 'duplicate or wrong-stage approval must be rejected');
    const adminApproved = await request(`/approvals/${draft.data._id}/approve`, {
      method: 'POST', token: adminToken, body: { comments: 'Final approval.' }
    });
    assert.equal(adminApproved.status, 200);
    assert.equal(adminApproved.data.status, 'Approved');
    const detail = await request(`/approvals/${draft.data._id}`, { token: requesterToken });
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.data.history.map(item => item.decision), ['Submitted', 'Changes Requested', 'Resubmitted', 'Approved', 'Approved']);
    assert.equal(detail.data.history[1].comments, 'Please add the department cost center.');
    assert.ok(await ApprovalHistory.findOne({ purchaseRequest: draft.data._id, decision: 'Approved', comments: 'Final approval.' }));

    const employeeSummary = await request('/purchases/summary', { token: requesterToken });
    assert.equal(employeeSummary.status, 200);
    assert.equal(employeeSummary.data.totalPurchaseRequests, 1);
    assert.equal(employeeSummary.data.approvedRequests, 1);
    const reportAfter = await request('/reports/purchases?range=this-month', { token: adminToken });
    assert.equal(reportAfter.status, 200);
    assert.equal(reportAfter.data.data.kpis.total, reportBefore.data.data.kpis.total + 1);
    assert.equal(reportAfter.data.data.kpis.approvedValue, reportBefore.data.data.kpis.approvedValue + 60000);

    const invalidAmount = await request('/payments', {
      method: 'POST', token: adminToken,
      body: { provider: purchasePayload.provider, department: phase15Actors.departmentAName, paymentAmount: 0, dueDate: expectedPurchaseDate, paymentMethod: 'Bank Transfer', relatedPurchase: draft.data._id }
    });
    assert.equal(invalidAmount.status, 400);
    const invoice = await request('/payments/invoices', {
      method: 'POST', token: adminToken,
      body: {
        provider: purchasePayload.provider, department: phase15Actors.departmentAName,
        dueDate: expectedPurchaseDate, relatedPurchase: draft.data._id,
        items: [{ description: 'Approved purchase item', quantity: 2, unitPrice: 30000 }], taxRate: 0
      }
    });
    assert.equal(invoice.status, 201);
    testInvoiceIds.push(invoice.data._id);
    testInvoiceNumbers.push(invoice.data.invoiceNumber);
    assert.equal(invoice.data.totalAmount, 60000);
    assert.equal(invoice.data.outstandingBalance, 60000);
    const payment = await request('/payments', {
      method: 'POST', token: adminToken,
      body: {
        provider: purchasePayload.provider, department: phase15Actors.departmentAName,
        paymentAmount: 60000, dueDate: expectedPurchaseDate, paymentMethod: 'Bank Transfer',
        invoice: invoice.data._id, relatedPurchase: draft.data._id
      }
    });
    assert.equal(payment.status, 201);
    testPaymentIds.push(payment.data._id);
    testPaymentCodes.push(payment.data.paymentId);
    assert.equal(payment.data.status, 'Pending', 'recording a payment must not confirm it');
    assert.equal((await Invoice.findById(invoice.data._id)).outstandingBalance, 60000);
    assert.equal(await PaymentTransaction.countDocuments({ payment: payment.data._id }), 1);

    const partial = await request(`/payments/${payment.data._id}/confirm`, { method: 'POST', token: adminToken, body: { amount: 10000 } });
    assert.equal(partial.status, 200);
    assert.equal(partial.data.status, 'Partially Paid');
    assert.equal(partial.data.outstandingBalance, 50000);
    let persistedInvoice = await Invoice.findById(invoice.data._id);
    assert.equal(persistedInvoice.status, 'Partially Paid');
    assert.equal(persistedInvoice.outstandingBalance, 50000);
    const full = await request(`/payments/${payment.data._id}/confirm`, { method: 'POST', token: adminToken, body: { amount: 50000 } });
    assert.equal(full.status, 200);
    assert.equal(full.data.status, 'Paid');
    persistedInvoice = await Invoice.findById(invoice.data._id);
    assert.equal(persistedInvoice.status, 'Paid');
    assert.equal(persistedInvoice.outstandingBalance, 0);
    assert.equal(await PaymentTransaction.countDocuments({ payment: payment.data._id }), 3);
    const history = await request(`/payments/history?search=${encodeURIComponent(payment.data.paymentId)}`, { token: adminToken });
    assert.equal(history.status, 200);
    assert.equal(history.data.total, 3);
    assert.equal((await request(`/payments/${payment.data._id}/confirm`, { method: 'POST', token: adminToken, body: { amount: 1 } })).status, 400);

    const paymentReport = await request(`/reports/payments?range=this-month&provider=${encodeURIComponent(purchasePayload.provider)}`, { token: adminToken });
    assert.equal(paymentReport.status, 200);
    assert.equal(paymentReport.data.data.kpis.confirmed, 60000);
    assert.equal(paymentReport.data.data.kpis.invoiceOutstanding, 0);

    const persistedAudit = await waitForAudit({ actor: phase15Actors.managerId, module: 'Approval Workflow', entityId: String(draft.data._id), action: 'Approved' });
    assert.ok(persistedAudit, 'approval API action should persist an audit record');
    assert.ok(persistedAudit.occurredAt instanceof Date);
    const failedLoginAudit = await waitForAudit({ actor: phase15Actors.requesterId, module: 'Authentication', action: 'Login Failed', result: 'Failed' });
    assert.ok(failedLoginAudit, 'failed login should persist a security audit event');
    assert.equal(Object.keys(failedLoginAudit.metadata.toObject?.() || failedLoginAudit.metadata || {}).some(key => /password|token|secret/i.test(key)), false);
    const auditCsv = await requestRaw('/audit-logs/export?module=Approval%20Workflow', { token: adminToken });
    assert.equal(auditCsv.status, 200);
    assert.match(auditCsv.text, /"Timestamp","User","Role","Action","Module"/);
    assert.ok(auditCsv.text.includes(String(draft.data._id)));

    const purchaseCsv = await requestRaw('/reports/export?section=purchases&format=csv&range=this-month', { token: adminToken });
    assert.equal(purchaseCsv.status, 200);
    assert.match(purchaseCsv.text, /"Request ID","Title","Requester"/);
    assert.ok(purchaseCsv.text.includes(submitted.data.requestId));
  });

  it('tests provider/category links, renewals, report totals, exports, and protected deletion', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const suffix = randomUUID();
    const categoryName = `Phase 15 Category ${suffix}`;
    const providerName = `Phase 15 Provider ${suffix}`;
    const serviceName = `Phase 15 Subscription ${suffix}`;
    testCategoryNames.push(categoryName);
    testProviderNames.push(providerName);
    testServiceNames.push(serviceName);

    const category = await request('/categories', { method: 'POST', token: adminToken, body: { name: categoryName, icon: 'Cloud', description: 'Isolated module integration record' } });
    assert.equal(category.status, 201);
    testCategoryIds.push(category.data.item._id);
    const duplicateCategory = await request('/categories', { method: 'POST', token: adminToken, body: { name: categoryName.toLocaleUpperCase('en'), icon: 'Cloud' } });
    assert.equal(duplicateCategory.status, 409, 'category uniqueness should be case insensitive');
    const categoryUpdated = await request(`/categories/${category.data.item._id}`, { method: 'PATCH', token: adminToken, body: { description: 'Updated phase 15 category' } });
    assert.equal(categoryUpdated.status, 200);

    const provider = await request('/providers', { method: 'POST', token: adminToken, body: { name: providerName, category: categoryName, contactName: 'QA Contact', email: 'qa@example.invalid' } });
    assert.equal(provider.status, 201);
    testProviderIds.push(provider.data.item._id);
    assert.equal((await request('/providers', { method: 'POST', token: adminToken, body: { name: providerName.toLocaleUpperCase('en'), category: categoryName } })).status, 409);
    const providerUpdated = await request(`/providers/${provider.data.item._id}`, { method: 'PATCH', token: adminToken, body: { contactName: 'Updated QA Contact' } });
    assert.equal(providerUpdated.status, 200);
    assert.equal(providerUpdated.data.item.contactName, 'Updated QA Contact');

    const today = new Date();
    const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const renewal = new Date();
    renewal.setDate(renewal.getDate() + 15);
    const renewalIso = renewal.toISOString().slice(0, 10);
    const serviceAuditSince = new Date();
    const service = await request('/services', {
      method: 'POST', token: adminToken,
      body: {
        name: serviceName, provider: providerName, category: categoryName,
        department: phase15Actors.departmentAName, amount: 99, billingCycle: 'Monthly',
        startDate: todayIso, renewalDate: renewalIso, autoRenew: true, status: 'Active'
      }
    });
    assert.equal(service.status, 201);
    testServiceIds.push(service.data._id);

    const providerList = await request(`/providers?search=${encodeURIComponent(providerName)}`, { token: adminToken });
    assert.equal(providerList.status, 200);
    assert.equal(providerList.data.items[0].stats.serviceCount, 1);
    const categoryList = await request(`/categories?search=${encodeURIComponent(categoryName)}`, { token: adminToken });
    assert.equal(categoryList.status, 200);
    assert.equal(categoryList.data.items[0].serviceCount, 1);
    assert.equal(categoryList.data.items[0].inUse, true);
    assert.equal((await request(`/providers/${provider.data.item._id}`, { token: adminToken })).data.stats.activeServices, 1);
    assert.equal((await request(`/providers/${provider.data.item._id}`, { method: 'DELETE', token: adminToken })).status, 409);
    assert.equal((await request(`/categories/${category.data.item._id}`, { method: 'DELETE', token: adminToken })).status, 409);
    assert.equal((await request(`/providers/${provider.data.item._id}`, { method: 'PATCH', token: adminToken, body: { name: `${providerName} Renamed` } })).status, 409);

    const upcoming = await request(`/renewals?scope=upcoming&range=30d&provider=${encodeURIComponent(providerName)}&department=${encodeURIComponent(phase15Actors.departmentAName)}`, { token: adminToken });
    assert.equal(upcoming.status, 200);
    assert.equal(upcoming.data.total, 1);
    assert.equal(String(upcoming.data.items[0]._id), String(service.data._id));
    const renewalSummary = await request('/renewals/summary', { token: adminToken });
    assert.equal(renewalSummary.status, 200);
    assert.ok(renewalSummary.data.totalUpcomingRenewals >= 1);
    const updatedRenewal = new Date();
    updatedRenewal.setDate(updatedRenewal.getDate() + 45);
    const updatedRenewalIso = updatedRenewal.toISOString().slice(0, 10);
    const renewalUpdate = await request(`/renewals/${service.data._id}`, {
      method: 'PATCH', token: adminToken,
      body: { renewalDate: updatedRenewalIso, billingCycle: 'Quarterly', autoRenew: false }
    });
    assert.equal(renewalUpdate.status, 200);
    assert.equal(renewalUpdate.data.autoRenew, false);
    assert.equal(renewalUpdate.data.billingCycle, 'Quarterly');
    assert.equal((await request(`/renewals?scope=upcoming&range=30d&provider=${encodeURIComponent(providerName)}`, { token: adminToken })).data.total, 0);
    assert.equal((await request(`/renewals?scope=schedule&startDate=${todayIso}&endDate=${updatedRenewalIso}&provider=${encodeURIComponent(providerName)}`, { token: adminToken })).data.total, 1);
    assert.equal((await request(`/renewals/${service.data._id}`, { method: 'PATCH', token: adminToken, body: { renewalDate: 'not-a-date' } })).status, 400);

    const servicesReport = await request(`/reports/services?range=custom&startDate=${todayIso}&endDate=${todayIso}&provider=${encodeURIComponent(providerName)}&department=${encodeURIComponent(phase15Actors.departmentAName)}`, { token: adminToken });
    assert.equal(servicesReport.status, 200);
    assert.equal(servicesReport.data.data.kpis.total, 1);
    assert.equal(servicesReport.data.data.kpis.annualCost, 396, 'quarterly 99 INR cost should annualize to 396');
    const emptyReport = await request(`/reports/services?range=custom&startDate=${todayIso}&endDate=${todayIso}&provider=${encodeURIComponent(`missing-${suffix}`)}`, { token: adminToken });
    assert.equal(emptyReport.status, 200);
    assert.equal(emptyReport.data.data.kpis.total, 0);
    assert.equal(emptyReport.data.data.kpis.annualCost, 0);
    const csv = await requestRaw(`/reports/export?section=services&format=csv&range=custom&startDate=${todayIso}&endDate=${todayIso}&provider=${encodeURIComponent(providerName)}`, { token: adminToken });
    assert.equal(csv.status, 200);
    assert.match(csv.text, /"Service","Provider","Department"/);
    assert.ok(csv.text.includes(serviceName));
    const excel = await requestRaw(`/reports/export?section=services&format=xls&range=custom&startDate=${todayIso}&endDate=${todayIso}&provider=${encodeURIComponent(providerName)}`, { token: adminToken });
    assert.equal(excel.status, 200);
    assert.match(excel.text, /Workbook/);
    assert.ok(excel.text.includes(serviceName));
    const serviceAudit = await waitForAudit({ actor: testUserIds[0], module: 'Services', action: 'Created', occurredAt: { $gte: serviceAuditSince } });
    assert.ok(serviceAudit, 'successful service creation should be persisted in the audit log');
  });

  it('tests document upload, department isolation, review, replacement, and protected download', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const employeeToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const otherEmployeeToken = await loginAs(phase15Actors.otherId, phase15Actors.password);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const suffix = randomUUID();
    const name = `Phase 15 Compliance Document ${suffix}`;
    const providerName = `Phase 15 Document Provider ${suffix}`;
    const serviceName = `Phase 15 Document Service ${suffix}`;
    testDocumentNames.push(name);
    testProviderNames.push(providerName);
    testServiceNames.push(serviceName);
    const service = await request('/services', {
      method: 'POST', token: adminToken,
      body: { name: serviceName, provider: providerName, category: 'Other', department: phase15Actors.departmentAName, amount: 15, billingCycle: 'Yearly', status: 'Active' }
    });
    assert.equal(service.status, 201);
    testServiceIds.push(service.data._id);

    const managerCreatedService = await request('/services', {
      method: 'POST', token: managerToken,
      body: { name: `Phase 15 Manager Scoped Service ${suffix}`, provider: providerName, department: phase15Actors.departmentBName, amount: 7, billingCycle: 'Yearly' }
    });
    assert.equal(managerCreatedService.status, 201);
    assert.equal(managerCreatedService.data.department, phase15Actors.departmentAName, 'manager supplied department must not override authenticated scope');
    testServiceIds.push(managerCreatedService.data._id);
    const otherDepartmentService = await request('/services', {
      method: 'POST', token: adminToken,
      body: { name: `Phase 15 Other Department Service ${suffix}`, provider: providerName, department: phase15Actors.departmentBName, amount: 9, billingCycle: 'Yearly' }
    });
    assert.equal(otherDepartmentService.status, 201);
    testServiceIds.push(otherDepartmentService.data._id);
    const blockedServiceFilter = await request(`/services?department=${encodeURIComponent(phase15Actors.departmentBName)}&search=${encodeURIComponent(otherDepartmentService.data.name)}`, { token: managerToken });
    assert.equal(blockedServiceFilter.status, 200);
    assert.equal(blockedServiceFilter.data.total, 0, 'a manager filter cannot replace their department scope');

    const text = `PrimePro isolated phase 15 temporary document ${suffix}`;
    const file = { name: 'phase15-check.txt', mimeType: 'text/plain', data: Buffer.from(text).toString('base64') };
    const deniedUpload = await request('/documents', {
      method: 'POST', token: employeeToken,
      body: { name, category: 'Contracts', documentType: 'Contract', department: phase15Actors.departmentBName, file }
    });
    assert.equal(deniedUpload.status, 403, 'employee must not upload a document for another department');
    const uploaded = await request('/documents', {
      method: 'POST', token: employeeToken,
      body: { name, category: 'Contracts', documentType: 'Contract', provider: providerName, relatedService: service.data._id, expiryDate: new Date(Date.now() + 60 * 86400000).toISOString(), file }
    });
    assert.equal(uploaded.status, 201);
    testDocumentIds.push(uploaded.data._id);
    assert.equal(String(uploaded.data.relatedService), String(service.data._id));
    assert.equal(uploaded.data.department, phase15Actors.departmentAName);
    for (const key of ['storedName', 'blobPathname', 'blobUrl', 'storageProvider', 'storageStatus', 'storageToken', 'BLOB_READ_WRITE_TOKEN']) assert.equal(Object.hasOwn(uploaded.data, key), false, `upload response must not expose ${key}`);
    const listedDocument = await request(`/documents?search=${encodeURIComponent(name)}`, { token: employeeToken });
    assert.equal(listedDocument.status, 200);
    for (const key of ['storedName', 'blobPathname', 'blobUrl', 'storageProvider', 'storageStatus']) assert.equal(Object.hasOwn(listedDocument.data.items[0], key), false, `lean list response must not expose ${key}`);
    const complianceDocuments = await request(`/documents/compliance?provider=${encodeURIComponent(providerName)}`, { token: employeeToken });
    assert.equal(complianceDocuments.status, 200);
    for (const key of ['storedName', 'blobPathname', 'blobUrl', 'storageProvider', 'storageStatus']) assert.equal(Object.hasOwn(complianceDocuments.data.items[0], key), false, `lean compliance response must not expose ${key}`);
    const detailResponse = await request(`/documents/${uploaded.data._id}`, { token: employeeToken });
    assert.equal(detailResponse.status, 200);
    for (const key of ['storedName', 'blobPathname', 'blobUrl', 'storageProvider', 'storageStatus']) assert.equal(Object.hasOwn(detailResponse.data, key), false, `lean detail response must not expose ${key}`);
    const forgedDocumentFilter = await request(`/documents?search=${encodeURIComponent(name)}&department=${encodeURIComponent(phase15Actors.departmentBName)}`, { token: managerToken });
    assert.equal(forgedDocumentFilter.status, 200);
    assert.equal(forgedDocumentFilter.data.total, 0, 'document list filters cannot replace manager scope');
    const scopedOptions = await request('/documents/options', { token: managerToken });
    assert.equal(scopedOptions.status, 200);
    assert.deepEqual(scopedOptions.data.departments, [phase15Actors.departmentAName]);
    const originalDocument = await Document.findById(uploaded.data._id).select('storedName').lean();
    const filePath = path.join(documentStorageDir, originalDocument.storedName);

    assert.equal((await request(`/documents/${uploaded.data._id}`, { token: otherEmployeeToken })).status, 403);
    assert.equal((await requestRaw(`/documents/${uploaded.data._id}/download`)).status, 401);
    assert.equal((await requestRaw(`/documents/${uploaded.data._id}/download`, { token: otherEmployeeToken })).status, 403);
    const initialDownload = await requestRaw(`/documents/${uploaded.data._id}/download?inline=1`, { token: employeeToken });
    assert.equal(initialDownload.status, 200);
    assert.equal(initialDownload.text, text);
    assert.equal(initialDownload.headers.get('x-content-type-options'), 'nosniff');

    const reviewed = await request(`/documents/${uploaded.data._id}`, { method: 'PATCH', token: managerToken, body: { reviewStatus: 'Approved' } });
    assert.equal(reviewed.status, 200);
    assert.equal(reviewed.data.reviewStatus, 'Approved');
    const replacementText = `PrimePro isolated replacement document ${suffix}`;
    const replaced = await request(`/documents/${uploaded.data._id}/file`, {
      method: 'PUT', token: adminToken,
      body: { file: { name: 'phase15-replacement.txt', mimeType: 'text/plain', data: Buffer.from(replacementText).toString('base64') } }
    });
    assert.equal(replaced.status, 200);
    assert.equal(replaced.data.version, 2);
    assert.equal(replaced.data.reviewStatus, 'Pending Review');
    assert.equal(await fs.access(filePath).then(() => true, () => false), false, 'replacing a document should remove only its prior test file');
    const details = await request(`/documents/${uploaded.data._id}`, { token: adminToken });
    assert.equal(details.status, 200);
    assert.ok(details.data.history.some(item => item.action === 'File Replaced'));
    const replacementDownload = await requestRaw(`/documents/${uploaded.data._id}/download`, { token: adminToken });
    assert.equal(replacementDownload.status, 200);
    assert.equal(replacementDownload.text, replacementText);

    const documentReport = await request(`/reports/documents?range=this-month&provider=${encodeURIComponent(providerName)}&department=${encodeURIComponent(phase15Actors.departmentAName)}`, { token: adminToken });
    assert.equal(documentReport.status, 200);
    assert.equal(documentReport.data.data.kpis.total, 1);
    const replacedDocument = await Document.findById(uploaded.data._id).select('storedName').lean();
    const replacedFilePath = path.join(documentStorageDir, replacedDocument.storedName);
    assert.equal(await fs.access(replacedFilePath).then(() => true, () => false), true);
    assert.equal(Object.hasOwn(replaced.data, 'storedName'), false);
    const deleteResult = await request(`/documents/${uploaded.data._id}`, { method: 'DELETE', token: adminToken });
    assert.equal(deleteResult.status, 200);
    assert.equal(await Document.exists({ _id: uploaded.data._id }), null);
    assert.equal(await fs.access(replacedFilePath).then(() => true, () => false), false);
  });

  it('validates purchase fields and enforces cancellation ownership and eligibility', async () => {
    assertTestDatabaseActive();
    const requesterToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const otherToken = await loginAs(phase15Actors.otherId, phase15Actors.password);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const common = {
      title: `P151 Purchase ${randomUUID()}`, description: 'Cancellation test', department: phase15Actors.departmentAName,
      provider: `P151 Provider ${randomUUID()}`, category: 'Software Licenses', itemName: 'License', quantity: 1,
      unitPrice: 250, expectedPurchaseDate: new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10),
      businessJustification: 'Validate cancellation rules.'
    };
    assert.equal((await request('/purchases', { method: 'POST', token: requesterToken, body: { ...common, title: '' } })).status, 400);
    assert.equal((await request('/purchases', { method: 'POST', token: requesterToken, body: { ...common, quantity: 0 } })).status, 400);
    assert.equal((await request('/purchases', { method: 'POST', token: requesterToken, body: { ...common, unitPrice: -1 } })).status, 400);
    const draft = await request('/purchases', { method: 'POST', token: requesterToken, body: common });
    assert.equal(draft.status, 201);
    testPurchaseIds.push(draft.data._id); testPurchaseTitles.push(common.title);
    assert.equal((await request(`/purchases/${draft.data._id}/cancel`, { method: 'POST', token: otherToken, body: {} })).status, 403);
    const cancelled = await request(`/purchases/${draft.data._id}/cancel`, { method: 'POST', token: requesterToken, body: { comments: 'No longer required' } });
    assert.equal(cancelled.status, 200);
    assert.equal((await PurchaseRequest.findById(draft.data._id)).status, 'Cancelled');
    const title = `P151 Ineligible ${randomUUID()}`;
    const pending = await request('/purchases', { method: 'POST', token: requesterToken, body: { ...common, title, submitNow: true } });
    assert.equal(pending.status, 201);
    testPurchaseIds.push(pending.data._id); testPurchaseTitles.push(title);
    assert.equal((await request(`/approvals/${pending.data._id}/approve`, { method: 'POST', token: managerToken, body: { comments: 'Approve before cancellation attempt.' } })).data.status, 'Approved');
    assert.equal((await request(`/purchases/${pending.data._id}/cancel`, { method: 'POST', token: requesterToken, body: {} })).status, 400);
    assert.equal((await PurchaseRequest.findById(pending.data._id)).status, 'Approved');
    assert.equal((await request(`/purchases/${pending.data._id}/cancel`, { method: 'POST', token: managerToken, body: {} })).status, 403);
  });

  it('scopes My Approvals to each current embedded approval stage and role', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const employeeToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const otherEmployeeToken = await loginAs(phase15Actors.otherId, phase15Actors.password);
    const viewerToken = await loginAs(testUserIds[3]);
    const common = {
      description: 'Approval queue scope test', provider: `P151 Queue ${randomUUID()}`,
      category: 'Software Licenses', itemName: 'License', quantity: 1, unitPrice: 1000,
      priority: 'Medium', expectedPurchaseDate: new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10),
      businessJustification: 'Verify approval queue access.'
    };
    const itTitle = `P151 IT Queue ${randomUUID()}`;
    const itRequest = await request('/purchases', { method: 'POST', token: employeeToken, body: {
      ...common, title: itTitle, department: phase15Actors.departmentAName, submitNow: true
    } });
    assert.equal(itRequest.status, 201);
    testPurchaseIds.push(itRequest.data._id); testPurchaseTitles.push(itTitle);
    const designTitle = `P151 Design Queue ${randomUUID()}`;
    const designRequest = await request('/purchases', { method: 'POST', token: otherEmployeeToken, body: {
      ...common, title: designTitle, department: phase15Actors.departmentBName, submitNow: true
    } });
    assert.equal(designRequest.status, 201);
    testPurchaseIds.push(designRequest.data._id); testPurchaseTitles.push(designTitle);

    // The embedded current stage is authoritative even if the denormalized role field is stale.
    await PurchaseRequest.updateOne({ _id: itRequest.data._id }, { $unset: { currentApproverRole: 1 } });
    const managerQueue = await request('/approvals?filter=my_approvals', { token: managerToken });
    assert.equal(managerQueue.status, 200);
    assert(managerQueue.data.items.some(item => item._id === itRequest.data._id));
    assert(!managerQueue.data.items.some(item => item._id === designRequest.data._id));

    const ownQueue = await request('/approvals?filter=my_approvals', { token: employeeToken });
    assert.equal(ownQueue.status, 200);
    assert(ownQueue.data.items.some(item => item._id === itRequest.data._id));
    assert(!ownQueue.data.items.some(item => item._id === designRequest.data._id));
    const adminQueue = await request('/approvals?filter=my_approvals', { token: adminToken });
    assert.equal(adminQueue.status, 200);
    assert(adminQueue.data.items.some(item => item._id === itRequest.data._id));
    assert(adminQueue.data.items.some(item => item._id === designRequest.data._id));

    assert.equal((await request(`/approvals/${itRequest.data._id}/approve`, { method: 'POST', token: viewerToken, body: {} })).status, 403);
    assert.equal((await request(`/approvals/${itRequest.data._id}/reject`, { method: 'POST', token: viewerToken, body: { comments: 'Read only.' } })).status, 403);
  });

  it('tests configured approval threshold, urgent final approval, and rejection history', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const requesterToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const otherToken = await loginAs(phase15Actors.otherId, phase15Actors.password);
    const original = await request('/approvals/config', { token: adminToken });
    assert.equal(original.status, 200);
    const config = await request('/approvals/config', { method: 'PUT', token: adminToken, body: {
      singleLevelMaxAmount: 10000, overdueDays: original.data.overdueDays || 3,
      urgentRequiresFinalAdmin: true, allowSelfApproval: false
    } });
    assert.equal(config.status, 200);
    const common = {
      description: 'Phase 15.1 approval test', department: phase15Actors.departmentAName,
      provider: `P151 Approval ${randomUUID()}`, category: 'Software Licenses', itemName: 'License',
      quantity: 1, unitPrice: 5000, priority: 'Medium',
      expectedPurchaseDate: new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10),
      businessJustification: 'Verify configured approval chain.'
    };
    const lowTitle = `P151 Below threshold ${randomUUID()}`;
    const low = await request('/purchases', { method: 'POST', token: requesterToken, body: { ...common, title: lowTitle, submitNow: true } });
    assert.equal(low.status, 201); testPurchaseIds.push(low.data._id); testPurchaseTitles.push(lowTitle);
    assert.deepEqual(low.data.approvalChain.map(stage => stage.role), ['Manager']);
    assert.equal((await request(`/approvals/${low.data._id}/approve`, { method: 'POST', token: managerToken, body: { comments: 'Below threshold.' } })).data.status, 'Approved');
    const urgentTitle = `P151 Urgent ${randomUUID()}`;
    const urgent = await request('/purchases', { method: 'POST', token: requesterToken, body: { ...common, title: urgentTitle, priority: 'Urgent', submitNow: true } });
    assert.equal(urgent.status, 201); testPurchaseIds.push(urgent.data._id); testPurchaseTitles.push(urgentTitle);
    assert.deepEqual(urgent.data.approvalChain.map(stage => stage.role), ['Manager', 'Super Admin']);
    assert.equal((await request(`/approvals/${urgent.data._id}/approve`, { method: 'POST', token: requesterToken, body: {} })).status, 403);
    assert.equal((await request(`/approvals/${urgent.data._id}/approve`, { method: 'POST', token: managerToken, body: { comments: 'Manager stage.' } })).data.currentApproverRole, 'Super Admin');
    assert.equal((await request(`/approvals/${urgent.data._id}/approve`, { method: 'POST', token: adminToken, body: { comments: 'Final stage.' } })).data.status, 'Approved');
    const rejectedTitle = `P151 Rejected ${randomUUID()}`;
    const rejected = await request('/purchases', { method: 'POST', token: requesterToken, body: { ...common, title: rejectedTitle, submitNow: true } });
    assert.equal(rejected.status, 201); testPurchaseIds.push(rejected.data._id); testPurchaseTitles.push(rejectedTitle);
    assert.equal((await request(`/approvals/${rejected.data._id}/reject`, { method: 'POST', token: managerToken, body: { comments: 'Budget declined.' } })).data.status, 'Rejected');
    assert.equal((await request(`/approvals/${rejected.data._id}/reject`, { method: 'POST', token: managerToken, body: { comments: 'Duplicate.' } })).status, 403);
    const history = await request(`/approvals/${rejected.data._id}`, { token: requesterToken });
    assert.deepEqual(history.data.history.map(item => item.decision), ['Submitted', 'Rejected']);
    assert.equal(history.data.history[1].comments, 'Budget declined.');
    assert.equal(String(history.data.history[1].approverId), String(phase15Actors.managerId));
    assert.equal(await ApprovalHistory.countDocuments({ purchaseRequest: rejected.data._id }), 2);
    assert.equal((await request(`/approvals/${rejected.data._id}/approve`, { method: 'POST', token: otherToken, body: {} })).status, 403);
  });

  it('verifies failed and refunded payment states, invoice balances, and history', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const unique = randomUUID();
    const invoice = await request('/payments/invoices', { method: 'POST', token: adminToken, body: {
      provider: `P151 Billing ${unique}`, department: phase15Actors.departmentAName,
      dueDate: new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10),
      items: [{ description: 'Test service', quantity: 1, unitPrice: 1000 }], taxRate: 0
    } });
    assert.equal(invoice.status, 201); testInvoiceIds.push(invoice.data._id); testInvoiceNumbers.push(invoice.data.invoiceNumber);
    const payment = await request('/payments', { method: 'POST', token: adminToken, body: { provider: invoice.data.provider, department: phase15Actors.departmentAName, paymentAmount: 1000, dueDate: invoice.data.dueDate, paymentMethod: 'Bank Transfer', invoice: invoice.data._id } });
    assert.equal(payment.status, 201); testPaymentIds.push(payment.data._id); testPaymentCodes.push(payment.data.paymentId);
    assert.equal((await request(`/payments/${payment.data._id}/confirm`, { method: 'POST', token: adminToken, body: { amount: 400 } })).status, 200);
    assert.equal((await request(`/payments/${payment.data._id}/status`, { method: 'POST', token: managerToken, body: { status: 'Refunded', notes: 'Denied role' } })).status, 403);
    const refund = await request(`/payments/${payment.data._id}/status`, { method: 'POST', token: adminToken, body: { status: 'Refunded', notes: 'Test refund' } });
    assert.equal(refund.status, 200); assert.equal(refund.data.status, 'Refunded');
    assert.equal(refund.data.amountPaid, 0); assert.equal(refund.data.outstandingBalance, 1000);
    const invoiceAfterRefund = await Invoice.findById(invoice.data._id);
    assert.equal(invoiceAfterRefund.status, 'Issued'); assert.equal(invoiceAfterRefund.amountPaid, 0); assert.equal(invoiceAfterRefund.outstandingBalance, 1000);
    assert.equal((await request(`/payments/${payment.data._id}/confirm`, { method: 'POST', token: adminToken, body: { amount: 50 } })).status, 400);
    const failed = await request('/payments', { method: 'POST', token: adminToken, body: { provider: `P151 Failed ${unique}`, department: phase15Actors.departmentAName, paymentAmount: 250, dueDate: invoice.data.dueDate, paymentMethod: 'UPI' } });
    assert.equal(failed.status, 201); testPaymentIds.push(failed.data._id); testPaymentCodes.push(failed.data.paymentId);
    const failedState = await request(`/payments/${failed.data._id}/status`, { method: 'POST', token: adminToken, body: { status: 'Failed', notes: 'Gateway declined' } });
    assert.equal(failedState.status, 200); assert.equal(failedState.data.outstandingBalance, 250);
    const history = await request(`/payments/history?search=${encodeURIComponent(unique)}`, { token: adminToken });
    assert.equal(history.status, 200);
    assert.ok(history.data.items.some(item => item.actionType === 'Refunded'));
    assert.ok(history.data.items.some(item => item.actionType === 'Marked Failed'));
    assert.ok(await PaymentTransaction.countDocuments({ payment: { $in: [payment.data._id, failed.data._id] } }) >= 5);
  });

  it('tests document expiry listing, department isolation, and invalid metadata', async () => {
    assertTestDatabaseActive();
    const employeeToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const otherToken = await loginAs(phase15Actors.otherId, phase15Actors.password);
    const name = `P151 Expired Document ${randomUUID()}`; testDocumentNames.push(name);
    const body = {
      name, category: 'Contracts', documentType: 'Contract', provider: 'P151 Provider', department: phase15Actors.departmentAName,
      expiryDate: new Date(Date.now() - 86400000 * 3).toISOString(),
      file: { name: 'expiry-test.txt', mimeType: 'text/plain', data: Buffer.from('isolated expiry test').toString('base64') }
    };
    assert.equal((await request('/documents', { method: 'POST', token: employeeToken, body: { ...body, category: 'Invalid Category' } })).status, 400);
    assert.equal((await request('/documents', { method: 'POST', token: employeeToken, body: { ...body, expiryDate: 'not-a-date' } })).status, 400);
    const created = await request('/documents', { method: 'POST', token: employeeToken, body });
    assert.equal(created.status, 201); testDocumentIds.push(created.data._id);
    assert.ok(await Document.findById(created.data._id));
    const list = await request(`/documents?search=${encodeURIComponent(name)}`, { token: employeeToken });
    assert.equal(list.data.total, 1); assert.equal(list.data.items[0].status, 'Expired');
    assert.equal((await request(`/documents?search=${encodeURIComponent(name)}&status=Expired`, { token: employeeToken })).data.total, 1);
    assert.equal((await request(`/documents?search=${encodeURIComponent(name)}&expiry=expired`, { token: employeeToken })).data.total, 1);
    assert.equal((await request(`/documents?search=${encodeURIComponent(name)}`, { token: otherToken })).data.total, 0);
    assert.equal((await request(`/documents/${created.data._id}`, { token: otherToken })).status, 403);
    assert.equal((await request(`/documents/${created.data._id}/download`)).status, 401);
    assert.equal((await request(`/documents/${created.data._id}/download`, { token: otherToken })).status, 403);
  });

  it('filters expired renewals and verifies updated dates, cycle, and summary', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const unique = randomUUID(); const name = `P151 Expired Service ${unique}`; testServiceNames.push(name);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const past = new Date(today); past.setDate(past.getDate() - 5);
    const future = new Date(today); future.setDate(future.getDate() + 20);
    const summaryBaseline = await request('/renewals/summary', { token: adminToken });
    assert.equal(summaryBaseline.status, 200);
    const service = await request('/services', { method: 'POST', token: adminToken, body: {
      name, provider: `P151 Renewal Provider ${unique}`, category: 'Other', department: phase15Actors.departmentAName,
      amount: 200, billingCycle: 'Monthly', status: 'Active', startDate: new Date(today.getTime() - 86400000 * 90).toISOString().slice(0, 10),
      renewalDate: past.toISOString().slice(0, 10), autoRenew: true
    } });
    assert.equal(service.status, 201); testServiceIds.push(service.data._id);
    const summaryBefore = await request('/renewals/summary', { token: adminToken });
    assert.equal(summaryBefore.status, 200);
    assert.equal(summaryBefore.data.expiredSubscriptions, summaryBaseline.data.expiredSubscriptions + 1);
    const expired = await request(`/renewals?scope=expired&search=${encodeURIComponent(name)}`, { token: adminToken });
    assert.equal(expired.data.total, 1); assert.equal(String(expired.data.items[0]._id), String(service.data._id));
    const updated = await request(`/renewals/${service.data._id}`, { method: 'PATCH', token: adminToken, body: { renewalDate: future.toISOString().slice(0, 10), billingCycle: 'Quarterly', autoRenew: false } });
    assert.equal(updated.status, 200); assert.equal(updated.data.billingCycle, 'Quarterly'); assert.equal(updated.data.autoRenew, false);
    assert.equal(new Date(updated.data.renewalDate).toISOString().slice(0, 10), future.toISOString().slice(0, 10));
    assert.equal((await request(`/renewals/${service.data._id}`, { method: 'PATCH', token: adminToken, body: { renewalDate: 'invalid-date' } })).status, 400);
    const summaryAfter = await request('/renewals/summary', { token: adminToken });
    assert.equal(summaryAfter.data.expiredSubscriptions, summaryBaseline.data.expiredSubscriptions);
    assert.equal((await Service.findById(service.data._id)).billingCycle, 'Quarterly');
  });

  it('tests notification unread counts, pagination, recipient isolation, and mark-all persistence', async () => {
    assertTestDatabaseActive();
    const requesterToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const otherToken = await loginAs(phase15Actors.otherId, phase15Actors.password);
    const title = `P151 Notification ${randomUUID()}`;
    const purchase = await request('/purchases', { method: 'POST', token: requesterToken, body: {
      title, description: 'Notification test', department: phase15Actors.departmentAName,
      provider: `P151 Notice ${randomUUID()}`, category: 'Software Licenses', itemName: 'License', quantity: 1, unitPrice: 70000,
      priority: 'High', expectedPurchaseDate: new Date(Date.now() + 86400000 * 10).toISOString().slice(0, 10),
      businessJustification: 'Create notification records from a real event.', submitNow: true
    } });
    assert.equal(purchase.status, 201); testPurchaseIds.push(purchase.data._id); testPurchaseTitles.push(title);
    const notice = await Notification.findOne({ user: phase15Actors.managerId, title: { $regex: purchase.data.requestId } });
    assert.ok(notice);
    const summary = await request('/notifications/summary', { token: managerToken }); assert.ok(summary.data.unread >= 1);
    const page = await request(`/notifications?search=${encodeURIComponent(purchase.data.requestId)}&page=1&limit=1`, { token: managerToken });
    assert.equal(page.data.total, 1); assert.equal(page.data.items.length, 1); assert.equal(page.data.page, 1);
    const firstPage = await request('/notifications?page=1&limit=1&sort=oldest', { token: managerToken });
    const secondPage = await request('/notifications?page=2&limit=1&sort=oldest', { token: managerToken });
    assert.ok(firstPage.data.total >= 2); assert.equal(firstPage.data.items.length, 1); assert.equal(secondPage.data.page, 2);
    assert.equal(secondPage.data.items.length, 1); assert.notEqual(firstPage.data.items[0]._id, secondPage.data.items[0]._id);
    assert.equal((await request(`/notifications?search=${encodeURIComponent(purchase.data.requestId)}`, { token: otherToken })).data.total, 0);
    assert.equal((await request('/notifications/read-all', { method: 'PATCH', token: managerToken })).status, 200);
    assert.equal((await request('/notifications/summary', { token: managerToken })).data.unread, 0);
    const persisted = await request(`/notifications?search=${encodeURIComponent(purchase.data.requestId)}&status=read`, { token: managerToken });
    assert.equal(persisted.data.total, 1); assert.equal(persisted.data.items[0].read, true);
    assert.equal((await Notification.findById(notice._id)).read, true);
  });

  it('reports safe MongoDB topology details to Super Admins only', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]);
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const employeeToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const viewerToken = await loginAs(testUserIds[3]);

    const anonymous = await request('/diagnostics/topology');
    assert.equal(anonymous.status, 401);
    for (const token of [managerToken, employeeToken, viewerToken]) {
      const denied = await request('/diagnostics/topology', { token });
      assert.equal(denied.status, 403);
    }

    const result = await request('/diagnostics/topology', { token: adminToken });
    assert.equal(result.status, 200);
    assert.deepEqual(Object.keys(result.data).sort(), [
      'databaseName',
      'discoveredServerCount',
      'isPrimary',
      'readyState',
      'replicaSetName',
      'supportsLogicalSessions'
    ].sort());
    assert.equal(result.data.readyState, 1);
    assert.equal(result.data.databaseName, 'primepro_test');
    assert.equal(result.data.replicaSetName, 'rs0');
    assert.equal(typeof result.data.isPrimary, 'boolean');
    assert.ok(Number.isInteger(result.data.discoveredServerCount));
    assert.ok(result.data.discoveredServerCount > 0);
    assert.equal(result.data.supportsLogicalSessions, true);
    const serialized = JSON.stringify(result.data).toLowerCase();
    for (const sensitive of ['mongodb://', 'mongodb+srv://', 'hostname', 'username', 'password', 'token', 'credential']) {
      assert.equal(serialized.includes(sensitive), false, `diagnostic response must not include ${sensitive}`);
    }
    assertTestDatabaseActive();
  });

  it('persists blocked authorization audit events and checks audit access restrictions', async () => {
    assertTestDatabaseActive();
    const managerToken = await loginAs(phase15Actors.managerId, phase15Actors.password);
    const employeeToken = await loginAs(phase15Actors.requesterId, phase15Actors.password);
    const adminToken = await loginAs(testUserIds[0]);
    assert.equal((await request('/users', { token: managerToken })).status, 403);
    const blocked = await waitForAudit({ actor: phase15Actors.managerId, module: 'Authentication', action: 'Unauthorized Access', result: 'Blocked', 'metadata.path': '/api/users' });
    assert.ok(blocked); assert.equal(blocked.actorRole, 'Manager'); assert.equal(blocked.metadata.method, 'GET');
    const email = `p151-failed-${randomUUID()}@example.invalid`;
    assert.equal((await request('/auth/login', { method: 'POST', body: { email, password: 'incorrect-test-password' } })).status, 401);
    const failed = await waitForAudit({ module: 'Authentication', action: 'Login Failed', result: 'Failed', 'metadata.email': email });
    assert.ok(failed);
    assert.equal(Object.keys(failed.metadata.toObject?.() || failed.metadata || {}).some(key => /password|token|secret/i.test(key)), false);
    assert.equal((await request('/audit-logs', { token: employeeToken })).status, 403);
    assert.equal((await request('/audit-logs', { token: adminToken })).status, 200);
  });

  it('runs provider, category, service, and dashboard as one connected workflow', async () => {
    assertTestDatabaseActive();
    const adminToken = await loginAs(testUserIds[0]); const unique = randomUUID();
    const providerName = `P151 Provider ${unique}`; const categoryName = `P151 Category ${unique}`; const serviceName = `P151 Linked Service ${unique}`;
    testProviderNames.push(providerName); testCategoryNames.push(categoryName); testServiceNames.push(serviceName);
    const provider = await request('/providers', { method: 'POST', token: adminToken, body: { name: providerName, contactName: 'QA Contact', email: `qa-${unique}@example.invalid` } });
    assert.equal(provider.status, 201); testProviderIds.push(provider.data._id);
    const category = await request('/categories', { method: 'POST', token: adminToken, body: { name: categoryName, description: 'Connected workflow test' } });
    assert.equal(category.status, 201); testCategoryIds.push(category.data._id);
    const before = await request('/dashboard/summary', { token: adminToken });
    const service = await request('/services', { method: 'POST', token: adminToken, body: { name: serviceName, provider: providerName, category: categoryName, department: phase15Actors.departmentAName, amount: 37, billingCycle: 'Monthly', status: 'Active', startDate: new Date().toISOString().slice(0, 10), renewalDate: new Date(Date.now() + 86400000 * 90).toISOString().slice(0, 10), autoRenew: true } });
    assert.equal(service.status, 201); testServiceIds.push(service.data._id);
    const stored = await Service.findById(service.data._id); assert.equal(stored.provider, providerName); assert.equal(stored.category, categoryName);
    const after = await request('/dashboard/summary', { token: adminToken });
    assert.equal(after.data.totalServices, before.data.totalServices + 1);
    assert.ok(Math.abs(after.data.monthlyExpenditure - before.data.monthlyExpenditure - 37) < 0.01);
  });
});
