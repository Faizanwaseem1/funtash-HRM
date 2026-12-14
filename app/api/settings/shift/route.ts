import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/** GET — any signed-in user. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  try {
    const row = await runtime.DB.prepare(
      `SELECT value FROM app_settings WHERE \`key\` = 'grace_period_minutes'`,
    ).first<{ value: string }>();
    return NextResponse.json({ gracePeriodMinutes: row ? Number(row.value) : 15 });
  } catch {
    return NextResponse.json({ gracePeriodMinutes: 15 });
  }
}

/** PATCH — HR admins only (super admin or company admin). */
export async function PATCH(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return NextResponse.json({ error: 'Only HR administrators can change the grace period.' }, { status: 403 });
  }
  try {
    const { gracePeriodMinutes } = (await request.json().catch(() => ({}))) as { gracePeriodMinutes?: number };
    if (typeof gracePeriodMinutes !== 'number' || gracePeriodMinutes < 0 || gracePeriodMinutes > 120) {
      return NextResponse.json({ error: 'gracePeriodMinutes must be between 0 and 120.' }, { status: 400 });
    }
    await runtime.DB.prepare(
      `INSERT INTO app_settings (\`key\`, value) VALUES ('grace_period_minutes', ?)
       ON DUPLICATE KEY UPDATE value = VALUES(value)`,
    ).bind(String(Math.round(gracePeriodMinutes))).run();
    return NextResponse.json({ success: true, gracePeriodMinutes });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to save setting.' }, { status: 500 });
  }
}
