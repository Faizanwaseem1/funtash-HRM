import { getDb } from '@/db';
import { companyRules, employees, holidays, leaveBalances, leaveApprovers, leaveTypes, users } from '@/db/schema';
import { and, eq, isNull, or } from 'drizzle-orm';
import type { AuthUser } from '@/app/lib/auth/guard';

export type Scope = {
  role: string;
  companyId: number | null;
  employeeId: number | null;
  crossCompany: boolean;
};

export function effectiveScope(user: AuthUser, requested?: number | null): Scope {
  if (user.role === 'super_admin') {
    return { role: user.role, companyId: requested ?? null, employeeId: null, crossCompany: !requested };
  }
  if (user.role === 'company_admin') {
    return { role: user.role, companyId: user.companyId, employeeId: null, crossCompany: false };
  }
  return { role: user.role, companyId: user.companyId, employeeId: user.employeeId, crossCompany: false };
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function daysInclusive(a: string, b: string): number {
  if (!isIsoDate(a) || !isIsoDate(b)) return 0;
  const s = Date.parse(`${a}T00:00:00Z`);
  const e = Date.parse(`${b}T00:00:00Z`);
  if (e < s) return 0;
  return Math.round((e - s) / 86400000) + 1;
}

export async function loadRules(companyId: number): Promise<Record<string, unknown>> {
  const db = getDb();
  const rows = await db.select().from(companyRules).where(eq(companyRules.companyId, companyId));
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    try { out[r.ruleKey] = JSON.parse(r.ruleValue); } catch { out[r.ruleKey] = r.ruleValue; }
  }
  return out;
}

/** Counts only scheduled working days. Weekends and company/global holidays do not consume leave. */
export async function countLeaveDays(
  companyId: number,
  startsOn: string,
  endsOn: string,
  isHalfDay: boolean,
): Promise<number> {
  const calendarDays = daysInclusive(startsOn, endsOn);
  if (!calendarDays || calendarDays > 366) return 0;
  if (isHalfDay && startsOn !== endsOn) return 0;

  const rules = await loadRules(companyId);
  const configured = rules['attendance.weekend_days'];
  const weekendDays = Array.isArray(configured)
    ? new Set(configured.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6))
    : new Set([0, 6]);

  const db = getDb();
  const holidayRows = await db.select({ startsOn: holidays.startsOn, endsOn: holidays.endsOn, isPaid: holidays.isPaid })
    .from(holidays)
    .where(or(eq(holidays.companyId, companyId), isNull(holidays.companyId)));
  const holidayDates = new Set<string>();
  for (const holiday of holidayRows) {
    if (!holiday.isPaid) continue;
    if (!isIsoDate(holiday.startsOn) || !isIsoDate(holiday.endsOn)) continue;
    const count = daysInclusive(holiday.startsOn, holiday.endsOn);
    for (let i = 0; i < count; i++) {
      holidayDates.add(new Date(Date.parse(`${holiday.startsOn}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10));
    }
  }

  let working = 0;
  for (let i = 0; i < calendarDays; i++) {
    const date = new Date(Date.parse(`${startsOn}T00:00:00Z`) + i * 86400000);
    const dateString = date.toISOString().slice(0, 10);
    if (!weekendDays.has(date.getUTCDay()) && !holidayDates.has(dateString)) working++;
  }
  if (isHalfDay) return working === 1 ? 0.5 : 0;
  return working;
}

export async function approversFor(
  companyId: number,
  leaveTypeId: number | null,
  employeeId?: number | null,
): Promise<number[]> {
  const db = getDb();
  const rows = await db.select().from(leaveApprovers).where(eq(leaveApprovers.companyId, companyId));
  const activeRows = rows.filter(r => r.active);
  if (!activeRows.length) {
    // When no explicit leave approvers are configured for the company, fall back to its active company admins.
    const admins = await db.select({ id: users.id }).from(users)
      .where(and(eq(users.companyId, companyId), eq(users.role, 'company_admin'), eq(users.isActive, true)));
    return admins.map(a => a.id);
  }
  return Array.from(new Set(activeRows
    .filter(r =>
      (r.leaveTypeId == null || r.leaveTypeId === leaveTypeId)
      && (r.employeeId == null || r.employeeId === employeeId))
    .map(r => r.approverUserId)));
}

export function calculateEntitlement(
  type: Pick<typeof leaveTypes.$inferSelect, 'annualQuota' | 'accrual' | 'carryForward' | 'maxCarryForward'>,
  year: number,
  joinedAt: string | null,
  previousRemaining = 0,
): number {
  const current = new Date();
  const currentYear = current.getFullYear();
  const monthsInYear = year < currentYear ? 12 : year > currentYear ? 0 : current.getMonth() + 1;
  let accruedMonths = type.accrual === 'monthly' ? monthsInYear : 12;
  if (joinedAt && isIsoDate(joinedAt) && Number(joinedAt.slice(0, 4)) === year) {
    accruedMonths = Math.max(0, accruedMonths - Number(joinedAt.slice(5, 7)) + 1);
  }
  const accrued = type.accrual === 'monthly'
    ? Number(type.annualQuota) * accruedMonths / 12
    : Number(type.annualQuota);
  const carry = type.carryForward
    ? Math.min(Math.max(0, previousRemaining), Math.max(0, Number(type.maxCarryForward) || 0))
    : 0;
  return Math.round((Math.max(0, accrued) + carry) * 2) / 2;
}

export async function getOrCreateBalance(employeeId: number, leaveTypeId: number, year: number) {
  const db = getDb();
  const cond = and(
    eq(leaveBalances.employeeId, employeeId),
    eq(leaveBalances.leaveTypeId, leaveTypeId),
    eq(leaveBalances.year, year),
  );
  const found = await db.select().from(leaveBalances).where(cond).limit(1);
  if (found[0]) return found[0];

  const typeRows = await db.select().from(leaveTypes).where(eq(leaveTypes.id, leaveTypeId)).limit(1);
  if (!typeRows[0]) return null;
  const employeeRows = await db.select({ joinedAt: employees.joinedAt }).from(employees).where(eq(employees.id, employeeId)).limit(1);
  const priorRows = year > 2000
    ? await db.select({ entitled: leaveBalances.entitled, used: leaveBalances.used, pending: leaveBalances.pending })
      .from(leaveBalances).where(and(
        eq(leaveBalances.employeeId, employeeId),
        eq(leaveBalances.leaveTypeId, leaveTypeId),
        eq(leaveBalances.year, year - 1),
      )).limit(1)
    : [];
  const prior = priorRows[0];
  const entitled = calculateEntitlement(typeRows[0], year, employeeRows[0]?.joinedAt ?? null,
    prior ? prior.entitled - prior.used - prior.pending : 0);

  await db.insert(leaveBalances).values({
    employeeId,
    leaveTypeId,
    year,
    entitled,
    used: 0,
    pending: 0,
    updatedAt: new Date(),
  }).onDuplicateKeyUpdate({ set: { updatedAt: new Date() } });
  const again = await db.select().from(leaveBalances).where(cond).limit(1);
  return again[0] ?? null;
}
