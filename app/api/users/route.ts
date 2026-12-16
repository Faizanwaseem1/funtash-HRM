import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { checkPasswordStrength, hashPassword } from '@/app/lib/auth/password';
import { EMAIL_RE, ROLES, USER_SELECT, forbidden, managedCompanyIds, publicUser, requireUserAdmin, type Role } from '@/app/lib/auth/users-admin';
import { checkAdminLimit, loadCompanyEntitlement } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;
const clean = (v: unknown, max = 80) => String(v ?? '').trim().slice(0, max) || null;

/** GET /api/users — login accounts (super admin: all; company admin: own company, no super admins). */
export async function GET(request: Request) {
  const g = await requireUserAdmin(request);
  if (!g.ok) return g.response;
  const me = g.ctx.user;
  if (me.role !== 'super_admin' && me.companyId) {
    const ent = await loadCompanyEntitlement(me.companyId);
    if (ent?.planCode === 'starter') {
      return forbidden('Users & Access requires Business or Enterprise plan.');
    }
  }
  const allowedCids = me.role === 'super_admin' ? [] : await managedCompanyIds(me);
  const where = me.role === 'super_admin'
    ? ''
    : ` WHERE u.company_id IN (${allowedCids.length ? allowedCids.map(() => '?').join(',') : '-1'}) AND u.role <> 'super_admin'`;
  const binds: (number)[] = [Date.now()];
  if (me.role !== 'super_admin' && allowedCids.length) binds.push(...allowedCids);
  const rows = await db().prepare(`${USER_SELECT}${where} ORDER BY CASE u.role WHEN 'super_admin' THEN 0 WHEN 'company_admin' THEN 1 ELSE 2 END, u.email`)
    .bind(...binds).all<Record<string, unknown>>();

  // Display name + designation (0021_user_profile)
  // Display name + designation (0021_user_profile) and admin-panel role (0028_access_roles)
  const extra = await db().prepare(
    `SELECT u.id, u.display_name, u.designation, u.access_role_id, r.name AS access_role_name,
            c.parent_company_id, pc.name AS parent_company_name
       FROM users u
       LEFT JOIN access_roles r ON r.id = u.access_role_id
       LEFT JOIN companies c ON c.id = u.company_id
       LEFT JOIN companies pc ON pc.id = c.parent_company_id`,
  ).all<{ id: number; display_name: string | null; designation: string | null; access_role_id: number | null; access_role_name: string | null; parent_company_id: number | null; parent_company_name: string | null }>();
  const byId = new Map(extra.results.map(r => [Number(r.id), r]));

  const list = rows.results.map(r => {
    const u = publicUser(r) as Record<string, unknown> & { id: number };
    const x = byId.get(Number(u.id));
    return {
      ...u, displayName: x?.display_name ?? null, designation: x?.designation ?? null,
      accessRoleId: x?.access_role_id == null ? null : Number(x.access_role_id), accessRoleName: x?.access_role_name ?? null,
      parentCompanyId: x?.parent_company_id == null ? null : Number(x.parent_company_id),
      parentCompanyName: x?.parent_company_name ?? null,
    };
  });
  return NextResponse.json({ users: list, me: { id: me.id, role: me.role, companyId: me.companyId } });
}

/** POST /api/users { email, role, companyId, employeeId?, password, displayName?, designation? } — create a login. */
export async function POST(request: Request) {
  const g = await requireUserAdmin(request);
  if (!g.ok) return g.response;
  const me = g.ctx.user;
  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;

  const email = String(b.email || '').trim().toLowerCase();
  const role = String(b.role || '') as Role;
  let companyId = b.companyId == null || b.companyId === '' ? null : Number(b.companyId);
  const employeeId = b.employeeId == null || b.employeeId === '' ? null : Number(b.employeeId);
  const password = String(b.password || '');

  const fields: Record<string, string> = {};
  if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid email.';
  if (!ROLES.includes(role)) fields.role = 'Choose a role.';
  let canCustomRoles = me.role === 'super_admin';
  if (me.role !== 'super_admin') {
    if (role === 'super_admin') return forbidden('Only a super admin can create super admins.');
    const allowedCids = await managedCompanyIds(me);
    companyId = companyId && allowedCids.includes(companyId) ? companyId : Number(me.companyId);
    const ent = companyId ? await loadCompanyEntitlement(companyId) : null;
    if (ent?.planCode === 'starter') {
      return forbidden('Users & Access requires Business or Enterprise plan.');
    }
    canCustomRoles = Boolean(ent?.allowedPages.includes('Users & Access'));
  }
  if (role !== 'super_admin' && !companyId) fields.companyId = 'Choose a company.';
  if (role === 'employee' && !employeeId) fields.employeeId = 'Choose which employee this login is for.';
  // Admin-panel role: required for company admins (defaults to the ready-made one), optional for employees.
  let accessRoleId = !canCustomRoles || b.accessRoleId == null || b.accessRoleId === '' ? null : Number(b.accessRoleId);
  if (role === 'super_admin') accessRoleId = null;
  if (accessRoleId != null && !(await db().prepare('SELECT 1 FROM access_roles WHERE id = ?').bind(accessRoleId).first())) {
    fields.accessRoleId = 'Choose a valid role.';
  }
  if (role === 'company_admin' && accessRoleId == null) {
    const sys = await db().prepare('SELECT id FROM access_roles WHERE is_system = 1 ORDER BY id LIMIT 1').first<{ id: number }>();
    accessRoleId = sys ? Number(sys.id) : null;
  }
  const strength = checkPasswordStrength(password);
  if (!strength.ok) fields.password = strength.reason || 'Weak password.';
  if (Object.keys(fields).length) return NextResponse.json({ error: 'Please correct the highlighted fields.', fields }, { status: 400 });

  if (await db().prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) {
    return NextResponse.json({ error: 'A login with this email already exists.', fields: { email: 'Already used.' } }, { status: 409 });
  }
  if (role === 'company_admin' && companyId) {
    const adminLimit = await checkAdminLimit(companyId);
    if (!adminLimit.allowed) {
      return NextResponse.json(
        { error: `Admin login limit reached for ${adminLimit.planName || 'this'} plan (${adminLimit.current}/${adminLimit.max} active admin logins). Upgrade the plan to add more admins.` },
        { status: 403 },
      );
    }
  }
  if (employeeId) {
    const emp = await db().prepare('SELECT company_id FROM employees WHERE id = ?').bind(employeeId).first<{ company_id: number }>();
    if (!emp || (companyId && Number(emp.company_id) !== companyId)) {
      return NextResponse.json({ error: 'That employee is not in the chosen company.', fields: { employeeId: 'Wrong company.' } }, { status: 400 });
    }
    if (await db().prepare('SELECT 1 FROM users WHERE employee_id = ?').bind(employeeId).first()) {
      return NextResponse.json({ error: 'This employee already has a login.', fields: { employeeId: 'Already has a login.' } }, { status: 409 });
    }
  }

  const now = Date.now();
  await db().prepare(
    `INSERT INTO users (email, employee_id, password_hash, role, company_id, is_active, must_change_password, failed_login_count, created_at, updated_at, display_name, designation, access_role_id)
     VALUES (?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?, ?, ?)`,
  ).bind(email, employeeId, await hashPassword(password), role, role === 'super_admin' ? null : companyId, 0, now, now,
    clean(b.displayName), clean(b.designation), accessRoleId).run();
  return NextResponse.json({ success: true });
}
