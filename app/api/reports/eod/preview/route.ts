import { NextResponse } from 'next/server';
import {
  DATE_RE, buildAttendanceReport, buildEodReport, getSettings, localNow,
  renderAttendanceHtml, renderAttendanceSubject, renderEodHtml, renderEodSubject,
} from '@/app/lib/reports/eod';
import { companyAllowed, eodRuntime as rt, requireReportAdmin } from '@/app/lib/reports/eod-auth';

/** GET /api/reports/eod/preview?companyId=1&date=YYYY-MM-DD[&reportType=morning|evening] — the exact email, without sending. */
export async function GET(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  const { searchParams } = new URL(request.url);
  const companyId = Number(searchParams.get('companyId'));
  if (!companyAllowed(g.auth, companyId)) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  const settings = await getSettings(rt.DB, companyId);
  if (!settings) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  const date = searchParams.get('date') || localNow(settings.timezone).date;
  if (!DATE_RE.test(date)) return NextResponse.json({ error: 'Invalid date.' }, { status: 400 });
  const reportType = searchParams.get('reportType');
  try {
    if (reportType === 'morning' || reportType === 'evening') {
      const report = await buildAttendanceReport(rt.DB, companyId, date, settings.timezone, reportType);
      return NextResponse.json({ subject: renderAttendanceSubject(report), html: renderAttendanceHtml(report), report });
    }
    const report = await buildEodReport(rt.DB, companyId, date, settings.timezone);
    return NextResponse.json({ subject: renderEodSubject(report), html: renderEodHtml(report), report });
  } catch (e) {
    return NextResponse.json({ error: 'Preview failed: ' + ((e as Error)?.message || 'unknown error') }, { status: 500 });
  }
}
