import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { users } from '@/db/schema';
import { and, eq, or } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { effectiveScope } from '@/app/lib/leave/helpers';

export async function GET(req: NextRequest) {
  const guard = await requireAuth(req, { skipCsrf: true, roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const requested = url.searchParams.get('companyId');
  const scope = effectiveScope(guard.ctx.user, requested ? Number(requested) : null);
  if (scope.companyId == null) return NextResponse.json({ users: [] });

  const db = getDb();
  const rows = await db
    .select({ id: users.id, email: users.email, role: users.role, companyId: users.companyId })
    .from(users)
    .where(
      and(
        eq(users.isActive, true),
        or(
          eq(users.role, 'super_admin'),
          and(eq(users.role, 'company_admin'), eq(users.companyId, scope.companyId)),
        ),
      ),
    );

  return NextResponse.json({ users: rows });
}
