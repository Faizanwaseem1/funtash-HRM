import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { LOAN_REASONS, SUPPORT_REASONS } from '@/app/lib/payroll/loans';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

async function isStarterBlocked(role: string, companyId: number | null) {
  if (role === 'super_admin' || !companyId) return false;
  const ent = await loadCompanyEntitlement(companyId);
  return ent?.planCode === 'starter';
}

async function canManage(employeeId: number, scope: number | null) {
  const row = await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?').bind(employeeId).first<{ company_id: number }>();
  return !!row && (scope === null || Number(row.company_id) === scope);
}

async function loanOwner(id: number) {
  return runtime.DB.prepare(
    'SELECT l.employee_id, e.company_id FROM employee_loans l JOIN employees e ON e.id = l.employee_id WHERE l.id = ?',
  ).bind(id).first<{ employee_id: number; company_id: number }>();
}

/** Non-repayable support is "paid" once the payroll month it belongs to is processed. */
async function supportPaid(employeeId: number, month: string) {
  return !!(await runtime.DB.prepare(
    `SELECT 1 FROM salary_records WHERE employee_id = ? AND payroll_month = ? AND status = 'processed'`,
  ).bind(employeeId, month).first());
}

async function listLoans(employeeId: number) {
  const loans = (await runtime.DB.prepare(
    `SELECT l.*, (SELECT COALESCE(SUM(r.amount), 0) FROM loan_repayments r WHERE r.loan_id = l.id) AS repaid,
            EXISTS (SELECT 1 FROM salary_records s WHERE s.employee_id = l.employee_id AND s.payroll_month = l.start_month AND s.status = 'processed') AS month_processed
       FROM employee_loans l WHERE l.employee_id = ? ORDER BY l.created_at DESC`,
  ).bind(employeeId).all<Record<string, any>>()).results ?? [];
  const reps = (await runtime.DB.prepare(
    `SELECT loan_id, payroll_month, amount FROM loan_repayments WHERE employee_id = ? ORDER BY payroll_month`,
  ).bind(employeeId).all<{ loan_id: number; payroll_month: string; amount: number }>()).results ?? [];
  return loans.map(l => {
    const kind = String(l.kind || 'loan');
    const repayable = Number(l.repayable ?? 1) === 1;
    if (!repayable) {
      const paid = Number(l.month_processed) === 1 && l.status !== 'cancelled';
      return {
        id: Number(l.id), kind, repayable, amount: Number(l.amount), reason: String(l.reason), installment: 0,
        startMonth: String(l.start_month), disbursedOn: l.disbursed_on || null, notes: l.notes || '',
        status: l.status === 'cancelled' ? 'cancelled' : paid ? 'paid' : 'scheduled',
        repaid: 0, remaining: 0, monthsLeft: 0, createdAt: Number(l.created_at), createdBy: l.created_by_email || '', repayments: [],
      };
    }
    const repaid = Number(l.repaid || 0);
    const remaining = Math.max(0, Math.round((Number(l.amount) - repaid) * 100) / 100);
    return {
      id: Number(l.id),
      kind,
      repayable,
      amount: Number(l.amount),
      reason: String(l.reason),
      installment: Number(l.installment),
      startMonth: String(l.start_month),
      disbursedOn: l.disbursed_on || null,
      notes: l.notes || '',
      status: String(l.status),
      repaid,
      remaining,
      monthsLeft: remaining > 0 && Number(l.installment) > 0 ? Math.ceil(remaining / Number(l.installment)) : 0,
      createdAt: Number(l.created_at),
      createdBy: l.created_by_email || '',
      repayments: reps.filter(r => Number(r.loan_id) === Number(l.id)).map(r => ({ month: r.payroll_month, amount: Number(r.amount) })),
    };
  });
}

