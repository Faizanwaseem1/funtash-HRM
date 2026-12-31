import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { ensureCompanyNotificationsTriggered, type NotificationRuntime } from '@/app/lib/notifications/service';

const runtime = getRuntimeEnv() as unknown as NotificationRuntime;

/**
 * GET /api/notifications — own unread (or ?all=1) notifications only.
 * Company-isolated via the session user (and employee company when present).
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const companyId = auth.user.companyId ?? auth.scope;
  if (companyId) {
    await ensureCompanyNotificationsTriggered(runtime, companyId);
  }

  const q = new URL(request.url).searchParams;
  const includeRead = q.get('all') === '1';
  const where = ['user_id = ?'];
  const binds: unknown[] = [String(auth.user.id)];
  if (!includeRead) where.push('read_at IS NULL');

  // Extra isolation: if the user is tied to an employee, only show rows for that employee
  // (or rows with null employee_id — rare).
  if (auth.user.employeeId) {
    where.push('(employee_id IS NULL OR employee_id = ?)');
    binds.push(auth.user.employeeId);
  } else if (auth.scope !== null) {
    // company admin without employee link: only notifications for employees in their company
    where.push(
      `(employee_id IS NULL OR employee_id IN (SELECT id FROM employees WHERE company_id = ?))`,
    );
    binds.push(auth.scope);
  }

  const rows = (
    await runtime.DB.prepare(
      `SELECT id, kind, severity, title, body, action_path, scheduled_for, read_at, employee_id
         FROM notifications
        WHERE ${where.join(' AND ')}
        ORDER BY scheduled_for DESC
        LIMIT 100`,
    )
      .bind(...binds)
      .all<Record<string, unknown>>()
  ).results ?? [];

  return NextResponse.json({
    notifications: rows.map((r) => ({
      id: Number(r.id),
      kind: String(r.kind),
      severity: String(r.severity || 'info'),
      title: String(r.title),
      body: String(r.body),
      actionPath: r.action_path ? String(r.action_path) : null,
      scheduledFor: Number(r.scheduled_for),
      readAt: r.read_at == null ? null : Number(r.read_at),
      employeeId: r.employee_id == null ? null : Number(r.employee_id),
    })),
  });
}

/**
 * POST /api/notifications
 * { ids?: number[], all?: true } — mark as read (own rows only).
 */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const companyId = auth.user.companyId ?? auth.scope;
  if (companyId) {
    await ensureCompanyNotificationsTriggered(runtime, companyId);
  }

  const b = (await request.json().catch(() => ({}))) as { ids?: unknown; all?: unknown };
  const now = Date.now();

  if (b.all) {
    await runtime.DB.prepare(
      `UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL`,
    )
      .bind(now, String(auth.user.id))
      .run();
    return NextResponse.json({ ok: true });
  }

  const ids = Array.isArray(b.ids)
    ? b.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    : [];
  if (!ids.length) return NextResponse.json({ error: 'Nothing to mark read.' }, { status: 400 });

  const placeholders = ids.map(() => '?').join(',');
  await runtime.DB.prepare(
    `UPDATE notifications SET read_at = ?
      WHERE user_id = ? AND id IN (${placeholders}) AND read_at IS NULL`,
  )
    .bind(now, String(auth.user.id), ...ids)
    .run();

  return NextResponse.json({ ok: true });
}
