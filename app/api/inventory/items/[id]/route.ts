import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { ITEM_CONDITIONS, ITEM_STATUSES } from '@/app/lib/inventory/constants';
import { formatAllocatedTo, ITEM_SELECT, mapItem, type InvItemRow } from '@/app/lib/inventory/queries';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function loadItem(id: number, scope: number | null) {
  const row = await runtime.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?`).bind(id).first<InvItemRow>();
  if (!row) return null;
  if (scope !== null && Number(row.company_id) !== scope) return null;
  return row;
}

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  const id = Number((await ctx.params).id);
  const row = Number.isFinite(id) ? await loadItem(id, auth.scope) : null;
  if (!row) return NextResponse.json({ error: 'Item not found.' }, { status: 404 });

  const history = (await runtime.DB.prepare(
    `SELECT a.id, a.employee_id, e.staff_id AS employee_code, e.full_name AS employee_name,
            a.allocated_at, a.allocated_by,
            a.condition_at_issue, a.expected_return_date, a.returned_at, a.returned_by,
            a.condition_at_return, a.return_reason, a.return_reason_detail, a.notes
       FROM inventory_allocations a
       JOIN employees e ON e.id = a.employee_id
      WHERE a.item_id = ?
      ORDER BY a.allocated_at DESC`,
  ).bind(id).all<Record<string, unknown>>()).results ?? [];

  return NextResponse.json({
    item: mapItem(row),
    history: history.map(h => {
      const employeeCode = h.employee_code ? String(h.employee_code) : null;
      const employeeName = String(h.employee_name || '');
      return {
        id: Number(h.id),
        employeeId: Number(h.employee_id),
        employeeCode,
        employeeName,
        allocatedTo: formatAllocatedTo(employeeCode, employeeName),
        allocatedAt: Number(h.allocated_at),
        conditionAtIssue: h.condition_at_issue || null,
        expectedReturnDate: h.expected_return_date || null,
        returnedAt: h.returned_at == null ? null : Number(h.returned_at),
        conditionAtReturn: h.condition_at_return || null,
        returnReason: h.return_reason || null,
        returnReasonDetail: h.return_reason_detail || null,
        notes: h.notes || null,
      };
    }),
  });
}

export async function PUT(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can edit items.' }, { status: 403 });
  const id = Number((await ctx.params).id);
  const existing = Number.isFinite(id) ? await loadItem(id, auth.scope) : null;
  if (!existing) return NextResponse.json({ error: 'Item not found.' }, { status: 404 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = b.name != null ? String(b.name).trim().slice(0, 160) : existing.name;
  const assetCode = b.assetCode != null ? String(b.assetCode).trim().toUpperCase().slice(0, 40) : existing.asset_code;
  const condition = b.condition != null ? String(b.condition).toLowerCase() : existing.condition;
  let status = b.status != null ? String(b.status).toLowerCase() : existing.status;
  const categoryId = b.categoryId === undefined
    ? existing.category_id
    : (b.categoryId === null || b.categoryId === '' ? null : Number(b.categoryId));

  if (!name) return NextResponse.json({ error: 'Item name is required.' }, { status: 400 });
  if (!assetCode) return NextResponse.json({ error: 'Asset code is required.' }, { status: 400 });
  if (!(ITEM_CONDITIONS as readonly string[]).includes(condition)) {
    return NextResponse.json({ error: 'Choose a valid condition.' }, { status: 400 });
  }
  if (!(ITEM_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: 'Choose a valid status.' }, { status: 400 });
  }
  // Don't let manual edit invent an open allocation — allocated only via allocate API.
  if (status === 'allocated' && existing.status !== 'allocated') {
    return NextResponse.json({ error: 'Use Allocate to assign this item to an employee.' }, { status: 400 });
  }
  if (existing.status === 'allocated' && status !== 'allocated') {
    // Force keep allocated while open allocation exists
    const open = await runtime.DB.prepare(
      'SELECT id FROM inventory_allocations WHERE item_id = ? AND returned_at IS NULL',
    ).bind(id).first();
    if (open) status = 'allocated';
  }
  if (categoryId != null) {
    const cat = await runtime.DB.prepare(
      'SELECT company_id FROM inventory_categories WHERE id = ?',
    ).bind(categoryId).first<{ company_id: number }>();
    if (!cat || Number(cat.company_id) !== Number(existing.company_id)) {
      return NextResponse.json({ error: 'Category not found for this company.' }, { status: 400 });
    }
  }
  for (const key of ['purchaseDate', 'warrantyExpiry', 'validityExpiry'] as const) {
    const v = b[key] === undefined ? null : String(b[key] ?? '').trim();
    if (v && !DATE.test(v)) return NextResponse.json({ error: `${key} is not a valid date.` }, { status: 400 });
  }
  const dupe = await runtime.DB.prepare(
    'SELECT id FROM inventory_items WHERE company_id = ? AND lower(asset_code) = lower(?) AND id <> ?',
  ).bind(existing.company_id, assetCode, id).first();
  if (dupe) return NextResponse.json({ error: `Asset code ${assetCode} is already used.` }, { status: 409 });

  const cost = b.purchaseCost === undefined
    ? existing.purchase_cost
    : (b.purchaseCost === '' || b.purchaseCost == null ? null : Number(b.purchaseCost));

  await runtime.DB.prepare(
    `UPDATE inventory_items SET
       category_id = ?, asset_code = ?, name = ?, brand = ?, model = ?, serial_no = ?,
       purchase_date = ?, purchase_cost = ?, warranty_expiry = ?, validity_expiry = ?,
       \`condition\` = ?, status = ?, notes = ?, updated_at = ?
     WHERE id = ?`,
  ).bind(
    categoryId, assetCode, name,
    b.brand !== undefined ? (String(b.brand).trim() || null) : existing.brand,
    b.model !== undefined ? (String(b.model).trim() || null) : existing.model,
    b.serialNo !== undefined ? (String(b.serialNo).trim() || null) : existing.serial_no,
    b.purchaseDate !== undefined ? (String(b.purchaseDate).trim() || null) : existing.purchase_date,
    cost != null && Number.isFinite(Number(cost)) ? Number(cost) : null,
    b.warrantyExpiry !== undefined ? (String(b.warrantyExpiry).trim() || null) : existing.warranty_expiry,
    b.validityExpiry !== undefined ? (String(b.validityExpiry).trim() || null) : existing.validity_expiry,
    condition, status,
    b.notes !== undefined ? (String(b.notes).trim().slice(0, 2000) || null) : existing.notes,
    Date.now(), id,
  ).run();

  const row = await loadItem(id, auth.scope);
  return NextResponse.json({ ok: true, item: row ? mapItem(row) : null });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can delete items.' }, { status: 403 });
  const id = Number((await ctx.params).id);
  const existing = Number.isFinite(id) ? await loadItem(id, auth.scope) : null;
  if (!existing) return NextResponse.json({ error: 'Item not found.' }, { status: 404 });
  const open = await runtime.DB.prepare(
    'SELECT id FROM inventory_allocations WHERE item_id = ? AND returned_at IS NULL',
  ).bind(id).first();
  if (open) return NextResponse.json({ error: 'Return the item before deleting it.' }, { status: 409 });
  // Keep history: soft-retire instead of hard-delete when history exists
  const hist = await runtime.DB.prepare(
    'SELECT COUNT(*) AS n FROM inventory_allocations WHERE item_id = ?',
  ).bind(id).first<{ n: number }>();
  if (Number(hist?.n || 0) > 0) {
    await runtime.DB.prepare(
      `UPDATE inventory_items SET status = 'retired', updated_at = ? WHERE id = ?`,
    ).bind(Date.now(), id).run();
    return NextResponse.json({ ok: true, retired: true });
  }
  await runtime.DB.prepare('DELETE FROM inventory_items WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true, deleted: true });
}
