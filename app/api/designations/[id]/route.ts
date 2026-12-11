import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { designations, employees } from '@/db/schema';
import { eq, count } from 'drizzle-orm';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

type Ctx = { params: { id: string } | Promise<{ id: string }> };

/** HR admin + the designation must be in their company (super admin: any). */
async function guard(request: Request, ctx: Ctx) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return { error: auth.response };
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return { error: NextResponse.json({ error: 'Only HR administrators can change designations.' }, { status: 403 }) };
  }
  const id = Number((await Promise.resolve(ctx.params)).id);
  if (!Number.isInteger(id) || id < 1) {
    return { error: NextResponse.json({ error: 'A valid designation id is required.' }, { status: 400 }) };
  }
  const db = getDb();
  const row = await db.select({ companyId: designations.companyId }).from(designations).where(eq(designations.id, id)).limit(1);
  if (!row[0] || (auth.user.role !== 'super_admin' && row[0].companyId !== auth.scope)) {
    return { error: NextResponse.json({ error: 'Designation not found.' }, { status: 404 }) };
  }
  return { id, db };
}

export async function PATCH(request: Request, ctx: Ctx) {
  const g = await guard(request, ctx);
  if ('error' in g) return g.error;
  try {
    const body = (await request.json().catch(() => ({}))) as { name?: string; department?: string; category?: string; status?: string };
    const updates: Record<string, any> = {};
    if (body.name !== undefined) {
      if (!body.name.trim()) return NextResponse.json({ error: 'Designation name is required.' }, { status: 400 });
      updates.name = body.name.trim();
    }
    if (body.department !== undefined) {
      if (!body.department.trim()) return NextResponse.json({ error: 'Department is required.' }, { status: 400 });
      updates.department = body.department.trim();
    }
    if (body.category !== undefined) updates.category = body.category;
    if (body.status !== undefined) updates.isActive = body.status !== 'Archived';
    if (Object.keys(updates).length) await g.db.update(designations).set(updates).where(eq(designations.id, g.id));
    return NextResponse.json({ success: true, id: g.id });
  } catch (err: any) {
    console.error('[PATCH /api/designations/:id]', err);
    const msg = String(err?.message || '');
    if (/UNIQUE/i.test(msg)) return NextResponse.json({ error: 'This designation already exists for this company.' }, { status: 409 });
    return NextResponse.json({ error: msg || 'Unable to update designation.' }, { status: 500 });
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  const g = await guard(request, ctx);
  if ('error' in g) return g.error;
  try {
    const assigned = await g.db.select({ total: count() }).from(employees).where(eq(employees.designationId, g.id));
    const n = assigned[0]?.total ?? 0;
    if (n > 0) {
      return NextResponse.json({ error: `Cannot delete: ${n} employee(s) are assigned to this designation.` }, { status: 409 });
    }
    await g.db.delete(designations).where(eq(designations.id, g.id));
    return NextResponse.json({ success: true, id: g.id });
  } catch (err: any) {
    console.error('[DELETE /api/designations/:id]', err);
    return NextResponse.json({ error: err?.message ?? 'Unable to delete designation.' }, { status: 500 });
  }
}
