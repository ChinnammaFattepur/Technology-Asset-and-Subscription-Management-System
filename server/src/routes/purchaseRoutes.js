import {Router} from 'express';
import {
  cancelPurchase,
  createPurchase,
  deletePurchase,
  fulfillPurchase,
  getPurchaseById,
  getPurchaseSummary,
  listPurchases,
  submitPurchase,
  updatePurchase
} from '../controllers/purchaseController.js';
import {protect} from '../middleware/auth.js';
import {hasPermission,requirePermission} from '../config/permissions.js';
import {auditSuccessfulMutation,writeAudit} from '../utils/audit.js';

const r=Router();
const requireDraftDeletePermission=(req,res,next)=>{
  const role=req.user?.role;
  if(hasPermission(role,'purchases','delete')||hasPermission(role,'purchases','edit')) return next();
  void writeAudit({req,action:'Unauthorized Access',module:'Authentication',description:'A role-restricted operation was blocked.',result:'Blocked',severity:'Warning',metadata:{method:req.method,path:req.originalUrl?.split('?')[0]||req.baseUrl||''}});
  return res.status(403).json({message:'You do not have permission to perform this action'});
};
r.use(protect,auditSuccessfulMutation('Purchases'));
r.get('/summary',requirePermission('purchases','view'),getPurchaseSummary);
r.get('/',requirePermission('purchases','view'),listPurchases);
r.get('/:id',requirePermission('purchases','view'),getPurchaseById);
r.post('/',requirePermission('purchases','create'),createPurchase);
r.patch('/:id',requirePermission('purchases','edit'),updatePurchase);
r.delete('/:id',requireDraftDeletePermission,deletePurchase);
r.post('/:id/submit',requirePermission('purchases','edit'),submitPurchase);
r.post('/:id/cancel',requirePermission('purchases','edit'),cancelPurchase);
r.post('/:id/fulfill',requirePermission('purchases','manage'),fulfillPurchase);

export default r;
