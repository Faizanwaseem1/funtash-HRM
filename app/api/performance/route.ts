import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';
import {
  computeWeightedKpiScore,
  mapFeedbackRow,
  mapKpiRow,
  mapReviewRow,
} from '@/app/lib/performance/pms';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/**
 * GET /api/performance
 * Returns filtered KPIs, periodic evaluations, feedback, and summary metrics.
 * Scoped automatically by company (company_admin) or self (employee).
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  if (auth.user.role !== 'super_admin') {
    const companyId = auth.scope ?? auth.user.companyId;
    if (companyId) {
      const ent = await loadCompanyEntitlement(companyId);
      if (ent && !ent.allowedPages.includes('Performance')) {
        return NextResponse.json({ error: 'Performance requires Business or Enterprise plan.' }, { status: 403 });
      }
    }
  }

  const q = new URL(request.url).searchParams;
  const companyFilter = auth.scope !== null ? auth.scope : (q.get('companyId') ? Number(q.get('companyId')) : null);
  const employeeFilter = auth.employeeScope !== null ? auth.employeeScope : (q.get('employeeId') ? Number(q.get('employeeId')) : null);
  const department = String(q.get('department') || '').trim();
  const period = String(q.get('period') || '').trim();
  const reviewType = String(q.get('reviewType') || '').trim();
  const status = String(q.get('status') || '').trim();
  const search = String(q.get('q') || '').trim().toLowerCase();

  const buildWhere = (alias: string, opts: { hasPeriod?: boolean; hasType?: boolean; hasStatus?: boolean; isFeedback?: boolean }) => {
    const where: string[] = [];
    const binds: unknown[] = [];
    if (companyFilter && Number.isFinite(companyFilter)) {
      where.push(`${alias}.company_id = ?`);
      binds.push(companyFilter);
    }
    if (employeeFilter && Number.isFinite(employeeFilter)) {
      where.push(`${alias}.employee_id = ?`);
      binds.push(employeeFilter);
    }
    if (department) {
      where.push(`COALESCE(e.department, '') = ?`);
      binds.push(department);
    }
    if (opts.hasPeriod && period) {
      where.push(`${alias}.period_label = ?`);
      binds.push(period);
    }
    if (opts.hasType && reviewType) {
      where.push(`${alias}.review_type = ?`);
      binds.push(reviewType);
    }
    if (opts.hasStatus && status) {
      where.push(`${alias}.status = ?`);
      binds.push(status);
    }
    if (opts.isFeedback && auth.employeeScope !== null) {
      where.push(`${alias}.visibility = 'shared'`);
    }
    if (search) {
      const like = `%${search}%`;
      if (opts.isFeedback) {
        where.push(`(LOWER(e.full_name) LIKE ? OR LOWER(COALESCE(e.employee_code, '')) LIKE ? OR LOWER(${alias}.comment) LIKE ?)`);
        binds.push(like, like, like);
      } else {
        where.push(`(LOWER(e.full_name) LIKE ? OR LOWER(COALESCE(e.employee_code, '')) LIKE ? OR LOWER(COALESCE(${alias}.period_label, '')) LIKE ?)`);
        binds.push(like, like, like);
      }
    }
    return {
      clause: where.length ? ` WHERE ${where.join(' AND ')}` : '',
      binds,
    };
  };

  try {
    const kpiFilter = buildWhere('k', { hasPeriod: true, hasStatus: true });
    const revFilter = buildWhere('r', { hasPeriod: true, hasType: true, hasStatus: true });
    const fbFilter = buildWhere('f', { isFeedback: true });

    const kpiStmt = runtime.DB.prepare(
      `SELECT k.*, e.full_name AS employee_name, e.employee_code, e.department, d.name AS designation_name, c.name AS company_name
         FROM performance_kpis k
         JOIN employees e ON e.id = k.employee_id
         LEFT JOIN designations d ON d.id = e.designation_id
         LEFT JOIN companies c ON c.id = k.company_id
         ${kpiFilter.clause}
         ORDER BY k.updated_at DESC, k.id DESC LIMIT 300`,
    );
    const revStmt = runtime.DB.prepare(
      `SELECT r.*, e.full_name AS employee_name, e.employee_code, e.department, d.name AS designation_name, c.name AS company_name,
              m.full_name AS reviewer_name
         FROM performance_reviews r
         JOIN employees e ON e.id = r.employee_id
         LEFT JOIN designations d ON d.id = e.designation_id
         LEFT JOIN companies c ON c.id = r.company_id
         LEFT JOIN employees m ON m.id = r.reviewer_employee_id
         ${revFilter.clause}
         ORDER BY r.review_date DESC, r.id DESC LIMIT 300`,
    );
    const fbStmt = runtime.DB.prepare(
      `SELECT f.*, e.full_name AS employee_name, e.employee_code, e.department, c.name AS company_name
         FROM performance_feedback f
         JOIN employees e ON e.id = f.employee_id
         LEFT JOIN companies c ON c.id = f.company_id
         ${fbFilter.clause}
         ORDER BY f.created_at DESC, f.id DESC LIMIT 200`,
    );

    const [kpiRes, revRes, fbRes] = await Promise.all([
      (kpiFilter.binds.length ? kpiStmt.bind(...kpiFilter.binds) : kpiStmt).all<Record<string, unknown>>(),
      (revFilter.binds.length ? revStmt.bind(...revFilter.binds) : revStmt).all<Record<string, unknown>>(),
      (fbFilter.binds.length ? fbStmt.bind(...fbFilter.binds) : fbStmt).all<Record<string, unknown>>(),
    ]);

    const kpis = (kpiRes.results ?? []).map(mapKpiRow);
    const reviews = (revRes.results ?? []).map(mapReviewRow);
    const feedback = (fbRes.results ?? []).map(mapFeedbackRow);

    const rated = reviews.filter(r => r.overallRating != null);
    const avgRating = rated.length
      ? Number((rated.reduce((s, r) => s + Number(r.overallRating || 0), 0) / rated.length).toFixed(2))
      : null;
    const ratingDist = [1, 2, 3, 4, 5].map(star => ({
      star,
      count: rated.filter(r => r.overallRating === star).length,
    }));

    const summary = {
      totalKpis: kpis.length,
      achievedKpis: kpis.filter(k => k.status === 'achieved').length,
      avgKpiProgress: computeWeightedKpiScore(kpis),
      totalReviews: reviews.length,
      pendingReviews: reviews.filter(r => r.status === 'draft' || r.status === 'submitted').length,
      finalizedReviews: reviews.filter(r => r.status === 'finalized' || r.status === 'acknowledged').length,
      avgRating,
      evaluatedEmployees: new Set(reviews.map(r => r.employeeId)).size,
      feedbackCount: feedback.length,
      ratingDist,
    };

    const periods = Array.from(new Set([
      ...kpis.map(k => k.periodLabel),
      ...reviews.map(r => r.periodLabel),
    ].filter(Boolean))).sort().reverse();

    const departments = Array.from(new Set([
      ...kpis.map(k => k.department),
      ...reviews.map(r => r.department),
      ...feedback.map(f => f.department),
    ].filter(Boolean))).sort();

    return NextResponse.json({ kpis, reviews, feedback, summary, periods, departments });
  } catch (err) {
    console.error('[GET /api/performance]', err);
    return NextResponse.json(
      { error: 'Performance tables are not ready. Apply migration 0032_performance_management.' },
      { status: 503 },
    );
  }
}
