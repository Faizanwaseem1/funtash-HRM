import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { MONTH_RE } from '@/app/lib/payroll/engine';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

const monthsBetween = (a: string, b: string) => {
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
};

/**
 * GET /api/payroll/report?from=YYYY-MM&to=YYYY-MM&companyId=N
 * Salary actually given = PROCESSED payroll months only (drafts are not paid yet).
 * One row per employee per processed month; the page groups them by month / quarter / year / employee.
 * Company admins always get their own company; super admins must pick one.
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role === 'employee') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const q = new URL(request.url).searchParams;
  const from = q.get('from') || '';
  const to = q.get('to') || '';
  if (!MONTH_RE.test(from) || !MONTH_RE.test(to)) return NextResponse.json({ error: 'Choose a From and To month.' }, { status: 400 });
  if (from > to) return NextResponse.json({ error: 'From must be on or before To.' }, { status: 400 });
  if (monthsBetween(from, to) > 120) return NextResponse.json({ error: 'Choose at most 10 years.' }, { status: 400 });

  const companyId = auth.scope ?? Number(q.get('companyId'));
  if (!Number.isFinite(companyId) || companyId <= 0) return NextResponse.json({ error: 'Choose a company.' }, { status: 400 });

  if (auth.user.role !== 'super_admin') {
    const ent = await loadCompanyEntitlement(companyId);
    if (ent?.planCode === 'starter') {
      return NextResponse.json({ error: 'Salary reports require Business or Enterprise plan.' }, { status: 403 });
    }
  }

  try {
    const company = await runtime.DB.prepare('SELECT id, name FROM companies WHERE id = ?').bind(companyId).first<{ id: number; name: string }>();
    if (!company) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });

    const rows = (await runtime.DB.prepare(
      `SELECT sr.employee_id AS employeeId, sr.payroll_month AS month,
              COALESCE(e.staff_id, '') AS staffId, e.full_name AS name, COALESCE(ds.name, '') AS designation, e.department AS department,
              COALESCE(sr.basic_salary, 0) AS basic, COALESCE(sr.accommodation, 0) AS accommodation,
              COALESCE(sr.configured_allowances, 0) AS allowances, COALESCE(sr.benefits, 0) AS bonus,
              COALESCE(sr.compensation, 0) AS compensation, COALESCE(sr.overtime_pay, 0) AS overtime,
              COALESCE(sr.support_amount, 0) AS support, COALESCE(sr.provident_fund, 0) AS providentFund,
              COALESCE(sr.configured_deductions, 0) AS otherDeductions, COALESCE(sr.tax_deduction, 0) AS tax,
              COALESCE(sr.attendance_deduction, 0) AS attendance, COALESCE(sr.loan_deduction, 0) AS loan,
              COALESCE(sr.net_salary, 0) AS net
         FROM salary_records sr
         JOIN employees e ON e.id = sr.employee_id
         LEFT JOIN designations ds ON ds.id = e.designation_id
        WHERE sr.status = 'processed' AND e.company_id = ? AND sr.payroll_month >= ? AND sr.payroll_month <= ?
        ORDER BY sr.payroll_month, e.full_name`,
    ).bind(companyId, from, to).all<Record<string, number | string>>()).results ?? [];

    const records = rows.map(r => {
      // Keep paisa exactly as processed (two-decimal companies); whole-rupee companies are already whole.
      const n = (k: string) => Math.round((Number(r[k]) || 0) * 100) / 100;
      const gross = Math.round((n('basic') + n('accommodation') + n('allowances') + n('bonus') + n('compensation') + n('overtime') + n('support')) * 100) / 100;
      return {
        employeeId: Number(r.employeeId), month: String(r.month), staffId: String(r.staffId || ''), name: String(r.name || ''),
        designation: String(r.designation || ''), department: String(r.department || ''),
        basic: n('basic'), accommodation: n('accommodation'), allowances: n('allowances'), bonus: n('bonus'),
        compensation: n('compensation'), overtime: n('overtime'), support: n('support'), gross,
        providentFund: n('providentFund'), otherDeductions: n('otherDeductions'), tax: n('tax'),
        attendance: n('attendance'), loan: n('loan'), net: n('net'),
      };
    });

    return NextResponse.json({ company, from, to, records });
  } catch (error) {
    return NextResponse.json({ error: 'Report could not be built: ' + ((error as Error)?.message || 'unknown error') }, { status: 500 });
  }
}
