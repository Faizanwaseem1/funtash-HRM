import { NextRequest, NextResponse } from 'next/server';
import { parseCookies, verifySession, revokeSession, buildLogoutCookies, SESSION_COOKIE } from '@/app/lib/auth/session';

export async function POST(req: NextRequest) {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    const session = await verifySession(token);
    if (session) await revokeSession(session.id);
  }
  const res = NextResponse.json({ ok: true });
  for (const c of buildLogoutCookies(req)) res.headers.append('Set-Cookie', c);
  return res;
}