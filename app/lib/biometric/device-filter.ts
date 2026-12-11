import type { DbClient } from '@/db';
import { NextResponse } from 'next/server';

/**
 * Shared "device filter" for HRM API routes.
 *
 * Usage in a route:
 *   const filter = await readDeviceFilter(DB, new URL(request.url), auth.scope);
 *   if (!filter.ok) return filter.response;
 *   if (filter.device) { ...add a WHERE condition... }
 *
 *  - No ?deviceId (or ?deviceId=all)  -> filter.device = null  (route behaves exactly as before)
 *  - ?deviceId=abc                     -> 400 "Invalid device."
 *  - Device missing / other company    -> 404 "Device not found."  (a company admin never learns other companies' devices)
 */

export type DeviceFilter = {
  id: number;
  companyId: number;
  name: string;
  /** Employee-code prefix of this device, e.g. "D3-". Empty when the device shares staff with another machine. */
  prefix: string;
};

export type DeviceFilterResult =
  | { ok: true; device: DeviceFilter | null }
  | { ok: false; response: Response };

/**
 * @param scope  the signed-in user's company id, or null for a super admin (sees every company).
 */
export async function readDeviceFilter(db: DbClient, url: URL, scope: number | null): Promise<DeviceFilterResult> {
  const raw = String(url.searchParams.get('deviceId') ?? '').trim();
  if (!raw || raw.toLowerCase() === 'all') return { ok: true, device: null };

  if (!/^\d+$/.test(raw) || Number(raw) <= 0) {
    return { ok: false, response: NextResponse.json({ error: 'Invalid device.' }, { status: 400 }) };
  }

  const row = await db
    .prepare('SELECT id, company_id, name, code_prefix FROM biometric_devices WHERE id = ?')
    .bind(Number(raw))
    .first<{ id: number; company_id: number; name: string; code_prefix: string | null }>();

  if (!row || (scope !== null && Number(row.company_id) !== scope)) {
    return { ok: false, response: NextResponse.json({ error: 'Device not found.' }, { status: 404 }) };
  }

  return {
    ok: true,
    device: {
      id: Number(row.id),
      companyId: Number(row.company_id),
      name: String(row.name || `Device #${row.id}`),
      prefix: String(row.code_prefix || ''),
    },
  };
}

/**
 * SQL condition meaning "this employee belongs to this device" (used from Phase 2 on).
 *  - Device with a prefix (e.g. "D3-"): the employee's biometric_code starts with that prefix.
 *  - Device without a prefix: the employee has punched on this device at least once.
 * `alias` is the employees table alias in the query (default "e").
 */
export function employeeOnDeviceCondition(device: DeviceFilter, alias = 'e'): { sql: string; binds: (string | number)[] } {
  if (device.prefix) {
    return { sql: `substr(${alias}.biometric_code, 1, ?) = ?`, binds: [device.prefix.length, device.prefix] };
  }
  return {
    sql: `${alias}.id IN (SELECT DISTINCT employee_id FROM biometric_punches WHERE device_id = ? AND employee_id IS NOT NULL)`,
    binds: [device.id],
  };
}

/** Ids of every employee on this device (any status). Used to narrow lists the routes build in code. */
export async function employeeIdsOnDevice(db: DbClient, device: DeviceFilter): Promise<Set<number>> {
  const cond = employeeOnDeviceCondition(device, 'e');
  const rows = await db
    .prepare(`SELECT e.id FROM employees e WHERE ${cond.sql}`)
    .bind(...cond.binds)
    .all<{ id: number }>();
  return new Set((rows.results ?? []).map(r => Number(r.id)));
}
