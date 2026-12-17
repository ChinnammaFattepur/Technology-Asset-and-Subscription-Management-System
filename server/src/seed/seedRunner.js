import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import ApprovalHistory from '../models/ApprovalHistory.js';
import AuditLog from '../models/AuditLog.js';
import Category from '../models/Category.js';
import Department from '../models/Department.js';
import Document from '../models/Document.js';
import DocumentActivity from '../models/DocumentActivity.js';
import Invoice from '../models/Invoice.js';
import Notification from '../models/Notification.js';
import Payment from '../models/Payment.js';
import PaymentTransaction from '../models/PaymentTransaction.js';
import Provider from '../models/Provider.js';
import PurchaseRequest from '../models/PurchaseRequest.js';
import Service from '../models/Service.js';
import User from '../models/User.js';
import { connectConfiguredTestDB } from '../config/testDb.js';
import { buildSeedData } from './seedData.js';
import {
  BILLING_BLUEPRINTS, CATEGORIES, DEPARTMENTS, DOCUMENT_BLUEPRINTS, PROVIDERS, PURCHASE_BLUEPRINTS,
  getSeedTestPassword, SEED_EMAIL_DOMAIN, SEED_NAMESPACE, SERVICE_BLUEPRINTS, USERS
} from './seedConfig.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(here, '.seed-manifest.json');
dotenv.config({ path: path.resolve(here, '../../.env.test'), override: true, quiet: true });
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= randomBytes(48).toString('hex');
process.env.JWT_EXPIRES_IN = '1h';
let activeIdentity = null;

const markerRegex = () => new RegExp(SEED_NAMESPACE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const same = (left, right) => {
  if (left instanceof Date || right instanceof Date) return new Date(left).getTime() === new Date(right).getTime();
  if (left == null || right == null) return left == null && right == null;
  if (typeof left === 'object' && typeof left.toString === 'function' && left._bsontype === 'ObjectId') return String(left) === String(right);
  if (typeof right === 'object' && typeof right.toString === 'function' && right._bsontype === 'ObjectId') return String(left) === String(right);
  if (Array.isArray(left) || Array.isArray(right)) return JSON.stringify(left) === JSON.stringify(right);
  return left === right;
};

function assertTestDB(identity = activeIdentity) {
  if (mongoose.connection.readyState !== 1 || mongoose.connection.name !== 'primepro_test' || mongoose.connection.name === 'primepro' || mongoose.connection.name === 'expense_management') {
    throw new Error('Seed operation stopped because the active MongoDB database is not verified primepro_test.');
  }
  if (identity && mongoose.connection.host !== identity.host) throw new Error('Seed operation stopped because the MongoDB host changed.');
}

const counters = Object.create(null);
function tally(collection, outcome, count = 1) {
  counters[collection] ||= { inserted: 0, updated: 0, skipped: 0, deleted: 0 };
  counters[collection][outcome] += count;
}

async function upsert(Model, selector, values) {
  assertTestDB();
  const collection = Model.collection.collectionName;
  const query = Model.findOne(selector);
  if (Model === Category || Model === Provider) query.select('+normalizedName');
  const current = await query.lean();
  if (!current) {
    assertTestDB();
    const [created] = await Model.create([values]);
    tally(collection, 'inserted');
    return created;
  }
  const changed = Object.entries(values).some(([key, value]) => !same(current[key], value));
  if (!changed) {
    tally(collection, 'skipped');
    return current;
  }
  assertTestDB();
  const updated = await Model.findOneAndUpdate(selector, { $set: values }, { returnDocument:'after', runValidators: true });
  tally(collection, 'updated');
  return updated;
}

async function request(baseUrl, pathname, { token, method = 'GET', body } = {}) {
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) assertTestDB();
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(`Seed API ${method} ${pathname} returned ${response.status}: ${String(data.message || 'request failed').slice(0, 240)}`);
  return data;
}

function tokenFor(user) {
  return jwt.sign({ id: user._id, tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '1h' });
}

