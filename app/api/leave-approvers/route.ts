import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { employees, leaveApprovers, leaveTypes, users } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { effectiveScope } from '@/app/lib/leave/helpers';

export async function GET(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const requested = url.searchParams.get('companyId');
  const scope = effectiveScope(guard.ctx.user, requested ? Number(requested) : null);
  if (scope.role === 'company_admin' && scope.companyId == null) return NextResponse.json({ error: 'Company scope is not configured' }, { status: 403 });

  const db = getDb();
  const rows =
    scope.role === 'super_admin' && scope.companyId == null
      ? await db
          .select({
            id: leaveApprovers.id,
            companyId: leaveApprovers.companyId,
            leaveTypeId: leaveApprovers.leaveTypeId,
            employeeId: leaveApprovers.employeeId,
            approverUserId: leaveApprovers.approverUserId,
            priority: leaveApprovers.priority,
            active: leaveApprovers.active,
            approverEmail: users.email,
            approverRole: users.role,
          })
          .from(leaveApprovers)
          .leftJoin(users, eq(users.id, leaveApprovers.approverUserId))
      : await db
          .select({
            id: leaveApprovers.id,
            companyId: leaveApprovers.companyId,
            leaveTypeId: leaveApprovers.leaveTypeId,
            employeeId: leaveApprovers.employeeId,
            approverUserId: leaveApprovers.approverUserId,
            priority: leaveApprovers.priority,
            active: leaveApprovers.active,
            approverEmail: users.email,
            approverRole: users.role,
          })
          .from(leaveApprovers)
          .leftJoin(users, eq(users.id, leaveApprovers.approverUserId))
          .where(eq(leaveApprovers.companyId, scope.companyId!));

  return NextResponse.json({ approvers: rows });
}

export async function POST(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const scope = effectiveScope(guard.ctx.user, body.companyId ? Number(body.companyId) : null);
  const companyId = scope.role === 'super_admin' ? Number(body.companyId) : scope.companyId;
  if (!companyId || !Number.isInteger(companyId)) {
    return NextResponse.json({ error: 'companyId is required' }, { status: 400 });
  }

  const approverUserId = Number(body.approverUserId);
  if (!Number.isInteger(approverUserId) || approverUserId <= 0) {
    return NextResponse.json({ error: 'approverUserId is required' }, { status: 400 });
  }

  const db = getDb();
  const target = await db.select().from(users).where(eq(users.id, approverUserId)).limit(1);
  if (!target[0]) return NextResponse.json({ error: 'Approver user not found' }, { status: 404 });

  const okRole = target[0].role === 'company_admin' || target[0].role === 'super_admin';
  const okCompany = target[0].role === 'super_admin' || target[0].companyId === companyId;
  if (!okRole || !okCompany) {
    return NextResponse.json(
      { error: 'Approver must be company_admin of this company, or a super_admin' },
      { status: 400 },
    );
  }

  const leaveTypeId = body.leaveTypeId != null ? Number(body.leaveTypeId) : null;
  if (leaveTypeId != null) {
    if (!Number.isInteger(leaveTypeId) || leaveTypeId <= 0) return NextResponse.json({ error: 'Invalid leaveTypeId' }, { status: 400 });
    const type = await db.select({ id: leaveTypes.id }).from(leaveTypes)
      .where(and(eq(leaveTypes.id, leaveTypeId), eq(leaveTypes.companyId, companyId))).limit(1);
    if (!type[0]) return NextResponse.json({ error: 'Leave type is outside this company' }, { status: 400 });
  }

  const employeeId = body.employeeId == null || body.employeeId === '' ? null : Number(body.employeeId);
  if (employeeId != null) {
    if (!Number.isInteger(employeeId) || employeeId <= 0) return NextResponse.json({ error: 'Invalid employeeId' }, { status: 400 });
    const employee = await db.select({ id: employees.id }).from(employees)
      .where(and(eq(employees.id, employeeId), eq(employees.companyId, companyId))).limit(1);
    if (!employee[0]) return NextResponse.json({ error: 'Employee is outside this company' }, { status: 400 });
  }
  const priority = body.priority == null ? 1 : Number(body.priority);
  if (!Number.isInteger(priority) || priority < 1 || priority > 100) return NextResponse.json({ error: 'priority must be an integer from 1 to 100' }, { status: 400 });

  const existing = await db.select().from(leaveApprovers).where(and(
    eq(leaveApprovers.companyId, companyId),
    eq(leaveApprovers.approverUserId, approverUserId),
    eq(leaveApprovers.active, true),
  ));
  if (existing.some(row => row.leaveTypeId === leaveTypeId && row.employeeId === employeeId)) {
    return NextResponse.json({ error: 'This approver assignment already exists' }, { status: 409 });
  }

  const insert = await db
    .insert(leaveApprovers)
    .values({
      companyId,
      leaveTypeId,
      employeeId,
      approverUserId,
      priority,
      active: true,
    })
    .returning({ id: leaveApprovers.id });

  return NextResponse.json({ success: true, id: insert[0]?.id });
}

export async function DELETE(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const id = Number(url.searchParams.get('id'));
  if (!Number.isInteger(id)) return NextResponse.json({ error: 'id query param is required' }, { status: 400 });

  const db = getDb();
  const rows = await db.select().from(leaveApprovers).where(eq(leaveApprovers.id, id)).limit(1);
  const row = rows[0];
  if (!row) return NextResponse.json({ error: 'Approver not found' }, { status: 404 });

  const user = guard.ctx.user;
  if (user.role !== 'super_admin' && user.companyId !== row.companyId) {
    return NextResponse.json({ error: 'Company scope violation' }, { status: 403 });
  }

  await db.delete(leaveApprovers).where(eq(leaveApprovers.id, id));
  return NextResponse.json({ success: true });
}
