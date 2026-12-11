import type { DbClient } from '@/db';
import { expiryBadge, type ExpiryBadge } from './constants';

export type InvItemRow = {
  id: number;
  company_id: number;
  company: string;
  category_id: number | null;
  category: string | null;
  asset_code: string;
  name: string;
  brand: string | null;
  model: string | null;
  serial_no: string | null;
  purchase_date: string | null;
  purchase_cost: number | null;
  warranty_expiry: string | null;
  validity_expiry: string | null;
  condition: string;
  status: string;
  notes: string | null;
  created_at: number;
  updated_at: number;
  employee_id: number | null;
  /** Admin-editable Employee ID (employees.staff_id), never biometric/employee_code. */
  employee_code: string | null;
  employee_name: string | null;
  allocated_at: number | null;
  allocation_id: number | null;
};

/** "GX26/EM/0001 · Ali Raza" — Employee ID is staff_id. */
export function formatAllocatedTo(code: string | null | undefined, name: string | null | undefined) {
  const c = String(code || '').trim();
  const n = String(name || '').trim();
  if (c && n) return `${c} · ${n}`;
  return c || n || '—';
}

export function mapItem(r: InvItemRow) {
  const badge: ExpiryBadge = expiryBadge(r.warranty_expiry, r.validity_expiry);
  const employeeCode = r.employee_code ? String(r.employee_code) : null;
  const employeeName = r.employee_name ? String(r.employee_name) : null;
  return {
    id: Number(r.id),
    companyId: Number(r.company_id),
    company: r.company || '',
    categoryId: r.category_id == null ? null : Number(r.category_id),
    category: r.category || null,
    assetCode: String(r.asset_code),
    name: String(r.name),
    brand: r.brand || null,
    model: r.model || null,
    serialNo: r.serial_no || null,
    purchaseDate: r.purchase_date || null,
    purchaseCost: r.purchase_cost == null ? null : Number(r.purchase_cost),
    warrantyExpiry: r.warranty_expiry || null,
    validityExpiry: r.validity_expiry || null,
    condition: String(r.condition),
    status: String(r.status),
    notes: r.notes || null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
    holderEmployeeId: r.employee_id == null ? null : Number(r.employee_id),
    holderEmployeeCode: employeeCode,
    holderName: employeeName,
    employeeCode,
    employeeName,
    allocatedTo: formatAllocatedTo(employeeCode, employeeName),
    allocatedAt: r.allocated_at == null ? null : Number(r.allocated_at),
    openAllocationId: r.allocation_id == null ? null : Number(r.allocation_id),
    expiryBadge: badge,
  };
}

export const ITEM_SELECT = `
  SELECT i.id, i.company_id, c.name AS company, i.category_id, cat.name AS category,
         i.asset_code, i.name, i.brand, i.model, i.serial_no, i.purchase_date, i.purchase_cost,
         i.warranty_expiry, i.validity_expiry, i.condition, i.status, i.notes,
         i.created_at, i.updated_at,
         a.id AS allocation_id, a.employee_id,
         e.staff_id AS employee_code, e.full_name AS employee_name, a.allocated_at
    FROM inventory_items i
    JOIN companies c ON c.id = i.company_id
    LEFT JOIN inventory_categories cat ON cat.id = i.category_id
    LEFT JOIN inventory_allocations a ON a.item_id = i.id AND a.returned_at IS NULL
    LEFT JOIN employees e ON e.id = a.employee_id
`;

/** Open allocations for one or more employees (inactive gate). */
export async function heldAssets(db: DbClient, employeeIds: number[]) {
  if (!employeeIds.length) return [];
  const rows = (await db.prepare(
    `SELECT a.id AS allocation_id, a.employee_id, e.staff_id AS employee_code, e.full_name AS employee_name,
            i.id AS item_id, i.asset_code, i.name, i.status, i.company_id, c.name AS company
       FROM inventory_allocations a
       JOIN inventory_items i ON i.id = a.item_id
       JOIN employees e ON e.id = a.employee_id
       JOIN companies c ON c.id = i.company_id
      WHERE a.returned_at IS NULL
        AND a.employee_id IN (${employeeIds.map(() => '?').join(',')})
      ORDER BY e.full_name, i.asset_code`,
  ).bind(...employeeIds).all<Record<string, unknown>>()).results ?? [];
  return rows.map(r => ({
    allocationId: Number(r.allocation_id),
    employeeId: Number(r.employee_id),
    employeeCode: r.employee_code ? String(r.employee_code) : null,
    employeeName: String(r.employee_name || ''),
    allocatedTo: formatAllocatedTo(
      r.employee_code ? String(r.employee_code) : null,
      r.employee_name ? String(r.employee_name) : null,
    ),
    itemId: Number(r.item_id),
    assetCode: String(r.asset_code),
    name: String(r.name),
    status: String(r.status),
    companyId: Number(r.company_id),
    company: String(r.company || ''),
  }));
}

export async function nextAssetCode(db: DbClient, companyId: number, prefix: string) {
  const p = (prefix || 'XX').toUpperCase().slice(0, 8);
  const like = `${p}-%`;
  const row = await db.prepare(
    `SELECT asset_code FROM inventory_items
      WHERE company_id = ? AND upper(asset_code) LIKE upper(?)
      ORDER BY length(asset_code) DESC, upper(asset_code) DESC LIMIT 1`,
  ).bind(companyId, like).first<{ asset_code: string }>();
  let n = 1;
  if (row?.asset_code) {
    const m = String(row.asset_code).match(/-(\d+)\s*$/);
    if (m) n = Number(m[1]) + 1;
  }
  return `${p}-${String(n).padStart(4, '0')}`;
}
