import type { ChannelResult, CommunicationRuntime } from './types';
import { sendCompanyEmail, type PlatformEmailEnv } from '@/app/lib/email/sender';

/**
 * Broadcast email. Recipients are grouped by their company, and each group is sent with that company's
 * own sender settings (System Settings → Outgoing email): its own mailbox, or the HRM mail service with
 * the company's sender name and reply-to. Works on Cloudflare Workers (no nodemailer).
 */
function htmlFromText(message: string) {
  const safe = message.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#1e293b">${safe.replace(/\r?\n/g, '<br>')}</div>`;
}

export async function sendEmailBroadcast(
  runtime: CommunicationRuntime,
  recipients: string[],
  subject: string,
  message: string,
  _idempotencyKey: string,
): Promise<ChannelResult> {
  if (!recipients.length) {
    return { status: 'failed', accepted: 0, failed: 0, skipped: 0, message: 'No active employee has a valid email address.' };
  }

  // Which company does each address belong to?
  const rows = await runtime.DB.prepare(
    `SELECT company_id, lower(COALESCE(NULLIF(business_email,''), personal_email)) AS email
       FROM employees WHERE lower(status) = 'active'`,
  ).all<{ company_id: number; email: string }>();
  const companyOf = new Map(rows.results.map(r => [r.email, Number(r.company_id)]));
  const groups = new Map<number, string[]>();
  for (const to of recipients) {
    const companyId = companyOf.get(to.toLowerCase()) ?? 0;
    const list = groups.get(companyId) ?? [];
    list.push(to);
    groups.set(companyId, list);
  }

  let accepted = 0;
  let failed = 0;
  let skipped = 0;
  const problems: string[] = [];
  const html = htmlFromText(message);
  for (const [companyId, to] of groups) {
    const result = await sendCompanyEmail(runtime as unknown as PlatformEmailEnv, companyId, { to, subject, html, text: message });
    if (result.status === 'not_configured') {
      skipped += to.length;
      problems.push(result.message);
      continue;
    }
    accepted += result.accepted;
    failed += result.failed;
    if (result.failed) problems.push(result.message);
  }

  const status: ChannelResult['status'] =
    accepted && (failed || skipped) ? 'partial' : accepted ? 'accepted' : skipped && !failed ? 'not_configured' : 'failed';
  const summary = `${accepted} sent${failed ? `, ${failed} failed` : ''}${skipped ? `, ${skipped} skipped (no email account connected)` : ''}.`;
  return { status, accepted, failed, skipped, message: problems.length ? `${summary} ${Array.from(new Set(problems)).join(' ')}` : summary };
}
