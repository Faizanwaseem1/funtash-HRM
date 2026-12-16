import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { MONTH_RE, buildPayroll } from '@/app/lib/payroll/engine';
import { applyLoans } from '@/app/lib/payroll/loans';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

function csvCell(value: unknown) {
  const s = value == null ? '' : String(value);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/**
 * GET /api/payroll/export?month=YYYY-MM&company=Name
 * Company-wide monthly payroll report as CSV (opens in Excel), with a totals row.
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role === 'employee') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  if (auth.user.role !== 'super_admin' && auth.scope) {
    const ent = await loadCompanyEntitlement(auth.scope);
    if (ent?.planCode === 'starter') {
      return NextResponse.json({ error: 'Payroll export requires Business or Enterprise plan.' }, { status: 403 });
    }
  }

  const { searchParams } = new URL(request.url);
  const month = searchParams.get('month') || '';
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: 'Invalid month. Use YYYY-MM.' }, { status: 400 });
  const company = (searchParams.get('company') || '').trim();

  try {
    let base = await buildPayroll(runtime.DB, { month, scope: auth.scope });
    if (company && company.toLowerCase() !== 'all companies') base = base.filter(r => r.company === company);
    // Employee ID = admin-set staff_id (never the machine code); loan installments as on the Payroll page.
    const ids = await runtime.DB.prepare('SELECT id, staff_id FROM employees').all<{ id: number; staff_id: string | null }>();
    const staff = new Map((ids.results || []).map(r => [Number(r.id), r.staff_id || '']));
    const rows = await applyLoans(runtime.DB, base.map(r => ({ ...r, employeeCode: staff.get(Number(r.employeeId)) || '' })), month);

    const header = [
      'Employee Code', 'Employee Name', 'Company', 'Payroll Status', 'Basic Salary', 'Divisor Days', 'Daily Rate',
      'Accommodation', 'Configured Allowances', 'Allowance Details', 'Bonus', 'Bonus Reason', 'Compensation', 'Compensation Reason',
      'Overtime Hours', 'Overtime Pay', 'Gross Pay', 'Provident Fund', 'Configured Deductions', 'Tax', 'Late Deduction',
      'Half-day Deduction', 'Absence Deduction', 'Unpaid Leave Days', 'Unpaid Leave Deduction', 'Not Joined Deduction',
      'Calculated Attendance Deduction', 'Applied Attendance Deduction', 'Adjustment Reason', 'Loan Deduction', 'Loan Details', 'Net Payable',
      'Present Days', 'Paid Leave Days', 'Unpaid Leave Days', 'Absent Days', 'Half Days', 'Late Days', 'Notes',
      'Support (not repaid)', 'Support Details',
    ];
    const lines = [header.map(csvCell).join(',')];
    const totals = { support: 0, loan: 0, basic: 0, accommodation: 0, allowances: 0, bonus: 0, compensation: 0, overtimePay: 0, gross: 0, pf: 0, configuredDeductions: 0, tax: 0, late: 0, leave: 0, calc: 0, applied: 0, net: 0 };

    for (const r of rows) {
      const gross = r.basicSalary + r.accommodation + r.configuredAllowances + r.bonus + r.compensation + r.overtimePay + r.supportAmount;
      const unpaidLeaveDeduction = r.deductedDays.filter(d => d.kind === 'unpaid_leave').reduce((sum, d) => sum + d.amount, 0);
      const notJoinedDeduction = r.deductedDays.filter(d => d.kind === 'not_joined').reduce((sum, d) => sum + d.amount, 0);
      const allowanceDetails = r.componentBreakdown.filter(c => c.kind === 'allowance').map(c => `${c.name}: ${c.amount}`).join('; ');
      const notes = [
        r.salaryMissing ? 'Salary not set' : '',
        r.basicOverride != null ? 'Basic changed for this month only' : '',
        r.changedSinceProcessed ? `Attendance changed after processing (now ${r.liveNetSalary})` : '',
      ].filter(Boolean).join('; ');
      lines.push([
        r.employeeCode, r.employeeName, r.company, r.status === 'processed' ? 'Processed' : 'Draft',
        r.basicSalary, r.divisorDays, r.dailyRate, r.accommodation, r.configuredAllowances, allowanceDetails,
        r.bonus, r.bonusReason ?? '', r.compensation, r.compensationReason ?? '', r.overtimeHours, r.overtimePay, gross,
        r.providentFund, r.configuredDeductions, r.taxDeduction, r.lateDeduction, r.halfDayDeduction,
        r.absentDeduction, r.unpaidLeaveDays, unpaidLeaveDeduction, notJoinedDeduction,
        r.calculatedDeduction, r.attendanceDeduction, r.adjustmentReason ?? '',
        r.loanDeduction, r.loanDetails.filter(l => l.amount > 0).map(l => `${l.kind === 'support' ? 'Support' : 'Loan'} ${l.reason}: ${l.amount} (left ${l.remaining})`).join('; '),
        r.netSalary,
        r.presentDays, r.paidLeaveDays, r.unpaidLeaveDays, r.absentDays, r.totalHalfDays, r.totalLateDays, notes,
        r.supportAmount, r.supportDetails.map(x => `${x.reason}: ${x.amount}`).join('; '),
      ].map(csvCell).join(','));
      totals.basic += r.basicSalary; totals.accommodation += r.accommodation; totals.allowances += r.configuredAllowances; totals.bonus += r.bonus;
      totals.compensation += r.compensation; totals.overtimePay += r.overtimePay; totals.gross += gross; totals.pf += r.providentFund;
      totals.configuredDeductions += r.configuredDeductions; totals.tax += r.taxDeduction;
      totals.late += r.lateDeduction; totals.leave += r.leaveDeduction; totals.calc += r.calculatedDeduction;
      totals.applied += r.attendanceDeduction; totals.loan += r.loanDeduction; totals.net += r.netSalary; totals.support += r.supportAmount;
    }
    const totalRow: unknown[] = Array(header.length).fill('');
    totalRow[1] = `TOTAL (${rows.length} employees)`; totalRow[2] = company || 'All companies';
    totalRow[4] = totals.basic; totalRow[7] = totals.accommodation; totalRow[8] = totals.allowances;
    totalRow[10] = totals.bonus; totalRow[12] = totals.compensation; totalRow[15] = totals.overtimePay;
    totalRow[16] = totals.gross; totalRow[17] = totals.pf; totalRow[18] = totals.configuredDeductions; totalRow[19] = totals.tax;
    totalRow[20] = totals.late; totalRow[26] = totals.calc; totalRow[27] = totals.applied; totalRow[29] = totals.loan; totalRow[31] = totals.net; totalRow[header.length - 2] = totals.support;
    lines.push(totalRow.map(csvCell).join(','));

    const fileCompany = (company && company.toLowerCase() !== 'all companies' ? company : 'All-Companies').replace(/[^A-Za-z0-9-]+/g, '-');
    return new Response('\uFEFF' + lines.join('\r\n') + '\r\n', {
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="Payroll-${month}-${fileCompany}.csv"`,
        'cache-control': 'no-store',
      },
    });
  } catch (error) {
    return NextResponse.json({ error: 'Report could not be generated: ' + ((error as Error)?.message || 'unknown error') }, { status: 500 });
  }
}
