import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { DEFAULT_PAYROLL_POLICY, loadPayrollPolicies, normalizePayrollPolicy, TIME_RE } from '@/app/lib/payroll/policy';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
type Auth = { user: { id: number; email: string; role: string }; scope: number | null };

function requestedCompany(auth: Auth, raw: unknown) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) return { error: 'Choose a company.', status: 400 as const };
  if (auth.scope !== null && auth.scope !== id) return { error: 'Company scope violation.', status: 403 as const };
  return { companyId: id };
}

function validPolicy(raw: unknown) {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Record<string, unknown>;
  return (p.divisorMode === 'calendar' || p.divisorMode === 'fixed')
    && Number.isFinite(Number(p.fixedDivisorDays)) && Number(p.fixedDivisorDays) >= 1 && Number(p.fixedDivisorDays) <= 366
    && typeof p.shiftStart === 'string' && TIME_RE.test(p.shiftStart)
    && typeof p.shiftEnd === 'string' && TIME_RE.test(p.shiftEnd)
    && Number.isInteger(Number(p.graceMinutes)) && Number(p.graceMinutes) >= 0 && Number(p.graceMinutes) <= 240
    && typeof p.halfDayCutoff === 'string' && TIME_RE.test(p.halfDayCutoff)
    && Number.isInteger(Number(p.halfDayGraceMinutes)) && Number(p.halfDayGraceMinutes) >= 0 && Number(p.halfDayGraceMinutes) <= 240
    && (p.rounding === 'nearest_rupee' || p.rounding === 'two_decimals')
    && typeof p.overtimeEnabled === 'boolean'
    && Number.isFinite(Number(p.overtimeMultiplier)) && Number(p.overtimeMultiplier) >= 0 && Number(p.overtimeMultiplier) <= 5;
}

