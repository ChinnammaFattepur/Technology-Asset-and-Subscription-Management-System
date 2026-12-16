import {Router} from 'express';
import {getRenewalSummary,listRenewals,updateRenewal} from '../controllers/renewalController.js';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {auditSuccessfulMutation} from '../utils/audit.js';

const r=Router();
r.use(protect,auditSuccessfulMutation('Renewals'));
r.get('/summary',requirePermission('renewals','view'),getRenewalSummary);
r.get('/',requirePermission('renewals','view'),listRenewals);
r.patch('/:id',requirePermission('renewals','edit'),updateRenewal);

export default r;
