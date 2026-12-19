import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import authRoutes from './routes/authRoutes.js';
import serviceRoutes from './routes/serviceRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import renewalRoutes from './routes/renewalRoutes.js';
import purchaseRoutes from './routes/purchaseRoutes.js';
import approvalRoutes from './routes/approvalRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import providerRoutes from './routes/providerRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import userRoutes from './routes/userRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import { notFound, errorHandler } from './middleware/errors.js';
import { ensureDatabase } from './middleware/ensureDatabase.js';
import { configuredClientOrigins, isAllowedClientOrigin } from './config/cors.js';
import { assertProductionEnvironment } from './config/productionConfig.js';
import mongoose from 'mongoose';
import internalCronRoutes from './routes/internalCronRoutes.js';
import databaseDiagnosticRoutes from './routes/databaseDiagnosticRoutes.js';

assertProductionEnvironment();

const app = express();
app.use(helmet());

const allowedOrigins = configuredClientOrigins();
const corsOptions = {
  origin(origin, callback) { callback(null, !origin || allowedOrigins.has(origin)); },
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
};

// Handle browser preflights before origin rejection, rate limiting, database
// readiness checks, authentication, and API routes.
app.options('*', cors(corsOptions));
app.use(cors(corsOptions));
app.use((req, res, next) => {
  if (!isAllowedClientOrigin(req.get('origin'), allowedOrigins)) return res.status(403).json({ message: 'Origin not allowed.' });
  next();
});

app.use(express.json({ limit: '1mb' }));
morgan.token('safe-url', req => req.path);
app.use(morgan(':method :safe-url :status :response-time ms'));
app.use('/api', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT_MAX) || 500
}));

// Keep health checks useful during a database outage. Every other API request
// waits for MongoDB before reaching a route that may read or write data.
app.get('/api/health', (req, res) => res.json({ status: 'ok', service: 'PrimePro API' }));
export function createReadinessHandler(connection, environment = () => process.env) {
  return async (_req, res) => {
    try {
      const env = environment();
      const expected = env.NODE_ENV === 'test' ? 'primepro_test' : env.NODE_ENV === 'production' || env.VERCEL_ENV === 'preview' ? 'primepro' : null;
      if ((expected && connection.name !== expected) || connection.readyState !== 1) {
        return res.status(503).json({ status: 'not_ready' });
      }
      await connection.db.admin().command({ ping: 1 });
      return res.json({ status: 'ready' });
    } catch {
      return res.status(503).json({ status: 'not_ready' });
    }
  };
}
app.get('/api/ready', ensureDatabase, createReadinessHandler(mongoose.connection));
app.use('/api/internal/cron', internalCronRoutes);
// Diagnostics include connection details; ensure all responses bypass browser and intermediary caches.
app.use('/api/diagnostics', (_req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});
app.use('/api', ensureDatabase);
app.use('/api/diagnostics', databaseDiagnosticRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/renewals', renewalRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/providers', providerRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/users', userRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/notifications', notificationRoutes);
app.use(notFound);
app.use(errorHandler);

export default app;
