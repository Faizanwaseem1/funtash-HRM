import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import type { PlatformEmailEnv } from '@/app/lib/email/sender';
import { ITEM_CONDITIONS, karachiToday } from '@/app/lib/inventory/constants';
import { notifyInventoryAllocated } from '@/app/lib/inventory/notify';
import { parseProductKey, productMatchSql } from '@/app/lib/inventory/product';

const runtime = getRuntimeEnv() as unknown as PlatformEmailEnv & { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type LineIn = { productKey?: string; itemIds?: unknown[]; qty?: unknown };

type Picked = {
  itemId: number;
  productName: string;
  productKey: string;
};

async function availableUnits(
  db: DbClient,
  companyId: number,
  productKey: string,
): Promise<{ id: number; name: string }[]> {
  const parsed = parseProductKey(productKey);
  if (!parsed) return [];
  const rows = (await db.prepare(
    `SELECT i.id, i.name FROM inventory_items i
      WHERE i.company_id = ? AND i.status = 'available'
        AND ${productMatchSql('i')}
      ORDER BY i.created_at ASC, i.id ASC`,
  ).bind(companyId, parsed.categoryId ?? 0, parsed.name, parsed.brand, parsed.model)
    .all<{ id: number; name: string }>()).results ?? [];
  return rows.map(r => ({ id: Number(r.id), name: String(r.name) }));
}

async function revertStatuses(ids: number[], stamp: number) {
  if (!ids.length) return;
  await runtime.DB.prepare(
    `UPDATE inventory_items SET status = 'available', updated_at = ?
      WHERE id IN (${ids.map(() => '?').join(',')}) AND status = 'allocated' AND updated_at = ?`,
  ).bind(Date.now(), ...ids, stamp).run();
}

/**
 * POST /api/inventory/allocations/bulk
 * { employeeId, lines:[{ productKey?, itemIds?, qty }], allocatedAt?, conditionAtIssue?, expectedReturnDate?, notes? }
 * All-or-nothing: if any line exceeds available stock → 409, allocate nothing.
 */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) {
    return NextResponse.json({ error: 'Only HR admins can allocate items.' }, { status: 403 });
  }

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const employeeId = Number(b.employeeId);
  const linesIn = Array.isArray(b.lines) ? (b.lines as LineIn[]) : [];
  const condition = String(b.conditionAtIssue ?? b.condition ?? 'good').toLowerCase();
  const expected = String(b.expectedReturnDate ?? b.expectedReturn ?? '').trim();
  const notes = String(b.notes ?? '').trim().slice(0, 2000) || null;

  if (!Number.isInteger(employeeId) || employeeId < 1) {
    return NextResponse.json({ error: 'Choose an employee.' }, { status: 400 });
  }
  if (!linesIn.length) {
    return NextResponse.json({ error: 'Select at least one product.' }, { status: 400 });
  }
  if (!(ITEM_CONDITIONS as readonly string[]).includes(condition)) {
    return NextResponse.json({ error: 'Choose a valid condition.' }, { status: 400 });
  }
  if (expected && !DATE.test(expected)) {
    return NextResponse.json({ error: 'Expected return date is invalid.' }, { status: 400 });
  }

  const emp = await runtime.DB.prepare(
    `SELECT e.id, e.company_id, e.status, e.full_name, e.staff_id, c.name AS company_name
       FROM employees e JOIN companies c ON c.id = e.company_id WHERE e.id = ?`,
  ).bind(employeeId).first<{
    id: number; company_id: number; status: string; full_name: string; staff_id: string | null; company_name: string;
  }>();
  if (!emp || (auth.scope !== null && Number(emp.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  }
  if (String(emp.status || 'active').toLowerCase() === 'inactive') {
    return NextResponse.json({ error: 'Cannot allocate to an inactive employee.' }, { status: 409 });
  }

  const companyId = Number(emp.company_id);
  const now = Date.now();
  const allocatedAt = (() => {
    const d = String(b.allocatedAt ?? b.date ?? '').trim();
    if (DATE.test(d)) return Date.parse(`${d}T12:00:00+05:00`) || now;
    return now;
  })();

  const picked: Picked[] = [];
  const usedIds = new Set<number>();

  for (const line of linesIn) {
    const itemIds = Array.isArray(line.itemIds)
      ? line.itemIds.map(Number).filter(n => Number.isInteger(n) && n > 0)
      : [];
    const uniqueIds = Array.from(new Set(itemIds));
    const qty = uniqueIds.length
      ? uniqueIds.length
      : (Number.isInteger(Number(line.qty)) ? Number(line.qty) : NaN);

    if (!Number.isInteger(qty) || qty < 1) {
      return NextResponse.json({ error: 'Quantity must be a whole number ≥ 1.' }, { status: 400 });
    }

    let productKey = String(line.productKey || '').trim();
    let productName = 'Item';

    if (uniqueIds.length) {
      const placeholders = uniqueIds.map(() => '?').join(',');
      const rows = (await runtime.DB.prepare(
        `SELECT i.id, i.name, i.category_id, i.brand, i.model, i.status, i.company_id
           FROM inventory_items i WHERE i.id IN (${placeholders})`,
      ).bind(...uniqueIds).all<Record<string, unknown>>()).results ?? [];

      if (rows.length !== uniqueIds.length) {
        return NextResponse.json({ error: 'One or more selected units were not found.' }, { status: 404 });
      }
      for (const r of rows) {
        if (Number(r.company_id) !== companyId) {
          return NextResponse.json({ error: 'Selected units must belong to the employee\'s company.' }, { status: 400 });
        }
        if (String(r.status) !== 'available') {
          return NextResponse.json({
            error: 'Quantity not available',
            productName: String(r.name),
            requested: qty,
            available: 0,
            message: `Quantity not available — only 0 in stock`,
          }, { status: 409 });
        }
        if (usedIds.has(Number(r.id))) {
          return NextResponse.json({ error: 'The same unit was selected twice.' }, { status: 400 });
        }
      }
      const first = rows[0];
      const derived = [
        first.category_id == null ? '0' : String(Number(first.category_id)),
        String(first.name || '').trim().toLowerCase(),
        String(first.brand || '').trim().toLowerCase(),
        String(first.model || '').trim().toLowerCase(),
      ].join('|');
      if (productKey) {
        for (const r of rows) {
          const k = [
            r.category_id == null ? '0' : String(Number(r.category_id)),
            String(r.name || '').trim().toLowerCase(),
            String(r.brand || '').trim().toLowerCase(),
            String(r.model || '').trim().toLowerCase(),
          ].join('|');
          if (k !== productKey) {
            return NextResponse.json({ error: 'Selected units do not match the product.' }, { status: 400 });
          }
        }
      } else {
        productKey = derived;
      }
      productName = String(first.name);

      const pool = await availableUnits(runtime.DB, companyId, productKey);
      const available = pool.filter(u => !usedIds.has(u.id)).length;
      if (qty > available) {
        return NextResponse.json({
          error: 'Quantity not available',
          productName,
          productKey,
          requested: qty,
          available,
          message: `Quantity not available — only ${available} in stock`,
        }, { status: 409 });
      }
      for (const r of rows) {
        usedIds.add(Number(r.id));
        picked.push({ itemId: Number(r.id), productName, productKey });
      }
    } else {
      if (!productKey || !parseProductKey(productKey)) {
        return NextResponse.json({ error: 'productKey or itemIds is required for each line.' }, { status: 400 });
      }
      const pool = await availableUnits(runtime.DB, companyId, productKey);
      const free = pool.filter(u => !usedIds.has(u.id));
      productName = free[0]?.name || pool[0]?.name || 'Item';
      if (qty > free.length) {
        return NextResponse.json({
          error: 'Quantity not available',
          productName,
          productKey,
          requested: qty,
          available: free.length,
          message: `Quantity not available — only ${free.length} in stock`,
        }, { status: 409 });
      }
      for (let i = 0; i < qty; i++) {
        const u = free[i];
        usedIds.add(u.id);
        picked.push({ itemId: u.id, productName: u.name, productKey });
      }
    }
  }

  if (!picked.length) {
    return NextResponse.json({ error: 'Nothing to allocate.' }, { status: 400 });
  }

  const ids = picked.map(p => p.itemId);

  // Phase 1: claim units (must still be available).
  const updateResults = await runtime.DB.batch(
    ids.map(id =>
      runtime.DB.prepare(
        `UPDATE inventory_items SET status = 'allocated', \`condition\` = ?, updated_at = ?
          WHERE id = ? AND company_id = ? AND status = 'available'`,
      ).bind(condition, now, id, companyId),
    ),
  );

  const failedIdx = updateResults.findIndex(r => Number(r.meta?.changes ?? 0) !== 1);
  if (failedIdx >= 0) {
    await revertStatuses(ids, now);
    const p = picked[failedIdx];
    return NextResponse.json({
      error: 'Quantity not available',
      productName: p.productName,
      productKey: p.productKey,
      requested: 1,
      available: 0,
      message: `Quantity not available — only 0 in stock`,
    }, { status: 409 });
  }

  // Phase 2: write allocation history rows.
  try {
    await runtime.DB.batch(
      ids.map(itemId =>
        runtime.DB.prepare(
          `INSERT INTO inventory_allocations
            (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue,
             expected_return_date, notes, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(
          itemId, employeeId, companyId, allocatedAt, auth.user.id,
          condition, expected || null, notes, now,
        ),
      ),
    );
  } catch (e) {
    await revertStatuses(ids, now);
    const msg = String((e as Error)?.message || e);
    if (/unique|constraint/i.test(msg)) {
      return NextResponse.json({
        error: 'Quantity not available',
        message: 'One or more units were just allocated by someone else. Refresh and try again.',
        productName: picked[0]?.productName,
        requested: picked.length,
        available: 0,
      }, { status: 409 });
    }
    throw e;
  }

  const mailItems = ids.length ? (await runtime.DB.prepare(
    `SELECT i.name, i.asset_code, i.condition, cat.name AS category
       FROM inventory_items i
       LEFT JOIN inventory_categories cat ON cat.id = i.category_id
      WHERE i.id IN (${ids.map(() => '?').join(',')})
      ORDER BY i.id`,
  ).bind(...ids).all<{
    name: string; asset_code: string; condition: string; category: string | null;
  }>()).results ?? [] : [];

  const admin = await runtime.DB.prepare(
    `SELECT display_name, email FROM users WHERE id = ?`,
  ).bind(auth.user.id).first<{ display_name: string | null; email: string }>();

  const notify = await notifyInventoryAllocated(runtime, {
    companyId,
    companyName: emp.company_name,
    employeeId,
    employeeName: emp.full_name,
    employeeCode: emp.staff_id,
    allocatedByName: String(admin?.display_name || admin?.email || auth.user.email || 'HR Admin'),
    allocatedAt,
    expectedReturnDate: expected || null,
    notes,
    items: mailItems.map(r => ({
      name: String(r.name),
      assetCode: String(r.asset_code),
      category: r.category || null,
      condition: String(r.condition || condition),
    })),
  });

  return NextResponse.json({
    ok: true,
    allocated: picked.length,
    itemIds: ids,
    employeeId,
    employeeName: emp.full_name,
    today: karachiToday(),
    emailWarning: notify.emailWarning,
  });
}
