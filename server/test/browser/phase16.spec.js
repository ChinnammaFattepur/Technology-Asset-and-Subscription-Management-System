import { test, expect } from '@playwright/test';
import dotenv from 'dotenv';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSeedTestPassword, USERS } from '../../src/seed/seedConfig.js';

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.env.test'), quiet: true });

const here = path.dirname(fileURLToPath(import.meta.url));
const screenshots = path.resolve(process.env.PHASE16_EVIDENCE_DIR || path.resolve(here, '../../test-results/phase16/screenshots'));
const evidence = [];
const apiBase = process.env.PRIMEPRO_TEST_API_BASE || 'http://127.0.0.1:5001/api';
const account = key => USERS.find(user => user.key === key);
const moduleRoutes = [
  ['Good Morning', '/dashboard'], ['Services & Subscriptions', '/services'], ['Renewals Management', '/renewals'],
  ['Purchase Management', '/purchases'], ['Approval Workflow', '/approvals'], ['Payment & Billing', '/payments'],
  ['Documents & Compliance', '/documents'], ['Reports & Analytics', '/reports'], ['Providers & Categories', '/providers'],
  ['User Management', '/users'], ['Audit Logs & Activity Monitoring', '/audit-logs'],
  ['Notifications', '/notifications'], ['Settings', '/settings']
];

function watchBrowser(page, label) {
  const record = { label, consoleErrors: [], pageErrors: [], failedRequests: [], httpErrors: [], serverErrors: [] };
  page.on('console', message => { if (message.type() === 'error') record.consoleErrors.push(message.text()); });
  page.on('pageerror', error => record.pageErrors.push(error.message));
  page.on('requestfailed', request => record.failedRequests.push(`${request.method()} ${request.url()} :: ${request.failure()?.errorText || 'failed'}`));
  page.on('response', response => {
    if (response.status() >= 400) record.httpErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    if (response.status() >= 500) record.serverErrors.push(`${response.status()} ${response.url()}`);
  });
  evidence.push(record);
  return record;
}

async function login(page, user) {
  await page.goto('/login');
  await page.getByLabel('Email Address').fill(user.email);
  await page.locator('input[type="password"]').fill(getSeedTestPassword());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard(?:\/.*)?$/, { timeout: 15_000 });
  await expect(page.getByRole('button', { name: new RegExp(user.role) })).toBeVisible();
}

async function saveScreenshot(page, name) {
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: path.join(screenshots, `${name}.png`), fullPage: true });
}

test.afterAll(async () => {
  await mkdir(screenshots, { recursive: true });
  await writeFile(path.join(screenshots, 'browser-evidence.json'), JSON.stringify(evidence, null, 2));
});

test('notification badge and report and role submenu links show their intended views', async ({ page }) => {
  await login(page, account('admin'));
  const token = await page.evaluate(() => localStorage.getItem('primepro_token'));
  const summary = await page.request.get(`${apiBase}/notifications/summary`, { headers: { Authorization: `Bearer ${token}` } });
  expect(summary.ok()).toBeTruthy();
  const { unread } = await summary.json();
  await expect(page.getByRole('button', { name: `Notifications (${unread} unread)` })).toBeVisible();

  await page.getByRole('button', { name: 'Toggle Reports & Analytics submenu' }).click();
  await page.getByRole('button', { name: 'Usage Reports' }).click();
  await expect(page).toHaveURL(/\/dashboard\/reports\?section=services$/);
  await expect(page.getByRole('button', { name: 'Services', exact: true })).toHaveClass(/active/);

  await page.getByRole('button', { name: 'Toggle User Management submenu' }).click();
  await page.getByRole('button', { name: 'Roles & Access' }).click();
  await expect(page).toHaveURL(/\/dashboard\/users\?view=roles$/);
  await expect(page.locator('#users-role-overview')).toBeInViewport();
});

test('authentication, invalid credentials, protected navigation, and session persistence', async ({ page }) => {
  watchBrowser(page, 'authentication');
  await page.goto('/services');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email Address').fill('invalid@primepro-test.invalid');
  await page.locator('input[type="password"]').fill('incorrect-browser-test-password');
  const failedLogin = page.waitForResponse(response => response.url().includes('/auth/login') && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Sign in' }).click();
  expect((await failedLogin).status()).toBe(401);
  await expect(page.getByRole('alert')).toBeVisible();
  await login(page, account('admin'));
  await expect(page.getByRole('heading').first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /Super Admin/ })).toBeVisible();
  await page.getByRole('button', { name: /Super Admin/ }).click();
  await page.getByRole('menuitem', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/audit-logs');
  await expect(page).toHaveURL(/\/login$/);
});

