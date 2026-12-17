import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import {
  BILLING_PERIODS,
  SUBSCRIPTION_STATUSES,
  addBillingPeriod,
  parsePlanFeatures,
  type BillingPeriod,
} from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

export async function GET(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const [rows, admins] = await Promise.all([
    db()
      .prepare(
        `SELECT c.id AS company_id, c.name AS company_name, c.is_active AS company_active, c.parent_company_id,
                parent.name AS parent_company_name,
                c.focal_person_name, c.focal_person_email, c.phone, c.address,
                s.id AS sub_id, s.plan_id, s.status AS sub_status, s.billing_period, s.price, s.currency, s.extra_employees,
                s.starts_at, s.ends_at, s.auto_renew, s.notes,
                p.name AS plan_name, p.code AS plan_code, p.max_employees, p.extra_employee_price, p.max_branches, p.features_json,
                (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND lower(e.status) NOT IN ('terminated','resigned','inactive')) AS active_employees
           FROM companies c
           LEFT JOIN companies parent ON parent.id = c.parent_company_id
           LEFT JOIN company_subscriptions s ON s.id = (
             SELECT s2.id FROM company_subscriptions s2 WHERE s2.company_id = c.id ORDER BY s2.id DESC LIMIT 1
           )
           LEFT JOIN subscription_plans p ON p.id = s.plan_id
          ORDER BY COALESCE(c.parent_company_id, c.id) ASC, c.parent_company_id IS NOT NULL ASC, c.id ASC`,
      )
      .all<Record<string, unknown>>(),
    db()
      .prepare(
        `SELECT id, email, display_name, company_id, is_active
           FROM users
          WHERE role = 'company_admin'
          ORDER BY id ASC`,
      )
      .all<{ id: number; email: string; display_name: string | null; company_id: number | null; is_active: number }>(),
  ]);

  const adminsByCompany = new Map<number, { id: number; email: string; displayName: string | null; isActive: boolean }[]>();
  for (const a of admins.results || []) {
    if (a.company_id == null) continue;
    const cid = Number(a.company_id);
    const list = adminsByCompany.get(cid) || [];
    list.push({ id: Number(a.id), email: a.email, displayName: a.display_name, isActive: Boolean(a.is_active) });
    adminsByCompany.set(cid, list);
  }

  const today = new Date().toISOString().slice(0, 10);
  const groupTotals = new Map<number, number>();
  const groupExtras = new Map<number, number>();
  for (const r of rows.results || []) {
    const cid = Number(r.company_id);
    const rootId = r.parent_company_id != null ? Number(r.parent_company_id) : cid;
    groupTotals.set(rootId, (groupTotals.get(rootId) || 0) + Number(r.active_employees ?? 0));
    groupExtras.set(rootId, (groupExtras.get(rootId) || 0) + Math.max(0, Number(r.extra_employees ?? 0)));
  }

  const subscriptions = (rows.results || []).map(r => {
    const cid = Number(r.company_id);
    const parentCompanyId = r.parent_company_id == null ? null : Number(r.parent_company_id);
    const rootId = parentCompanyId ?? cid;
    const rawStatus = r.sub_status ? String(r.sub_status) : 'none';
    const endsAt = r.ends_at ? String(r.ends_at) : null;
    const effectiveStatus = endsAt && endsAt < today && (rawStatus === 'active' || rawStatus === 'trial') ? 'expired' : rawStatus;

    return {
      companyId: cid,
      companyName: String(r.company_name),
      companyActive: Boolean(r.company_active),
      focalPersonName: r.focal_person_name ? String(r.focal_person_name) : null,
      focalPersonEmail: r.focal_person_email ? String(r.focal_person_email) : null,
      phone: r.phone ? String(r.phone) : null,
      address: r.address ? String(r.address) : null,
      subscriptionId: r.sub_id ? Number(r.sub_id) : null,
      planId: r.plan_id ? Number(r.plan_id) : null,
      planName: r.plan_name ? String(r.plan_name) : null,
      planCode: r.plan_code ? String(r.plan_code) : null,
      status: effectiveStatus,
      billingPeriod: r.billing_period ? String(r.billing_period) : 'monthly',
      price: Number(r.price ?? 0),
      currency: String(r.currency || 'PKR'),
      startsAt: r.starts_at ? String(r.starts_at) : null,
      endsAt,
      autoRenew: Boolean(r.auto_renew),
      notes: r.notes ? String(r.notes) : '',
      maxEmployees: Number(r.max_employees ?? 0) > 0
        ? Number(r.max_employees ?? 0) + (r.plan_code === 'enterprise' ? (groupExtras.get(rootId) ?? 0) : Math.max(0, Number(r.extra_employees ?? 0)))
        : 0,
      baseMaxEmployees: Number(r.max_employees ?? 0),
      extraEmployees: Number(r.extra_employees ?? 0),
      extraEmployeePrice: Number(r.extra_employee_price ?? 0),
      maxBranches: Number(r.max_branches ?? 0),
      activeEmployees: Number(r.active_employees ?? 0),
      groupActiveEmployees: groupTotals.get(rootId) ?? Number(r.active_employees ?? 0),
      parentCompanyId,
      parentCompanyName: r.parent_company_name ? String(r.parent_company_name) : null,
      features: parsePlanFeatures(r.features_json),
      admins: adminsByCompany.get(cid) || [],
    };
  });

  return NextResponse.json({ subscriptions });
}

