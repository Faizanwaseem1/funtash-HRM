import { NextResponse } from 'next/server';
import { DATE_RE, EMAIL_RE, getSettings, localNow, runAttendanceReport, runReport } from '@/app/lib/reports/eod';
import { companyAllowed, eodRuntime as rt, requireReportAdmin } from '@/app/lib/reports/eod-auth';

/**
 * POST /api/reports/eod/send
 *   { companyId, mode: 'test', to?, date?, reportType?: 'morning' | 'evening' }  → sends only to you (or one address you type)
 *   { companyId, mode: 'now', date?, reportType?: 'morning' | 'evening' }        → sends to the company's saved recipients
 * The response is the REAL result from the email provider, and every send is logged.
 */
export async function POST(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const companyId = Number(body.companyId);
  if (!companyAllowed(g.auth, companyId)) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  const settings = await getSettings(rt.DB, companyId);
  if (!settings) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });

  const date = String(body.date || localNow(settings.timezone).date);
  if (!DATE_RE.test(date)) return NextResponse.json({ error: 'Invalid date.' }, { status: 400 });

  const reportType = body.reportType === 'morning' || body.reportType === 'evening' ? body.reportType : null;

  let recipients: string[];
  let kind: 'test' | 'manual';
  if (body.mode === 'test') {
    const to = String(body.to || g.auth.user.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(to)) return NextResponse.json({ error: 'Enter a valid email address for the test.' }, { status: 400 });
    recipients = [to];
    kind = 'test';
  } else if (body.mode === 'now') {
    if (!settings.recipients.length) return NextResponse.json({ error: 'Add recipients and save the settings first.' }, { status: 400 });
    recipients = settings.recipients;
    kind = 'manual';
  } else {
    return NextResponse.json({ error: 'mode must be "test" or "now".' }, { status: 400 });
  }

  try {
    const result = reportType
      ? await runAttendanceReport(rt, {
          companyId,
          date,
          phase: reportType,
          kind: `${reportType}_${kind}`,
          recipients,
          triggeredBy: g.auth.user.email,
        })
      : await runReport(rt, { companyId, date, kind, recipients, triggeredBy: g.auth.user.email });
    return NextResponse.json(result, { status: result.status === 'sent' || result.status === 'partial' ? 200 : 502 });
  } catch (e) {
    return NextResponse.json({ error: 'Report could not be sent: ' + ((e as Error)?.message || 'unknown error') }, { status: 500 });
  }
}
