import type { DbClient } from '@/db';
/**
 * Day-by-day attendance for one or more employees, built STRAIGHT FROM THE BIOMETRIC PUNCHES plus
 * HR corrections. This is the single source used by payroll, the Employee Inspector, the daily email
 * report and the attendance Excel download, so every screen agrees.
 *
 * Rules (set in the admin panel):
 *  - Weekend days     = company rule "attendance.weekend_days" (Leave Settings → Attendance rules). Paid.
 *  - Holidays         = Holidays page. Paid.
 *  - Grace minutes    = Shift settings (e.g. 15 / 20 / 30).
 *  - Half-day time    = company rule "attendance.half_day_cutoff" (e.g. 11:00 / 12:00 / 13:00).
 *  - IN/OUT           = shared office-hours rule (app/lib/attendance/punch-types.ts).
 *
 * A working day is:
 *  - Present      check-in by 9:00 + grace, and a check-out.
 *  - Late         check-in after 9:00 + grace (late minutes counted from 9:00 + grace), and a check-out.
 *  - Half-Day     check-in after the half-day time, and a check-out.
 *  - Incomplete   a check-in OR a check-out is missing  → treated as ABSENT for pay, unless HR corrects it.
 *  - Absent       no punches, no approved leave, no HR correction.
 *  - Leave        approved leave (never deducted).
 *  - Not joined   before the employee's joining date (HR-entered date always wins; punches before it are ignored for pay).
 * HR corrections (Employee Inspector): "Mark present" = paid in full; "Set times" = the given check-in /
 * check-out replace the machine's, and the day is judged normally.
 */
import { photoUrls } from '@/app/lib/employees/photo';
import { karachiDay, karachiMinuteOfDay } from './punch-types';
import { DEFAULT_PAYROLL_POLICY, loadPayrollPolicies, type PayrollPolicy } from '@/app/lib/payroll/policy';

export type DayStatus =
  | 'Present' | 'Late' | 'Half-Day' | 'Incomplete' | 'Absent' | 'Leave' | 'Holiday' | 'Weekend' | 'Upcoming' | 'Not joined';

/** What this day costs in pay. */
export type DayDeduction = 'none' | 'late' | 'half_day' | 'absent' | 'unpaid_leave' | 'not_joined';

export type DayCorrection = {
  kind: 'present' | 'times';
  checkIn: string | null;   // 'HH:MM'
  checkOut: string | null;  // 'HH:MM'
  reason: string;
  by: string | null;
  at: number | null;
};

export type DailyRecord = {
  date: string;          // YYYY-MM-DD
  dayName: string;       // Mon, Tue...
  dayType: 'working' | 'weekend' | 'holiday';
  holidayName: string | null;
  leaveType: string | null;
  leavePayStatus: 'paid' | 'unpaid' | 'mixed' | null;
  unpaidLeaveFraction: number;
  status: DayStatus;
  deduction: DayDeduction;
  checkIn: number | null;   // ms
  checkOut: number | null;  // ms
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;  // information only (time after 6 PM) — not paid
  punchCount: number;
  punches: { at: number; type: 'IN' | 'OUT'; repeat: boolean; device: string | null }[];
  device: string | null;
  correction: DayCorrection | null;
  remarks: string;
};

export type DailySummary = {
  workingDays: number;   // working days up to today (weekends/holidays excluded)
  present: number;       // Present + Late + Half-Day (incl. HR-corrected)
  onTime: number;
  late: number;
  halfDays: number;
  incomplete: number;    // missing check-in/out, not corrected (paid as absent)
  absent: number;
  leave: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  holidays: number;
  weekends: number;
  corrected: number;
  notJoined: number;
  deductibleAbsentDays: number; // absent + incomplete (what payroll deducts as full days)
  totalWorkedMinutes: number;
  totalLateMinutes: number;
  totalOvertimeMinutes: number;
};

