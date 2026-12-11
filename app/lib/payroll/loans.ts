/**
 * Employee loans, support and payroll.
 *  - Loan / repayable support: each active one (start month reached, "Deduct from salary" = Yes) takes its installment,
 *    never more than what is left on it and never more than the remaining net pay. No interest.
 *  - Non-repayable support (e.g. Welcome bonus): added to the salary of its month (start_month), never repaid.
 *  - "Deduct from salary: No" = status 'paused' (nothing is deducted until switched back on).
 *  - Processing a month saves one loan_repayments row per loan and the month's support amount on the salary record;
 *    a loan closes when fully repaid.
 *  - Reopening a month removes that month's repayments (and re-opens loans it had closed).
 * Works on top of the payroll engine's rows, so the engine itself is unchanged.
 */

export const LOAN_REASONS = ['Financial', 'Matrimonial', 'Medical', 'Education', 'Housing', 'Other'] as const;
export const SUPPORT_REASONS = ['Welcome bonus', 'Medical', 'Matrimonial', 'Education', 'Bereavement', 'Housing', 'Other'] as const;

export type LoanLine = {
  loanId: number;
  reason: string;
  kind?: string;
  amount: number; // deducted this month
  total: number; // loan amount
  remaining: number; // left after this month
};

export type SupportLine = { id: number; reason: string; amount: number };

type Row = { employeeId: number; status: string; netSalary: number };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Loan lines already saved for a processed month. */
async function processedLines(db: D1Database, employeeIds: number[], month: string) {
  const out = new Map<number, LoanLine[]>();
  if (!employeeIds.length) return out;
  const res = await db.prepare(
    `SELECT r.employee_id, r.loan_id, r.amount, l.reason, COALESCE(l.kind, 'loan') AS kind, l.amount AS total,
            (SELECT COALESCE(SUM(x.amount), 0) FROM loan_repayments x WHERE x.loan_id = r.loan_id AND x.payroll_month <= ?) AS repaid
       FROM loan_repayments r JOIN employee_loans l ON l.id = r.loan_id
      WHERE r.payroll_month = ? AND r.employee_id IN (SELECT value FROM json_each(?))
      ORDER BY r.loan_id`,
  ).bind(month, month, JSON.stringify(employeeIds)).all<Record<string, number | string>>();
  for (const x of res.results ?? []) {
    const id = Number(x.employee_id);
    const list = out.get(id) ?? [];
    list.push({
      loanId: Number(x.loan_id), reason: String(x.reason), kind: String(x.kind), amount: Number(x.amount),
      total: Number(x.total), remaining: r2(Math.max(0, Number(x.total) - Number(x.repaid))),
    });
    out.set(id, list);
  }
  return out;
}

/** Repayable loans / support that are deducted ("Deduct from salary" = Yes), with what was repaid in OTHER months. */
async function openLoans(db: D1Database, employeeIds: number[], month: string) {
  const out = new Map<number, { id: number; reason: string; kind: string; amount: number; installment: number; repaid: number }[]>();
  if (!employeeIds.length) return out;
  const res = await db.prepare(
    `SELECT l.id, l.employee_id, l.reason, COALESCE(l.kind, 'loan') AS kind, l.amount, l.installment,
            (SELECT COALESCE(SUM(r.amount), 0) FROM loan_repayments r WHERE r.loan_id = l.id AND r.payroll_month <> ?) AS repaid
       FROM employee_loans l
      WHERE l.status = 'active' AND COALESCE(l.repayable, 1) = 1 AND l.start_month <= ?
        AND l.employee_id IN (SELECT value FROM json_each(?))
      ORDER BY l.start_month, l.id`,
  ).bind(month, month, JSON.stringify(employeeIds)).all<Record<string, number | string>>();
  for (const x of res.results ?? []) {
    const id = Number(x.employee_id);
    const list = out.get(id) ?? [];
    list.push({ id: Number(x.id), reason: String(x.reason), kind: String(x.kind), amount: Number(x.amount), installment: Number(x.installment), repaid: Number(x.repaid) });
    out.set(id, list);
  }
  return out;
}

/** Non-repayable support paid with this month's salary. */
async function supportFor(db: D1Database, employeeIds: number[], month: string) {
  const out = new Map<number, SupportLine[]>();
  if (!employeeIds.length) return out;
  const res = await db.prepare(
    `SELECT id, employee_id, reason, amount FROM employee_loans
      WHERE COALESCE(repayable, 1) = 0 AND status <> 'cancelled' AND start_month = ?
        AND employee_id IN (SELECT value FROM json_each(?))
      ORDER BY id`,
  ).bind(month, JSON.stringify(employeeIds)).all<Record<string, number | string>>();
  for (const x of res.results ?? []) {
    const id = Number(x.employee_id);
    const list = out.get(id) ?? [];
    list.push({ id: Number(x.id), reason: String(x.reason), amount: r2(Number(x.amount)) });
    out.set(id, list);
  }
  return out;
}

/** Support amounts frozen on processed salary records. */
async function processedSupport(db: D1Database, employeeIds: number[], month: string) {
  const out = new Map<number, number>();
  if (!employeeIds.length) return out;
  const res = await db.prepare(
    `SELECT employee_id, COALESCE(support_amount, 0) AS amount FROM salary_records
      WHERE payroll_month = ? AND status = 'processed' AND employee_id IN (SELECT value FROM json_each(?))`,
  ).bind(month, JSON.stringify(employeeIds)).all<{ employee_id: number; amount: number }>();
  for (const x of res.results ?? []) out.set(Number(x.employee_id), Number(x.amount) || 0);
  return out;
}

