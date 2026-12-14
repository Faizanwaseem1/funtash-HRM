import { describe, expect, it } from 'vitest';
import { calculate } from '@/app/lib/payroll/engine';
import { DEFAULT_PAYROLL_POLICY } from '@/app/lib/payroll/policy';
import type { DailyRecord } from '@/app/lib/attendance/daily';

function day(overrides: Partial<DailyRecord> = {}): DailyRecord {
  return {
    date: '2026-12-01',
    dayName: 'Tue',
    dayType: 'working',
    holidayName: null,
    leaveType: null,
    leavePayStatus: null,
    status: 'Present',
    checkIn: null,
    checkOut: null,
    workedMinutes: 480,
    lateMinutes: 0,
    overtimeMinutes: 0,
    punchCount: 2,
    punches: [],
    device: null,
    correction: null,
    deduction: 'none',
    unpaidLeaveFraction: 0,
    remarks: '',
    ...overrides,
  };
}

describe('payroll calculation engine (Section 8)', () => {
  it('deducts minute-based late, half-day, absent, and unpaid leave accurately', () => {
    const res = calculate({
      basic: 30000,
      providentFund: 0,
      accommodation: 0,
      bonus: 0,
      compensation: 0,
      deductionOverride: null,
      calendarDays: 30,
      policy: { ...DEFAULT_PAYROLL_POLICY, divisorMode: 'fixed', fixedDivisorDays: 30, rounding: 'two_decimals' },
      days: [
        day({ date: '2026-12-01', status: 'Present', deduction: 'none' }),
        day({ date: '2026-12-02', status: 'Late', lateMinutes: 1, deduction: 'late' }), // 1-minute late deduction
        day({ date: '2026-12-03', status: 'Half-Day', deduction: 'half_day' }),
        day({ date: '2026-12-04', status: 'Absent', deduction: 'absent' }),
        day({ date: '2026-12-05', status: 'Leave', deduction: 'unpaid_leave', unpaidLeaveFraction: 1 }),
        day({ date: '2026-12-06', status: 'Leave', deduction: 'none' }), // approved paid leave
        day({ date: '2026-12-07', status: 'Holiday', deduction: 'none' }), // paid holiday
      ],
    });

    // dailyRate = 1000, minuteRate = 1000 / 480 = 2.0833...
    expect(res.dailyRate).toBe(1000);
    expect(res.lateDays).toBe(1);
    expect(res.lateMinutes).toBe(1);
    expect(res.lateDeduction).toBe(2.08);
    expect(res.halfDayDeduction).toBe(500);
    expect(res.absentDeduction).toBe(1000);
    expect(res.unpaidLeaveDeduction).toBe(1000);
    expect(res.calculatedDeduction).toBe(2502.08);
    expect(res.netSalary).toBe(27497.92);
  });

  it('applies manual compensation, deduction override, and configured allowances/tax', () => {
    const res = calculate({
      basic: 60000,
      providentFund: 2000,
      accommodation: 10000,
      bonus: 5000,
      compensation: 3000,
      deductionOverride: 500,
      calendarDays: 30,
      policy: { ...DEFAULT_PAYROLL_POLICY, divisorMode: 'fixed', fixedDivisorDays: 30, rounding: 'nearest_rupee' },
      options: [
        { id: 1, companyId: 1, designationId: null, name: 'Fuel', kind: 'allowance', amountType: 'fixed', value: 4000, isTaxable: false, isActive: true },
        { id: 2, companyId: 1, designationId: null, name: 'Tax', kind: 'tax', amountType: 'percent', value: 5, isTaxable: false, isActive: true },
      ],
      days: [day({ date: '2026-12-01', status: 'Absent', deduction: 'absent' })],
    });

    // calculatedDeduction = 2000, overridden to 500
    expect(res.calculatedDeduction).toBe(2000);
    expect(res.attendanceDeduction).toBe(500);
    expect(res.configuredAllowances).toBe(4000);
    // taxableGross = 60000 + 10000 = 70000 => 5% tax = 3500
    expect(res.taxDeduction).toBe(3500);
    // net = 60000 + 10000 + 4000 + 5000 + 3000 - 2000 (PF) - 3500 (tax) - 500 (att) = 76000
    expect(res.netSalary).toBe(76000);
  });
});
