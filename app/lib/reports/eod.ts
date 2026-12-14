import type { DbClient } from '@/db';
import { platformProvider, sendCompanyEmail } from '@/app/lib/email/sender';
import { buildDailyAttendance } from '@/app/lib/attendance/daily';

/**
 * Daily end-of-day (EOD) report: build, render, send, log, schedule.
 *
 * How days are treated:
 *  - Weekend days come from the company's attendance rule "attendance.weekend_days" (default Saturday + Sunday),
 *    the same rule attendance classification uses.
 *  - Holidays come from the Holidays table (company-specific or global).
 *  - On a weekend/holiday, employees without punches are shown as "Off", not "Absent".
 *    Scheduled sending is skipped on those days unless "send on weekends & holidays" is switched on.
 *  - On a working day, an active employee with no punch and no approved leave is listed by name as "Absent (no punch)".
 *  - INACTIVE employees are left out of the report completely (no row, no leave request, no new-joiner line).
 *  - Only APPROVED leave marks someone as "On leave"; pending/rejected requests are listed with their real status.
 *  - Check-in/out, late and half day come straight from the biometric punches (app/lib/attendance/daily.ts,
 *    office-hours IN/OUT rule), the same data as the Employee Inspector and the attendance Excel download.
 */

export type EodRuntime = {
  DB: DbClient;
  RESEND_API_KEY?: string;
  SMTP_RELAY_URL?: string;
  COMMUNICATION_SENDER_NAME?: string;
  COMMUNICATION_SENDER_EMAIL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  EOD_CRON_SECRET?: string;
  EMAIL_SECRET_KEY?: string;
};

export type EodSettings = {
  companyId: number;
  companyName: string;
  enabled: boolean;
  sendTime: string;
  /** Optional second daily send time (null = once a day). */
  sendTime2: string | null;
  timezone: string;
  recipients: string[];
  sendOnNonWorkingDays: boolean;
  updatedBy: string | null;
  updatedAt: number | null;
};

export type EodRow = {
  employeeCode: string;
  name: string;
  designation: string;
  status: string;
  tone: 'green' | 'amber' | 'red' | 'blue' | 'grey';
  checkIn: string;
  checkOut: string;
  lateMinutes: number;
  note: string;
};

export type EodReport = {
  companyId: number;
  companyName: string;
  date: string;
  dateLabel: string;
  timezone: string;
  dayType: 'working' | 'weekend' | 'holiday';
  holidayName: string | null;
  generatedAt: number;
  summary: { total: number; present: number; late: number; halfDay: number; onLeave: number; absent: number; off: number };
  rows: EodRow[];
  leaveRequests: { name: string; leaveType: string; startsOn: string; endsOn: string; status: string; reason: string }[];
  newJoiners: { name: string; employeeCode: string; designation: string; joinedAt: string }[];
};

export type SendResult = {
  status: 'sent' | 'partial' | 'failed' | 'not_configured';
  provider: string;
  accepted: number;
  failed: number;
  results: { to: string; ok: boolean; error?: string }[];
  message: string;
};

