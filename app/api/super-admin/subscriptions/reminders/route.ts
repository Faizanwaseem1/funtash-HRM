import { NextResponse } from 'next/server';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { findExpiringSubscriptions, sendExpiryReminders } from '@/app/lib/saas/expiry-reminders';

/** GET /api/super-admin/subscriptions/reminders — list subscriptions expiring within 5 days. */
export async function GET(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const days = Math.max(1, Math.min(30, Number(url.searchParams.get('days') || 5) || 5));
  const expiring = await findExpiringSubscriptions(days);
  return NextResponse.json({ expiring });
}

/**
 * POST /api/super-admin/subscriptions/reminders
 * Callable by Super Admin OR daily cron with Authorization: Bearer <EOD_CRON_SECRET>.
 */
export async function POST(req: Request) {
  const rt = getRuntimeEnv() as unknown as { EOD_CRON_SECRET?: string };
  const token = (req.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const cronOk = Boolean(rt.EOD_CRON_SECRET && token && token === rt.EOD_CRON_SECRET);

  if (!cronOk) {
    const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
    if (!guard.ok) return guard.response;
  }

  const body = (await req.json().catch(() => ({}))) as { days?: number; force?: boolean };
  const summary = await sendExpiryReminders({
    daysAhead: Math.max(1, Math.min(30, Number(body.days || 5) || 5)),
    force: Boolean(body.force),
  });
  return NextResponse.json({ ok: true, ...summary });
}
