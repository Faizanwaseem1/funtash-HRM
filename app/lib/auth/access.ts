import type { DbClient } from '@/db';
/**
 * Roles & page access (Users & Access → Roles), enforced on the server for every API call in guard.ts.
 *
 *  - Super admin: everything, all companies. Only they manage logins, roles and see the Activity log.
 *  - Company admin login: must have an access role (the ready-made "Company admin" role by default);
 *    API calls of pages outside that role are refused.
 *  - Employee login with an access role (e.g. the HR person): in the Employee Portal they are a normal employee.
 *    When they switch to the admin panel the browser sends `x-hrm-mode: admin`; then, for API calls of the pages
 *    their role allows, they act as a company admin of THEIR OWN company. Everything else stays employee-only.
 *  - Every add / edit / delete made by a company admin or a role user is written to activity_log
 *    (super admin broadcasts too). Secrets, tokens and file contents are never stored.
 */
import { getRuntimeEnv } from '@/app/lib/runtime';
import { loadCompanyEntitlement, type CompanyEntitlement } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

/** Pages a role can be given. Video Meetings and Users & Access are never grantable. */
export const PAGES = [
  'Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Performance', 'Announcements',
  'Companies', 'Designations', 'Holidays', 'Biometric Devices', 'Inventory', 'Reports',
  'Users & Access', 'Activity Log',
] as const;
export type Page = (typeof PAGES)[number];
export const SUPER_ONLY_PAGES = ['Platform Overview', 'Subscriptions & Plans', 'Billing & Payments'] as const;

/** 'open' = no page check (login, own profile, own payslip, meetings). 'super' = super admin only. Else: the pages that may use it. */
type Need = 'open' | 'super' | Page[];
type Rule = { prefix: string; read: Need; write: Need };

const P = (...p: Page[]) => p;
const ALL: Page[] = [...PAGES];
/** Longest prefix wins. Reads = GET/HEAD, writes = everything else. */
const RULE_LIST: Rule[] = [
  { prefix: '/api/auth', read: 'open', write: 'open' },
  { prefix: '/api/public', read: 'open', write: 'open' },
  { prefix: '/api/support', read: 'open', write: 'open' },
  { prefix: '/api/me', read: 'open', write: 'open' },
  { prefix: '/api/branding', read: 'open', write: 'open' },
  { prefix: '/api/notifications', read: 'open', write: 'open' },
  { prefix: '/api/payroll/my', read: 'open', write: 'open' },
  { prefix: '/api/meetings', read: 'open', write: 'open' },
  { prefix: '/api/livekit', read: 'open', write: 'open' },

  { prefix: '/api/super-admin', read: 'super', write: 'super' },
  { prefix: '/api/users', read: P('Users & Access'), write: P('Users & Access') },
  { prefix: '/api/access-roles', read: P('Users & Access'), write: P('Users & Access') },
  { prefix: '/api/activity', read: P('Activity Log'), write: P('Activity Log') },

  // Creating / resetting Employee Portal logins for their own company's staff.
  { prefix: '/api/employees/send-logins', read: P('Employees'), write: P('Employees') },
  { prefix: '/api/communications/broadcast', read: 'super', write: 'super' },
  { prefix: '/api/employees/loans', read: P('Payroll'), write: P('Payroll') },
  { prefix: '/api/employees/files', read: P('Employees'), write: P('Employees') },
  { prefix: '/api/employees/documents', read: P('Employees'), write: P('Employees') },
  { prefix: '/api/employees/status-history', read: P('Employees'), write: P('Employees') },
  { prefix: '/api/employees/bulk', read: P('Employees'), write: P('Employees') },
  { prefix: '/api/employees', read: P('Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Biometric Devices', 'Announcements'), write: P('Employees') },

  { prefix: '/api/attendance', read: P('Attendance'), write: P('Attendance') },
  { prefix: '/api/biometric/punch', read: P('Overview', 'Attendance', 'Biometric Devices'), write: P('Attendance', 'Biometric Devices') },
  { prefix: '/api/biometric/devices', read: P('Overview', 'Employees', 'Attendance', 'Biometric Devices'), write: P('Biometric Devices') },
  { prefix: '/api/biometric/orphans', read: P('Biometric Devices'), write: P('Biometric Devices') },
  { prefix: '/api/biometric/employees', read: P('Biometric Devices', 'Employees'), write: P('Biometric Devices', 'Employees') },

  { prefix: '/api/payroll/settings', read: P('Payroll', 'Companies'), write: P('Payroll', 'Companies') },
  { prefix: '/api/payroll', read: P('Payroll'), write: P('Payroll') },

  { prefix: '/api/leaves', read: P('Leave', 'Overview'), write: P('Leave') },
  { prefix: '/api/performance', read: P('Performance'), write: P('Performance') },
  { prefix: '/api/leave-types', read: P('Overview', 'Leave', 'Employees'), write: P('Leave') },
  { prefix: '/api/leave-balances', read: P('Leave'), write: P('Leave') },
  { prefix: '/api/leave-approvers', read: P('Leave'), write: P('Leave') },
  { prefix: '/api/company-rules', read: P('Leave', 'Companies', 'Attendance', 'Payroll'), write: P('Leave', 'Companies') },

  { prefix: '/api/holidays', read: P('Overview', 'Holidays', 'Attendance', 'Leave', 'Payroll'), write: P('Holidays') },
  { prefix: '/api/announcements', read: P('Overview', 'Announcements'), write: P('Announcements') },
  { prefix: '/api/communications', read: P('Overview', 'Announcements'), write: P('Overview', 'Announcements') },

  // Own company's name/logo is shown on every admin page (always scoped to their company).
  { prefix: '/api/companies', read: ALL, write: P('Companies') },
  { prefix: '/api/email-sender', read: P('Companies'), write: P('Companies') },
  { prefix: '/api/reports', read: P('Reports'), write: P('Reports') },
  { prefix: '/api/settings', read: P('Overview', 'Companies', 'Attendance', 'Payroll'), write: P('Companies') },

  { prefix: '/api/designations', read: P('Designations', 'Employees', 'Payroll', 'Attendance', 'Overview'), write: P('Designations') },

  // Employee portal "My Assets" is open (scoped to own employee_id in the route).
  { prefix: '/api/inventory/my', read: 'open', write: 'open' },
  // Allocate / return from Employees page (stock check + bulk allocate).
  { prefix: '/api/inventory/allocations', read: P('Inventory'), write: P('Inventory') },
  { prefix: '/api/inventory/stock', read: P('Inventory'), write: P('Inventory') },
  { prefix: '/api/inventory', read: P('Inventory'), write: P('Inventory') },
];
const RULES = [...RULE_LIST].sort((a, b) => b.prefix.length - a.prefix.length);

