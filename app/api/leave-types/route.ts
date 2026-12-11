import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { leaveTypes } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { effectiveScope } from '@/app/lib/leave/helpers';

export async function GET(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['employee', 'company_admin', 'super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const requested = url.searchParams.get('companyId');
  const scope = effectiveScope(guard.ctx.user, requested ? Number(requested) : null);
  if (scope.role === 'company_admin' && scope.companyId == null) return NextResponse.json({ error: 'Company scope is not configured' }, { status: 403 });

  const db = getDb();
  const rows =
    scope.crossCompany || scope.companyId == null
      ? await db.select().from(leaveTypes)
      : await db.select().from(leaveTypes).where(eq(leaveTypes.companyId, scope.companyId));

  return NextResponse.json({ leaveTypes: guard.ctx.user.role === 'employee' ? rows.filter(row => row.active) : rows });
}

export async function POST(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = body.name;
  const code = body.code;
  if (typeof name !== 'string' || !name.trim() || typeof code !== 'string' || !/^[A-Z0-9_-]{2,24}$/i.test(code.trim())) {
    return NextResponse.json({ error: 'name and code are required' }, { status: 400 });
  }

  const quota = body.annualQuota === undefined ? 0 : Number(body.annualQuota);
  const maxCarryForward = body.maxCarryForward === undefined ? 0 : Number(body.maxCarryForward);
  const accrual = body.accrual === undefined ? 'yearly' : body.accrual;
  if (!Number.isFinite(quota) || quota < 0 || Math.round(quota * 2) !== quota * 2
    || !Number.isFinite(maxCarryForward) || maxCarryForward < 0 || Math.round(maxCarryForward * 2) !== maxCarryForward * 2) {
    return NextResponse.json({ error: 'Quota values must be non-negative amounts in half-day increments' }, { status: 400 });
  }
  if (!['yearly', 'monthly'].includes(String(accrual))) {
    return NextResponse.json({ error: 'accrual must be yearly or monthly' }, { status: 400 });
  }
  for (const key of ['isPaid', 'carryForward', 'requiresApproval', 'active']) {
    if (body[key] !== undefined && typeof body[key] !== 'boolean') {
      return NextResponse.json({ error: `${key} must be true or false` }, { status: 400 });
    }
  }
  const roles = Array.isArray(body.approverRoles) ? body.approverRoles : ['company_admin'];
  if (roles.some(role => !['company_admin', 'super_admin'].includes(String(role)))) {
    return NextResponse.json({ error: 'approverRoles contains an unsupported role' }, { status: 400 });
  }

  const scope = effectiveScope(guard.ctx.user, body.companyId != null ? Number(body.companyId) : null);
  const companyId = scope.role === 'super_admin' ? Number(body.companyId) : scope.companyId;
  if (!companyId || !Number.isInteger(companyId)) {
    return NextResponse.json({ error: 'companyId is required' }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  const isPaid = typeof body.isPaid === 'boolean' ? body.isPaid : true;
  const requiresApproval = typeof body.requiresApproval === 'boolean' ? body.requiresApproval : true;
  const active = typeof body.active === 'boolean' ? body.active : true;
  const insert = await db
    .insert(leaveTypes)
    .values({
      companyId,
      name: name.trim(),
      code: code.trim().toUpperCase(),
      isPaid,
      annualQuota: quota,
      accrual: String(accrual),
      carryForward: body.carryForward === true,
      maxCarryForward,
      requiresApproval,
      approverRoles:
        typeof body.approverRoles === 'string'
          ? body.approverRoles
          : JSON.stringify(body.approverRoles ?? ['company_admin']),
      active,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: leaveTypes.id });

  return NextResponse.json({ success: true, id: insert[0]?.id });
}
