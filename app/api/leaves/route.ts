import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPool } from '@/db';
import { companies, employees, leaveApprovers, leaveBalances, leaveRequests, leaveTypes } from '@/db/schema';
import { and, desc, eq, sql } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { approversFor, countLeaveDays, effectiveScope, getOrCreateBalance, isIsoDate } from '@/app/lib/leave/helpers';

export async function GET(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['employee', 'company_admin', 'super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const rawCompanyId = url.searchParams.get('companyId');
  const requestedCompanyId = rawCompanyId == null ? null : Number(rawCompanyId);
  if (rawCompanyId != null && (!Number.isInteger(requestedCompanyId) || requestedCompanyId! <= 0)) {
    return NextResponse.json({ error: 'Invalid companyId' }, { status: 400 });
  }

  const scope = effectiveScope(guard.ctx.user, requestedCompanyId);
  const db = getDb();
  if (scope.role === 'company_admin' && scope.companyId == null) {
    return NextResponse.json({ error: 'Company scope is not configured' }, { status: 403 });
  }
  const conditions = [];
  if (scope.role === 'employee') {
    if (scope.employeeId == null) return NextResponse.json({ leaves: [] });
    conditions.push(eq(leaveRequests.employeeId, scope.employeeId));
  } else if (scope.companyId != null) {
    conditions.push(eq(leaveRequests.companyId, scope.companyId));
  }

  const rows = await db.select({
    id: leaveRequests.id,
    employeeId: leaveRequests.employeeId,
    companyId: leaveRequests.companyId,
    leaveType: leaveRequests.leaveType,
    leaveTypeId: leaveRequests.leaveTypeId,
    startsOn: leaveRequests.startsOn,
    endsOn: leaveRequests.endsOn,
    totalDays: leaveRequests.totalDays,
    paidDays: leaveRequests.paidDays,
    unpaidDays: leaveRequests.unpaidDays,
    isHalfDay: leaveRequests.isHalfDay,
    halfDaySession: leaveRequests.halfDaySession,
    reason: leaveRequests.reason,
    status: leaveRequests.status,
    reviewedBy: leaveRequests.reviewedBy,
    reviewedAt: leaveRequests.reviewedAt,
    employeeName: employees.fullName,
    employeeCode: employees.employeeCode,
    companyName: companies.name,
    leaveTypeName: leaveTypes.name,
    leaveTypeCode: leaveTypes.code,
    leaveTypeIsPaid: leaveTypes.isPaid,
  })
    .from(leaveRequests)
    .leftJoin(employees, eq(employees.id, leaveRequests.employeeId))
    .leftJoin(companies, eq(companies.id, leaveRequests.companyId))
    .leftJoin(leaveTypes, eq(leaveTypes.id, leaveRequests.leaveTypeId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(leaveRequests.id));

  let visibleRows = rows;
  let canReviewIds = new Set<number>();
  if (scope.role === 'company_admin' && scope.companyId != null) {
    const assignments = await db.select().from(leaveApprovers).where(eq(leaveApprovers.companyId, scope.companyId));
    const activeAssignments = assignments.filter(a => a.active);
    if (activeAssignments.length > 0) {
      const matches = (row: typeof rows[number]) => activeAssignments.some(a =>
        a.approverUserId === guard.ctx.user.id
        && (a.leaveTypeId == null || a.leaveTypeId === row.leaveTypeId)
        && (a.employeeId == null || a.employeeId === row.employeeId));
      visibleRows = rows.filter(row => matches(row));
    } else {
      // When no explicit leave approvers are configured for the company, its company admin can view and review all company requests.
      visibleRows = rows;
    }
    canReviewIds = new Set(visibleRows.filter(row => ['pending', 'approved'].includes(row.status)).map(row => row.id));
  } else if (scope.role === 'super_admin') {
    canReviewIds = new Set(rows.filter(row => ['pending', 'approved'].includes(row.status)).map(row => row.id));
  }

  const leaves = visibleRows.map(row => ({
    ...row,
    leaveTypeName: row.leaveTypeName ?? row.leaveType,
    leaveTypeCode: row.leaveTypeCode ?? row.leaveType,
    isPaid: row.leaveTypeIsPaid ?? String(row.leaveType).toUpperCase() !== 'UNPAID',
    canReview: canReviewIds.has(row.id),
  }));
  return NextResponse.json({ leaves });
}

export async function POST(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['employee', 'company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const leaveTypeId = Number(body.leaveTypeId);
  const leaveTypeCode = typeof body.leaveType === 'string' ? body.leaveType.trim().toUpperCase() : '';
  const startsOn = typeof body.startsOn === 'string' ? body.startsOn : '';
  const endsOn = typeof body.endsOn === 'string' ? body.endsOn : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const isHalfDay = body.isHalfDay === true;
  const halfDaySession = body.halfDaySession === 'PM' ? 'PM' : 'AM';
  if (!isIsoDate(startsOn) || !isIsoDate(endsOn)) {
    return NextResponse.json({ error: 'Use valid YYYY-MM-DD start and end dates' }, { status: 400 });
  }
  if (!reason) return NextResponse.json({ error: 'A reason is required' }, { status: 400 });
  if (startsOn.slice(0, 4) !== endsOn.slice(0, 4)) {
    return NextResponse.json({ error: 'A leave request must stay within one calendar year' }, { status: 400 });
  }

  const scope = effectiveScope(guard.ctx.user);
  const db = getDb();
  let employeeId: number | null = null;
  let companyId: number | null = null;
  if (scope.role === 'employee') {
    employeeId = scope.employeeId;
    if (employeeId == null) return NextResponse.json({ error: 'Employee account is not linked to an employee record' }, { status: 403 });
    const employeeRows = await db.select({ id: employees.id, companyId: employees.companyId })
      .from(employees).where(eq(employees.id, employeeId)).limit(1);
    if (!employeeRows[0]) return NextResponse.json({ error: 'Employee record not found' }, { status: 403 });
    if (scope.companyId != null && employeeRows[0].companyId !== scope.companyId) {
      return NextResponse.json({ error: 'Employee company does not match the signed-in account' }, { status: 403 });
    }
    companyId = employeeRows[0].companyId;
  } else {
    const targetId = Number(body.employeeId);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });
    }
    const emp = await db.select({ id: employees.id, companyId: employees.companyId })
      .from(employees).where(eq(employees.id, targetId)).limit(1);
    if (!emp[0]) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
    if (scope.role === 'company_admin' && emp[0].companyId !== scope.companyId) {
      return NextResponse.json({ error: 'Company scope violation' }, { status: 403 });
    }
    employeeId = emp[0].id;
    companyId = emp[0].companyId;
  }
  if (!employeeId || !companyId) return NextResponse.json({ error: 'Could not resolve employee/company' }, { status: 400 });

  const typeRows = Number.isInteger(leaveTypeId) && leaveTypeId > 0
    ? await db.select().from(leaveTypes).where(and(eq(leaveTypes.id, leaveTypeId), eq(leaveTypes.companyId, companyId))).limit(1)
    : leaveTypeCode
      ? await db.select().from(leaveTypes).where(and(eq(leaveTypes.companyId, companyId), eq(leaveTypes.code, leaveTypeCode))).limit(1)
      : [];
  const type = typeRows[0];
  if (!type) return NextResponse.json({ error: 'Unknown leave type for this company' }, { status: 400 });
  if (!type.active) return NextResponse.json({ error: 'This leave type is inactive' }, { status: 400 });

  const today = new Date().toISOString().slice(0, 10);
  if (startsOn < today) return NextResponse.json({ error: 'Leave cannot start in the past' }, { status: 400 });
  const totalDays = await countLeaveDays(companyId, startsOn, endsOn, isHalfDay);
  if (totalDays <= 0) {
    return NextResponse.json({ error: 'The selected dates contain no working leave days. Weekends and holidays are not charged.' }, { status: 400 });
  }

  const idempotencyKey = typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim().length > 0 && body.idempotencyKey.length <= 128
    ? body.idempotencyKey.trim()
    : crypto.randomUUID();
  const duplicate = await db.select({ id: leaveRequests.id, employeeId: leaveRequests.employeeId,
    startsOn: leaveRequests.startsOn, endsOn: leaveRequests.endsOn, leaveTypeId: leaveRequests.leaveTypeId,
    isHalfDay: leaveRequests.isHalfDay, halfDaySession: leaveRequests.halfDaySession,
    reason: leaveRequests.reason,
    paidDays: leaveRequests.paidDays, unpaidDays: leaveRequests.unpaidDays })
    .from(leaveRequests).where(eq(leaveRequests.idempotencyKey, idempotencyKey)).limit(1);
  if (duplicate[0]) {
    if (duplicate[0].employeeId !== employeeId || duplicate[0].startsOn !== startsOn || duplicate[0].endsOn !== endsOn
      || duplicate[0].leaveTypeId !== type.id || duplicate[0].isHalfDay !== isHalfDay
      || duplicate[0].halfDaySession !== (isHalfDay ? halfDaySession : null) || duplicate[0].reason !== reason) {
      return NextResponse.json({ error: 'Idempotency key was already used for another request' }, { status: 409 });
    }
    return NextResponse.json({ success: true, id: duplicate[0].id, paidDays: duplicate[0].paidDays,
      unpaidDays: duplicate[0].unpaidDays, duplicate: true });
  }

  const year = Number(startsOn.slice(0, 4));
  let paidDays = 0;
  let balance: Awaited<ReturnType<typeof getOrCreateBalance>> = null;
  if (type.isPaid) {
    balance = await getOrCreateBalance(employeeId, type.id, year);
    const remaining = balance ? Math.max(0, balance.entitled - balance.used - balance.pending) : 0;
    paidDays = Math.min(totalDays, remaining);
  }
  const unpaidDays = Math.max(0, totalDays - paidDays);
  const status = type.requiresApproval ? 'pending' : 'approved';
  const now = Date.now();
  let newId: number | null = null;

  try {
    if (paidDays > 0 && balance) {
      const reserveField = type.requiresApproval ? 'pending' : 'used';
      const conn = await getPool().getConnection();
      try {
        await conn.beginTransaction();
        const [updRes] = await conn.query(
          `UPDATE leave_balances
           SET ${reserveField} = ${reserveField} + ?, updated_at = ?
           WHERE id = ? AND entitled - used - pending >= ?`,
          [paidDays, now, balance.id, paidDays],
        );
        const affected = (updRes as { affectedRows?: number }).affectedRows ?? 0;
        if (affected !== 1) {
          await conn.rollback();
          newId = null;
        } else {
          const [insRes] = await conn.query(
            `INSERT INTO leave_requests
              (employee_id, company_id, leave_type, leave_type_id, starts_on, ends_on,
               total_days, paid_days, unpaid_days, idempotency_key, is_half_day, half_day_session, reason,
               status, reviewed_by, reviewed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              employeeId, companyId, type.code, type.id, startsOn, endsOn, totalDays, paidDays,
              unpaidDays, idempotencyKey, isHalfDay ? 1 : 0, isHalfDay ? halfDaySession : null, reason,
              status, status === 'approved' ? guard.ctx.user.email : null, status === 'approved' ? now : null,
            ],
          );
          newId = (insRes as { insertId?: number }).insertId ?? null;
          await conn.commit();
        }
      } catch (txErr) {
        await conn.rollback();
        throw txErr;
      } finally {
        conn.release();
      }
      if (!newId) {
        const current = await db.select().from(leaveBalances).where(eq(leaveBalances.id, balance.id)).limit(1);
        const remaining = current[0] ? Math.max(0, current[0].entitled - current[0].used - current[0].pending) : 0;
        return NextResponse.json({ error: 'Leave balance changed while submitting. Please retry.', remaining, requested: totalDays }, { status: 409 });
      }
    } else {
      const insert = await db.insert(leaveRequests).values({
        employeeId, companyId, leaveType: type.code, leaveTypeId: type.id,
        startsOn, endsOn, totalDays, paidDays: 0, unpaidDays, idempotencyKey, isHalfDay,
        halfDaySession: isHalfDay ? halfDaySession : null, reason, status,
        reviewedBy: status === 'approved' ? guard.ctx.user.email : null,
        reviewedAt: status === 'approved' ? new Date(now) : null,
      }).$returningId();
      newId = insert[0]?.id ?? null;
    }
  } catch (error) {
    const existing = await db.select({ id: leaveRequests.id, employeeId: leaveRequests.employeeId,
      startsOn: leaveRequests.startsOn, endsOn: leaveRequests.endsOn, leaveTypeId: leaveRequests.leaveTypeId,
      isHalfDay: leaveRequests.isHalfDay, halfDaySession: leaveRequests.halfDaySession,
      reason: leaveRequests.reason,
      paidDays: leaveRequests.paidDays, unpaidDays: leaveRequests.unpaidDays })
      .from(leaveRequests).where(eq(leaveRequests.idempotencyKey, idempotencyKey)).limit(1);
    if (existing[0] && existing[0].employeeId === employeeId && existing[0].startsOn === startsOn
      && existing[0].endsOn === endsOn && existing[0].leaveTypeId === type.id
      && existing[0].isHalfDay === isHalfDay && existing[0].halfDaySession === (isHalfDay ? halfDaySession : null)
      && existing[0].reason === reason) {
      return NextResponse.json({ success: true, id: existing[0].id, paidDays: existing[0].paidDays,
        unpaidDays: existing[0].unpaidDays, duplicate: true });
    }
    if (existing[0]) return NextResponse.json({ error: 'Idempotency key was already used for another request' }, { status: 409 });
    console.error('[POST /api/leaves]', error);
    return NextResponse.json({ error: 'Unable to submit leave request' }, { status: 500 });
  }

  const approverIds = type.requiresApproval ? await approversFor(companyId, type.id, employeeId) : [];
  return NextResponse.json({ success: true, id: newId, status, totalDays, paidDays, unpaidDays, approvers: approverIds });
}
