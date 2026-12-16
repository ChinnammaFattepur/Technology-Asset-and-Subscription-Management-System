import {Router} from 'express';
import {
  approveRequest,
  getApprovalDetail,
  getApprovalSummary,
  getConfig,
  listApprovals,
  rejectRequest,
  requestChanges,
  resubmitRequest,
  updateConfig
} from '../controllers/approvalController.js';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {auditSuccessfulMutation} from '../utils/audit.js';

const r=Router();
r.use(protect,auditSuccessfulMutation('Approval Workflow'));
r.get('/summary',requirePermission('approvals','view'),getApprovalSummary);
r.get('/config',requirePermission('approvals','view'),getConfig);
r.put('/config',requirePermission('settings','manage'),updateConfig);
r.get('/',requirePermission('approvals','view'),listApprovals);
r.get('/:id',requirePermission('approvals','view'),getApprovalDetail);
r.post('/:id/approve',requirePermission('approvals','approve'),approveRequest);
r.post('/:id/reject',requirePermission('approvals','reject'),rejectRequest);
r.post('/:id/request-changes',requirePermission('approvals','approve'),requestChanges);
r.post('/:id/resubmit',requirePermission('purchases','edit'),resubmitRequest);

export default r;
