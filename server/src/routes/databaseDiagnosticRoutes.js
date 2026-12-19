import { Router } from 'express';
import { databaseDiagnostic, databaseTopology } from '../controllers/databaseDiagnosticController.js';
import { protect, allowRoles } from '../middleware/auth.js';

const router = Router();
router.get('/database', protect, allowRoles('Super Admin'), databaseDiagnostic);
router.get('/topology', protect, allowRoles('Super Admin'), databaseTopology);

export default router;
