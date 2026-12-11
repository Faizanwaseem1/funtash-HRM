import type { DbClient } from '@/db';
/** Company-level payroll and attendance policy. Stored as company_rules['payroll.policy']. */
export type PayrollPolicy = {
  divisorMode: 'calendar' | 'fixed';
  fixedDivisorDays: number;
  shiftStart: string;
  shiftEnd: string;
  graceMinutes: number;
  halfDayCutoff: string;
  halfDayGraceMinutes: number;
  rounding: 'nearest_rupee' | 'two_decimals';
  overtimeEnabled: boolean;
  overtimeMultiplier: number;
};

export type SalaryOption = {
  id: number;
  companyId: number;
  designationId: number | null;
  name: string;
  kind: 'allowance' | 'deduction' | 'tax';
  amountType: 'fixed' | 'percent';
  value: number;
  isTaxable: boolean;
  isActive: boolean;
};

export const DEFAULT_PAYROLL_POLICY: PayrollPolicy = {
  divisorMode: 'calendar', fixedDivisorDays: 30,
  shiftStart: '09:00', shiftEnd: '18:00', graceMinutes: 15,
  halfDayCutoff: '13:00', halfDayGraceMinutes: 0,
  rounding: 'nearest_rupee', overtimeEnabled: false, overtimeMultiplier: 1.5,
};

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizePayrollPolicy(value: unknown): PayrollPolicy {
  const v = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const bounded = (key: string, fallback: number, min: number, max: number) => {
    const n = Number(v[key]);
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };
  return {
    divisorMode: v.divisorMode === 'fixed' ? 'fixed' : 'calendar',
    fixedDivisorDays: bounded('fixedDivisorDays', 30, 1, 366),
    shiftStart: typeof v.shiftStart === 'string' && TIME_RE.test(v.shiftStart) ? v.shiftStart : '09:00',
    shiftEnd: typeof v.shiftEnd === 'string' && TIME_RE.test(v.shiftEnd) ? v.shiftEnd : '18:00',
    graceMinutes: bounded('graceMinutes', 15, 0, 240),
    halfDayCutoff: typeof v.halfDayCutoff === 'string' && TIME_RE.test(v.halfDayCutoff) ? v.halfDayCutoff : '13:00',
    halfDayGraceMinutes: bounded('halfDayGraceMinutes', 0, 0, 240),
    rounding: v.rounding === 'two_decimals' ? 'two_decimals' : 'nearest_rupee',
    overtimeEnabled: v.overtimeEnabled === true,
    overtimeMultiplier: bounded('overtimeMultiplier', 1.5, 0, 5),
  };
}

export function roundPayroll(value: number, policy: PayrollPolicy) {
  return policy.rounding === 'two_decimals'
    ? Math.round((value + Number.EPSILON) * 100) / 100
    : Math.round(value);
}

function parseRule(raw: string | null | undefined): unknown {
  if (raw == null) return undefined;
  try { return JSON.parse(raw); } catch { return raw; }
}

/** Loads company policies with legacy attendance-rule fallbacks for companies not yet configured. */
export async function loadPayrollPolicies(db: DbClient, companyIds: number[]) {
  const ids = Array.from(new Set(companyIds.filter(id => Number.isInteger(id) && id > 0)));
  const out = new Map<number, PayrollPolicy>();
  if (!ids.length) return out;
  const rows = await db.prepare(
    `SELECT company_id, rule_key, rule_value FROM company_rules
      WHERE company_id IN (${ids.map(() => '?').join(',')})
        AND rule_key IN ('payroll.policy','attendance.half_day_cutoff','attendance.grace_minutes','attendance.shift_start','attendance.shift_end','attendance.half_day_grace_minutes')`,
  ).bind(...ids).all<{ company_id: number; rule_key: string; rule_value: string }>();
  const raw = new Map<number, Record<string, unknown>>();
  for (const row of rows.results ?? []) {
    const company = raw.get(Number(row.company_id)) ?? {};
    company[row.rule_key] = parseRule(row.rule_value);
    raw.set(Number(row.company_id), company);
  }
  for (const id of ids) {
    const rules = raw.get(id) ?? {};
    const configured = rules['payroll.policy'] && typeof rules['payroll.policy'] === 'object'
      ? rules['payroll.policy'] as Record<string, unknown> : {};
    out.set(id, normalizePayrollPolicy({
      ...configured,
      halfDayCutoff: rules['attendance.half_day_cutoff'] ?? configured.halfDayCutoff,
      graceMinutes: rules['attendance.grace_minutes'] ?? configured.graceMinutes,
      shiftStart: rules['attendance.shift_start'] ?? configured.shiftStart,
      shiftEnd: rules['attendance.shift_end'] ?? configured.shiftEnd,
      halfDayGraceMinutes: rules['attendance.half_day_grace_minutes'] ?? configured.halfDayGraceMinutes,
    }));
  }
  return out;
}
