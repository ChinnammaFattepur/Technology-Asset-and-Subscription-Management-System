import permissions from '../../../shared/permissions.json' with { type: 'json' };
import {writeAudit} from '../utils/audit.js';

export const rolePermissions = permissions.permissions;
export const hasPermission = (role, resource, action) =>
  Boolean(rolePermissions[role]?.[resource]?.includes(action));

export function requirePermission(resource, action) {
  return (req, res, next) => {
    if (hasPermission(req.user?.role, resource, action)) return next();
    void writeAudit({req,action:'Unauthorized Access',module:'Authentication',description:'A role-restricted operation was blocked.',result:'Blocked',severity:'Warning',metadata:{method:req.method,path:req.originalUrl?.split('?')[0]||req.baseUrl||''}});
    return res.status(403).json({ message: 'You do not have permission to perform this action' });
  };
}
