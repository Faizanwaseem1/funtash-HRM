import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { ITEM_CONDITIONS, karachiToday } from '@/app/lib/inventory/constants';
import { notifyInventoryAllocated } from '@/app/lib/inventory/notify';
import { formatAllocatedTo, heldAssets, ITEM_SELECT, mapItem, type InvItemRow } from '@/app/lib/inventory/queries';
import type { PlatformEmailEnv } from '@/app/lib/email/sender';

const runtime = getRuntimeEnv() as unknown as PlatformEmailEnv & { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** GET history (closed + open) or ?employeeId= / ?held=1 for open holdings. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ allocations: [] });

  const q = new URL(request.url).searchParams;
  if (q.get('held') === '1') {
    const ids = String(q.get('employeeIds') || q.get('employeeId') || '')
      .split(',').map(Number).filter(n => Number.isInteger(n) && n > 0);
    return NextResponse.json({ held: await heldAssets(runtime.DB, ids) });
  }

  const where: string[] = [];
  const binds: unknown[] = [];
  if (auth.scope !== null) { where.push('a.company_id = ?'); binds.push(auth.scope); }
  else if (q.get('companyId')) { where.push('a.company_id = ?'); binds.push(Number(q.get('companyId'))); }
  if (q.get('employeeId')) { where.push('a.employee_id = ?'); binds.push(Number(q.get('employeeId'))); }
  if (q.get('itemId')) { where.push('a.item_id = ?'); binds.push(Number(q.get('itemId'))); }
  if (q.get('open') === '1') where.push('a.returned_at IS NULL');
  if (q.get('closed') === '1') where.push('a.returned_at IS NOT NULL');

  const search = String(q.get('q') || '').trim();
  if (search) {
    where.push(`(i.asset_code LIKE ? OR i.name LIKE ? OR e.full_name LIKE ? OR IFNULL(e.staff_id,'') LIKE ?)`);
    const like = `%${search}%`;
    binds.push(like, like, like, like);
  }

  const sql = `
    SELECT a.id, a.item_id, i.asset_code, i.name AS item_name, a.employee_id,
           e.staff_id AS employee_code, e.full_name AS employee_name,
           a.company_id, c.name AS company, a.allocated_at, a.condition_at_issue, a.expected_return_date,
           a.returned_at, a.condition_at_return, a.return_reason, a.return_reason_detail, a.notes
      FROM inventory_allocations a
      JOIN inventory_items i ON i.id = a.item_id
      JOIN employees e ON e.id = a.employee_id
      JOIN companies c ON c.id = a.company_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY a.allocated_at DESC
     LIMIT 2000`;
  const stmt = runtime.DB.prepare(sql);
  const rows = (await (binds.length ? stmt.bind(...binds) : stmt).all<Record<string, unknown>>()).results ?? [];
  return NextResponse.json({
    allocations: rows.map(r => {
      const employeeCode = r.employee_code ? String(r.employee_code) : null;
      const employeeName = String(r.employee_name || '');
      return {
        id: Number(r.id),
        itemId: Number(r.item_id),
        assetCode: String(r.asset_code),
        itemName: String(r.item_name),
        employeeId: Number(r.employee_id),
        employeeCode,
        employeeName,
        allocatedTo: formatAllocatedTo(employeeCode, employeeName),
        companyId: Number(r.company_id),
        company: String(r.company || ''),
        allocatedAt: Number(r.allocated_at),
        conditionAtIssue: r.condition_at_issue || null,
        expectedReturnDate: r.expected_return_date || null,
        returnedAt: r.returned_at == null ? null : Number(r.returned_at),
        conditionAtReturn: r.condition_at_return || null,
        returnReason: r.return_reason || null,
        returnReasonDetail: r.return_reason_detail || null,
        notes: r.notes || null,
      };
    }),
  });
}

