import { NextRequest, NextResponse } from 'next/server';
import { getDb, getPool } from '@/db';
import { employees, leaveBalances, leaveRequests, leaveTypes } from '@/db/schema';
import { and, eq } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { approversFor, getOrCreateBalance } from '@/app/lib/leave/helpers';
import { getRuntimeEnv } from '@/app/lib/runtime';
import {
  buildNotificationEmailHtml,
  dispatchNotification,
  getCompanyNotificationSettings,
  resolveEmployeeContact,
  type NotificationRuntime,
} from '@/app/lib/notifications/service';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const guard = await requireAuth(req);
  if (!guard.ok) return guard.response;

  const { id: rawId } = await params;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const db = getDb();
  const rows = await db.select().from(leaveRequests).where(eq(leaveRequests.id, id)).limit(1);
  const request = rows[0];
  if (!request) return NextResponse.json({ error: 'Leave request not found' }, { status: 404 });

  const user = guard.ctx.user;
  const isAdmin = user.role === 'super_admin' || (user.role === 'company_admin' && user.companyId === request.companyId);
  const isOwnEmployee = user.role === 'employee' && user.employeeId === request.employeeId;
  if (!isAdmin && !isOwnEmployee) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  if (body.convertUnpaidDaysToPaid !== undefined) {
    if (!isAdmin) return NextResponse.json({ error: 'Only an administrator can convert unpaid leave to paid leave' }, { status: 403 });
    if (!['pending', 'approved'].includes(request.status)) {
      return NextResponse.json({ error: 'Only pending or approved requests can be reclassified' }, { status: 400 });
    }
    if (user.role === 'company_admin') {
      const assigned = await approversFor(request.companyId as number, request.leaveTypeId, request.employeeId);
      if (!assigned.includes(user.id)) return NextResponse.json({ error: 'Not an assigned approver' }, { status: 403 });
    }

    const amount = Number(body.convertUnpaidDaysToPaid);
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 2) !== amount * 2) {
      return NextResponse.json({ error: 'Enter a positive amount in half-day increments' }, { status: 400 });
    }
    if (!reason) return NextResponse.json({ error: 'A reason is required for this correction' }, { status: 400 });
    if (amount > request.unpaidDays) return NextResponse.json({ error: 'Conversion exceeds the unpaid days on this request' }, { status: 400 });

    const paidTypeId = Number(body.paidTypeId);
    if (!Number.isInteger(paidTypeId) || paidTypeId <= 0) {
      return NextResponse.json({ error: 'Choose a paid leave type for this correction' }, { status: 400 });
    }
    const typeRows = await db.select().from(leaveTypes)
      .where(and(eq(leaveTypes.id, paidTypeId), eq(leaveTypes.companyId, request.companyId as number))).limit(1);
    const paidType = typeRows[0];
    if (!paidType || !paidType.active || !paidType.isPaid) {
      return NextResponse.json({ error: 'Selected leave type is not an active paid leave type for this company' }, { status: 400 });
    }
    if (request.paidDays > 0 && request.leaveTypeId !== paidType.id) {
      return NextResponse.json({ error: 'A request with paid days already allocated must keep its current leave type' }, { status: 400 });
    }
    if (user.role === 'company_admin' && paidType.id !== request.leaveTypeId) {
      const assignedToPaidType = await approversFor(request.companyId as number, paidType.id, request.employeeId);
      if (!assignedToPaidType.includes(user.id)) return NextResponse.json({ error: 'Not an assigned approver for the selected paid leave type' }, { status: 403 });
    }

    const year = Number(request.startsOn.slice(0, 4));
    const balance = await getOrCreateBalance(request.employeeId, paidType.id, year);
    if (!balance) return NextResponse.json({ error: 'Could not load the paid leave balance' }, { status: 409 });
    const remaining = Math.max(0, balance.entitled - balance.used - balance.pending);
    if (remaining < amount) {
      return NextResponse.json({ error: 'Insufficient paid leave balance', remaining, requested: amount }, { status: 409 });
    }

    const now = Date.now();
    const bookedField = request.status === 'pending' ? 'pending' : 'used';
    let ok = false;
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const [balRes] = await conn.query(
        `UPDATE leave_balances SET ${bookedField} = ${bookedField} + ?, updated_at = ?
         WHERE id = ? AND entitled - used - pending >= ?`,
        [amount, now, balance.id, amount],
      );
      if (((balRes as { affectedRows?: number }).affectedRows ?? 0) !== 1) {
        await conn.rollback();
      } else {
        const [reqRes] = await conn.query(
          `UPDATE leave_requests
           SET leave_type = ?, leave_type_id = ?, paid_days = paid_days + ?, unpaid_days = unpaid_days - ?
           WHERE id = ? AND status = ? AND unpaid_days >= ?`,
          [paidType.code, paidType.id, amount, amount, id, request.status, amount],
        );
        if (((reqRes as { affectedRows?: number }).affectedRows ?? 0) !== 1) {
          await conn.rollback();
        } else {
          await conn.query(
            `INSERT INTO leave_balance_audits
              (company_id, employee_id, leave_balance_id, leave_request_id, action, reason, actor_user_id, actor_email,
               before_entitled, after_entitled, before_used, after_used, before_pending, after_pending,
               before_paid_days, after_paid_days, before_unpaid_days, after_unpaid_days, created_at)
             VALUES (?, ?, ?, ?, 'convert_unpaid_to_paid', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              request.companyId, request.employeeId, balance.id, id, reason, user.id, user.email,
              balance.entitled, balance.entitled, balance.used,
              request.status === 'approved' ? balance.used + amount : balance.used,
              balance.pending, request.status === 'pending' ? balance.pending + amount : balance.pending,
              request.paidDays, request.paidDays + amount, request.unpaidDays, request.unpaidDays - amount, now,
            ],
          );
          await conn.commit();
          ok = true;
        }
      }
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    if (!ok) return NextResponse.json({ error: 'Balance or request changed. Refresh and retry.' }, { status: 409 });
    return NextResponse.json({ success: true, paidDays: request.paidDays + amount, unpaidDays: request.unpaidDays - amount });
  }

  const status = typeof body.status === 'string' ? body.status : '';
  if (!['approved', 'rejected', 'cancelled'].includes(status)) {
    return NextResponse.json({ error: 'status must be approved/rejected/cancelled' }, { status: 400 });
  }
  if (!isAdmin) {
    if (status !== 'cancelled') return NextResponse.json({ error: 'Employees can only cancel their own requests' }, { status: 403 });
    if (request.status !== 'pending') return NextResponse.json({ error: 'Only pending requests can be cancelled' }, { status: 400 });
  } else {
    if (user.role === 'company_admin') {
      const assigned = await approversFor(request.companyId as number, request.leaveTypeId, request.employeeId);
      if (!assigned.includes(user.id)) return NextResponse.json({ error: 'Not an assigned approver' }, { status: 403 });
    }
    if (request.status !== 'pending') return NextResponse.json({ error: 'Only pending requests can be reviewed' }, { status: 400 });
  }

  const balance = request.leaveTypeId != null && request.paidDays > 0
    ? await getOrCreateBalance(request.employeeId, request.leaveTypeId, Number(request.startsOn.slice(0, 4)))
    : null;
  if (request.paidDays > 0 && !balance) return NextResponse.json({ error: 'Paid leave balance is missing; ask an administrator to reconcile it' }, { status: 409 });

  const now = Date.now();
  const reviewedStatus = status as 'approved' | 'rejected' | 'cancelled';
  if (balance && request.paidDays > 0) {
    let ok = false;
    const conn = await getPool().getConnection();
    try {
      await conn.beginTransaction();
      const [balRes] = reviewedStatus === 'approved'
        ? await conn.query(
          `UPDATE leave_balances SET pending = pending - ?, used = used + ?, updated_at = ? WHERE id = ? AND pending >= ?`,
          [request.paidDays, request.paidDays, now, balance.id, request.paidDays],
        )
        : await conn.query(
          `UPDATE leave_balances SET pending = pending - ?, updated_at = ? WHERE id = ? AND pending >= ?`,
          [request.paidDays, now, balance.id, request.paidDays],
        );
      if (((balRes as { affectedRows?: number }).affectedRows ?? 0) !== 1) {
        await conn.rollback();
      } else {
        const [reqRes] = await conn.query(
          `UPDATE leave_requests SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ? AND status = 'pending'`,
          [reviewedStatus, user.email, now, id],
        );
        if (((reqRes as { affectedRows?: number }).affectedRows ?? 0) !== 1) {
          await conn.rollback();
        } else {
          await conn.query(
            `INSERT INTO leave_balance_audits
              (company_id, employee_id, leave_balance_id, leave_request_id, action, reason, actor_user_id, actor_email,
               before_entitled, after_entitled, before_used, after_used, before_pending, after_pending,
               before_paid_days, after_paid_days, before_unpaid_days, after_unpaid_days, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              request.companyId, request.employeeId, balance.id, id, `request_${reviewedStatus}`,
              typeof body.comment === 'string' && body.comment.trim() ? body.comment.trim() : `Leave request ${reviewedStatus}`,
              user.id, user.email, balance.entitled, balance.entitled, balance.used,
              reviewedStatus === 'approved' ? balance.used + request.paidDays : balance.used,
              balance.pending, balance.pending - request.paidDays, request.paidDays, request.paidDays,
              request.unpaidDays, request.unpaidDays, now,
            ],
          );
          await conn.commit();
          ok = true;
        }
      }
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
    if (!ok) return NextResponse.json({ error: 'The request or balance changed. Refresh and retry.' }, { status: 409 });
  } else {
    const [updated] = await db.update(leaveRequests)
      .set({ status: reviewedStatus, reviewedBy: user.email, reviewedAt: new Date(now) })
      .where(and(eq(leaveRequests.id, id), eq(leaveRequests.status, 'pending')));
    if (!(updated as { affectedRows?: number }).affectedRows) {
      return NextResponse.json({ error: 'The request changed. Refresh and retry.' }, { status: 409 });
    }
  }

  if (reviewedStatus === 'approved' || reviewedStatus === 'rejected') {
    try {
      const runtime = getRuntimeEnv() as unknown as NotificationRuntime;
      const contact = await resolveEmployeeContact(runtime.DB, request.employeeId);
      if (contact) {
        const settings = await getCompanyNotificationSettings(runtime.DB, contact.companyId);
        const approved = reviewedStatus === 'approved';
        const title = approved ? 'Leave Request Approved' : 'Leave Request Rejected';
        const dateRange = request.endsOn && request.endsOn !== request.startsOn
          ? `${request.startsOn} to ${request.endsOn}`
          : request.startsOn;
        const bodyText = `Your ${request.leaveType || 'leave'} request for ${dateRange} has been ${reviewedStatus} by ${user.email}.`;
        await dispatchNotification(runtime, {
          companyId: contact.companyId,
          userId: contact.userId,
          employeeId: contact.id,
          kind: approved ? 'leave_approved' : 'leave_rejected',
          severity: approved ? 'success' : 'danger',
          title,
          body: bodyText,
          actionPath: '/portal',
          emailTo: contact.email,
          emailSubject: title,
          emailHtml: buildNotificationEmailHtml(title, bodyText, approved ? 'Approved' : 'Rejected', approved ? '#059669' : '#dc2626'),
          sendEmail: settings.leaveStatusEmailEnabled,
          dedupKey: `leave_status:${id}:${reviewedStatus}`,
        });
      }
    } catch {
      // Never fail leave review response if notification/email fails
    }
  }

  return NextResponse.json({ success: true, status: reviewedStatus });
}
