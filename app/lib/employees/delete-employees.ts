/**
 * Permanently deletes employees and every HRM record that belongs to them
 * (punches, attendance, leaves, payslips, warnings, documents, login accounts).
 * Tables that don't exist in this database are skipped.
 */
async function tryRun(db: D1Database, sql: string, ...values: unknown[]) {
  try {
    const result = await db.prepare(sql).bind(...values).run();
    return result.meta?.changes ?? 0;
  } catch (error) {
    if (/no such (table|column)/i.test(String((error as Error)?.message))) return 0;
    throw error;
  }
}

export async function deleteEmployees(db: D1Database, ids: number[], opts: { includePayroll?: boolean } = {}): Promise<number> {
  const clean = Array.from(new Set(ids.map(Number).filter(n => Number.isInteger(n) && n > 0)));
  if (!clean.length) return 0;
  const list = JSON.stringify(clean);

  // Payroll history and salary/audit records are never deleted: such employees must be marked inactive instead.
  const history = await db.prepare(
    `SELECT e.id, e.full_name FROM employees e
      WHERE e.id IN (SELECT value FROM json_each(?))
        AND (EXISTS (SELECT 1 FROM salary_records s WHERE s.employee_id = e.id AND lower(s.status) = 'processed')
          OR EXISTS (SELECT 1 FROM payroll_audit a WHERE a.employee_id = e.id)
          OR EXISTS (SELECT 1 FROM employee_salary h WHERE h.employee_id = e.id))`,
  ).bind(list).all<{ id: number; full_name: string }>().catch(() => ({ results: [] as { id: number; full_name: string }[] }));
  if (history.results.length && !opts.includePayroll) {
    const names = history.results.map(r => r.full_name || `#${r.id}`).slice(0, 5).join(', ');
    throw new Error(`Cannot delete ${names}: they have salary or payroll history. Mark them inactive instead.`);
  }
  const IDS = '(SELECT value FROM json_each(?))';
  const USERS = `(SELECT id FROM users WHERE employee_id IN ${IDS})`;

  // Children first, the employee row last.
  await tryRun(db, `DELETE FROM user_sessions WHERE user_id IN ${USERS}`, list);
  await tryRun(db, `DELETE FROM password_resets WHERE user_id IN ${USERS}`, list);
  await tryRun(db, `DELETE FROM leave_approvers WHERE approver_user_id IN ${USERS}`, list);
  await tryRun(db, `DELETE FROM notifications WHERE user_id IN ${USERS}`, list);
  await tryRun(db, `DELETE FROM notifications WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM notification_log WHERE employee_id IN ${IDS} OR warning_id IN (SELECT id FROM warnings WHERE employee_id IN ${IDS})`, list, list);
  await tryRun(db, `DELETE FROM notification_preferences WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM warnings WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM announcement_recipients WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM attendance_corrections WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM leave_balance_audits WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM leave_balances WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM leave_approvers WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM leave_requests WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM salary_revisions WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM salary_records WHERE employee_id IN ${IDS}`, list);
  if (opts.includePayroll) {
    // Only after the admin confirmed twice: their salary setup and payroll audit trail go too.
    await tryRun(db, `DELETE FROM employee_salary WHERE employee_id IN ${IDS}`, list);
    await tryRun(db, `DELETE FROM payroll_audit WHERE employee_id IN ${IDS}`, list);
  }
  await tryRun(db, `DELETE FROM employee_documents WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM employee_photos WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM attendance WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM biometric_punches WHERE employee_id IN ${IDS}`, list);
  await tryRun(db, `DELETE FROM users WHERE employee_id IN ${IDS}`, list);
  const result = await db.prepare(`DELETE FROM employees WHERE id IN ${IDS}`).bind(list).run();
  return result.meta?.changes ?? 0;
}

/** True if any of these employees has an HR admin / super admin login (those are never auto-deleted). */
export async function adminEmployeeIds(db: D1Database, ids: number[]): Promise<number[]> {
  if (!ids.length) return [];
  const rows = await db.prepare(
    `SELECT DISTINCT employee_id AS id FROM users
      WHERE employee_id IN (SELECT value FROM json_each(?)) AND role IN ('super_admin', 'company_admin')`,
  ).bind(JSON.stringify(ids)).all<{ id: number }>();
  return rows.results.map(r => Number(r.id));
}