export function ruleFor(path: string, method: string): { need: Need; page: string } | null {
  const rule = RULES.find(r => path === r.prefix || path.startsWith(r.prefix + '/'));
  if (!rule) return null;
  const read = ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  const need = read ? rule.read : rule.write;
  return { need, page: Array.isArray(need) ? need[0] : rule.prefix.replace('/api/', '') };
}

/** `setupMissing` = migration 0028 not applied: non-super logins get no admin pages (fail closed). */
export type Access = {
  roleId: number | null;
  roleName: string | null;
  pages: string[];
  setupMissing?: boolean;
  subscription?: CompanyEntitlement | null;
  subscriptionBlocked?: string | null;
};

/** The access role of a login (company admins without one get the ready-made "Company admin" role). */
export async function loadAccess(user: { id: number; role: string; companyId?: number | null }): Promise<Access> {
  if (user.role === 'super_admin') return { roleId: null, roleName: 'Super admin', pages: [...PAGES, ...SUPER_ONLY_PAGES], subscription: null, subscriptionBlocked: null };
  try {
    const row = await db().prepare(
      `SELECT u.role AS user_role, u.access_role_id, r.id AS role_id, r.name AS role_name, r.pages AS role_pages,
              COALESCE(u.company_id, e.company_id) AS eff_company_id
         FROM users u
         LEFT JOIN employees e ON e.id = u.employee_id
         LEFT JOIN access_roles r ON r.id = COALESCE(u.access_role_id, CASE WHEN u.role = 'company_admin'
              THEN (SELECT id FROM access_roles WHERE is_system = 1 ORDER BY id LIMIT 1) END)
        WHERE u.id = ?`,
    ).bind(user.id).first<{
      user_role: string;
      access_role_id: number | null;
      role_id: number | null;
      role_name: string | null;
      role_pages: string | null;
      eff_company_id: number | null;
    }>();
    if (!row) return { roleId: null, roleName: null, pages: [] };

    const effCompanyId = user.companyId ?? row.eff_company_id ?? null;
    const subscription = effCompanyId != null ? await loadCompanyEntitlement(effCompanyId) : null;

    if (subscription?.isBlocked) {
      return {
        roleId: row.role_id ? Number(row.role_id) : null,
        roleName: row.role_name,
        pages: [],
        subscription,
        subscriptionBlocked: subscription.blockReason || 'Company subscription is inactive.',
      };
    }

    // A company_admin without an explicit custom sub-role receives all modules included in their active paid plan.
    let pages: string[] = [];
    if (row.user_role === 'company_admin' && row.access_role_id == null && subscription) {
      pages = [...subscription.allowedPages];
    } else {
      try {
        pages = (JSON.parse(row.role_pages || '[]') as string[]).filter(p => (PAGES as readonly string[]).includes(p));
      } catch { /* empty */ }
      if (subscription) {
        const planSet = new Set<string>(subscription.allowedPages);
        pages = pages.filter(p => planSet.has(p));
      }
    }

    return {
      roleId: row.role_id ? Number(row.role_id) : null,
      roleName: row.role_name || (row.user_role === 'company_admin' ? 'Company admin' : null),
      pages,
      subscription,
      subscriptionBlocked: null,
    };
  } catch {
    // Migration 0028 not applied (or access_roles unreadable): fail closed.
    return { roleId: null, roleName: null, pages: [], setupMissing: true };
  }
}

