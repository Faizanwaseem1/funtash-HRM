import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/app/lib/auth/guard';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/activity?from=YYYY-MM-DD&to=YYYY-MM-DD&userId=&page=&companyId=&q=&limit=100&offset=0
 * Super admin only: every add / edit / delete made by company admins and role users.
 */
export async function GET(request: Request) {
  const g = await requireAuth(request, { roles: ['super_admin', 'company_admin'], skipCsrf: true });
  if (!g.ok) return g.response;
  const s = new URL(request.url).searchParams;
  const where: string[] = [];
  const binds: (string | number)[] = [];
  if (g.ctx.user.role !== 'super_admin') {
    where.push('a.company_id = ?');
    binds.push(Number(g.ctx.user.companyId ?? -1));
  }
  const from = s.get('from') || '';
  const to = s.get('to') || '';
  if (DATE.test(from)) { where.push('a.created_at >= ?'); binds.push(Date.parse(from + 'T00:00:00+05:00')); }
  if (DATE.test(to)) { where.push('a.created_at < ?'); binds.push(Date.parse(to + 'T00:00:00+05:00') + 86400000); }
  const userId = Number(s.get('userId'));
  if (userId > 0) { where.push('a.user_id = ?'); binds.push(userId); }
  const companyId = Number(s.get('companyId'));
  if (companyId > 0) { where.push('a.company_id = ?'); binds.push(companyId); }
  const page = (s.get('page') || '').trim();
  if (page) { where.push('a.page = ?'); binds.push(page); }
  const q = (s.get('q') || '').trim().slice(0, 80);
  if (q) { where.push('(a.action LIKE ? OR a.details LIKE ? OR a.user_name LIKE ?)'); binds.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const limit = Math.min(500, Math.max(1, Number(s.get('limit')) || 100));
  const offset = Math.max(0, Number(s.get('offset')) || 0);
  const W = where.length ? 'WHERE ' + where.join(' AND ') : '';
  try {
    const rows = (await db().prepare(
      `SELECT a.id, a.user_id, a.user_email, a.user_name, a.login_role, a.access_role, a.company_id, c.name AS company,
              a.page, a.method, a.path, a.action, a.details, a.ip, a.created_at
         FROM activity_log a LEFT JOIN companies c ON c.id = a.company_id
         ${W} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    ).bind(...binds, limit + 1, offset).all<Record<string, unknown>>()).results ?? [];
    const people = (await db().prepare(
      g.ctx.user.role !== 'super_admin'
        ? 'SELECT DISTINCT user_id, user_name, user_email FROM activity_log WHERE company_id = ? ORDER BY user_name'
        : 'SELECT DISTINCT user_id, user_name, user_email FROM activity_log ORDER BY user_name',
    ).bind(...(g.ctx.user.role !== 'super_admin' ? [Number(g.ctx.user.companyId ?? -1)] : [])).all<{ user_id: number; user_name: string; user_email: string }>()).results ?? [];
    return NextResponse.json({
      entries: rows.slice(0, limit).map(r => ({
        id: Number(r.id), userId: Number(r.user_id), userName: String(r.user_name || r.user_email || ''), userEmail: String(r.user_email || ''),
        loginRole: String(r.login_role || ''), accessRole: r.access_role ? String(r.access_role) : '', company: r.company ? String(r.company) : '',
        page: String(r.page || ''), method: String(r.method), path: String(r.path), action: String(r.action || ''),
        details: r.details ? String(r.details) : '', ip: r.ip ? String(r.ip) : '', at: Number(r.created_at),
      })),
      more: rows.length > limit,
      people: people.map(p => ({ id: Number(p.user_id), name: p.user_name || p.user_email })),
    });
  } catch (e) {
    return NextResponse.json({ error: 'Activity log is not ready. Apply migration 0028. (' + ((e as Error)?.message || '') + ')' }, { status: 503 });
  }
}
