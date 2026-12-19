import { test, expect } from '@playwright/test';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import AuditLog from '../../src/models/AuditLog.js';
import Category from '../../src/models/Category.js';
import Document from '../../src/models/Document.js';
import DocumentActivity from '../../src/models/DocumentActivity.js';
import Invoice from '../../src/models/Invoice.js';
import Notification from '../../src/models/Notification.js';
import Payment from '../../src/models/Payment.js';
import PaymentTransaction from '../../src/models/PaymentTransaction.js';
import Provider from '../../src/models/Provider.js';
import PurchaseRequest from '../../src/models/PurchaseRequest.js';
import ApprovalHistory from '../../src/models/ApprovalHistory.js';
import Service from '../../src/models/Service.js';
import User from '../../src/models/User.js';
import { getSeedTestPassword, USERS } from '../../src/seed/seedConfig.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env.test'), quiet: true });

const here = path.dirname(fileURLToPath(import.meta.url));
const evidenceDir = path.resolve(here, '../../test-results/phase16_1');
const runId = `QA161-${randomUUID()}`;
const browserDiagnostics = new Map();
let beforeCounts = {};
let approvalEmployee;
const created = { services: [], providers: [], categories: [], users: [], documents: [], purchases: [], invoices: [], payments: [], notifications: [] };
const account = key => USERS.find(user => user.key === key);
const appBase = process.env.PRIMEPRO_TEST_WEB_URL || 'http://127.0.0.1:5174';
const apiBase = process.env.PRIMEPRO_TEST_API_BASE || 'http://127.0.0.1:5001/api';

async function login(page, key) {
  const user = typeof key === 'string' ? account(key) : key;
  await page.goto(`${appBase}/login`);
  await page.getByLabel('Email Address').fill(user.email);
  await page.locator('input[type="password"]').fill(user.password || getSeedTestPassword());
  const loginResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/auth/login') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Sign in' }).click();
  const response = await loginResponse;
  expect(response.status(), 'Authentication API response status').toBe(200);
  await expect(page).toHaveURL(`${appBase}/dashboard`, { timeout: 15_000 });
  await expect.poll(() => page.evaluate(() => Boolean(localStorage.getItem('primepro_token')))).toBe(true);
}

async function capture(page, name) {
  await mkdir(evidenceDir, { recursive: true });
  await page.screenshot({ path: path.join(evidenceDir, `${name}.png`), fullPage: true });
}

function acceptConfirmation(page) {
  page.once('dialog', dialog => dialog.accept());
}

