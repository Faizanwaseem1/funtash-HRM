import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { PAGES } from '@/app/lib/auth/access';
import { parsePlanFeatures } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

function sanitizeFeatures(input: unknown): string[] {
  const valid = new Set<string>(PAGES);
  if (!Array.isArray(input)) return ['Overview'];
  const list = input.filter((x): x is string => typeof x === 'string' && valid.has(x));
  return list.length ? Array.from(new Set(list)) : ['Overview'];
}

function parseHighlights(raw: unknown): string[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return [];
    return arr.map(x => String(x || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}

export async function GET(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const rows = await db()
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(DISTINCT s.company_id) FROM company_subscriptions s WHERE s.plan_id = p.id AND s.status IN ('active', 'trial')) AS active_companies
         FROM subscription_plans p
        ORDER BY p.sort_order ASC, p.id ASC`,
    )
    .all<Record<string, unknown>>();

  return NextResponse.json({
    plans: (rows.results || []).map(r => ({
      id: Number(r.id),
      code: String(r.code),
      name: String(r.name),
      description: r.description ? String(r.description) : '',
      monthlyPrice: Number(r.monthly_price ?? 0),
      quarterlyPrice: Number(r.quarterly_price ?? 0),
      annualPrice: Number(r.annual_price ?? 0),
      extraEmployeePrice: Number(r.extra_employee_price ?? 0),
      currency: String(r.currency || 'USD'),
      maxEmployees: Number(r.max_employees ?? 0),
      maxBranches: Number(r.max_branches ?? 0),
      maxAdmins: Number(r.max_admins ?? 0),
      maxDevices: Number(r.max_devices ?? 0),
      features: parsePlanFeatures(r.features_json),
      highlights: parseHighlights(r.highlights_json),
      isPopular: Boolean(r.is_popular),
      ctaLabel: r.cta_label ? String(r.cta_label) : 'Get started',
      isActive: Boolean(r.is_active),
      sortOrder: Number(r.sort_order ?? 0),
      activeCompanies: Number(r.active_companies ?? 0),
    })),
  });
}

export async function POST(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = String(body.name || '').trim();
  const code = String(body.code || name)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);

  if (!name) return NextResponse.json({ error: 'Plan name is required.' }, { status: 400 });
  if (!code) return NextResponse.json({ error: 'Plan code is required.' }, { status: 400 });

  const clash = await db().prepare('SELECT id FROM subscription_plans WHERE code = ?').bind(code).first();
  if (clash) return NextResponse.json({ error: `A plan with code "${code}" already exists.` }, { status: 409 });

  const features = sanitizeFeatures(body.features);
  const highlights = parseHighlights(body.highlights);
  const now = Date.now();
  const res = await db()
    .prepare(
      `INSERT INTO subscription_plans
       (code, name, description, monthly_price, quarterly_price, annual_price, extra_employee_price, currency, max_employees, max_branches, max_admins, max_devices, features_json, highlights_json, is_popular, cta_label, is_active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      code,
      name,
      String(body.description || '').trim() || null,
      Math.max(0, Number(body.monthlyPrice ?? 0) || 0),
      Math.max(0, Number(body.quarterlyPrice ?? 0) || 0),
      Math.max(0, Number(body.annualPrice ?? 0) || 0),
      Math.max(0, Number(body.extraEmployeePrice ?? 0) || 0),
      String(body.currency || 'USD').trim().toUpperCase().slice(0, 10) || 'USD',
      Math.max(0, Math.round(Number(body.maxEmployees ?? 0) || 0)),
      Math.max(0, Math.round(Number(body.maxBranches ?? 0) || 0)),
      Math.max(0, Math.round(Number(body.maxAdmins ?? 0) || 0)),
      Math.max(0, Math.round(Number(body.maxDevices ?? 0) || 0)),
      JSON.stringify(features),
      JSON.stringify(highlights),
      body.isPopular ? 1 : 0,
      String(body.ctaLabel || '').trim().slice(0, 60) || 'Get started',
      body.isActive === false ? 0 : 1,
      Math.round(Number(body.sortOrder ?? 0) || 0),
      now,
      now,
    )
    .run();

  return NextResponse.json({ ok: true, id: Number(res.meta.last_row_id) }, { status: 201 });
}

export async function PUT(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  if (!id) return NextResponse.json({ error: 'Plan id is required.' }, { status: 400 });

  const existing = await db().prepare('SELECT id FROM subscription_plans WHERE id = ?').bind(id).first();
  if (!existing) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 });

  const name = String(body.name || '').trim();
  if (!name) return NextResponse.json({ error: 'Plan name is required.' }, { status: 400 });

  const features = sanitizeFeatures(body.features);
  const highlights = parseHighlights(body.highlights);
  const now = Date.now();
  await db()
    .prepare(
      `UPDATE subscription_plans
          SET name = ?, description = ?, monthly_price = ?, quarterly_price = ?, annual_price = ?, extra_employee_price = ?,
              currency = ?, max_employees = ?, max_branches = ?, max_admins = ?, max_devices = ?, features_json = ?, highlights_json = ?,
              is_popular = ?, cta_label = ?, is_active = ?, sort_order = ?, updated_at = ?
        WHERE id = ?`,
    )
    .bind(
      name,
      String(body.description || '').trim() || null,
      Math.max(0, Number(body.monthlyPrice ?? 0) || 0),
      Math.max(0, Number(body.quarterlyPrice ?? 0) || 0),
      Math.max(0, Number(body.annualPrice ?? 0) || 0),
      Math.max(0, Number(body.extraEmployeePrice ?? 0) || 0),
      String(body.currency || 'USD').trim().toUpperCase().slice(0, 10) || 'USD',
      Math.max(0, Math.round(Number(body.maxEmployees ?? 0) || 0)),
      Math.max(0, Math.round(Number(body.maxBranches ?? 0) || 0)),
      Math.max(0, Math.round(Number(body.maxAdmins ?? 0) || 0)),
      Math.max(0, Math.round(Number(body.maxDevices ?? 0) || 0)),
      JSON.stringify(features),
      JSON.stringify(highlights),
      body.isPopular ? 1 : 0,
      String(body.ctaLabel || '').trim().slice(0, 60) || 'Get started',
      body.isActive === false ? 0 : 1,
      Math.round(Number(body.sortOrder ?? 0) || 0),
      now,
      id,
    )
    .run();

  return NextResponse.json({ ok: true });
}

export async function PATCH(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(body.id);
  if (!id) return NextResponse.json({ error: 'Plan id is required.' }, { status: 400 });

  await db()
    .prepare('UPDATE subscription_plans SET is_active = ?, updated_at = ? WHERE id = ?')
    .bind(body.isActive ? 1 : 0, Date.now(), id)
    .run();

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const id = Number(url.searchParams.get('id'));
  if (!id) return NextResponse.json({ error: 'Plan id is required.' }, { status: 400 });

  const used = await db().prepare('SELECT COUNT(*) AS cnt FROM company_subscriptions WHERE plan_id = ?').bind(id).first<{ cnt: number }>();
  if (Number(used?.cnt ?? 0) > 0) {
    await db().prepare('UPDATE subscription_plans SET is_active = 0, updated_at = ? WHERE id = ?').bind(Date.now(), id).run();
    return NextResponse.json({ ok: true, deactivated: true, message: 'Plan has existing subscriptions, so it was deactivated instead of deleted.' });
  }

  await db().prepare('DELETE FROM subscription_plans WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true });
}
