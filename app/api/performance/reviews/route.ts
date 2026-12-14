import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import {
  computeWeightedKpiScore,
  loadEmployeeSnapshot,
  mapKpiRow,
  mapReviewRow,
  validateReviewInput,
} from '@/app/lib/performance/pms';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const q = new URL(request.url).searchParams;
  const where: string[] = [];
  const binds: unknown[] = [];

  if (auth.scope !== null) { where.push('r.company_id = ?'); binds.push(auth.scope); }
  else if (q.get('companyId')) { where.push('r.company_id = ?'); binds.push(Number(q.get('companyId'))); }

  if (auth.employeeScope !== null) { where.push('r.employee_id = ?'); binds.push(auth.employeeScope); }
  else if (q.get('employeeId')) { where.push('r.employee_id = ?'); binds.push(Number(q.get('employeeId'))); }

  const stmt = runtime.DB.prepare(
    `SELECT r.*, e.full_name AS employee_name, e.employee_code, e.department, d.name AS designation_name, c.name AS company_name,
            m.full_name AS reviewer_name
       FROM performance_reviews r
       JOIN employees e ON e.id = r.employee_id
       LEFT JOIN designations d ON d.id = e.designation_id
       LEFT JOIN companies c ON c.id = r.company_id
       LEFT JOIN employees m ON m.id = r.reviewer_employee_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY r.review_date DESC, r.id DESC`,
  );
  const res = await (binds.length ? stmt.bind(...binds) : stmt).all<Record<string, unknown>>();
  return NextResponse.json({ reviews: (res.results ?? []).map(mapReviewRow) });
}

export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR/Admin can create evaluations.' }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = validateReviewInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const emp = await loadEmployeeSnapshot(runtime.DB, parsed.value.employeeId);
  if (!emp) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  const companyId = Number(emp.company_id);
  if (auth.scope !== null && companyId !== auth.scope) {
    return NextResponse.json({ error: 'Employee belongs to another company.' }, { status: 403 });
  }

  let kpiScore = parsed.value.kpiScore;
  if (kpiScore === null) {
    const kpiRows = (await runtime.DB.prepare(
      'SELECT weight, progress, status FROM performance_kpis WHERE employee_id = ? AND period_label = ?',
    ).bind(parsed.value.employeeId, parsed.value.periodLabel).all<Record<string, unknown>>()).results ?? [];
    kpiScore = computeWeightedKpiScore(kpiRows.map(mapKpiRow));
  }

  const reviewerEmployeeId = parsed.value.reviewerEmployeeId ?? (emp.reporting_manager_id ? Number(emp.reporting_manager_id) : null);
  const now = Date.now();
  const res = await runtime.DB.prepare(
    `INSERT INTO performance_reviews
       (company_id, employee_id, reviewer_employee_id, reviewer_email, review_type, period_label, review_date,
        overall_rating, kpi_score, attendance_score, strengths, improvements, manager_feedback, self_assessment,
        goals_next_period, status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    companyId,
    parsed.value.employeeId,
    reviewerEmployeeId,
    auth.user.email,
    parsed.value.reviewType,
    parsed.value.periodLabel,
    parsed.value.reviewDate,
    parsed.value.overallRating,
    kpiScore,
    parsed.value.attendanceScore,
    parsed.value.strengths || null,
    parsed.value.improvements || null,
    parsed.value.managerFeedback || null,
    parsed.value.selfAssessment || null,
    parsed.value.goalsNextPeriod || null,
    parsed.value.status,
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
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Review id is required.' }, { status: 400 });

  const existing = await runtime.DB.prepare('SELECT * FROM performance_reviews WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!existing) return NextResponse.json({ error: 'Evaluation not found.' }, { status: 404 });

  // Employee self-service: submit self-assessment and/or acknowledge a submitted evaluation.
  if (auth.employeeScope !== null) {
    if (Number(existing.employee_id) !== auth.employeeScope) {
      return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
    }
    const selfAssessment = body.selfAssessment !== undefined
      ? String(body.selfAssessment ?? '').trim().slice(0, 4000)
      : String(existing.self_assessment ?? '');
    const ack = Boolean(body.acknowledge);
    const currentStatus = String(existing.status || 'draft');
    const nextStatus = ack && currentStatus === 'submitted' ? 'acknowledged' : currentStatus;
    const acknowledgedAt = ack && !existing.acknowledged_at ? Date.now() : (existing.acknowledged_at ?? null);

    await runtime.DB.prepare(
      'UPDATE performance_reviews SET self_assessment = ?, status = ?, acknowledged_at = ?, updated_at = ? WHERE id = ?',
    ).bind(selfAssessment || null, nextStatus, acknowledgedAt, Date.now(), id).run();
    return NextResponse.json({ ok: true });
  }

  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  if (auth.scope !== null && Number(existing.company_id) !== auth.scope) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  const parsed = validateReviewInput({ ...body, employeeId: body.employeeId ?? existing.employee_id });
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  await runtime.DB.prepare(
    `UPDATE performance_reviews
        SET reviewer_employee_id = ?, review_type = ?, period_label = ?, review_date = ?,
            overall_rating = ?, kpi_score = ?, attendance_score = ?,
            strengths = ?, improvements = ?, manager_feedback = ?, self_assessment = ?,
            goals_next_period = ?, status = ?, updated_at = ?
      WHERE id = ?`,
  ).bind(
    parsed.value.reviewerEmployeeId,
    parsed.value.reviewType,
    parsed.value.periodLabel,
    parsed.value.reviewDate,
    parsed.value.overallRating,
    parsed.value.kpiScore,
    parsed.value.attendanceScore,
    parsed.value.strengths || null,
    parsed.value.improvements || null,
    parsed.value.managerFeedback || null,
    parsed.value.selfAssessment || null,
    parsed.value.goalsNextPeriod || null,
    parsed.value.status,
    Date.now(),
    id,
  ).run();

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR/Admin can delete evaluations.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Review id is required.' }, { status: 400 });

  const existing = await runtime.DB.prepare('SELECT company_id FROM performance_reviews WHERE id = ?').bind(id).first<{ company_id: number }>();
  if (!existing) return NextResponse.json({ error: 'Evaluation not found.' }, { status: 404 });
  if (auth.scope !== null && Number(existing.company_id) !== auth.scope) {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 });
  }

  await runtime.DB.prepare('DELETE FROM performance_reviews WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true });
}
