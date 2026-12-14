import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { fetchEmployeeHistory, loadEmployeeSnapshot } from '@/app/lib/performance/pms';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/**
 * GET /api/performance/history?employeeId=N
 * Unified performance history for one employee (KPIs, periodic reviews, feedback,
 * and existing status-change performance ratings from employee_status_history for HR/Admin).
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const qId = Number(new URL(request.url).searchParams.get('employeeId'));
  const employeeId = auth.employeeScope !== null ? auth.employeeScope : qId;
  if (!Number.isInteger(employeeId) || employeeId < 1) {
    return NextResponse.json({ error: 'Valid employeeId is required.' }, { status: 400 });
  }

  const emp = await loadEmployeeSnapshot(runtime.DB, employeeId);
  if (!emp) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  if (auth.scope !== null && Number(emp.company_id) !== auth.scope) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  const includePrivate = auth.employeeScope === null;
  const history = await fetchEmployeeHistory(runtime.DB, employeeId, { includePrivate });
  return NextResponse.json({
    employee: {
      id: Number(emp.id),
      companyId: Number(emp.company_id),
      companyName: String(emp.company_name || ''),
      name: String(emp.full_name || ''),
      employeeCode: String(emp.employee_code || ''),
      department: String(emp.department || ''),
      designation: String(emp.designation_name || ''),
      managerName: String(emp.manager_name || ''),
      status: String(emp.status || 'active'),
    },
    ...history,
  });
}
