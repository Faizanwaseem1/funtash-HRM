import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { checkPasswordStrength, hashPassword } from '@/app/lib/auth/password';
import { EMAIL_RE } from '@/app/lib/auth/users-admin';
import { initialsOf } from '@/app/lib/companies/store';
import { BILLING_PERIODS, SUBSCRIPTION_STATUSES, addBillingPeriod, type BillingPeriod } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

export async function POST(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const mode = body.companyMode === 'existing' ? 'existing' : 'new';
  const existingCompanyId = Number(body.companyId || 0);
  const companyName = String(body.companyName || '').trim();
  const phone = String(body.phone || '').trim();
  const address = String(body.address || '').trim();
  const website = String(body.website || '').trim() || null;

  const email = String(body.email || '').trim().toLowerCase();
  const displayName = String(body.displayName || '').trim();
  const password = String(body.password || '');
  const mustChangePassword = body.mustChangePassword !== false;

  const planId = Number(body.planId || 0);
  const billingPeriod = BILLING_PERIODS.includes(String(body.billingPeriod) as BillingPeriod)
    ? (String(body.billingPeriod) as BillingPeriod)
    : 'monthly';
  const status = SUBSCRIPTION_STATUSES.includes(String(body.status) as (typeof SUBSCRIPTION_STATUSES)[number])
    ? String(body.status)
    : 'active';

  // ---- Validate upfront before any inserts ----
  if (mode === 'existing' && !existingCompanyId) {
    return NextResponse.json({ error: 'Please select an existing company.' }, { status: 400 });
  }
  if (mode === 'new' && !companyName) {
    return NextResponse.json({ error: 'Company name is required.' }, { status: 400 });
  }
  if (!EMAIL_RE.test(email)) {
    return NextResponse.json({ error: 'Please enter a valid login email.' }, { status: 400 });
  }
  const strength = checkPasswordStrength(password);
  if (!strength.ok) {
    return NextResponse.json({ error: strength.reason || 'Password is too weak.' }, { status: 400 });
  }
  if (!planId) {
    return NextResponse.json({ error: 'Please select a subscription plan.' }, { status: 400 });
  }

  const [emailClash, plan] = await Promise.all([
    db().prepare('SELECT id FROM users WHERE lower(email) = ?').bind(email).first(),
    db()
      .prepare('SELECT id, name, monthly_price, quarterly_price, annual_price, currency FROM subscription_plans WHERE id = ?')
      .bind(planId)
      .first<{ id: number; name: string; monthly_price: number; quarterly_price: number; annual_price: number; currency: string }>(),
  ]);
  if (emailClash) {
    return NextResponse.json({ error: `A login with email "${email}" already exists.` }, { status: 409 });
  }
  if (!plan) {
    return NextResponse.json({ error: 'Selected subscription plan was not found.' }, { status: 404 });
  }

  let companyId = existingCompanyId;
  let finalCompanyName = '';
  const now = Date.now();

  if (mode === 'existing') {
    const c = await db().prepare('SELECT id, name FROM companies WHERE id = ?').bind(existingCompanyId).first<{ id: number; name: string }>();
    if (!c) return NextResponse.json({ error: 'Selected company not found.' }, { status: 404 });
    companyId = Number(c.id);
    finalCompanyName = c.name;
  } else {
    const compClash = await db().prepare('SELECT id FROM companies WHERE lower(name) = lower(?)').bind(companyName).first();
    if (compClash) {
      return NextResponse.json({ error: `A company named "${companyName}" already exists.` }, { status: 409 });
    }
    const compRes = await db()
      .prepare(
        `INSERT INTO companies (name, address, logo_key, logo_url, focal_person_name, focal_person_email, phone, website, is_active, created_at, updated_by, updated_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 1, ?, ?, ?)`,
      )
      .bind(companyName, address, initialsOf(companyName), displayName || companyName, email, phone, website, now, guard.ctx.user.email, now)
      .run();
    companyId = Number(compRes.meta.last_row_id);
    finalCompanyName = companyName;
  }

  // ---- Create Subscription ----
  const defaultPrice =
    billingPeriod === 'annual' ? Number(plan.annual_price) : billingPeriod === 'quarterly' ? Number(plan.quarterly_price) : Number(plan.monthly_price);
  const price = body.price !== undefined && body.price !== '' ? Math.max(0, Math.round(Number(body.price) || 0)) : defaultPrice;
  const startsAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.startsAt || ''))
    ? String(body.startsAt)
    : new Date().toISOString().slice(0, 10);
  const endsAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.endsAt || ''))
    ? String(body.endsAt)
    : addBillingPeriod(startsAt, billingPeriod);

  const subRes = await db()
    .prepare(
      `INSERT INTO company_subscriptions
       (company_id, plan_id, status, billing_period, price, currency, starts_at, ends_at, auto_renew, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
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
      String(body.notes || '').trim() || `Provisioned with ${email}`,
      now,
      now,
    )
    .run();
  const subscriptionId = Number(subRes.meta.last_row_id);

  if (body.recordPayment === true && price > 0) {
    await db()
      .prepare(
        `INSERT INTO subscription_payments
         (company_id, subscription_id, plan_id, amount, currency, status, payment_method, reference_no, paid_at, period_start, period_end, notes, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        companyId,
        subscriptionId,
        planId,
        price,
        plan.currency || 'PKR',
        String(body.paymentMethod || 'bank_transfer'),
        String(body.referenceNo || '').trim() || null,
        startsAt,
        startsAt,
        endsAt,
        'Initial subscription payment',
        guard.ctx.user.id,
        now,
      )
      .run();
  }

  // ---- Create Company Admin Login ----
  const passwordHash = await hashPassword(password);
  const userRes = await db()
    .prepare(
      `INSERT INTO users (email, password_hash, role, company_id, employee_id, is_active, must_change_password, display_name, designation, created_at, updated_at)
       VALUES (?, ?, 'company_admin', ?, NULL, 1, ?, ?, 'Company Admin', ?, ?)`,
    )
    .bind(email, passwordHash, companyId, mustChangePassword ? 1 : 0, displayName || null, now, now)
    .run();

  return NextResponse.json(
    {
      ok: true,
      userId: Number(userRes.meta.last_row_id),
      companyId,
      subscriptionId,
      credentials: {
        companyName: finalCompanyName,
        email,
        password,
        planName: plan.name,
        billingPeriod,
        price,
        currency: plan.currency || 'PKR',
        status,
        startsAt,
        endsAt,
        mustChangePassword,
      },
    },
    { status: 201 },
  );
}
