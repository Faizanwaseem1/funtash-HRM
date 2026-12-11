import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { forbidden, requireUserAdmin } from '@/app/lib/auth/users-admin';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;
const clean = (v: unknown, max = 80) => String(v ?? '').trim().slice(0, max) || null;

/**
 * PATCH /api/users/profile { id, displayName, designation }
 * Super admin: any login. Company admin: logins of their own company (not super admins).
 */
export async function PATCH(request: Request) {
  const g = await requireUserAdmin(request);
  if (!g.ok) return g.response;
  const me = g.ctx.user;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const id = Number(b.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Login id is required.' }, { status: 400 });

  const target = await db().prepare('SELECT id, role, company_id FROM users WHERE id = ?')
    .bind(id).first<{ id: number; role: string; company_id: number | null }>();
  if (!target) return NextResponse.json({ error: 'Login not found.' }, { status: 404 });

  if (me.role !== 'super_admin' && target.id !== me.id) {
    if (target.role === 'super_admin' || Number(target.company_id) !== Number(me.companyId)) {
      return forbidden('You can only edit logins of your own company.');
    }
  }

  await db().prepare('UPDATE users SET display_name = ?, designation = ?, updated_at = ? WHERE id = ?')
    .bind(clean(b.displayName), clean(b.designation), Date.now(), id).run();
  return NextResponse.json({ success: true });
}
