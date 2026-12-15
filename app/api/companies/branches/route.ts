import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { checkBranchLimit, loadCompanyEntitlement } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

/** GET /api/companies/branches — list branches for the signed-in company only. */
export async function GET(req: Request) {
  const auth = await requireAuthD1(req);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const requested = Number(url.searchParams.get('companyId') || 0);
  const companyId = auth.scope !== null ? auth.scope : requested || 1;

  const [rows, empBranches, ent] = await Promise.all([
    db()
      .prepare('SELECT id, company_id, name, address, is_active, created_at FROM company_branches WHERE company_id = ? ORDER BY name ASC')
      .bind(companyId)
      .all<{ id: number; company_id: number; name: string; address: string | null; is_active: number; created_at: number }>(),
    db()
      .prepare(`SELECT DISTINCT TRIM(branch) AS name FROM employees WHERE company_id = ? AND branch IS NOT NULL AND TRIM(branch) != ''`)
      .bind(companyId)
      .all<{ name: string }>(),
    loadCompanyEntitlement(companyId),
  ]);

  const saved = (rows.results || []).map(r => ({
    id: Number(r.id),
    companyId: Number(r.company_id),
    name: r.name,
    address: r.address || '',
    isActive: Boolean(r.is_active),
    fromEmployeesOnly: false,
  }));

  const seen = new Set(saved.map(b => b.name.toLowerCase()));
  for (const e of empBranches.results || []) {
    if (!seen.has(e.name.toLowerCase())) {
      saved.push({
        id: 0,
        companyId,
        name: e.name,
        address: '',
        isActive: true,
        fromEmployeesOnly: true,
      });
    }
  }

  return NextResponse.json({
    branches: saved,
    quota: {
      used: saved.length,
      max: ent?.maxBranches ?? 0,
      planName: ent?.planName ?? null,
    },
  });
}

/** POST /api/companies/branches — add a branch strictly inside the signed-in company. */
export async function POST(req: Request) {
  const auth = await requireAuthD1(req);
  if (!auth.ok) return auth.response;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return NextResponse.json({ error: 'Only admins can add branches.' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { name?: string; address?: string; companyId?: number };
  const name = String(body.name || '').trim();
  const address = String(body.address || '').trim() || null;
  if (!name) return NextResponse.json({ error: 'Branch name is required.' }, { status: 400 });

  const companyId = auth.scope !== null ? auth.scope : Number(body.companyId || 1);

  if (auth.user.role !== 'super_admin') {
    const limit = await checkBranchLimit(companyId, name);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: `Branch limit reached for your ${limit.planName || 'current'} plan (${limit.current}/${limit.max} branches). Please upgrade your subscription.` },
        { status: 403 },
      );
    }
  }

  const clash = await db()
    .prepare('SELECT id FROM company_branches WHERE company_id = ? AND lower(name) = lower(?)')
    .bind(companyId, name)
    .first();
  if (clash) return NextResponse.json({ error: `Branch "${name}" already exists.` }, { status: 409 });

  const res = await db()
    .prepare('INSERT INTO company_branches (company_id, name, address, is_active, created_at) VALUES (?, ?, ?, 1, ?)')
    .bind(companyId, name, address, Date.now())
    .run();

  return NextResponse.json({ ok: true, id: Number(res.meta.last_row_id) }, { status: 201 });
}

/** DELETE /api/companies/branches?id=... — remove a branch owned by the signed-in company. */
export async function DELETE(req: Request) {
  const auth = await requireAuthD1(req);
  if (!auth.ok) return auth.response;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return NextResponse.json({ error: 'Only admins can delete branches.' }, { status: 403 });
  }

  const url = new URL(req.url);
  const id = Number(url.searchParams.get('id') || 0);
  if (!id) return NextResponse.json({ error: 'Branch id is required.' }, { status: 400 });

  if (auth.scope !== null) {
    await db().prepare('DELETE FROM company_branches WHERE id = ? AND company_id = ?').bind(id, auth.scope).run();
  } else {
    await db().prepare('DELETE FROM company_branches WHERE id = ?').bind(id).run();
  }
  return NextResponse.json({ ok: true });
}
