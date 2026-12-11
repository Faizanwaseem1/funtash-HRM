import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { checkPasswordStrength, hashPassword, verifyPassword } from '@/app/lib/auth/password';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/**
 * POST /api/auth/change-password { currentPassword, newPassword }
 * Any signed-in user changes their OWN password. Clears "must change password"
 * and signs the account out on every other device.
 */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const b = (await request.json().catch(() => ({}))) as { currentPassword?: unknown; newPassword?: unknown };
  const current = String(b.currentPassword ?? '');
  const next = String(b.newPassword ?? '');
  if (!current || !next) return NextResponse.json({ error: 'Enter your current and new password.' }, { status: 400 });
  if (current === next) return NextResponse.json({ error: 'The new password must be different from the current one.' }, { status: 400 });
  const strength = checkPasswordStrength(next);
  if (!strength.ok) return NextResponse.json({ error: strength.reason }, { status: 400 });

  const row = await runtime.DB.prepare('SELECT password_hash FROM users WHERE id = ?')
    .bind(auth.user.id).first<{ password_hash: string }>();
  if (!row || !(await verifyPassword(current, row.password_hash))) {
    return NextResponse.json({ error: 'Your current password is not correct.' }, { status: 400 });
  }

  const now = Date.now();
  await runtime.DB.batch([
    runtime.DB.prepare('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?')
      .bind(await hashPassword(next), now, auth.user.id),
    runtime.DB.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL')
      .bind(now, auth.user.id, auth.sessionId),
  ]);
  return NextResponse.json({ success: true });
}
