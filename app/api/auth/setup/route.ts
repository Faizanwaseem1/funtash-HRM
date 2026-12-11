import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { users, companies } from '@/db/schema';
import { eq, sql } from 'drizzle-orm';
import { hashPassword, checkPasswordStrength } from '@/app/lib/auth/password';

export async function POST(req: NextRequest) {
  const db = getDb();
  const expected = process.env.SETUP_TOKEN;
  if (!expected) {
    return NextResponse.json({ error: 'Setup is disabled (SETUP_TOKEN not configured)' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    token?: string;
    email?: string;
    password?: string;
    role?: 'super_admin' | 'company_admin';
    companyName?: string;
  };

  if (!body.token || body.token !== expected) {
    return NextResponse.json({ error: 'Invalid setup token' }, { status: 403 });
  }

  const existing = await db.select({ count: sql<number>`COUNT(*)` }).from(users);
  if ((existing[0]?.count ?? 0) > 0) {
    return NextResponse.json({ error: 'Setup already completed. Refusing to run again.' }, { status: 409 });
  }

  const email = (body.email || '').trim().toLowerCase();
  const password = body.password || '';
  const role = body.role === 'company_admin' ? 'company_admin' : 'super_admin';

  if (!email || !email.includes('@')) {
    return NextResponse.json({ error: 'Valid email required' }, { status: 400 });
  }
  const strength = checkPasswordStrength(password);
  if (!strength.ok) {
    return NextResponse.json({ error: strength.reason }, { status: 400 });
  }

  let companyId: number | null = null;
  if (role === 'company_admin') {
    if (!body.companyName) {
      return NextResponse.json({ error: 'companyName required for company_admin role' }, { status: 400 });
    }
    const c = await db.select({ id: companies.id }).from(companies).where(eq(companies.name, body.companyName)).limit(1);
    if (!c[0]) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }
    companyId = c[0].id;
  }

  const hash = await hashPassword(password);
  const now = new Date();
  await db.insert(users).values({
    email,
    passwordHash: hash,
    role,
    companyId,
    employeeId: null,
    isActive: true,
    mustChangePassword: false,
    createdAt: now,
    updatedAt: now,
  });

  return NextResponse.json({
    ok: true,
    message: 'Admin user created. You can now log in and delete SETUP_TOKEN from your environment.',
    email,
    role,
  });
}