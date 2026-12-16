import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { sendCompanyEmail, type PlatformEmailEnv } from '@/app/lib/email/sender';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';
import { loadSupportSettings } from '@/app/api/super-admin/support-settings/route';

const env = () => getRuntimeEnv() as unknown as PlatformEmailEnv & { DB: DbClient };

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function getPlatformSupportContact() {
  const rt = env();
  const [saved, primary] = await Promise.all([
    loadSupportSettings(),
    rt.DB.prepare(
      `SELECT c.id, c.name, c.focal_person_email, c.phone
         FROM companies c
        WHERE c.id = COALESCE(
          (SELECT CAST(value AS SIGNED) FROM app_settings WHERE \`key\` = 'primary_company_id'),
          (SELECT MIN(id) FROM companies)
        )`,
    )
      .first<{ id: number; name: string; focal_person_email: string | null; phone: string | null }>()
      .catch(() => null),
  ]);

  const email = (saved.supportEmail || primary?.focal_person_email || rt.COMMUNICATION_SENDER_EMAIL || '').trim();
  const phone = (saved.supportWhatsapp || primary?.phone || '').trim();
  return {
    companyId: primary?.id ? Number(primary.id) : 1,
    brandName: primary?.name || 'HRM Platform',
    supportEmail: email || null,
    supportWhatsapp: phone || null,
    supportHours: saved.supportHours,
    enterprisePriorityNote: saved.enterprisePriorityNote,
  };
}

/** GET /api/support — returns support contact details and the tenant's support tier. */
export async function GET(req: Request) {
  const guard = await requireAuth(req, { skipCsrf: true });
  if (!guard.ok) return guard.response;

  const [contact, ent] = await Promise.all([
    getPlatformSupportContact(),
    guard.ctx.user.companyId ? loadCompanyEntitlement(guard.ctx.user.companyId) : Promise.resolve(null),
  ]);

  return NextResponse.json({
    supportEmail: contact.supportEmail,
    supportWhatsapp: contact.supportWhatsapp,
    supportHours: contact.supportHours,
    enterprisePriorityNote: contact.enterprisePriorityNote,
    brandName: contact.brandName,
    planCode: ent?.planCode || null,
    planName: ent?.planName || null,
  });
}

