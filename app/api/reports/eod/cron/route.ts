import { NextResponse } from 'next/server';
import { schedulerTick } from '@/app/lib/reports/eod';
import { eodRuntime as rt } from '@/app/lib/reports/eod-auth';

/**
 * POST /api/reports/eod/cron  (Authorization: Bearer EOD_CRON_SECRET)
 * Called every 5 minutes by the "hrm-eod-scheduler" worker. Sends each company's report at its own local time.
 */
export async function POST(request: Request) {
  const secret = rt.EOD_CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'EOD_CRON_SECRET is not set on the server.' }, { status: 503 });
  const token = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (token !== secret) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const outcomes = await schedulerTick(rt);
    return NextResponse.json({ ok: true, outcomes });
  } catch (e) {
    console.error('[eod cron]', e);
    return NextResponse.json({ error: (e as Error)?.message || 'Scheduler failed' }, { status: 500 });
  }
}
