import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { readInactivation, recordStatusChange } from '@/app/lib/employees/inactivation';
import { heldAssets } from '@/app/lib/inventory/queries';
import { checkEmployeeLimit } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

const MAX_IDS = 1000;

/**
 * POST /api/employees/bulk — change many employees at once (Employees page).
 *
 *   { action: 'deactivate', ids: [1, 2, 3], inactivation: { reason, lastWorkingDay, rating, notes } }
 *   { action: 'activate',   ids: [1, 2, 3] }
 *   { action: 'set_company', ids: [1, 2, 3], companyId: 2 }
 *
 *  - HR admins only.
 *  - Company admins can only change employees of their own company, and cannot move people to another company.
 *  - Nobody can deactivate their own employee record.
 *  - Inactive = kept in the database (and on the machine) but left out of attendance views, exports and the
 *    daily email report; their new punches no longer update attendance.
 */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return NextResponse.json({ error: 'Only HR administrators can change employees.' }, { status: 403 });
  }

  let body: { action?: string; ids?: unknown[]; companyId?: unknown; inactivation?: unknown; keepAssets?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const action = String(body.action || '');
  if (!['deactivate', 'activate', 'set_company'].includes(action)) {
    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  }
  let ids = Array.from(new Set((Array.isArray(body.ids) ? body.ids : []).map(Number).filter(n => Number.isInteger(n) && n > 0)));
  if (!ids.length) return NextResponse.json({ error: 'Select at least one employee.' }, { status: 400 });
  if (ids.length > MAX_IDS) return NextResponse.json({ error: `Select at most ${MAX_IDS} employees at a time.` }, { status: 400 });

  // Company admins: only their own company's employees.
  if (auth.scope !== null) {
    const ph = ids.map(() => '?').join(',');
    const r = await runtime.DB.prepare(
      `SELECT id FROM employees WHERE company_id = ? AND id IN (${ph})`,
    ).bind(auth.scope, ...ids).all<{ id: number }>();
    ids = (r.results ?? []).map(x => Number(x.id));
    if (!ids.length) return NextResponse.json({ error: 'None of the selected employees belong to your company.' }, { status: 403 });
  }

  const skipped: string[] = [];

  try {
    if (action === 'deactivate' || action === 'activate') {
      if (action === 'deactivate' && auth.user.employeeId && ids.includes(auth.user.employeeId)) {
        ids = ids.filter(id => id !== auth.user.employeeId);
        skipped.push('your own record');
      }
      if (!ids.length) return NextResponse.json({ error: 'You cannot deactivate your own employee record.' }, { status: 409 });
      // Marking inactive needs a reason and a performance note (saved in the employee's status history).
      const info = action === 'deactivate' ? readInactivation(body.inactivation) : null;
      if (info && !info.ok) return NextResponse.json({ error: info.error }, { status: 400 });
      if (action === 'deactivate' && !body.keepAssets) {
        const held = await heldAssets(runtime.DB, ids);
        if (held.length) {
          return NextResponse.json({
            error: `${held.length} asset(s) are still held by the selected employee(s). Return or mark them lost first, or confirm keep pending.`,
            code: 'HELD_ASSETS',
            held,
          }, { status: 409 });
        }
      }
      const status = action === 'deactivate' ? 'inactive' : 'active';
      const ph = ids.map(() => '?').join(',');
      const toChange = ((await runtime.DB.prepare(
        `SELECT id FROM employees WHERE id IN (${ph}) AND lower(COALESCE(status, 'active')) <> ?`,
      ).bind(...ids, status).all<{ id: number }>()).results ?? []).map(r => Number(r.id));
      if (action === 'activate' && auth.user.role !== 'super_admin' && auth.scope != null && toChange.length > 0) {
        const limit = await checkEmployeeLimit(auth.scope, toChange.length);
        if (!limit.allowed) {
          return NextResponse.json(
            { error: `Cannot activate ${toChange.length} employee(s): limit is ${limit.max} for ${limit.planName || 'your'} plan (${limit.current} active). Pay for extra employee slots or upgrade.` },
            { status: 403 },
          );
        }
      }
      const res = await runtime.DB.prepare(
        `UPDATE employees SET status = ? WHERE id IN (${ph}) AND lower(COALESCE(status, 'active')) <> ?`,
      ).bind(status, ...ids, status).run();
      await recordStatusChange(runtime.DB, toChange, status, info && info.ok ? info.value : null,
        { userId: auth.user.id ?? null, email: auth.user.email ?? null });
      // Employee Portal logins follow the employee: inactive = cannot sign in (and signed out now).
      // Admin logins (Users & Access) are never touched here.
      const now = Date.now();
      await runtime.DB.batch([
        runtime.DB.prepare(
          `UPDATE users SET is_active = ?, updated_at = ? WHERE role = 'employee' AND employee_id IN (${ph})`,
        ).bind(status === 'active' ? 1 : 0, now, ...ids),
        ...(status === 'inactive' ? [runtime.DB.prepare(
          `UPDATE user_sessions SET revoked_at = ? WHERE revoked_at IS NULL
             AND user_id IN (SELECT id FROM users WHERE role = 'employee' AND employee_id IN (${ph}))`,
        ).bind(now, ...ids)] : []),
      ]);
      const changed = Number(res.meta?.changes ?? 0);
      return NextResponse.json({
        success: true,
        action,
        changed,
        unchanged: ids.length - changed,
        skipped,
        message: `${changed} employee${changed === 1 ? '' : 's'} ${status === 'inactive' ? 'deactivated' : 'activated'}`
          + (ids.length - changed ? ` (${ids.length - changed} already ${status})` : '')
          + (skipped.length ? `. Skipped: ${skipped.join(', ')}` : '') + '.',
      });
    }

    // set_company
    if (auth.scope !== null) {
      return NextResponse.json({ error: 'Only a super admin can move employees to another company.' }, { status: 403 });
    }
    const companyId = Number(body.companyId);
    const company = Number.isInteger(companyId) && companyId > 0
      ? await runtime.DB.prepare('SELECT id, name FROM companies WHERE id = ?').bind(companyId).first<{ id: number; name: string }>()
      : null;
    if (!company) return NextResponse.json({ error: 'Choose a company.' }, { status: 400 });

    // Move employees, re-link their designation to the same-named one in the new company (or clear it),
    // and move their logins with them, all in one transaction.
    const ph = ids.map(() => '?').join(',');
    const [res] = await runtime.DB.batch([
      runtime.DB.prepare(
        `UPDATE employees e
           LEFT JOIN designations d1 ON d1.id = e.designation_id
           LEFT JOIN designations d2 ON d2.name = d1.name AND d2.company_id = ?
            SET e.designation_id = d2.id,
                e.company_id = ?
          WHERE e.id IN (${ph}) AND COALESCE(e.company_id, 0) <> ?`,
      ).bind(company.id, company.id, ...ids, company.id),
      runtime.DB.prepare(
        `UPDATE users SET company_id = ? WHERE employee_id IN (${ph}) AND role <> 'super_admin'`,
      ).bind(company.id, ...ids),
    ]);
    const changed = Number(res.meta?.changes ?? 0);
    return NextResponse.json({
      success: true,
      action,
      changed,
      unchanged: ids.length - changed,
      company: company.name,
      message: `${changed} employee${changed === 1 ? '' : 's'} moved to ${company.name}`
        + (ids.length - changed ? ` (${ids.length - changed} were already there)` : '') + '.',
    });
  } catch (error) {
    return NextResponse.json({ error: 'Could not update employees: ' + String((error as Error)?.message || error).slice(0, 200) }, { status: 500 });
  }
}
