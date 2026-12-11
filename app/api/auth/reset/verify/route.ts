import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { users, passwordResets, userSessions } from '@/db/schema';
import { eq, and, isNull, desc } from 'drizzle-orm';
import { hashPassword, checkPasswordStrength } from '@/app/lib/auth/password';

const MAX_ATTEMPTS = 5;

export async function POST(req: NextRequest) {
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as { email?: string; code?: string; newPassword?: string };
  const email = (body.email || '').trim().toLowerCase();
  const code = (body.code || '').trim();
  const newPassword = body.newPassword || '';

  if (!email || !code || !newPassword) {
    return NextResponse.json({ error: 'All fields are required' }, { status: 400 });
  }

  const strength = checkPasswordStrength(newPassword);
  if (!strength.ok) {
    return NextResponse.json({ error: strength.reason }, { status: 400 });
  }

  const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = userRows[0];
  if (!user) return NextResponse.json({ error: 'Invalid code' }, { status: 400 });

  const resetRows = await db
    .select()
    .from(passwordResets)
    .where(and(eq(passwordResets.userId, user.id), isNull(passwordResets.consumedAt)))
    .orderBy(desc(passwordResets.id))
    .limit(1);
  const reset = resetRows[0];

  if (!reset) return NextResponse.json({ error: 'No active reset request. Request a new code.' }, { status: 400 });
  if (reset.expiresAt.getTime() < Date.now()) return NextResponse.json({ error: 'Code expired. Request a new one.' }, { status: 400 });
  if (reset.attempts >= MAX_ATTEMPTS) return NextResponse.json({ error: 'Too many attempts. Request a new code.' }, { status: 429 });

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  const codeHash = Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');

  if (codeHash !== reset.codeHash) {
    await db.update(passwordResets).set({ attempts: reset.attempts + 1 }).where(eq(passwordResets.id, reset.id));
    return NextResponse.json({ error: 'Invalid code' }, { status: 400 });
  }

  const newHash = await hashPassword(newPassword);
  const now = new Date();
  await db
    .update(users)
    .set({ passwordHash: newHash, mustChangePassword: false, failedLoginCount: 0, lockedUntil: null, updatedAt: now })
    .where(eq(users.id, user.id));

  await db.update(passwordResets).set({ consumedAt: now }).where(eq(passwordResets.id, reset.id));
  await db.update(userSessions).set({ revokedAt: now }).where(eq(userSessions.userId, user.id));

  return NextResponse.json({ ok: true, message: 'Password updated. Please sign in.' });
}