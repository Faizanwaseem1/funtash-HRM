import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { designations, employees, companies } from '@/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

export const dynamic = 'force-dynamic';

/** Company the signed-in user is limited to (null = super admin, all companies). */
async function companyScope(auth: { user: { role: string }; scope: number | null; employeeScope: number | null }) {
  if (auth.user.role === 'super_admin') return null;
  if (auth.scope !== null) return auth.scope;
  if (auth.employeeScope !== null) {
    const db = getDb();
    const r = await db.select({ c: employees.companyId }).from(employees).where(eq(employees.id, auth.employeeScope)).limit(1);
    return r[0]?.c ?? -1;
  }
  return -1;
}

/** GET /api/designations — signed-in users; company admins and employees see only their company. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  try {
    const db = getDb();
    const scope = await companyScope(auth);

    const rows = await db
      .select({
        id: designations.id,
        name: designations.name,
        department: designations.department,
        category: designations.category,
        isActive: designations.isActive,
        companyId: designations.companyId,
        companyName: companies.name,
      })
      .from(designations)
      .leftJoin(companies, eq(companies.id, designations.companyId))
      .where(scope === null ? undefined : eq(designations.companyId, scope))
      .orderBy(companies.name, designations.department, designations.name);

    const counts = await db
      .select({ designationId: employees.designationId, count: sql<number>`count(*)` })
      .from(employees)
      .where(scope === null
        ? sql`${employees.designationId} is not null`
        : and(sql`${employees.designationId} is not null`, eq(employees.companyId, scope)))
      .groupBy(employees.designationId);
    const countMap = new Map(counts.map(c => [c.designationId, c.count]));

    return NextResponse.json({
      designations: rows.map(r => ({
        id: String(r.id),
        dbId: r.id,
        name: r.name,
        title: r.name,
        department: r.department,
        category: r.category,
        status: r.isActive ? 'Active' : 'Archived',
        companyId: r.companyId,
        company: r.companyName ?? '',
        assignedCount: countMap.get(r.id) ?? 0,
      })),
    });
  } catch (err: any) {
    console.error('[GET /api/designations]', err);
    return NextResponse.json({ error: err?.message ?? 'Unable to load designations.' }, { status: 500 });
  }
}

/** POST /api/designations — HR admins. Company admins always create in their own company. */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return NextResponse.json({ error: 'Only HR administrators can add designations.' }, { status: 403 });
  }
  try {
    const db = getDb();
    const body = (await request.json().catch(() => ({}))) as {
      name?: string; department?: string; category?: string; status?: string; companyId?: number | string; company?: string;
    };
    if (!body.name?.trim()) return NextResponse.json({ error: 'Designation name is required.' }, { status: 400 });
    if (!body.department?.trim()) return NextResponse.json({ error: 'Department is required.' }, { status: 400 });

    let companyId: number;
    if (auth.user.role === 'super_admin') {
      let id = Number(body.companyId);
      if (!Number.isInteger(id) || id < 1) {
        // Fallback: company by name, else the first company.
        const byName = body.company
          ? await db.select({ id: companies.id }).from(companies).where(eq(companies.name, body.company)).limit(1)
          : await db.select({ id: companies.id }).from(companies).orderBy(companies.id).limit(1);
        id = byName[0]?.id ?? 0;
      }
      const exists = await db.select({ id: companies.id }).from(companies).where(eq(companies.id, id)).limit(1);
      if (!exists[0]) return NextResponse.json({ error: 'Choose a valid company.' }, { status: 400 });
      companyId = id;
    } else {
      if (auth.scope === null) return NextResponse.json({ error: 'Your login is not assigned to a company.' }, { status: 403 });
      companyId = auth.scope;
    }

    const [{ id: insertedId }] = await db
      .insert(designations)
      .values({
        companyId,
        name: body.name.trim(),
        category: body.category || 'Technical',
        department: body.department.trim(),
        isActive: body.status !== 'Archived',
      })
      .$returningId();
    const [row] = await db.select().from(designations).where(eq(designations.id, insertedId)).limit(1);
    const companyRow = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, row.companyId)).limit(1);

    return NextResponse.json({
      designation: {
        id: String(row.id),
        dbId: row.id,
        name: row.name,
        title: row.name,
        department: row.department,
        category: row.category,
        status: row.isActive ? 'Active' : 'Archived',
        companyId: row.companyId,
        company: companyRow[0]?.name ?? '',
        assignedCount: 0,
      },
    });
  } catch (err: any) {
    console.error('[POST /api/designations]', err);
    const msg = String(err?.message || '');
    if (/UNIQUE/i.test(msg)) return NextResponse.json({ error: 'This designation already exists for this company.' }, { status: 409 });
    return NextResponse.json({ error: msg || 'Unable to create designation.' }, { status: 500 });
  }
}
