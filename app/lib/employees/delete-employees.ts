import type { DbClient } from '@/db';
/**
 * Permanently deletes employees and every HRM record that belongs to them
 * (punches, attendance, leaves, payslips, warnings, documents, login accounts).
 * Tables that don't exist in this database are skipped.
 */
async function tryRun(db: DbClient, sql: string, ...values: unknown[]) {
  try {
    const result = await db.prepare(sql).bind(...values).run();
    return result.meta?.changes ?? 0;
  } catch (error) {
    if (/no such (table|column)|doesn't exist|Unknown column/i.test(String((error as Error)?.message))) return 0;
    throw error;
  }
}

export async function deleteEmployees(db: DbClient, ids: number[], opts: { includePayroll?: boolean } = {}): Promise<number> {
  const clean = Array.from(new Set(ids.map(Number).filter(n => Number.isInteger(n) && n > 0)));
  if (!clean.length) return 0;
  const ph = clean.map(() => '?').join(',');

  // Payroll history and salary/audit records are never deleted: such employees must be marked inactive instead.
  const history = await db.prepare(
    `SELECT e.id, e.full_name FROM employees e
      WHERE e.id IN (${ph})
        AND (EXISTS (SELECT 1 FROM salary_records s WHERE s.employee_id = e.id AND lower(s.status) = 'processed')
          OR EXISTS (SELECT 1 FROM payroll_audit a WHERE a.employee_id = e.id)
          OR EXISTS (SELECT 1 FROM employee_salary h WHERE h.employee_id = e.id))`,
  ).bind(...clean).all<{ id: number; full_name: string }>().catch(() => ({ results: [] as { id: number; full_name: string }[] }));
  if (history.results.length && !opts.includePayroll) {
    const names = history.results.map(r => r.full_name || `#${r.id}`).slice(0, 5).join(', ');
    throw new Error(`Cannot delete ${names}: they have salary or payroll history. Mark them inactive instead.`);
  }
  const IDS = `(${ph})`;
  const USERS = `(SELECT id FROM users WHERE employee_id IN ${IDS})`;

  // Children first, the employee row last.
  await tryRun(db, `UPDATE employees SET reporting_manager_id = NULL WHERE reporting_manager_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM user_sessions WHERE user_id IN ${USERS}`, ...clean);
  await tryRun(db, `DELETE FROM password_resets WHERE user_id IN ${USERS}`, ...clean);
  await tryRun(db, `DELETE FROM leave_approvers WHERE approver_user_id IN ${USERS}`, ...clean);
  await tryRun(db, `DELETE FROM notifications WHERE user_id IN ${USERS}`, ...clean);
  await tryRun(db, `DELETE FROM notifications WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM notification_log WHERE employee_id IN ${IDS} OR warning_id IN (SELECT id FROM warnings WHERE employee_id IN ${IDS})`, ...clean, ...clean);
  await tryRun(db, `DELETE FROM notification_preferences WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM warnings WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM announcement_recipients WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM attendance_corrections WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM leave_balance_audits WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM leave_balances WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM leave_approvers WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM leave_requests WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM salary_revisions WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM salary_records WHERE employee_id IN ${IDS}`, ...clean);
  if (opts.includePayroll) {
    // Only after the admin confirmed twice (or when deleting an inactive employee): salary setup & payroll audit trail go too.
    await tryRun(db, `DELETE FROM employee_salary WHERE employee_id IN ${IDS}`, ...clean);
    await tryRun(db, `DELETE FROM payroll_audit WHERE employee_id IN ${IDS}`, ...clean);
  }
  await tryRun(db, `DELETE FROM employee_status_history WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM loan_repayments WHERE loan_id IN (SELECT id FROM employee_loans WHERE employee_id IN ${IDS})`, ...clean);
  await tryRun(db, `DELETE FROM employee_loans WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM inventory_allocations WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM performance_feedback WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM performance_kpis WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM performance_reviews WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM employee_documents WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM employee_photos WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM attendance WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM biometric_punches WHERE employee_id IN ${IDS}`, ...clean);
  await tryRun(db, `DELETE FROM users WHERE employee_id IN ${IDS}`, ...clean);

  // Catch any remaining tables referencing employees.id in MySQL (in up to 3 passes for parent/child order).
  try {
    const fkRows = (
      await db
        .prepare(
          `SELECT TABLE_NAME AS table_name, COLUMN_NAME AS column_name
             FROM information_schema.KEY_COLUMN_USAGE
            WHERE TABLE_SCHEMA = DATABASE()
              AND REFERENCED_TABLE_NAME = 'employees'
              AND TABLE_NAME <> 'employees'`,
        )
        .all<{ table_name: string; column_name: string }>()
    ).results ?? [];
    let pending = fkRows.filter(r => r.table_name !== 'employee_salary' && r.table_name !== 'payroll_audit' || opts.includePayroll);
    for (let pass = 0; pass < 3 && pending.length > 0; pass++) {
      const next: typeof pending = [];
      for (const fk of pending) {
        const t = fk.table_name.replace(/`/g, '');
        const col = fk.column_name.replace(/`/g, '');
        try {
          await db.prepare(`DELETE FROM \`${t}\` WHERE \`${col}\` IN ${IDS}`).bind(...clean).run();
        } catch {
          next.push(fk);
        }
      }
      pending = next;
    }
  } catch {
    // Ignore if information_schema is unavailable.
  }

  const result = await db.prepare(`DELETE FROM employees WHERE id IN ${IDS}`).bind(...clean).run();
  return result.meta?.changes ?? 0;
}

/** True if any of these employees has an HR admin / super admin login (those are never auto-deleted). */
export async function adminEmployeeIds(db: DbClient, ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await db.prepare(
    `SELECT DISTINCT employee_id AS id FROM users
      WHERE employee_id IN (${ids.map(() => '?').join(',')}) AND role IN ('super_admin', 'company_admin')`,
  ).bind(...ids).all<{ id: number }>();
  return rows.results.map(r => Number(r.id));
}
