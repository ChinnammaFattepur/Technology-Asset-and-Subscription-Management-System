export const SEED_NAMESPACE = '[PP-SEED-15.2]';
export const SEED_EMAIL_DOMAIN = 'primepro-test.invalid';

// Passwords come only from server/.env.test and are never logged.
export function getSeedTestPassword() {
  const password = process.env.TEST_SEED_PASSWORD;
  if (!password || password.length < 16) {
    throw new Error('TEST_SEED_PASSWORD must be configured in server/.env.test and contain at least 16 characters.');
  }
  return password;
}

export const DEPARTMENTS = [
  ['IT', 'IT'], ['Finance', 'FIN'], ['Human Resources', 'HR'],
  ['Operations', 'OPS'], ['Administration', 'ADM'], ['Marketing', 'MKT']
].map(([label, code]) => ({ label, code, name: `${label} ${SEED_NAMESPACE}` }));

export const USERS = [
  { key: 'admin', name: 'Avery Morgan', role: 'Super Admin', department: 'IT' },
  { key: 'manager', name: 'Jordan Lee', role: 'Manager', department: 'Finance' },
  { key: 'manager_ops', name: 'Morgan Reyes', role: 'Manager', department: 'Operations' },
  { key: 'employee', name: 'Taylor Chen', role: 'Employee', department: 'Finance' },
  { key: 'employee_peer', name: 'Casey Park', role: 'Employee', department: 'Finance' },
  { key: 'employee_ops', name: 'Sam Rivera', role: 'Employee', department: 'Operations' },
  { key: 'viewer', name: 'Riley Patel', role: 'MD / Executive Viewer', department: 'Administration' }
].map(user => ({ ...user, email: `qa.${user.key}@${SEED_EMAIL_DOMAIN}` }));

export const PROVIDERS = [
  'Microsoft', 'Amazon Web Services', 'Google Cloud', 'Atlassian', 'Adobe',
  'Zoom', 'Cisco', 'CrowdStrike', 'JetBrains', 'Lenovo'
].map((label, index) => ({
  label,
  name: `${label} ${SEED_NAMESPACE}`,
  email: `vendor${index + 1}@vendors.${SEED_EMAIL_DOMAIN}`,
  website: `https://vendor${index + 1}.example.invalid`
}));

export const CATEGORIES = [
  'Cloud Infrastructure', 'Software Licenses', 'Security', 'Productivity', 'Communication',
  'Hardware', 'Development Tools', 'Data & Analytics', 'Networking', 'Support Services'
].map((label, index) => ({
  label,
  name: `${label} ${SEED_NAMESPACE}`,
  normalizedName: `${label} ${SEED_NAMESPACE}`.trim().toLocaleLowerCase('en'),
  icon: ['Cloud', 'Layers', 'ShieldCheck', 'BriefcaseBusiness', 'Network', 'Laptop', 'Code', 'Database', 'Globe', 'Server'][index]
}));

export const SERVICE_BLUEPRINTS = [
  ['Microsoft 365 Business Premium', 0, 3, 22, 'Yearly', 'Active', 0],
  ['AWS Production Hosting', 1, 0, 1850, 'Monthly', 'Active', 1],
  ['Google Workspace Enterprise', 2, 3, 960, 'Yearly', 'Active', 2],
  ['Atlassian Jira Cloud', 3, 6, 420, 'Monthly', 'Active', 3],
  ['Adobe Creative Cloud Teams', 4, 1, 780, 'Yearly', 'Active', 4],
  ['Zoom Workplace Business', 5, 4, 540, 'Yearly', 'Active', 5],
  ['Cisco Meraki Network', 6, 8, 1250, 'Quarterly', 'Active', 0],
  ['CrowdStrike Endpoint Protection', 7, 2, 2100, 'Yearly', 'Upcoming', 1],
  ['JetBrains All Products Pack', 8, 6, 890, 'Yearly', 'Upcoming', 2],
  ['Lenovo ThinkPad Fleet Support', 9, 5, 1500, 'Yearly', 'Expired', 3],
  ['Legacy VPN Gateway Support', 6, 8, 310, 'Yearly', 'Expired', 4],
  ['Adobe Stock Teams', 4, 3, 250, 'Monthly', 'Cancelled', 5]
].map(([label, providerIndex, categoryIndex, amount, billingCycle, status, departmentIndex], index) => ({
  label,
  name: `${SEED_NAMESPACE} ${label}`,
  providerIndex,
  categoryIndex,
  amount,
  billingCycle,
  status,
  departmentIndex,
  ownerKey: ['admin', 'manager', 'employee', 'viewer'][index % 4],
  renewalOffsetDays: status === 'Expired' ? -25 - index : status === 'Upcoming' ? 12 + index : 95 + index * 7
}));

