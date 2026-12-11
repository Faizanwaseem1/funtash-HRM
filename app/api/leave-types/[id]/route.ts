import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPool } from '@/db';
import { employees, leaveBalanceAudits, leaveBalances, leaveRequests, leaveTypes } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { calculateEntitlement } from '@/app/lib/leave/helpers';

async function loadScoped(id: number, user: { role: string; companyId: number | null }) {
  const db = getDb();
  const rows = await db.select().from(leaveTypes).where(eq(leaveTypes.id, id)).limit(1);
  const type = rows[0];
  if (!type) return { error: NextResponse.json({ error: 'Leave type not found' }, { status: 404 }) };
  if (user.role !== 'super_admin' && user.companyId !== type.companyId) {
    return { error: NextResponse.json({ error: 'Company scope violation' }, { status: 403 }) };
  }
  return { db, type };
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const loaded = await loadScoped(id, guard.ctx.user);
  if ('error' in loaded) return loaded.error;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const updates: Partial<typeof leaveTypes.$inferInsert> = { updatedAt: new Date() };
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim()) return NextResponse.json({ error: 'name is required' }, { status: 400 });
    updates.name = body.name.trim();
  }
  if (body.code !== undefined) {
    if (typeof body.code !== 'string' || !/^[A-Z0-9_-]{2,24}$/i.test(body.code.trim())) return NextResponse.json({ error: 'code must be 2–24 letters, digits, underscores, or hyphens' }, { status: 400 });
    updates.code = body.code.trim().toUpperCase();
  }
  for (const key of ['isPaid', 'carryForward', 'requiresApproval', 'active'] as const) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== 'boolean') return NextResponse.json({ error: `${key} must be true or false` }, { status: 400 });
      updates[key] = body[key];
    }
  }
  for (const key of ['annualQuota', 'maxCarryForward'] as const) {
    if (body[key] !== undefined) {
      const value = Number(body[key]);
      if (!Number.isFinite(value) || value < 0 || Math.round(value * 2) !== value * 2) {
        return NextResponse.json({ error: `${key} must be a non-negative amount in half-day increments` }, { status: 400 });
      }
      updates[key] = value;
    }
  }
  if (body.accrual !== undefined) {
    if (!['yearly', 'monthly'].includes(String(body.accrual))) return NextResponse.json({ error: 'accrual must be yearly or monthly' }, { status: 400 });
    updates.accrual = String(body.accrual);
  }
  if (body.approverRoles !== undefined) {
    let roles: unknown = body.approverRoles;
    if (typeof roles === 'string') {
      try { roles = JSON.parse(roles); } catch { return NextResponse.json({ error: 'approverRoles must be a JSON array' }, { status: 400 }); }
    }
    if (!Array.isArray(roles) || roles.some(role => !['company_admin', 'super_admin'].includes(String(role)))) {
      return NextResponse.json({ error: 'approverRoles must contain company_admin or super_admin' }, { status: 400 });
    }
    updates.approverRoles = JSON.stringify(roles);
  }

  await loaded.db.update(leaveTypes).set(updates).where(eq(leaveTypes.id, id));
  let balancesUpdated = 0;
  if (body.annualQuota !== undefined && body.applyToExistingBalances === true) {
    const currentYear = new Date().getFullYear();
    const changedBalances = await loaded.db.select().from(leaveBalances).where(and(
      eq(leaveBalances.leaveTypeId, id), eq(leaveBalances.year, currentYear),
    ));
    const newType = { ...loaded.type, ...updates } as typeof loaded.type;
    for (const balance of changedBalances) {
      const [employeeRows, priorRows] = await Promise.all([
        loaded.db.select({ joinedAt: employees.joinedAt, companyId: employees.companyId }).from(employees)
          .where(eq(employees.id, balance.employeeId)).limit(1),
        loaded.db.select().from(leaveBalances).where(and(
          eq(leaveBalances.employeeId, balance.employeeId),
          eq(leaveBalances.leaveTypeId, id),
          eq(leaveBalances.year, currentYear - 1),
        )).limit(1),
      ]);
      const prior = priorRows[0];
      const entitled = calculateEntitlement(newType, currentYear, employeeRows[0]?.joinedAt ?? null,
        prior ? prior.entitled - prior.used - prior.pending : 0);
      await loaded.db.update(leaveBalances).set({ entitled, updatedAt: new Date() }).where(eq(leaveBalances.id, balance.id));
      if (employeeRows[0]) {
        await loaded.db.insert(leaveBalanceAudits).values({
          companyId: employeeRows[0].companyId,
          employeeId: balance.employeeId,
          leaveBalanceId: balance.id,
          action: 'leave_type_quota_updated',
          reason: `Quota updated for ${newType.name}`,
          actorUserId: guard.ctx.user.id,
          actorEmail: guard.ctx.user.email,
          beforeEntitled: balance.entitled,
          afterEntitled: entitled,
          beforeUsed: balance.used,
          afterUsed: balance.used,
          beforePending: balance.pending,
          afterPending: balance.pending,
          createdAt: new Date(),
        });
      }
    }
    balancesUpdated = changedBalances.length;
  }
  return NextResponse.json({ success: true, balancesUpdated });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;
  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const loaded = await loadScoped(id, guard.ctx.user);
  if ('error' in loaded) return loaded.error;

  const pending = await loaded.db.select({
    id: leaveRequests.id,
    employeeId: leaveRequests.employeeId,
    leaveTypeId: leaveRequests.leaveTypeId,
    startsOn: leaveRequests.startsOn,
    paidDays: leaveRequests.paidDays,
  }).from(leaveRequests)
    .where(and(eq(leaveRequests.leaveTypeId, id), eq(leaveRequests.status, 'pending')));

  let cancelledRequests = 0;
  const now = Date.now();
  for (const request of pending) {
    if (request.paidDays > 0 && request.leaveTypeId != null) {
      const balanceRows = await loaded.db.select().from(leaveBalances).where(and(
        eq(leaveBalances.employeeId, request.employeeId),
        eq(leaveBalances.leaveTypeId, request.leaveTypeId),
        eq(leaveBalances.year, Number(request.startsOn.slice(0, 4))),
      )).limit(1);
      const balance = balanceRows[0];
      if (balance) {
        const conn = await getPool().getConnection();
        try {
          await conn.beginTransaction();
          await conn.query(
            'UPDATE leave_balances SET pending = GREATEST(0, pending - ?), updated_at = ? WHERE id = ?',
            [request.paidDays, now, balance.id],
          );
          const [updRes] = await conn.query(
            `UPDATE leave_requests SET status = 'cancelled', reviewed_by = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending'`,
            [guard.ctx.user.email, now, request.id],
          );
          if (((updRes as { affectedRows?: number }).affectedRows ?? 0) === 1) {
            await conn.commit();
            cancelledRequests++;
          } else {
            await conn.rollback();
          }
        } catch (err) {
          await conn.rollback();
          throw err;
        } finally {
          conn.release();
        }
      } else {
        const [result] = await loaded.db.update(leaveRequests)
          .set({ status: 'cancelled', reviewedBy: guard.ctx.user.email, reviewedAt: new Date(now) })
          .where(and(eq(leaveRequests.id, request.id), eq(leaveRequests.status, 'pending')));
        if ((result as { affectedRows?: number }).affectedRows) cancelledRequests++;
      }
    } else {
      const [result] = await loaded.db.update(leaveRequests)
        .set({ status: 'cancelled', reviewedBy: guard.ctx.user.email, reviewedAt: new Date(now) })
        .where(and(eq(leaveRequests.id, request.id), eq(leaveRequests.status, 'pending')));
      if ((result as { affectedRows?: number }).affectedRows) cancelledRequests++;
    }
  }

  await loaded.db.update(leaveTypes).set({ active: false, updatedAt: new Date(now) }).where(eq(leaveTypes.id, id));
  return NextResponse.json({ success: true, cancelledRequests });
}
