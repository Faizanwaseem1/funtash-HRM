import { NextResponse } from 'next/server';
import { companyScope, requireDeviceAdmin, runtime } from '@/app/lib/biometric/device-store';
import { adminEmployeeIds, deleteEmployees } from '@/app/lib/employees/delete-employees';

/**
 * Employees that came from a biometric machine but have no punches left in HRM
 * (e.g. their device was deleted). HR admins are never listed.
 */
const ORPHANS = `SELECT e.id, e.employee_code, e.full_name, e.biometric_code, e.created_at, c.name AS company_name
  FROM employees e LEFT JOIN companies c ON c.id = e.company_id
 WHERE e.biometric_code IS NOT NULL AND trim(e.biometric_code) <> ''
   AND NOT EXISTS (SELECT 1 FROM biometric_punches p WHERE p.employee_id = e.id)
   AND NOT EXISTS (SELECT 1 FROM users u WHERE u.employee_id = e.id AND u.role IN ('super_admin', 'company_admin'))`;

export async function GET(request: Request) {
  const guard = await requireDeviceAdmin(request);
  if (!guard.ok) return guard.response;
  const scope = companyScope(guard.ctx.user);
  const rows = scope == null
    ? await runtime.DB.prepare(ORPHANS + ' ORDER BY e.full_name').all<Record<string, unknown>>()
    : await runtime.DB.prepare(ORPHANS + ' AND e.company_id = ? ORDER BY e.full_name').bind(scope).all<Record<string, unknown>>();
  return NextResponse.json({
    employees: rows.results.map(r => ({
      id: Number(r.id),
      employeeCode: String(r.employee_code ?? ''),
      name: String(r.full_name ?? ''),
      biometricCode: String(r.biometric_code ?? ''),
      companyName: String(r.company_name ?? ''),
      createdAt: r.created_at == null ? null : Number(r.created_at),
    })),
  });
}

/** POST { ids: number[] } — deletes the selected leftover employees (re-checked on the server). */
export async function POST(request: Request) {
  const guard = await requireDeviceAdmin(request);
  if (!guard.ok) return guard.response;
  let ids: number[] = [];
  try {
    ids = ((await request.json()) as { ids?: unknown[] }).ids?.map(Number).filter(n => Number.isInteger(n) && n > 0) ?? [];
  } catch {
    // fall through
  }
  if (!ids.length) return NextResponse.json({ error: 'Select at least one employee.' }, { status: 400 });

  const scope = companyScope(guard.ctx.user);
  const idPlaceholders = ids.map(() => '?').join(',');
  const allowed = await runtime.DB.prepare(
    ORPHANS + ` AND e.id IN (${idPlaceholders})` + (scope == null ? '' : ' AND e.company_id = ?'),
  ).bind(...(scope == null ? ids : [...ids, scope])).all<{ id: number }>();
  const safeIds = allowed.results.map(r => Number(r.id));
  if (!safeIds.length) {
    return NextResponse.json({ deleted: 0, skipped: ids.length, kept: [], message: '0 deleted.' });
  }
  const safePlaceholders = safeIds.map(() => '?').join(',');
  const blocked = new Set(await adminEmployeeIds(runtime.DB, safeIds));
  // People with payroll history are kept (marked inactive) — skip them instead of failing the whole batch.
  const history = await runtime.DB.prepare(
    `SELECT e.id, e.full_name FROM employees e
      WHERE e.id IN (${safePlaceholders})
        AND (EXISTS (SELECT 1 FROM salary_records s WHERE s.employee_id = e.id AND lower(s.status) = 'processed')
          OR EXISTS (SELECT 1 FROM payroll_audit a WHERE a.employee_id = e.id)
          OR EXISTS (SELECT 1 FROM employee_salary h WHERE h.employee_id = e.id))`,
  ).bind(...safeIds).all<{ id: number; full_name: string }>().catch(() => ({ results: [] as { id: number; full_name: string }[] }));
  for (const h of history.results) blocked.add(Number(h.id));
  const historyIds = history.results.map(h => Number(h.id));
  if (historyIds.length) {
    await runtime.DB.prepare(
      `UPDATE employees SET status = 'inactive' WHERE id IN (${historyIds.map(() => '?').join(',')})`,
    ).bind(...historyIds).run();
  }
  try {
    const deleted = await deleteEmployees(runtime.DB, safeIds.filter(id => !blocked.has(id)));
    return NextResponse.json({
      deleted,
      skipped: ids.length - deleted,
      kept: history.results.map(h => h.full_name),
      message: `${deleted} deleted.` + (history.results.length ? ` Kept (payroll history, marked inactive): ${history.results.map(h => h.full_name).join(', ')}.` : ''),
    });
  } catch (error) {
    return NextResponse.json({ error: 'Delete failed: ' + String((error as Error)?.message || error).slice(0, 300) }, { status: 500 });
  }
}
