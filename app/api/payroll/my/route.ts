import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { MONTH_RE, buildPayroll } from '@/app/lib/payroll/engine';
import { applyLoans } from '@/app/lib/payroll/loans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/**
 * GET /api/payroll/my?month=YYYY-MM
 * The logged-in person's OWN payslip. The employee is taken from the session, never from the request,
 * so nobody can read someone else's payslip.
 *  - Processed month → the saved payslip (final).
 *  - Not processed yet → a live DRAFT from the same payroll calculator HR sees, so the employee can check
 *    deductions before payroll is processed (amounts can still change).
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  const employeeId = auth.user.employeeId;
  if (!employeeId) return NextResponse.json({ error: 'Your login is not linked to an employee record.' }, { status: 404 });

  const month = new URL(request.url).searchParams.get('month') || '';
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Invalid month. Use YYYY-MM.' }, { status: 400 });

  const row = await runtime.DB.prepare(
    `SELECT sr.id, sr.payroll_month AS month, sr.basic_salary AS basicSalary, sr.provident_fund AS providentFund,
            sr.accommodation, sr.compensation AS compensation, sr.compensation_reason AS compensationReason,
            sr.configured_allowances AS configuredAllowances, sr.configured_deductions AS configuredDeductions,
            sr.tax_deduction AS taxDeduction, sr.overtime_pay AS overtimePay,
            sr.benefits AS bonus, sr.bonus_reason AS bonusReason,
            sr.overtime_pay AS overtimeCompensation, sr.overtime_hours AS overtimeHours,
            sr.breakdown AS attendanceBreakdown, sr.late_deduction AS lateDeduction, sr.leave_deduction AS leaveDeduction,
            sr.half_day_deduction AS halfDayDeduction, sr.absent_deduction AS absentDeduction,
            sr.attendance_deduction AS attendanceDeduction, sr.adjustment_reason AS adjustmentReason,
            sr.loan_deduction AS loanDeduction, COALESCE(sr.support_amount, 0) AS supportAmount, sr.net_salary AS netSalary, sr.status, sr.processed_at AS processedAt,
            e.full_name AS employeeName, e.staff_id AS employeeCode, e.joined_at AS joinedAt,
            d.name AS employeeDesignation, c.name AS company,
            c.logo_url AS companyLogoUrl, c.address AS companyAddress, c.website AS companyWebsite
       FROM salary_records sr
       JOIN employees e ON e.id = sr.employee_id
       LEFT JOIN companies c ON c.id = e.company_id
       LEFT JOIN designations d ON d.id = e.designation_id
      WHERE sr.employee_id = ? AND sr.payroll_month = ?`,
  ).bind(employeeId, month).first<Record<string, unknown>>();

  if (row && row.status === 'processed') {
    const [loan] = await applyLoans(runtime.DB, [{ employeeId: Number(employeeId), status: 'processed', netSalary: Number(row.netSalary) }], month);
    return NextResponse.json({ payslip: { ...row, loanDetails: loan.loanDetails, supportDetails: loan.supportDetails }, pending: false, draft: false, month });
  }

  // ---- Draft: calculate this month live for this employee only ----
  const emp = await runtime.DB.prepare(
    `SELECT e.company_id, e.joined_at, e.staff_id, d.name AS designation, c.name AS company,
            c.logo_url AS logoUrl, c.address, c.website
       FROM employees e
       LEFT JOIN companies c ON c.id = e.company_id
       LEFT JOIN designations d ON d.id = e.designation_id
      WHERE e.id = ?`,
  ).bind(employeeId).first<Record<string, unknown>>();
  if (!emp) return NextResponse.json({ payslip: null, pending: false, draft: false, month });

  // Nothing to show for months before joining or in the future.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const joined = String(emp.joined_at || '');
  if (month > today.slice(0, 7) || (/^\d{4}-\d{2}/.test(joined) && month < joined.slice(0, 7))) {
    return NextResponse.json({ payslip: null, pending: false, draft: false, month });
  }

  let p: Record<string, any> | undefined;
  try {
    const all = await buildPayroll(runtime.DB, { month, scope: Number(emp.company_id) });
    p = (all as Record<string, any>[]).find(r => Number(r.employeeId) === Number(employeeId));
  } catch (error) {
    console.error('[GET /api/payroll/my draft]', error);
    return NextResponse.json({ error: 'Your draft payslip could not be calculated right now.' }, { status: 500 });
  }
  if (!p || p.salaryMissing) {
    return NextResponse.json({ payslip: null, pending: Boolean(row), draft: false, month, note: p?.salaryMissing ? 'Salary not set yet by HR.' : undefined });
  }
  // Support added and loan installment taken off the draft net pay.
  p = (await applyLoans(runtime.DB, [{ ...p, employeeId: Number(employeeId), status: 'draft', netSalary: Number(p.netSalary ?? 0) }], month))[0] as Record<string, any>;

  const breakdown = JSON.stringify({
    deductedDays: Array.isArray(p.deductedDays) ? p.deductedDays : [],
    counts: {
      presentDays: p.presentDays ?? 0,
      paidLeaveDays: p.paidLeaveDays ?? 0,
      unpaidLeaveDays: p.unpaidLeaveDays ?? 0,
      absentDays: Number(p.absentDays ?? 0) + Number(p.incompleteDays ?? 0),
      totalHalfDays: p.totalHalfDays ?? 0,
      totalLateDays: p.totalLateDays ?? 0,
    },
  });

  return NextResponse.json({
    draft: true,
    pending: false,
    month,
    payslip: {
      id: p.id ?? 0,
      month,
      basicSalary: p.basicSalary ?? 0,
      providentFund: p.providentFund ?? 0,
      accommodation: p.accommodation ?? 0,
      compensation: p.compensation ?? 0,
      compensationReason: p.compensationReason ?? null,
      configuredAllowances: p.configuredAllowances ?? 0,
      configuredDeductions: p.configuredDeductions ?? 0,
      taxDeduction: p.taxDeduction ?? 0,
      overtimePay: p.overtimePay ?? 0,
      bonus: p.bonus ?? 0,
      bonusReason: p.bonusReason ?? null,
      overtimeHours: p.overtimeHours ?? '0h 00m',
      attendanceBreakdown: breakdown,
      lateDeduction: p.lateDeduction ?? 0,
      leaveDeduction: p.leaveDeduction ?? 0,
      halfDayDeduction: p.halfDayDeduction ?? 0,
      absentDeduction: p.absentDeduction ?? 0,
      attendanceDeduction: p.attendanceDeduction ?? 0,
      adjustmentReason: p.adjustmentReason ?? null,
      loanDeduction: p.loanDeduction ?? 0,
      loanDetails: p.loanDetails ?? [],
      supportAmount: p.supportAmount ?? 0,
      supportDetails: p.supportDetails ?? [],
      netSalary: p.netSalary ?? 0,
      status: 'draft',
      processedAt: null,
      employeeName: p.employeeName,
      employeeCode: String(emp.staff_id || ''),
      joinedAt: emp.joined_at ?? null,
      employeeDesignation: p.designation || emp.designation || '',
      company: emp.company || p.company || '',
      companyLogoUrl: emp.logoUrl ?? null,
      companyAddress: emp.address ?? '',
      companyWebsite: emp.website ?? '',
    },
  });
}