/* GET ?employeeId=N — admins: that employee's loans. Employees: their own loans. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (await isStarterBlocked(auth.user.role, auth.scope ?? auth.user.companyId ?? null)) {
    return NextResponse.json({ error: 'Loans & Support require Business or Enterprise plan.' }, { status: 403 });
  }
  if (!isAdmin(auth.user.role)) {
    const own = auth.employeeScope ?? auth.user.employeeId;
    if (!own) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
    return NextResponse.json({ loans: await listLoans(Number(own)) });
  }
  const employeeId = Number(new URL(request.url).searchParams.get('employeeId'));
  if (!Number.isFinite(employeeId) || employeeId <= 0) return NextResponse.json({ error: 'employeeId is required.' }, { status: 400 });
  if (!(await canManage(employeeId, auth.scope))) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  return NextResponse.json({ loans: await listLoans(employeeId) });
}

/* POST { employeeId, kind?: 'loan'|'support', repayable?: boolean, deduct?: boolean, amount, reason, installment, startMonth, disbursedOn?, notes? }
   Non-repayable support: added to the salary of startMonth (installment ignored). deduct=false saves it as 'paused'. */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (await isStarterBlocked(auth.user.role, auth.scope ?? auth.user.companyId ?? null)) {
    return NextResponse.json({ error: 'Loans & Support require Business or Enterprise plan.' }, { status: 403 });
  }
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can add loans.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const employeeId = Number(b.employeeId);
  const kind = b.kind === 'support' ? 'support' : 'loan';
  const repayable = kind === 'loan' ? true : b.repayable !== false;
  const deduct = b.deduct !== false;
  const amount = Math.round(Number(b.amount) * 100) / 100;
  const installment = repayable ? Math.round(Number(b.installment) * 100) / 100 : amount;
  const reason = String(b.reason ?? '').trim();
  const startMonth = String(b.startMonth ?? '');
  const disbursedOn = String(b.disbursedOn ?? '').trim();
  const notes = String(b.notes ?? '').trim().slice(0, 1000);

  if (!Number.isFinite(employeeId) || employeeId <= 0 || !(await canManage(employeeId, auth.scope))) {
    return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  }
  if (!(amount > 0)) return NextResponse.json({ error: 'Enter the amount.' }, { status: 400 });
  if (!(installment > 0) || installment > amount) return NextResponse.json({ error: 'Monthly installment must be above 0 and not more than the amount.' }, { status: 400 });
  const reasons = (kind === 'support' ? SUPPORT_REASONS : LOAN_REASONS) as readonly string[];
  if (!reasons.includes(reason)) return NextResponse.json({ error: 'Choose a reason.' }, { status: 400 });
  if (!MONTH.test(startMonth)) return NextResponse.json({ error: repayable ? 'Choose the month the deduction starts.' : 'Choose the salary month it is paid with.' }, { status: 400 });
  if (disbursedOn && !/^\d{4}-\d{2}-\d{2}$/.test(disbursedOn)) return NextResponse.json({ error: 'Payment date is not valid.' }, { status: 400 });

  const processed = await runtime.DB.prepare(
    `SELECT 1 FROM salary_records WHERE employee_id = ? AND payroll_month = ? AND status = 'processed'`,
  ).bind(employeeId, startMonth).first();
  if (processed) {
    return NextResponse.json({ error: `Payroll for ${startMonth} is already processed. Choose a later month, or reopen ${startMonth} first.` }, { status: 409 });
  }

  await runtime.DB.prepare(
    `INSERT INTO employee_loans (employee_id, kind, repayable, amount, reason, installment, start_month, disbursed_on, notes, status, created_by, created_by_email, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(employeeId, kind, repayable ? 1 : 0, amount, reason, installment, startMonth, disbursedOn || null, notes || null,
    repayable && !deduct ? 'paused' : 'active', auth.user.id ?? null, auth.user.email ?? null, Date.now(), Date.now()).run();

  return NextResponse.json({ ok: true, loans: await listLoans(employeeId) });
}

/* PATCH { id, installment?, status?: 'active'|'paused'|'cancelled', notes? } */
export async function PATCH(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (await isStarterBlocked(auth.user.role, auth.scope ?? auth.user.companyId ?? null)) {
    return NextResponse.json({ error: 'Loans & Support require Business or Enterprise plan.' }, { status: 403 });
  }
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can change loans.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(b.id);
  const owner = Number.isFinite(id) && id > 0 ? await loanOwner(id) : null;
  if (!owner || (auth.scope !== null && Number(owner.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Loan not found.' }, { status: 404 });
  }
  const loan = await runtime.DB.prepare(
    `SELECT l.*, (SELECT COALESCE(SUM(amount), 0) FROM loan_repayments WHERE loan_id = l.id) AS repaid FROM employee_loans l WHERE l.id = ?`,
  ).bind(id).first<Record<string, any>>();
  if (!loan) return NextResponse.json({ error: 'Loan not found.' }, { status: 404 });
  if (loan.status === 'closed') return NextResponse.json({ error: 'This loan is fully repaid and closed.' }, { status: 409 });
  if (Number(loan.repayable ?? 1) === 0) {
    // Non-repayable support: only notes, or cancel before its month is paid.
    if (b.installment !== undefined || (b.status !== undefined && b.status !== 'cancelled')) {
      return NextResponse.json({ error: 'Non-repayable support is not deducted from salary.' }, { status: 400 });
    }
    if (b.status === 'cancelled' && (await supportPaid(Number(owner.employee_id), String(loan.start_month)))) {
      return NextResponse.json({ error: `Already paid with the ${loan.start_month} salary. Reopen ${loan.start_month} first.` }, { status: 409 });
    }
  }

  const remaining = Number(loan.amount) - Number(loan.repaid);
  let installment = Number(loan.installment);
  if (b.installment !== undefined) {
    installment = Math.round(Number(b.installment) * 100) / 100;
    if (!(installment > 0)) return NextResponse.json({ error: 'Installment must be above 0.' }, { status: 400 });
    if (installment > Number(loan.amount)) return NextResponse.json({ error: 'Installment cannot be more than the loan amount.' }, { status: 400 });
  }
  let status = String(loan.status);
  if (b.status !== undefined) {
    status = String(b.status);
    if (!['active', 'paused', 'cancelled'].includes(status)) return NextResponse.json({ error: 'Unknown status.' }, { status: 400 });
    if (status === 'active' && remaining <= 0) status = 'closed';
  }
  const notes = b.notes !== undefined ? String(b.notes ?? '').trim().slice(0, 1000) : loan.notes;

  await runtime.DB.prepare('UPDATE employee_loans SET installment = ?, status = ?, notes = ?, updated_at = ? WHERE id = ?')
    .bind(installment, status, notes || null, Date.now(), id).run();
  return NextResponse.json({ ok: true, loans: await listLoans(Number(owner.employee_id)) });
}

/* DELETE ?id=N — only loans with no repayments yet (entered by mistake). */
export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (await isStarterBlocked(auth.user.role, auth.scope ?? auth.user.companyId ?? null)) {
    return NextResponse.json({ error: 'Loans & Support require Business or Enterprise plan.' }, { status: 403 });
  }
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can delete loans.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  const owner = Number.isFinite(id) && id > 0 ? await loanOwner(id) : null;
  if (!owner || (auth.scope !== null && Number(owner.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Loan not found.' }, { status: 404 });
  }
  if (await runtime.DB.prepare('SELECT 1 FROM loan_repayments WHERE loan_id = ? LIMIT 1').bind(id).first()) {
    return NextResponse.json({ error: 'Installments were already deducted for this loan. Cancel it instead of deleting.' }, { status: 409 });
  }
  const row = await runtime.DB.prepare('SELECT repayable, start_month FROM employee_loans WHERE id = ?').bind(id).first<{ repayable: number; start_month: string }>();
  if (row && Number(row.repayable ?? 1) === 0 && (await supportPaid(Number(owner.employee_id), row.start_month))) {
    return NextResponse.json({ error: `Already paid with the ${row.start_month} salary. Reopen ${row.start_month} first.` }, { status: 409 });
  }
  await runtime.DB.prepare('DELETE FROM employee_loans WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true, loans: await listLoans(Number(owner.employee_id)) });
}
