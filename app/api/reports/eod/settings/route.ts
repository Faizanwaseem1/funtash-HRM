import { NextResponse } from 'next/server';
import { EMAIL_RE, TIME_RE, emailProvider, isValidTimeZone, listSettings, weekendDays } from '@/app/lib/reports/eod';
import { companyAllowed, eodRuntime as rt, requireReportAdmin } from '@/app/lib/reports/eod-auth';
import { describeSender, getSender } from '@/app/lib/email/sender';

/** GET /api/reports/eod/settings — every company's report settings + scheduler/email status. */
export async function GET(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  try {
    const settings = await listSettings(rt.DB, g.auth.scope);
    const withWeekends = await Promise.all(settings.map(async s => ({
      ...s,
      weekendDays: await weekendDays(rt.DB, s.companyId),
      sender: describeSender(rt, await getSender(rt.DB, s.companyId)),
    })));
    const tick = await rt.DB.prepare("SELECT value FROM app_settings WHERE key = 'eod_scheduler_last_tick'").first<{ value: string }>();
    return NextResponse.json({
      companies: withWeekends,
      emailProvider: emailProvider(rt),
      schedulerLastTick: tick ? Number(tick.value) : null,
      serverTime: Date.now(),
      myEmail: g.auth.user.email,
    });
  } catch {
    return NextResponse.json({ error: 'Report settings are not ready. Apply database migrations 0015_eod_reports and 0020_normalize_relations.' }, { status: 503 });
  }
}

/** PUT /api/reports/eod/settings — { companyId, enabled, sendTime, timezone, recipients[], sendOnNonWorkingDays } */
export async function PUT(request: Request) {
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

  const sendTime = String(body.sendTime || '');
  const sendTime2 = String(body.sendTime2 || '').trim();
  const timezone = String(body.timezone || '');
  const raw = Array.isArray(body.recipients) ? body.recipients : String(body.recipients || '').split(/[\s,;]+/);
  const recipients = Array.from(new Set(raw.map(r => String(r).trim().toLowerCase()).filter(Boolean)));
  const invalid = recipients.filter(r => !EMAIL_RE.test(r));
  const enabled = Boolean(body.enabled);

  const fields: Record<string, string> = {};
  if (!TIME_RE.test(sendTime)) fields.sendTime = 'Use a time like 19:00.';
  if (sendTime2 && !TIME_RE.test(sendTime2)) fields.sendTime2 = 'Use a time like 11:00.';
  if (sendTime2 && sendTime2 === sendTime) fields.sendTime2 = 'Choose a different time from the first one, or leave it empty.';
  if (!isValidTimeZone(timezone)) fields.timezone = 'Unknown time zone.';
  if (invalid.length) fields.recipients = 'Not valid: ' + invalid.join(', ');
  if (recipients.length > 25) fields.recipients = 'Maximum 25 recipients.';
  if (enabled && !recipients.length) fields.recipients = 'Add at least one recipient before switching the report on.';
  if (Object.keys(fields).length) return NextResponse.json({ error: 'Please correct the highlighted fields.', fields }, { status: 400 });

  const company = await rt.DB.prepare('SELECT id FROM companies WHERE id = ?').bind(companyId).first();
  if (!company) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });

  // Settings + recipient rows are saved together (one transaction).
  const now = Date.now();
  await rt.DB.batch([
    rt.DB.prepare(
      `INSERT INTO eod_report_settings (company_id, enabled, send_time, send_time_2, timezone, send_on_non_working_days, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(company_id) DO UPDATE SET enabled = excluded.enabled, send_time = excluded.send_time, send_time_2 = excluded.send_time_2,
         timezone = excluded.timezone,
         send_on_non_working_days = excluded.send_on_non_working_days,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).bind(companyId, enabled ? 1 : 0, sendTime, sendTime2 || null, timezone, body.sendOnNonWorkingDays ? 1 : 0, g.auth.user.email, now),
    rt.DB.prepare('DELETE FROM eod_report_recipients WHERE company_id = ?').bind(companyId),
    ...recipients.map(email =>
      rt.DB.prepare('INSERT INTO eod_report_recipients (company_id, email, created_by, created_at) VALUES (?, ?, ?, ?)')
        .bind(companyId, email, g.auth.user.email, now),
    ),
  ]);

  return NextResponse.json({ success: true });
}
