import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { describe, it } from 'node:test';
import clientManifest from '../../client/package.json' with { type: 'json' };
import clientLock from '../../client/package-lock.json' with { type: 'json' };
import authRoutes from '../src/routes/authRoutes.js';
import userRoutes from '../src/routes/userRoutes.js';
import {
  createAuthRateLimiter,
  loginRateLimit,
  passwordResetRateLimit,
  registrationRateLimit
} from '../src/middleware/authRateLimit.js';
import { errorHandler } from '../src/middleware/errors.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function response(initialStatus = 200) {
  return {
    statusCode: initialStatus,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

async function withLocalApp(app, run) {
  const server = createServer(app);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

describe('offline security regressions', () => {
  it('does not prefill a password in the login page', () => {
    const loginSource = fs.readFileSync(path.join(projectRoot, 'client/src/pages/Login.jsx'), 'utf8');
    assert.match(loginSource, /const \[password,setPassword\]=useState\(''\)/);
    assert.doesNotMatch(loginSource, /const \[password,setPassword\]=useState\(import\.meta\.env\.MODE/);
  });

  it('declares Recharts consistently in the client manifest and lockfile', () => {
    assert.equal(clientManifest.dependencies.recharts, clientLock.packages[''].dependencies.recharts);
    assert.ok(clientManifest.dependencies.recharts);
  });

  it('keeps production 5xx responses generic and redacts server diagnostics', () => {
    const previousMode = process.env.NODE_ENV;
    const originalError = console.error;
    const logged = [];
    process.env.NODE_ENV = 'production';
    console.error = (...args) => logged.push(args);
    try {
      const res = response();
      const error = new Error('Failed mongodb://db.example.test/primepro_test; token=fixture-token');
      errorHandler(error, {}, res, () => {});

      assert.equal(res.statusCode, 500);
      assert.deepEqual(res.body, { message: 'Internal server error' });
      assert.equal(JSON.stringify(res.body).includes('db.example.test'), false);
      assert.equal(JSON.stringify(res.body).includes('stack'), false);
      assert.equal(logged.length, 1);
      assert.equal(JSON.stringify(logged).includes('db.example.test'), false);
      assert.equal(JSON.stringify(logged).includes('fixture-token'), false);
      assert.equal(JSON.stringify(logged).includes('[REDACTED_MONGODB_URI]'), true);
    } finally {
      console.error = originalError;
      if (previousMode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousMode;
    }
  });

  it('preserves controlled client errors while suppressing production stacks', () => {
    const previousMode = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const res = response(400);
      errorHandler(new Error('Enter a valid email address.'), {}, res, () => {});
      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.body, { message: 'Enter a valid email address.' });
      assert.equal(JSON.stringify(res.body).includes('stack'), false);
    } finally {
      if (previousMode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousMode;
    }
  });

  it('does not let route-level catch handlers return 5xx exception messages directly', () => {
    const files = [
      'server/src/controllers/auditController.js',
      'server/src/controllers/categoryController.js',
      'server/src/controllers/notificationController.js',
      'server/src/controllers/providerController.js',
      'server/src/controllers/reportsController.js',
      'server/src/controllers/userController.js',
      'server/src/routes/documentRoutes.js'
    ];
    for (const file of files) {
      const source = fs.readFileSync(path.join(projectRoot, file), 'utf8');
      assert.doesNotMatch(source, /if\((?:error|e)\.status\)return res\.status\(/, file);
    }
  });

  it('routes login, registration and administrative password resets through separate limiters', () => {
    const handlersFor = (router, routePath) => {
      const layer = router.stack.find(item => item.route?.path === routePath);
      assert.ok(layer, `route ${routePath} exists`);
      return layer.route.stack.map(item => item.handle);
    };

    assert.ok(handlersFor(authRoutes, '/login').includes(loginRateLimit));
    assert.ok(handlersFor(authRoutes, '/register').includes(registrationRateLimit));
    assert.ok(handlersFor(userRoutes, '/:id/reset-password').includes(passwordResetRateLimit));
  });

  it('returns a consistent safe 429 after the configured test threshold', async () => {
    const app = express();
    app.post('/login', createAuthRateLimiter({ windowMs: 60_000, max: 2, skipSuccessfulRequests: false }), (req, res) => {
      res.status(401).json({ message: 'Invalid email or password' });
    });

    await withLocalApp(app, async baseUrl => {
      const attempt = () => fetch(`${baseUrl}/login`, { method: 'POST' });
      assert.equal((await attempt()).status, 401);
      assert.equal((await attempt()).status, 401);
      const limited = await attempt();
      assert.equal(limited.status, 429);
      assert.deepEqual(await limited.json(), { message: 'Too many authentication attempts. Please try again later.' });
      assert.ok(limited.headers.get('ratelimit-limit'));
    });
  });

  it('does not count a successful login against the failure threshold', async () => {
    const app = express();
    app.post('/login', createAuthRateLimiter({ windowMs: 60_000, max: 1, skipSuccessfulRequests: true }), (req, res) => {
      res.status(req.query.success === 'true' ? 200 : 401).json({ message: 'result' });
    });

    await withLocalApp(app, async baseUrl => {
      assert.equal((await fetch(`${baseUrl}/login?success=true`, { method: 'POST' })).status, 200);
      assert.equal((await fetch(`${baseUrl}/login`, { method: 'POST' })).status, 401);
      assert.equal((await fetch(`${baseUrl}/login`, { method: 'POST' })).status, 429);
    });
  });
});
