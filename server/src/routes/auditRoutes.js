import {Router} from 'express';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {auditSuccessfulMutation} from '../utils/audit.js';
import {listAuditLogs,auditSummary,activityTrend,activityDistribution,securityEvents,getAuditLog,exportAuditLogs,auditUsers} from '../controllers/auditController.js';

const r=Router();r.use(protect,requirePermission('audit','view'),auditSuccessfulMutation('Audit Logs'));
r.get('/summary',auditSummary);r.get('/activity-trend',activityTrend);r.get('/activity-distribution',activityDistribution);r.get('/security-events',securityEvents);r.get('/users',auditUsers);r.get('/export',exportAuditLogs);r.get('/',listAuditLogs);r.get('/:id',getAuditLog);
export default r;
