export const PLAN_PAGES = [
  'Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Performance', 'Announcements',
  'Companies', 'Designations', 'Holidays', 'Biometric Devices', 'Inventory', 'Reports',
  'Users & Access', 'Activity Log',
] as const;
export type PlanPage = (typeof PLAN_PAGES)[number];

export const SUBSCRIPTION_STATUSES = ['active', 'trial', 'past_due', 'suspended', 'cancelled', 'expired'] as const;
export type SubscriptionStatus = (typeof SUBSCRIPTION_STATUSES)[number];

export const BILLING_PERIODS = ['monthly', 'quarterly', 'annual'] as const;
export type BillingPeriod = (typeof BILLING_PERIODS)[number];

export const PAYMENT_STATUSES = ['paid', 'pending', 'failed', 'refunded'] as const;
export const PAYMENT_METHODS = ['bank_transfer', 'card', 'stripe', 'jazzcash', 'easypaisa', 'manual'] as const;

export const PLAN_MODULES: { key: PlanPage; label: string; group: 'Core HR' | 'Payroll & Growth' | 'Setup & Hardware' }[] = [
  { key: 'Overview', label: 'Dashboard Overview', group: 'Core HR' },
  { key: 'Employees', label: 'Employees & Profiles', group: 'Core HR' },
  { key: 'Attendance', label: 'Attendance & Shifts', group: 'Core HR' },
  { key: 'Leave', label: 'Leave Management', group: 'Core HR' },
  { key: 'Payroll', label: 'Payroll & Deductions', group: 'Payroll & Growth' },
  { key: 'Performance', label: 'Performance & KPIs', group: 'Payroll & Growth' },
  { key: 'Announcements', label: 'Announcements & Emails', group: 'Payroll & Growth' },
  { key: 'Reports', label: 'Advanced Reporting (EOD & Analytics)', group: 'Payroll & Growth' },
  { key: 'Companies', label: 'Company Settings', group: 'Setup & Hardware' },
  { key: 'Designations', label: 'Designations & Roles', group: 'Setup & Hardware' },
  { key: 'Holidays', label: 'Holiday Calendar', group: 'Setup & Hardware' },
  { key: 'Biometric Devices', label: 'Biometric Devices', group: 'Setup & Hardware' },
  { key: 'Inventory', label: 'Inventory & Assets', group: 'Setup & Hardware' },
  { key: 'Users & Access', label: 'Custom Roles & Access Control', group: 'Setup & Hardware' },
  { key: 'Activity Log', label: 'Activity Audit Log', group: 'Setup & Hardware' },
];

export type CompanyEntitlement = {
  companyId: number;
  hasSubscription: boolean;
  subscriptionId: number | null;
  planId: number | null;
  planCode: string | null;
  planName: string | null;
  status: SubscriptionStatus | 'none';
  billingPeriod: BillingPeriod | null;
  price: number;
  currency: string;
  startsAt: string | null;
  endsAt: string | null;
  maxEmployees: number; // 0 = unlimited (plan base + paid extra_employees)
  baseMaxEmployees: number;
  extraEmployees: number;
  extraEmployeePrice: number;
  maxBranches: number; // 0 = unlimited
  maxAdmins: number; // 0 = unlimited
  maxDevices: number; // 0 = unlimited
  allowedPages: PlanPage[];
  isBlocked: boolean;
  blockReason: string | null;
};

export function parsePlanFeatures(raw: unknown): PlanPage[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return [];
    const valid = new Set<string>(PLAN_PAGES);
    return arr.filter((x): x is PlanPage => typeof x === 'string' && valid.has(x));
  } catch {
    return [];
  }
}

export function addBillingPeriod(startDate: string, period: BillingPeriod): string {
  const d = new Date(startDate + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return startDate;
  if (period === 'annual') d.setUTCFullYear(d.getUTCFullYear() + 1);
  else if (period === 'quarterly') d.setUTCMonth(d.getUTCMonth() + 3);
  else d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}
