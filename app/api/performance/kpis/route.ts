import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { loadEmployeeSnapshot, mapKpiRow, validateKpiInput } from '@/app/lib/performance/pms';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const q = new URL(request.url).searchParams;
  const where: string[] = [];
  const binds: unknown[] = [];

  if (auth.scope !== null) { where.push('k.company_id = ?'); binds.push(auth.scope); }
  else if (q.get('companyId')) { where.push('k.company_id = ?'); binds.push(Number(q.get('companyId'))); }

  if (auth.employeeScope !== null) { where.push('k.employee_id = ?'); binds.push(auth.employeeScope); }
  else if (q.get('employeeId')) { where.push('k.employee_id = ?'); binds.push(Number(q.get('employeeId'))); }

  if (q.get('period')) { where.push('k.period_label = ?'); binds.push(String(q.get('period'))); }

  const stmt = runtime.DB.prepare(
    `SELECT k.*, e.full_name AS employee_name, e.employee_code, e.department, d.name AS designation_name, c.name AS company_name
       FROM performance_kpis k
       JOIN employees e ON e.id = k.employee_id
       LEFT JOIN designations d ON d.id = e.designation_id
       LEFT JOIN companies c ON c.id = k.company_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY k.period_label DESC, k.updated_at DESC`,
  );
  const res = await (binds.length ? stmt.bind(...binds) : stmt).all<Record<string, unknown>>();
  return NextResponse.json({ kpis: (res.results ?? []).map(mapKpiRow) });
}

export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR/Admin can assign KPIs.' }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = validateKpiInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const emp = await loadEmployeeSnapshot(runtime.DB, parsed.value.employeeId);
  if (!emp) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  const companyId = Number(emp.company_id);
  if (auth.scope !== null && companyId !== auth.scope) {
    return NextResponse.json({ error: 'Employee belongs to another company.' }, { status: 403 });
  }

  const now = Date.now();
  const res = await runtime.DB.prepare(
    `INSERT INTO performance_kpis
       (company_id, employee_id, title, description, category, period_label, target_value, actual_value, weight, progress, status, due_date, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    companyId,
    parsed.value.employeeId,
    parsed.value.title,
    parsed.value.description || null,
    parsed.value.category,
    parsed.value.periodLabel,
    parsed.value.targetValue || null,
    parsed.value.actualValue || null,
    parsed.value.weight,
    parsed.value.progress,
    parsed.value.status,
    parsed.value.dueDate,
    auth.user.email,
    now,
    now,
  ).run();

  return NextResponse.json({ ok: true, id: Number(res.meta.last_row_id) }, { status: 201 });
}

export async function PUT(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'KPI id is required.' }, { status: 400 });

  const existing = await runtime.DB.prepare('SELECT * FROM performance_kpis WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!existing) return NextResponse.json({ error: 'KPI not found.' }, { status: 404 });

  if (auth.employeeScope !== null) {
    if (Number(existing.employee_id) !== auth.employeeScope) {
      return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
    }
    // Employee self-service: update actual value & progress on their own active KPI.
    const progress = Math.round(Number(body.progress ?? existing.progress ?? 0));
    if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
      return NextResponse.json({ error: 'Progress must be between 0 and 100.' }, { status: 400 });
    }
    const actualValue = String(body.actualValue ?? existing.actual_value ?? '').trim().slice(0, 128);
    await runtime.DB.prepare('UPDATE performance_kpis SET actual_value = ?, progress = ?, updated_at = ? WHERE id = ?')
      .bind(actualValue || null, progress, Date.now(), id).run();
    return NextResponse.json({ ok: true });
  }

  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  if (auth.scope !== null && Number(existing.company_id) !== auth.scope) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  const parsed = validateKpiInput({ ...body, employeeId: body.employeeId ?? existing.employee_id });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  await runtime.DB.prepare(
    `UPDATE performance_kpis
        SET title = ?, description = ?, category = ?, period_label = ?, target_value = ?,
            actual_value = ?, weight = ?, progress = ?, status = ?, due_date = ?, updated_at = ?
      WHERE id = ?`,
  ).bind(
    parsed.value.title,
    parsed.value.description || null,
    parsed.value.category,
    parsed.value.periodLabel,
    parsed.value.targetValue || null,
    parsed.value.actualValue || null,
    parsed.value.weight,
    parsed.value.progress,
    parsed.value.status,
    parsed.value.dueDate,
    Date.now(),
    id,
  ).run();

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR/Admin can delete KPIs.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'KPI id is required.' }, { status: 400 });

  const existing = await runtime.DB.prepare('SELECT company_id FROM performance_kpis WHERE id = ?').bind(id).first<{ company_id: number }>();
  if (!existing) return NextResponse.json({ error: 'KPI not found.' }, { status: 404 });
  if (auth.scope !== null && Number(existing.company_id) !== auth.scope) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  await runtime.DB.prepare('DELETE FROM performance_kpis WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true });
}
