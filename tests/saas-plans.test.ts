import { describe, expect, it } from 'vitest';
import { addBillingPeriod, parsePlanFeatures } from '../app/lib/saas/plans';

describe('SaaS plan & subscription helpers', () => {
  it('parses valid plan features and filters unknown pages', () => {
    const parsed = parsePlanFeatures(JSON.stringify(['Overview', 'Employees', 'UnknownModule', 'Payroll']));
    expect(parsed).toEqual(['Overview', 'Employees', 'Payroll']);
    expect(parsePlanFeatures('not-json')).toEqual([]);
  });

  it('computes billing period end dates accurately', () => {
    expect(addBillingPeriod('2026-01-15', 'monthly')).toBe('2026-02-15');
    expect(addBillingPeriod('2026-01-15', 'quarterly')).toBe('2026-04-15');
    expect(addBillingPeriod('2026-01-15', 'annual')).toBe('2027-01-15');
  });
});