async function readManifest() {
  try {
    const value = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    if (value.namespace !== SEED_NAMESPACE) throw new Error('Seed manifest namespace mismatch.');
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function writeManifest(value) {
  await fs.writeFile(manifestPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

async function waitForSeedAudits(actorIds, startTime) {
  const until = Date.now() + 2000;
  let entries = [];
  while (Date.now() < until) {
    entries = await AuditLog.find({ actor: { $in: actorIds }, occurredAt: { $gte: startTime } }).lean();
    if (entries.length) return entries;
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  return entries;
}

async function ensureRoots(data, passwordHash, seedPassword) {
  const departments = new Map();
  for (const entry of data.departments) {
    const record = await upsert(Department, { name: entry.name }, { name: entry.name, code: entry.code, budget: entry.budget, active: true });
    departments.set(entry.label, record);
  }

  const users = new Map();
  for (const item of data.users) {
    const values = { name: `${item.name} ${SEED_NAMESPACE}`, email: item.email, role: item.role, department: departments.get(item.department)._id, active: true };
    let existing = await User.findOne({ email: item.email }).select('+password +tokenVersion').lean();
    if (!existing) {
      assertTestDB();
      const [created] = await User.create([{ ...values, password: passwordHash }]);
      existing = created.toObject();
      tally('users', 'inserted');
    } else {
      const fieldsChanged = Object.entries(values).some(([key, value]) => !same(existing[key], value));
      const passwordChanged = !(await bcrypt.compare(seedPassword, existing.password));
      if (fieldsChanged || passwordChanged) {
        assertTestDB();
        existing = await User.findOneAndUpdate({ _id: existing._id }, { $set: { ...values, ...(passwordChanged ? { password: passwordHash } : {}) } }, { returnDocument:'after', runValidators: true }).select('+password +tokenVersion').lean();
        tally('users', 'updated');
      } else tally('users', 'skipped');
    }
    users.set(item.key, existing);
  }

  for (const item of data.departments) {
    const departmentId = departments.get(item.label)._id;
    const manager = [...users.values()].find(user => user.role === 'Manager' && same(user.department, departmentId)) || users.get('manager');
    const department = await Department.findById(departmentId).lean();
    if (String(department.head || '') !== String(manager._id)) {
      assertTestDB();
      await Department.updateOne({ _id: department._id }, { $set: { head: manager._id } });
      tally('departments', 'updated');
    }
  }

  const providers = new Map();
  for (const item of PROVIDERS) {
    const name = item.name;
    const values = {
      name, normalizedName: name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en'), website: item.website,
      contactName: 'PrimePro QA Vendor Contact', email: item.email, phone: `+1-555-01${String(PROVIDERS.indexOf(item)).padStart(2, '0')}`,
      category: CATEGORIES[PROVIDERS.indexOf(item) % CATEGORIES.length].name,
      address: '100 Example Avenue, Test City', description: `${SEED_NAMESPACE} synthetic vendor profile`, active: true,
      createdBy: users.get('admin')._id, updatedBy: users.get('admin')._id
    };
    const record = await upsert(Provider, { name }, values);
    providers.set(name, record);
  }

  const categories = new Map();
  for (const item of CATEGORIES) {
    const record = await upsert(Category, { normalizedName: item.normalizedName }, {
      name: item.name, normalizedName: item.normalizedName, aliases: [],
      description: `${SEED_NAMESPACE} sample category for ${item.label}.`, icon: item.icon,
      active: true, createdBy: users.get('admin')._id, updatedBy: users.get('admin')._id
    });
    categories.set(item.name, record);
  }
  return { departments, users, providers, categories };
}

async function ensureServices(baseUrl, tokens, data, roots) {
  const services = new Map();
  for (const item of data.services) {
    let record = await Service.findOne({ name: item.name });
    if (!record) {
      const created = await request(baseUrl, '/services', { method: 'POST', token: tokens.admin, body: {
        name: item.name, provider: item.provider, category: item.category, plan: `${item.label} annual plan`,
        department: item.department, amount: item.amount, currency: 'USD', billingCycle: item.billingCycle,
        startDate: item.startDate.toISOString().slice(0, 10), renewalDate: item.renewalDate.toISOString().slice(0, 10),
        status: item.status, autoRenew: item.status !== 'Expired' && item.status !== 'Cancelled', notes: item.notes
      } });
      record = await Service.findById(created._id);
      tally('services', 'inserted');
    } else tally('services', 'skipped');
    const ownerId = roots.users.get(item.ownerKey)._id;
    if (String(record.owner || '') !== String(ownerId)) {
      assertTestDB();
      await Service.updateOne({ _id: record._id }, { $set: { owner: ownerId } });
      if (record.owner) tally('services', 'updated');
    }
    services.set(item.name, await Service.findById(record._id));
  }
  return services;
}

async function ensurePurchases(baseUrl, tokens, data) {
  const purchases = new Map();
  for (const [index, item] of data.purchases.entries()) {
    let record = await PurchaseRequest.findOne({ title: item.title });
    if (record) tally('purchaserequests', 'skipped');
    else {
      const body = {
        title: item.title, description: `${SEED_NAMESPACE} procurement lifecycle example`, department: item.department,
        provider: item.provider, category: item.category, itemName: item.itemName, quantity: item.quantity,
        unitPrice: Math.max(1, Math.round(item.amount / item.quantity)), priority: item.priority,
        expectedPurchaseDate: item.expectedPurchaseDate, businessJustification: item.businessJustification,
        submitNow: item.state !== 'Draft'
      };
      const created = await request(baseUrl, '/purchases', { method: 'POST', token: tokens[item.requesterKey || 'employee'], body });
      tally('purchaserequests', 'inserted');
      record = await PurchaseRequest.findById(created._id);
    }

    let detail = record;
    if (['Approved', 'Completed'].includes(item.state) && detail.status === 'Pending Approval') {
      while (detail.status === 'Pending Approval') {
        const stage = detail.approvalChain[detail.approvalStageIndex];
        if (!stage) throw new Error(`Seed purchase approval chain is incomplete for ${detail.requestId}.`);
        const token = stage.role === 'Super Admin' ? tokens.admin : tokens[item.managerKey || 'manager'];
        await request(baseUrl, `/approvals/${detail._id}/approve`, {
          method: 'POST', token, body: { comments: `${SEED_NAMESPACE} approval stage ${detail.approvalStageIndex + 1}.` }
        });
        detail = await PurchaseRequest.findById(detail._id);
      }
    } else if (item.state === 'Rejected' && detail.status === 'Pending Approval') {
      await request(baseUrl, `/approvals/${detail._id}/reject`, { method: 'POST', token: tokens[item.managerKey || 'manager'], body: { comments: `${SEED_NAMESPACE} sample budget rejection.` } });
      detail = await PurchaseRequest.findById(detail._id);
    } else if (item.state === 'Changes Requested' && detail.status === 'Pending Approval') {
      await request(baseUrl, `/approvals/${detail._id}/request-changes`, { method: 'POST', token: tokens[item.managerKey || 'manager'], body: { comments: `${SEED_NAMESPACE} attach a cost-center breakdown.` } });
      detail = await PurchaseRequest.findById(detail._id);
    } else if (item.state === 'Resubmitted' && detail.status === 'Pending Approval') {
      const hasResubmissionHistory = await ApprovalHistory.exists({ purchaseRequest: detail._id, decision: 'Resubmitted' });
      if (!hasResubmissionHistory) {
        await request(baseUrl, `/approvals/${detail._id}/request-changes`, { method: 'POST', token: tokens[item.managerKey || 'manager'], body: { comments: `${SEED_NAMESPACE} attach a cost-center breakdown.` } });
        detail = await PurchaseRequest.findById(detail._id);
      }
    }

    if (item.state === 'Resubmitted' && detail.status === 'Changes Requested') {
      await request(baseUrl, `/approvals/${detail._id}/resubmit`, { method: 'POST', token: tokens[item.requesterKey || 'employee'], body: { comments: `${SEED_NAMESPACE} cost center added.` } });
      detail = await PurchaseRequest.findById(detail._id);
    }
    if (item.state === 'Completed') {
      if (detail.status === 'Approved') {
        await request(baseUrl, `/purchases/${detail._id}/fulfill`, { method: 'POST', token: tokens.admin, body: { status: 'Processing', comments: `${SEED_NAMESPACE} processing fixture.` } });
        detail = await PurchaseRequest.findById(detail._id);
      }
      if (detail.status === 'Processing') {
        await request(baseUrl, `/purchases/${detail._id}/fulfill`, { method: 'POST', token: tokens.admin, body: { status: 'Completed', comments: `${SEED_NAMESPACE} completed fixture.` } });
        detail = await PurchaseRequest.findById(detail._id);
      }
    }
    detail = await PurchaseRequest.findById(detail._id);
    const expectedStatus = item.state === 'Resubmitted' ? 'Pending Approval' : item.state;
    if (detail.title !== item.title || detail.status !== expectedStatus) throw new Error(`Seed purchase workflow did not reach its expected state for ${item.title}; found ${detail.status}.`);
    purchases.set(item.title, detail);
  }
  return purchases;
}

async function ensureBilling(baseUrl, tokens, data, services) {
  const invoices = new Map(); const payments = new Map();
  for (const item of data.billing) {
    let invoice = await Invoice.findOne({ description: item.label });
    if (!invoice) {
      const invoiceDate = new Date();
      if (item.state === 'Overdue') invoiceDate.setDate(invoiceDate.getDate() - 60);
      const due = new Date(); due.setDate(due.getDate() + (item.state === 'Overdue' ? -30 : 45 + item.index)); const dueDate = due.toISOString().slice(0, 10);
      const response = await request(baseUrl, '/payments/invoices', { method: 'POST', token: tokens.admin, body: {
        provider: item.provider, department: item.department, relatedService: services.get(item.service.name)._id,
        description: item.label, invoiceDate: invoiceDate.toISOString().slice(0, 10), dueDate, paymentTerms: 'Net 30', taxRate: 0,
        items: [{ description: `${SEED_NAMESPACE} ${item.service.label} subscription`, quantity: 1, unitPrice: item.amount }]
      } });
      invoice = await Invoice.findById(response._id);
      tally('invoices', 'inserted');
    } else tally('invoices', 'skipped');
    invoices.set(item.label, invoice);

    const reference = `${SEED_NAMESPACE} REF-${String(item.index + 1).padStart(2, '0')}`;
    let payment = await Payment.findOne({ transactionReference: reference });
    if (!payment) {
      const response = await request(baseUrl, '/payments', { method: 'POST', token: tokens.admin, body: {
        provider: item.provider, department: item.department, paymentAmount: item.amount,
        dueDate: invoice.dueDate.toISOString().slice(0, 10), paymentDate: invoice.invoiceDate.toISOString().slice(0, 10),
        paymentMethod: ['Bank Transfer', 'Credit Card', 'UPI', 'Cheque'][item.index % 4],
        transactionReference: reference, description: `${SEED_NAMESPACE} billing state ${item.state}`,
        invoice: invoice._id, relatedService: services.get(item.service.name)._id
      } });
      payment = await Payment.findById(response._id);
      tally('payments', 'inserted');
      if (item.state === 'Paid') {
        await request(baseUrl, `/payments/${payment._id}/confirm`, { method: 'POST', token: tokens.admin, body: { amount: item.amount, notes: `${SEED_NAMESPACE} settlement fixture.` } });
      } else if (item.state === 'Partially Paid') {
        await request(baseUrl, `/payments/${payment._id}/confirm`, { method: 'POST', token: tokens.admin, body: { amount: item.amount / 2, notes: `${SEED_NAMESPACE} partial settlement fixture.` } });
      } else if (item.state === 'Failed') {
        await request(baseUrl, `/payments/${payment._id}/status`, { method: 'POST', token: tokens.admin, body: { status: 'Failed', notes: `${SEED_NAMESPACE} simulated payment failure.` } });
      } else if (item.state === 'Refunded') {
        await request(baseUrl, `/payments/${payment._id}/confirm`, { method: 'POST', token: tokens.admin, body: { amount: item.amount / 2, notes: `${SEED_NAMESPACE} settlement before refund.` } });
        await request(baseUrl, `/payments/${payment._id}/status`, { method: 'POST', token: tokens.admin, body: { status: 'Refunded', notes: `${SEED_NAMESPACE} simulated refund.` } });
      }
      payment = await Payment.findById(payment._id);
    } else tally('payments', 'skipped');
    payments.set(item.label, payment);
  }
  return { invoices, payments };
}

async function ensureDocuments(baseUrl, tokens, data, services) {
  const documents = new Map();
  for (const item of data.documents) {
    let doc = await Document.findOne({ name: item.name });
    if (doc) {
      tally('documents', 'skipped');
      documents.set(item.name, doc);
      continue;
    }
    const payload = {
      name: item.name, category: item.category, documentType: item.documentType,
      description: `${SEED_NAMESPACE} ${item.documentType.toLowerCase()} test fixture.`,
      documentNumber: `P152-DOC-${String(item.index + 1).padStart(3, '0')}`,
      provider: item.provider, department: item.department,
      relatedService: String(services.get(item.service.name)._id),
      issueDate: item.issueDate.toISOString(), expiryDate: item.expiryDate.toISOString(),
      tags: [SEED_NAMESPACE, item.documentType, item.department],
      file: { name: `primepro-seed-152-${String(item.index + 1).padStart(2, '0')}.txt`, mimeType: 'text/plain', data: Buffer.from(`${SEED_NAMESPACE}\n${item.documentType}: ${item.name}\nSynthetic test document; no customer information.\n`).toString('base64') }
    };
    const created = await request(baseUrl, '/documents', { method: 'POST', token: tokens.admin, body: payload });
    doc = await Document.findById(created._id);
    tally('documents', 'inserted');
    const review = ['Approved', 'Pending Review', 'Under Review', 'Approved', 'Rejected'][item.index % 5];
    if (review !== 'Pending Review') {
      await request(baseUrl, `/documents/${doc._id}`, { method: 'PATCH', token: tokens.admin, body: { reviewStatus: review } });
      doc = await Document.findById(doc._id);
    }
    documents.set(item.name, doc);
  }
  return documents;
}

async function ensureNotificationReadCoverage(baseUrl, tokens, roots) {
  const firstNotification = await Notification.findOne({ user: roots.users.get('admin')._id }).sort({ _id: 1 });
  if (!firstNotification) throw new Error('Notification read/unread fixture is unavailable for the Super Admin test account.');
  if (!firstNotification.read) {
    await request(baseUrl, `/notifications/${firstNotification._id}/read`, { method: 'PATCH', token: tokens.admin });
  }
  const userIds = [...roots.users.values()].map(user => user._id);
  const [read, unread] = await Promise.all([
    Notification.countDocuments({ user: { $in: userIds }, read: true }),
    Notification.countDocuments({ user: { $in: userIds }, read: false })
  ]);
  if (!read || !unread) throw new Error('Notification fixtures must include both read and unread records.');
  return { read, unread, update: 'existing notification marked read through supported API' };
}

async function expectHttpStatus(baseUrl, pathname, token, expectedStatus) {
  const response = await fetch(`${baseUrl}${pathname}`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status !== expectedStatus) throw new Error(`RBAC fixture check for ${pathname} expected ${expectedStatus} and received ${response.status}.`);
}

async function verifyPurchaseVisibility(baseUrl, tokens, purchases, data) {
  const peerFixture = data.purchases.find(item => item.requesterKey === 'employee_peer');
  const operationsFixture = data.purchases.find(item => item.requesterKey === 'employee_ops');
  const financePeer = purchases.get(peerFixture.title);
  const operationsRequest = purchases.get(operationsFixture.title);
  if (!financePeer || !operationsRequest) throw new Error('Cross-department purchase fixtures are missing.');

  const listFor = async (token, title) => request(baseUrl, `/purchases?limit=100&search=${encodeURIComponent(title)}`, { token });
  const [employeeCannotSeePeer, peerCanSeeOwn, financeManagerCanSeePeer, operationsManagerCanSeeOwn, operationsManagerCannotSeeFinance] = await Promise.all([
    listFor(tokens.employee, peerFixture.title),
    listFor(tokens.employee_peer, peerFixture.title),
    listFor(tokens.manager, peerFixture.title),
    listFor(tokens.manager_ops, operationsFixture.title),
    listFor(tokens.manager_ops, peerFixture.title)
  ]);
  const checks = {
    employeeCannotListAnotherEmployeeRecord: employeeCannotSeePeer.total === 0,
    employeeCanListOwnRecord: peerCanSeeOwn.total === 1 && String(peerCanSeeOwn.items[0]._id) === String(financePeer._id),
    sameDepartmentManagerCanListEmployeeRecord: financeManagerCanSeePeer.total === 1,
    operationsManagerCanListOperationsRecord: operationsManagerCanSeeOwn.total === 1,
    operationsManagerCannotListFinanceRecord: operationsManagerCannotSeeFinance.total === 0
  };
  await expectHttpStatus(baseUrl, `/purchases/${financePeer._id}`, tokens.employee, 403);
  await expectHttpStatus(baseUrl, `/purchases/${financePeer._id}`, tokens.manager_ops, 403);
  checks.employeeCannotReadOtherEmployeeRecord = true;
  checks.managerCannotReadOtherDepartmentRecord = true;
  if (Object.values(checks).some(value => !value)) throw new Error('Purchase record-scope verification failed.');
  return checks;
}

async function validateRelationships(roots, services, purchases, billing, documents) {
  const errors = [];
  for (const user of await User.find({ email: { $in: USERS.map(item => item.email) } }).lean()) {
    if (user.department && !await Department.exists({ _id: user.department })) errors.push(`user department missing: ${user.email}`);
  }
  for (const item of services.values()) {
    if (!await Provider.exists({ name: item.provider }) || !await Category.exists({ name: item.category }) || !await Department.exists({ name: item.department })) errors.push(`service relationship missing: ${item.name}`);
    if (item.owner && !await User.exists({ _id: item.owner })) errors.push(`service owner missing: ${item.name}`);
  }
  for (const item of purchases.values()) {
    if (!await User.exists({ _id: item.requestedBy }) || !await Department.exists({ name: item.department }) || !await Provider.exists({ name: item.provider }) || !await Category.exists({ name: item.category })) errors.push(`purchase relationship missing: ${item.title}`);
    const histories = await ApprovalHistory.find({ purchaseRequest: item._id }).lean();
    for (const history of histories) {
      if (String(history.requestId) !== String(item.requestId) || !await User.exists({ _id: history.approverId })) errors.push(`approval history relationship missing: ${item.requestId}`);
    }
    const pending = item.approvalChain?.some(stage => stage.status === 'Pending');
    if (item.status === 'Pending Approval' && !pending) errors.push(`pending purchase has no pending approval stage: ${item.requestId}`);
    if (item.status === 'Approved' && item.approvalChain?.some(stage => stage.status !== 'Approved')) errors.push(`approved purchase has unfinished stages: ${item.requestId}`);
  }
  for (const payment of billing.payments.values()) {
    if (!await Invoice.exists({ _id: payment.invoice }) || !await Service.exists({ _id: payment.relatedService }) || !await User.exists({ _id: payment.recordedBy })) errors.push(`payment reference missing: ${payment.paymentId}`);
    const txns = await PaymentTransaction.find({ payment: payment._id }).lean();
    if (!txns.length || txns.some(txn => String(txn.paymentId) !== String(payment.paymentId) || !txn.recordedBy)) errors.push(`payment transaction mismatch: ${payment.paymentId}`);
  }
  for (const invoice of billing.invoices.values()) {
    const currentInvoice = await Invoice.findById(invoice._id).lean();
    const linkedPayments = await Payment.find({ invoice: invoice._id }).lean();
    const paid = Math.round(linkedPayments.reduce((sum, payment) => sum + payment.amountPaid, 0) * 100) / 100;
    if (!currentInvoice || Math.abs(currentInvoice.amountPaid - paid) > 0.01 || Math.abs(currentInvoice.outstandingBalance - (currentInvoice.totalAmount - paid)) > 0.01) errors.push(`invoice does not reconcile: ${invoice.invoiceNumber}`);
  }
  for (const doc of documents.values()) {
    if (!await User.exists({ _id: doc.uploadedBy }) || !await Service.exists({ _id: doc.relatedService }) || !await Department.exists({ name: doc.department })) errors.push(`document relationship missing: ${doc.name}`);
    const filePath = path.resolve(process.env.DOCUMENT_STORAGE_DIR || 'private-documents', doc.storedName);
    if (path.dirname(filePath) !== path.resolve(process.env.DOCUMENT_STORAGE_DIR || 'private-documents')) errors.push(`unsafe document path: ${doc.name}`);
    else if (!(await fs.stat(filePath).catch(() => null))) errors.push(`document file missing: ${doc.name}`);
  }
  const seedUserIds = [...roots.users.values()].map(user => user._id);
  for (const notice of await Notification.find({ user: { $in: seedUserIds } }).lean()) if (!await User.exists({ _id: notice.user })) errors.push(`notification recipient missing: ${notice._id}`);
  for (const audit of await AuditLog.find({ actor: { $in: seedUserIds } }).lean()) if (audit.actor && !await User.exists({ _id: audit.actor })) errors.push(`audit actor missing: ${audit._id}`);
  if (errors.length) throw new Error(`Seed relationship validation failed (${errors.length}): ${errors.slice(0, 8).join('; ')}`);
  return { references: 'valid', approvalHistories: 'state-consistent', invoiceBalances: 'reconciled', documentFiles: 'present' };
}

async function validateDuplicates() {
  const marker = markerRegex();
  const checks = [
    ['departments', Department, { name: marker }], ['providers', Provider, { name: marker }],
    ['categories', Category, { name: marker }], ['services', Service, { name: marker }],
    ['purchases', PurchaseRequest, { title: marker }], ['invoices', Invoice, { description: marker }],
    ['documents', Document, { name: marker }]
  ];
  const duplicateGroups = [];
  for (const [label, Model, match] of checks) {
    const rows = await Model.aggregate([{ $match: match }, { $group: { _id: label === 'invoices' ? '$description' : label === 'purchases' ? '$title' : '$name', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }]);
    if (rows.length) duplicateGroups.push(label);
  }
  const emails = await User.aggregate([{ $match: { email: { $in: USERS.map(item => item.email) } } }, { $group: { _id: '$email', count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }]);
  if (emails.length) duplicateGroups.push('users');
  if (duplicateGroups.length) throw new Error(`Duplicate seed records detected: ${duplicateGroups.join(', ')}`);
  return 'no duplicate namespace records';
}

async function verifyApiCalculations(baseUrl, tokens) {
  const dashboard = (await request(baseUrl, '/dashboard/summary', { token: tokens.admin }));
  const now = new Date(); const soon = new Date(now); soon.setDate(soon.getDate() + 30);
  const [totalServices, activeServices, expiredServices, upcomingRenewals, activeAmount, categories] = await Promise.all([
    Service.countDocuments(), Service.countDocuments({ status: 'Active' }),
    Service.countDocuments({ $or: [{ status: 'Expired' }, { renewalDate: { $lt: now } }] }),
    Service.countDocuments({ renewalDate: { $gte: now, $lte: soon }, status: { $ne: 'Cancelled' } }),
    Service.aggregate([{ $match: { status: 'Active' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
    Service.aggregate([{ $match: { status: 'Active' } }, { $group: { _id: '$category', amount: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { amount: -1 } }])
  ]);
  const expectedMonthly = activeAmount[0]?.total || 0;
  if (dashboard.totalServices !== totalServices || dashboard.activeSubscriptions !== activeServices || dashboard.expiredServices !== expiredServices || dashboard.upcomingRenewals !== upcomingRenewals || Math.abs(dashboard.monthlyExpenditure - expectedMonthly) > 0.01) throw new Error('Dashboard values do not match seeded and existing Service records.');
  const categoryRows = new Map(dashboard.category.map(row => [row._id, row]));
  for (const expected of categories) {
    const actual = categoryRows.get(expected._id);
    if (!actual || actual.count !== expected.count || Math.abs(actual.amount - expected.amount) > 0.01) throw new Error(`Dashboard category calculation mismatch: ${expected._id}`);
  }

  const marker = encodeURIComponent(SEED_NAMESPACE);
  const [purchaseReport, paymentReport, documentReport, serviceReport, approvalSummary] = await Promise.all([
    request(baseUrl, `/reports/purchases?range=this-year&search=${marker}`, { token: tokens.admin }),
    request(baseUrl, `/reports/payments?range=this-year&search=${marker}`, { token: tokens.admin }),
    request(baseUrl, `/reports/documents?range=this-year&search=${marker}`, { token: tokens.admin }),
    request(baseUrl, `/reports/services?range=this-year&search=${marker}`, { token: tokens.admin }),
    request(baseUrl, '/approvals/summary', { token: tokens.admin })
  ]);
  if (purchaseReport.data.kpis.total !== PURCHASE_BLUEPRINTS.length) throw new Error('Purchase report count does not match the seed dataset.');
  if (paymentReport.data.kpis.total !== BILLING_BLUEPRINTS.length) throw new Error('Payment report count does not match the seed dataset.');
  if (documentReport.data.kpis.total !== DOCUMENT_BLUEPRINTS.length) throw new Error('Document compliance report count does not match the seed dataset.');
  if (serviceReport.data.kpis.total !== SERVICE_BLUEPRINTS.length) throw new Error('Service report count does not match the seed dataset.');
  const expectedPending = await PurchaseRequest.countDocuments({ status: 'Pending Approval' });
  if (approvalSummary.totalPendingApprovals !== expectedPending) throw new Error('Approval summary differs from persisted pending purchase records.');
  const overdueFixture = await Payment.exists({ transactionReference: `${SEED_NAMESPACE} REF-${String(BILLING_BLUEPRINTS.length).padStart(2, '0')}`, status: 'Overdue' });
  if (!overdueFixture) throw new Error('The supported overdue payment fixture is missing.');
  return {
    dashboard: 'PASS (total, active, expired, upcoming, expenditure, category breakdown)',
    reports: 'PASS (seed service, purchase, payment, and document totals; approval count)',
    actual: { dashboard, purchaseTotal: purchaseReport.data.kpis.total, paymentTotal: paymentReport.data.kpis.total, documentTotal: documentReport.data.kpis.total, serviceTotal: serviceReport.data.kpis.total, pendingApprovals: approvalSummary.totalPendingApprovals }
  };
}

async function runSeed() {
  const identity = await connectConfiguredTestDB();
  activeIdentity = identity;
  assertTestDB(identity);
  if (identity.database !== 'primepro_test') throw new Error('Seed refused: MongoDB URI and resolved database must both be primepro_test.');
  const startedAt = new Date();
  let manifest = await readManifest();
  const baselineAuditIds = await AuditLog.distinct('_id');
  const baselineNoticeIds = await Notification.distinct('_id');
  const baselineApprovalIds = await ApprovalHistory.distinct('_id');
  const baselineTransactionIds = await PaymentTransaction.distinct('_id');
  const baselineDocumentActivityIds = await DocumentActivity.distinct('_id');
  const data = buildSeedData();
  const seedPassword = getSeedTestPassword();
  const passwordHash = await bcrypt.hash(seedPassword, 12);
  const roots = await ensureRoots(data, passwordHash, seedPassword);

  const { default: app } = await import('../app.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const tokens = Object.fromEntries([...roots.users].map(([key, user]) => [key, tokenFor(user)]));
  try {
    const services = await ensureServices(baseUrl, tokens, data, roots);
    const purchases = await ensurePurchases(baseUrl, tokens, data);
    const billing = await ensureBilling(baseUrl, tokens, data, services);
    const documents = await ensureDocuments(baseUrl, tokens, data, services);
    const notificationCoverage = await ensureNotificationReadCoverage(baseUrl, tokens, roots);
    const purchaseVisibility = await verifyPurchaseVisibility(baseUrl, tokens, purchases, data);
    const relationships = await validateRelationships(roots, services, purchases, billing, documents);
    const duplicates = await validateDuplicates();
    const api = await verifyApiCalculations(baseUrl, tokens);
    const actorIds = [...roots.users.values()].map(user => user._id);
    await waitForSeedAudits(actorIds, startedAt);
    const seedPurchaseIds = [...purchases.values()].map(item => item._id);
    const seedPaymentIds = [...billing.payments.values()].map(item => item._id);
    const seedDocumentIds = [...documents.values()].map(item => item._id);
    const entityIds = [
      ...[...services.values()].map(item => String(item._id)), ...seedPurchaseIds.map(String),
      ...[...billing.invoices.values()].map(item => String(item._id)), ...seedPaymentIds.map(String), ...seedDocumentIds.map(String)
    ];
    const eventCounts = [
      ['auditlogs', AuditLog, { $or: [{ actor: { $in: actorIds } }, { entityId: { $in: entityIds } }] }, baselineAuditIds],
      ['notifications', Notification, { $or: [{ title: markerRegex() }, { message: markerRegex() }] }, baselineNoticeIds],
      ['approvalhistories', ApprovalHistory, { purchaseRequest: { $in: seedPurchaseIds } }, baselineApprovalIds],
      ['paymenttransactions', PaymentTransaction, { payment: { $in: seedPaymentIds } }, baselineTransactionIds],
      ['documentactivities', DocumentActivity, { document: { $in: seedDocumentIds } }, baselineDocumentActivityIds]
    ];
    for (const [collection, Model, selector, baselineIds] of eventCounts) {
      const total = await Model.countDocuments(selector);
      const inserted = await Model.countDocuments({ ...selector, _id: { $nin: baselineIds } });
      if (inserted) tally(collection, 'inserted', inserted);
      if (total > inserted) tally(collection, 'skipped', total - inserted);
    }
    const generatedAuditIds = await AuditLog.find({ actor: { $in: actorIds }, _id: { $nin: baselineAuditIds } }).distinct('_id');
    const generatedNoticeIds = await Notification.find({ _id: { $nin: baselineNoticeIds }, createdAt: { $gte: startedAt } }).distinct('_id');
    if (!manifest) {
      manifest = {
        namespace: SEED_NAMESPACE,
        auditLogIds: await AuditLog.find({ actor: { $in: actorIds } }).distinct('_id'),
        notificationIds: await Notification.find({ $or: [{ title: markerRegex() }, { message: markerRegex() }] }).distinct('_id')
      };
    }
    manifest.auditLogIds = [...new Set([...manifest.auditLogIds, ...generatedAuditIds.map(String)])];
    manifest.notificationIds = [...new Set([...manifest.notificationIds, ...generatedNoticeIds.map(String)])];
    await writeManifest(manifest);
    const report = {
      database: identity.database,
      host: identity.host,
      records: counters,
      relationshipValidation: relationships,
      purchaseVisibilityValidation: purchaseVisibility,
      notificationCoverage,
      workflowCoverage: {
        purchases: Object.fromEntries([...new Set([...purchases.values()].map(item => item.status))].map(status => [status, [...purchases.values()].filter(item => item.status === status).length])),
        payments: Object.fromEntries([...new Set([...billing.payments.values()].map(item => item.status))].map(status => [status, [...billing.payments.values()].filter(item => item.status === status).length]))
      },
      duplicateCheck: duplicates,
      apiValidation: { dashboard: api.dashboard, reports: api.reports },
      seededUsers: USERS.map(user => ({ role: user.role, email: user.email })),
      testPasswordPolicy: 'Test-only synthetic accounts; password read from server/.env.test; bcrypt hashed; never logged.'
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

async function runReset(confirmed) {
  if (!confirmed) throw new Error('Reset refused. Re-run with the explicit --confirm-reset argument.');
  const identity = await connectConfiguredTestDB();
  activeIdentity = identity;
  assertTestDB(identity);
  if (identity.database !== 'primepro_test') throw new Error('Reset refused: MongoDB URI and resolved database must both be primepro_test.');
  const marker = markerRegex();
  const manifest = await readManifest();
  const seedUsers = await User.find({ email: { $in: USERS.map(item => item.email) } }).select('_id email').lean();
  const serviceRows = await Service.find({ name: marker }).select('_id').lean();
  const purchaseRows = await PurchaseRequest.find({ title: marker }).select('_id').lean();
  const invoiceRows = await Invoice.find({ description: marker }).select('_id invoiceNumber').lean();
  const paymentRows = await Payment.find({ transactionReference: marker }).select('_id paymentId').lean();
  const documentRows = await Document.find({ name: marker }).select('_id storedName name').lean();
  const entityIds = [
    ...serviceRows.map(item => String(item._id)), ...purchaseRows.map(item => String(item._id)),
    ...invoiceRows.map(item => String(item._id)), ...paymentRows.map(item => String(item._id)),
    ...documentRows.map(item => String(item._id))
  ];
  const root = path.resolve(process.env.DOCUMENT_STORAGE_DIR || 'private-documents');
  for (const doc of documentRows) {
    const filePath = path.resolve(root, doc.storedName);
    if (path.dirname(filePath) !== root) throw new Error(`Reset stopped on unsafe document path for ${doc.name}.`);
    await fs.unlink(filePath).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  const deletionOrder = [
    [DocumentActivity, { document: { $in: documentRows.map(item => item._id) } }],
    [Document, { _id: { $in: documentRows.map(item => item._id) } }],
    [PaymentTransaction, { payment: { $in: paymentRows.map(item => item._id) } }],
    [Payment, { _id: { $in: paymentRows.map(item => item._id) } }],
    [Invoice, { _id: { $in: invoiceRows.map(item => item._id) } }],
    [ApprovalHistory, { purchaseRequest: { $in: purchaseRows.map(item => item._id) } }],
    [PurchaseRequest, { _id: { $in: purchaseRows.map(item => item._id) } }],
    [Service, { _id: { $in: serviceRows.map(item => item._id) } }],
    [Notification, { $or: [{ title: marker }, { message: marker }, { _id: { $in: (manifest?.notificationIds || []).map(id => new mongoose.Types.ObjectId(id)) } }] }],
    [AuditLog, { $or: [{ entityId: { $in: entityIds } }, { _id: { $in: (manifest?.auditLogIds || []).map(id => new mongoose.Types.ObjectId(id)) } }] }],
    [Provider, { name: marker }],
    [Category, { name: marker }],
  ];
  const removed = {};
  for (const [Model, selector] of deletionOrder) {
    assertTestDB(identity);
    const result = await Model.deleteMany(selector);
    removed[Model.collection.collectionName] = result.deletedCount;
  }
  const retainedUsers = [];
  for (const user of seedUsers) {
    const hasOutsideAudit = await AuditLog.exists({ actor: user._id });
    const hasOutsideNotice = await Notification.exists({ user: user._id });
    if (hasOutsideAudit || hasOutsideNotice) retainedUsers.push(user._id);
    else {
      assertTestDB(identity);
      await User.deleteOne({ _id: user._id });
      removed.users = (removed.users || 0) + 1;
    }
  }
  const seedDepartments = await Department.find({ name: marker }).select('_id name').lean();
  for (const department of seedDepartments) {
    const referenced = await User.exists({ department: department._id });
    if (referenced) continue;
    assertTestDB(identity);
    await Department.deleteOne({ _id: department._id });
    removed.departments = (removed.departments || 0) + 1;
  }
  if (!retainedUsers.length) await fs.unlink(manifestPath).catch(error => { if (error.code !== 'ENOENT') throw error; });
  console.log(JSON.stringify({ database: identity.database, host: identity.host, removed, retainedSeedUsersForOutsideReferences: retainedUsers.length, databaseDropped: false }, null, 2));
}

async function main() {
  const [action = 'seed', ...args] = process.argv.slice(2);
  try {
    if (action === 'seed') await runSeed();
    else if (action === 'reset') await runReset(args.includes('--confirm-reset'));
    else throw new Error('Usage: npm run seed | npm run seed:reset -- --confirm-reset');
  } finally {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(`Seed operation failed: ${error.message}`);
    process.exitCode = 1;
  });
}
