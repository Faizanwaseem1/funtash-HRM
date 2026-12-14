import { NextResponse } from 'next/server';
import { getLog, runAttendanceReport, runReport } from '@/app/lib/reports/eod';
import { companyAllowed, eodRuntime as rt, requireReportAdmin } from '@/app/lib/reports/eod-auth';

/** POST /api/reports/eod/retry { logId } — re-sends a failed/partial report to the recipients that did not get it. */
export async function POST(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  let logId = 0;
  try {
    logId = Number(((await request.json()) as { logId?: number }).logId);
  } catch {
    // fall through
  }
  const entry = logId ? await getLog(rt.DB, logId) : null;
  if (!entry || !companyAllowed(g.auth, entry.companyId)) return NextResponse.json({ error: 'Log entry not found.' }, { status: 404 });
  if (entry.status === 'sent') return NextResponse.json({ error: 'This report was already delivered to everyone.' }, { status: 409 });
  if (entry.status === 'skipped') return NextResponse.json({ error: 'This day was skipped on purpose. Use "Send now" instead.' }, { status: 409 });

  const failedTo = entry.results.filter(r => !r.ok).map(r => r.to);
  const recipients = failedTo.length ? failedTo : entry.recipients;
  if (!recipients.length) return NextResponse.json({ error: 'No recipients to retry.' }, { status: 400 });

  try {
    const isMorning = entry.kind.startsWith('morning_');
    const isEvening = entry.kind.startsWith('evening_');
    const result = isMorning || isEvening
      ? await runAttendanceReport(rt, {
          companyId: entry.companyId,
          date: entry.reportDate,
          phase: isMorning ? 'morning' : 'evening',
          kind: isMorning ? 'morning_retry' : 'evening_retry',
          recipients,
          triggeredBy: g.auth.user.email,
          attempt: entry.attempt + 1,
          retryOf: entry.id,
        })
      : await runReport(rt, {
          companyId: entry.companyId, date: entry.reportDate, kind: entry.kind === 'scheduled_2' || entry.kind === 'retry_2' ? 'retry_2' : 'retry', recipients,
          triggeredBy: g.auth.user.email, attempt: entry.attempt + 1, retryOf: entry.id,
        });
    return NextResponse.json(result, { status: result.status === 'sent' || result.status === 'partial' ? 200 : 502 });
  } catch (e) {
    return NextResponse.json({ error: 'Retry failed: ' + ((e as Error)?.message || 'unknown error') }, { status: 500 });
  }
}
