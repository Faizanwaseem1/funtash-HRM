import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { users, loginAttempts, employees, companies } from '@/db/schema';
import { eq, and, gte, sql } from 'drizzle-orm';
import { verifyPassword } from '@/app/lib/auth/password';
import { createSession, buildSessionCookie, buildCsrfCookie } from '@/app/lib/auth/session';
import { loadAccess } from '@/app/lib/auth/access';

const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

export async function POST(req: NextRequest) {
  const db = getDb();
  const body = (await req.json().catch(() => ({}))) as { email?: string; password?: string; rememberMe?: boolean };
  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  const rememberMe = body.rememberMe !== false;
  const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for') || 'unknown';

  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
  }

  const windowStart = new Date(Date.now() - WINDOW_MS);
  const recent = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.email, email),
        eq(loginAttempts.ipAddress, ip),
        eq(loginAttempts.success, false),
        gte(loginAttempts.attemptedAt, windowStart)
      )
    );
  if ((recent[0]?.count ?? 0) >= MAX_ATTEMPTS) {
    return NextResponse.json({ error: 'Too many failed attempts. Try again in 15 minutes.' }, { status: 429 });
  }

  const userRows = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const user = userRows[0];

  const logAttempt = async (success: boolean) => {
    await db.insert(loginAttempts).values({ email, ipAddress: ip, success, attemptedAt: new Date() });
  };

  if (!user || !user.isActive) {
    await logAttempt(false);
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  }

  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await logAttempt(false);
    return NextResponse.json({ error: 'Account temporarily locked. Try again later.' }, { status: 423 });
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    await logAttempt(false);
    const failed = user.failedLoginCount + 1;
    const updates: Record<string, unknown> = { failedLoginCount: failed, updatedAt: new Date() };
    if (failed >= MAX_ATTEMPTS) updates.lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
    await db.update(users).set(updates).where(eq(users.id, user.id));
    return NextResponse.json({ error: 'Invalid email or password' }, { status: 401 });
  }

  await db
    .update(users)
    .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date(), updatedAt: new Date() })
    .where(eq(users.id, user.id));

  await logAttempt(true);

  const { token, csrf } = await createSession(user.id, req, { rememberMe });

  let employee: { fullName: string; employeeCode: string; department: string | null } | null = null;
  let employeeCompanyId: number | null = null;
  if (user.employeeId) {
    const empRows = await db
      .select({
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
        department: employees.department,
        companyId: employees.companyId,
      })
      .from(employees)
      .where(eq(employees.id, user.employeeId))
      .limit(1);
    const e = empRows[0];
    if (e) {
      employee = { fullName: e.fullName, employeeCode: e.employeeCode, department: e.department ?? null };
      employeeCompanyId = e.companyId;
    }
  }

  // Company comes from the login itself (Users & Access), falling back to the linked employee's company.
  let companyName: string | null = null;
  const companyId = user.companyId ?? employeeCompanyId;
  if (companyId) {
    const cRows = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId)).limit(1);
    companyName = cRows[0]?.name ?? null;
  }

  const access = await loadAccess({ id: user.id, role: user.role, companyId });
  const ttlSeconds = rememberMe ? 7 * 24 * 60 * 60 : null;
  const res = NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      companyId: user.companyId,
      employeeId: user.employeeId,
      mustChangePassword: user.mustChangePassword,
      displayName: user.displayName ?? null,
      designation: user.designation ?? null,
    },
    employee,
    companyName,
    access,
  });
  res.headers.append('Set-Cookie', buildSessionCookie(token, ttlSeconds, req));
  res.headers.append('Set-Cookie', buildCsrfCookie(csrf, ttlSeconds, req));
  return res;
}
