import type { DbClient } from '@/db';
// Shared classifier for biometric attendance records. The company shift rules are also consumed by payroll.
import { DEFAULT_PAYROLL_POLICY, loadPayrollPolicies, type PayrollPolicy } from '@/app/lib/payroll/policy';
import { karachiDay, karachiMinuteOfDay } from './punch-types';

export type ClassifyStatus = 'present' | 'late' | 'half_day' | 'weekend' | 'holiday';
export type ClassifyResult = { status: ClassifyStatus; lateMinutes: number; reason: string };

function minutes(value: string) {
  const [h, m] = value.split(':').map(Number);
  return h * 60 + m;
}

function scheduledAt(workDate: string, time: string, policy: PayrollPolicy) {
  const value = minutes(time);
  const start = minutes(policy.shiftStart);
  const end = minutes(policy.shiftEnd);
  const relative = end <= start && value < start ? value + 1440 : value;
  return Date.parse(`${workDate}T${String(Math.floor(relative % 1440 / 60)).padStart(2, '0')}:${String(relative % 60).padStart(2, '0')}:00+05:00`)
    + Math.floor(relative / 1440) * 86400000;
}

export async function attendanceWorkDate(db: DbClient, companyId: number | null, punchAtMs: number) {
  if (companyId == null) return karachiDay(punchAtMs);
  const policy = (await loadPayrollPolicies(db, [companyId])).get(companyId) ?? DEFAULT_PAYROLL_POLICY;
  const start = minutes(policy.shiftStart);
  const end = minutes(policy.shiftEnd);
  const localMinute = karachiMinuteOfDay(punchAtMs);
  const calendarDate = karachiDay(punchAtMs);
  if (end <= start && localMinute < end) {
    const previous = new Date(`${calendarDate}T00:00:00.000Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    return previous.toISOString().slice(0, 10);
  }
  return calendarDate;
}

export async function classifyPunch(
  db: DbClient,
  companyId: number | null,
  workDate: string,
  punchAtMs: number,
): Promise<ClassifyResult> {
  const weekendDays = await getWeekendDays(db, companyId);
  const dow = new Date(workDate + 'T00:00:00Z').getUTCDay();
  if (weekendDays.includes(dow)) return { status: 'weekend', lateMinutes: 0, reason: 'weekend day' };
  if (await isHolidayForCompany(db, companyId, workDate)) return { status: 'holiday', lateMinutes: 0, reason: 'company holiday' };

  const policy = companyId == null
    ? DEFAULT_PAYROLL_POLICY
    : (await loadPayrollPolicies(db, [companyId])).get(companyId) ?? DEFAULT_PAYROLL_POLICY;
  const cutoffAt = scheduledAt(workDate, policy.halfDayCutoff, policy) + policy.halfDayGraceMinutes * 60000;
  if (punchAtMs > cutoffAt) {
    return {
      status: 'half_day',
      lateMinutes: Math.floor((punchAtMs - cutoffAt) / 60000),
      reason: `arrived after half-day cutoff (${policy.halfDayCutoff})`,
    };
  }
  const lateAfter = scheduledAt(workDate, policy.shiftStart, policy) + policy.graceMinutes * 60000;
  if (punchAtMs > lateAfter) {
    return {
      status: 'late',
      lateMinutes: Math.floor((punchAtMs - lateAfter) / 60000),
      reason: `after shift start ${policy.shiftStart} + ${policy.graceMinutes} min grace`,
    };
  }
  return { status: 'present', lateMinutes: 0, reason: 'on time' };
}

async function getWeekendDays(db: DbClient, companyId: number | null): Promise<number[]> {
  if (!companyId) return [6, 0];
  try {
    const row = await db.prepare(
      "SELECT rule_value FROM company_rules WHERE company_id = ? AND rule_key = 'attendance.weekend_days'",
    ).bind(companyId).first<{ rule_value: string }>();
    if (!row) return [6, 0];
    const v = JSON.parse(row.rule_value);
    return Array.isArray(v) ? v : [6, 0];
  } catch { return [6, 0]; }
}

async function isHolidayForCompany(db: DbClient, companyId: number | null, workDate: string): Promise<boolean> {
  if (!companyId) return false;
  try {
    const row = await db.prepare(
      `SELECT 1 FROM holidays WHERE (company_id = ? OR company_id IS NULL)
        AND starts_on <= ? AND ends_on >= ? LIMIT 1`,
    ).bind(companyId, workDate, workDate).first();
    return Boolean(row);
  } catch { return false; }
}
