import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth, type AuthUser } from '@/app/lib/auth/guard';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

/** Users & Access page: who may manage logins, and on which accounts. */
export const ROLES = ['super_admin', 'company_admin', 'employee'] as const;
export type Role = (typeof ROLES)[number];
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function requireUserAdmin(request: Request) {
  const safe = ['GET', 'HEAD'].includes(request.method.toUpperCase());
  const g = await requireAuth(request, { roles: ['super_admin', 'company_admin'], skipCsrf: safe });
  if (!g.ok) return g;
  if (g.ctx.user.role !== 'super_admin' && g.ctx.user.companyId) {
    const ent = await loadCompanyEntitlement(g.ctx.user.companyId);
    if (ent?.isBlocked) {
      return { ok: false as const, response: forbidden(ent.blockReason || 'Company subscription is inactive.') };
    }
    if (ent?.planCode === 'starter') {
      return { ok: false as const, response: forbidden('Users & Access requires Business or Enterprise plan.') };
    }
  }
  return g;
}

/** Company IDs this admin may manage logins for (Enterprise head admin: own + child companies; everyone else: own company only). */
export async function managedCompanyIds(me: AuthUser): Promise<number[]> {
  if (me.role === 'super_admin' || !me.companyId) return [];
  const ent = await loadCompanyEntitlement(me.companyId);
  if (ent?.planCode === 'enterprise') {
    const self = await db().prepare('SELECT parent_company_id FROM companies WHERE id = ?')
      .bind(me.companyId).first<{ parent_company_id: number | null }>().catch(() => null);
    if (self?.parent_company_id == null) {
      const children = await db().prepare('SELECT id FROM companies WHERE id = ? OR parent_company_id = ?')
        .bind(me.companyId, me.companyId).all<{ id: number }>();
      return (children.results || []).map(r => Number(r.id));
    }
  }
  return [Number(me.companyId)];
}

/** Super admins manage everyone. Company admins manage only their own company's (or group's) non-super-admin accounts. */
export function canManage(me: AuthUser, target: { role: string; company_id: number | null }, allowedCompanies?: number[]) {
  if (me.role === 'super_admin') return true;
  if (target.role === 'super_admin' || target.company_id == null) return false;
  if (allowedCompanies) return allowedCompanies.includes(Number(target.company_id));
  return Number(target.company_id) === Number(me.companyId);
}

export function forbidden(message = 'You cannot manage this account.') {
  return NextResponse.json({ error: message }, { status: 403 });
}

export const USER_SELECT = `SELECT u.id, u.email, u.role, u.company_id, u.employee_id, u.is_active, u.must_change_password,
  u.last_login_at, u.failed_login_count, u.locked_until, u.created_at, u.updated_at,
  c.name AS company_name, e.full_name AS employee_name, e.employee_code,
  (SELECT COUNT(*) FROM user_sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > ?) AS active_sessions
  FROM users u LEFT JOIN companies c ON c.id = u.company_id LEFT JOIN employees e ON e.id = u.employee_id`;

export function publicUser(r: Record<string, unknown>) {
  const ms = (v: unknown) => (v == null ? null : Number(v));
  return {
    id: Number(r.id),
    email: String(r.email),
    role: String(r.role),
    companyId: r.company_id == null ? null : Number(r.company_id),
    companyName: r.company_name ? String(r.company_name) : null,
    employeeId: r.employee_id == null ? null : Number(r.employee_id),
    employeeName: r.employee_name ? String(r.employee_name) : null,
    employeeCode: r.employee_code ? String(r.employee_code) : null,
    isActive: Boolean(Number(r.is_active)),
    mustChangePassword: Boolean(Number(r.must_change_password)),
    lastLoginAt: ms(r.last_login_at),
    lockedUntil: ms(r.locked_until),
    failedLoginCount: Number(r.failed_login_count ?? 0),
    activeSessions: Number(r.active_sessions ?? 0),
    createdAt: ms(r.created_at),
  };
}
