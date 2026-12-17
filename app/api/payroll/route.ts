import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1, type D1AuthOk } from '@/app/lib/auth/d1-guard';
import { MONTH_RE, audit, buildPayroll } from '@/app/lib/payroll/engine';
import { employeeIdsOnDevice, readDeviceFilter } from '@/app/lib/biometric/device-filter';
import { applyLoans, recordRepayments, undoRepayments } from '@/app/lib/payroll/loans';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

function currentMonthPk() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).format(new Date());
}

function isPayrollAdmin(auth: D1AuthOk) {
  return auth.user.role !== 'employee';
}

/** GET /api/payroll?month=YYYY-MM&grace=15 — company payroll register (admins only). */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isPayrollAdmin(auth)) {
    return NextResponse.json({ error: 'Employees can view their own payslips at /api/payroll/my.' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const month = searchParams.get('month') || currentMonthPk();
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Invalid month. Use YYYY-MM.' }, { status: 400 });

  // Optional biometric device filter (?deviceId=X). It only narrows what is SHOWN;
  // Process / Reopen (POST) never look at it.
  const filter = await readDeviceFilter(runtime.DB, new URL(request.url), auth.scope);
  if (!filter.ok) return filter.response;

  try {
    let payroll = await buildPayroll(runtime.DB, { month, scope: auth.scope });
    // Grace comes from Shift settings on the server (no longer from the browser).
    const graceMinutes = payroll[0]?.graceMinutes ?? 15;
    if (filter.device) {
      const onDevice = await employeeIdsOnDevice(runtime.DB, filter.device);
      payroll = payroll.filter(r => onDevice.has(Number(r.employeeId)));
    }
    // Show the admin Employee ID (staff_id), never the machine code (ZK-D4-x).
    const ids = await runtime.DB.prepare('SELECT id, staff_id FROM employees').all<{ id: number; staff_id: string | null }>();
    const staff = new Map((ids.results || []).map(r => [Number(r.id), r.staff_id || '']));
    payroll = payroll.map(r => ({ ...r, employeeCode: staff.get(Number(r.employeeId)) || '' }));
    // Support is added and loan installments taken off (drafts: now; processed: already inside the saved net pay).
    const withLoans = await applyLoans(runtime.DB, payroll, month);
    return NextResponse.json({ payroll: withLoans, month, graceMinutes });
  } catch (error) {
    console.error('[GET /api/payroll]', error);
    return NextResponse.json(
      { error: 'Payroll could not be calculated: ' + ((error as Error)?.message || 'unknown error') },
      { status: 500 },
    );
  }
}

type ActionBody = {
  action?: string;
  month?: string;
  employeeId?: number;
  employeeIds?: number[];
  /** process / reopen only: super admin can limit the action to one company (by name). Ignored for company admins. */
  company?: string;
  amount?: number | null;
  reason?: string;
  grace?: number;
  basicSalary?: number;
  providentFund?: number;
  accommodation?: number;
  effectiveMonth?: string;
};

function bad(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

async function employeeInScope(auth: D1AuthOk, employeeId: number) {
  const row = await runtime.DB.prepare('SELECT id, company_id, full_name FROM employees WHERE id = ?')
    .bind(employeeId).first<{ id: number; company_id: number; full_name: string }>();
  if (!row) return null;
  if (auth.scope !== null && row.company_id !== auth.scope) return null;
  return row;
}

async function monthRecord(employeeId: number, month: string) {
  return runtime.DB.prepare('SELECT * FROM salary_records WHERE employee_id = ? AND payroll_month = ?')
    .bind(employeeId, month).first<Record<string, any>>();
}

/** Creates the month's draft record if missing (placeholders; drafts are always recalculated). */
async function ensureDraft(employeeId: number, month: string) {
  await runtime.DB.prepare(
    `INSERT IGNORE INTO salary_records (employee_id, payroll_month, basic_salary, net_salary, status)
     VALUES (?, ?, 0, 0, 'draft')`,
  ).bind(employeeId, month).run();
}

/**
 * POST /api/payroll  { action, ... }
 *  bonus        { month, employeeId, amount, reason }          one-month bonus (0 removes it)
 *  compensation { month, employeeId, amount, reason }          one-month compensation, e.g. for extra hours (0 removes it)
 *  deduction    { month, employeeId, amount|null, reason }     waive/adjust this month's attendance deduction (null = back to calculated)
 *  basic_month  { month, employeeId, amount|null, reason }     different basic for THIS month only (null = use ongoing salary)
 *  base_salary  { employeeId, basicSalary, providentFund, accommodation, effectiveMonth, reason }
 *                                                               change the ongoing salary from a month onward
 *  process      { month, grace, employeeIds? }                 freeze the month (all or selected employees)
 *  reopen       { month, reason, employeeIds? }                unlock a processed month for corrections
 */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isPayrollAdmin(auth)) return bad('Forbidden', 403);

  let body: ActionBody;
  try {
    body = (await request.json()) as ActionBody;
  } catch {
    return bad('Invalid request.');
  }

  // Old page versions posted { month, records } — that is no longer accepted because it trusted browser amounts.
  if (!body.action) return bad('Please refresh the Payroll page (an older version of the page is open).');

  const who = { userId: auth.user.id, email: auth.user.email };
  const reason = String(body.reason ?? '').trim();
  const now = Date.now();

  try {
    if (body.action === 'base_salary') {
      const employeeId = Number(body.employeeId);
      const emp = await employeeInScope(auth, employeeId);
      if (!emp) return bad('Employee not found.', 404);
      const effectiveMonth = String(body.effectiveMonth || '');
      if (!MONTH_RE.test(effectiveMonth)) return bad('Choose the month the new salary starts from.');
      const basic = Number(body.basicSalary);
      const pf = Number(body.providentFund ?? 0);
      const accommodation = Number(body.accommodation ?? 0);
      if (!(basic > 0) || pf < 0 || accommodation < 0 || !Number.isFinite(pf) || !Number.isFinite(accommodation)) {
        return bad('Enter a basic salary above 0, and provident fund / accommodation of 0 or more.');
      }
      if (!reason) return bad('Please give a reason for the salary change.');

      const previous = await runtime.DB.prepare(
        `SELECT basic_salary, provident_fund, accommodation, effective_month FROM employee_salary
          WHERE employee_id = ? AND effective_month <= ? ORDER BY effective_month DESC, id DESC LIMIT 1`,
      ).bind(employeeId, effectiveMonth).first<Record<string, number | string>>();

      await runtime.DB.prepare(
        `INSERT INTO employee_salary (employee_id, basic_salary, provident_fund, accommodation, effective_month, reason, changed_by, changed_by_email, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(employeeId, basic, pf, accommodation, effectiveMonth, reason, who.userId, who.email, now).run();

      await audit(runtime.DB, {
        employeeId, month: effectiveMonth, action: 'ongoing_salary_changed', reason, ...who,
        oldValue: previous ? { basic: previous.basic_salary, providentFund: previous.provident_fund, accommodation: previous.accommodation } : null,
        newValue: { basic, providentFund: pf, accommodation, from: effectiveMonth },
      });

      const processedLater = await runtime.DB.prepare(
        `SELECT COUNT(*) AS n FROM salary_records WHERE employee_id = ? AND payroll_month >= ? AND status = 'processed'`,
      ).bind(employeeId, effectiveMonth).first<{ n: number }>();
      return NextResponse.json({
        success: true,
        message: `Ongoing salary for ${emp.full_name} set to Rs ${basic.toLocaleString()} from ${effectiveMonth}.`,
        processedMonthsUnchanged: processedLater?.n ?? 0,
      });
    }

    const month = String(body.month || '');
    if (!MONTH_RE.test(month)) return bad('Invalid month. Use YYYY-MM.');

    if (body.action === 'bonus' || body.action === 'compensation' || body.action === 'deduction' || body.action === 'basic_month') {
      if (body.action === 'deduction' && auth.user.role !== 'super_admin' && auth.scope) {
        const ent = await loadCompanyEntitlement(auth.scope);
        if (ent?.planCode === 'starter') {
          return bad('Attendance deduction formulas require Business or Enterprise plan.', 403);
        }
      }
      const employeeId = Number(body.employeeId);
      const emp = await employeeInScope(auth, employeeId);
      if (!emp) return bad('Employee not found.', 404);
      if (!reason) return bad('Please give a reason.');

      const existing = await monthRecord(employeeId, month);
      if (existing?.status === 'processed') {
        return bad(`${month} is already processed for ${emp.full_name}. Reopen it first to make changes.`, 409);
      }

      const raw = body.amount;
      const amount = raw === null || raw === undefined || (raw as unknown) === '' ? null : Number(raw);
      if (amount !== null && (!Number.isFinite(amount) || amount < 0)) return bad('Amount must be 0 or more.');

      await ensureDraft(employeeId, month);

      if (body.action === 'bonus') {
        const value = amount ?? 0;
        await runtime.DB.prepare(
          `UPDATE salary_records SET benefits = ?, bonus_reason = ?, updated_by = ?, updated_at = ? WHERE employee_id = ? AND payroll_month = ?`,
        ).bind(value, value > 0 ? reason : null, who.userId, now, employeeId, month).run();
        await audit(runtime.DB, { employeeId, month, action: 'bonus', oldValue: Number(existing?.benefits ?? 0), newValue: value, reason, ...who });
      } else if (body.action === 'compensation') {
        const value = amount ?? 0;
        await runtime.DB.prepare(
          `UPDATE salary_records SET compensation = ?, compensation_reason = ?, updated_by = ?, updated_at = ? WHERE employee_id = ? AND payroll_month = ?`,
        ).bind(value, value > 0 ? reason : null, who.userId, now, employeeId, month).run();
        await audit(runtime.DB, { employeeId, month, action: 'compensation', oldValue: Number(existing?.compensation ?? 0), newValue: value, reason, ...who });
      } else if (body.action === 'deduction') {
        await runtime.DB.prepare(
          `UPDATE salary_records SET deduction_override = ?, adjustment_reason = ?, updated_by = ?, updated_at = ? WHERE employee_id = ? AND payroll_month = ?`,
        ).bind(amount, amount === null ? null : reason, who.userId, now, employeeId, month).run();
        await audit(runtime.DB, {
          employeeId, month, action: amount === null ? 'deduction_override_removed' : 'deduction_override',
          oldValue: existing?.deduction_override ?? null, newValue: amount, reason, ...who,
        });
      } else {
        if (amount !== null && amount <= 0) return bad('Basic salary must be above 0.');
        await runtime.DB.prepare(
          `UPDATE salary_records SET basic_override = ?, updated_by = ?, updated_at = ? WHERE employee_id = ? AND payroll_month = ?`,
        ).bind(amount, who.userId, now, employeeId, month).run();
        await audit(runtime.DB, {
          employeeId, month, action: amount === null ? 'month_basic_removed' : 'month_basic',
          oldValue: existing?.basic_override ?? null, newValue: amount, reason, ...who,
        });
      }
      return NextResponse.json({ success: true });
    }

    // Super admin: optionally act on one company only. Company admins are always limited to their own company.
    const onlyCompany = auth.scope === null && body.company && body.company !== 'All companies' && body.company !== 'All Companies'
      ? String(body.company)
      : null;

    if (body.action === 'process') {
      // A month that hasn't started yet has no worked days to pay.
      const nowMonth = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
      if (month > nowMonth) return bad(`${month} has not started yet. Payroll can only be processed up to today.`, 400);
      const rows = (await buildPayroll(runtime.DB, { month, scope: auth.scope }))
        .filter(r => !onlyCompany || (r as { company?: string }).company === onlyCompany);
      const wanted = Array.isArray(body.employeeIds) && body.employeeIds.length ? new Set(body.employeeIds.map(Number)) : null;
      const targets = rows.filter(r => r.status === 'draft' && (!wanted || wanted.has(r.employeeId)));
      const missing = targets.filter(r => r.salaryMissing);
      // Loan installments are taken off net pay and saved as repayments.
      const ready = await applyLoans(runtime.DB, targets.filter(r => !r.salaryMissing), month);

      for (const r of ready) {
        await ensureDraft(r.employeeId, month);
        await runtime.DB.prepare(
          `UPDATE salary_records SET basic_salary = ?, provident_fund = ?, accommodation = ?, benefits = ?, compensation = ?,
             configured_allowances = ?, configured_deductions = ?, tax_deduction = ?, overtime_pay = ?,
             attendance_deduction = ?, late_deduction = ?, leave_deduction = ?, half_day_deduction = ?, absent_deduction = ?,
             overtime_compensation = ?, overtime_hours = ?, breakdown = ?, loan_deduction = ?, support_amount = ?,
             net_salary = ?, grace_minutes = ?, status = 'processed', processed_at = ?, updated_by = ?, updated_at = ?
           WHERE employee_id = ? AND payroll_month = ?`,
        ).bind(
          r.basicSalary, r.providentFund, r.accommodation, r.bonus, r.compensation,
          r.configuredAllowances, r.configuredDeductions, r.taxDeduction, r.overtimePay,
          r.attendanceDeduction, r.lateDeduction, r.leaveDeduction, r.halfDayDeduction, r.absentDeduction,
          r.overtimePay,
          r.overtimeHours,
          JSON.stringify({
            deductedDays: r.deductedDays,
            componentBreakdown: r.componentBreakdown,
            policy: {
              divisorDays: r.divisorDays, rounding: r.rounding, shiftStart: r.shiftStart, shiftEnd: r.shiftEnd,
              graceMinutes: r.graceMinutes, halfDayTime: r.halfDayTime, halfDayGraceMinutes: r.halfDayGraceMinutes,
            },
            counts: {
              calendarDays: r.calendarDays, workingDays: r.workingDays, presentDays: r.presentDays, totalLateDays: r.totalLateDays,
              totalLateMinutes: r.totalLateMinutes, totalHalfDays: r.totalHalfDays, absentDays: r.absentDays,
              incompleteDays: r.incompleteDays, leaveDays: r.leaveDays, paidLeaveDays: r.paidLeaveDays,
              unpaidLeaveDays: r.unpaidLeaveDays, holidayDays: r.holidayDays, weekendDays: r.weekendDays,
              notJoinedDays: r.notJoinedDays, correctedDays: r.correctedDays, paidDays: r.paidDays,
              divisorDays: r.divisorDays, rounding: r.rounding,
              graceMinutes: r.graceMinutes,
            },
            loans: r.loanDetails,
            support: r.supportDetails,
          }),
          r.loanDeduction,
          r.supportAmount,
          r.netSalary, r.graceMinutes, now, who.userId, now, r.employeeId, month,
        ).run();
        await recordRepayments(runtime.DB, r.employeeId, month, r.loanDetails);
        await audit(runtime.DB, { employeeId: r.employeeId, month, action: 'processed', newValue: { net: r.netSalary, basic: r.basicSalary, loan: r.loanDeduction, support: r.supportAmount }, ...who });
      }
      return NextResponse.json({
        success: true,
        processed: ready.length,
        skipped: missing.map(r => ({ employeeId: r.employeeId, name: r.employeeName })),
        alreadyProcessed: rows.filter(r => r.status === 'processed').length,
      });
    }

    if (body.action === 'reopen') {
      if (!reason) return bad('Please give a reason for reopening the month.');
      const wanted = Array.isArray(body.employeeIds) && body.employeeIds.length ? body.employeeIds.map(Number) : null;
      const reopenBinds: (string | number)[] = [month];
      let reopenWhere = '';
      if (auth.scope !== null) {
        reopenWhere = ' AND e.company_id = ?';
        reopenBinds.push(auth.scope);
      } else if (onlyCompany) {
        reopenWhere = ' AND e.company_id = (SELECT id FROM companies WHERE name = ?)';
        reopenBinds.push(onlyCompany);
      }
      const rows = (await runtime.DB.prepare(
        `SELECT sr.employee_id, sr.net_salary FROM salary_records sr JOIN employees e ON e.id = sr.employee_id
          WHERE sr.payroll_month = ? AND sr.status = 'processed'${reopenWhere}`,
      ).bind(...reopenBinds).all<{ employee_id: number; net_salary: number }>()).results
        .filter(r => !wanted || wanted.includes(Number(r.employee_id)));

      for (const r of rows) {
        await runtime.DB.prepare(
          `UPDATE salary_records SET status = 'draft', updated_by = ?, updated_at = ? WHERE employee_id = ? AND payroll_month = ?`,
        ).bind(who.userId, now, r.employee_id, month).run();
        await audit(runtime.DB, { employeeId: Number(r.employee_id), month, action: 'reopened', oldValue: { net: r.net_salary }, reason, ...who });
      }
      // Loan installments of this month are recalculated when the month is processed again.
      await undoRepayments(runtime.DB, rows.map(r => Number(r.employee_id)), month);
      return NextResponse.json({ success: true, reopened: rows.length });
    }

    return bad('Unknown action.');
  } catch (error) {
    console.error('[POST /api/payroll]', error);
    return NextResponse.json({ error: 'Payroll change failed: ' + ((error as Error)?.message || 'unknown error') }, { status: 500 });
  }
}