async function createPaymentRecord(page, reference, amount) {
  created.payments.push(reference);
  await page.getByRole('button', { name: 'Create Payment', exact: true }).click();
  const modal = page.getByRole('dialog');
  await modal.getByPlaceholder('e.g. Amazon Web Services').fill(`${runId} Vendor`);
  await modal.getByPlaceholder('e.g. Engineering').fill('IT');
  await modal.getByPlaceholder('0.00').fill(String(amount));
  await modal.locator('input[type="date"]').nth(1).fill(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  await modal.getByPlaceholder('UTR / NEFT / UPI Ref / Card Authorization ID').fill(reference);
  const responsePromise = page.waitForResponse(response =>
    response.url().endsWith('/api/payments') && response.request().method() === 'POST'
  );
  await modal.getByRole('button', { name: 'Save Payment Record' }).click();
  const response = await responsePromise;
  expect(response.status(), 'Payment creation API response status').toBe(201);
  await expect.poll(() => Payment.collection.findOne({ transactionReference: reference })).toBeTruthy();
  return Payment.collection.findOne({ transactionReference: reference });
}

test.beforeAll(async () => {
  await mongoose.connect('mongodb://127.0.0.1:27017/primepro_test?replicaSet=rs0', { serverSelectionTimeoutMS: 3000 });
  if (mongoose.connection.name !== 'primepro_test' || mongoose.connection.host !== '127.0.0.1') {
    throw new Error('Phase 16.1 refused to run outside local primepro_test.');
  }
  const health = await fetch(`${apiBase}/health`);
  if (!health.ok) throw new Error('The isolated PrimePro test backend health check failed.');
  const approvalManager=await User.findOne({email:account('manager').email}).select('department').lean();
  if(!approvalManager?.department)throw new Error('The test Manager fixture must have a department for approval scope tests.');
  approvalEmployee={name:`${runId} Approval Employee`,email:`${runId.toLowerCase()}-approval@example.invalid`,password:`Phase22!${randomUUID()}`};
  await User.create({...approvalEmployee,role:'Employee',department:approvalManager.department,password:await bcrypt.hash(approvalEmployee.password,4)});
  created.users.push(approvalEmployee.email);
  const collections = await mongoose.connection.db.listCollections().toArray();
  beforeCounts = Object.fromEntries(await Promise.all(collections.map(async ({ name }) => [
    name, await mongoose.connection.db.collection(name).countDocuments()
  ])));
});

test.beforeEach(async ({ page }, testInfo) => {
  const detail = { title: testInfo.title, consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [], apiErrors: [] };
  browserDiagnostics.set(testInfo.testId, detail);
  page.on('console', message => { if (message.type() === 'error') detail.consoleErrors.push(message.text()); });
  page.on('pageerror', error => detail.pageErrors.push(error.message));
  page.on('requestfailed', request => detail.failedRequests.push(`${request.method()} ${request.url()}`));
  page.on('response', response => {
    if (response.status() >= 400) {
      const entry = `${response.status()} ${response.request().method()} ${response.url()}`;
      detail.httpErrors.push(entry);
      if (response.url().includes('/api/')) detail.apiErrors.push(entry);
    }
  });
});

test.afterEach(async ({}, testInfo) => {
  const detail = browserDiagnostics.get(testInfo.testId);
  if (detail) await testInfo.attach('browser-diagnostics.json', {
    body: Buffer.from(JSON.stringify(detail, null, 2)), contentType: 'application/json'
  });
});

test.afterAll(async () => {
  if (mongoose.connection.readyState !== 1 || mongoose.connection.name !== 'primepro_test') return;

  const purchases = await PurchaseRequest.find({ title: { $in: created.purchases } }).select('_id').lean();
  const purchaseIds = purchases.map(item => item._id);
  if (purchaseIds.length) await ApprovalHistory.deleteMany({ purchaseRequest: { $in: purchaseIds } });
  if (purchaseIds.length) await Invoice.deleteMany({ relatedPurchase: { $in: purchaseIds } });
  if (purchaseIds.length) await PurchaseRequest.deleteMany({ _id: { $in: purchaseIds } });

  const docs = await Document.find({ name: { $in: created.documents } }).select('_id').lean();
  const documentIds = docs.map(item => item._id);
  if (documentIds.length) await DocumentActivity.deleteMany({ document: { $in: documentIds } });
  if (documentIds.length) await Document.deleteMany({ _id: { $in: documentIds } });

  const payments = created.payments.length
    ? await Payment.collection.find({ transactionReference: { $regex: `^${runId}` } }).toArray()
    : [];
  const paymentIds = payments.map(item => item._id);
  if (paymentIds.length) await PaymentTransaction.deleteMany({ payment: { $in: paymentIds } });
  if (paymentIds.length) await Payment.deleteMany({ _id: { $in: paymentIds } });
  if (created.invoices.length) await Invoice.deleteMany({ invoiceNumber: { $in: created.invoices } });
  if (created.services.length) await Service.deleteMany({ name: { $in: created.services } });
  if (created.providers.length) await Provider.deleteMany({ name: { $in: created.providers } });
  if (created.categories.length) await Category.deleteMany({ name: { $in: created.categories } });
  if (created.notifications.length) await Notification.deleteMany({ _id: { $in: created.notifications } });
  await Notification.deleteMany({ $or: [
    { title: { $regex: runId } }, { message: { $regex: runId } }
  ] });
  if (created.users.length) await User.deleteMany({ email: { $in: created.users } });

  await AuditLog.deleteMany({ $or: [
    { description: { $regex: runId } },
    { actorEmail: { $regex: runId, $options: 'i' } },
    { 'metadata.runId': runId }
  ] });
  const afterCollections = await mongoose.connection.db.listCollections().toArray();
  const afterCounts = Object.fromEntries(await Promise.all(afterCollections.map(async ({ name }) => [
    name, await mongoose.connection.db.collection(name).countDocuments()
  ])));
  console.log(JSON.stringify({ phase: '16.1 cleanup verification', database: mongoose.connection.name, beforeCounts, afterCounts }));
  await mongoose.disconnect();
});

test('Services: validation, create, edit, search, filters and sorting', async ({ page }) => {
  test.setTimeout(90_000);
  const name = `${runId} Service`;
  created.services.push(name);
  await login(page, 'admin');
  await page.goto(`${appBase}/services`);
  await page.getByRole('button', { name: 'Add Service' }).click();
  await page.getByRole('button', { name: 'Save Service' }).click();
  await expect(page.locator('input[name="name"]')).toHaveAttribute('aria-invalid', 'true');
  await page.locator('input[name="name"]').fill(name);
  await page.locator('input[name="provider"]').fill(`${runId} Vendor`);
  await page.locator('input[name="category"]').fill('Cloud Services');
  await page.locator('input[name="amount"]').fill('1234');
  await page.locator('select[name="status"]').selectOption('Upcoming');
  await page.locator('input[name="renewalDate"]').fill('2027-01-10');
  await page.locator('input[name="autoRenew"]').check();
  await page.getByRole('button', { name: 'Save Service' }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();

  await page.getByRole('textbox', { name: 'Search services', exact: true }).fill(name);
  await page.getByLabel('Filter by status', { exact: true }).selectOption({ label: 'Upcoming' });
  await page.getByLabel('Sort services', { exact: true }).selectOption('name_asc');
  const row = page.locator('tr').filter({ hasText: name });
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: `Edit ${name}` }).click();
  await page.locator('input[name="amount"]').fill('1500');
  await page.getByRole('button', { name: 'Update Service' }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await expect.poll(() => Service.findOne({ name }).then(item => item?.amount)).toBe(1500);
  await capture(page, 'services');
});

test('Renewals: date filters, calendar and mark renewed', async ({ page }) => {
  test.setTimeout(90_000);
  const name = `${runId} Renewal`;
  const expiredName = `${runId} Expired Renewal`;
  created.services.push(name);
  created.services.push(expiredName);
  await login(page, 'admin');
  await page.goto(`${appBase}/services`);
  await page.getByRole('button', { name: 'Add Service' }).click();
  await page.locator('input[name="name"]').fill(name);
  await page.locator('input[name="provider"]').fill(`${runId} Renewal Vendor`);
  await page.locator('input[name="category"]').fill('Cloud Services');
  await page.locator('input[name="amount"]').fill('200');
  await page.locator('select[name="status"]').selectOption('Active');
  await page.locator('input[name="renewalDate"]').fill('2027-01-10');
  await page.locator('input[name="autoRenew"]').check();
  await page.getByRole('button', { name: 'Save Service' }).click();
  await expect.poll(() => Service.findOne({ name }).then(item => item?.autoRenew), { timeout: 15_000 }).toBe(true);

  await page.goto(`${appBase}/services`);
  await page.getByRole('button', { name: 'Add Service' }).click();
  await page.locator('input[name="name"]').fill(expiredName);
  await page.locator('input[name="provider"]').fill(`${runId} Expired Vendor`);
  await page.locator('input[name="category"]').fill('Cloud Services');
  await page.locator('input[name="amount"]').fill('50');
  await page.locator('select[name="status"]').selectOption('Expired');
  await page.locator('input[name="renewalDate"]').fill('2026-01-10');
  await page.getByRole('button', { name: 'Save Service' }).click();
  await expect.poll(() => Service.findOne({ name: expiredName }).then(item => item?.status)).toBe('Expired');

  await page.goto(`${appBase}/renewals`);
  await page.getByRole('button', { name: 'Next 30 Days' }).click();
  await page.getByRole('textbox', { name: 'Search upcoming renewals' }).fill(name);
  await expect(page.getByText(name, { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Renewal Schedule' }).click();
  await expect(page.getByRole('tablist', { name: 'Schedule display mode' })).toBeVisible();
  await page.getByRole('button', { name: 'Next period' }).click();
  await page.getByRole('tab', { name: 'List' }).click();
  await expect(page.getByRole('row').filter({ hasText: name })).toBeVisible();
  await page.getByRole('tab', { name: 'Upcoming Renewals' }).click();
  const renewalRow=page.getByRole('row').filter({hasText:name});
  await renewalRow.getByText(name,{exact:true}).click();
  const autoRenew = page.getByLabel('Auto-renewal enabled');
  await autoRenew.uncheck();
  await page.getByRole('button', { name: 'Save Status / Auto-Renew' }).click();
  await expect.poll(() => Service.findOne({ name }).then(item => item?.autoRenew)).toBe(false);
  await renewalRow.getByText(name,{exact:true}).click();
  await page.getByLabel('Auto-renewal enabled').check();
  await page.getByRole('button', { name: 'Save Status / Auto-Renew' }).click();
  await expect.poll(() => Service.findOne({ name }).then(item => item?.autoRenew), { timeout: 15_000 }).toBe(true);
  await renewalRow.getByText(name,{exact:true}).click();
  await expect(page.getByRole('button', { name: 'Mark Renewed & Advance Date' })).toBeVisible();
  const beforeRenewal = await Service.findOne({ name }).select('renewalDate autoRenew').lean();
  await page.getByRole('button', { name: 'Mark Renewed & Advance Date' }).click();
  await expect.poll(() => Service.findOne({ name }).then(item => item?.renewalDate?.getTime())).not.toBe(beforeRenewal.renewalDate.getTime());
  await expect.poll(() => Service.findOne({ name }).then(item => item?.autoRenew)).toBe(true);
  await page.getByRole('button', { name: 'Filter Expired Only' }).click();
  await page.getByRole('textbox', { name: 'Search upcoming renewals' }).fill(expiredName);
  await expect(page.getByText(expiredName, { exact: true })).toBeVisible();
  await capture(page, 'renewals');
});

test('Categories: create, search, linked service and edit', async ({ page }) => {
  test.setTimeout(90_000);
  const category = `${runId} Category`;
  const service = `${runId} Linked Service`;
  created.categories.push(category); created.services.push(service);
  await login(page, 'admin');
  await page.goto(`${appBase}/providers`);
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await page.getByRole('button', { name: 'Add Category' }).click();
  await page.getByLabel('Category name').fill(category);
  await page.getByRole('button', { name: 'Add category', exact: true }).click();
  await expect(page.getByText(category, { exact: true })).toBeVisible();
  await page.getByLabel('Search providers and categories').fill(category);
  await expect(page.getByText(category, { exact: true })).toBeVisible();

  await page.goto(`${appBase}/services`);
  await page.getByRole('button', { name: 'Add Service' }).click();
  await page.locator('input[name="name"]').fill(service);
  await page.locator('input[name="provider"]').fill(`${runId} Vendor`);
  await page.locator('input[name="category"]').fill(category);
  await page.locator('input[name="amount"]').fill('500');
  await page.locator('select[name="status"]').selectOption('Active');
  await page.getByRole('button', { name: 'Save Service' }).click();
  await expect.poll(() => Service.findOne({ name: service }).then(Boolean)).toBe(true);

  await page.goto(`${appBase}/providers`);
  await page.getByRole('button', { name: 'Categories', exact: true }).click();
  await page.getByLabel('Filter categories by usage').selectOption('in-use');
  const categoryCard = page.locator('article').filter({ hasText: category });
  await expect(categoryCard.getByText('1', { exact: true })).toBeVisible();
  await categoryCard.getByTitle('Edit', { exact: true }).click();
  created.categories.push(`${category} Edited`);
  await page.getByLabel('Category name').fill(`${category} Edited`);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText(`${category} Edited`, { exact: true })).toBeVisible();
  await capture(page, 'categories');
});

test('Providers: create, edit, search and category filter', async ({ page }) => {
  test.setTimeout(90_000);
  const provider = `${runId} Provider`;
  created.providers.push(provider);
  await login(page, 'admin');
  await page.goto(`${appBase}/providers`);
  await page.getByRole('button', { name: 'Add Provider', exact: true }).click();
  await page.getByLabel('Provider name').fill(provider);
  await page.getByLabel('Email address').fill(`${runId.toLowerCase()}@example.invalid`);
  const categorySelect = page.locator('select[name="category"]');
  const availableCategories = await categorySelect.locator('option').evaluateAll(options => options
    .filter(option => option.value)
    .map(option => ({ value: option.value, label: option.textContent.trim() })));
  expect(availableCategories.length, 'Provider form must render at least one selectable category').toBeGreaterThan(0);
  const categoryOption = availableCategories[0];
  await categorySelect.selectOption(categoryOption.value);
  await page.getByRole('button', { name: 'Add provider', exact: true }).click();
  await page.getByLabel('Search providers and categories').fill(provider);
  const providerRow = page.locator('article').filter({ hasText: provider });
  await expect(providerRow).toBeVisible();
  await page.getByLabel('Filter by provider category').selectOption({ label: categoryOption.label });
  await page.getByLabel('Sort records').selectOption('name_desc');
  created.providers.push(`${provider} Edited`);
  await providerRow.getByTitle('Edit provider', { exact: true }).click();
  await page.getByLabel('Provider name').fill(`${provider} Edited`);
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByText(`${provider} Edited`, { exact: true })).toBeVisible();
  const linkedService = `${runId} Provider Linked Service`;
  created.services.push(linkedService);
  await page.goto(`${appBase}/services`);
  await page.getByRole('button', { name: 'Add Service' }).click();
  await page.locator('input[name="name"]').fill(linkedService);
  await page.locator('input[name="provider"]').fill(`${provider} Edited`);
  await page.locator('input[name="category"]').fill('Cloud Services');
  await page.locator('input[name="amount"]').fill('100');
  await page.locator('select[name="status"]').selectOption('Active');
  await page.getByRole('button', { name: 'Save Service' }).click();
  await expect.poll(() => Service.findOne({ name: linkedService }).then(Boolean)).toBe(true);
  await page.goto(`${appBase}/providers`);
  await page.getByLabel('Search providers and categories').fill(`${provider} Edited`);
  const editedProviderCard = page.locator('article').filter({ hasText: `${provider} Edited` });
  await editedProviderCard.getByTitle('View details', { exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Services & renewals' })).toBeVisible();
  await expect(page.getByText(linkedService, { exact: true })).toBeVisible();
  await capture(page, 'providers');
});

/*
 * Provider creation uses a category already rendered by the real directory.
 * The categories workflow above separately verifies that service creation
 * retains its category link.
 */
test('Purchases: draft creation, edit, submit and cancellation', async ({ page }) => {
  test.setTimeout(90_000);
  const title = `${runId} Purchase`;
  created.purchases.push(title);
  await login(page, 'employee');
  await page.goto(`${appBase}/purchases`);
  await page.getByRole('button', { name: 'New Purchase Request' }).click();
  await page.getByPlaceholder('e.g. Figma Organization Annual Seats').fill(title);
  await page.getByPlaceholder('e.g. Engineering').fill('Operations');
  await page.getByPlaceholder('e.g. Figma Inc.').fill(`${runId} Vendor`);
  await page.getByPlaceholder('e.g. Design Editor Seat').fill('QA Device');
  await page.locator('input[type="number"]').nth(0).fill('1');
  await page.locator('input[placeholder="0"]').fill('250');
  await page.locator('input[type="date"]').last().fill('2027-01-15');
  await page.getByPlaceholder('Explain business need, expected ROI, or operational impact...').fill('Isolated browser workflow validation.');
  await page.getByRole('button', { name: 'Save Draft' }).click();
  const draft = page.getByRole('row').filter({ hasText: title });
  await expect(draft).toBeVisible();
  const requestId = (await draft.locator('td').nth(0).innerText()).trim();
  await draft.getByRole('button', { name: `Edit ${requestId}` }).click();
  await page.getByPlaceholder('e.g. Design Editor Seat').fill('QA Device Edited');
  await page.getByRole('button', { name: 'Save Draft' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.itemName)).toBe('QA Device Edited');
  const editedRow = page.getByRole('row').filter({ hasText: title });
  await editedRow.getByRole('button', { name: `Cancel ${requestId}` }).click();
  await editedRow.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Cancelled');
});

test('Approvals: manager request changes and resubmitted request decision', async ({ page }) => {
  test.setTimeout(120_000);
  const title = `${runId} Approval Request`;
  created.purchases.push(title);
  await login(page, approvalEmployee);
  await page.goto(`${appBase}/purchases`);
  await page.getByRole('button', { name: 'New Purchase Request' }).click();
  await page.getByPlaceholder('e.g. Figma Organization Annual Seats').fill(title);
  await page.getByPlaceholder('e.g. Engineering').fill('IT');
  await page.getByPlaceholder('e.g. Figma Inc.').fill(`${runId} Vendor`);
  await page.getByPlaceholder('e.g. Design Editor Seat').fill('QA Device');
  await page.locator('input[type="number"]').nth(0).fill('1');
  await page.locator('input[placeholder="0"]').fill('60000');
  await page.locator('input[type="date"]').last().fill('2027-01-15');
  await page.getByPlaceholder('Explain business need, expected ROI, or operational impact...').fill('Approval workflow validation.');
  await page.getByRole('button', { name: 'Submit for Approval' }).click();
  await page.getByRole('button', { name: 'Confirm Submit' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Confirm submission' })).toBeHidden();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Pending Approval');

  await login(page, 'manager');
  await page.goto(`${appBase}/approvals`);
  await page.getByRole('textbox', { name: 'Search approval requests' }).fill(title);
  const approvalRow = page.getByRole('row').filter({ hasText: title });
  await expect(approvalRow).toBeVisible();
  await approvalRow.getByText(title, { exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByPlaceholder('Enter decision remarks or review comments...').fill('Please clarify the business impact before approval.');
  await page.getByRole('button', { name: 'Request Changes' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Changes Requested');

  await login(page, approvalEmployee);
  await page.goto(`${appBase}/purchases`);
  const changesRow = page.getByRole('row').filter({ hasText: title });
  const changeRequestId = (await changesRow.locator('td').nth(0).innerText()).trim();
  await changesRow.getByRole('button', { name: `Edit ${changeRequestId}` }).click();
  await page.getByPlaceholder('Explain business need, expected ROI, or operational impact...').fill('Resubmitted with additional operational context.');
  await page.getByRole('button', { name: 'Save & Resubmit', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm Submit' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Pending Approval');

  await login(page, 'manager');
  await page.goto(`${appBase}/approvals`);
  await page.getByRole('textbox', { name: 'Search approval requests' }).fill(title);
  await page.getByRole('row').filter({ hasText: title }).getByText(title, { exact: true }).click();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm Approve' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.currentApproverRole)).toBe('Super Admin');
  const purchase = await PurchaseRequest.findOne({ title }).select('_id requestId').lean();
  await expect.poll(() => Notification.countDocuments({ title: `Approval Assigned: ${purchase.requestId}` })).toBeGreaterThan(0);
  const requestedDecisions = await ApprovalHistory.find({ purchaseRequest: purchase._id }).select('decision').lean();
  expect(requestedDecisions.map(item => item.decision)).toContain('Changes Requested');
  expect(requestedDecisions.map(item => item.decision)).toContain('Resubmitted');
  await login(page, 'admin');
  await page.goto(`${appBase}/approvals`);
  await page.getByRole('textbox', { name: 'Search approval requests' }).fill(title);
  await page.getByRole('row').filter({ hasText: title }).getByText(title, { exact: true }).click();
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm Approve' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Approved');
  await expect.poll(() => Notification.countDocuments({ title: `Purchase Approved: ${purchase.requestId}` })).toBeGreaterThan(0);
  await expect.poll(() => ApprovalHistory.countDocuments({ purchaseRequest: purchase._id, decision: 'Approved' })).toBe(2);
  const approvalHistory = await ApprovalHistory.find({ purchaseRequest: purchase._id }).select('decision approverRole').lean();
  expect(approvalHistory.filter(item => item.decision === 'Approved').map(item => item.approverRole)).toEqual(['Manager', 'Super Admin']);

  await login(page, 'manager');
  await page.goto(`${appBase}/purchases`);
  const approvedRow = page.getByRole('row').filter({ hasText: title });
  await expect(approvedRow).toBeVisible();
  await approvedRow.getByTitle('View purchase details').click();
  await page.getByRole('button', { name: 'Move to Processing' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Processing');
  await approvedRow.getByTitle('View purchase details').click();
  await page.getByRole('button', { name: 'Mark Completed' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Completed');
  await capture(page, 'approval-request');
});

test('Approvals: manager rejects a submitted request and records the decision', async ({ page }) => {
  test.setTimeout(90_000);
  const title = `${runId} Rejected Request`;
  created.purchases.push(title);
  await login(page, approvalEmployee);
  await page.goto(`${appBase}/purchases`);
  await page.getByRole('button', { name: 'New Purchase Request' }).click();
  await page.getByPlaceholder('e.g. Figma Organization Annual Seats').fill(title);
  await page.getByPlaceholder('e.g. Engineering').fill('IT');
  await page.getByPlaceholder('e.g. Figma Inc.').fill(`${runId} Reject Vendor`);
  await page.getByPlaceholder('e.g. Design Editor Seat').fill('QA Device');
  await page.locator('input[type="number"]').nth(0).fill('1');
  await page.locator('input[placeholder="0"]').fill('250');
  await page.locator('input[type="date"]').last().fill('2027-01-15');
  await page.getByPlaceholder('Explain business need, expected ROI, or operational impact...').fill('Isolated rejection workflow validation.');
  await page.getByRole('button', { name: 'Submit for Approval' }).click();
  await page.getByRole('button', { name: 'Confirm Submit' }).click();
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Pending Approval');
  await login(page, 'manager');
  await page.goto(`${appBase}/approvals`);
  await page.getByRole('textbox', { name: 'Search approval requests' }).fill(title);
  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row).toBeVisible();
  await row.getByText(title, { exact: true }).click();
  const rejectedRequest = await PurchaseRequest.findOne({ title }).select('_id').lean();
  await page.getByPlaceholder('Enter decision remarks or review comments...').fill('Rejecting this isolated test request.');
  await page.getByRole('button', { name: 'Reject', exact: true }).click();
  const rejectResponsePromise = page.waitForResponse(response =>
    response.url().endsWith(`/api/approvals/${rejectedRequest._id}/reject`) && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Confirm Reject' }).click();
  const rejectResponse = await rejectResponsePromise;
  expect(rejectResponse.status()).toBe(200);
  await expect.poll(() => PurchaseRequest.findOne({ title }).then(item => item?.status)).toBe('Rejected');
  const rejected = await PurchaseRequest.findOne({ title }).select('_id').lean();
  await expect.poll(() => ApprovalHistory.countDocuments({ purchaseRequest: rejected._id, decision: 'Rejected' })).toBe(1);
});

test('Payments: create an isolated payment record and verify persisted balance fields', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, 'admin');
  await page.goto(`${appBase}/payments`);
  const reference = `${runId}-payment-ref`;
  const payment = await createPaymentRecord(page, reference, 120);
  expect(payment).toBeTruthy();
  expect(payment.status).toBe('Pending');
  expect(payment.outstandingBalance).toBe(120);
  const row = page.getByRole('row').filter({ hasText: payment.paymentId });
  await row.getByTitle('View payment details').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /Confirm Payment/ }).click();
  await page.getByLabel('Confirmed Amount (INR) *').fill('30');
  await page.getByRole('button', { name: 'Confirm & Record Transaction' }).click();
  await expect.poll(() => Payment.findOne({ paymentId: payment.paymentId }).then(item => item?.amountPaid)).toBe(30);
  await expect.poll(() => Payment.findOne({ paymentId: payment.paymentId }).then(item => item?.outstandingBalance)).toBe(90);
  await row.getByTitle('View payment details').click();
  await page.getByRole('button', { name: /Confirm Payment/ }).click();
  await page.getByLabel('Confirmed Amount (INR) *').fill('90');
  created.payments.push(`${reference}-final`);
  await page.getByPlaceholder('UTR / Bank reference').fill(`${reference}-final`);
  await page.getByRole('button', { name: 'Confirm & Record Transaction' }).click();
  await expect.poll(() => Payment.findOne({ paymentId: payment.paymentId }).then(item => item?.amountPaid)).toBe(120);
  await expect.poll(() => Payment.findOne({ paymentId: payment.paymentId }).then(item => item?.outstandingBalance)).toBe(0);
  await expect.poll(() => Payment.findOne({ paymentId: payment.paymentId }).then(item => item?.status)).toBe('Paid');
  await capture(page, 'payments');
});

test('Payments: failed and refunded states persist without external transactions', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, 'admin');
  await page.goto(`${appBase}/payments`);
  const failedReference = `${runId}-failed-payment`;
  const failed = await createPaymentRecord(page, failedReference, 75);
  let row = page.getByRole('row').filter({ hasText: failed.paymentId });
  await row.getByTitle('View payment details').click();
  await page.getByPlaceholder('Enter status update remarks...').fill('Isolated failed-state test record.');
  await page.getByRole('button', { name: 'Mark Failed' }).click();
  await page.getByRole('alertdialog', { name: 'Confirm payment status update' }).getByRole('button', { name: 'Confirm Failed' }).click();
  await expect.poll(() => Payment.findOne({ paymentId: failed.paymentId }).then(item => item?.status)).toBe('Failed');

  const refundedReference = `${runId}-refunded-payment`;
  const refunded = await createPaymentRecord(page, refundedReference, 80);
  row = page.getByRole('row').filter({ hasText: refunded.paymentId });
  await row.getByTitle('View payment details').click();
  await page.getByRole('button', { name: /Confirm Payment/ }).click();
  await page.getByLabel('Confirmed Amount (INR) *').fill('80');
  created.payments.push(`${refundedReference}-receipt`);
  await page.getByPlaceholder('UTR / Bank reference').fill(`${refundedReference}-receipt`);
  await page.getByRole('button', { name: 'Confirm & Record Transaction' }).click();
  await expect.poll(() => Payment.findOne({ paymentId: refunded.paymentId }).then(item => item?.status)).toBe('Paid');
  row = page.getByRole('row').filter({ hasText: refunded.paymentId });
  await row.getByTitle('View payment details').click();
  await page.getByPlaceholder('Enter status update remarks...').fill('Isolated refund-state test record.');
  await page.getByRole('button', { name: 'Issue Refund' }).click();
  await page.getByRole('alertdialog', { name: 'Confirm payment status update' }).getByRole('button', { name: 'Confirm Refunded' }).click();
  await expect.poll(() => Payment.findOne({ paymentId: refunded.paymentId }).then(item => item?.status)).toBe('Refunded');
  await capture(page, 'payments-failed-refunded');
});

test('Invoices: details and PDF action for an existing seeded invoice', async ({ page }) => {
  test.setTimeout(90_000);
  await login(page, 'admin');
  await page.goto(`${appBase}/payments?view=invoices`);
  await expect(page.getByRole('heading', { name: /Payment & Billing/i })).toBeVisible();
  await page.getByRole('textbox', { name: 'Search invoices' }).fill('INV-2026-0005');
  const invoiceRow = page.getByRole('row').filter({ hasText: 'INV-2026-0005' });
  await expect(invoiceRow).toBeVisible();
  await invoiceRow.getByRole('button', { name: 'View INV-2026-0005' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  const download = page.waitForEvent('download');
  await invoiceRow.getByRole('button', { name: 'Download INV-2026-0005' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/i);
});

test('Invoices: create an invoice and reconcile partial and full payments', async ({ page }) => {
  test.setTimeout(120_000);
  const provider = `${runId} Invoice Vendor`;
  await login(page, 'admin');
  await page.goto(`${appBase}/payments?view=invoices`);
  await page.getByRole('button', { name: 'Generate Invoice', exact: true }).click();
  const invoiceDialog = page.getByRole('dialog');
  await invoiceDialog.getByPlaceholder('e.g. Figma Inc.').fill(provider);
  await invoiceDialog.getByPlaceholder('e.g. Product').fill('IT');
  await invoiceDialog.getByPlaceholder('Annual subscription renewal or hardware procurement').fill(`${runId} reconciliation workflow`);
  await invoiceDialog.getByPlaceholder('Item description').fill('Isolated subscription service');
  await invoiceDialog.getByPlaceholder('Qty').fill('1');
  await invoiceDialog.getByPlaceholder('Unit price').fill('100');
  const invoiceResponsePromise = page.waitForResponse(response =>
    response.url().endsWith('/api/payments/invoices') && response.request().method() === 'POST'
  );
  await invoiceDialog.getByRole('button', { name: 'Generate Invoice', exact: true }).click();
  const invoiceResponse = await invoiceResponsePromise;
  expect(invoiceResponse.status()).toBe(201);
  await expect.poll(() => Invoice.collection.findOne({ provider })).toBeTruthy();
  const invoice = await Invoice.collection.findOne({ provider });
  created.invoices.push(invoice.invoiceNumber);
  expect(invoice.outstandingBalance).toBe(100);

  await page.goto(`${appBase}/payments`);
  await page.getByRole('button', { name: 'Create Payment', exact: true }).click();
  const paymentDialog = page.getByRole('dialog');
  await paymentDialog.getByLabel('Linked Invoice (Optional)').selectOption(invoice._id.toString());
  const paymentReference = `${runId}-invoice-payment`;
  created.payments.push(paymentReference);
  await paymentDialog.getByPlaceholder('UTR / NEFT / UPI Ref / Card Authorization ID').fill(paymentReference);
  const paymentResponsePromise = page.waitForResponse(response =>
    response.url().endsWith('/api/payments') && response.request().method() === 'POST'
  );
  await paymentDialog.getByRole('button', { name: 'Save Payment Record' }).click();
  expect((await paymentResponsePromise).status()).toBe(201);
  await expect.poll(() => Payment.collection.findOne({ transactionReference: paymentReference })).toBeTruthy();
  const payment = await Payment.collection.findOne({ transactionReference: paymentReference });
  const paymentRow = page.getByRole('row').filter({ hasText: payment.paymentId });
  await paymentRow.getByTitle('View payment details').click();
  await page.getByRole('button', { name: /Confirm Payment/ }).click();
  await page.getByLabel('Confirmed Amount (INR) *').fill('40');
  await page.getByRole('button', { name: 'Confirm & Record Transaction' }).click();
  await expect.poll(() => Invoice.collection.findOne({ invoiceNumber: invoice.invoiceNumber }).then(item => item?.amountPaid)).toBe(40);
  await expect.poll(() => Invoice.collection.findOne({ invoiceNumber: invoice.invoiceNumber }).then(item => item?.outstandingBalance)).toBe(60);
  await paymentRow.getByTitle('View payment details').click();
  await page.getByRole('button', { name: /Confirm Payment/ }).click();
  await page.getByLabel('Confirmed Amount (INR) *').fill('60');
  await page.getByRole('button', { name: 'Confirm & Record Transaction' }).click();
  await expect.poll(() => Invoice.collection.findOne({ invoiceNumber: invoice.invoiceNumber }).then(item => item?.status)).toBe('Paid');

  await page.goto(`${appBase}/payments?view=invoices`);
  await page.getByRole('textbox', { name: 'Search invoices' }).fill(invoice.invoiceNumber);
  const invoiceRow = page.getByRole('row').filter({ hasText: invoice.invoiceNumber });
  await expect(invoiceRow).toBeVisible();
  const download = page.waitForEvent('download');
  await invoiceRow.getByRole('button', { name: `Download ${invoice.invoiceNumber}` }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/i);
  await capture(page, 'invoice-reconciliation');
});

/* Legacy combined workflows continue below until their individual replacements pass. */
test('Documents: upload, preview, download, replace, versions and review', async ({ page }) => {
  test.setTimeout(120_000);
  const name = `${runId} Document`;
  created.documents.push(name);
  await login(page, 'admin');
  await page.goto(`${appBase}/documents`);
  await page.getByRole('button', { name: 'Upload document', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Upload a document' })).toBeVisible();
  await page.getByLabel('Document name').fill(name);
  const category = page.getByLabel('Category');
  const documentType = page.getByLabel('Document type');
  await expect.poll(() => category.locator('option').count()).toBeGreaterThan(1);
  await expect.poll(() => documentType.locator('option').count()).toBeGreaterThan(1);
  await category.selectOption({ label: 'Contracts' });
  await documentType.selectOption({ label: 'Contract' });
  await page.locator('input[type="file"]').setInputFiles({ name: 'phase162-test.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% isolated test document\n%%EOF') });
  const uploadResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/documents') && response.request().method() === 'POST'
  );
  await page.locator('form').filter({ has: page.getByLabel('Document name') }).locator('button[type="submit"]').click();
  expect((await uploadResponse).status()).toBe(201);
  await expect.poll(() => Document.findOne({ name }).then(Boolean)).toBe(true);
  const card = page.locator('article').filter({ hasText: name });
  await card.getByRole('button', { name: 'View', exact: true }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Activity history' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).last().click();
  expect((await download).suggestedFilename()).toContain('phase162-test');
  await page.locator('input[type="file"]').last().setInputFiles({ name: 'phase162-replacement.txt', mimeType: 'text/plain', buffer: Buffer.from('Replacement version for isolated browser testing.') });
  await expect.poll(() => Document.findOne({ name }).then(item => item?.version)).toBeGreaterThan(1);
  await page.getByRole('button', { name: 'Approve review' }).click();
  await expect.poll(() => Document.findOne({ name }).then(item => item?.reviewStatus)).toBe('Approved');
  await capture(page, 'documents');
});

test('Users: create, assign role and department, deactivate, reactivate and reset password', async ({ page }) => {
  test.setTimeout(120_000);
  const userName = `${runId} User`;
  const userEmail = `${runId.toLowerCase()}@example.invalid`;
  created.users.push(userEmail);
  await login(page, 'admin');
  await page.goto(`${appBase}/users`);
  await page.getByRole('button', { name: 'Add New User' }).click();
  await page.getByPlaceholder('Enter full name').fill(userName);
  await page.getByPlaceholder('name@company.com').fill(userEmail);
  await page.locator('input[type="password"]').last().fill('Phase162!Unique2026');
  const createUserResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/users') && response.request().method() === 'POST'
  );
  await page.getByRole('button', { name: 'Create user' }).click();
  expect((await createUserResponse).status()).toBe(201);
  const userRow = page.getByRole('row').filter({ hasText: userEmail });
  await expect(userRow).toBeVisible({ timeout: 15_000 });
  await userRow.getByTitle('Edit user').click();
  const department = page.getByLabel('Department');
  await department.click();
  const departmentOption=page.getByRole('listbox').getByRole('option',{name:/^IT \[PP-SEED-15\.2\]$/});
  await expect(departmentOption).toBeVisible();
  await departmentOption.click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await userRow.getByTitle('More actions').click();
  await page.getByRole('button', { name: 'Change role' }).click();
  await page.getByLabel('Role').selectOption('Manager');
  acceptConfirmation(page);
  await page.getByRole('button', { name: 'Change role', exact: true }).last().click();
  await expect.poll(() => User.findOne({ email: userEmail }).then(item => item?.role)).toBe('Manager');
  await userRow.getByTitle('More actions').click();
  acceptConfirmation(page);
  await page.getByRole('button', { name: 'Deactivate account' }).click();
  await expect.poll(() => User.findOne({ email: userEmail }).then(item => item?.active)).toBe(false);
  await userRow.getByTitle('More actions').click();
  acceptConfirmation(page);
  await page.getByRole('button', { name: 'Activate account' }).click();
  await expect.poll(() => User.findOne({ email: userEmail }).then(item => item?.active)).toBe(true);
  await userRow.getByTitle('Reset password').click();
  await page.getByPlaceholder('12+ characters, mixed case, number and symbol').fill('Phase162!Reset2026');
  await page.getByRole('button', { name: 'Reset password', exact: true }).last().click();
  await expect(page.getByText(/password.*reset|reset.*password/i)).toBeVisible();
  await capture(page, 'users');
});

test('Audit Logs: search, date filters, event details and CSV export', async ({ page }) => {
  await login(page, 'admin');
  await page.goto(`${appBase}/audit-logs`);
  await page.getByPlaceholder('Search user, action, description or reference').fill('Login');
  await page.getByLabel('Start date').fill('2026-01-01');
  await page.getByLabel('End date').fill('2027-12-31');
  const eventRow = page.getByRole('row').filter({ hasText: 'Login' }).first();
  await expect(eventRow).toBeVisible();
  await eventRow.getByRole('button', { name: 'View event' }).click();
  await expect(page.getByRole('heading', { name: 'Activity details' })).toBeVisible();
  await page.getByRole('button', { name: 'Close details' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.csv$/i);
});

test('Notifications: unread/read filters, mark read, mark all and pagination', async ({ page }) => {
  test.setTimeout(120_000);
  const name = `${runId} Inbox User`;
  const email = `${runId.toLowerCase()}-inbox@example.invalid`;
  const password = 'Phase162!Inbox2026';
  created.users.push(email);
  await login(page, 'admin');
  await page.goto(`${appBase}/users`);
  await page.getByRole('button', { name: 'Add New User' }).click();
  await page.getByPlaceholder('Enter full name').fill(name);
  await page.getByPlaceholder('name@company.com').fill(email);
  await page.locator('input[type="password"]').last().fill(password);
  await page.getByRole('button', { name: 'Create user' }).click();
  await expect(page.getByRole('row').filter({ hasText: email })).toBeVisible();
  const user = await User.findOne({ email }).select('_id').lean();
  const notifications = await Notification.insertMany(Array.from({ length: 25 }, (_, index) => ({
    user: user._id, title: `${runId} Notice ${String(index + 1).padStart(2, '0')}`,
    message: `Isolated notification ${index + 1}`, type: 'info', read: false
  })));
  created.notifications.push(...notifications.map(item => item._id));

  await login(page, { email, password, role: 'Employee' });
  await page.goto(`${appBase}/notifications`);
  await page.getByLabel('Read status').selectOption('unread');
  const categoryFilter = page.getByLabel('Notification category');
  const categoryValue = await categoryFilter.locator('option').nth(1).getAttribute('value');
  if (categoryValue) await categoryFilter.selectOption(categoryValue);
  await page.getByLabel('Sort notifications').selectOption('oldest');
  await page.getByLabel('Search notifications').fill(`${runId} Notice 01`);
  await page.getByRole('button', { name: new RegExp(`${runId} Notice 01`) }).first().click();
  await page.getByRole('button', { name: 'Mark as read' }).click();
  await expect.poll(() => Notification.findOne({ _id: notifications[0]._id }).then(item => item?.read)).toBe(true);
  await page.getByRole('button', { name: 'Close details' }).click();
  await page.getByLabel('Read status').selectOption('all');
  await categoryFilter.selectOption('');
  await page.getByLabel('Search notifications').fill(runId);
  await page.getByRole('button', { name: 'Next page' }).click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect.poll(() => Notification.countDocuments({ _id: { $in: notifications.map(item => item._id) }, read: false })).toBe(0);
  await login(page, 'admin');
  await page.goto(`${appBase}/notifications`);
  const emptyAdminSearch = page.waitForResponse(response => {
    if (!response.url().includes('/api/notifications?') || response.request().method() !== 'GET') return false;
    return new URL(response.url()).searchParams.get('search') === `${runId} Notice 01`;
  });
  await page.getByLabel('Search notifications').fill(`${runId} Notice 01`);
  expect((await emptyAdminSearch).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'No notifications match your search.' })).toBeVisible();
  await capture(page, 'notifications');
});

test('Settings: account information, search, refresh, loading and error states', async ({ page }) => {
  await login(page, 'admin');
  await page.goto(`${appBase}/settings`);
  await page.getByRole('textbox', { name: 'Search settings areas' }).fill('account');
  const accountCard = page.locator('.settings-account-card');
  await expect(accountCard.getByText(account('admin').email, { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Refresh data' }).click();
  await expect(page.getByText('Account verified by PrimePro authentication')).toBeVisible();
  let releaseHealth;
  const heldHealth = new Promise(resolve => { releaseHealth = resolve; });
  await page.route(/\/api\/health$/, async route => {
    await heldHealth;
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok","service":"PrimePro API"}' });
  });
  const healthRequest = page.waitForRequest(request => request.url().endsWith('/api/health') && request.method() === 'GET');
  await page.getByRole('button', { name: 'Refresh data' }).click();
  await healthRequest;
  await expect(page.locator('.settings-loading')).toBeVisible();
  const heldHealthResponse = page.waitForResponse(response => response.url().endsWith('/api/health') && response.request().method() === 'GET');
  releaseHealth();
  expect((await heldHealthResponse).status()).toBe(200);
  await page.unroute(/\/api\/health$/);
  await page.getByRole('textbox', { name: 'Search settings areas' }).fill('system');
  await expect(page.getByText('Operational')).toBeVisible();
  await page.route(/\/api\/health$/, async (interceptedRoute) => {
    await interceptedRoute.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"Test-only unavailable"}' });
  });
  await page.getByRole('button', { name: /System information/ }).click();
  await page.getByRole('button', { name: 'Refresh data' }).click();
  await expect(page.getByRole('heading', { name: 'System information unavailable' })).toBeVisible();
  await page.unroute(/\/api\/health$/);
  await page.getByRole('button', { name: 'Refresh data' }).click();
  await expect(page.getByText('Operational')).toBeVisible();
  await capture(page, 'settings');
});

test('Role permissions: Super Admin, Manager, Employee and Executive Viewer', async ({ page }) => {
  await login(page, 'employee');
  await page.goto(`${appBase}/purchases`);
  await expect(page.getByRole('button', { name: 'New Purchase Request' })).toBeVisible();
  const employeePaymentWrite = await page.evaluate(async base => {
    const token = localStorage.getItem('primepro_token');
    const response = await fetch(`${base}/payments`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}'
    });
    return response.status;
  }, apiBase);
  expect(employeePaymentWrite).toBe(403);

  await login(page, 'manager');
  await page.goto(`${appBase}/approvals`);
  await expect(page.getByRole('heading', { name: /Approval Workflow/i })).toBeVisible();
  const managerUserList = await page.evaluate(async base => {
    const token = localStorage.getItem('primepro_token');
    const response = await fetch(`${base}/users`, { headers: { Authorization: `Bearer ${token}` } });
    return response.status;
  }, apiBase);
  expect(managerUserList).toBe(403);

  await login(page, 'viewer');
  await page.goto(`${appBase}/payments`);
  await expect(page.getByText('Read-only access', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create Payment', exact: true })).toHaveCount(0);
  const viewerPaymentWrite = await page.evaluate(async base => {
    const token = localStorage.getItem('primepro_token');
    const response = await fetch(`${base}/payments`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}'
    });
    return response.status;
  }, apiBase);
  expect(viewerPaymentWrite).toBe(403);

  await login(page, 'admin');
  await page.goto(`${appBase}/payments`);
  await expect(page.getByRole('button', { name: 'Create Payment', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'User Management' })).toBeVisible();
  const activeAdmin = await User.findOne({ email: account('admin').email, role: 'Super Admin', active: true }).select('_id').lean();
  const lastAdminStatus = await page.evaluate(async ({ base, userId }) => {
    const token = localStorage.getItem('primepro_token');
    const response = await fetch(`${base}/users/${userId}/status`, {
      method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ active: false })
    });
    return response.status;
  }, { base: apiBase, userId: activeAdmin._id.toString() });
  expect(lastAdminStatus).toBe(400);
  await expect.poll(() => User.findById(activeAdmin._id).then(user => user?.active)).toBe(true);
});
