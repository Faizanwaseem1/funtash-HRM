import { getDb } from '@/db';
import { userSessions } from '@/db/schema';
import { eq, and, isNull } from 'drizzle-orm';

export const SESSION_COOKIE = 'hrm_session';
export const CSRF_COOKIE = 'hrm_csrf';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;    // 7 days absolute (Remember me)
const EPHEMERAL_TTL_MS = 12 * 60 * 60 * 1000;       // 12 hours when Remember me is unchecked
const IDLE_TTL_MS = 30 * 60 * 1000;                 // 30 min idle

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomToken(byteLen: number): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(byteLen)));
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createSession(userId: number, req: Request, opts?: { rememberMe?: boolean }) {
  const db = getDb();
  const token = randomToken(32);
  const csrf = randomToken(24);
  const tokenHash = await sha256Hex(token);
  const id = crypto.randomUUID();
  const now = Date.now();
  const ttlMs = opts?.rememberMe === false ? EPHEMERAL_TTL_MS : SESSION_TTL_MS;

  await db.insert(userSessions).values({
    id,
    userId,
    tokenHash,
    csrfToken: csrf,
    ipAddress: req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || null,
    userAgent: req.headers.get('user-agent') || null,
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    expiresAt: new Date(now + ttlMs),
  });

  return { sessionId: id, token, csrf };
}

export async function verifySession(token: string) {
  if (!token) return null;
  const db = getDb();
  const tokenHash = await sha256Hex(token);
  const rows = await db
    .select()
    .from(userSessions)
    .where(eq(userSessions.tokenHash, tokenHash))
    .limit(1);
  const s = rows[0];
  if (!s) return null;
  if (s.revokedAt) return null;
  const now = Date.now();
  if (s.expiresAt.getTime() < now) return null;
  if (now - s.lastSeenAt.getTime() > IDLE_TTL_MS) return null;
  return s;
}

export async function touchSession(sessionId: string) {
  const db = getDb();
  await db
    .update(userSessions)
    .set({ lastSeenAt: new Date() })
    .where(eq(userSessions.id, sessionId));
}

export async function revokeSession(sessionId: string) {
  const db = getDb();
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(eq(userSessions.id, sessionId));
}

export async function revokeAllUserSessions(userId: number) {
  const db = getDb();
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)));
}

/** Secure cookies break on plain http://localhost — omit Secure for local HTTP. */
function cookieSecureFlag(req?: Request): string[] {
  try {
    const url = req ? new URL(req.url) : null;
    if (url && (url.protocol === 'http:' || url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
      return [];
    }
  } catch { /* ignore */ }
  return ['Secure'];
}

export function buildSessionCookie(token: string, maxAgeSeconds: number | null, req?: Request): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    ...cookieSecureFlag(req),
    'SameSite=Lax',
  ];
  if (maxAgeSeconds != null) parts.push(`Max-Age=${maxAgeSeconds}`);
  return parts.join('; ');
}

export function buildCsrfCookie(csrf: string, maxAgeSeconds: number | null, req?: Request): string {
  // NOT HttpOnly — client JS must read this to send it back as a header
  const parts = [
    `${CSRF_COOKIE}=${csrf}`,
    'Path=/',
    ...cookieSecureFlag(req),
    'SameSite=Lax',
  ];
  if (maxAgeSeconds != null) parts.push(`Max-Age=${maxAgeSeconds}`);
  return parts.join('; ');
}

export function buildLogoutCookies(req?: Request): string[] {
  const secure = cookieSecureFlag(req);
  return [
    [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', ...secure, 'SameSite=Lax', 'Max-Age=0'].join('; '),
    [`${CSRF_COOKIE}=`, 'Path=/', ...secure, 'SameSite=Lax', 'Max-Age=0'].join('; '),
  ];
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.get('cookie') || '';
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k) out[k] = rest.join('=');
  }
  return out;
}