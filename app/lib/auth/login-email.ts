/**
 * Sends an employee their HRM portal login (link, email, temporary password)
 * through the company's email sender (same one Announcements and the daily report use).
 */
// Company email sender (same one Announcements use).
import { sendCompanyEmail, type PlatformEmailEnv } from '@/app/lib/email/sender';

const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function loginEmailContent(o: { name: string; company: string; to: string; password: string; loginUrl: string }) {
  const subject = `Your ${o.company || 'HRM'} employee portal login`;
  const text = [
    `Dear ${o.name},`,
    '',
    'Your employee portal account is ready. You can see your attendance, payslips and leave there.',
    '',
    `Link: ${o.loginUrl}`,
    `Email: ${o.to}`,
    `Temporary password: ${o.password}`,
    '',
    'You will be asked to choose your own password when you sign in for the first time.',
    'Do not share this password with anyone.',
    '',
    o.company || 'HR',
  ].join('\n');
  const html = `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#0f172a;max-width:520px">
  <p>Dear ${esc(o.name)},</p>
  <p>Your employee portal account is ready. You can see your attendance, payslips and leave there.</p>
  <table style="border-collapse:collapse;margin:14px 0;background:#f8fafc;border:1px solid #e2e8f0">
    <tr><td style="padding:8px 14px;color:#64748b">Link</td><td style="padding:8px 14px"><a href="${esc(o.loginUrl)}">${esc(o.loginUrl)}</a></td></tr>
    <tr><td style="padding:8px 14px;color:#64748b">Email</td><td style="padding:8px 14px"><b>${esc(o.to)}</b></td></tr>
    <tr><td style="padding:8px 14px;color:#64748b">Temporary password</td><td style="padding:8px 14px;font-family:Consolas,monospace;font-size:15px"><b>${esc(o.password)}</b></td></tr>
  </table>
  <p>You will be asked to choose your own password when you sign in for the first time. Do not share this password with anyone.</p>
  <p style="color:#64748b">${esc(o.company || 'HR')}</p>
</div>`;
  return { subject, text, html };
}

export async function sendLoginEmail(
  env: PlatformEmailEnv,
  o: { companyId: number; company: string; to: string; name: string; password: string; loginUrl: string },
): Promise<{ sent: boolean; error?: string }> {
  const { subject, text, html } = loginEmailContent(o);
  const out = await sendCompanyEmail(env, o.companyId, { to: [o.to], subject, html, text });
  if (out.status === 'sent') return { sent: true };
  return { sent: false, error: out.results.find(r => !r.ok)?.error || out.message };
}