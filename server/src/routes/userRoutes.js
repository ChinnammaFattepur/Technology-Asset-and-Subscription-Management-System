import {Router} from 'express';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {listUsers,userSummary,getUser,createUser,createDepartment,updateUser,updateUserRole,updateUserDepartment,updateUserStatus,resetUserPassword,getUserActivity} from '../controllers/userController.js';
import {passwordResetRateLimit} from '../middleware/authRateLimit.js';

const r=Router();r.use(protect,requirePermission('users','manage'));
r.get('/summary',userSummary);r.get('/',listUsers);r.post('/departments',createDepartment);r.post('/',createUser);
r.get('/:id/activity',getUserActivity);r.post('/:id/reset-password',passwordResetRateLimit,resetUserPassword);r.patch('/:id/status',updateUserStatus);r.patch('/:id/role',updateUserRole);r.patch('/:id/department',updateUserDepartment);r.get('/:id',getUser);r.patch('/:id',updateUser);
export default r;
