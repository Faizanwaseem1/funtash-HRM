import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

async function resolveRootCompanyId(
  user: { role: string; companyId: number | null },
  requestedRootId?: number | null,
): Promise<{ ok: true; rootId: number } | { ok: false; response: NextResponse }> {
  if (user.role === 'super_admin') {
    const rid = requestedRootId && requestedRootId > 0 ? requestedRootId : user.companyId;
    if (!rid) return { ok: false, response: NextResponse.json({ error: 'Root company id is required.' }, { status: 400 }) };
    const row = await db().prepare('SELECT id, parent_company_id FROM companies WHERE id = ?')
      .bind(rid).first<{ id: number; parent_company_id: number | null }>();
    if (!row) return { ok: false, response: NextResponse.json({ error: 'Company not found.' }, { status: 404 }) };
    return { ok: true, rootId: row.parent_company_id != null ? Number(row.parent_company_id) : Number(row.id) };
  }

  if (user.role !== 'company_admin' || !user.companyId) {
    return { ok: false, response: NextResponse.json({ error: 'Forbidden.' }, { status: 403 }) };
  }
  const ent = await loadCompanyEntitlement(user.companyId);
  if (!ent || ent.isBlocked || ent.planCode !== 'enterprise') {
    return { ok: false, response: NextResponse.json({ error: 'Employee slot distribution is only available on an active Enterprise plan.' }, { status: 403 }) };
  }
  const self = await db().prepare('SELECT parent_company_id FROM companies WHERE id = ?')
    .bind(user.companyId).first<{ parent_company_id: number | null }>().catch(() => null);
  if (self?.parent_company_id != null) {
    return { ok: false, response: NextResponse.json({ error: 'Only the head company admin can distribute employee slots.' }, { status: 403 }) };
  }
  return { ok: true, rootId: Number(user.companyId) };
}

async function loadGroupSummary(rootId: number) {
  const ent = await loadCompanyEntitlement(rootId, true);
  const extraRow = await db()
    .prepare(
      `SELECT COALESCE(SUM(COALESCE(s.extra_employees, 0)), 0) AS extra_total
         FROM companies c
         LEFT JOIN company_subscriptions s ON s.id = (
           SELECT s2.id FROM company_subscriptions s2 WHERE s2.company_id = c.id ORDER BY s2.id DESC LIMIT 1
         )
        WHERE c.id = ? OR c.parent_company_id = ?`,
    )
    .bind(rootId, rootId)
    .first<{ extra_total: number }>()
    .catch(() => null);

  const baseMax = ent?.baseMaxEmployees ?? 0;
  const groupMax = baseMax > 0 ? baseMax + Math.max(0, Number(extraRow?.extra_total ?? ent?.extraEmployees ?? 0)) : 0;

  const rows = (
    await db()
      .prepare(
        `SELECT c.id, c.name, c.parent_company_id, c.allocated_employees, c.is_active,
                (SELECT COUNT(*) FROM employees e
                  WHERE e.company_id = c.id
                    AND lower(e.status) NOT IN ('terminated', 'resigned', 'inactive')) AS active_employees
           FROM companies c
          WHERE c.id = ? OR c.parent_company_id = ?
          ORDER BY c.parent_company_id IS NOT NULL ASC, c.id ASC`,
      )
      .bind(rootId, rootId)
      .all<{
        id: number;
        name: string;
        parent_company_id: number | null;
        allocated_employees: number | null;
        is_active: number;
        active_employees: number;
      }>()
  ).results ?? [];

  const companies = rows.map(r => ({
    id: Number(r.id),
    name: String(r.name),
    parentCompanyId: r.parent_company_id == null ? null : Number(r.parent_company_id),
    allocatedEmployees: r.allocated_employees == null ? null : Number(r.allocated_employees),
    activeEmployees: Number(r.active_employees ?? 0),
    isActive: Boolean(Number(r.is_active ?? 1)),
  }));

  const groupActive = companies.reduce((s, c) => s + c.activeEmployees, 0);
  const totalAllocated = companies.reduce((s, c) => s + (c.allocatedEmployees ?? 0), 0);
  const reservedTotal = companies.reduce((s, c) => s + Math.max(c.activeEmployees, c.allocatedEmployees ?? 0), 0);

  return {
    rootCompanyId: rootId,
    planCode: ent?.planCode ?? null,
    groupMax,
    groupActive,
    totalAllocated,
    reservedTotal,
    unallocatedPool: groupMax > 0 ? Math.max(0, groupMax - reservedTotal) : 0,
    companies,
  };
}

