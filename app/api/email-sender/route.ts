import { NextResponse } from 'next/server';
import { SMTP_PRESETS, decryptSecret, describeSender, encryptSecret, getSender, platformProvider, sendCompanyEmail } from '@/app/lib/email/sender';
import { smtpVerify } from '@/app/lib/email/smtp';
import { EMAIL_RE } from '@/app/lib/reports/eod';
import { companyAllowed, eodRuntime as rt, requireReportAdmin } from '@/app/lib/reports/eod-auth';

const HOST_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/i;

/** GET /api/email-sender?companyId=1 — how this company sends email (password is never returned). */
export async function GET(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  const companyId = Number(new URL(request.url).searchParams.get('companyId'));
  if (!companyAllowed(g.auth, companyId)) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  const sender = await getSender(rt.DB, companyId);
  return NextResponse.json({
    sender,
    status: describeSender(rt, sender),
    platform: { provider: platformProvider(rt), fromEmail: rt.COMMUNICATION_SENDER_EMAIL || null },
    presets: SMTP_PRESETS,
  });
}

/**
 * PUT /api/email-sender — save sender settings.
 * { companyId, senderName, replyTo, smtpEnabled, smtpPreset, smtpHost, smtpPort, smtpSecurity, smtpUser, smtpFrom, smtpPassword?,
 *   alsoCompanyIds?: number[] }
 * When "use my own email" is on, the login is tested BEFORE saving, so a broken account is never saved as active.
 * alsoCompanyIds: copy exactly the same sender (including the password) to these companies too, in one go.
 */
