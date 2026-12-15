import type { DbClient } from '@/db';
/**
 * Company email sender.
 *  - Default: the platform account (Resend / server SMTP) set up once by the HRM owner. Each company picks
 *    the display name and reply-to address, so emails look like they come from them and replies go to them.
 *  - Optional: "use my own email" — the company connects its own Gmail / Outlook / Yahoo / Zoho / other mailbox
 *    with an app password. Emails are then sent from that mailbox directly.
 */
import { MailMessage, SmtpConfig, friendlySmtpError, smtpSendEach } from './smtp';

export type PlatformEmailEnv = {
  DB: DbClient;
  RESEND_API_KEY?: string;
  COMMUNICATION_SENDER_NAME?: string;
  COMMUNICATION_SENDER_EMAIL?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  EMAIL_SECRET_KEY?: string;
  EOD_CRON_SECRET?: string;
  /** Local/dev only: redirect inventory allocate/return emails to this address. */
  INVENTORY_EMAIL_TEST_TO?: string;
};

export const SMTP_PRESETS: Record<string, { label: string; host: string; port: number; security: 'ssl' | 'starttls'; help: string }> = {
  gmail: {
    label: 'Gmail / Google Workspace',
    host: 'smtp.gmail.com', port: 465, security: 'ssl',
    help: 'Turn on 2-Step Verification, then create an app password at myaccount.google.com/apppasswords and paste the 16-letter code.',
  },
  outlook: {
    label: 'Outlook / Microsoft 365',
    host: 'smtp.office365.com', port: 587, security: 'starttls',
    help: 'Use an app password if your account has 2-step sign-in. Company Microsoft 365 accounts need "Authenticated SMTP" enabled by the IT admin.',
  },
  yahoo: {
    label: 'Yahoo Mail',
    host: 'smtp.mail.yahoo.com', port: 465, security: 'ssl',
    help: 'In Yahoo Account Security, choose "Generate app password" and paste it here.',
  },
  zoho: {
    label: 'Zoho Mail',
    host: 'smtp.zoho.com', port: 465, security: 'ssl',
    help: 'In Zoho Mail Security, create an application-specific password and paste it here.',
  },
  custom: {
    label: 'Other (company email / hosting)',
    host: '', port: 465, security: 'ssl',
    help: 'Ask whoever manages your company email for the SMTP server, port and security type.',
  },
};

export type SenderSettings = {
  companyId: number;
  senderName: string;
  replyTo: string;
  smtpEnabled: boolean;
  smtpPreset: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecurity: 'ssl' | 'starttls';
  smtpUser: string;
  smtpFrom: string;
  hasPassword: boolean;
  smtpVerifiedAt: number | null;
  smtpLastError: string | null;
  updatedBy: string | null;
  updatedAt: number | null;
  /** BCC/copy inventory allocate & return emails to this address (default off). */
  inventoryAdminCopy: boolean;
  inventoryAdminEmail: string;
};

/* ------------------------------------------------------------------ encryption */

async function key(env: PlatformEmailEnv) {
  const secret = env.EMAIL_SECRET_KEY || env.EOD_CRON_SECRET;
  if (!secret) throw new Error('The server has no encryption key (EMAIL_SECRET_KEY). Ask the HRM administrator to set it.');
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('hrm-company-smtp'), info: new TextEncoder().encode('v1') },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

const toB64 = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export async function encryptSecret(env: PlatformEmailEnv, plain: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), new TextEncoder().encode(plain));
  return `v1:${toB64(iv)}:${toB64(data)}`;
}

export async function decryptSecret(env: PlatformEmailEnv, stored: string) {
  const [v, iv, data] = stored.split(':');
  if (v !== 'v1' || !iv || !data) throw new Error('Stored password is unreadable. Please enter it again.');
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await key(env), fromB64(data));
    return new TextDecoder().decode(plain);
  } catch {
    throw new Error('Stored password can no longer be read (the server key changed). Please enter the app password again.');
  }
}