export type EmployeeDaily = {
  id: number;
  code: string;
  name: string;
  /** '' when the employee has no profile photo. */
  photoUrl: string;
  company: string;
  companyId: number | null;
  designation: string;
  joinedAt: string | null;
  rules: { graceMinutes: number; halfDayTime: string; halfDayGraceMinutes: number; shiftStart: string; shiftEnd: string; weekendDays: number[] };
  days: DailyRecord[];
  summary: DailySummary;
};

const BREAK_MINUTES = 60;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CHUNK = 80; // D1 allows max 100 bound values per query

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 = Sunday … 6 = Saturday, for a YYYY-MM-DD calendar date. */
export function dayOfWeek(date: string) {
  return new Date(date + 'T00:00:00Z').getUTCDay();
}
function hhmmToMin(v: string) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(v).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function minToHhmm(m: number) {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
/** ms timestamp for HH:MM on a Pakistan calendar date. */
function karachiTimeMs(date: string, hhmm: string) {
  return Date.parse(`${date}T${hhmm}:00+05:00`);
}
function chunks<T>(list: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export async function graceMinutes(db: DbClient) {
  try {
    const row = await db.prepare("SELECT value FROM app_settings WHERE `key` = 'grace_period_minutes'").first<{ value: string }>();
    const n = Number(row?.value);
    return Number.isFinite(n) && n >= 0 && n <= 240 ? Math.round(n) : 15;
  } catch {
    return 15;
  }
}

async function companyRules(db: DbClient, companyIds: number[]) {
  const weekend = new Map<number, number[]>();
  if (!companyIds.length) return { weekend };
  try {
    const rows = await db.prepare(
      `SELECT company_id, rule_key, rule_value FROM company_rules
        WHERE rule_key IN ('attendance.weekend_days')
          AND company_id IN (${companyIds.map(() => '?').join(',')})`,
    ).bind(...companyIds).all<{ company_id: number; rule_key: string; rule_value: string }>();
    for (const r of rows.results ?? []) {
      let v: unknown = r.rule_value;
      try { v = JSON.parse(r.rule_value); } catch { /* plain text value */ }
      if (r.rule_key === 'attendance.weekend_days' && Array.isArray(v)) weekend.set(Number(r.company_id), v.map(Number));
    }
  } catch { /* defaults */ }
  return { weekend };
}

type ScheduledPunch = { punched_at: number; device: string | null; punch_type: 'IN' | 'OUT'; repeat_scan: boolean };

function scheduledWorkDate(timestamp: number, policy: PayrollPolicy) {
  const date = karachiDay(timestamp);
  const start = hhmmToMin(policy.shiftStart) ?? 540;
  const end = hhmmToMin(policy.shiftEnd) ?? 1080;
  const minute = karachiMinuteOfDay(timestamp);
  return end <= start && minute < end ? addDays(date, -1) : date;
}

function punchesByShiftDay(rows: { punched_at: number; device: string | null }[], policy: PayrollPolicy) {
  const byDay = new Map<string, ScheduledPunch[]>();
  const sorted = [...rows].sort((a, b) => a.punched_at - b.punched_at);
  for (const row of sorted) {
    const date = scheduledWorkDate(row.punched_at, policy);
    const list = byDay.get(date) ?? [];
    const previous = list[list.length - 1];
    const repeat = Boolean(previous && row.punched_at - previous.punched_at < 5 * 60 * 1000);
    const punch_type = previous && !repeat ? 'OUT' : previous?.punch_type ?? 'IN';
    list.push({ ...row, punch_type, repeat_scan: repeat });
    byDay.set(date, list);
  }
  // Each day is paid from its earliest non-repeat arrival and latest non-repeat departure.
  // A day with only ONE real punch: it is a check-in if it was made before "shift start + 7 hours"
  // (9:00 → 16:00, same as the live feed's late-arrival limit), otherwise it is a check-out
  // (e.g. a lone 6:09 PM punch = forgot to punch in, not a 6 PM arrival).
  const start = hhmmToMin(policy.shiftStart) ?? 540;
  const arrivalLimit = 7 * 60;
  for (const list of byDay.values()) {
    const unique = list.filter(p => !p.repeat_scan);
    if (unique.length >= 2) {
      unique[0].punch_type = 'IN';
      unique[unique.length - 1].punch_type = 'OUT';
      for (let i = 1; i < unique.length - 1; i++) unique[i].punch_type = 'OUT';
    } else if (unique.length === 1) {
      const sinceStart = (karachiMinuteOfDay(unique[0].punched_at) - start + 1440) % 1440;
      unique[0].punch_type = sinceStart >= arrivalLimit && sinceStart < 20 * 60 ? 'OUT' : 'IN';
    }
    // Repeat scans copy the type of the punch they repeat.
    let last: ScheduledPunch | null = null;
    for (const p of list) {
      if (p.repeat_scan && last) p.punch_type = last.punch_type;
      else last = p;
    }
  }
  return byDay;
}

function scheduledTimeMs(date: string, hhmm: string, policy: PayrollPolicy) {
  const value = hhmmToMin(hhmm) ?? 0;
  const start = hhmmToMin(policy.shiftStart) ?? 540;
  const end = hhmmToMin(policy.shiftEnd) ?? 1080;
  const overnight = end <= start;
  const relative = overnight && value < start ? value + 1440 : value;
  return karachiTimeMs(date, minToHhmm(relative % 1440)) + Math.floor(relative / 1440) * 86400000;
}

/**
 * Builds day-by-day attendance for the given employees between two dates (both included, Pakistan time).
 * The caller is responsible for checking that the user may see these employees.
 */
export async function buildDailyAttendance(
  db: DbClient,
  employeeIds: number[],
  from: string,
  to: string,
): Promise<EmployeeDaily[]> {
  const ids = Array.from(new Set(employeeIds.filter(n => Number.isInteger(n) && n > 0)));
  if (!ids.length) return [];

  // 1) Employees
  const employees: {
    id: number; employee_code: string; full_name: string; company_id: number | null; company: string | null;
    designation: string | null; joined_at: string | null; shift_start: string | null; shift_end: string | null;
  }[] = [];
  for (const part of chunks(ids, CHUNK)) {
    const r = await db.prepare(
      `SELECT e.id, e.employee_code, e.full_name, e.company_id, e.joined_at, e.shift_start, e.shift_end,
              c.name AS company, ds.name AS designation
         FROM employees e
         LEFT JOIN companies c ON c.id = e.company_id
         LEFT JOIN designations ds ON ds.id = e.designation_id
        WHERE e.id IN (${part.map(() => '?').join(',')})`,
    ).bind(...part).all<typeof employees[number]>();
    employees.push(...(r.results ?? []));
  }
  employees.sort((a, b) => String(a.full_name).localeCompare(String(b.full_name)));
  const photos = await photoUrls(db, employees.map(e => Number(e.id)));

  // Include neighboring calendar dates so an overnight shift's after-midnight checkout is loaded.
  const startMs = Date.parse(from + 'T00:00:00+05:00') - 24 * 60 * 60 * 1000;
  const endMs = Date.parse(to + 'T00:00:00+05:00') + 2 * 24 * 60 * 60 * 1000;

  // 2) Punches
  const punchesByEmp = new Map<number, { punched_at: number; device: string | null }[]>();
  for (const part of chunks(ids, CHUNK)) {
    const r = await db.prepare(
      `SELECT p.employee_id, p.punched_at, d.name AS device
         FROM biometric_punches p
         LEFT JOIN biometric_devices d ON d.id = p.device_id
        WHERE p.employee_id IN (${part.map(() => '?').join(',')})
          AND p.punched_at >= ? AND p.punched_at < ?
        ORDER BY p.punched_at ASC`,
    ).bind(...part, startMs, endMs).all<{ employee_id: number; punched_at: number; device: string | null }>();
    for (const p of r.results ?? []) {
      const list = punchesByEmp.get(Number(p.employee_id)) ?? [];
      list.push({ punched_at: Number(p.punched_at), device: p.device });
      punchesByEmp.set(Number(p.employee_id), list);
    }
  }

  // 3) HR corrections (table added by migration 0018 — ignored if not there yet)
  const corrections = new Map<string, DayCorrection>();
  for (const part of chunks(ids, CHUNK)) {
    try {
      const r = await db.prepare(
        `SELECT employee_id, work_date, kind, check_in, check_out, reason, updated_by, updated_at
           FROM attendance_corrections
          WHERE work_date BETWEEN ? AND ? AND employee_id IN (${part.map(() => '?').join(',')})`,
      ).bind(from, to, ...part).all<{
        employee_id: number; work_date: string; kind: string; check_in: string | null; check_out: string | null;
        reason: string; updated_by: string | null; updated_at: number | null;
      }>();
      for (const c of r.results ?? []) {
        corrections.set(`${c.employee_id}|${c.work_date}`, {
          kind: c.kind === 'times' ? 'times' : 'present',
          checkIn: c.check_in && TIME_RE.test(c.check_in) ? c.check_in : null,
          checkOut: c.check_out && TIME_RE.test(c.check_out) ? c.check_out : null,
          reason: c.reason || '',
          by: c.updated_by,
          at: c.updated_at == null ? null : Number(c.updated_at),
        });
      }
    } catch { /* migration 0018 not applied yet */ }
  }

  // 4) Holidays, approved leave, rules
  const leaves: { employee_id: number; leave_type: string; starts_on: string; ends_on: string; is_half_day: number; paid_days: number; unpaid_days: number; total_days: number | null; type_is_paid: number }[] = [];
  for (const part of chunks(ids, CHUNK)) {
    try {
      const r = await db.prepare(
        `SELECT lr.employee_id, lr.leave_type, lr.starts_on, lr.ends_on, lr.is_half_day,
                lr.paid_days, lr.unpaid_days, lr.total_days,
                COALESCE(lt.is_paid, CASE WHEN upper(lr.leave_type) = 'UNPAID' THEN 0 ELSE 1 END) AS type_is_paid
           FROM leave_requests lr LEFT JOIN leave_types lt ON lt.id = lr.leave_type_id
          WHERE lower(lr.status) = 'approved' AND lr.starts_on <= ? AND lr.ends_on >= ?
            AND lr.employee_id IN (${part.map(() => '?').join(',')})`,
      ).bind(to, from, ...part).all<typeof leaves[number]>();
      leaves.push(...(r.results ?? []));
    } catch { /* no leave table */ }
  }

  let holidays: { company_id: number | null; name: string; starts_on: string; ends_on: string }[] = [];
  try {
    const holidayFrom = leaves.reduce((min, l) => l.starts_on < min ? l.starts_on : min, from);
    const holidayTo = leaves.reduce((max, l) => l.ends_on > max ? l.ends_on : max, to);
    const r = await db.prepare(
      'SELECT company_id, name, starts_on, ends_on FROM holidays WHERE starts_on <= ? AND ends_on >= ?',
    ).bind(holidayTo, holidayFrom).all<typeof holidays[number]>();
    holidays = r.results ?? [];
  } catch { /* no holidays table */ }

  const companyIds = Array.from(new Set(employees.map(e => Number(e.company_id)).filter(n => n > 0)));
  const rules = await companyRules(db, companyIds);
  const [policies, globalGrace] = await Promise.all([loadPayrollPolicies(db, companyIds), graceMinutes(db)]);
  const today = karachiDay(Date.now());

  // 5) Day by day
  return employees.map(emp => {
    const companyId = emp.company_id == null ? null : Number(emp.company_id);
    const weekendDays = (companyId && rules.weekend.get(companyId)) || [6, 0];
    const basePolicy = (companyId == null ? undefined : policies.get(companyId)) ?? { ...DEFAULT_PAYROLL_POLICY, graceMinutes: globalGrace };
    const policy: PayrollPolicy = {
      ...basePolicy,
      shiftStart: emp.shift_start && TIME_RE.test(emp.shift_start) ? emp.shift_start : basePolicy.shiftStart,
      shiftEnd: emp.shift_end && TIME_RE.test(emp.shift_end) ? emp.shift_end : basePolicy.shiftEnd,
    };
    const halfDayCutoff = hhmmToMin(policy.halfDayCutoff) ?? 13 * 60;
    const byDay = punchesByShiftDay(punchesByEmp.get(emp.id) ?? [], policy);
    const typed = Array.from(byDay.values()).flat();
    // Joining date: the HR-entered date always wins. Punches never move it earlier.
    // Only when HR has not entered a date (auto-created employee) is the first punch used.
    const firstPunchDay = typed.length ? scheduledWorkDate(typed[0].punched_at, policy) : null;
    const joinedRaw = emp.joined_at && DATE_RE.test(String(emp.joined_at)) ? String(emp.joined_at) : null;
    const joined = joinedRaw ?? firstPunchDay;

    const summary: DailySummary = {
      workingDays: 0, present: 0, onTime: 0, late: 0, halfDays: 0, incomplete: 0, absent: 0, leave: 0,
      paidLeaveDays: 0, unpaidLeaveDays: 0, holidays: 0, weekends: 0, corrected: 0, notJoined: 0, deductibleAbsentDays: 0,
      totalWorkedMinutes: 0, totalLateMinutes: 0, totalOvertimeMinutes: 0,
    };
    const days: DailyRecord[] = [];

    for (let date = from; date <= to; date = addDays(date, 1)) {
      const dow = dayOfWeek(date);
      const holiday = holidays.find(h => (h.company_id == null || Number(h.company_id) === companyId) && h.starts_on <= date && h.ends_on >= date);
      const dayType: DailyRecord['dayType'] = holiday ? 'holiday' : weekendDays.includes(dow) ? 'weekend' : 'working';
      const leave = leaves.find(l => Number(l.employee_id) === emp.id && l.starts_on <= date && l.ends_on >= date) ?? null;
      const halfDayLeave = Boolean(leave && Number(leave.is_half_day));
      const leaveLabel = leave ? `${leave.leave_type}${halfDayLeave ? ' (half day)' : ''}` : null;
      let leavePaidFraction = 0;
      let leaveUnpaidFraction = 0;
      if (leave && dayType === 'working') {
        let paidRemaining = Math.max(0, Number(leave.paid_days) || 0);
        let unpaidRemaining = Math.max(0, Number(leave.unpaid_days) || 0);
        const amountPerDay = halfDayLeave ? 0.5 : 1;
        for (let leaveDate = leave.starts_on; leaveDate <= date; leaveDate = addDays(leaveDate, 1)) {
          const leaveDow = dayOfWeek(leaveDate);
          const leaveHoliday = holidays.some(h => (h.company_id == null || Number(h.company_id) === companyId) && h.starts_on <= leaveDate && h.ends_on >= leaveDate);
          if (weekendDays.includes(leaveDow) || leaveHoliday) continue;
          let paid = Math.min(amountPerDay, paidRemaining);
          let unpaid = Math.min(amountPerDay - paid, unpaidRemaining);
          if (paid + unpaid < amountPerDay && paidRemaining + unpaidRemaining === 0) {
            if (Number(leave.type_is_paid)) paid = amountPerDay;
            else unpaid = amountPerDay;
          }
          if (leaveDate === date) { leavePaidFraction = paid; leaveUnpaidFraction = unpaid; }
          paidRemaining = Math.max(0, paidRemaining - paid);
          unpaidRemaining = Math.max(0, unpaidRemaining - unpaid);
        }
        if (leavePaidFraction + leaveUnpaidFraction === 0) {
          if (Number(leave.type_is_paid)) leavePaidFraction = amountPerDay;
          else leaveUnpaidFraction = amountPerDay;
        }
      }
      const leavePayStatus = leave == null ? null : leavePaidFraction > 0 && leaveUnpaidFraction > 0
        ? 'mixed' as const : leaveUnpaidFraction > 0 ? 'unpaid' as const : 'paid' as const;
      const correction = corrections.get(`${emp.id}|${date}`) ?? null;
      const dayPunches = byDay.get(date) ?? [];

      const rec: DailyRecord = {
        date, dayName: DAY_NAMES[dow], dayType, holidayName: holiday?.name ?? null,
        leaveType: leaveLabel ? `${leaveLabel}${leavePayStatus === 'unpaid' ? ' · unpaid' : leavePayStatus === 'mixed' ? ' · partly unpaid' : ''}` : null,
        leavePayStatus, unpaidLeaveFraction: leaveUnpaidFraction,
        status: 'Absent', deduction: 'none', checkIn: null, checkOut: null, workedMinutes: 0, lateMinutes: 0, overtimeMinutes: 0,
        punchCount: dayPunches.length,
        punches: dayPunches.map(p => ({ at: p.punched_at, type: p.punch_type, repeat: p.repeat_scan, device: p.device })),
        device: dayPunches[0]?.device ?? null,
        correction,
        remarks: '',
      };
      const notes: string[] = [];

      // Machine check-in / check-out, possibly replaced by HR-entered times.
      const firstIn = dayPunches.find(p => p.punch_type === 'IN');
      const outs = dayPunches.filter(p => p.punch_type === 'OUT');
      rec.checkIn = firstIn?.punched_at ?? null;
      rec.checkOut = outs.length ? outs[outs.length - 1].punched_at : null;
      if (correction?.kind === 'times') {
        if (correction.checkIn) rec.checkIn = scheduledTimeMs(date, correction.checkIn, policy);
        if (correction.checkOut) rec.checkOut = scheduledTimeMs(date, correction.checkOut, policy);
      }
      const hasActivity = dayPunches.length > 0 || correction != null;

      if (date > today) {
        rec.status = 'Upcoming';
      } else if (joined && date < joined) {
        rec.status = 'Not joined';
        rec.deduction = 'not_joined';
        notes.push(`Joined on ${joined}`);
        if (dayPunches.length) notes.push(`${dayPunches.length} punch${dayPunches.length === 1 ? '' : 'es'} before the joining date (not paid)`);
        if (correction) notes.push('HR correction ignored: before the joining date');
      } else if (correction?.kind === 'present') {
        rec.status = 'Present';
        notes.push(`Marked present by HR: ${correction.reason}`);
      } else if (hasActivity && dayType === 'working' && !(leave && !halfDayLeave)) {
        const inMin = rec.checkIn ? karachiMinuteOfDay(rec.checkIn) : null;
        const missingIn = rec.checkIn == null;
        const missingOut = rec.checkOut == null && date < today;
        const shiftStartAt = scheduledTimeMs(date, policy.shiftStart, policy);
        const cutoffAt = scheduledTimeMs(date, policy.halfDayCutoff, policy) + policy.halfDayGraceMinutes * 60000;
        if (missingIn || missingOut) {
          rec.status = 'Incomplete';
          notes.push(missingIn && missingOut ? 'No check-in and no check-out' : missingIn ? 'Missing check-in' : 'Missing check-out');
          if (!halfDayLeave) {
            rec.deduction = 'absent';
            notes.push('counted as absent unless HR corrects it');
          }
        } else if (rec.checkIn != null && rec.checkIn > cutoffAt) {
          rec.status = halfDayLeave ? 'Present' : 'Half-Day';
          if (!halfDayLeave) rec.deduction = 'half_day';
          notes.push(`Arrived after the half-day time (${policy.halfDayCutoff}${policy.halfDayGraceMinutes ? ` + ${policy.halfDayGraceMinutes} min grace` : ''})`);
        } else if (inMin != null && rec.checkIn! > shiftStartAt + policy.graceMinutes * 60000) {
          rec.status = 'Late';
          rec.lateMinutes = Math.floor((rec.checkIn! - shiftStartAt - policy.graceMinutes * 60000) / 60000);
          rec.deduction = 'late';
        } else {
          rec.status = 'Present';
        }
        if (rec.checkOut == null && date === today) notes.push('Not checked out yet');
        if (correction?.kind === 'times') notes.push(`Times set by HR: ${correction.reason}`);
        if (halfDayLeave) notes.push(`Approved ${leaveLabel}`);
      } else if (hasActivity && dayType !== 'working') {
        rec.status = 'Present';
        notes.push(dayType === 'weekend' ? 'Worked on a weekend (extra day, nothing deducted)' : `Worked on holiday (${holiday?.name})`);
      } else if (leave) {
        rec.status = 'Leave';
        notes.push(leaveLabel!);
        if (leaveUnpaidFraction > 0) rec.deduction = 'unpaid_leave';
        if (dayPunches.length) notes.push('Punched while on approved leave');
      } else if (dayType === 'holiday') {
        rec.status = 'Holiday';
        notes.push(holiday!.name);
      } else if (dayType === 'weekend') {
        rec.status = 'Weekend';
      } else {
        rec.status = 'Absent';
        if (date < today) {
          rec.deduction = 'absent';
          notes.push('No punch on this day');
        } else {
          notes.push('No punch yet today');
        }
      }

      if (rec.checkIn && rec.checkOut && rec.checkOut > rec.checkIn) {
        rec.workedMinutes = Math.max(0, Math.floor((rec.checkOut - rec.checkIn) / 60000) - BREAK_MINUTES);
      }
      if (rec.checkOut) {
        const shiftEndAt = scheduledTimeMs(date, policy.shiftEnd, policy);
        rec.overtimeMinutes = Math.max(0, Math.floor((rec.checkOut - shiftEndAt) / 60000));
      }
      const repeats = dayPunches.filter(p => p.repeat_scan).length;
      if (repeats) notes.push(`${repeats} repeat scan${repeats === 1 ? '' : 's'} ignored`);
      rec.remarks = notes.join(' · ');

      // Summary (only days up to today)
      if (rec.status !== 'Upcoming') {
        if (dayType === 'working' && rec.status !== 'Not joined') summary.workingDays++;
        if (correction) summary.corrected++;
        switch (rec.status) {
          case 'Weekend': summary.weekends++; break;
          case 'Holiday': summary.holidays++; break;
          case 'Leave': summary.leave++; break;
          case 'Not joined': summary.notJoined++; break;
          case 'Absent': if (rec.deduction === 'absent') summary.absent++; break;
          case 'Incomplete': summary.incomplete++; break;
          case 'Present': summary.present++; summary.onTime++; break;
          case 'Late': summary.present++; summary.late++; break;
          case 'Half-Day': summary.present++; summary.halfDays++; break;
        }
        if (rec.deduction === 'absent') summary.deductibleAbsentDays++;
        if (rec.status === 'Leave') {
          summary.paidLeaveDays += leavePaidFraction;
          summary.unpaidLeaveDays += leaveUnpaidFraction;
        }
        summary.totalWorkedMinutes += rec.workedMinutes;
        if (rec.deduction === 'late') summary.totalLateMinutes += rec.lateMinutes;
        summary.totalOvertimeMinutes += rec.overtimeMinutes;
      }
      days.push(rec);
    }

    return {
      id: emp.id,
      code: emp.employee_code,
      name: emp.full_name,
      photoUrl: photos.get(Number(emp.id)) || '',
      company: emp.company || '',
      companyId,
      designation: emp.designation || '',
      joinedAt: joinedRaw,
      rules: {
        graceMinutes: policy.graceMinutes, halfDayTime: minToHhmm(halfDayCutoff),
        halfDayGraceMinutes: policy.halfDayGraceMinutes, shiftStart: policy.shiftStart, shiftEnd: policy.shiftEnd, weekendDays,
      },
      days,
      summary,
    };
  });
}