export type WithLoans<T> = T & { loanDeduction: number; loanDetails: LoanLine[]; supportAmount: number; supportDetails: SupportLine[] };

/**
 * Adds loanDeduction / loanDetails / supportAmount / supportDetails to payroll rows.
 * Drafts: support is added to netSalary, then loan installments are taken off.
 * Processed rows already have both inside their saved net salary.
 */
export async function applyLoans<T extends Row>(db: D1Database, rows: T[], month: string): Promise<WithLoans<T>[]> {
  const processedIds = rows.filter(r => r.status === 'processed').map(r => Number(r.employeeId));
  const draftIds = rows.filter(r => r.status !== 'processed').map(r => Number(r.employeeId));
  const allIds = rows.map(r => Number(r.employeeId));
  const [done, open, support, frozenSupport] = await Promise.all([
    processedLines(db, processedIds, month),
    openLoans(db, draftIds, month),
    supportFor(db, allIds, month),
    processedSupport(db, processedIds, month),
  ]);

  return rows.map(row => {
    const id = Number(row.employeeId);
    if (row.status === 'processed') {
      const lines = done.get(id) ?? [];
      const loanDeduction = r2(lines.reduce((s, l) => s + l.amount, 0));
      const supportAmount = r2(frozenSupport.get(id) ?? 0);
      const supportDetails = supportAmount ? (support.get(id) ?? []) : [];
      const out = { ...row, loanDeduction, loanDetails: lines, supportAmount, supportDetails } as WithLoans<T> & { liveNetSalary?: number | null; changedSinceProcessed?: boolean };
      // The live recalculation (engine) does not know about loans / support: apply them before comparing.
      if ((loanDeduction || supportAmount) && typeof out.liveNetSalary === 'number') {
        out.liveNetSalary = r2(out.liveNetSalary + supportAmount - loanDeduction);
        out.changedSinceProcessed = r2(out.liveNetSalary) !== r2(Number(out.netSalary));
      }
      return out;
    }
    const supportDetails = support.get(id) ?? [];
    const supportAmount = r2(supportDetails.reduce((s, l) => s + l.amount, 0));
    let available = Math.max(0, (Number(row.netSalary) || 0) + supportAmount);
    const lines: LoanLine[] = [];
    for (const l of open.get(id) ?? []) {
      const left = r2(l.amount - l.repaid);
      if (left <= 0) continue;
      const take = r2(Math.min(l.installment, left, available));
      available = r2(available - take);
      lines.push({ loanId: l.id, reason: l.reason, kind: l.kind, amount: take, total: l.amount, remaining: r2(left - take) });
    }
    const loanDeduction = r2(lines.reduce((s, l) => s + l.amount, 0));
    return { ...row, netSalary: r2(Number(row.netSalary) + supportAmount - loanDeduction), loanDeduction, loanDetails: lines, supportAmount, supportDetails };
  });
}

/** Saves this month's repayments for one employee (on Process) and closes fully repaid loans. */
export async function recordRepayments(db: D1Database, employeeId: number, month: string, lines: LoanLine[]) {
  const now = Date.now();
  const stmts: D1PreparedStatement[] = [];
  for (const l of lines) {
    if (!(l.amount > 0)) continue;
    stmts.push(db.prepare(
      `INSERT INTO loan_repayments (loan_id, employee_id, payroll_month, amount, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(loan_id, payroll_month) DO UPDATE SET amount = excluded.amount, created_at = excluded.created_at`,
    ).bind(l.loanId, employeeId, month, l.amount, now));
    stmts.push(db.prepare(
      `UPDATE employee_loans SET status = 'closed', updated_at = ?
        WHERE id = ? AND status = 'active' AND amount <= (SELECT COALESCE(SUM(amount), 0) + 0.005 FROM loan_repayments WHERE loan_id = ?)`,
    ).bind(now, l.loanId, l.loanId));
  }
  if (stmts.length) await db.batch(stmts);
}

/** Undo a month's repayments (on Reopen). Support stays attached to its month and is re-added when processed again. */
export async function undoRepayments(db: D1Database, employeeIds: number[], month: string) {
  if (!employeeIds.length) return;
  const ids = JSON.stringify(employeeIds);
  await db.batch([
    db.prepare(`DELETE FROM loan_repayments WHERE payroll_month = ? AND employee_id IN (SELECT value FROM json_each(?))`).bind(month, ids),
    db.prepare(
      `UPDATE employee_loans SET status = 'active', updated_at = ?
        WHERE status = 'closed' AND COALESCE(repayable, 1) = 1 AND employee_id IN (SELECT value FROM json_each(?))
          AND amount > (SELECT COALESCE(SUM(amount), 0) + 0.005 FROM loan_repayments WHERE loan_id = employee_loans.id)`,
    ).bind(Date.now(), ids),
    db.prepare(
      `UPDATE salary_records SET support_amount = 0 WHERE payroll_month = ? AND employee_id IN (SELECT value FROM json_each(?))`,
    ).bind(month, ids),
  ]);
}
