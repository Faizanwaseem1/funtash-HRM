import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { ITEM_CONDITIONS, ITEM_STATUSES, karachiToday } from '@/app/lib/inventory/constants';
import { ITEM_SELECT, mapItem, nextAssetCode, type InvItemRow } from '@/app/lib/inventory/queries';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ items: [] });

  const q = new URL(request.url).searchParams;
  const where: string[] = [];
  const binds: unknown[] = [];
  if (auth.scope !== null) { where.push('i.company_id = ?'); binds.push(auth.scope); }
  else if (q.get('companyId')) { where.push('i.company_id = ?'); binds.push(Number(q.get('companyId'))); }
  if (q.get('categoryId')) { where.push('i.category_id = ?'); binds.push(Number(q.get('categoryId'))); }
  if (q.get('status')) { where.push('i.status = ?'); binds.push(String(q.get('status'))); }
  if (q.get('employeeId')) { where.push('a.employee_id = ?'); binds.push(Number(q.get('employeeId'))); }
  if (q.get('tab') === 'allocated') where.push(`i.status = 'allocated'`);
  if (q.get('expiry') === 'expired') {
    const today = karachiToday();
    where.push(`((i.warranty_expiry IS NOT NULL AND i.warranty_expiry <> '' AND date(i.warranty_expiry) < date(?))
              OR (i.validity_expiry IS NOT NULL AND i.validity_expiry <> '' AND date(i.validity_expiry) < date(?)))`);
    binds.push(today, today);
  } else if (q.get('expiry') === 'expiring') {
    const today = karachiToday();
    where.push(`((i.warranty_expiry IS NOT NULL AND i.warranty_expiry <> '' AND date(i.warranty_expiry) >= date(?) AND date(i.warranty_expiry) <= date(?, '+30 day'))
              OR (i.validity_expiry IS NOT NULL AND i.validity_expiry <> '' AND date(i.validity_expiry) >= date(?) AND date(i.validity_expiry) <= date(?, '+30 day')))`);
    binds.push(today, today, today, today);
  }
  const search = String(q.get('q') || '').trim();
  if (search) {
    // Include admin-editable Employee ID (staff_id) + name so Allocated tab is searchable.
    where.push(`(i.asset_code LIKE ? OR i.name LIKE ? OR i.serial_no LIKE ? OR e.full_name LIKE ? OR IFNULL(e.staff_id,'') LIKE ?)`);
    const like = `%${search}%`;
    binds.push(like, like, like, like, like);
  }

  const sql = `${ITEM_SELECT}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY i.asset_code`;
  const stmt = runtime.DB.prepare(sql);
  const rows = (await (binds.length ? stmt.bind(...binds) : stmt).all<InvItemRow>()).results ?? [];
  return NextResponse.json({ items: rows.map(mapItem) });
}

/** POST create item */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can add items.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const companyId = auth.scope !== null ? auth.scope : Number(b.companyId);
  const name = String(b.name ?? '').trim().slice(0, 160);
  const categoryId = b.categoryId == null || b.categoryId === '' ? null : Number(b.categoryId);
  let assetCode = String(b.assetCode ?? '').trim().toUpperCase().slice(0, 40);
  const condition = String(b.condition ?? 'new').toLowerCase();
  const status = String(b.status ?? 'available').toLowerCase();
  if (!name) return NextResponse.json({ error: 'Item name is required.' }, { status: 400 });
  if (!Number.isInteger(companyId) || companyId < 1
    || !(await runtime.DB.prepare('SELECT 1 FROM companies WHERE id = ?').bind(companyId).first())) {
    return NextResponse.json({ error: 'Choose the company.' }, { status: 400 });
  }
  if (!(ITEM_CONDITIONS as readonly string[]).includes(condition)) {
    return NextResponse.json({ error: 'Choose a valid condition.' }, { status: 400 });
  }
  if (!(ITEM_STATUSES as readonly string[]).includes(status) || status === 'allocated') {
    return NextResponse.json({ error: 'Choose a valid starting status.' }, { status: 400 });
  }
  if (categoryId != null) {
    const cat = await runtime.DB.prepare(
      'SELECT id, company_id, code_prefix FROM inventory_categories WHERE id = ?',
    ).bind(categoryId).first<{ id: number; company_id: number; code_prefix: string }>();
    if (!cat || Number(cat.company_id) !== companyId) {
      return NextResponse.json({ error: 'Category not found for this company.' }, { status: 400 });
    }
    if (!assetCode) assetCode = await nextAssetCode(runtime.DB, companyId, cat.code_prefix);
  } else if (!assetCode) {
    assetCode = await nextAssetCode(runtime.DB, companyId, 'XX');
  }

  for (const key of ['purchaseDate', 'warrantyExpiry', 'validityExpiry'] as const) {
    const v = String(b[key] ?? '').trim();
    if (v && !DATE.test(v)) return NextResponse.json({ error: `${key} is not a valid date.` }, { status: 400 });
  }

  const dupe = await runtime.DB.prepare(
    'SELECT id FROM inventory_items WHERE company_id = ? AND lower(asset_code) = lower(?)',
  ).bind(companyId, assetCode).first();
  if (dupe) return NextResponse.json({ error: `Asset code ${assetCode} is already used.` }, { status: 409 });

  const now = Date.now();
  const cost = b.purchaseCost === '' || b.purchaseCost == null ? null : Number(b.purchaseCost);
  const res = await runtime.DB.prepare(
    `INSERT INTO inventory_items
      (company_id, category_id, asset_code, name, brand, model, serial_no, purchase_date, purchase_cost,
       warranty_expiry, validity_expiry, \`condition\`, status, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    companyId, categoryId, assetCode, name,
    String(b.brand ?? '').trim() || null,
    String(b.model ?? '').trim() || null,
    String(b.serialNo ?? '').trim() || null,
    String(b.purchaseDate ?? '').trim() || null,
    cost != null && Number.isFinite(cost) ? cost : null,
    String(b.warrantyExpiry ?? '').trim() || null,
    String(b.validityExpiry ?? '').trim() || null,
    condition, status,
    String(b.notes ?? '').trim().slice(0, 2000) || null,
    now, now,
  ).run();

  const id = Number(res.meta?.last_row_id);
  const row = await runtime.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?`).bind(id).first<InvItemRow>();
  return NextResponse.json({ ok: true, item: row ? mapItem(row) : null });
}
