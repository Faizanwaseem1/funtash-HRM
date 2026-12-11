import type { AuthUser } from './guard';

/**
 * Company scope: null ONLY for super_admin (sees all).
 * Anyone else without a company gets -1 (matches nothing) — never an unscoped view.
 */
export function userCompanyScope(user: AuthUser): number | null {
  if (user.role === 'super_admin') return null;
  return user.companyId ?? -1;
}

/**
 * Employee scope: employee_id for employees, null otherwise.
 */
export function userEmployeeScope(user: AuthUser): number | null {
  if (user.role === 'employee') return user.employeeId;
  return null;
}

export function isSuperAdmin(user: AuthUser): boolean {
  return user.role === 'super_admin';
}

export function isCompanyAdmin(user: AuthUser): boolean {
  return user.role === 'company_admin';
}
