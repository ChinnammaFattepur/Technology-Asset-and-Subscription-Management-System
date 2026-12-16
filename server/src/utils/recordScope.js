import mongoose from 'mongoose';
import Department from '../models/Department.js';

export async function userDepartmentName(user) {
  const id = user?.department?._id || user?.department;
  if (!id || !mongoose.isValidObjectId(id)) return 'Unassigned';
  const department = await Department.findById(id).select('name').lean();
  return department?.name || 'Unassigned';
}

export function andFilters(...filters) {
  const present = filters.filter(filter => filter && Object.keys(filter).length);
  if (!present.length) return {};
  if (present.length === 1) return present[0];
  return { $and: present };
}

export async function departmentScope(user, field = 'department') {
  if (user?.role !== 'Manager') return {};
  return { [field]: await userDepartmentName(user) };
}

export function roleOwns(user, id) {
  return Boolean(user?._id && id && String(user._id) === String(id?._id || id));
}