/* ------------------------------------------------------------------ settings */

export async function getSender(db: DbClient, companyId: number): Promise<SenderSettings> {
  let row: Record<string, unknown> | null = null;
  try {
    row = await db.prepare('SELECT * FROM company_email_settings WHERE company_id = ?').bind(companyId).first<Record<string, unknown>>();
  } catch {
    row = null; // table not migrated yet → defaults
  }
  const preset = String(row?.smtp_preset || 'gmail');
  return {
    companyId,
    senderName: String(row?.sender_name || ''),
    replyTo: String(row?.reply_to || ''),
    smtpEnabled: Boolean(Number(row?.smtp_enabled || 0)),
    smtpPreset: SMTP_PRESETS[preset] ? preset : 'custom',
    smtpHost: String(row?.smtp_host || SMTP_PRESETS[preset]?.host || ''),
    smtpPort: Number(row?.smtp_port || SMTP_PRESETS[preset]?.port || 465),
    smtpSecurity: row?.smtp_security === 'starttls' ? 'starttls' : 'ssl',
    smtpUser: String(row?.smtp_user || ''),
    smtpFrom: String(row?.smtp_from || ''),
    hasPassword: Boolean(row?.smtp_pass_enc),
    smtpVerifiedAt: row?.smtp_verified_at == null ? null : Number(row.smtp_verified_at),
    smtpLastError: row?.smtp_last_error ? String(row.smtp_last_error) : null,
    updatedBy: row?.updated_by ? String(row.updated_by) : null,
    updatedAt: row?.updated_at == null ? null : Number(row.updated_at),
    inventoryAdminCopy: Boolean(Number(row?.inventory_admin_copy || 0)),
    inventoryAdminEmail: String(row?.inventory_admin_email || ''),
  };
}

export function platformProvider(env: PlatformEmailEnv) {
  if (env.RESEND_API_KEY && env.COMMUNICATION_SENDER_EMAIL) return 'Resend';
  if (env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && env.COMMUNICATION_SENDER_EMAIL) return 'SMTP';
  return null;
}

/** How this company's emails will be sent right now, in words (for the settings badge). */
export function describeSender(env: PlatformEmailEnv, s: SenderSettings) {
  if (s.smtpEnabled && s.hasPassword && s.smtpUser) {
    return { ready: true, mode: 'own' as const, label: `Your own account (${s.smtpFrom || s.smtpUser})` };
  }
  const p = platformProvider(env);
  if (p) return { ready: true, mode: 'platform' as const, label: `HRM mail service (${p})` };
  return { ready: false, mode: 'none' as const, label: 'No email account connected' };
}

/* ------------------------------------------------------------------ sending */

export type SendOutcome = {
  status: 'sent' | 'partial' | 'failed' | 'not_configured';
  provider: string;
  accepted: number;
  failed: number;
  results: { to: string; ok: boolean; error?: string }[];
  message: string;
};

function summarize(provider: string, results: SendOutcome['results']): SendOutcome {
  const accepted = results.filter(r => r.ok).length;
  const failed = results.length - accepted;
  return {
    status: accepted && failed ? 'partial' : accepted ? 'sent' : 'failed',
    provider,
    accepted,
    failed,
    results,
    message: failed
      ? `${accepted} sent, ${failed} failed${results.find(r => !r.ok)?.error ? ` — ${results.find(r => !r.ok)!.error}` : ''}.`
      : `Sent via ${provider} to ${accepted} recipient(s).`,
  };
}

/**
 * Sends one email per recipient for a company, using its own account if connected,
 * otherwise the platform account with the company's display name and reply-to.
 * Pass `override` to test unsaved own-account settings.
 */
