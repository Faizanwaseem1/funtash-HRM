/**
 * Minimal SMTP client for Cloudflare Workers (uses cloudflare:sockets).
 * Supports SSL (port 465) and STARTTLS (port 587) with AUTH LOGIN — what Gmail, Outlook,
 * Yahoo, Zoho and most hosting providers accept with an app password.
 */
import { connect } from 'cloudflare:sockets';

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

const TIMEOUT_MS = 20000;
const enc = new TextEncoder();

function b64(str: string) {
  const bytes = enc.encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function wrap76(s: string) {
  return s.replace(/.{1,76}/g, '$&\r\n');
}

function encodeHeader(value: string) {
  // eslint-disable-next-line no-control-regex
  return /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${b64(value)}?=`;
}

function cleanHeader(value: string) {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function address(name: string | undefined, email: string) {
  const n = cleanHeader(name || '');
  if (!n) return `<${email}>`;
  const safe = /^[\x20-\x7e]*$/.test(n) ? `"${n.replace(/["\\]/g, '')}"` : encodeHeader(n);
  return `${safe} <${email}>`;
}

export function buildMime(m: MailMessage) {
  const boundary = 'hrm-' + crypto.randomUUID();
  const domain = m.fromEmail.split('@')[1] || 'localhost';
  const headers = [
    `From: ${address(m.fromName, m.fromEmail)}`,
    `To: <${m.to}>`,
    ...(m.replyTo ? [`Reply-To: <${cleanHeader(m.replyTo)}>`] : []),
    `Subject: ${encodeHeader(cleanHeader(m.subject))}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const part = (type: string, body: string) =>
    `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(body))}`;
  return `${headers.join('\r\n')}\r\n\r\n${part('text/plain', m.text)}${part('text/html', m.html)}--${boundary}--\r\n`;
}

class Session {
  private socket: Socket;
  private reader!: ReadableStreamDefaultReader<Uint8Array>;
  private writer!: WritableStreamDefaultWriter<Uint8Array>;
  private buffer = '';
  private decoder = new TextDecoder();

  constructor(private cfg: SmtpConfig) {
    this.socket = connect({ hostname: cfg.host, port: cfg.port }, { secureTransport: cfg.security === 'ssl' ? 'on' : 'starttls', allowHalfOpen: false });
    this.attach();
  }

  private attach() {
    this.reader = this.socket.readable.getReader();
    this.writer = this.socket.writable.getWriter();
    this.buffer = '';
  }

  private async withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const t = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error(`Timed out waiting for ${what}`)), TIMEOUT_MS); });
    try {
      return await Promise.race([p, t]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Reads one (possibly multi-line) SMTP reply. */
  async read(): Promise<{ code: number; text: string }> {
    const lines: string[] = [];
    for (;;) {
      const idx = this.buffer.indexOf('\r\n');
      if (idx >= 0) {
        const line = this.buffer.slice(0, idx);
        this.buffer = this.buffer.slice(idx + 2);
        lines.push(line);
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) return { code: Number(line.slice(0, 3)), text: lines.join('\n') };
        continue;
      }
      const { value, done } = await this.withTimeout(this.reader.read(), 'mail server');
      if (done) throw new Error('Mail server closed the connection' + (lines.length ? `: ${lines.join(' ')}` : ''));
      this.buffer += this.decoder.decode(value, { stream: true });
    }
  }

  async write(data: string) {
    await this.withTimeout(this.writer.write(enc.encode(data)), 'sending data');
  }

  async cmd(line: string, expect: number[], label = line.split(' ')[0]) {
    await this.write(line + '\r\n');
    const res = await this.read();
    if (!expect.includes(res.code)) throw new SmtpError(`${label} rejected: ${res.text}`, res.code);
    return res;
  }

  async open() {
    const greet = await this.read();
    if (greet.code !== 220) throw new SmtpError(`Server greeting: ${greet.text}`, greet.code);
    await this.cmd('EHLO hrm.local', [250]);
    if (this.cfg.security === 'starttls') {
      await this.cmd('STARTTLS', [220]);
      this.reader.releaseLock();
      this.writer.releaseLock();
      this.socket = this.socket.startTls();
      this.attach();
      await this.cmd('EHLO hrm.local', [250]);
    }
    await this.cmd('AUTH LOGIN', [334]);
    await this.cmd(b64(this.cfg.user), [334], 'Username');
    await this.cmd(b64(this.cfg.pass), [235], 'Password');
  }

  async send(m: MailMessage) {
    await this.cmd(`MAIL FROM:<${m.fromEmail}>`, [250], 'Sender');
    await this.cmd(`RCPT TO:<${m.to}>`, [250, 251], 'Recipient');
    await this.cmd('DATA', [354]);
    const body = buildMime(m).replace(/\r\n\./g, '\r\n..');
    await this.write(body + '\r\n.\r\n');
    const res = await this.read();
    if (res.code !== 250) throw new SmtpError(`Message rejected: ${res.text}`, res.code);
  }

  async reset() {
    try { await this.cmd('RSET', [250]); } catch { /* ignore */ }
  }

  async close() {
    try { await this.write('QUIT\r\n'); } catch { /* ignore */ }
    try { await this.socket.close(); } catch { /* ignore */ }
  }
}

export class SmtpError extends Error {
  constructor(message: string, public code?: number) {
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
  if (/Timed out|connect|closed the connection|ENOTFOUND|getaddrinfo/i.test(msg)) {
    return 'Could not reach the mail server. Check the server name and port. ' + msg.slice(0, 160);
  }
  return msg.slice(0, 240);
}

/** Sends one message per recipient over a single connection; reports each result. */
export async function smtpSendEach(cfg: SmtpConfig, messages: MailMessage[]) {
  const results: { to: string; ok: boolean; error?: string }[] = [];
  const session = new Session(cfg);
  try {
    await session.open();
  } catch (e) {
    await session.close();
    const error = friendlySmtpError(e);
    return messages.map(m => ({ to: m.to, ok: false, error }));
  }
  for (const m of messages) {
    try {
      await session.send(m);
      results.push({ to: m.to, ok: true });
    } catch (e) {
      results.push({ to: m.to, ok: false, error: friendlySmtpError(e) });
      await session.reset();
    }
  }
  await session.close();
  return results;
}

/** Logs in and out without sending anything. Throws a friendly error if the account can't be used. */
export async function smtpVerify(cfg: SmtpConfig) {
  const session = new Session(cfg);
  try {
    await session.open();
  } catch (e) {
    throw new Error(friendlySmtpError(e));
  } finally {
    await session.close();
  }
}
