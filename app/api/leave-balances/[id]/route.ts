import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { employees, leaveBalanceAudits, leaveBalances } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason) return NextResponse.json({ error: 'reason is required' }, { status: 400 });

  const values = {} as { entitled?: number; used?: number; pending?: number };
  for (const key of ['entitled', 'used', 'pending'] as const) {
    if (body[key] === undefined) continue;
    const value = Number(body[key]);
    if (!Number.isFinite(value) || value < 0 || Math.round(value * 2) !== value * 2) {
      return NextResponse.json({ error: `${key} must be a non-negative amount in half-day increments` }, { status: 400 });
    }
    values[key] = value;
  }
  if (!Object.keys(values).length) return NextResponse.json({ error: 'At least one balance field is required' }, { status: 400 });

  const db = getDb();
  const balanceRows = await db.select().from(leaveBalances).where(eq(leaveBalances.id, id)).limit(1);
  const balance = balanceRows[0];
  if (!balance) return NextResponse.json({ error: 'Balance not found' }, { status: 404 });
  const employeeRows = await db.select({ companyId: employees.companyId }).from(employees)
    .where(eq(employees.id, balance.employeeId)).limit(1);
  const employee = employeeRows[0];
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  const user = guard.ctx.user;
  if (user.role !== 'super_admin' && user.companyId !== employee.companyId) {
    return NextResponse.json({ error: 'Company scope violation' }, { status: 403 });
  }

  const after = {
    entitled: values.entitled ?? balance.entitled,
    used: values.used ?? balance.used,
    pending: values.pending ?? balance.pending,
  };
  const now = Date.now();
  const [, auditResult] = await db.$client.batch([
    db.$client.prepare(`UPDATE leave_balances SET entitled = ?, used = ?, pending = ?, updated_at = ?
      WHERE id = ? AND entitled = ? AND used = ? AND pending = ?`)
      .bind(after.entitled, after.used, after.pending, now, id, balance.entitled, balance.used, balance.pending),
    db.$client.prepare(`INSERT INTO leave_balance_audits
      (company_id, employee_id, leave_balance_id, action, reason, actor_user_id, actor_email,
       before_entitled, after_entitled, before_used, after_used, before_pending, after_pending,
       created_at)
      SELECT ?, ?, ?, 'admin_balance_adjustment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE changes() = 1 RETURNING id`)
      .bind(employee.companyId, balance.employeeId, id, reason, user.id, user.email,
        balance.entitled, after.entitled, balance.used, after.used, balance.pending, after.pending, now),
  ]);
  const auditId = (auditResult as D1Result<{ id: number }>).results?.[0]?.id;
  if (!auditId) return NextResponse.json({ error: 'Balance changed while saving. Refresh and retry.' }, { status: 409 });

  return NextResponse.json({ success: true, reason, actor: user.email, before: balance, after });
}