export async function sendCompanyEmail(
  env: PlatformEmailEnv,
  companyId: number,
  mail: { to: string[]; subject: string; html: string; text: string; fromName?: string; replyTo?: string },
  override?: { smtp: SmtpConfig; from: string; senderName: string; replyTo: string },
): Promise<SendOutcome> {
  const s = await getSender(env.DB, companyId);

  // 1) Company's own mailbox
  if (override || (s.smtpEnabled && s.hasPassword && s.smtpUser)) {
    let cfg: SmtpConfig;
    let from: string;
    try {
      if (override) {
        cfg = override.smtp;
        from = override.from;
      } else {
        const row = await env.DB.prepare('SELECT smtp_pass_enc FROM company_email_settings WHERE company_id = ?').bind(companyId).first<{ smtp_pass_enc: string }>();
        cfg = { host: s.smtpHost, port: s.smtpPort, security: s.smtpSecurity, user: s.smtpUser, pass: await decryptSecret(env, String(row?.smtp_pass_enc || '')) };
        from = s.smtpFrom || s.smtpUser;
      }
    } catch (e) {
      const error = (e as Error).message;
      return summarize('your own email', mail.to.map(to => ({ to, ok: false, error })));
    }
    const name = override?.senderName ?? mail.fromName ?? s.senderName;
    const replyTo = override?.replyTo ?? mail.replyTo ?? s.replyTo;
    const messages: MailMessage[] = mail.to.map(to => ({ fromEmail: from, fromName: name || undefined, replyTo: replyTo || null, to, subject: mail.subject, html: mail.html, text: mail.text }));
    let results: SendOutcome['results'];
    try {
      results = await smtpSendEach(cfg, messages);
    } catch (e) {
      const error = friendlySmtpError(e);
      results = mail.to.map(to => ({ to, ok: false, error }));
    }
    if (!override) {
      const firstError = results.find(r => !r.ok)?.error ?? null;
      await env.DB.prepare('UPDATE company_email_settings SET smtp_last_error = ?, smtp_verified_at = CASE WHEN ? THEN ? ELSE smtp_verified_at END WHERE company_id = ?')
        .bind(firstError, results.some(r => r.ok) ? 1 : 0, Date.now(), companyId).run().catch(() => {});
    }
    return summarize(`your own email (${from})`, results);
  }

  // 2) Platform account
  const provider = platformProvider(env);
  if (!provider) {
    return { status: 'not_configured', provider: 'none', accepted: 0, failed: 0, results: [], message: 'No email account connected. Connect your own email in Sender settings.' };
  }
  const fromName = mail.fromName || s.senderName || env.COMMUNICATION_SENDER_NAME || 'HRM';
  const fromEmail = String(env.COMMUNICATION_SENDER_EMAIL);
  const replyTo = mail.replyTo || s.replyTo || null;

  if (provider === 'SMTP') {
    const port = Number(env.SMTP_PORT || 465);
    const cfg: SmtpConfig = { host: String(env.SMTP_HOST), port, security: port === 465 ? 'ssl' : 'starttls', user: String(env.SMTP_USER), pass: String(env.SMTP_PASS) };
    const results = await smtpSendEach(cfg, mail.to.map(to => ({ fromEmail, fromName, replyTo, to, subject: mail.subject, html: mail.html, text: mail.text })));
    return summarize('HRM mail service', results);
  }

  const results: SendOutcome['results'] = [];
  for (const to of mail.to) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: `${fromName.replace(/[<>"]/g, '')} <${fromEmail}>`,
          to: [to],
          ...(replyTo ? { reply_to: replyTo } : {}),
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
        }),
      });
      results.push(res.ok ? { to, ok: true } : { to, ok: false, error: `Mail service HTTP ${res.status}: ${(await res.text()).slice(0, 180)}` });
    } catch (e) {
      results.push({ to, ok: false, error: 'Mail service not reachable: ' + String((e as Error)?.message || e).slice(0, 150) });
    }
  }
  return summarize('HRM mail service', results);
}
