import { NextResponse } from 'next/server';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import type { DbClient } from '@/db';
import {
  getCompanyNotificationSettings,
  runCompanyAutomatedNotifications,
  upsertCompanyNotificationSettings,
  type NotificationRuntime,
} from '@/app/lib/notifications/service';

function resolveCompanyId(user: { role: string; companyId: number | null }, reqCompanyId: number | null): number | null {
  if (user.role === 'super_admin') {
    return reqCompanyId || user.companyId || null;
  }
  return user.companyId ?? null;
}

export async function GET(request: Request) {
  const guard = await requireAuthD1(request);
  if (!guard.ok) return guard.response;

  const user = guard.user;
  if (user.role !== 'super_admin' && user.role !== 'company_admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const url = new URL(request.url);
  const rawCid = url.searchParams.get('companyId');
  const reqCid = rawCid ? Number(rawCid) : null;
  const companyId = resolveCompanyId(user, reqCid);
  if (!companyId) {
    return NextResponse.json({ error: 'companyId is required' }, { status: 400 });
  }

  const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
  const settings = await getCompanyNotificationSettings(runtime.DB, companyId);
  return NextResponse.json({ settings });
}

export async function PUT(request: Request) {
  const guard = await requireAuthD1(request);
  if (!guard.ok) return guard.response;

  const user = guard.user;
  if (user.role !== 'super_admin' && user.role !== 'company_admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const reqCid = body.companyId ? Number(body.companyId) : null;
  const companyId = resolveCompanyId(user, reqCid);
  if (!companyId) {
    return NextResponse.json({ error: 'companyId is required' }, { status: 400 });
  }

  const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
  const settings = await upsertCompanyNotificationSettings(runtime.DB, companyId, {
    ...(typeof body.holidayRemindersEnabled === 'boolean' ? { holidayRemindersEnabled: body.holidayRemindersEnabled } : {}),
    ...(body.holidayDaysBefore !== undefined ? { holidayDaysBefore: Number(body.holidayDaysBefore) } : {}),
    ...(typeof body.birthdayRemindersEnabled === 'boolean' ? { birthdayRemindersEnabled: body.birthdayRemindersEnabled } : {}),
    ...(body.birthdayDaysBefore !== undefined ? { birthdayDaysBefore: Number(body.birthdayDaysBefore) } : {}),
    ...(typeof body.attendanceAlertsEnabled === 'boolean' ? { attendanceAlertsEnabled: body.attendanceAlertsEnabled } : {}),
    ...(typeof body.documentExpiryEnabled === 'boolean' ? { documentExpiryEnabled: body.documentExpiryEnabled } : {}),
    ...(body.documentExpiryDaysBefore !== undefined ? { documentExpiryDaysBefore: Number(body.documentExpiryDaysBefore) } : {}),
    ...(typeof body.leaveStatusEmailEnabled === 'boolean' ? { leaveStatusEmailEnabled: body.leaveStatusEmailEnabled } : {}),
    ...(typeof body.noticeEmailEnabled === 'boolean' ? { noticeEmailEnabled: body.noticeEmailEnabled } : {}),
  });

  return NextResponse.json({ success: true, settings });
}

export async function POST(request: Request) {
  const runtime = getRuntimeEnv() as unknown as NotificationRuntime & { CRON_SECRET?: string };
  const cronHeader = request.headers.get('x-cron-secret');
  const cronSecret = runtime.CRON_SECRET || process.env.CRON_SECRET;

  if (cronSecret && cronHeader === cronSecret) {
    const { results: activeCompanies } = await runtime.DB
      .prepare(`SELECT id FROM companies WHERE LOWER(COALESCE(status, 'active')) = 'active'`)
      .all<{ id: number }>();
    const summaries = [];
    for (const c of activeCompanies) {
      summaries.push(await runCompanyAutomatedNotifications(runtime, Number(c.id)));
    }
    return NextResponse.json({ success: true, summaries });
  }

  const guard = await requireAuthD1(request);
  if (!guard.ok) return guard.response;

  const user = guard.user;
  if (user.role !== 'super_admin' && user.role !== 'company_admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const reqCid = body.companyId ? Number(body.companyId) : null;
  const companyId = resolveCompanyId(user, reqCid);
  if (!companyId) {
    return NextResponse.json({ error: 'companyId is required' }, { status: 400 });
  }

  const summary = await runCompanyAutomatedNotifications(runtime, companyId);
  return NextResponse.json({ success: true, summary });
}