test('all four roles can authenticate and open each module without a blank page', async ({ page }) => {
  test.setTimeout(180_000);
  const record = watchBrowser(page, 'role-module-coverage');
  for (const key of ['admin', 'manager', 'employee', 'viewer']) {
    const user = account(key);
    await login(page, user);
    await expect(page.locator('aside[aria-label="Primary Navigation"]')).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(user.role) })).toBeVisible();
    const visibleUserManagement = await page.getByRole('link', { name: 'User Management' }).count();
    const visibleAudit = await page.getByRole('link', { name: 'Audit Logs' }).count();
    expect(visibleUserManagement > 0).toBe(key === 'admin');
    expect(visibleAudit > 0).toBe(['admin', 'viewer'].includes(key));
    for (const [heading, route] of moduleRoutes) {
      await page.goto(route);
      await expect(page.locator('main').first()).toBeVisible();
      if (route === '/users' && key !== 'admin') {
        await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
      } else if (route === '/audit-logs' && ['manager', 'employee'].includes(key)) {
        await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
      } else {
        await expect(page.getByRole('heading', { name: new RegExp(heading, 'i') }).first()).toBeVisible({ timeout: route === '/reports' ? 60_000 : 15_000 });
      }
      if (key === 'admin') await saveScreenshot(page, `admin-${route === '/dashboard' ? 'dashboard' : route.slice(1)}`);
    }
    if (key === 'admin') {
      const quickSearch = page.getByRole('textbox', { name: 'Search services, providers, invoices' });
      await quickSearch.fill('AWS');
      await quickSearch.press('Enter');
      await expect(page).toHaveURL(/\/services\?search=AWS/);
      await expect(page.getByRole('heading', { name: /Services & Subscriptions/i })).toBeVisible();
      await page.goto('/settings');
      await page.getByRole('textbox', { name: 'Search settings areas' }).fill('system');
      await expect(page.getByRole('heading', { name: 'System information' })).toBeVisible();
      await page.getByRole('button', { name: 'Refresh data' }).click();
      await expect(page.getByText('Operational')).toBeVisible();
    }
    await page.evaluate(() => { localStorage.removeItem('primepro_token'); localStorage.removeItem('primepro_user'); });
  }
  expect(record.serverErrors, 'Unexpected server errors during module traversal').toEqual([]);
  expect(record.httpErrors.filter(error => error.startsWith('429 ')), 'API rate limiting during module traversal').toEqual([]);
});

test('role-specific API denials are observed on restricted user and audit modules', async ({ page }) => {
  const record = watchBrowser(page, 'role-permissions');
  for (const key of ['manager', 'employee', 'viewer']) {
    const user = account(key);
    await login(page, user);
    await page.goto('/users');
    await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
    await page.goto('/audit-logs');
    const token = await page.evaluate(() => localStorage.getItem('primepro_token'));
    const authorization = { Authorization: `Bearer ${token}` };
    const userResponse = await page.request.get(`${apiBase}/users`, { headers: authorization });
    expect(userResponse.status(), `${user.role} user API restriction`).toBe(403);
    if (key === 'viewer') {
      await expect(page.getByRole('heading', { name: /Audit Logs & Activity Monitoring/i })).toBeVisible();
      const auditResponse = await page.request.get(`${apiBase}/audit-logs`, { headers: authorization });
      expect(auditResponse.ok(), 'Executive Viewer audit read access').toBeTruthy();
    } else {
      await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
      const auditResponse = await page.request.get(`${apiBase}/audit-logs`, { headers: authorization });
      expect(auditResponse.status(), `${user.role} audit API restriction`).toBe(403);
    }
    await page.evaluate(() => { localStorage.removeItem('primepro_token'); localStorage.removeItem('primepro_user'); });
    await page.reload();
    await expect(page).toHaveURL(/\/login$/);
  }
  expect(record.pageErrors).toEqual([]);
});

test('desktop, laptop, tablet, and mobile viewports keep navigation and dashboard usable', async ({ page }) => {
  watchBrowser(page, 'viewport-smoke');
  await login(page, account('admin'));
  const sizes = [['desktop', 1920, 1080], ['laptop', 1366, 768], ['tablet', 768, 1024], ['mobile', 390, 844]];
  for (const [name, width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto('/dashboard');
    await expect(page.getByRole('heading').first()).toBeVisible();
    await expect(page.locator('main').first()).toBeVisible();
    if (width <= 850) {
      await page.getByRole('button', { name: /Open navigation|Close navigation/ }).click();
      await expect(page.locator('aside[aria-label="Primary Navigation"]')).toBeVisible();
      await page.locator('aside[aria-label="Primary Navigation"]').getByRole('button', { name: 'Close navigation' }).click();
    }
    await saveScreenshot(page, `viewport-${name}`);
  }
});