export async function PUT(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const companyId = Number(b.companyId);
  if (!companyAllowed(g.auth, companyId)) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  const alsoIds = Array.from(new Set((Array.isArray(b.alsoCompanyIds) ? b.alsoCompanyIds : [])
    .map(Number).filter(id => Number.isInteger(id) && id > 0 && id !== companyId)));
  const denied = alsoIds.filter(id => !companyAllowed(g.auth, id));
  if (denied.length) return NextResponse.json({ error: 'You can only change companies you manage.' }, { status: 403 });

  const senderName = String(b.senderName ?? '').replace(/[\r\n<>"]/g, '').trim().slice(0, 80);
  const replyTo = String(b.replyTo ?? '').trim().toLowerCase();
  const smtpEnabled = Boolean(b.smtpEnabled);
  const preset = SMTP_PRESETS[String(b.smtpPreset)] ? String(b.smtpPreset) : 'custom';
  const p = SMTP_PRESETS[preset];
  const smtpHost = (preset === 'custom' ? String(b.smtpHost ?? '') : p.host).trim().toLowerCase();
  const smtpPort = preset === 'custom' ? Number(b.smtpPort) : p.port;
  const smtpSecurity: 'ssl' | 'starttls' = preset === 'custom' ? (b.smtpSecurity === 'starttls' ? 'starttls' : 'ssl') : p.security;
  const smtpUser = String(b.smtpUser ?? '').trim();
  const smtpFrom = String(b.smtpFrom ?? '').trim().toLowerCase() || smtpUser.toLowerCase();
  const newPassword = String(b.smtpPassword ?? '').replace(/\s+/g, '');
  const inventoryAdminCopy = Boolean(b.inventoryAdminCopy);
  const inventoryAdminEmail = String(b.inventoryAdminEmail ?? '').trim().toLowerCase();

  const fields: Record<string, string> = {};
  if (replyTo && !EMAIL_RE.test(replyTo)) fields.replyTo = 'Enter a valid email address.';
  if (inventoryAdminCopy && !EMAIL_RE.test(inventoryAdminEmail)) {
    fields.inventoryAdminEmail = 'Enter the admin address that should receive inventory email copies.';
  }
  const current = await getSender(rt.DB, companyId);

  if (smtpEnabled) {
    if (!EMAIL_RE.test(smtpUser) && preset !== 'custom') fields.smtpUser = 'Enter the full email address of the account.';
    if (!smtpUser) fields.smtpUser = 'Enter the account login (usually your email address).';
    if (!EMAIL_RE.test(smtpFrom)) fields.smtpFrom = 'Enter the address emails should come from.';
    if (!HOST_RE.test(smtpHost)) fields.smtpHost = 'Enter the mail server, e.g. mail.yourcompany.com.';
    if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535 || smtpPort === 25) fields.smtpPort = 'Use port 465 (SSL) or 587 (STARTTLS). Port 25 is blocked.';
    if (!newPassword && !current.hasPassword) fields.smtpPassword = 'Paste the app password.';
  }
  if (Object.keys(fields).length) return NextResponse.json({ error: 'Please correct the highlighted fields.', fields }, { status: 400 });

  let passEnc: string | null = null;
  let savedEnc: string | null = null; // the main company's stored (encrypted) password, copied to the other companies
  let verifiedAt: number | null = current.smtpVerifiedAt;
  if (smtpEnabled) {
    let password = newPassword;
    if (!password) {
      const row = await rt.DB.prepare('SELECT smtp_pass_enc FROM company_email_settings WHERE company_id = ?').bind(companyId).first<{ smtp_pass_enc: string }>();
      savedEnc = row?.smtp_pass_enc ? String(row.smtp_pass_enc) : null;
      try {
        password = await decryptSecret(rt, String(row?.smtp_pass_enc || ''));
      } catch (e) {
        return NextResponse.json({ error: (e as Error).message, fields: { smtpPassword: 'Please enter the app password again.' } }, { status: 400 });
      }
    }
    try {
      await smtpVerify({ host: smtpHost, port: smtpPort, security: smtpSecurity, user: smtpUser, pass: password });
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message, fields: { smtpPassword: 'Login failed — see the message above.' } }, { status: 400 });
    }
    verifiedAt = Date.now();
    if (newPassword) {
      try {
        passEnc = await encryptSecret(rt, newPassword);
      } catch (e) {
        return NextResponse.json({ error: (e as Error).message }, { status: 503 });
      }
    }
  }

  const upsert = (targetId: number, enc: string | null) => rt.DB.prepare(
    `INSERT INTO company_email_settings
       (company_id, sender_name, reply_to, smtp_enabled, smtp_preset, smtp_host, smtp_port, smtp_security, smtp_user, smtp_from,
        smtp_pass_enc, smtp_verified_at, smtp_last_error, updated_by, updated_at,
        inventory_admin_copy, inventory_admin_email)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
     ON CONFLICT(company_id) DO UPDATE SET
       sender_name = excluded.sender_name, reply_to = excluded.reply_to, smtp_enabled = excluded.smtp_enabled,
       smtp_preset = excluded.smtp_preset, smtp_host = excluded.smtp_host, smtp_port = excluded.smtp_port,
       smtp_security = excluded.smtp_security, smtp_user = excluded.smtp_user, smtp_from = excluded.smtp_from,
       smtp_pass_enc = COALESCE(excluded.smtp_pass_enc, company_email_settings.smtp_pass_enc),
       smtp_verified_at = excluded.smtp_verified_at, smtp_last_error = NULL,
       updated_by = excluded.updated_by, updated_at = excluded.updated_at,
       inventory_admin_copy = excluded.inventory_admin_copy,
       inventory_admin_email = excluded.inventory_admin_email`,
  ).bind(
    targetId, senderName || null, replyTo || null, smtpEnabled ? 1 : 0, preset, smtpHost || null, smtpPort || null, smtpSecurity,
    smtpUser || null, smtpFrom || null, enc, verifiedAt, g.auth.user.email, Date.now(),
    inventoryAdminCopy ? 1 : 0, inventoryAdminCopy ? inventoryAdminEmail : null,
  );

  // Main company + every extra company, saved together (all or nothing).
  const copyEnc = passEnc ?? savedEnc;
  await rt.DB.batch([upsert(companyId, passEnc), ...alsoIds.map(id => upsert(id, copyEnc))]);

  const names = alsoIds.length
    ? ((await rt.DB.prepare('SELECT name FROM companies WHERE id IN (SELECT value FROM json_each(?)) ORDER BY name')
      .bind(JSON.stringify([companyId, ...alsoIds])).all<{ name: string }>()).results ?? []).map(r => r.name)
    : [];
  return NextResponse.json({ success: true, verified: smtpEnabled, companies: names, savedCount: 1 + alsoIds.length });
}

/** POST /api/email-sender { companyId, to } — sends a short test email using the saved settings. */
export async function POST(request: Request) {
  const g = await requireReportAdmin(request);
  if ('response' in g) return g.response;
  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const companyId = Number(b.companyId);
  if (!companyAllowed(g.auth, companyId)) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  const to = String(b.to || g.auth.user.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(to)) return NextResponse.json({ error: 'Enter a valid email address for the test.' }, { status: 400 });

  const company = await rt.DB.prepare('SELECT name FROM companies WHERE id = ?').bind(companyId).first<{ name: string }>();
  const result = await sendCompanyEmail(rt, companyId, {
    to: [to],
    subject: `Test email from ${company?.name || 'HRM'}`,
    text: `This is a test from the HRM email settings. If you can read this, ${company?.name || 'your company'} can send emails.`,
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b"><p><b>It works!</b></p><p>This is a test from the HRM email settings. ${company?.name ? `<b>${company.name.replace(/[<>&]/g, '')}</b>` : 'Your company'} can now send emails.</p></div>`,
  });
  return NextResponse.json(result, { status: result.status === 'sent' ? 200 : 502 });
}
