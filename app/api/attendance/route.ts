import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const employeeIdParam = url.searchParams.get('employeeId');
  const month = url.searchParams.get('month');
  const year = url.searchParams.get('year');

  if (!employeeIdParam || !month || !year) {
    return NextResponse.json(
      { error: 'employeeId, month, and year are required.' },
      { status: 400 }
    );
  }

  const employeeId = Number(employeeIdParam);

  // Employees can only fetch their own attendance
  if (auth.employeeScope !== null && auth.employeeScope !== employeeId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // Company admin can only fetch employees in their company
  if (auth.scope !== null) {
    const empRow = await runtime.DB
      .prepare('SELECT company_id FROM employees WHERE id = ?')
      .bind(employeeId)
      .first<{ company_id: number }>();
    if (!empRow || empRow.company_id !== auth.scope) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  const monthStr = String(month).padStart(2, '0');
  const prefix = `${year}-${monthStr}`;

  try {
    const result = await runtime.DB.prepare(
      `SELECT a.work_date, a.start_at, a.end_at, a.break_minutes, a.late_minutes,
              a.absent_minutes, a.overtime_minutes, a.payable_minutes, a.status,
              d.name AS device_name, d.location AS device_location
         FROM attendance a
         LEFT JOIN biometric_devices d ON d.id = a.device_id
        WHERE a.employee_id = ? AND a.work_date LIKE ?
        ORDER BY a.work_date ASC`
    ).bind(employeeId, `${prefix}%`).all();

    return NextResponse.json({ attendance: result.results || [] });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || 'Failed to load attendance.' },
      { status: 500 }
    );
  }
}