import { Router } from 'express';
import { databaseDiagnostic } from '../controllers/databaseDiagnosticController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const router = Router();
router.get('/database', protect, allowRoles('Super Admin'), databaseDiagnostic);

export default router;
