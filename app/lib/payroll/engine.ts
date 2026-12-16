import type { DbClient } from '@/db';
/**
 * Payroll engine — the ONLY place salaries are calculated.
 * The browser never sends amounts to be saved as-is; it sends adjustments and the server recalculates.
 *
 * Attendance comes from app/lib/attendance/daily.ts (biometric punches + HR corrections + leave + holidays),
 * the same data the Employee Inspector, daily email report and attendance Excel show.
 *
 * Rules (agreed with HR):
 *  - Daily rate   = basic salary ÷ calendar days in the month (28–31).
 *  - Minute rate  = daily rate ÷ 480 (8 working hours).
 *  - Weekends (admin panel) and holidays are paid. Approved leave is paid.
 *  - Late         = every late day is charged: minutes after 9:00 + grace (admin panel) × minute rate. No free days.
 *  - Half day     = arrival after the company half-day time (admin panel) → half a day's pay.
 *  - Absent       = working day with no punch, no approved leave, no HR correction → one day's pay.
 *  - Incomplete   = missing check-in OR check-out → treated as absent (one day's pay) unless HR corrects it.
 *  - Not joined   = calendar days before the joining date → not paid (pro-rata first month).
 *  - HR corrections (Employee Inspector) → "Mark present" pays the day in full.
 *  - No automatic overtime. The admin can add a Compensation amount (with reason) per month.
 *  - Net = basic + accommodation + bonus + compensation − provident fund − attendance deduction.
 *  - "Waive / adjust" (deduction override) replaces the calculated attendance deduction for that month.
 */
import { buildDailyAttendance, type DailyRecord } from '@/app/lib/attendance/daily';
import { karachiDay } from '@/app/lib/attendance/punch-types';
import { DEFAULT_PAYROLL_POLICY, loadPayrollPolicies, roundPayroll, type PayrollPolicy, type SalaryOption } from './policy';

export const WORKING_MINUTES_PER_DAY = 480;
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export type DeductedDay = { date: string; dayName: string; kind: 'late' | 'half_day' | 'absent' | 'unpaid_leave' | 'not_joined' | 'upcoming'; label: string; amount: number };

export type PayrollRow = {
  id: number | null;
  employeeId: number;
  employeeName: string;
  employeeCode: string;
  /** '' when the employee has no profile photo. */
  photoUrl: string;
  company: string;
  /** Company logo / address / website from the Companies page (shown on the payslip). */
  companyLogoUrl: string | null;
  companyAddress: string;
  companyWebsite: string;
  employeeStatus: string;
  designation: string;
  department: string;
  workingEmail: string;
  joinedAt: string | null;
  cnic: string;
  status: 'draft' | 'processed';
  salaryMissing: boolean;
  baseBasicSalary: number | null;
  basicSalary: number;
  basicOverride: number | null;
  providentFund: number;
  accommodation: number;
  bonus: number;
  bonusReason: string | null;
  compensation: number;
  configuredAllowances: number;
  configuredDeductions: number;
  taxDeduction: number;
  overtimePay: number;
  componentBreakdown: { name: string; kind: string; amount: number; taxable?: boolean }[];
  compensationReason: string | null;
  // kept for older screens/exports: overtime is no longer paid automatically
  overtimeHours: string;
  overtimeCompensation: number;
  lateDeduction: number;
  halfDayDeduction: number;
  absentDeduction: number;
  notJoinedDeduction: number;
  /** half-day + absent + not-joined (older screens call this "leave deduction") */
  leaveDeduction: number;
  calculatedDeduction: number;
  deductionOverride: number | null;
  adjustmentReason: string | null;
  attendanceDeduction: number;
  isWaived: boolean;
  waiverReason?: string;
  // attendance counts for the month (up to today for the current month)
  calendarDays: number;
  workingDays: number;
  presentDays: number;
  totalLateDays: number;
  totalLateMinutes: number;
  totalHalfDays: number;
  absentDays: number;
  incompleteDays: number;
  leaveDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidayDays: number;
  weekendDays: number;
  notJoinedDays: number;
  correctedDays: number;
  paidDays: number;
  deductedDays: DeductedDay[];
  graceMinutes: number;
  halfDayTime: string;
  halfDayGraceMinutes: number;
  shiftStart: string;
  shiftEnd: string;
  divisorDays: number;
  rounding: PayrollPolicy['rounding'];
  // legacy names still read by the page
  freeLateDaysUsed: number;
  billableLateDays: number;
  halfDayAbsents: number;
  dailyRate: number;
  netSalary: number;
  processedAt: number | null;
  /** Only for processed months: what the month would be if recalculated today. */
  liveNetSalary: number | null;
  changedSinceProcessed: boolean;
};

