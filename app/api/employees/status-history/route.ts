import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/* GET ?employeeId=N — active / inactive history with reasons and performance (HR admins only). */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role !== 'super_admin' && auth.user.role !== 'company_admin') {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  }
  const employeeId = Number(new URL(request.url).searchParams.get('employeeId'));
  const emp = Number.isFinite(employeeId) && employeeId > 0
    ? await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?').bind(employeeId).first<{ company_id: number }>()
    : null;
  if (!emp || (auth.scope !== null && Number(emp.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  }
  const res = await runtime.DB.prepare(
    `SELECT id, status, reason, last_working_day, performance_rating, performance_notes, changed_by_email, created_at
       FROM employee_status_history WHERE employee_id = ? ORDER BY created_at DESC, id DESC`,
  ).bind(employeeId).all<Record<string, any>>();
  return NextResponse.json({
    history: (res.results ?? []).map(r => ({
      id: Number(r.id),
      status: String(r.status),
      reason: r.reason || '',
      lastWorkingDay: r.last_working_day || null,
      rating: r.performance_rating == null ? null : Number(r.performance_rating),
      notes: r.performance_notes || '',
      by: r.changed_by_email || '',
      at: Number(r.created_at),
    })),
  });
}
