import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/app/lib/auth/guard';
import { PAGES } from '@/app/lib/auth/access';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

/** Super admin only (also enforced in guard.ts). */
async function roleAdmin(request: Request) {
  const safe = ['GET', 'HEAD'].includes(request.method.toUpperCase());
  const g = await requireAuth(request, { roles: ['super_admin', 'company_admin'], skipCsrf: safe });
  if (!g.ok) return g;
  if (g.ctx.user.role !== 'super_admin' && g.ctx.user.companyId) {
    const ent = await loadCompanyEntitlement(g.ctx.user.companyId);
    if (!ent?.allowedPages.includes('Users & Access')) {
      return { ok: false as const, response: NextResponse.json({ error: 'Custom roles require the Enterprise plan.' }, { status: 403 }) };
    }
  }
  return g;
}

function cleanPages(v: unknown) {
  return Array.isArray(v) ? Array.from(new Set(v.map(String).filter(p => (PAGES as readonly string[]).includes(p)))) : [];
}

async function list() {
  const rows = (await db().prepare(
    `SELECT r.id, r.name, r.pages, r.is_system, r.updated_at, r.updated_by,
            (SELECT COUNT(*) FROM users u WHERE u.access_role_id = r.id
               OR (r.is_system = 1 AND u.role = 'company_admin' AND u.access_role_id IS NULL)) AS users
       FROM access_roles r ORDER BY r.is_system DESC, lower(r.name)`,
  ).all<Record<string, unknown>>()).results ?? [];
  return rows.map(r => {
    let pages: string[] = [];
    try { pages = JSON.parse(String(r.pages)); } catch { /* empty */ }
    return {
      id: Number(r.id), name: String(r.name), pages, isSystem: Number(r.is_system) === 1, users: Number(r.users || 0),
      updatedAt: r.updated_at == null ? null : Number(r.updated_at), updatedBy: r.updated_by ? String(r.updated_by) : null,
    };
  });
}

/** GET /api/access-roles → { roles, pages } */
export async function GET(request: Request) {
  const g = await roleAdmin(request);
  if (!g.ok) return g.response;
  return NextResponse.json({ roles: await list(), pages: PAGES });
}

/** POST { name, pages[] } */
export async function POST(request: Request) {
  const g = await roleAdmin(request);
  if (!g.ok) return g.response;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = String(b.name ?? '').trim().slice(0, 60);
  if (!name) return NextResponse.json({ error: 'Give the role a name, e.g. HR or Registrar.' }, { status: 400 });
  if (await db().prepare('SELECT 1 FROM access_roles WHERE lower(name) = lower(?)').bind(name).first()) {
    return NextResponse.json({ error: 'A role with this name already exists.' }, { status: 409 });
  }
  const now = Date.now();
  await db().prepare('INSERT INTO access_roles (name, pages, is_system, created_at, updated_at, updated_by) VALUES (?, ?, 0, ?, ?, ?)')
    .bind(name, JSON.stringify(cleanPages(b.pages)), now, now, g.ctx.user.email).run();
  return NextResponse.json({ ok: true, roles: await list() });
}

/** PATCH { id, name?, pages? } — takes effect on the users' next click (no sign-out needed). */
export async function PATCH(request: Request) {
  const g = await roleAdmin(request);
  if (!g.ok) return g.response;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(b.id);
  const row = await db().prepare('SELECT id, name, pages, is_system FROM access_roles WHERE id = ?').bind(id).first<{ id: number; name: string; pages: string; is_system: number }>();
  if (!row) return NextResponse.json({ error: 'Role not found.' }, { status: 404 });
  if (Number(row.is_system) === 1 && g.ctx.user.role !== 'super_admin') {
    return NextResponse.json({ error: 'System default role can only be modified by Super Admin.' }, { status: 403 });
  }
  const name = b.name !== undefined ? String(b.name).trim().slice(0, 60) : row.name;
  if (!name) return NextResponse.json({ error: 'The role needs a name.' }, { status: 400 });
  if (name.toLowerCase() !== row.name.toLowerCase()
    && await db().prepare('SELECT 1 FROM access_roles WHERE lower(name) = lower(?) AND id <> ?').bind(name, id).first()) {
    return NextResponse.json({ error: 'A role with this name already exists.' }, { status: 409 });
  }
  const pages = b.pages !== undefined ? JSON.stringify(cleanPages(b.pages)) : row.pages;
  await db().prepare('UPDATE access_roles SET name = ?, pages = ?, updated_at = ?, updated_by = ? WHERE id = ?')
    .bind(name, pages, Date.now(), g.ctx.user.email, id).run();
  return NextResponse.json({ ok: true, roles: await list() });
}

/**
 * DELETE ?id=N&moveTo=M — deletes any role, the ready-made one included.
 * Its logins move to role M (or lose admin access when M is missing / 0).
 * Deleting the ready-made role makes M the new ready-made role (the default for company admins without a role).
 */
export async function DELETE(request: Request) {
  const g = await roleAdmin(request);
  if (!g.ok) return g.response;
  const q = new URL(request.url).searchParams;
  const id = Number(q.get('id'));
  const moveTo = Number(q.get('moveTo') || 0);
  const row = await db().prepare('SELECT is_system FROM access_roles WHERE id = ?').bind(id).first<{ is_system: number }>();
  if (!row) return NextResponse.json({ error: 'Role not found.' }, { status: 404 });
  const system = Number(row.is_system) === 1;
  if (system && g.ctx.user.role !== 'super_admin') {
    return NextResponse.json({ error: 'System default role can only be deleted by Super Admin.' }, { status: 403 });
  }
  if (moveTo) {
    if (moveTo === id || !(await db().prepare('SELECT 1 FROM access_roles WHERE id = ?').bind(moveTo).first())) {
      return NextResponse.json({ error: 'Choose another existing role to move the logins to.' }, { status: 400 });
    }
  }
  const users = system
    ? db().prepare(`UPDATE users SET access_role_id = ? WHERE access_role_id = ? OR (role = 'company_admin' AND access_role_id IS NULL)`).bind(moveTo || null, id)
    : db().prepare('UPDATE users SET access_role_id = ? WHERE access_role_id = ?').bind(moveTo || null, id);
  const steps = [users, db().prepare('DELETE FROM access_roles WHERE id = ?').bind(id)];
  if (system && moveTo) steps.push(db().prepare('UPDATE access_roles SET is_system = 1 WHERE id = ?').bind(moveTo));
  await db().batch(steps);
  return NextResponse.json({ ok: true, roles: await list() });
}
