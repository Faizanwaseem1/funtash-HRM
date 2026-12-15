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
  const fullSubject = `${isPriority ? '[PRIORITY · Enterprise]' : `[HRM Support · ${planName}]`} ${subject}`;
  const text = [
    `Support Request from ${adminName} <${user.email}>`,
    `Company: ${companyName}`,
    `Plan: ${planName}`,
    ``,
    message,
  ].join('\n');

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
  <div style="padding:14px 20px;background:#0f172a;color:#ffffff;font-size:13px;font-weight:700">HRM Support Request · ${esc(planName)} Plan</div>
  <div style="padding:20px">
    <p style="margin:0 0 8px;font-size:13px;color:#475569"><strong>From:</strong> ${esc(adminName)} (${esc(user.email)})</p>
    <p style="margin:0 0 8px;font-size:13px;color:#475569"><strong>Company:</strong> ${esc(companyName)}</p>
    <p style="margin:0 0 14px;font-size:13px;color:#475569"><strong>Role:</strong> ${esc(user.role)}</p>
    <h2 style="margin:0 0 10px;font-size:16px">${esc(subject)}</h2>
    <div style="font-size:14px;line-height:1.6;color:#334155">${esc(message).replace(/\r?\n/g, '<br>')}</div>
  </div>
</div></body></html>`;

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
