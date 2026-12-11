import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/** GET /api/payroll/history?employeeId=12[&month=YYYY-MM] — who changed what, when and why. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role === 'employee') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const employeeId = Number(searchParams.get('employeeId'));
  const month = searchParams.get('month');
  if (!Number.isInteger(employeeId) || employeeId < 1) return NextResponse.json({ error: 'employeeId is required.' }, { status: 400 });

  const emp = await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?').bind(employeeId).first<{ company_id: number }>();
  if (!emp || (auth.scope !== null && emp.company_id !== auth.scope)) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });

  const audit = await runtime.DB.prepare(
    `SELECT id, payroll_month AS month, action, old_value AS oldValue, new_value AS newValue, reason,
            changed_by_email AS changedBy, created_at AS createdAt
       FROM payroll_audit WHERE employee_id = ?${month ? ' AND payroll_month = ?' : ''}
      ORDER BY created_at DESC LIMIT 200`,
  ).bind(...(month ? [employeeId, month] : [employeeId])).all();

  const salaries = await runtime.DB.prepare(
    `SELECT basic_salary AS basicSalary, provident_fund AS providentFund, accommodation, effective_month AS effectiveMonth,
            reason, changed_by_email AS changedBy, created_at AS createdAt
       FROM employee_salary WHERE employee_id = ? ORDER BY effective_month DESC, id DESC`,
  ).bind(employeeId).all();

  return NextResponse.json({ history: audit.results, salaries: salaries.results });
}
