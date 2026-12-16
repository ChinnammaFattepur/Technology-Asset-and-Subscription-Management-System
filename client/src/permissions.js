import permissionConfig from '../../shared/permissions.json';

export const ROLES = permissionConfig.roles;
export const hasPermission = (role, resource, action) =>
  Boolean(permissionConfig.permissions[role]?.[resource]?.includes(action));
export const can = (user, resource, action) => hasPermission(user?.role, resource, action);
