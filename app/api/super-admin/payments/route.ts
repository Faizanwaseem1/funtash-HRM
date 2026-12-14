import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { PAYMENT_METHODS, PAYMENT_STATUSES } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

export async function GET(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const companyId = Number(url.searchParams.get('companyId') || 0);
  const status = String(url.searchParams.get('status') || '').trim();

  const where: string[] = [];
  const binds: unknown[] = [];
  if (companyId > 0) {
    where.push('pay.company_id = ?');
    binds.push(companyId);
  }
  if (status && PAYMENT_STATUSES.includes(status as (typeof PAYMENT_STATUSES)[number])) {
    where.push('pay.status = ?');
    binds.push(status);
  }

  const sql = `
    SELECT pay.*, c.name AS company_name, p.name AS plan_name
      FROM subscription_payments pay
      JOIN companies c ON c.id = pay.company_id
      JOIN subscription_plans p ON p.id = pay.plan_id
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY pay.id DESC
     LIMIT 200`;

  const rows = await db().prepare(sql).bind(...binds).all<Record<string, unknown>>();
  return NextResponse.json({
    payments: (rows.results || []).map(r => ({
      id: Number(r.id),
      companyId: Number(r.company_id),
      companyName: String(r.company_name),
      subscriptionId: Number(r.subscription_id),
      planId: Number(r.plan_id),
      planName: String(r.plan_name),
      amount: Number(r.amount ?? 0),
      currency: String(r.currency || 'PKR'),
      status: String(r.status),
      paymentMethod: String(r.payment_method || 'manual'),
      referenceNo: r.reference_no ? String(r.reference_no) : '',
      paidAt: r.paid_at ? String(r.paid_at) : null,
      periodStart: r.period_start ? String(r.period_start) : null,
      periodEnd: r.period_end ? String(r.period_end) : null,
      notes: r.notes ? String(r.notes) : '',
      createdAt: Number(r.created_at),
    })),
  });
}

export async function POST(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const companyId = Number(body.companyId);
  if (!companyId) return NextResponse.json({ error: 'Company is required.' }, { status: 400 });

  let subscriptionId = Number(body.subscriptionId || 0);
  let planId = Number(body.planId || 0);
  let currency = String(body.currency || 'PKR');

  if (!subscriptionId) {
    const sub = await db()
      .prepare('SELECT id, plan_id, currency FROM company_subscriptions WHERE company_id = ? ORDER BY id DESC LIMIT 1')
      .bind(companyId)
      .first<{ id: number; plan_id: number; currency: string }>();
    if (!sub) return NextResponse.json({ error: 'Company has no subscription to attach payment to.' }, { status: 400 });
    subscriptionId = Number(sub.id);
    if (!planId) planId = Number(sub.plan_id);
    if (!body.currency) currency = sub.currency;
  } else if (!planId) {
    const sub = await db().prepare('SELECT plan_id, currency FROM company_subscriptions WHERE id = ?').bind(subscriptionId).first<{ plan_id: number; currency: string }>();
    if (!sub) return NextResponse.json({ error: 'Subscription not found.' }, { status: 404 });
    planId = Number(sub.plan_id);
    if (!body.currency) currency = sub.currency;
  }

  const amount = Math.max(0, Math.round(Number(body.amount ?? 0) || 0));
  if (amount <= 0) return NextResponse.json({ error: 'Payment amount must be greater than 0.' }, { status: 400 });

  const status = PAYMENT_STATUSES.includes(String(body.status) as (typeof PAYMENT_STATUSES)[number]) ? String(body.status) : 'paid';
  const method = PAYMENT_METHODS.includes(String(body.paymentMethod) as (typeof PAYMENT_METHODS)[number]) ? String(body.paymentMethod) : 'bank_transfer';
  const paidAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.paidAt || '')) ? String(body.paidAt) : new Date().toISOString().slice(0, 10);
  const now = Date.now();

  const res = await db()
    .prepare(
      `INSERT INTO subscription_payments
       (company_id, subscription_id, plan_id, amount, currency, status, payment_method, reference_no, paid_at, period_start, period_end, notes, recorded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      companyId,
      subscriptionId,
      planId,
      amount,
      currency,
      status,
      method,
      String(body.referenceNo || '').trim() || null,
      status === 'paid' ? paidAt : null,
      /^\d{4}-\d{2}-\d{2}$/.test(String(body.periodStart || '')) ? String(body.periodStart) : null,
      /^\d{4}-\d{2}-\d{2}$/.test(String(body.periodEnd || '')) ? String(body.periodEnd) : null,
      String(body.notes || '').trim() || null,
      guard.ctx.user.id,
      now,
    )
    .run();

  if (status === 'paid' && body.activateSubscription !== false) {
    await db()
      .prepare(`UPDATE company_subscriptions SET status = 'active', updated_at = ? WHERE id = ? AND status IN ('past_due', 'trial', 'suspended')`)
      .bind(now, subscriptionId)
      .run();
  }

  return NextResponse.json({ ok: true, id: Number(res.meta.last_row_id) }, { status: 201 });
}

export async function PATCH(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  const status = String(body.status || '');
  if (!id || !PAYMENT_STATUSES.includes(status as (typeof PAYMENT_STATUSES)[number])) {
    return NextResponse.json({ error: 'Valid payment id and status are required.' }, { status: 400 });
  }

  const paidAt = status === 'paid' ? new Date().toISOString().slice(0, 10) : null;
  await db()
    .prepare('UPDATE subscription_payments SET status = ?, paid_at = COALESCE(paid_at, ?) WHERE id = ?')
    .bind(status, paidAt, id)
    .run();

  return NextResponse.json({ ok: true });
}
