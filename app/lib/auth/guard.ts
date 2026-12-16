import { getDb, type DbClient } from '@/db';
import { users } from '@/db/schema';
import { eq } from 'drizzle-orm';
import {
  SESSION_COOKIE,
  parseCookies,
  verifySession,
  touchSession,
} from './session';
import { verifyCsrf } from './csrf';
import { allowed, loadAccess, logActivity, ruleFor, type Access } from './access';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';
import { getRuntimeEnv } from '@/app/lib/runtime';

export type AuthUser = {
  id: number;
  email: string;
  role: string;
  companyId: number | null;
  employeeId: number | null;
};

export type AuthContext = {
  user: AuthUser;
  sessionId: string;
  sessionCsrfToken: string;
};

export type GuardOptions = {
  /** Roles allowed to proceed. Empty = any authenticated user. */
  roles?: string[];
  /** Require the user's companyId to equal this value (super_admin bypasses). */
  companyId?: number;
  /** Require the user's employeeId to equal this value. */
  employeeId?: number;
  /** Skip CSRF check (only for GET-like safe methods — usually not needed). */
  skipCsrf?: boolean;
};

/**
 * Verify the session cookie, load the user, apply role + scope rules.
 * Returns either `{ ok: true, ctx }` or `{ ok: false, response }`.
 * Every protected route calls this exactly once at the top.
 */
export async function requireAuth(
  req: Request,
  opts: GuardOptions = {}
): Promise<
  | { ok: true; ctx: AuthContext }
  | { ok: false; response: Response }
> {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (!token) return unauthorized();

  const session = await verifySession(token);
  if (!session) return unauthorized();

  const db = getDb();
  const userRows = await db.select().from(users).where(eq(users.id, session.userId)).limit(1);
  const user = userRows[0];
  if (!user || !user.isActive) return unauthorized();

  // CSRF check for mutations
  if (!opts.skipCsrf && !verifyCsrf(req, session.csrfToken)) {
    return forbidden('Invalid CSRF token');
  }

  // Page access (Users & Access → Roles). See app/lib/auth/access.ts.
  const path = new URL(req.url).pathname;
  const method = req.method.toUpperCase();
  const rule = ruleFor(path, method);
  let role = user.role;
  let companyId = user.companyId;
  let access: Access | null = null;
  if (user.role !== 'super_admin' && rule && rule.need !== 'open') {
    if (user.role === 'company_admin') {
      access = await loadAccess(user);
      if (access.setupMissing) return forbidden('Access roles are not set up yet (migration 0028). Ask the super admin.');
      if (access.subscriptionBlocked) return forbidden(access.subscriptionBlocked);
      if (!allowed(rule.need, access.pages)) {
        if (access.subscription && Array.isArray(rule.need) && !rule.need.some(p => access!.subscription!.allowedPages.includes(p))) {
          return forbidden(`Your ${access.subscription.planName || 'current'} plan does not include the ${rule.page} module. Ask your Super Admin to upgrade.`);
        }
        return forbidden(rule.need === 'super' ? 'Only a super admin can do this.' : `Your role does not include the ${rule.page} page.`);
      }
    } else if (user.role === 'employee' && req.headers.get('x-hrm-mode') === 'admin') {
      // An employee with a role, working in the admin panel: company admin of their own company for granted pages only.
      access = await loadAccess(user);
      if (access.subscriptionBlocked) return forbidden(access.subscriptionBlocked);
      if (access.pages.length && allowed(rule.need, access.pages)) {
        // Company always comes from the linked employee record; a conflicting login company is refused.
        const empCompany = await employeeCompany(user.employeeId);
        if (empCompany == null) return forbidden('Your login is not linked to an employee of a company.');
        if (user.companyId != null && user.companyId !== empCompany) return forbidden('Your login and employee record belong to different companies.');
        role = 'company_admin';
        companyId = empCompany;
      }
    }
  }

  // Fail closed: a non-super admin without a company would otherwise get an unscoped (all companies) view.
  if (role === 'company_admin' && companyId == null) return forbidden('Your login is not linked to a company.');

  // Block all data APIs for expired / suspended / cancelled subscriptions (both admins and employees),
  // while keeping /api/auth/* available so the UI can show the Subscription Paused screen and allow Sign Out.
  if (user.role !== 'super_admin' && !path.startsWith('/api/auth/') && !access) {
    const effCompanyId = companyId ?? (user.employeeId ? await employeeCompany(user.employeeId) : null);
    if (effCompanyId != null) {
      const ent = await loadCompanyEntitlement(effCompanyId);
      if (ent?.isBlocked) return forbidden(ent.blockReason || 'Company subscription is inactive.');
    }
  }

  // Role check
  if (opts.roles && opts.roles.length > 0 && !opts.roles.includes(role)) {
    return forbidden('Insufficient role');
  }

  // Company scope (super_admin bypasses)
  if (
    opts.companyId !== undefined &&
    role !== 'super_admin' &&
    companyId !== opts.companyId
  ) {
    return forbidden('Company scope violation');
  }

  // Employee ownership (super_admin and company_admin bypass)
  if (
    opts.employeeId !== undefined &&
    role !== 'super_admin' &&
    role !== 'company_admin' &&
    user.employeeId !== opts.employeeId
  ) {
    return forbidden('Employee ownership violation');
  }

  await touchSession(session.id);

  // Activity log: every add / edit / delete by a company admin or a role user (not super admins, not own-portal actions).
  if (role === 'company_admin' && !['GET', 'HEAD', 'OPTIONS'].includes(method) && rule?.need !== 'open') {
    await logActivity(req, { id: user.id, email: user.email, role: user.role, companyId }, access ?? (await loadAccess(user)), rule?.page ?? 'Other');
  }

  return {
    ok: true,
    ctx: {
      user: {
        id: user.id,
        email: user.email,
        role,
        companyId,
        employeeId: user.employeeId,
      },
      sessionId: session.id,
      sessionCsrfToken: session.csrfToken,
    },
  };
}

async function employeeCompany(employeeId: number | null) {
  if (!employeeId) return null;
  const row = await (getRuntimeEnv() as unknown as { DB: DbClient }).DB.prepare('SELECT company_id FROM employees WHERE id = ?')
    .bind(employeeId).first<{ company_id: number }>().catch(() => null);
  return row?.company_id == null ? null : Number(row.company_id);
}

function unauthorized(): { ok: false; response: Response } {
  return {
    ok: false,
    response: new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    }),
  };
}

function forbidden(reason: string): { ok: false; response: Response } {
  return {
    ok: false,
    response: new Response(JSON.stringify({ error: reason }), {
      status: 403,
      headers: { 'content-type': 'application/json' },
    }),
  };
}