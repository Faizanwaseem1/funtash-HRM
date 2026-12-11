import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { hashPassword } from '@/app/lib/auth/password';
import { EMAIL_RE, requireUserAdmin } from '@/app/lib/auth/users-admin';
import { sendLoginEmail } from '@/app/lib/auth/login-email';

// Same env as the email sender (DB + mail service settings).
const runtime = getRuntimeEnv() as unknown as Parameters<typeof sendLoginEmail>[0];

/** 12 characters, always with upper case, lower case and a digit (meets checkPasswordStrength). No look-alike characters. */
function tempPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ', lower = 'abcdefghijkmnpqrstuvwxyz', digit = '23456789';
  const all = upper + lower + digit;
  const rnd = crypto.getRandomValues(new Uint32Array(12));
  const chars = [upper[rnd[0] % upper.length], lower[rnd[1] % lower.length], digit[rnd[2] % digit.length]];
  for (let i = 3; i < 12; i++) chars.push(all[rnd[i] % all.length]);
  for (let i = chars.length - 1; i > 0; i--) { const j = rnd[i] % (i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

/**
 * GET /api/employees/send-logins?employeeId=12
 * Portal login status for one employee (shown in Edit Profile).
 */
export async function GET(request: Request) {
  const g = await requireUserAdmin(request);
  if (!g.ok) return g.response;
  const me = g.ctx.user;
  const id = Number(new URL(request.url).searchParams.get('employeeId'));
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'employeeId is required.' }, { status: 400 });
  const e = await runtime.DB.prepare('SELECT id, company_id FROM employees WHERE id = ?').bind(id).first<{ id: number; company_id: number }>();
  if (!e || (me.role !== 'super_admin' && Number(e.company_id) !== Number(me.companyId))) {
    return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  }
  const u = await runtime.DB.prepare(
    'SELECT email, role, is_active, must_change_password, last_login_at FROM users WHERE employee_id = ?',
  ).bind(id).first<{ email: string; role: string; is_active: number; must_change_password: number; last_login_at: number | null }>();
  return NextResponse.json({
    login: u ? {
      email: u.email,
      role: u.role,
      isActive: Boolean(Number(u.is_active)),
      mustChangePassword: Boolean(Number(u.must_change_password)),
      lastLoginAt: u.last_login_at == null ? null : Number(u.last_login_at),
    } : null,
  }, { headers: { 'cache-control': 'no-store' } });
}

type Result = { employeeId: number; name: string; email?: string; status: 'sent' | 'created_not_emailed' | 'skipped'; message: string; tempPassword?: string };

/**
 * POST /api/employees/send-logins { employeeIds: number[] }
 * For each employee (only employees that exist on the admin side, within the admin's company):
 *  - creates an Employee Portal login (or resets the existing one) with a random temporary password,
 *  - forces a password change on first sign-in,
 *  - emails the login link, email and temporary password.
 * If the email cannot be sent, the temporary password is returned so HR can share it directly.
 */
export async function POST(request: Request) {
  const g = await requireUserAdmin(request);
  if (!g.ok) return g.response;
  const me = g.ctx.user;
  const scope = me.role === 'super_admin' ? null : Number(me.companyId ?? -1);

  const b = (await request.json().catch(() => ({}))) as { employeeIds?: unknown };
  const ids = Array.from(new Set((Array.isArray(b.employeeIds) ? b.employeeIds : []).map(Number).filter(n => Number.isInteger(n) && n > 0))).slice(0, 300);
  if (!ids.length) return NextResponse.json({ error: 'Select at least one employee.' }, { status: 400 });

  const loginUrl = new URL(request.url).origin;
  const results: Result[] = [];

  for (const id of ids) {
    const e = await runtime.DB.prepare(
      `SELECT e.id, e.full_name, e.company_id, e.status, e.working_email, e.personal_email, e.business_email, c.name AS company
         FROM employees e LEFT JOIN companies c ON c.id = e.company_id WHERE e.id = ?`,
    ).bind(id).first<Record<string, unknown>>();
    if (!e || (scope !== null && Number(e.company_id) !== scope)) {
      results.push({ employeeId: id, name: '', status: 'skipped', message: 'Employee not found in your company.' });
      continue;
    }
    const name = String(e.full_name || 'Employee');
    if (String(e.status || 'active').toLowerCase() !== 'active') {
      results.push({ employeeId: id, name, status: 'skipped', message: 'Employee is inactive.' });
      continue;
    }
    const email = [e.working_email, e.personal_email, e.business_email]
      .map(v => String(v ?? '').trim().toLowerCase()).find(v => EMAIL_RE.test(v));
    if (!email) {
      results.push({ employeeId: id, name, status: 'skipped', message: 'No valid email on the employee profile. Add one and try again.' });
      continue;
    }

    const existing = await runtime.DB.prepare('SELECT id, role FROM users WHERE employee_id = ?').bind(id)
      .first<{ id: number; role: string }>();
    const emailOwner = await runtime.DB.prepare('SELECT id, employee_id FROM users WHERE email = ?').bind(email)
      .first<{ id: number; employee_id: number | null }>();
    if (emailOwner && Number(emailOwner.employee_id) !== id) {
      results.push({ employeeId: id, name, email, status: 'skipped', message: `${email} is already used by another login.` });
      continue;
    }
    if (existing && existing.role !== 'employee') {
      results.push({ employeeId: id, name, email, status: 'skipped', message: 'This person has an admin login. Manage it on Users & Access.' });
      continue;
    }

    const password = tempPassword();
    const hash = await hashPassword(password);
    const now = Date.now();
    if (existing) {
      await runtime.DB.batch([
        runtime.DB.prepare(
          `UPDATE users SET email = ?, password_hash = ?, company_id = ?, is_active = 1, must_change_password = 1,
                  failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
        ).bind(email, hash, e.company_id, now, existing.id),
        runtime.DB.prepare('UPDATE user_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').bind(now, existing.id),
      ]);
    } else {
      await runtime.DB.prepare(
        `INSERT INTO users (email, employee_id, password_hash, role, company_id, is_active, must_change_password, failed_login_count, created_at, updated_at)
         VALUES (?, ?, ?, 'employee', ?, 1, 1, 0, ?, ?)`,
      ).bind(email, id, hash, e.company_id, now, now).run();
    }

    const sent = await sendLoginEmail(runtime, {
      companyId: Number(e.company_id), company: String(e.company || ''), to: email, name, password, loginUrl,
    }).catch(err => ({ sent: false, error: String((err as Error)?.message || err) }));

    results.push(sent.sent
      ? { employeeId: id, name, email, status: 'sent', message: 'Login emailed.' }
      : { employeeId: id, name, email, status: 'created_not_emailed', message: `Login ready, but the email failed: ${sent.error || 'unknown error'}. Share the temporary password yourself.`, tempPassword: password });
  }

  const count = (s: Result['status']) => results.filter(r => r.status === s).length;
  return NextResponse.json({ results, sent: count('sent'), notEmailed: count('created_not_emailed'), skipped: count('skipped') });
}