export function allowed(need: Need, pages: string[]) {
  if (need === 'open') return true;
  if (need === 'super') return false;
  return need.some(p => pages.includes(p));
}

/* ---------------------------------------------------------------- activity log */

const SECRET = /pass|pwd|token|secret|csrf|otp|code_?hash|comm_?key|api_?key|access_?key|private|credential|auth|bearer|cookie|session|signature|^key$|_key$|pin$/i;
const FILE = /photo|image|avatar|file|attachment|document|logo|signature|base64|blob|cv$/i;
function redactString(v: string) {
  if (v.startsWith('data:') || (v.length > 200 && /^[A-Za-z0-9+/=\s]+$/.test(v))) return '(file)';
  if (/^(bearer|basic)\s/i.test(v) || /^eyJ[\w-]+\.[\w-]+\./.test(v)) return '(hidden)';
  return v.length > 300 ? v.slice(0, 300) + '…' : v;
}
function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '…';
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.slice(0, 50).map(v => redact(v, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = SECRET.test(k) ? '(hidden)' : FILE.test(k) && typeof v === 'string' && v.length > 80 ? '(file)' : redact(v, depth + 1);
    }
    return out;
  }
  return value;
}

const VERB: Record<string, string> = { POST: 'Added', PUT: 'Changed', PATCH: 'Changed', DELETE: 'Deleted' };

/** Writes one row for an add / edit / delete. Never throws (logging must not break the action). */
export async function logActivity(req: Request, user: { id: number; email: string; role: string; companyId: number | null }, access: Access, page: string) {
  try {
    const url = new URL(req.url);
    const method = req.method.toUpperCase();
    let body: unknown = null;
    const type = req.headers.get('content-type') || '';
    if (type.includes('application/json')) {
      try { body = JSON.parse(await req.clone().text()); } catch { body = null; }
    } else if (type.includes('multipart/form-data')) {
      body = '(file upload)';
    }
    const query: Record<string, string> = {};
    url.searchParams.forEach((v, k) => { query[k] = SECRET.test(k) ? '(hidden)' : redactString(v); });
    const action = body && typeof body === 'object' && 'action' in (body as Record<string, unknown>)
      ? String((body as Record<string, unknown>).action)
      : '';
    const what = url.pathname.replace(/^\/api\//, '').split('/').filter(s => !/^\d+$/.test(s)).join(' › ');
    const label = `${VERB[method] || method} ${what}${action ? ` (${action})` : ''}`;
    const details = JSON.stringify({ query: Object.keys(query).length ? query : undefined, data: redact(body) ?? undefined }).slice(0, 6000);
    const name = await db().prepare(
      `SELECT COALESCE(NULLIF(u.display_name, ''), e.full_name, u.email) AS name FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.id = ?`,
    ).bind(user.id).first<{ name: string }>().catch(() => null);
    await db().prepare(
      `INSERT INTO activity_log (user_id, user_email, user_name, login_role, access_role, company_id, page, method, path, action, details, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      user.id, user.email, name?.name ?? user.email, user.role, access.roleName, user.companyId, page, method,
      url.pathname, label, details, req.headers.get('cf-connecting-ip') || null, Date.now(),
    ).run();
  } catch { /* table missing or write failed: never block the request */ }
}