/**
 * POST direct allocate — no pending / accept step.
 * { itemId, employeeId, conditionAtIssue?, expectedReturnDate?, notes?, allocatedAt? }
 */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can allocate items.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const itemId = Number(b.itemId);
  const employeeId = Number(b.employeeId);
  const condition = String(b.conditionAtIssue ?? 'good').toLowerCase();
  const expected = String(b.expectedReturnDate ?? '').trim();
  const notes = String(b.notes ?? '').trim().slice(0, 2000) || null;
  if (!Number.isInteger(itemId) || itemId < 1) return NextResponse.json({ error: 'Choose an item.' }, { status: 400 });
  if (!Number.isInteger(employeeId) || employeeId < 1) return NextResponse.json({ error: 'Choose an employee.' }, { status: 400 });
  if (!(ITEM_CONDITIONS as readonly string[]).includes(condition)) {
    return NextResponse.json({ error: 'Choose a valid condition.' }, { status: 400 });
  }
  if (expected && !DATE.test(expected)) return NextResponse.json({ error: 'Expected return date is invalid.' }, { status: 400 });

  const item = await runtime.DB.prepare(
    'SELECT * FROM inventory_items WHERE id = ?',
  ).bind(itemId).first<Record<string, unknown>>();
  if (!item || (auth.scope !== null && Number(item.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Item not found.' }, { status: 404 });
  }
  if (String(item.status) !== 'available') {
    return NextResponse.json({ error: 'Only available items can be allocated.' }, { status: 409 });
  }
  const open = await runtime.DB.prepare(
    'SELECT id FROM inventory_allocations WHERE item_id = ? AND returned_at IS NULL',
  ).bind(itemId).first();
  if (open) return NextResponse.json({ error: 'This item already has an open allocation.' }, { status: 409 });

  const emp = await runtime.DB.prepare(
    `SELECT e.id, e.company_id, e.status, e.full_name, e.staff_id, c.name AS company_name
       FROM employees e JOIN companies c ON c.id = e.company_id WHERE e.id = ?`,
  ).bind(employeeId).first<{
    id: number; company_id: number; status: string; full_name: string; staff_id: string | null; company_name: string;
  }>();
  if (!emp || (auth.scope !== null && Number(emp.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  }
  if (Number(emp.company_id) !== Number(item.company_id)) {
    return NextResponse.json({ error: 'Employee must belong to the same company as the item.' }, { status: 400 });
  }
  if (String(emp.status || 'active').toLowerCase() === 'inactive') {
    return NextResponse.json({ error: 'Cannot allocate to an inactive employee.' }, { status: 409 });
  }

  const now = Date.now();
  const allocatedAt = (() => {
    const d = String(b.allocatedAt ?? '').trim();
    if (DATE.test(d)) return Date.parse(`${d}T12:00:00+05:00`) || now;
    return now;
  })();

  try {
    await runtime.DB.batch([
      runtime.DB.prepare(
        `INSERT INTO inventory_allocations
          (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue,
           expected_return_date, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(itemId, employeeId, item.company_id, allocatedAt, auth.user.id, condition, expected || null, notes, now),
      runtime.DB.prepare(
        `UPDATE inventory_items SET status = 'allocated', \`condition\` = ?, updated_at = ? WHERE id = ?`,
      ).bind(condition, now, itemId),
    ]);
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (/unique|constraint/i.test(msg)) {
      return NextResponse.json({ error: 'This item already has an open allocation.' }, { status: 409 });
    }
    throw e;
  }

  const row = await runtime.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?`).bind(itemId).first<InvItemRow>();
  const admin = await runtime.DB.prepare(
    `SELECT display_name, email FROM users WHERE id = ?`,
  ).bind(auth.user.id).first<{ display_name: string | null; email: string }>();
  const category = await runtime.DB.prepare(
    `SELECT cat.name AS category FROM inventory_items i
       LEFT JOIN inventory_categories cat ON cat.id = i.category_id WHERE i.id = ?`,
  ).bind(itemId).first<{ category: string | null }>();

  const notify = await notifyInventoryAllocated(runtime, {
    companyId: Number(emp.company_id),
    companyName: emp.company_name,
    employeeId,
    employeeName: emp.full_name,
    employeeCode: emp.staff_id,
    allocatedByName: String(admin?.display_name || admin?.email || auth.user.email || 'HR Admin'),
    allocatedAt,
    expectedReturnDate: expected || null,
    notes,
    items: [{
      name: String(item.name || row?.name || 'Item'),
      assetCode: String(item.asset_code || row?.asset_code || ''),
      category: category?.category || null,
      condition,
    }],
  });

  return NextResponse.json({
    ok: true,
    item: row ? mapItem(row) : null,
    today: karachiToday(),
    emailWarning: notify.emailWarning,
  });
}
