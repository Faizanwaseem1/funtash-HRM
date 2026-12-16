import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import type { PlatformEmailEnv } from '@/app/lib/email/sender';
import { ITEM_CONDITIONS, RETURN_REASONS, karachiToday } from '@/app/lib/inventory/constants';
import { notifyInventoryReturned } from '@/app/lib/inventory/notify';
import { ITEM_SELECT, mapItem, type InvItemRow } from '@/app/lib/inventory/queries';

const runtime = getRuntimeEnv() as unknown as PlatformEmailEnv & { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * POST return / mark lost.
 * { conditionAtReturn, returnReason, returnReasonDetail?, notes?, returnedAt?, markLost? }
 */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can return items.' }, { status: 403 });

  const id = Number((await ctx.params).id);
  const alloc = Number.isFinite(id) && id > 0
    ? await runtime.DB.prepare('SELECT * FROM inventory_allocations WHERE id = ?').bind(id).first<Record<string, unknown>>()
    : null;
  if (!alloc || (auth.scope !== null && Number(alloc.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Allocation not found.' }, { status: 404 });
  }
  if (alloc.returned_at != null) {
    return NextResponse.json({ error: 'This allocation is already closed.' }, { status: 409 });
  }

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  let reason = String(b.returnReason ?? '').trim().toLowerCase();
  const detail = String(b.returnReasonDetail ?? '').trim().slice(0, 500) || null;
  const notes = String(b.notes ?? '').trim().slice(0, 2000) || null;
  const condition = String(b.conditionAtReturn ?? 'good').toLowerCase();
  const markLost = Boolean(b.markLost) || reason === 'lost';

  if (markLost) reason = 'lost';
  if (!(RETURN_REASONS as readonly string[]).includes(reason)) {
    return NextResponse.json({ error: 'Choose a return reason.' }, { status: 400 });
  }
  if (reason === 'other' && !detail) {
    return NextResponse.json({ error: 'Describe the other reason.' }, { status: 400 });
  }
  if (!(ITEM_CONDITIONS as readonly string[]).includes(condition)) {
    return NextResponse.json({ error: 'Choose a valid condition.' }, { status: 400 });
  }

  const now = Date.now();
  const returnedAt = (() => {
    const d = String(b.returnedAt ?? '').trim();
    if (DATE.test(d)) return Date.parse(`${d}T12:00:00+05:00`) || now;
    return now;
  })();

  let newStatus: 'available' | 'under_repair' | 'lost' = 'available';
  if (markLost || reason === 'lost') newStatus = 'lost';
  else if (condition === 'damaged' || reason === 'damaged') newStatus = 'under_repair';

  await runtime.DB.batch([
    runtime.DB.prepare(
      `UPDATE inventory_allocations SET
         returned_at = ?, returned_by = ?, condition_at_return = ?,
         return_reason = ?, return_reason_detail = ?, notes = COALESCE(?, notes)
       WHERE id = ? AND returned_at IS NULL`,
    ).bind(returnedAt, auth.user.id, condition, reason, detail, notes, id),
    runtime.DB.prepare(
      `UPDATE inventory_items SET status = ?, \`condition\` = ?, updated_at = ? WHERE id = ?`,
    ).bind(newStatus, condition, now, alloc.item_id),
  ]);

  const row = await runtime.DB.prepare(`${ITEM_SELECT} WHERE i.id = ?`).bind(alloc.item_id).first<InvItemRow>();

  const mailCtx = await runtime.DB.prepare(
    `SELECT e.full_name, e.staff_id, c.name AS company_name, c.id AS company_id,
            i.name AS item_name, i.asset_code, cat.name AS category
       FROM employees e
       JOIN companies c ON c.id = e.company_id
       JOIN inventory_items i ON i.id = ?
       LEFT JOIN inventory_categories cat ON cat.id = i.category_id
      WHERE e.id = ?`,
  ).bind(alloc.item_id, alloc.employee_id).first<{
    full_name: string; staff_id: string | null; company_name: string; company_id: number;
    item_name: string; asset_code: string; category: string | null;
  }>();
  const admin = await runtime.DB.prepare(
    `SELECT display_name, email FROM users WHERE id = ?`,
  ).bind(auth.user.id).first<{ display_name: string | null; email: string }>();

  const notify = mailCtx
    ? await notifyInventoryReturned(runtime, {
        companyId: Number(mailCtx.company_id),
        companyName: mailCtx.company_name,
        employeeId: Number(alloc.employee_id),
        employeeName: mailCtx.full_name,
        employeeCode: mailCtx.staff_id,
        allocatedByName: String(admin?.display_name || admin?.email || auth.user.email || 'HR Admin'),
        allocatedAt: Number(alloc.allocated_at) || returnedAt,
        notes: notes || (alloc.notes ? String(alloc.notes) : null),
        items: [{
          name: mailCtx.item_name,
          assetCode: mailCtx.asset_code,
          category: mailCtx.category,
          condition,
        }],
        returnedAt,
        conditionAtReturn: condition,
        returnReason: reason,
        returnReasonDetail: detail,
      })
    : { emailWarning: null };

  return NextResponse.json({
    ok: true,
    item: row ? mapItem(row) : null,
    today: karachiToday(),
    emailWarning: notify.emailWarning,
  });
}
