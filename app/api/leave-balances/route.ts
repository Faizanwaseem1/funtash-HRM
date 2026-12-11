import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { employees, leaveBalances, leaveTypes } from '@/db/schema';
import { and, eq, inArray } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { calculateEntitlement, effectiveScope } from '@/app/lib/leave/helpers';

export async function GET(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['employee', 'company_admin', 'super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const year = Number(url.searchParams.get('year') ?? new Date().getFullYear());
  if (!Number.isInteger(year) || year < 2000 || year > 2200) return NextResponse.json({ error: 'Invalid year' }, { status: 400 });
  const employeeParam = url.searchParams.get('employeeId');
  const companyParam = url.searchParams.get('companyId');
  const employeeId = employeeParam == null ? null : Number(employeeParam);
  const companyId = companyParam == null ? null : Number(companyParam);
  if (employeeParam != null && (!Number.isInteger(employeeId) || employeeId! <= 0)) return NextResponse.json({ error: 'Invalid employeeId' }, { status: 400 });
  if (companyParam != null && (!Number.isInteger(companyId) || companyId! <= 0)) return NextResponse.json({ error: 'Invalid companyId' }, { status: 400 });

  const user = guard.ctx.user;
  const scope = effectiveScope(user, companyId);
  const db = getDb();
  if (scope.role === 'company_admin' && scope.companyId == null) {
    return NextResponse.json({ error: 'Company scope is not configured' }, { status: 403 });
  }
  if (user.role === 'employee' && employeeId != null && employeeId !== user.employeeId) {
    return NextResponse.json({ error: 'Employee ownership violation' }, { status: 403 });
  }

  const employeeConditions = [];
  if (scope.role === 'employee') {
    if (scope.employeeId == null) return NextResponse.json({ balances: [] });
    employeeConditions.push(eq(employees.id, scope.employeeId));
  } else if (employeeId != null) {
    employeeConditions.push(eq(employees.id, employeeId));
  }
  if (scope.companyId != null) employeeConditions.push(eq(employees.companyId, scope.companyId));

  const employeeRows = await db.select({ id: employees.id, companyId: employees.companyId, joinedAt: employees.joinedAt })
    .from(employees).where(employeeConditions.length ? and(...employeeConditions) : undefined);
  if (!employeeRows.length) {
    if (employeeId != null && user.role !== 'super_admin') return NextResponse.json({ error: 'Employee is outside your company' }, { status: 403 });
    return NextResponse.json({ balances: [] });
  }

  const companyIds = Array.from(new Set(employeeRows.map(e => e.companyId)));
  const types = await db.select().from(leaveTypes).where(inArray(leaveTypes.companyId, companyIds));
  const typeByCompany = new Map<number, typeof types>();
  for (const type of types) {
    if (!type.active) continue;
    const list = typeByCompany.get(type.companyId) ?? [];
    list.push(type);
    typeByCompany.set(type.companyId, list);
  }
  const stored = await db.select().from(leaveBalances)
    .where(and(eq(leaveBalances.year, year), inArray(leaveBalances.employeeId, employeeRows.map(e => e.id))));
  const balanceByKey = new Map(stored.map(row => [`${row.employeeId}:${row.leaveTypeId}`, row]));
  const previous = year > 2000
    ? await db.select().from(leaveBalances)
      .where(and(eq(leaveBalances.year, year - 1), inArray(leaveBalances.employeeId, employeeRows.map(e => e.id))))
    : [];
  const previousByKey = new Map(previous.map(row => [`${row.employeeId}:${row.leaveTypeId}`, row]));

  const balances = employeeRows.flatMap(employee => (typeByCompany.get(employee.companyId) ?? []).map(type => {
    const row = balanceByKey.get(`${employee.id}:${type.id}`);
    const previousBalance = previousByKey.get(`${employee.id}:${type.id}`);
    const previousRemaining = previousBalance
      ? previousBalance.entitled - previousBalance.used - previousBalance.pending
      : 0;
    const entitled = row?.entitled ?? calculateEntitlement(type, year, employee.joinedAt, previousRemaining);
    const used = row?.used ?? 0;
    const pending = row?.pending ?? 0;
    return {
      id: row?.id ?? null,
      employeeId: employee.id,
      leaveTypeId: type.id,
      year,
      entitled,
      used,
      pending,
      typeName: type.name,
      typeCode: type.code,
      isPaid: type.isPaid,
      annualQuota: type.annualQuota,
      remaining: entitled - used - pending,
    };
  }));

  return NextResponse.json({ balances });
}
