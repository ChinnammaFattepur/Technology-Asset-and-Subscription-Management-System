import {Router} from 'express';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {listCategories,categorySummary,createCategory,updateCategory,updateCategoryStatus,deleteCategory} from '../controllers/categoryController.js';
import {auditSuccessfulMutation} from '../utils/audit.js';

const r=Router();
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
r.use(protect,auditSuccessfulMutation('Categories'));
r.get('/summary',asyncRoute(categorySummary));
r.get('/',asyncRoute(listCategories));
r.post('/',requirePermission('categories','create'),asyncRoute(createCategory));
r.patch('/:id/status',requirePermission('categories','edit'),asyncRoute(updateCategoryStatus));
r.patch('/:id',requirePermission('categories','edit'),asyncRoute(updateCategory));
r.delete('/:id',requirePermission('categories','delete'),asyncRoute(deleteCategory));
export default r;