export const PURCHASE_BLUEPRINTS = [
  { state: 'Draft', amount: 4200 },
  { state: 'Pending Approval', amount: 18000 },
  { state: 'Approved', amount: 7600 },
  { state: 'Approved', amount: 62000, priority: 'Urgent' },
  { state: 'Rejected', amount: 24000 },
  { state: 'Changes Requested', amount: 9600 },
  { state: 'Resubmitted', amount: 14500 },
  { state: 'Completed', amount: 32000 },
  { state: 'Pending Approval', amount: 8100 },
  { state: 'Pending Approval', amount: 11500 },
  { state: 'Pending Approval', amount: 13400, departmentLabel: 'Finance', requesterKey: 'employee_peer', managerKey: 'manager' },
  { state: 'Pending Approval', amount: 15700, departmentLabel: 'Operations', requesterKey: 'employee_ops', managerKey: 'manager_ops' }
].map((item, index) => ({
  ...item,
  title: `${SEED_NAMESPACE} Purchase ${String(index + 1).padStart(2, '0')}`,
  providerIndex: index % PROVIDERS.length,
  categoryIndex: index % CATEGORIES.length,
  departmentIndex: index % DEPARTMENTS.length,
  departmentLabel: item.departmentLabel || 'Finance',
  requesterKey: item.requesterKey || 'employee',
  managerKey: item.managerKey || 'manager',
  quantity: index % 3 + 1,
  itemName: ['Cloud compute credits', 'Endpoint protection seats', 'Engineering laptops', 'Productivity licenses'][index % 4],
  priority: item.priority || ['Low', 'Medium', 'High'][index % 3]
}));

export const BILLING_BLUEPRINTS = Array.from({ length: 11 }, (_, index) => ({
  index,
  label: `${SEED_NAMESPACE} Billing ${String(index + 1).padStart(2, '0')}`,
  providerIndex: index % PROVIDERS.length,
  departmentIndex: index % DEPARTMENTS.length,
  serviceIndex: index % SERVICE_BLUEPRINTS.length,
  amount: 1000 + index * 250,
  state: index < 4 ? 'Paid' : index < 7 ? 'Partially Paid' : index < 9 ? 'Pending' : index === 9 ? 'Failed' : 'Overdue'
}));

export const DOCUMENT_BLUEPRINTS = Array.from({ length: 10 }, (_, index) => ({
  index,
  name: `${SEED_NAMESPACE} Compliance Document ${String(index + 1).padStart(2, '0')}`,
  providerIndex: index % PROVIDERS.length,
  departmentIndex: index % DEPARTMENTS.length,
  serviceIndex: index % SERVICE_BLUEPRINTS.length,
  category: ['Contracts', 'Subscription Agreements', 'Compliance Certificates', 'Software Licenses', 'Provider Documents'][index % 5],
  documentType: ['Contract', 'SLA', 'Compliance Certificate', 'License', 'Audit Report'][index % 5],
  expiryOffsetDays: index < 2 ? -12 - index : index < 5 ? 14 + index : 150 + index
}));
