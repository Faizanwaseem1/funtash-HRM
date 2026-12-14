import { describe, expect, it } from 'vitest';
import { formatAuditValue, getAmountInWords, initialsOf } from '@/app/components/payroll/payrollTypes';

describe('payroll formatting helpers', () => {
  it('converts amounts to words', () => {
    expect(getAmountInWords(0)).toBe('Pakistani Rupee Zero Only');
    expect(getAmountInWords(125000)).toBe('Pakistani Rupee One Lakh Twenty-Five Thousand Only');
  });

  it('formats audit JSON and numeric values cleanly', () => {
    expect(formatAuditValue(null)).toBe('—');
    expect(formatAuditValue('50000')).toBe('Rs 50,000');
    expect(formatAuditValue(JSON.stringify({ basic: 60000, bonus: 5000 }))).toBe('basic: 60,000, bonus: 5,000');
  });

  it('computes initials', () => {
    expect(initialsOf('Danish Raza')).toBe('DR');
    expect(initialsOf('')).toBe('?');
  });
});