export const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/* ------------------------------------------------------------------ time zone helpers */

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** Local date (YYYY-MM-DD) and time (HH:MM) in a time zone. */
export function localNow(tz: string, at = Date.now()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(at)).map(p => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** UTC milliseconds of local midnight for a date in a time zone. */
function localMidnightMs(date: string, tz: string) {
  const guess = Date.parse(date + 'T00:00:00Z');
  const local = localNow(tz, guess);
  const asUtc = Date.parse(`${local.date}T${local.time}:00Z`);
  return guess - (asUtc - guess);
}

function timeIn(ms: number | null | undefined, tz: string) {
  if (!ms) return '';
  return new Date(Number(ms)).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' });
}

function dayOfWeek(date: string) {
  return new Date(date + 'T12:00:00Z').getUTCDay();
}

/* ------------------------------------------------------------------ settings */
// Recipients live in eod_report_recipients (one row per company + address, migration 0020).
// eod_report_settings.recipients (old JSON list) is no longer read or written.

function parseRecipients(value: unknown): string[] {
  try {
    if (Array.isArray(value)) return value.map(v => String(v).trim()).filter(e => EMAIL_RE.test(e));
    const s = String(value ?? '').trim();
    if (!s) return [];
    const list = s.startsWith('[') ? JSON.parse(s) : s.split(',');
    return Array.isArray(list) ? list.map(v => String(v).trim()).filter(e => EMAIL_RE.test(e)) : [];
  } catch {
    return [];
  }
}

function toSettings(row: Record<string, unknown>): EodSettings {
  return {
    companyId: Number(row.company_id ?? row.id),
    companyName: String(row.company_name ?? ''),
    enabled: Boolean(Number(row.enabled ?? 0)),
    sendTime: TIME_RE.test(String(row.send_time)) ? String(row.send_time) : '19:00',
    sendTime2: TIME_RE.test(String(row.send_time_2 ?? '')) ? String(row.send_time_2) : null,
    timezone: isValidTimeZone(String(row.timezone)) ? String(row.timezone) : 'Asia/Karachi',
    recipients: parseRecipients(row.recipients),
    sendOnNonWorkingDays: Boolean(Number(row.send_on_non_working_days ?? 0)),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
    updatedAt: row.updated_at == null ? null : Number(row.updated_at),
  };
}

export async function listSettings(db: DbClient, scope: number | null): Promise<EodSettings[]> {
  const rows = await db.prepare(
    `SELECT c.id, c.name AS company_name, s.company_id, s.enabled, s.send_time, s.send_time_2, s.timezone,
            (SELECT json_group_array(email) FROM (SELECT r.email FROM eod_report_recipients r WHERE r.company_id = c.id ORDER BY r.id)) AS recipients,
            s.send_on_non_working_days, s.updated_by, s.updated_at
       FROM companies c LEFT JOIN eod_report_settings s ON s.company_id = c.id
      WHERE c.is_active = 1${scope != null ? ' AND c.id = ?' : ''}
      ORDER BY c.name`,
  ).bind(...(scope != null ? [scope] : [])).all<Record<string, unknown>>();
  return rows.results.map(r => toSettings({ ...r, company_id: r.id }));
}

export async function getSettings(db: DbClient, companyId: number): Promise<EodSettings | null> {
  const row = await db.prepare(
    `SELECT c.id, c.name AS company_name, s.enabled, s.send_time, s.send_time_2, s.timezone,
            (SELECT json_group_array(email) FROM (SELECT r.email FROM eod_report_recipients r WHERE r.company_id = c.id ORDER BY r.id)) AS recipients,
            s.send_on_non_working_days, s.updated_by, s.updated_at
       FROM companies c LEFT JOIN eod_report_settings s ON s.company_id = c.id WHERE c.id = ?`,
  ).bind(companyId).first<Record<string, unknown>>();
  return row ? toSettings({ ...row, company_id: row.id }) : null;
}

export async function weekendDays(db: DbClient, companyId: number): Promise<number[]> {
  try {
    const row = await db.prepare(
      "SELECT rule_value FROM company_rules WHERE company_id = ? AND rule_key = 'attendance.weekend_days'",
    ).bind(companyId).first<{ rule_value: string }>();
    const v = row ? JSON.parse(row.rule_value) : null;
    return Array.isArray(v) ? v.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6) : [6, 0];
  } catch {
    return [6, 0];
  }
}

