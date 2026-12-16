import nodemailer from 'nodemailer';

export type SmtpConfig = {
  host: string;
  port: number;
  security: 'ssl' | 'starttls';
  user: string;
  pass: string;
};

export type MailMessage = {
  fromEmail: string;
  fromName?: string;
  replyTo?: string | null;
  to: string;
  subject: string;
  html: string;
  text: string;
};

export class SmtpError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

/** Turns raw SMTP errors into something an HR person can act on. */
export function friendlySmtpError(e: unknown) {
  const msg = String((e as Error)?.message || e);
  if (/535|534|Username and Password not accepted|authentication failed|AUTH/i.test(msg)) {
    return 'Login rejected by the mail server. Check the email address, the password and the SMTP server name (Gmail, Outlook and Yahoo need an app password; company/hosting mailboxes use the normal mailbox password). ' + msg.slice(0, 160);
  }
  if (/SmtpClientAuthentication is disabled|5\.7\.139|basic authentication is disabled/i.test(msg)) {
    return 'Your Microsoft 365 admin has switched off SMTP sign-in for this mailbox. Ask them to enable "Authenticated SMTP", or use Gmail. ' + msg.slice(0, 120);
  }
  if (/Timed out|connect|closed the connection|ENOTFOUND|getaddrinfo|ECONNREFUSED/i.test(msg)) {
    return 'Could not reach the mail server. Check the server name and port. ' + msg.slice(0, 160);
  }
  return msg.slice(0, 240);
}

function createTransporter(cfg: SmtpConfig, pooled = false) {
  const base = {
    host: cfg.host,
    port: cfg.port,
    secure: cfg.security === 'ssl',
    requireTLS: cfg.security === 'starttls',
    auth: { user: cfg.user, pass: cfg.pass },
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 20000,
  };
  return pooled
    ? nodemailer.createTransport({ ...base, pool: true, maxConnections: 5, maxMessages: 100 })
    : nodemailer.createTransport(base);
}

/** Sends messages concurrently over a pooled SMTP connection; reports each result. */
export async function smtpSendEach(cfg: SmtpConfig, messages: MailMessage[]) {
  if (!messages.length) return [];
  const transporter = createTransporter(cfg, true);
  const results: { to: string; ok: boolean; error?: string }[] = new Array(messages.length);
  const CONCURRENCY = 5;
  for (let i = 0; i < messages.length; i += CONCURRENCY) {
    const chunk = messages.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (m, idx) => {
        try {
          await transporter.sendMail({
            from: m.fromName ? `"${m.fromName.replace(/["\\]/g, '')}" <${m.fromEmail}>` : m.fromEmail,
            to: m.to,
            replyTo: m.replyTo || undefined,
            subject: m.subject,
            text: m.text,
            html: m.html,
          });
          results[i + idx] = { to: m.to, ok: true };
        } catch (e) {
          results[i + idx] = { to: m.to, ok: false, error: friendlySmtpError(e) };
        }
      }),
    );
  }
  transporter.close();
  return results;
}

/** Logs in and out without sending anything. Throws a friendly error if the account can't be used. */
export async function smtpVerify(cfg: SmtpConfig) {
  const transporter = createTransporter(cfg);
  try {
    await transporter.verify();
  } catch (e) {
    throw new Error(friendlySmtpError(e));
  } finally {
    transporter.close();
  }
}
