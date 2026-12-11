import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1, type D1AuthOk } from '@/app/lib/auth/d1-guard';
import { DATE_RE, TIME_RE } from '@/app/lib/attendance/daily';
import { karachiDay } from '@/app/lib/attendance/punch-types';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/**
 * HR attendance corrections (Employee Inspector → click a day).
 *
 *  PUT    /api/attendance/corrections  { employeeId, date, kind: 'present' | 'times', checkIn?, checkOut?, reason }
 *  DELETE /api/attendance/corrections?employeeId=1&date=2026-09-10      (back to the machine's punches)
 *
 *  - HR admins only; company admins only for their own company's employees.
 *  - Not allowed for future dates, or for a month whose payroll is already processed (reopen it first).
 *  - Every change is written to payroll_audit (who, when, before, after, reason).
 */

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

async function guard(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return { response: auth.response } as const;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) return { response: bad('Only HR administrators can correct attendance.', 403) } as const;
  return { auth } as const;
}

async function employeeAllowed(auth: D1AuthOk, employeeId: number) {
  const row = await runtime.DB.prepare('SELECT id, company_id, full_name FROM employees WHERE id = ?')
    .bind(employeeId).first<{ id: number; company_id: number; full_name: string }>();
  if (!row) return null;
  if (auth.scope !== null && Number(row.company_id) !== auth.scope) return null;
  return row;
}

async function monthProcessed(employeeId: number, date: string) {
  const row = await runtime.DB.prepare(
    "SELECT status FROM salary_records WHERE employee_id = ? AND payroll_month = ? AND status = 'processed'",
  ).bind(employeeId, date.slice(0, 7)).first<{ status: string }>();
  return Boolean(row);
}

async function writeAudit(auth: D1AuthOk, employeeId: number, date: string, action: string, oldValue: unknown, newValue: unknown, reason: string) {
  try {
    await runtime.DB.prepare(
      `INSERT INTO payroll_audit (employee_id, payroll_month, action, old_value, new_value, reason, changed_by, changed_by_email, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      employeeId, date.slice(0, 7), action,
      oldValue == null ? 'none' : JSON.stringify(oldValue), newValue == null ? 'none' : JSON.stringify(newValue),
      reason || null, auth.user.id, auth.user.email, Date.now(),
    ).run();
  } catch { /* audit table missing: never block the correction */ }
}

export async function PUT(request: Request) {
  const g = await guard(request);
  if ('response' in g) return g.response;
  const { auth } = g;

  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return bad('Invalid request.');
  }
  const employeeId = Number(b.employeeId);
  const date = String(b.date || '');
  const kind = b.kind === 'times' ? 'times' : b.kind === 'present' ? 'present' : '';
  const checkIn = String(b.checkIn || '').trim() || null;
  const checkOut = String(b.checkOut || '').trim() || null;
  const reason = String(b.reason || '').trim().slice(0, 300);

  const fields: Record<string, string> = {};
  if (!DATE_RE.test(date)) fields.date = 'Invalid date.';
  else if (date > karachiDay(Date.now())) fields.date = 'You cannot correct a future day.';
  if (!kind) fields.kind = 'Choose "Mark present" or "Set times".';
  if (kind === 'times') {
    if (!checkIn && !checkOut) fields.checkIn = 'Enter a check-in time, a check-out time, or both.';
    if (checkIn && !TIME_RE.test(checkIn)) fields.checkIn = 'Use HH:MM, e.g. 09:05.';
    if (checkOut && !TIME_RE.test(checkOut)) fields.checkOut = 'Use HH:MM, e.g. 18:00.';
    if (checkIn && checkOut && TIME_RE.test(checkIn) && TIME_RE.test(checkOut) && checkOut <= checkIn) fields.checkOut = 'Check-out must be after check-in.';
  }
  if (reason.length < 3) fields.reason = 'Please write a short reason (e.g. "forgot to punch out, confirmed by manager").';
  if (Object.keys(fields).length) return NextResponse.json({ error: 'Please correct the highlighted fields.', fields }, { status: 400 });

  const emp = await employeeAllowed(auth, employeeId);
  if (!emp) return bad('Employee not found.', 404);
  if (await monthProcessed(employeeId, date)) {
    return bad(`Payroll for ${date.slice(0, 7)} is already processed for ${emp.full_name}. Reopen that month first.`, 409);
  }

  const now = Date.now();
  try {
    const before = await runtime.DB.prepare(
      'SELECT kind, check_in, check_out, reason FROM attendance_corrections WHERE employee_id = ? AND work_date = ?',
    ).bind(employeeId, date).first<Record<string, unknown>>();
    await runtime.DB.prepare(
      `INSERT INTO attendance_corrections (employee_id, work_date, kind, check_in, check_out, reason, created_by, created_at, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(employee_id, work_date) DO UPDATE SET
         kind = excluded.kind, check_in = excluded.check_in, check_out = excluded.check_out, reason = excluded.reason,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).bind(
      employeeId, date, kind, kind === 'times' ? checkIn : null, kind === 'times' ? checkOut : null, reason,
      auth.user.email, now, auth.user.email, now,
    ).run();
    await writeAudit(auth, employeeId, date, 'attendance_corrected', before ?? null,
      { date, kind, checkIn: kind === 'times' ? checkIn : null, checkOut: kind === 'times' ? checkOut : null }, reason);
  } catch (error) {
    const msg = String((error as Error)?.message || error);
    if (/no such table/i.test(msg)) return bad('Attendance corrections are not set up yet: apply database migration 0018 first.', 503);
    return bad('Could not save the correction: ' + msg.slice(0, 200), 500);
  }
  return NextResponse.json({
    success: true,
    message: kind === 'present'
      ? `${date}: ${emp.full_name} marked present (paid in full).`
      : `${date}: times set for ${emp.full_name}${checkIn ? `, in ${checkIn}` : ''}${checkOut ? `, out ${checkOut}` : ''}.`,
  });
}

export async function DELETE(request: Request) {
  const g = await guard(request);
  if ('response' in g) return g.response;
  const { auth } = g;
  const url = new URL(request.url);
  const employeeId = Number(url.searchParams.get('employeeId'));
  const date = String(url.searchParams.get('date') || '');
  if (!DATE_RE.test(date)) return bad('Invalid date.');

  const emp = await employeeAllowed(auth, employeeId);
  if (!emp) return bad('Employee not found.', 404);
  if (await monthProcessed(employeeId, date)) {
    return bad(`Payroll for ${date.slice(0, 7)} is already processed for ${emp.full_name}. Reopen that month first.`, 409);
  }
  try {
    const before = await runtime.DB.prepare(
      'SELECT kind, check_in, check_out, reason FROM attendance_corrections WHERE employee_id = ? AND work_date = ?',
    ).bind(employeeId, date).first<Record<string, unknown>>();
    if (!before) return NextResponse.json({ success: true, message: 'There was no correction for this day.' });
    await runtime.DB.prepare('DELETE FROM attendance_corrections WHERE employee_id = ? AND work_date = ?').bind(employeeId, date).run();
    await writeAudit(auth, employeeId, date, 'attendance_correction_removed', before, null, 'Correction removed');
  } catch (error) {
    return bad('Could not remove the correction: ' + String((error as Error)?.message || error).slice(0, 200), 500);
  }
  return NextResponse.json({ success: true, message: `${date}: correction removed for ${emp.full_name}; the machine's punches apply again.` });
}