/** Company settings and option catalog used by the payroll calculator. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role === 'employee') return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const company = requestedCompany(auth, new URL(request.url).searchParams.get('companyId'));
  if ('error' in company) return NextResponse.json({ error: company.error }, { status: company.status });

  try {
    const [policies, options, designations, audit] = await Promise.all([
      loadPayrollPolicies(runtime.DB, [company.companyId]),
      runtime.DB.prepare(
        `SELECT id, company_id AS companyId, designation_id AS designationId, name, kind,
                amount_type AS amountType, value, is_taxable AS isTaxable, is_active AS isActive
           FROM salary_options WHERE company_id = ? ORDER BY designation_id, kind, name`,
      ).bind(company.companyId).all<Record<string, unknown>>(),
      runtime.DB.prepare('SELECT id, name FROM designations WHERE company_id = ? AND is_active = 1 ORDER BY name')
        .bind(company.companyId).all<{ id: number; name: string }>(),
      runtime.DB.prepare(
        `SELECT action, old_value AS oldValue, new_value AS newValue, reason,
                changed_by_email AS changedBy, created_at AS createdAt
           FROM payroll_policy_audit WHERE company_id = ? ORDER BY created_at DESC LIMIT 100`,
      ).bind(company.companyId).all<Record<string, unknown>>(),
    ]);
    return NextResponse.json({
      companyId: company.companyId,
      policy: policies.get(company.companyId) ?? DEFAULT_PAYROLL_POLICY,
      options: options.results ?? [],
      designations: designations.results ?? [],
      audit: audit.results ?? [],
    });
  } catch (error) {
    console.error('[GET /api/payroll/settings]', error);
    return NextResponse.json({ error: 'Payroll settings could not be loaded.' }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!['company_admin', 'super_admin'].includes(auth.user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await request.json().catch(() => null) as { companyId?: unknown; policy?: unknown; reason?: unknown } | null;
  const company = requestedCompany(auth, body?.companyId);
  if ('error' in company) return NextResponse.json({ error: company.error }, { status: company.status });
  if (auth.user.role !== 'super_admin') {
    const ent = await loadCompanyEntitlement(company.companyId);
    if (ent?.planCode === 'starter') {
      return NextResponse.json({ error: 'Full payroll rules require Business or Enterprise plan.' }, { status: 403 });
    }
  }
  if (!validPolicy(body?.policy)) return NextResponse.json({ error: 'Payroll policy contains an invalid value.' }, { status: 400 });
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!reason) return NextResponse.json({ error: 'Enter a reason for changing company payroll rules.' }, { status: 400 });

  const policy = normalizePayrollPolicy(body!.policy);
  const old = (await loadPayrollPolicies(runtime.DB, [company.companyId])).get(company.companyId) ?? DEFAULT_PAYROLL_POLICY;
  const now = Date.now();
  const saveRule = (key: string, value: unknown) => runtime.DB.prepare(
    `INSERT INTO company_rules (company_id, rule_key, rule_value, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE rule_value = VALUES(rule_value),
       updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
  ).bind(company.companyId, key, JSON.stringify(value), auth.user.email, now);
  try {
    await runtime.DB.batch([
      saveRule('payroll.policy', policy),
      // Keep existing Attendance Settings consumers in sync with the same company rule values.
      saveRule('attendance.shift_start', policy.shiftStart),
      saveRule('attendance.shift_end', policy.shiftEnd),
      saveRule('attendance.grace_minutes', policy.graceMinutes),
      saveRule('attendance.half_day_cutoff', policy.halfDayCutoff),
      saveRule('attendance.half_day_grace_minutes', policy.halfDayGraceMinutes),
      runtime.DB.prepare(
        `INSERT INTO payroll_policy_audit (company_id, action, old_value, new_value, reason, changed_by, changed_by_email, created_at)
         VALUES (?, 'policy_updated', ?, ?, ?, ?, ?, ?)`,
      ).bind(company.companyId, JSON.stringify(old), JSON.stringify(policy), reason, auth.user.id, auth.user.email, now),
    ]);
    return NextResponse.json({ success: true, policy });
  } catch (error) {
    console.error('[PUT /api/payroll/settings]', error);
    return NextResponse.json({ error: 'Payroll settings could not be saved.' }, { status: 500 });
  }
}

/** Add/update/deactivate a company salary component. Deactivation preserves history. */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!['company_admin', 'super_admin'].includes(auth.user.role)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const company = requestedCompany(auth, body?.companyId);
  if ('error' in company) return NextResponse.json({ error: company.error }, { status: company.status });
  if (auth.user.role !== 'super_admin') {
    const ent = await loadCompanyEntitlement(company.companyId);
    if (ent?.planCode === 'starter') {
      return NextResponse.json({ error: 'Full payroll rules require Business or Enterprise plan.' }, { status: 403 });
    }
  }
  const id = Number(body?.id || 0);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const kind = body?.kind;
  const amountType = body?.amountType;
  const value = Number(body?.value);
  const designationId = body?.designationId == null || body.designationId === '' ? null : Number(body.designationId);
  const isTaxable = body?.isTaxable === true;
  const active = body?.isActive !== false;
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (!name || name.length > 80 || !['allowance', 'deduction', 'tax'].includes(String(kind))
      || !['fixed', 'percent'].includes(String(amountType)) || !Number.isFinite(value) || value < 0
      || (amountType === 'percent' && value > 100) || (designationId !== null && (!Number.isInteger(designationId) || designationId < 1))) {
    return NextResponse.json({ error: 'Enter a valid component name, type, and non-negative amount.' }, { status: 400 });
  }
  if (!reason) return NextResponse.json({ error: 'Enter a reason for changing this salary component.' }, { status: 400 });
  try {
    if (designationId !== null) {
      const designation = await runtime.DB.prepare('SELECT id FROM designations WHERE id = ? AND company_id = ?')
        .bind(designationId, company.companyId).first();
      if (!designation) return NextResponse.json({ error: 'Designation does not belong to this company.' }, { status: 400 });
    }
    const old = id ? await runtime.DB.prepare('SELECT * FROM salary_options WHERE id = ? AND company_id = ?')
      .bind(id, company.companyId).first<Record<string, unknown>>() : null;
    if (id && !old) return NextResponse.json({ error: 'Salary component not found.' }, { status: 404 });
    const now = Date.now();
    const newValue = { name, kind, amountType, value, designationId, isTaxable, isActive: active };
    const writes = id
      ? [runtime.DB.prepare(
          `UPDATE salary_options SET designation_id = ?, name = ?, kind = ?, amount_type = ?, value = ?, is_taxable = ?, is_active = ?
            WHERE id = ? AND company_id = ?`,
        ).bind(designationId, name, kind, amountType, value, isTaxable ? 1 : 0, active ? 1 : 0, id, company.companyId)]
      : [runtime.DB.prepare(
          `INSERT INTO salary_options (company_id, designation_id, name, kind, amount_type, value, is_taxable, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(company.companyId, designationId, name, kind, amountType, value, isTaxable ? 1 : 0, active ? 1 : 0)];
    writes.push(runtime.DB.prepare(
      `INSERT INTO payroll_policy_audit (company_id, action, old_value, new_value, reason, changed_by, changed_by_email, created_at)
       VALUES (?, 'salary_option_updated', ?, ?, ?, ?, ?, ?)`,
    ).bind(company.companyId, old ? JSON.stringify(old) : null, JSON.stringify(newValue), reason, auth.user.id, auth.user.email, now));
    await runtime.DB.batch(writes);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[POST /api/payroll/settings]', error);
    return NextResponse.json({ error: 'Salary component could not be saved.' }, { status: 500 });
  }
}
