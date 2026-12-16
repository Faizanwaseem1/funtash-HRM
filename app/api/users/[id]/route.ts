import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { checkPasswordStrength, hashPassword } from '@/app/lib/auth/password';
import { ROLES, USER_SELECT, canManage, forbidden, managedCompanyIds, publicUser, requireUserAdmin, type Role } from '@/app/lib/auth/users-admin';
import { checkAdminLimit, loadCompanyEntitlement } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;
type Ctx = { params: Promise<{ id: string }> };

/**
 * PATCH /api/users/:id
 *  { role?, companyId?, isActive?, password?, mustChangePassword?, unlock?: true, signOut?: true }
 * Role / company / disable / password changes also sign the account out everywhere.
 */
export async function PATCH(request: Request, { params }: Ctx) {
  const g = await requireUserAdmin(request);
  if (!g.ok) return g.response;
  const me = g.ctx.user;
  const id = Number((await params).id);
  const target = await db().prepare('SELECT id, role, company_id, employee_id, is_active FROM users WHERE id = ?').bind(id)
    .first<{ id: number; role: string; company_id: number | null; employee_id: number | null; is_active: number }>();
  if (!target) return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  const allowedCids = me.role === 'super_admin' ? undefined : await managedCompanyIds(me);
  if (!canManage(me, target, allowedCids)) return forbidden();

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const self = id === me.id;
  const sets: string[] = [];
  const binds: (string | number | null)[] = [];
  let revoke = Boolean(b.signOut);

  if (b.role !== undefined && b.role !== target.role) {
    const role = String(b.role) as Role;
    if (!ROLES.includes(role)) return NextResponse.json({ error: 'Unknown role.' }, { status: 400 });
    if (self) return forbidden('You cannot change your own role.');
    if (role === 'super_admin' && me.role !== 'super_admin') return forbidden('Only a super admin can create super admins.');
    if (role === 'employee' && !target.employee_id) return NextResponse.json({ error: 'Link this login to an employee before making it an employee login.' }, { status: 400 });
    sets.push('role = ?'); binds.push(role);
    if (role === 'super_admin') { sets.push('company_id = NULL'); }
    revoke = true;
  }
  if (b.companyId !== undefined && me.role === 'super_admin') {
    const companyId = b.companyId == null || b.companyId === '' ? null : Number(b.companyId);
    const finalRole = String(b.role ?? target.role);
    if (finalRole !== 'super_admin') {
      if (!companyId) return NextResponse.json({ error: 'Choose a company.' }, { status: 400 });
      if (companyId !== target.company_id) { sets.push('company_id = ?'); binds.push(companyId); revoke = true; }
    }
  }
  if (b.isActive !== undefined) {
    if (self && !b.isActive) return forbidden('You cannot disable your own login.');
    sets.push('is_active = ?'); binds.push(b.isActive ? 1 : 0);
    if (!b.isActive) revoke = true;
  }

  const nextRole = String(b.role ?? target.role);
  const nextActive = b.isActive === undefined ? Boolean(target.is_active) : Boolean(b.isActive);
  const nextCompanyId = b.companyId !== undefined && me.role === 'super_admin'
    ? (b.companyId == null || b.companyId === '' ? null : Number(b.companyId))
    : target.company_id;
  const becomingActiveAdmin = nextRole === 'company_admin' && nextActive && nextCompanyId != null && (
    target.role !== 'company_admin' || !target.is_active || Number(target.company_id) !== Number(nextCompanyId)
  );
  if (becomingActiveAdmin && nextCompanyId != null) {
    const adminLimit = await checkAdminLimit(Number(nextCompanyId));
    if (!adminLimit.allowed) {
      return NextResponse.json(
        { error: `Admin login limit reached for ${adminLimit.planName || 'this'} plan (${adminLimit.current}/${adminLimit.max} active admin logins).` },
        { status: 403 },
      );
    }
  }
  if (b.password) {
    const strength = checkPasswordStrength(String(b.password));
    if (!strength.ok) return NextResponse.json({ error: strength.reason, fields: { password: strength.reason } }, { status: 400 });
    sets.push('password_hash = ?'); binds.push(await hashPassword(String(b.password)));
    sets.push('failed_login_count = 0', 'locked_until = NULL');
    if (!self) revoke = true;
  }
  if (b.accessRoleId !== undefined) {
    let canCustomRoles = me.role === 'super_admin';
    if (!canCustomRoles && me.companyId) {
      const ent = await loadCompanyEntitlement(me.companyId);
      canCustomRoles = Boolean(ent?.allowedPages.includes('Users & Access'));
    }
    if (canCustomRoles) {
      // Admin-panel role. Takes effect on the next click; no sign-out needed.
      const finalRole = String(b.role ?? target.role);
      let accessRoleId = b.accessRoleId == null || b.accessRoleId === '' ? null : Number(b.accessRoleId);
      if (finalRole === 'super_admin') accessRoleId = null;
      if (accessRoleId != null && !(await db().prepare('SELECT 1 FROM access_roles WHERE id = ?').bind(accessRoleId).first())) {
        return NextResponse.json({ error: 'Choose a valid role.' }, { status: 400 });
      }
      if (finalRole === 'company_admin' && accessRoleId == null) {
        return NextResponse.json({ error: 'A company admin login needs a role.' }, { status: 400 });
      }
      sets.push('access_role_id = ?'); binds.push(accessRoleId);
    }
  }
  if (b.mustChangePassword !== undefined) { sets.push('must_change_password = ?'); binds.push(b.mustChangePassword ? 1 : 0); }
  if (b.unlock) sets.push('failed_login_count = 0', 'locked_until = NULL');

  if (sets.length) {
    sets.push('updated_at = ?'); binds.push(Date.now());
    await db().prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, id).run();
  }
  if (b.unlock) {
    // Login also blocks after 5 failed tries in 15 min per email+IP; clear those too.
    const row = await db().prepare('SELECT email FROM users WHERE id = ?').bind(id).first<{ email: string }>();
    if (row) await db().prepare('DELETE FROM login_attempts WHERE email = ? AND success = 0').bind(row.email).run().catch(() => null);
  }
  if (revoke && !self) {
    await db().prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(Date.now(), id).run();
  }

  const fresh = await db().prepare(`${USER_SELECT} WHERE u.id = ?`).bind(Date.now(), id).first<Record<string, unknown>>();
  return NextResponse.json({ user: fresh ? publicUser(fresh) : null });
}
