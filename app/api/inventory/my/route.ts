import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { expiryBadge } from '@/app/lib/inventory/constants';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdminRole = (role: string) => role === 'super_admin' || role === 'company_admin';

/**
 * Currently held assets.
 * - Employee portal: own holdings (no query param).
 * - Admin profile Assets tab: ?employeeId=<employees.id> (numeric PK).
 *
 * Bug fixed: admins often have no linked employee_id. The old early-return on
 * missing "own" skipped ?employeeId= and always returned [].
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const q = new URL(request.url).searchParams;
  const qEmp = Number(q.get('employeeId'));
  const own = auth.employeeScope ?? auth.user.employeeId;
  let employeeId: number | null = null;

  if (Number.isInteger(qEmp) && qEmp > 0) {
    if (isAdminRole(auth.user.role)) {
      const emp = await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?')
        .bind(qEmp)
        .first<{ company_id: number }>();
      if (!emp || (auth.scope !== null && Number(emp.company_id) !== auth.scope)) {
        return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
      }
      employeeId = qEmp;
    } else if (own && Number(own) === qEmp) {
      employeeId = qEmp;
    } else {
      return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
    }
  } else if (own) {
    employeeId = Number(own);
  } else {
    return NextResponse.json({ assets: [] });
  }

  const rows = (await runtime.DB.prepare(
    `SELECT i.id, i.asset_code, i.name, i.brand, i.model, i.serial_no, i.condition, i.status,
            i.warranty_expiry, i.validity_expiry, cat.name AS category,
            a.id AS allocation_id, a.allocated_at, a.expected_return_date, a.condition_at_issue, a.notes
       FROM inventory_allocations a
       JOIN inventory_items i ON i.id = a.item_id
       LEFT JOIN inventory_categories cat ON cat.id = i.category_id
      WHERE a.employee_id = ? AND a.returned_at IS NULL
      ORDER BY a.allocated_at DESC`,
  ).bind(employeeId).all<Record<string, unknown>>()).results ?? [];

  return NextResponse.json({
    assets: rows.map(r => ({
      id: Number(r.id),
      allocationId: Number(r.allocation_id),
      assetCode: String(r.asset_code),
      name: String(r.name),
      brand: r.brand || null,
      model: r.model || null,
      serialNo: r.serial_no || null,
      category: r.category || null,
      condition: String(r.condition),
      status: String(r.status),
      warrantyExpiry: r.warranty_expiry || null,
      validityExpiry: r.validity_expiry || null,
      allocatedAt: Number(r.allocated_at),
      expectedReturnDate: r.expected_return_date || null,
      conditionAtIssue: r.condition_at_issue || null,
      notes: r.notes || null,
      expiryBadge: expiryBadge(
        r.warranty_expiry as string | null,
        r.validity_expiry as string | null,
      ),
    })),
  });
}
