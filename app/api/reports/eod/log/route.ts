import { NextResponse } from 'next/server';
import { listLog } from '@/app/lib/reports/eod';
import { companyAllowed, eodRuntime as rt, requireReportAdmin } from '@/app/lib/reports/eod-auth';

/** GET /api/reports/eod/log?companyId=1 — last 30 sends with real results and failures. */
export async function GET(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  const companyId = Number(new URL(request.url).searchParams.get('companyId'));
  if (!companyAllowed(g.auth, companyId)) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  try {
    return NextResponse.json({ log: await listLog(rt.DB, companyId, 30) });
  } catch {
    return NextResponse.json({ error: 'Send log is not ready. Apply database migration 0015_eod_reports.' }, { status: 503 });
  }
}
