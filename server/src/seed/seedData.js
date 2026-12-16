import {
  BILLING_BLUEPRINTS, CATEGORIES, DEPARTMENTS, DOCUMENT_BLUEPRINTS,
  PROVIDERS, PURCHASE_BLUEPRINTS, SEED_NAMESPACE, SERVICE_BLUEPRINTS, USERS
} from './seedConfig.js';

const addDays = (base, days) => {
  const value = new Date(base);
  value.setDate(value.getDate() + days);
  value.setHours(12, 0, 0, 0);
  return value;
};

export function buildSeedData(now = new Date()) {
  const today = new Date(now);
  today.setHours(12, 0, 0, 0);
  const departments = DEPARTMENTS.map((item, index) => ({
    ...item,
    code: `P152-${item.code}`,
    budget: [850000, 520000, 390000, 760000, 280000, 340000][index]
  }));
  const services = SERVICE_BLUEPRINTS.map((item, index) => ({
    ...item,
    provider: PROVIDERS[item.providerIndex].name,
    category: CATEGORIES[item.categoryIndex].name,
    department: departments[item.departmentIndex].name,
    startDate: addDays(today, -365 + index * 7),
    renewalDate: addDays(today, item.renewalOffsetDays),
    notes: `${SEED_NAMESPACE} test dataset fixture ${index + 1}`
  }));
  return {
    departments,
    users: USERS,
    providers: PROVIDERS,
    categories: CATEGORIES,
    services,
    purchases: PURCHASE_BLUEPRINTS.map((item, index) => ({
      ...item,
      provider: PROVIDERS[item.providerIndex].name,
      category: CATEGORIES[item.categoryIndex].name,
      department: departments.find(department => department.label === item.departmentLabel)?.name || departments[1].name,
      expectedPurchaseDate: addDays(today, 14 + index).toISOString().slice(0, 10),
      businessJustification: `${SEED_NAMESPACE} realistic procurement scenario ${index + 1}.`
    })),
    billing: BILLING_BLUEPRINTS.map(item => ({
      ...item,
      provider: PROVIDERS[item.providerIndex].name,
      department: departments[item.departmentIndex].name,
      service: services[item.serviceIndex]
    })),
    documents: DOCUMENT_BLUEPRINTS.map(item => ({
      ...item,
      provider: PROVIDERS[item.providerIndex].name,
      department: departments[item.departmentIndex].name,
      service: services[item.serviceIndex],
      issueDate: addDays(today, -120),
      expiryDate: addDays(today, item.expiryOffsetDays)
    }))
  };
}