/** Assign, upgrade, or downgrade a company's subscription plan. */
export async function POST(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const companyId = Number(body.companyId);
  const planId = Number(body.planId);
  const billingPeriod = BILLING_PERIODS.includes(String(body.billingPeriod) as BillingPeriod)
    ? (String(body.billingPeriod) as BillingPeriod)
    : 'monthly';
  const status = SUBSCRIPTION_STATUSES.includes(String(body.status) as (typeof SUBSCRIPTION_STATUSES)[number])
    ? String(body.status)
    : 'active';

  if (!companyId || !planId) {
    return NextResponse.json({ error: 'Company and plan are required.' }, { status: 400 });
  }

  const [company, plan] = await Promise.all([
    db().prepare('SELECT id, parent_company_id FROM companies WHERE id = ?').bind(companyId).first<{ id: number; parent_company_id: number | null }>(),
    db().prepare('SELECT id, code, monthly_price, quarterly_price, annual_price, currency FROM subscription_plans WHERE id = ?').bind(planId).first<{
      id: number;
      code: string;
      monthly_price: number;
      quarterly_price: number;
      annual_price: number;
      currency: string;
    }>(),
  ]);
  if (!company) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  if (!plan) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 });

  const defaultPrice =
    billingPeriod === 'annual' ? Number(plan.annual_price) : billingPeriod === 'quarterly' ? Number(plan.quarterly_price) : Number(plan.monthly_price);
  const price = body.price !== undefined && body.price !== '' ? Math.max(0, Math.round(Number(body.price) || 0)) : defaultPrice;
  const startsAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.startsAt || '')) ? String(body.startsAt) : new Date().toISOString().slice(0, 10);
  const endsAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.endsAt || '')) ? String(body.endsAt) : addBillingPeriod(startsAt, billingPeriod);
  const now = Date.now();

  const res = await db()
    .prepare(
      `INSERT INTO company_subscriptions
       (company_id, plan_id, status, billing_period, price, currency, starts_at, ends_at, auto_renew, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      companyId,
      planId,
      status,
      billingPeriod,
      price,
      plan.currency || 'PKR',
      startsAt,
      endsAt,
      body.autoRenew === false ? 0 : 1,
      String(body.notes || '').trim() || null,
      now,
      now,
    )
    .run();

  const subId = Number(res.meta.last_row_id);

  // When a parent company's plan changes (e.g. Enterprise downgraded to Starter/Business),
  // preserve all child companies & employee data intact, and sync child subscriptions to the new plan
  // so no subcompany retains stale Enterprise entitlements.
  if (company.parent_company_id == null) {
    const children = (
      await db().prepare('SELECT id FROM companies WHERE parent_company_id = ?').bind(companyId).all<{ id: number }>()
    ).results ?? [];
    if (children.length > 0) {
      await db().batch(
        children.map(ch =>
          db()
            .prepare(
              `INSERT INTO company_subscriptions
               (company_id, plan_id, status, billing_period, price, currency, extra_employees, starts_at, ends_at, auto_renew, notes, created_at, updated_at)
               VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              Number(ch.id),
              planId,
              status,
              billingPeriod,
              plan.currency || 'PKR',
              startsAt,
              endsAt,
              body.autoRenew === false ? 0 : 1,
              `Synced from parent company #${companyId} (${plan.code})`,
              now,
              now,
            ),
        ),
      );
    }
  }

  if (body.recordPayment === true && price > 0) {
    await db()
      .prepare(
        `INSERT INTO subscription_payments
         (company_id, subscription_id, plan_id, amount, currency, status, payment_method, reference_no, paid_at, period_start, period_end, notes, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        companyId,
        subId,
        planId,
        price,
        plan.currency || 'PKR',
        String(body.paymentMethod || 'bank_transfer'),
        String(body.referenceNo || '').trim() || null,
        startsAt,
        startsAt,
        endsAt,
        String(body.notes || '').trim() || 'Plan subscription payment',
        guard.ctx.user.id,
        now,
      )
      .run();
  }

  return NextResponse.json({ ok: true, id: subId }, { status: 201 });
}

export async function PATCH(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  if (!id) return NextResponse.json({ error: 'Subscription id is required.' }, { status: 400 });

  const existing = await db().prepare('SELECT * FROM company_subscriptions WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!existing) return NextResponse.json({ error: 'Subscription not found.' }, { status: 404 });

  if (body.action === 'add_extra_employees') {
    const addSlots = Math.max(1, Math.round(Number(body.addSlots || 0)));
    const plan = await db()
      .prepare('SELECT extra_employee_price, currency FROM subscription_plans WHERE id = ?')
      .bind(Number(existing.plan_id))
      .first<{ extra_employee_price: number; currency: string }>();
    const unitRate = Number(plan?.extra_employee_price ?? 0);
    const totalCost = body.amount !== undefined && body.amount !== ''
      ? Math.max(0, Number(body.amount) || 0)
      : Number((addSlots * unitRate).toFixed(2));
    const nextExtra = Number(existing.extra_employees ?? 0) + addSlots;
    const now = Date.now();

    await db()
      .prepare('UPDATE company_subscriptions SET extra_employees = ?, updated_at = ? WHERE id = ?')
      .bind(nextExtra, now, id)
      .run();

    if (body.recordPayment !== false && totalCost > 0) {
      const today = new Date().toISOString().slice(0, 10);
      await db()
        .prepare(
          `INSERT INTO subscription_payments
           (company_id, subscription_id, plan_id, amount, currency, status, payment_method, reference_no, paid_at, period_start, period_end, notes, recorded_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          Number(existing.company_id),
          id,
          Number(existing.plan_id),
          Math.round(totalCost),
          String(plan?.currency || existing.currency || 'USD'),
          String(body.paymentMethod || 'bank_transfer'),
          String(body.referenceNo || '').trim() || null,
          today,
          today,
          String(existing.ends_at || today),
          `Added ${addSlots} extra employee slot(s) @ ${unitRate}/emp`,
          guard.ctx.user.id,
          now,
        )
        .run();
    }
    return NextResponse.json({ ok: true, extraEmployees: nextExtra });
  }

  if (body.action === 'renew') {
    const today = new Date().toISOString().slice(0, 10);
    const curEnd = String(existing.ends_at || today);
    const baseDate = curEnd > today ? curEnd : today;
    const period = (String(existing.billing_period || 'monthly') as BillingPeriod);
    const nextEnd = addBillingPeriod(baseDate, period);
    const now = Date.now();
    await db()
      .prepare('UPDATE company_subscriptions SET status = ?, ends_at = ?, updated_at = ? WHERE id = ?')
      .bind('active', nextEnd, now, id)
      .run();

    const price = Number(existing.price ?? 0);
    if (body.recordPayment === true && price > 0) {
      await db()
        .prepare(
          `INSERT INTO subscription_payments
           (company_id, subscription_id, plan_id, amount, currency, status, payment_method, reference_no, paid_at, period_start, period_end, notes, recorded_by, created_at)
           VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          Number(existing.company_id),
          id,
          Number(existing.plan_id),
          price,
          String(existing.currency || 'PKR'),
          String(body.paymentMethod || 'bank_transfer'),
          String(body.referenceNo || '').trim() || null,
          today,
          baseDate,
          nextEnd,
          `Subscription renewed (${period})`,
          guard.ctx.user.id,
          now,
        )
        .run();
    }
    return NextResponse.json({ ok: true, endsAt: nextEnd });
  }

  const status = body.status && SUBSCRIPTION_STATUSES.includes(String(body.status) as (typeof SUBSCRIPTION_STATUSES)[number])
    ? String(body.status)
    : String(existing.status);
  const endsAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.endsAt || '')) ? String(body.endsAt) : String(existing.ends_at);
  const autoRenew = body.autoRenew === undefined ? Number(existing.auto_renew ?? 1) : body.autoRenew ? 1 : 0;
  const notes = body.notes === undefined ? existing.notes : String(body.notes || '').trim() || null;

  await db()
    .prepare('UPDATE company_subscriptions SET status = ?, ends_at = ?, auto_renew = ?, notes = ?, updated_at = ? WHERE id = ?')
    .bind(status, endsAt, autoRenew, notes, Date.now(), id)
    .run();

  return NextResponse.json({ ok: true });
}
