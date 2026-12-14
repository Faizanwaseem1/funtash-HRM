import { describe, expect, it } from 'vitest';
import { calculateEntitlement, daysInclusive, effectiveScope, isIsoDate } from '@/app/lib/leave/helpers';

describe('leave date & scope helpers', () => {
  it('validates strict ISO dates', () => {
    expect(isIsoDate('2026-02-28')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false); // 2026 is not a leap year
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('14-12-2026')).toBe(false);
  });

  it('computes inclusive calendar days accurately', () => {
    expect(daysInclusive('2026-12-01', '2026-12-01')).toBe(1);
    expect(daysInclusive('2026-12-01', '2026-12-05')).toBe(5);
    expect(daysInclusive('2026-12-05', '2026-12-01')).toBe(0);
    expect(daysInclusive('bad', '2026-12-01')).toBe(0);
  });

  it('enforces tenant scope per role', () => {
    const superAdmin = { id: 1, email: 'sa@test.com', role: 'super_admin', companyId: null, employeeId: null };
    expect(effectiveScope(superAdmin, null)).toEqual({ role: 'super_admin', companyId: null, employeeId: null, crossCompany: true });
    expect(effectiveScope(superAdmin, 4)).toEqual({ role: 'super_admin', companyId: 4, employeeId: null, crossCompany: false });

    const companyAdmin = { id: 2, email: 'ca@test.com', role: 'company_admin', companyId: 2, employeeId: null };
    expect(effectiveScope(companyAdmin, 4)).toEqual({ role: 'company_admin', companyId: 2, employeeId: null, crossCompany: false });

    const employee = { id: 3, email: 'e@test.com', role: 'employee', companyId: 2, employeeId: 10 };
    expect(effectiveScope(employee, 4)).toEqual({ role: 'employee', companyId: 2, employeeId: 10, crossCompany: false });
  });

  it('calculates annual entitlements with carry-forward caps and monthly accrual', () => {
    expect(calculateEntitlement(
      { annualQuota: 14, accrual: 'yearly', carryForward: true, maxCarryForward: 5 },
      2026,
      '2024-01-01',
      8,
    )).toBe(19); // 14 + min(8, 5)

    expect(calculateEntitlement(
      { annualQuota: 14, accrual: 'yearly', carryForward: false, maxCarryForward: 5 },
      2026,
      '2024-01-01',
      8,
    )).toBe(14);

    // Monthly accrual for completed past year, joined July 1 (6 months = 6/12 of 12 = 6)
    expect(calculateEntitlement(
      { annualQuota: 12, accrual: 'monthly', carryForward: false, maxCarryForward: 0 },
      2025,
      '2025-07-01',
      0,
    )).toBe(6);
  });
});