type Employee = {
  id: number; name: string; code: string; status: string; company: string | null;
  company_id: number; designation_id: number | null;
  company_logo_url: string | null; company_address: string | null; company_website: string | null;
  designation: string | null; department: string | null; working_email: string | null; joined_at: string | null; cnic: string | null;
};
type Base = { basic_salary: number; provident_fund: number; accommodation: number };
type SalaryRecord = Record<string, any>;

export function monthBounds(month: string) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}`, days: last };
}

/**
 * Reads a stored / entered amount WITHOUT changing its precision beyond paisa (2 decimals).
 * Rounding to whole rupees is a company setting (policy.rounding) applied by roundPayroll() during the
 * calculation, so processed snapshots must be read back exactly as they were saved.
 */
function money(n: unknown) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0;
}

function hm(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
}

/** Pure calculation for one employee-month (easy to check by hand). */
export function calculate(input: {
  basic: number; providentFund: number; accommodation: number; bonus: number; compensation: number;
  deductionOverride: number | null; calendarDays: number; days: DailyRecord[]; policy?: PayrollPolicy; options?: SalaryOption[];
  basicPayrollOnly?: boolean;
}) {
  const { basic, providentFund, accommodation, bonus, compensation, deductionOverride, calendarDays, days, basicPayrollOnly = false } = input;
  const policy = input.policy ?? DEFAULT_PAYROLL_POLICY;
  const divisorDays = policy.divisorMode === 'calendar' ? calendarDays : policy.fixedDivisorDays;
  const dailyRate = divisorDays > 0 ? basic / divisorDays : 0;
  const minuteRate = dailyRate / WORKING_MINUTES_PER_DAY;

  const deductedDays: DeductedDay[] = [];
  let lateMinutes = 0;
  let lateDays = 0;
  let halfDays = 0;
  let absentDays = 0;
  let unpaidLeaveDays = 0;
  let notJoinedDays = 0;
  let overtimeMinutes = 0;
  let upcomingDays = 0;

  if (!basicPayrollOnly) {
    for (const d of days) {
      if (d.deduction === 'late') {
        lateDays++;
        lateMinutes += d.lateMinutes;
        deductedDays.push({ date: d.date, dayName: d.dayName, kind: 'late', label: `Late ${d.lateMinutes} min`, amount: d.lateMinutes * minuteRate });
      } else if (d.deduction === 'half_day') {
        halfDays++;
        deductedDays.push({ date: d.date, dayName: d.dayName, kind: 'half_day', label: 'Half day', amount: dailyRate / 2 });
      } else if (d.deduction === 'absent') {
        absentDays++;
        deductedDays.push({
          date: d.date, dayName: d.dayName, kind: 'absent',
          label: d.status === 'Incomplete' ? `Incomplete (${d.remarks.split(' · ')[0] || 'missing punch'})` : 'Absent',
          amount: dailyRate,
        });
      } else if (d.deduction === 'unpaid_leave') {
        const fraction = Math.max(0, Math.min(1, Number(d.unpaidLeaveFraction) || 0));
        unpaidLeaveDays += fraction;
        deductedDays.push({ date: d.date, dayName: d.dayName, kind: 'unpaid_leave', label: `Unpaid leave${fraction < 1 ? ` (${fraction} day)` : ''}`, amount: dailyRate * fraction });
      } else if (d.deduction === 'not_joined') {
        notJoinedDays++;
        deductedDays.push({ date: d.date, dayName: d.dayName, kind: 'not_joined', label: 'Before joining date', amount: dailyRate });
      }
      overtimeMinutes += Math.max(0, Number(d.overtimeMinutes) || 0);
    }
    // Days after today are not paid yet: salary runs only up to today (pro-rata on calendar days).
    const upcoming = days.filter(d => d.status === 'Upcoming').map(d => d.date).sort();
    upcomingDays = upcoming.length;
    if (upcomingDays) {
      const fmt = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'UTC' });
      deductedDays.push({
        date: upcoming[0], dayName: '', kind: 'upcoming',
        label: `Not yet worked: ${fmt(upcoming[0])}${upcomingDays > 1 ? ' – ' + fmt(upcoming[upcomingDays - 1]) : ''} (${upcomingDays} day${upcomingDays > 1 ? 's' : ''})`,
        amount: calendarDays > 0 ? basic * upcomingDays / calendarDays : 0,
      });
    }
    for (const d of deductedDays) d.amount = roundPayroll(d.amount, policy);
  }

  const total = (kind: string) => roundPayroll(deductedDays.filter(d => d.kind === kind).reduce((sum, d) => sum + d.amount, 0), policy);
  const lateDeduction = total('late');
  const halfDayDeduction = total('half_day');
  const absentDeduction = total('absent');
  const unpaidLeaveDeduction = total('unpaid_leave');
  const notJoinedDeduction = total('not_joined');
  const upcomingDeduction = total('upcoming');
  const calculatedDeduction = roundPayroll(lateDeduction + halfDayDeduction + absentDeduction + unpaidLeaveDeduction + notJoinedDeduction + upcomingDeduction, policy);
  // A waive/adjust replaces only the attendance part; future (not yet worked) days are always unpaid.
  const attendanceDeduction = basicPayrollOnly
    ? 0
    : deductionOverride == null ? calculatedDeduction : roundPayroll(deductionOverride + upcomingDeduction, policy);

  const options = (input.options ?? []).filter(o => o.isActive);
  const amountFor = (option: SalaryOption, base: number) => option.amountType === 'percent' ? base * option.value / 100 : option.value;
  const allowanceItems = options.filter(o => o.kind === 'allowance').map(o => ({ name: o.name, kind: o.kind, amount: roundPayroll(amountFor(o, basic), policy), taxable: o.isTaxable }));
  const configuredAllowances = roundPayroll(allowanceItems.reduce((sum, o) => sum + o.amount, 0), policy);
  const taxableGross = basic + accommodation + allowanceItems.filter(o => o.taxable).reduce((sum, o) => sum + o.amount, 0);
  const deductionItems = options.filter(o => o.kind === 'deduction').map(o => ({ name: o.name, kind: o.kind, amount: roundPayroll(amountFor(o, basic), policy) }));
  const taxItems = options.filter(o => o.kind === 'tax').map(o => ({ name: o.name, kind: o.kind, amount: roundPayroll(amountFor(o, taxableGross), policy) }));
  const configuredDeductions = roundPayroll(deductionItems.reduce((sum, o) => sum + o.amount, 0), policy);
  const taxDeduction = roundPayroll(taxItems.reduce((sum, o) => sum + o.amount, 0), policy);
  const overtimePay = policy.overtimeEnabled ? roundPayroll(overtimeMinutes * minuteRate * policy.overtimeMultiplier, policy) : 0;
  const componentBreakdown = [...allowanceItems, ...deductionItems, ...taxItems];
  const netSalary = roundPayroll(basic + accommodation + configuredAllowances + bonus + compensation + overtimePay
    - providentFund - configuredDeductions - taxDeduction - attendanceDeduction, policy);

  return {
    dailyRate: roundPayroll(dailyRate, policy), divisorDays, minuteRate, lateDeduction, halfDayDeduction, absentDeduction,
    unpaidLeaveDeduction, notJoinedDeduction, upcomingDeduction, upcomingDays, configuredAllowances, configuredDeductions, taxDeduction, overtimePay,
    componentBreakdown, overtimeMinutes, calculatedDeduction, attendanceDeduction, netSalary, deductedDays,
    lateDays, lateMinutes, halfDays, absentDays, unpaidLeaveDays, notJoinedDays,
  };
}

/**
 * Builds the payroll register for a month.
 * scope = company id for company admins, null for super admins.
 * onlyEmployeeId = restrict to one employee.
 * (`grace` is accepted for older callers but ignored: the grace period now always comes from Shift settings.)
 */
export async function buildPayroll(
  db: DbClient,
  opts: { month: string; grace?: number; scope: number | null; onlyEmployeeId?: number | null },
): Promise<PayrollRow[]> {
  const { month, scope } = opts;
  const { start, end, days: calendarDays } = monthBounds(month);

  // Active employees + anyone who already has a record for this month (so past months stay complete).
  const where: string[] = [`(lower(e.status) = 'active' OR EXISTS (SELECT 1 FROM salary_records s WHERE s.employee_id = e.id AND s.payroll_month = ?))`];
  const params: unknown[] = [month];
  if (scope != null) { where.push('e.company_id = ?'); params.push(scope); }
  if (opts.onlyEmployeeId) { where.push('e.id = ?'); params.push(opts.onlyEmployeeId); }
  const employees = (await db.prepare(
    `SELECT e.id, e.company_id, e.designation_id, e.full_name AS name, e.employee_code AS code, e.status, c.name AS company,
            c.logo_url AS company_logo_url, c.address AS company_address, c.website AS company_website,
            ds.name AS designation, e.department, e.working_email, e.joined_at, e.cnic
       FROM employees e
       LEFT JOIN companies c ON c.id = e.company_id
       LEFT JOIN designations ds ON ds.id = e.designation_id
      WHERE ${where.join(' AND ')} ORDER BY e.full_name`,
  ).bind(...params).all<Employee>()).results;
  if (!employees.length) return [];

  const idList = employees.map(e => e.id);
  const IDS = `(${idList.map(() => '?').join(',')})`;

  const companyIds = Array.from(new Set(employees.map(e => Number(e.company_id))));
  const [records, bases, daily, policies, optionRows, subRows] = await Promise.all([
    db.prepare(`SELECT * FROM salary_records WHERE payroll_month = ? AND employee_id IN ${IDS}`).bind(month, ...idList).all<SalaryRecord>(),
    db.prepare(
      `SELECT es.employee_id, es.basic_salary, es.provident_fund, es.accommodation FROM employee_salary es
        WHERE es.employee_id IN ${IDS} AND es.effective_month <= ?
          AND es.id = (SELECT x.id FROM employee_salary x WHERE x.employee_id = es.employee_id AND x.effective_month <= ?
                        ORDER BY x.effective_month DESC, x.id DESC LIMIT 1)`,
    ).bind(...idList, month, month).all<Base & { employee_id: number }>(),
    buildDailyAttendance(db, idList, start, end),
    loadPayrollPolicies(db, companyIds),
    db.prepare(
      `SELECT id, company_id AS companyId, designation_id AS designationId, name, kind,
              amount_type AS amountType, value, is_taxable AS isTaxable, is_active AS isActive
         FROM salary_options WHERE company_id IN (${companyIds.map(() => '?').join(',')}) AND is_active = 1`,
    ).bind(...companyIds).all<Record<string, unknown>>(),
    db.prepare(
      `SELECT cs.company_id AS companyId, sp.code AS planCode
         FROM company_subscriptions cs
         JOIN subscription_plans sp ON sp.id = cs.plan_id
        WHERE cs.company_id IN (${companyIds.map(() => '?').join(',')})`,
    ).bind(...companyIds).all<{ companyId: number; planCode: string }>(),
  ]);
  const starterCompanies = new Set(
    (subRows.results ?? [])
      .filter(r => String(r.planCode || '').toLowerCase() === 'starter')
      .map(r => Number(r.companyId)),
  );

  const recByEmp = new Map(records.results.map(r => [Number(r.employee_id), r]));
  const baseByEmp = new Map(bases.results.map(b => [Number(b.employee_id), b]));
  const dailyByEmp = new Map(daily.map(d => [d.id, d]));
  const optionsByCompany = new Map<number, SalaryOption[]>();
  for (const row of optionRows.results ?? []) {
    const companyId = Number(row.companyId);
    const list = optionsByCompany.get(companyId) ?? [];
    list.push({
      id: Number(row.id), companyId, designationId: row.designationId == null ? null : Number(row.designationId),
      name: String(row.name), kind: String(row.kind) as SalaryOption['kind'],
      amountType: String(row.amountType) as SalaryOption['amountType'], value: Number(row.value),
      isTaxable: Boolean(Number(row.isTaxable)), isActive: Boolean(Number(row.isActive)),
    });
    optionsByCompany.set(companyId, list);
  }
  const today = karachiDay(Date.now());

  return employees.map(e => {
    const rec = recByEmp.get(e.id);
    const base = baseByEmp.get(e.id);
    const att = dailyByEmp.get(e.id);
    const days = att?.days ?? [];
    const s = att?.summary;
    const companyId = Number(e.company_id);
    const policy = policies.get(companyId) ?? DEFAULT_PAYROLL_POLICY;
    const divisorDays = policy.divisorMode === 'calendar' ? calendarDays : policy.fixedDivisorDays;
    const basicOverride = rec?.basic_override == null ? null : Number(rec.basic_override);
    const deductionOverride = rec?.deduction_override == null ? null : Number(rec.deduction_override);
    const bonus = money(rec?.benefits ?? 0);
    const compensation = money(rec?.compensation ?? 0);
    const liveBasic = basicOverride ?? (base ? Number(base.basic_salary) : 0);
    const livePf = base ? Number(base.provident_fund) : 0;
    const liveAccommodation = base ? Number(base.accommodation) : 0;
    const live = calculate({
      basic: liveBasic, providentFund: livePf, accommodation: liveAccommodation, bonus, compensation,
      deductionOverride, calendarDays, days, policy,
      options: (optionsByCompany.get(companyId) ?? []).filter(o => o.designationId == null || o.designationId === e.designation_id),
      basicPayrollOnly: starterCompanies.has(companyId),
    });
    const salaryMissing = !base && basicOverride == null;
    const counted = days.filter(d => d.date <= today);
    const paidDays = calendarDays - live.upcomingDays - live.absentDays - live.notJoinedDays - live.halfDays / 2 - live.unpaidLeaveDays;

    const common = {
      id: rec?.id == null ? null : Number(rec.id),
      employeeId: e.id,
      employeeName: e.name,
      employeeCode: e.code,
      photoUrl: att?.photoUrl || '',
      company: e.company || 'Unassigned',
      companyLogoUrl: e.company_logo_url ? String(e.company_logo_url) : null,
      companyAddress: e.company_address ? String(e.company_address) : '',
      companyWebsite: e.company_website && e.company_website !== 'Not configured' ? String(e.company_website) : '',
      employeeStatus: e.status,
      designation: e.designation || '',
      department: e.department || '',
      workingEmail: e.working_email || '',
      joinedAt: e.joined_at || null,
      cnic: e.cnic && !String(e.cnic).startsWith('PENDING') ? String(e.cnic) : '',
      baseBasicSalary: base ? Number(base.basic_salary) : null,
      basicOverride,
      deductionOverride,
      bonusReason: rec?.bonus_reason ?? null,
      compensationReason: rec?.compensation_reason ?? null,
      adjustmentReason: rec?.adjustment_reason ?? null,
      bonus,
      compensation,
      overtimeHours: hm(live.overtimeMinutes),
      overtimeCompensation: live.overtimePay,
      calendarDays,
      workingDays: s?.workingDays ?? 0,
      presentDays: s?.present ?? 0,
      totalLateDays: live.lateDays,
      totalLateMinutes: live.lateMinutes,
      totalHalfDays: live.halfDays,
      absentDays: s?.absent ?? 0,
      incompleteDays: s?.incomplete ?? 0,
      leaveDays: s?.leave ?? 0,
      paidLeaveDays: s?.paidLeaveDays ?? 0,
      unpaidLeaveDays: live.unpaidLeaveDays,
      holidayDays: counted.filter(d => d.status === 'Holiday').length,
      weekendDays: counted.filter(d => d.status === 'Weekend').length,
      notJoinedDays: live.notJoinedDays,
      correctedDays: s?.corrected ?? 0,
      graceMinutes: att?.rules.graceMinutes ?? policy.graceMinutes,
      halfDayTime: att?.rules.halfDayTime ?? '13:00',
      halfDayGraceMinutes: att?.rules.halfDayGraceMinutes ?? policy.halfDayGraceMinutes,
      shiftStart: att?.rules.shiftStart ?? policy.shiftStart,
      shiftEnd: att?.rules.shiftEnd ?? policy.shiftEnd,
      divisorDays,
      rounding: policy.rounding,
      freeLateDaysUsed: 0,
      billableLateDays: live.lateDays,
      halfDayAbsents: live.absentDays,
    };

    if (rec && rec.status === 'processed') {
      // Frozen snapshot: exactly what was approved, never recalculated silently.
      const snapNet = money(rec.net_salary);
      const attendanceDeduction = money(rec.attendance_deduction);
      let snapDays: DeductedDay[] = live.deductedDays;
      let snapCounts: Record<string, number> = {};
      try {
        const b = rec.breakdown ? JSON.parse(String(rec.breakdown)) : null;
        if (b && Array.isArray(b.deductedDays)) snapDays = b.deductedDays;
        if (b && b.counts) snapCounts = b.counts;
      } catch { /* old record without breakdown */ }
      const halfDayDeduction = money(rec.half_day_deduction ?? 0);
      const absentDeduction = money(rec.absent_deduction ?? 0);
      const unpaidLeaveDeduction = snapDays.filter(d => d.kind === 'unpaid_leave').reduce((sum, d) => sum + money(d.amount), 0);
      const notJoinedDeduction = snapDays.filter(d => d.kind === 'not_joined').reduce((sum, d) => sum + money(d.amount), 0);
      return {
        ...common,
        ...snapCounts,
        status: 'processed' as const,
        salaryMissing: false,
        basicSalary: money(rec.basic_salary),
        providentFund: money(rec.provident_fund),
        accommodation: money(rec.accommodation),
        compensation: money(rec.compensation ?? compensation),
        configuredAllowances: money(rec.configured_allowances ?? 0),
        configuredDeductions: money(rec.configured_deductions ?? 0),
        taxDeduction: money(rec.tax_deduction ?? 0),
        overtimePay: money(rec.overtime_pay ?? 0),
        componentBreakdown: (() => {
          try {
            const data = JSON.parse(String(rec.breakdown ?? '{}'));
            return Array.isArray(data.componentBreakdown) ? data.componentBreakdown : [];
          } catch { return []; }
        })(),
        lateDeduction: money(rec.late_deduction),
        halfDayDeduction,
        absentDeduction,
        unpaidLeaveDeduction,
        notJoinedDeduction,
        leaveDeduction: money(rec.leave_deduction),
        calculatedDeduction: money(rec.late_deduction) + money(rec.leave_deduction),
        attendanceDeduction,
        isWaived: deductionOverride === 0,
        waiverReason: rec.adjustment_reason ?? undefined,
        deductedDays: snapDays,
        paidDays: Number(snapCounts.paidDays ?? paidDays),
        dailyRate: roundPayroll(money(rec.basic_salary) / Number(snapCounts.divisorDays ?? divisorDays), policy),
        netSalary: snapNet,
        processedAt: rec.processed_at == null ? null : Number(rec.processed_at),
        liveNetSalary: salaryMissing ? null : live.netSalary,
        changedSinceProcessed: !salaryMissing && live.netSalary !== snapNet,
      };
    }

    return {
      ...common,
      status: 'draft' as const,
      salaryMissing,
      basicSalary: money(liveBasic),
      providentFund: money(livePf),
      accommodation: money(liveAccommodation),
      configuredAllowances: live.configuredAllowances,
      configuredDeductions: live.configuredDeductions,
      taxDeduction: live.taxDeduction,
      overtimePay: live.overtimePay,
      componentBreakdown: live.componentBreakdown,
      lateDeduction: live.lateDeduction,
      halfDayDeduction: live.halfDayDeduction,
      absentDeduction: live.absentDeduction,
      notJoinedDeduction: live.notJoinedDeduction,
      leaveDeduction: live.halfDayDeduction + live.absentDeduction + live.unpaidLeaveDeduction + live.notJoinedDeduction + live.upcomingDeduction,
      calculatedDeduction: live.calculatedDeduction,
      attendanceDeduction: live.attendanceDeduction,
      isWaived: deductionOverride === 0 && live.calculatedDeduction - live.upcomingDeduction > 0,
      waiverReason: rec?.adjustment_reason ?? undefined,
      deductedDays: live.deductedDays,
      paidDays,
      dailyRate: live.dailyRate,
      netSalary: salaryMissing ? 0 : live.netSalary,
      processedAt: null,
      liveNetSalary: null,
      changedSinceProcessed: false,
    };
  });
}

/** Records one change in payroll_audit. */
export async function audit(
  db: DbClient,
  entry: { employeeId: number; month: string; action: string; oldValue?: unknown; newValue?: unknown; reason?: string | null; userId: number; email: string },
) {
  const fmt = (v: unknown) => (v === undefined ? null : v === null ? 'none' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  await db.prepare(
    `INSERT INTO payroll_audit (employee_id, payroll_month, action, old_value, new_value, reason, changed_by, changed_by_email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(entry.employeeId, entry.month, entry.action, fmt(entry.oldValue), fmt(entry.newValue), entry.reason ?? null, entry.userId, entry.email, Date.now()).run();
}

/** Kept for older callers; the grace period now comes from Shift settings. */
export function graceFrom(value: string | null | undefined) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 240 ? Math.round(n) : 15;
}