export async function holidayOn(db: DbClient, companyId: number, date: string): Promise<string | null> {
  try {
    const row = await db.prepare(
      `SELECT name FROM holidays WHERE (company_id = ? OR company_id IS NULL) AND starts_on <= ? AND ends_on >= ? LIMIT 1`,
    ).bind(companyId, date, date).first<{ name: string }>();
    return row?.name ?? null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ build */

export async function buildEodReport(db: DbClient, companyId: number, date: string, tz: string): Promise<EodReport> {
  const company = await db.prepare('SELECT id, name FROM companies WHERE id = ?').bind(companyId).first<{ id: number; name: string }>();
  if (!company) throw new Error('Company not found.');

  const weekend = await weekendDays(db, companyId);
  const holidayName = await holidayOn(db, companyId, date);
  const dayType: EodReport['dayType'] = holidayName ? 'holiday' : weekend.includes(dayOfWeek(date)) ? 'weekend' : 'working';
  const dayStart = localMidnightMs(date, tz);
  const dayEnd = dayStart + 86400000;

  const [employees, leaves, joiners] = await Promise.all([
    db.prepare(
      `SELECT e.id, e.employee_code, e.full_name, d.name AS designation
         FROM employees e LEFT JOIN designations d ON d.id = e.designation_id
        WHERE e.company_id = ? AND lower(e.status) = 'active' ORDER BY e.full_name`,
    ).bind(companyId).all<{ id: number; employee_code: string; full_name: string; designation: string | null }>(),
    db.prepare(
      `SELECT l.employee_id, l.leave_type, l.starts_on, l.ends_on, l.status, l.reason, l.is_half_day, e.full_name
         FROM leave_requests l JOIN employees e ON e.id = l.employee_id
        WHERE e.company_id = ? AND lower(e.status) = 'active' AND l.starts_on <= ? AND l.ends_on >= ?
        ORDER BY e.full_name`,
    ).bind(companyId, date, date).all<{ employee_id: number; leave_type: string; starts_on: string; ends_on: string; status: string; reason: string | null; is_half_day: number; full_name: string }>(),
    db.prepare(
      `SELECT e.employee_code, e.full_name, e.joined_at, d.name AS designation
         FROM employees e LEFT JOIN designations d ON d.id = e.designation_id
        WHERE e.company_id = ? AND lower(e.status) = 'active' AND (e.joined_at = ? OR (e.created_at >= ? AND e.created_at < ?))
        ORDER BY e.full_name`,
    ).bind(companyId, date, dayStart, dayEnd).all<{ employee_code: string; full_name: string; joined_at: string; designation: string | null }>(),
  ]);

  // Punch-based day record for every active employee (same logic as the Inspector / Excel download).
  const daily = await buildDailyAttendance(db, employees.results.map(e => Number(e.id)), date, date);
  const dayByEmp = new Map(daily.map(d => [d.id, d.days[0]]));
  const approvedLeave = new Map(
    leaves.results.filter(l => String(l.status).toLowerCase() === 'approved').map(l => [l.employee_id, l]),
  );

  const summary = { total: employees.results.length, present: 0, late: 0, halfDay: 0, onLeave: 0, absent: 0, off: 0 };
  const rows: EodRow[] = employees.results.map(e => {
    const leave = approvedLeave.get(e.id);
    const base = { employeeCode: e.employee_code, name: e.full_name, designation: e.designation || '', lateMinutes: 0, note: '' };

    const day = dayByEmp.get(e.id);
    if (day && (day.punchCount > 0 || day.correction) && day.status !== 'Leave') {
      const checkIn = day.checkIn ? timeIn(day.checkIn, tz) : 'No check-in';
      const checkOut = day.checkOut ? timeIn(day.checkOut, tz) : 'Not checked out';
      if (day.status === 'Incomplete') {
        summary.absent++;
        return { ...base, status: 'Incomplete (missing punch)', tone: 'red' as const, checkIn, checkOut,
          note: [day.remarks, 'counts as absent unless HR corrects it'].filter(Boolean).join(' · ') };
      }
      summary.present++;
      const extra = [day.remarks, leave ? 'Punched while on approved leave' : ''].filter(Boolean).join(' · ');
      if (day.dayType !== 'working') {
        return { ...base, status: day.dayType === 'weekend' ? 'Worked (weekend)' : 'Worked (holiday)', tone: 'blue' as const, checkIn, checkOut, note: extra };
      }
      if (day.status === 'Late') {
        summary.late++;
        return { ...base, status: 'Late', tone: 'amber' as const, checkIn, checkOut, lateMinutes: day.lateMinutes, note: extra };
      }
      if (day.status === 'Half-Day') {
        summary.halfDay++;
        return { ...base, status: 'Half day', tone: 'amber' as const, checkIn, checkOut, lateMinutes: day.lateMinutes, note: extra };
      }
      return { ...base, status: 'Present', tone: 'green' as const, checkIn, checkOut, note: extra };
    }
    if (leave) {
      summary.onLeave++;
      return { ...base, status: Number(leave.is_half_day) ? 'Half-day leave' : 'On leave', tone: 'blue' as const, checkIn: '—', checkOut: '—', note: leave.leave_type };
    }
    if (dayType !== 'working') {
      summary.off++;
      return { ...base, status: dayType === 'holiday' ? 'Off (holiday)' : 'Off (weekend)', tone: 'grey' as const, checkIn: '—', checkOut: '—' };
    }
    summary.absent++;
    return { ...base, status: 'Absent (no punch)', tone: 'red' as const, checkIn: '—', checkOut: '—' };
  });

  const order: Record<string, number> = { red: 0, amber: 1, blue: 2, green: 3, grey: 4 };
  rows.sort((x, y) => order[x.tone] - order[y.tone] || x.name.localeCompare(y.name));

  const dateLabel = `${DAY_NAMES[dayOfWeek(date)]}, ${new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}`;

  return {
    companyId,
    companyName: company.name,
    date,
    dateLabel,
    timezone: tz,
    dayType,
    holidayName,
    generatedAt: Date.now(),
    summary,
    rows,
    leaveRequests: leaves.results.map(l => ({
      name: l.full_name, leaveType: l.leave_type, startsOn: l.starts_on, endsOn: l.ends_on,
      status: String(l.status), reason: l.reason || '',
    })),
    newJoiners: joiners.results.map(j => ({ name: j.full_name, employeeCode: j.employee_code, designation: j.designation || '', joinedAt: j.joined_at })),
  };
}

/* ------------------------------------------------------------------ render */

function esc(value: unknown) {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const TONE: Record<EodRow['tone'], [string, string]> = {
  green: ['#dcfce7', '#15803d'],
  amber: ['#fef3c7', '#b45309'],
  red: ['#fee2e2', '#b91c1c'],
  blue: ['#dbeafe', '#1d4ed8'],
  grey: ['#f1f5f9', '#475569'],
};

export function renderEodSubject(r: EodReport) {
  return `Daily Attendance Report — ${r.companyName} — ${r.dateLabel}`;
}

export function renderEodHtml(r: EodReport, opts: { test?: boolean } = {}) {
  const s = r.summary;
  const generated = new Date(r.generatedAt).toLocaleString('en-GB', { timeZone: r.timezone, dateStyle: 'medium', timeStyle: 'short' });
  const banner = r.dayType === 'working' ? '' : `
    <div style="background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;border-radius:8px;padding:10px 14px;margin:0 0 16px;font-size:13px">
      ${r.dayType === 'holiday' ? `Holiday: <b>${esc(r.holidayName)}</b>` : '<b>Weekend</b>'} — employees without punches are shown as Off, not Absent.
    </div>`;
  const testBanner = opts.test ? `
    <div style="background:#fef3c7;border:1px solid #fde68a;color:#92400e;border-radius:8px;padding:10px 14px;margin:0 0 16px;font-size:13px">
      <b>TEST EMAIL</b> — sent only to you from the HRM settings page.
    </div>` : '';
  const stat = (label: string, value: number, color: string) => `
    <td style="padding:6px"><div style="background:#fff;border:1px solid #e2e8f0;border-radius:8px;padding:10px 4px;text-align:center">
      <div style="font-size:20px;font-weight:700;color:${color}">${value}</div>
      <div style="font-size:10px;color:#64748b;font-weight:600;text-transform:uppercase">${label}</div></div></td>`;
  const pill = (row: EodRow) => {
    const [bg, fg] = TONE[row.tone];
    return `<span style="display:inline-block;padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;background:${bg};color:${fg}">${esc(row.status)}${row.lateMinutes ? ` (${row.lateMinutes}m)` : ''}</span>`;
  };
  const th = (t: string) => `<th style="background:#e2e8f0;color:#334155;text-align:left;padding:7px 8px;font-size:12px">${t}</th>`;
  const td = (t: string) => `<td style="padding:7px 8px;border-bottom:1px solid #f1f5f9;font-size:12px;color:#1e293b">${t}</td>`;
  const empty = (cols: number, text: string) => `<tr><td colspan="${cols}" style="padding:14px;text-align:center;color:#64748b;font-size:12px">${text}</td></tr>`;

  const attendanceRows = r.rows.length
    ? r.rows.map(x => `<tr>${td(`<b>${esc(x.name)}</b><br><span style="color:#64748b;font-size:11px">${esc(x.employeeCode)}${x.designation ? ' · ' + esc(x.designation) : ''}</span>`)}${td(esc(x.checkIn))}${td(esc(x.checkOut))}${td(pill(x) + (x.note ? `<br><span style="color:#64748b;font-size:11px">${esc(x.note)}</span>` : ''))}</tr>`).join('')
    : empty(4, 'No active employees in this company.');
  const leaveRows = r.leaveRequests.length
    ? r.leaveRequests.map(l => `<tr>${td(esc(l.name))}${td(esc(l.leaveType))}${td(`${esc(l.startsOn)} → ${esc(l.endsOn)}`)}${td(esc(l.reason) || '—')}${td(esc(l.status))}</tr>`).join('')
    : empty(5, 'No leave requests covering this day.');
  const joinerRows = r.newJoiners.length
    ? r.newJoiners.map(j => `<tr>${td(`<b>${esc(j.name)}</b>`)}${td(esc(j.employeeCode))}${td(esc(j.designation) || '—')}${td(esc(j.joinedAt))}</tr>`).join('')
    : empty(4, 'No new joiners on this day.');

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(renderEodSubject(r))}</title></head>
<body style="margin:0;padding:20px;background:#f8fafc;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#1e293b">
<div style="max-width:720px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden">
  <div style="background:#382665;color:#fff;padding:24px 26px">
    <div style="font-size:20px;font-weight:700">${esc(r.companyName)}</div>
    <div style="font-size:13px;opacity:.9;margin-top:4px">Daily Attendance Report · ${esc(r.dateLabel)}</div>
  </div>
  <div style="padding:22px 24px">
    ${testBanner}${banner}
    <table style="width:100%;border-collapse:collapse;margin-bottom:14px"><tr>
      ${stat('Staff', s.total, '#0f172a')}${stat('Present', s.present, '#16a34a')}${stat('Late', s.late, '#d97706')}
      ${stat('On leave', s.onLeave, '#2563eb')}${stat(r.dayType === 'working' ? 'Absent' : 'Off', r.dayType === 'working' ? s.absent : s.off, r.dayType === 'working' ? '#dc2626' : '#475569')}
    </tr></table>

    <h3 style="font-size:15px;margin:18px 0 8px">1. Attendance</h3>
    <table style="width:100%;border-collapse:collapse"><thead><tr>${th('Employee')}${th('Check-in')}${th('Check-out')}${th('Status')}</tr></thead>
      <tbody>${attendanceRows}</tbody></table>

    <h3 style="font-size:15px;margin:22px 0 8px">2. Leave requests for this day</h3>
    <table style="width:100%;border-collapse:collapse"><thead><tr>${th('Employee')}${th('Type')}${th('Dates')}${th('Reason')}${th('Status')}</tr></thead>
      <tbody>${leaveRows}</tbody></table>

    <h3 style="font-size:15px;margin:22px 0 8px">3. New joiners</h3>
    <table style="width:100%;border-collapse:collapse"><thead><tr>${th('Employee')}${th('Code')}${th('Designation')}${th('Joined')}</tr></thead>
      <tbody>${joinerRows}</tbody></table>
  </div>
  <div style="background:#f1f5f9;border-top:1px solid #e2e8f0;padding:14px 24px;font-size:11px;color:#64748b;text-align:center">
    Generated by HRM at ${esc(generated)} (${esc(r.timezone)}). Times are shown in ${esc(r.timezone)}.
  </div>
</div></body></html>`;
}

export function renderEodText(r: EodReport) {
  const s = r.summary;
  const lines = [
    `${r.companyName} — Daily Attendance Report — ${r.dateLabel}`,
    r.dayType === 'working' ? '' : r.dayType === 'holiday' ? `Holiday: ${r.holidayName}` : 'Weekend',
    `Staff ${s.total} | Present ${s.present} | Late ${s.late} | On leave ${s.onLeave} | ${r.dayType === 'working' ? `Absent ${s.absent}` : `Off ${s.off}`}`,
    '',
    'ATTENDANCE',
    ...r.rows.map(x => `- ${x.name} (${x.employeeCode}): ${x.status}${x.lateMinutes ? ` ${x.lateMinutes}m` : ''}, in ${x.checkIn}, out ${x.checkOut}${x.note ? ` — ${x.note}` : ''}`),
    '',
    'LEAVE REQUESTS',
    ...(r.leaveRequests.length ? r.leaveRequests.map(l => `- ${l.name}: ${l.leaveType} ${l.startsOn} to ${l.endsOn} (${l.status})`) : ['- none']),
    '',
    'NEW JOINERS',
    ...(r.newJoiners.length ? r.newJoiners.map(j => `- ${j.name} (${j.employeeCode})`) : ['- none']),
  ];
  return lines.filter((l, i) => l !== '' || i > 2).join('\n');
}

/* ------------------------------------------------------------------ send */

export function emailProvider(rt: EodRuntime) {
  return platformProvider(rt);
}

/* ------------------------------------------------------------------ run + log */

export type LogEntry = {
  id: number; companyId: number; reportDate: string; kind: string; status: string; provider: string | null;
  recipients: string[]; accepted: number; failed: number; results: SendResult['results']; message: string | null;
  attempt: number; retryOf: number | null; triggeredBy: string | null; createdAt: number;
};

function toLog(row: Record<string, unknown>): LogEntry {
  let results: SendResult['results'] = [];
  try { results = row.results ? JSON.parse(String(row.results)) : []; } catch { results = []; }
  return {
    id: Number(row.id), companyId: Number(row.company_id), reportDate: String(row.report_date), kind: String(row.kind),
    status: String(row.status), provider: row.provider ? String(row.provider) : null, recipients: parseRecipients(row.recipients),
    accepted: Number(row.accepted ?? 0), failed: Number(row.failed ?? 0), results, message: row.message ? String(row.message) : null,
    attempt: Number(row.attempt ?? 1), retryOf: row.retry_of == null ? null : Number(row.retry_of),
    triggeredBy: row.triggered_by ? String(row.triggered_by) : null, createdAt: Number(row.created_at),
  };
}

export async function writeLog(db: DbClient, e: Omit<LogEntry, 'id' | 'createdAt'>) {
  const res = await db.prepare(
    `INSERT INTO eod_report_log (company_id, report_date, kind, status, provider, recipients, accepted, failed, results, message, attempt, retry_of, triggered_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    e.companyId, e.reportDate, e.kind, e.status, e.provider, JSON.stringify(e.recipients), e.accepted, e.failed,
    JSON.stringify(e.results), e.message, e.attempt, e.retryOf, e.triggeredBy, Date.now(),
  ).run();
  return Number(res.meta.last_row_id);
}

export async function getLog(db: DbClient, id: number) {
  const row = await db.prepare('SELECT * FROM eod_report_log WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return row ? toLog(row) : null;
}

export async function listLog(db: DbClient, companyId: number, limit = 30) {
  const rows = await db.prepare('SELECT * FROM eod_report_log WHERE company_id = ? ORDER BY created_at DESC LIMIT ?')
    .bind(companyId, limit).all<Record<string, unknown>>();
  return rows.results.map(toLog);
}

/** Builds, sends and logs one report. */
export async function runReport(
  rt: EodRuntime,
  opts: { companyId: number; date: string; kind: 'scheduled' | 'manual' | 'test' | 'retry' | 'scheduled_2' | 'retry_2'; recipients: string[]; triggeredBy: string; attempt?: number; retryOf?: number | null },
) {
  const settings = await getSettings(rt.DB, opts.companyId);
  if (!settings) throw new Error('Company not found.');
  const report = await buildEodReport(rt.DB, opts.companyId, opts.date, settings.timezone);
  const subject = (opts.kind === 'test' ? '[TEST] ' : '') + renderEodSubject(report);
  const result = opts.recipients.length
    ? await sendCompanyEmail(rt, opts.companyId, {
        to: opts.recipients, subject, html: renderEodHtml(report, { test: opts.kind === 'test' }), text: renderEodText(report),
      })
    : { status: 'failed' as const, provider: 'none', accepted: 0, failed: 0, results: [] as SendResult['results'], message: 'No recipients configured.' };
  const id = await writeLog(rt.DB, {
    companyId: opts.companyId, reportDate: opts.date, kind: opts.kind, status: result.status, provider: result.provider,
    recipients: opts.recipients, accepted: result.accepted, failed: result.failed, results: result.results, message: result.message,
    attempt: opts.attempt ?? 1, retryOf: opts.retryOf ?? null, triggeredBy: opts.triggeredBy,
  });
  return { logId: id, ...result };
}

/* ------------------------------------------------------------------ scheduler tick */

const MAX_AUTO_ATTEMPTS = 3;
const RETRY_AFTER_MS = 15 * 60 * 1000;

/**
 * Called every few minutes by the scheduler worker.
 * For each enabled company: once its local time passes the send time, send today's report once.
 * Failed sends are retried automatically (up to 3 attempts, 15 minutes apart).
 */
export async function schedulerTick(rt: EodRuntime, now = Date.now()) {
  await rt.DB.prepare(
    `INSERT INTO app_settings (\`key\`, value) VALUES ('eod_scheduler_last_tick', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)`,
  ).bind(String(now)).run();

  const outcomes: { companyId: number; action: string }[] = [];
  for (const s of await listSettings(rt.DB, null)) {
    if (!s.enabled) continue;
    const local = localNow(s.timezone, now);
    // Slot 1 = first send time (log kinds scheduled/retry), slot 2 = second send time (scheduled_2/retry_2).
    const slots = [
      { time: s.sendTime, kinds: ['scheduled', 'retry'] as const },
      ...(s.sendTime2 && s.sendTime2 !== s.sendTime ? [{ time: s.sendTime2, kinds: ['scheduled_2', 'retry_2'] as const }] : []),
    ];
    for (const slot of slots) {
      const tag = `${s.companyId}@${slot.time}`;
      if (local.time < slot.time) { outcomes.push({ companyId: s.companyId, action: `not yet (${slot.time})` }); continue; }
      // Settings saved today AFTER this send time had already passed: don't "catch up" now, start tomorrow.
      if (s.updatedAt) {
        const saved = localNow(s.timezone, Number(s.updatedAt));
        if (saved.date === local.date && saved.time > slot.time) {
          outcomes.push({ companyId: s.companyId, action: `starts tomorrow (${tag})` });
          continue;
        }
      }

      const allPrior = (await rt.DB.prepare(
        `SELECT status, attempt, created_at FROM eod_report_log
          WHERE company_id = ? AND report_date = ? AND kind IN (?, ?) ORDER BY created_at DESC`,
      ).bind(s.companyId, local.date, slot.kinds[0], slot.kinds[1]).all<{ status: string; attempt: number; created_at: number }>()).results;
      // Delivered today = done. Failed / skipped attempts made BEFORE the settings were last saved don't block.
      const savedAt = Number(s.updatedAt || 0);
      const prior = allPrior.filter(p => ['sent', 'partial'].includes(p.status) || Number(p.created_at) >= savedAt);

      if (prior.some(p => ['sent', 'partial', 'skipped'].includes(p.status))) { outcomes.push({ companyId: s.companyId, action: `done (${tag})` }); continue; }
      if (prior.length >= MAX_AUTO_ATTEMPTS) { outcomes.push({ companyId: s.companyId, action: `gave up (${tag})` }); continue; }
      if (prior.length && now - Number(prior[0].created_at) < RETRY_AFTER_MS) { outcomes.push({ companyId: s.companyId, action: `waiting to retry (${tag})` }); continue; }

      if (!s.sendOnNonWorkingDays && !prior.length) {
        const holiday = await holidayOn(rt.DB, s.companyId, local.date);
        const weekend = (await weekendDays(rt.DB, s.companyId)).includes(dayOfWeek(local.date));
        if (holiday || weekend) {
          await writeLog(rt.DB, {
            companyId: s.companyId, reportDate: local.date, kind: slot.kinds[0], status: 'skipped', provider: null,
            recipients: s.recipients, accepted: 0, failed: 0, results: [],
            message: holiday ? `Not sent: holiday (${holiday}).` : 'Not sent: weekend.', attempt: 1, retryOf: null, triggeredBy: 'scheduler',
          });
          outcomes.push({ companyId: s.companyId, action: `skipped, non-working day (${tag})` });
          continue;
        }
      }

      const result = await runReport(rt, {
        companyId: s.companyId, date: local.date, kind: prior.length ? slot.kinds[1] : slot.kinds[0],
        recipients: s.recipients, triggeredBy: 'scheduler', attempt: prior.length + 1,
      });
      outcomes.push({ companyId: s.companyId, action: `${result.status} (${tag})` });
    }
  }
  return outcomes;
}