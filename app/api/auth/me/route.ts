import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { users, employees, companies } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { loadAccess } from '@/app/lib/auth/access';

export async function GET(req: NextRequest) {
  const guard = await requireAuth(req, { skipCsrf: true });
  if (!guard.ok) return guard.response;

  const db = getDb();
  const userRows = await db.select().from(users).where(eq(users.id, guard.ctx.user.id)).limit(1);
  const user = userRows[0];
  if (!user) return NextResponse.json({ error: 'User not found' }, { status: 404 });

  let employee: { id: number; fullName: string; employeeCode: string; department: string | null; companyId: number } | null = null;
  if (user.employeeId) {
    const empRows = await db
      .select({
        id: employees.id,
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
        department: employees.department,
        companyId: employees.companyId,
      })
      .from(employees)
      .where(eq(employees.id, user.employeeId))
      .limit(1);
    employee = empRows[0] ?? null;
  }

  let companyName: string | null = null;
  const companyId = user.companyId ?? employee?.companyId ?? null;
  if (companyId) {
    const cRows = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId)).limit(1);
    companyName = cRows[0]?.name ?? null;
  }

  const access = await loadAccess({ id: user.id, role: user.role, companyId });
  return NextResponse.json({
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
    // Pages this login may open in the admin panel (Users & Access → Roles) intersected with active paid plan.
    access,
  });
}
