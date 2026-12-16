import {Router} from 'express';
import {protect} from '../middleware/auth.js';
import {requirePermission} from '../config/permissions.js';
import {listNotifications,notificationSummary,markNotificationRead,markAllNotificationsRead} from '../controllers/notificationController.js';

const r=Router();r.use(protect);
r.get('/summary',requirePermission('notifications','view'),notificationSummary);
r.patch('/read-all',requirePermission('notifications','read'),markAllNotificationsRead);
r.get('/',requirePermission('notifications','view'),listNotifications);
r.patch('/:id/read',requirePermission('notifications','read'),markNotificationRead);
export default r;
