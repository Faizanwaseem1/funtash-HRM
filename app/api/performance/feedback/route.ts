import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { loadEmployeeSnapshot, mapFeedbackRow, validateFeedbackInput } from '@/app/lib/performance/pms';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const q = new URL(request.url).searchParams;
  const where: string[] = [];
  const binds: unknown[] = [];

  if (auth.scope !== null) { where.push('f.company_id = ?'); binds.push(auth.scope); }
  else if (q.get('companyId')) { where.push('f.company_id = ?'); binds.push(Number(q.get('companyId'))); }

  if (auth.employeeScope !== null) {
    where.push("f.employee_id = ? AND f.visibility = 'shared'");
    binds.push(auth.employeeScope);
  } else if (q.get('employeeId')) {
    where.push('f.employee_id = ?');
    binds.push(Number(q.get('employeeId')));
  }

  const stmt = runtime.DB.prepare(
    `SELECT f.*, e.full_name AS employee_name, e.employee_code, e.department, c.name AS company_name
       FROM performance_feedback f
       JOIN employees e ON e.id = f.employee_id
       LEFT JOIN companies c ON c.id = f.company_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY f.created_at DESC, f.id DESC`,
  );
  const res = await (binds.length ? stmt.bind(...binds) : stmt).all<Record<string, unknown>>();
  return NextResponse.json({ feedback: (res.results ?? []).map(mapFeedbackRow) });
}

export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR/Admin can record manager feedback.' }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = validateFeedbackInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const emp = await loadEmployeeSnapshot(runtime.DB, parsed.value.employeeId);
  if (!emp) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  const companyId = Number(emp.company_id);
  if (auth.scope !== null && companyId !== auth.scope) {
    return NextResponse.json({ error: 'Employee belongs to another company.' }, { status: 403 });
  }

  const authorRow = await runtime.DB.prepare('SELECT display_name FROM users WHERE id = ?').bind(auth.user.id).first<{ display_name: string | null }>();
  const authorName = authorRow?.display_name || auth.user.email;

  const res = await runtime.DB.prepare(
    `INSERT INTO performance_feedback
       (company_id, employee_id, review_id, kind, rating, comment, visibility, author_name, author_email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    companyId,
    parsed.value.employeeId,
    parsed.value.reviewId,
    parsed.value.kind,
    parsed.value.rating,
    parsed.value.comment,
    parsed.value.visibility,
    authorName,
    auth.user.email,
    Date.now(),
  ).run();

  return NextResponse.json({ ok: true, id: Number(res.meta.last_row_id) }, { status: 201 });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR/Admin can delete feedback.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Feedback id is required.' }, { status: 400 });

  const existing = await runtime.DB.prepare('SELECT company_id FROM performance_feedback WHERE id = ?').bind(id).first<{ company_id: number }>();
  if (!existing) return NextResponse.json({ error: 'Feedback entry not found.' }, { status: 404 });
  if (auth.scope !== null && Number(existing.company_id) !== auth.scope) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  await runtime.DB.prepare('DELETE FROM performance_feedback WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true });
}
