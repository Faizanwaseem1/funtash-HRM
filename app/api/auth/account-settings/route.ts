import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { checkPasswordStrength, hashPassword, verifyPassword } from '@/app/lib/auth/password';
import { EMAIL_RE } from '@/app/lib/auth/users-admin';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

/**
 * POST /api/auth/account-settings
 * Allows a signed-in user (such as a Company Admin) to update their own email
 * and/or password after verifying their current password.
 */
export async function POST(request: Request) {
  const guard = await requireAuth(request);
  if (!guard.ok) return guard.response;

  const body = (await request.json().catch(() => ({}))) as {
    currentPassword?: unknown;
    newEmail?: unknown;
    newPassword?: unknown;
  };

  const currentPassword = String(body.currentPassword ?? '');
  const rawEmail = body.newEmail !== undefined ? String(body.newEmail).trim().toLowerCase() : '';
  const newPassword = body.newPassword !== undefined ? String(body.newPassword) : '';

  if (!currentPassword) {
    return NextResponse.json({ error: 'Current password is required to save changes.' }, { status: 400 });
  }

  const row = await db()
    .prepare('SELECT id, email, password_hash FROM users WHERE id = ?')
    .bind(guard.ctx.user.id)
    .first<{ id: number; email: string; password_hash: string }>();

  if (!row) {
    return NextResponse.json({ error: 'Account not found.' }, { status: 404 });
  }

  if (!(await verifyPassword(currentPassword, row.password_hash))) {
    return NextResponse.json({ error: 'Your current password is incorrect.' }, { status: 403 });
  }

  const currentEmail = String(row.email || '').trim().toLowerCase();
  const emailChanged = Boolean(rawEmail && rawEmail !== currentEmail);
  const passwordChanged = Boolean(newPassword);

  if (!emailChanged && !passwordChanged) {
    return NextResponse.json({ error: 'Enter a new email address or a new password to update.' }, { status: 400 });
  }

  if (emailChanged) {
    if (!EMAIL_RE.test(rawEmail)) {
      return NextResponse.json({ error: 'Please enter a valid email address.' }, { status: 400 });
    }
    const existing = await db()
      .prepare('SELECT id FROM users WHERE lower(email) = ? AND id <> ?')
      .bind(rawEmail, row.id)
      .first<{ id: number }>();
    if (existing) {
      return NextResponse.json({ error: 'An account with this email address already exists.' }, { status: 409 });
    }
  }

  if (passwordChanged) {
    if (newPassword === currentPassword) {
      return NextResponse.json({ error: 'The new password must be different from your current password.' }, { status: 400 });
    }
    const strength = checkPasswordStrength(newPassword);
    if (!strength.ok) {
      return NextResponse.json({ error: strength.reason || 'Password does not meet complexity requirements.' }, { status: 400 });
    }
  }

  const now = Date.now();
  const nextEmail = emailChanged ? rawEmail : row.email;

  if (passwordChanged) {
    const hashed = await hashPassword(newPassword);
    await db().batch([
      db()
        .prepare('UPDATE users SET email = ?, password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
        .bind(nextEmail, hashed, now, row.id),
      db()
        .prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL')
        .bind(now, row.id, guard.ctx.sessionId),
    ]);
  } else {
    await db()
      .prepare('UPDATE users SET email = ?, updated_at = ? WHERE id = ?')
      .bind(nextEmail, now, row.id)
      .run();
  }

  return NextResponse.json({
    ok: true,
    email: nextEmail,
    emailChanged,
    passwordChanged,
  });
}
