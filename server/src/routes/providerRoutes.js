import {Router} from 'express';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {listProviders,providerSummary,getProvider,createProvider,updateProvider,updateProviderStatus,deleteProvider} from '../controllers/providerController.js';
import {auditSuccessfulMutation} from '../utils/audit.js';

const r=Router();
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
r.use(protect,auditSuccessfulMutation('Providers'));
r.get('/summary',asyncRoute(providerSummary));
r.get('/',asyncRoute(listProviders));
r.get('/:id',asyncRoute(getProvider));
r.post('/',requirePermission('providers','create'),asyncRoute(createProvider));
r.patch('/:id/status',requirePermission('providers','edit'),asyncRoute(updateProviderStatus));
r.patch('/:id',requirePermission('providers','edit'),asyncRoute(updateProvider));
r.delete('/:id',requirePermission('providers','delete'),asyncRoute(deleteProvider));
export default r;
