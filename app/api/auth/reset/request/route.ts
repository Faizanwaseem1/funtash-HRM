import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { users, passwordResets } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { sendCompanyEmail, type PlatformEmailEnv } from '@/app/lib/email/sender';

export async function POST(req: NextRequest) {
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const email = (body.email || '').trim().toLowerCase();

  const genericOk = NextResponse.json({
    ok: true,
    message: 'If that email is registered, a 6-digit code has been sent.',
  });

  if (!email) return genericOk;

  const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = userRows[0];
  if (!user || !user.isActive) return genericOk;

  const rand = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  const code = String(rand).padStart(6, '0');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  const codeHash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');

  await db.insert(passwordResets).values({
    userId: user.id,
    codeHash,
    attempts: 0,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
    createdAt: new Date(),
  });

  const subject = 'Your HRM password reset code';
  const text = `Your password reset code is: ${code}\n\nThis code expires in 15 minutes. If you did not request this, ignore this email.`;
  const html = `<p>Your password reset code is: <strong style="font-size:18px;letter-spacing:2px">${code}</strong></p><p>This code expires in 15 minutes. If you did not request this, you can safely ignore this email.</p>`;

  const relayUrl = process.env.SMTP_RELAY_URL;
  if (relayUrl) {
    try {
      await fetch(relayUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: email, subject, text }),
      });
    } catch {}
  } else if (user.companyId != null) {
    try {
      const env = getRuntimeEnv() as unknown as PlatformEmailEnv;
      await sendCompanyEmail(env, user.companyId, { to: [email], subject, html, text });
    } catch {}
  }

  return genericOk;
}