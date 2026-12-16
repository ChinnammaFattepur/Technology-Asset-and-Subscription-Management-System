import {Router} from 'express';
import {
  confirmPayment,
  createInvoice,
  createPayment,
  exportPaymentsCsv,
  getInvoiceById,
  getPaymentById,
  getPaymentLookups,
  getPaymentSummary,
  listInvoices,
  listPaymentHistory,
  listPayments,
  updateInvoice,
  updatePaymentStatus
} from '../controllers/paymentController.js';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {auditSuccessfulMutation} from '../utils/audit.js';

const r=Router();
r.use(protect,auditSuccessfulMutation('Payments & Billing'));

r.get('/summary',requirePermission('payments','view'),getPaymentSummary);
r.get('/lookups',requirePermission('payments','view'),getPaymentLookups);
r.get('/export',requirePermission('payments','export'),exportPaymentsCsv);
r.get('/history',requirePermission('payments','view'),listPaymentHistory);

r.get('/invoices',requirePermission('payments','view'),listInvoices);
r.get('/invoices/:id',requirePermission('payments','view'),getInvoiceById);
r.post('/invoices',requirePermission('payments','create'),createInvoice);
r.patch('/invoices/:id',requirePermission('payments','edit'),updateInvoice);

r.get('/',requirePermission('payments','view'),listPayments);
r.get('/:id',requirePermission('payments','view'),getPaymentById);
r.post('/',requirePermission('payments','create'),createPayment);
r.post('/:id/confirm',requirePermission('payments','edit'),confirmPayment);
r.post('/:id/status',requirePermission('payments','edit'),updatePaymentStatus);

export default r;