/** POST /api/support — sends a support email from the signed-in user to platform support. */
export async function POST(req: Request) {
  const guard = await requireAuth(req, { skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as { subject?: string; message?: string };
  const subject = String(body.subject || '').trim();
  const message = String(body.message || '').trim();
  if (!subject || !message) {
    return NextResponse.json({ error: 'Please enter both a subject and a message.' }, { status: 400 });
  }

  const rt = env();
  const contact = await getPlatformSupportContact();
  if (!contact.supportEmail) {
    return NextResponse.json({ error: 'Platform support email is not configured yet.' }, { status: 400 });
  }

  const user = guard.ctx.user;
  const [userRow, compRow, ent] = await Promise.all([
    rt.DB.prepare(
      `SELECT COALESCE(NULLIF(trim(u.display_name), ''), NULLIF(trim(e.full_name), ''), u.email) AS display_name
         FROM users u LEFT JOIN employees e ON e.id = u.employee_id WHERE u.id = ? LIMIT 1`,
    )
      .bind(user.id)
      .first<{ display_name: string }>()
      .catch(() => null),
    user.companyId
      ? rt.DB.prepare('SELECT name FROM companies WHERE id = ?').bind(user.companyId).first<{ name: string }>()
      : Promise.resolve(null),
    user.companyId ? loadCompanyEntitlement(user.companyId) : Promise.resolve(null),
  ]);

  const adminName = userRow?.display_name || user.email;
  const companyName = compRow?.name || 'Platform';
  const planName = ent?.planName || 'Standard';
  const isPriority = ent?.planCode === 'enterprise';
  const roleLabel = user.role === 'company_admin' ? 'Company Admin' : user.role === 'super_admin' ? 'Super Admin' : 'Employee';
  const sentAt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());

  const fullSubject = `${isPriority ? '[PRIORITY · Enterprise]' : `[HRM Support · ${planName}]`} ${subject}`;
  const text = [
    `HRM Support Ticket (${planName} Plan)`,
    `----------------------------------------`,
    `From:    ${adminName} <${user.email}>`,
    `Company: ${companyName}`,
    `Role:    ${roleLabel}`,
    `Date:    ${sentAt}`,
    ``,
    `Subject: ${subject}`,
    ``,
    `Message:`,
    message,
  ].join('\n');

  const headerBg = isPriority
    ? 'linear-gradient(135deg, #4c1d95 0%, #7c3aed 100%)'
    : 'linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)';
  const badgeBg = isPriority ? '#f5f3ff' : '#eff6ff';
  const badgeColor = isPriority ? '#6d28d9' : '#1d4ed8';
  const replyHref = `mailto:${encodeURIComponent(user.email)}?subject=${encodeURIComponent(`Re: ${subject}`)}`;

  const html = `<!doctype html>
<html>
<body style="margin:0;padding:28px 16px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
    <tr>
      <td style="padding:22px 26px;background:${headerBg};color:#ffffff;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
          <tr>
            <td>
              <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#cbd5e1;margin-bottom:4px;">${esc(contact.brandName)} · Support Desk</div>
              <div style="font-size:20px;font-weight:700;line-height:1.25;">New Support Request</div>
            </td>
            <td align="right" style="vertical-align:middle;">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${badgeBg};color:${badgeColor};font-size:11px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;white-space:nowrap;">
                ${isPriority ? '★ Priority · ' : ''}${esc(planName)} Plan
              </span>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:22px 26px 8px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
          <tr>
            <td style="padding:14px 16px;width:50%;vertical-align:top;border-bottom:1px solid #e2e8f0;">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;margin-bottom:4px;">Sender</div>
              <div style="font-size:14px;font-weight:700;color:#0f172a;">${esc(adminName)}</div>
              <div style="font-size:12.5px;color:#2563eb;margin-top:2px;">${esc(user.email)}</div>
            </td>
            <td style="padding:14px 16px;width:50%;vertical-align:top;border-bottom:1px solid #e2e8f0;border-left:1px solid #e2e8f0;">
              <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#64748b;margin-bottom:4px;">Company</div>
              <div style="font-size:14px;font-weight:700;color:#0f172a;">${esc(companyName)}</div>
              <div style="font-size:12.5px;color:#475569;margin-top:2px;">${esc(roleLabel)}</div>
            </td>
          </tr>
          <tr>
            <td colspan="2" style="padding:10px 16px;font-size:12px;color:#64748b;">
              Submitted on <strong style="color:#334155;">${esc(sentAt)}</strong>
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:16px 26px 22px;">
        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;margin-bottom:6px;">Subject</div>
        <div style="font-size:18px;font-weight:700;color:#0f172a;margin-bottom:16px;line-height:1.35;">${esc(subject)}</div>

        <div style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#64748b;margin-bottom:6px;">Message</div>
        <div style="padding:16px 18px;background:#f8fafc;border-left:4px solid #2563eb;border-radius:8px;font-size:14px;line-height:1.65;color:#1e293b;">
          ${esc(message).replace(/\r?\n/g, '<br>')}
        </div>

        <div style="margin-top:22px;">
          <a href="${replyHref}" style="display:inline-block;padding:11px 20px;background:#2563eb;color:#ffffff;font-size:13.5px;font-weight:700;text-decoration:none;border-radius:8px;">
            Reply to ${esc(adminName)} →
          </a>
        </div>
      </td>
    </tr>
    <tr>
      <td style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11.5px;color:#64748b;">
        Sent from <strong>${esc(contact.brandName)} HRM Portal</strong>. Simply reply to this email to respond directly to ${esc(user.email)}.
      </td>
    </tr>
  </table>
</body>
</html>`;

  const fromName = `${adminName} · ${companyName}`;
  const senderCompanyId = user.companyId || contact.companyId;
  const outcome = await sendCompanyEmail(rt, senderCompanyId, {
    to: [contact.supportEmail],
    subject: fullSubject,
    text,
    html,
    fromName,
    replyTo: user.email,
  });

  if (outcome.accepted > 0) {
    return NextResponse.json({ ok: true, emailed: true, sentTo: contact.supportEmail });
  }

  return NextResponse.json({
    ok: true,
    emailed: false,
    supportEmail: contact.supportEmail,
    notice: `Your company has not connected an SMTP password for ${user.email} in Companies → System Settings → Email Sender. Click "Open in Gmail" to send directly from your own Gmail.`,
  });
}