/** GET /api/companies/allocations — view Enterprise group employee pool and per-company slot distribution. */
export async function GET(request: Request) {
  const guard = await requireAuth(request, { roles: ['super_admin', 'company_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const reqRoot = url.searchParams.get('rootCompanyId');
  const resolved = await resolveRootCompanyId(guard.ctx.user, reqRoot ? Number(reqRoot) : null);
  if (!resolved.ok) return resolved.response;

  return NextResponse.json(await loadGroupSummary(resolved.rootId));
}

/** PUT /api/companies/allocations — distribute shared Enterprise employee slots across group companies. */
export async function PUT(request: Request) {
  const guard = await requireAuth(request, { roles: ['super_admin', 'company_admin'] });
  if (!guard.ok) return guard.response;

  const body = (await request.json().catch(() => ({}))) as {
    rootCompanyId?: number;
    allocations?: Array<{ companyId: number; allocatedEmployees: number | string | null }>;
  };

  const resolved = await resolveRootCompanyId(guard.ctx.user, body.rootCompanyId ? Number(body.rootCompanyId) : null);
  if (!resolved.ok) return resolved.response;

  if (!Array.isArray(body.allocations) || body.allocations.length === 0) {
    return NextResponse.json({ error: 'Allocations list is required.' }, { status: 400 });
  }

  const summary = await loadGroupSummary(resolved.rootId);
  if (summary.planCode !== 'enterprise') {
    return NextResponse.json({ error: 'Employee slot distribution is only available on the Enterprise plan.' }, { status: 403 });
  }

  const byId = new Map(summary.companies.map(c => [c.id, c]));
  const nextAlloc = new Map<number, number | null>(summary.companies.map(c => [c.id, c.allocatedEmployees]));

  for (const item of body.allocations) {
    const cid = Number(item.companyId);
    const comp = byId.get(cid);
    if (!comp) {
      return NextResponse.json({ error: `Company #${cid} does not belong to this Enterprise group.` }, { status: 403 });
    }
    const raw = item.allocatedEmployees;
    if (raw === null || raw === undefined || raw === '') {
      nextAlloc.set(cid, null);
      continue;
    }
    const val = Number(raw);
    if (!Number.isInteger(val) || val < 0) {
      return NextResponse.json({ error: `Allocated slots for "${comp.name}" must be a whole number (0 or higher).` }, { status: 400 });
    }
    if (val < comp.activeEmployees) {
      return NextResponse.json(
        { error: `"${comp.name}" already has ${comp.activeEmployees} active employee(s). Allocated slots cannot be less than ${comp.activeEmployees}.` },
        { status: 400 },
      );
    }
    nextAlloc.set(cid, val);
  }

  if (summary.groupMax > 0) {
    const totalReserved = summary.companies.reduce((sum, c) => {
      const alloc = nextAlloc.get(c.id);
      return sum + Math.max(c.activeEmployees, alloc ?? 0);
    }, 0);
    if (totalReserved > summary.groupMax) {
      return NextResponse.json(
        { error: `Total allocated/used slots (${totalReserved}) exceeds the Enterprise group limit of ${summary.groupMax} employees.` },
        { status: 400 },
      );
    }
  }

  const now = Date.now();
  await db().batch(
    Array.from(nextAlloc.entries()).map(([cid, alloc]) =>
      db()
        .prepare('UPDATE companies SET allocated_employees = ?, updated_by = ?, updated_at = ? WHERE id = ?')
        .bind(alloc, guard.ctx.user.email, now, cid),
    ),
  );

  return NextResponse.json({ ok: true, ...(await loadGroupSummary(resolved.rootId)) });
}
