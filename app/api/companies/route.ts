import { NextResponse } from 'next/server';
import { checkPasswordStrength, hashPassword, verifyPassword } from '@/app/lib/auth/password';
import { EMAIL_RE } from '@/app/lib/auth/users-admin';
import {
  COMPANY_SELECT, canEditCompany, companyRuntime as rt, forbid, initialsOf, publicCompany, requireCompanyUser,
  validateCompany, type CompanyInput,
} from '@/app/lib/companies/store';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

async function companyParentId(companyId: number): Promise<number | null> {
  const row = await rt.DB.prepare('SELECT parent_company_id FROM companies WHERE id = ?')
    .bind(companyId).first<{ parent_company_id: number | null }>().catch(() => null);
  return row?.parent_company_id == null ? null : Number(row.parent_company_id);
}

const PRIMARY_KEY = 'primary_company_id';

/** Primary company: the one chosen by the admin (saved in app_settings), else the oldest company. */
async function primaryCompanyId() {
  const saved = await rt.DB.prepare(
    'SELECT c.id FROM app_settings s JOIN companies c ON c.id = CAST(s.value AS SIGNED) WHERE s.key = ?',
  ).bind(PRIMARY_KEY).first<{ id: number }>().catch(() => null);
  if (saved?.id) return Number(saved.id);
  const row = await rt.DB.prepare('SELECT MIN(id) AS id FROM companies').first<{ id: number | null }>();
  return row?.id ?? null;
}

async function setPrimary(id: number) {
  await rt.DB.prepare('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)')
    .bind(PRIMARY_KEY, String(id)).run();
}

/** GET /api/companies — super admins see all companies; enterprise admins see their group; others see only their own. */
export async function GET(request: Request) {
  const guard = await requireCompanyUser(request);
  if (!guard.ok) return guard.response;
  const user = guard.ctx.user;
  try {
    let rows;
    if (user.role === 'super_admin') {
      rows = await rt.DB.prepare(COMPANY_SELECT + ' ORDER BY c.id').all<Record<string, unknown>>();
    } else if (user.role === 'company_admin' && user.companyId) {
      const ent = await loadCompanyEntitlement(user.companyId);
      const parentId = await companyParentId(user.companyId);
      if (ent?.planCode === 'enterprise' && parentId == null) {
        rows = await rt.DB.prepare(COMPANY_SELECT + ' WHERE (c.id = ? OR c.parent_company_id = ?) ORDER BY c.id')
          .bind(user.companyId, user.companyId).all<Record<string, unknown>>();
      } else {
        rows = await rt.DB.prepare(COMPANY_SELECT + ' WHERE c.id = ? ORDER BY c.id').bind(user.companyId).all<Record<string, unknown>>();
      }
    } else {
      rows = await rt.DB.prepare(COMPANY_SELECT + ' WHERE c.id = ? ORDER BY c.id').bind(user.companyId ?? -1).all<Record<string, unknown>>();
    }
    const primary = await primaryCompanyId();
    return NextResponse.json({ companies: rows.results.map(r => publicCompany(r, primary)) });
  } catch (error) {
    return NextResponse.json({ error: 'Companies could not be loaded: ' + ((error as Error)?.message || 'unknown error') }, { status: 500 });
  }
}

/** POST /api/companies — create a company (super admin, or enterprise admin under their own group). */
export async function POST(request: Request) {
  const guard = await requireCompanyUser(request);
  if (!guard.ok) return guard.response;
  const user = guard.ctx.user;
  let groupParentId: number | null = null;
  let parentSub: Awaited<ReturnType<typeof loadCompanyEntitlement>> = null;
  if (user.role !== 'super_admin') {
    if (user.role !== 'company_admin' || !user.companyId) {
      return forbid('Only a super admin or Enterprise group admin can add companies.');
    }
    parentSub = await loadCompanyEntitlement(user.companyId);
    if (parentSub?.planCode !== 'enterprise' || parentSub.isBlocked) {
      return forbid('Adding multiple companies under one group requires an active Enterprise plan.');
    }
    const parentId = await companyParentId(user.companyId);
    if (parentId != null) {
      return forbid('Sub-admins cannot add companies. Only the head company admin can add group companies.');
    }
    groupParentId = user.companyId;
  }

  let body: CompanyInput & { parentCompanyId?: number | string | null; subAdminEmail?: string; subAdminPassword?: string; subAdminName?: string };
  try {
    body = (await request.json()) as CompanyInput & { parentCompanyId?: number | string | null; subAdminEmail?: string; subAdminPassword?: string; subAdminName?: string };
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  if (user.role === 'super_admin' && body.parentCompanyId != null && body.parentCompanyId !== '') {
    const pid = Number(body.parentCompanyId);
    if (!Number.isInteger(pid) || pid < 1) return NextResponse.json({ error: 'Invalid parent company.' }, { status: 400 });
    const pRow = await rt.DB.prepare('SELECT id, parent_company_id FROM companies WHERE id = ?')
      .bind(pid).first<{ id: number; parent_company_id: number | null }>();
    if (!pRow) return NextResponse.json({ error: 'Parent company not found.' }, { status: 404 });
    if (pRow.parent_company_id != null) return NextResponse.json({ error: 'Subcompanies cannot have further subcompanies.' }, { status: 400 });
    groupParentId = pid;
    parentSub = await loadCompanyEntitlement(pid);
  }
  const fields = validateCompany(body, true);
  const subEmail = String(body.subAdminEmail ?? '').trim().toLowerCase();
  const subPass = String(body.subAdminPassword ?? '');
  const subName = String(body.subAdminName ?? '').trim().slice(0, 80);
  if (subEmail || subPass) {
    if (!EMAIL_RE.test(subEmail)) fields.subAdminEmail = 'Enter a valid sub-admin email.';
    const pwCheck = checkPasswordStrength(subPass);
    if (!pwCheck.ok) fields.subAdminPassword = pwCheck.reason || 'Password must be at least 10 characters with upper, lower, and a number.';
  }
  if (Object.keys(fields).length) return NextResponse.json({ error: 'Please correct the highlighted fields.', fields }, { status: 400 });

  const name = String(body.name).trim();
  const clash = await rt.DB.prepare('SELECT id FROM companies WHERE lower(name) = lower(?)').bind(name).first();
  if (clash) return NextResponse.json({ error: `A company named "${name}" already exists.`, fields: { name: 'This name is already used.' } }, { status: 409 });
  if (subEmail) {
    const emailUsed = await rt.DB.prepare('SELECT 1 FROM users WHERE email = ?').bind(subEmail).first();
    if (emailUsed) {
      return NextResponse.json({ error: 'A login with this sub-admin email already exists.', fields: { subAdminEmail: 'Already used.' } }, { status: 409 });
    }
  }

  const now = Date.now();
  const result = await rt.DB.prepare(
    `INSERT INTO companies (name, address, logo_key, logo_url, focal_person_name, focal_person_email, phone, website, parent_company_id, is_active, created_at, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    name,
    String(body.address ?? '').trim(),
    initialsOf(name),
    body.logoUrl ? String(body.logoUrl).trim() : null,
    String(body.focalPersonName ?? '').trim(),
    String(body.focalPersonEmail ?? '').trim().toLowerCase(),
    String(body.phone ?? '').trim(),
    String(body.website ?? '').trim() || null,
    groupParentId,
    body.isActive === false ? 0 : 1,
    now,
    guard.ctx.user.email,
    now,
  ).run();

  const id = Number(result.meta.last_row_id);
  if (groupParentId && parentSub?.planId) {
    await rt.DB.prepare(
      `INSERT INTO company_subscriptions (company_id, plan_id, status, billing_period, price, currency, extra_employees, starts_at, ends_at, auto_renew, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?, 1, ?, ?, ?)`,
    ).bind(
      id,
      parentSub.planId,
      parentSub.status === 'trial' ? 'trial' : 'active',
      parentSub.billingPeriod || 'monthly',
      parentSub.currency || 'USD',
      parentSub.startsAt || new Date().toISOString().slice(0, 10),
      parentSub.endsAt || new Date().toISOString().slice(0, 10),
      `Enterprise group company under company #${groupParentId}`,
      now,
      now,
    ).run().catch(() => {});
  }
  if (body.isPrimary === true && user.role === 'super_admin') await setPrimary(id);
  if (subEmail && subPass) {
    const sysRole = await rt.DB.prepare('SELECT id FROM access_roles WHERE is_system = 1 ORDER BY id LIMIT 1').first<{ id: number }>();
    const pwHash = await hashPassword(subPass);
    await rt.DB.prepare(
      `INSERT INTO users (email, password_hash, role, company_id, access_role_id, display_name, designation, is_active, must_change_password, created_at, updated_at)
       VALUES (?, ?, 'company_admin', ?, ?, ?, 'Company Admin', 1, 0, ?, ?)`,
    ).bind(subEmail, pwHash, id, sysRole ? Number(sysRole.id) : null, subName || null, now, now).run();
  }
  const row = await rt.DB.prepare(COMPANY_SELECT + ' WHERE c.id = ?').bind(id).first<Record<string, unknown>>();
  return NextResponse.json({ success: true, id, company: row ? publicCompany(row, await primaryCompanyId()) : null }, { status: 201 });
}

/**
 * PUT /api/companies — update a company. Body must include { id }.
 * Super admins can edit any company; company admins only their own (and cannot activate/deactivate it).
 */
export async function PUT(request: Request) {
  const guard = await requireCompanyUser(request);
  if (!guard.ok) return guard.response;
  const user = guard.ctx.user;

  let body: CompanyInput & { id?: number | string };
  try {
    body = (await request.json()) as CompanyInput & { id?: number | string };
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Company id is required.' }, { status: 400 });
  let allowedEdit = canEditCompany(user, id);
  if (!allowedEdit && user.role === 'company_admin' && user.companyId) {
    const ent = await loadCompanyEntitlement(user.companyId);
    const parentId = await companyParentId(user.companyId);
    if (ent?.planCode === 'enterprise' && parentId == null) {
      const target = await rt.DB.prepare('SELECT id, parent_company_id FROM companies WHERE id = ?')
        .bind(id).first<{ id: number; parent_company_id: number | null }>();
      if (target && (Number(target.id) === user.companyId || Number(target.parent_company_id) === user.companyId)) {
        allowedEdit = true;
      }
    }
  }
  if (!allowedEdit) return forbid();

  const current = await rt.DB.prepare(COMPANY_SELECT + ' WHERE c.id = ?').bind(id).first<Record<string, unknown>>();
  if (!current) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });

  const fields = validateCompany(body, false);
  if (Object.keys(fields).length) return NextResponse.json({ error: 'Please correct the highlighted fields.', fields }, { status: 400 });

  const name = body.name !== undefined ? String(body.name).trim() : String(current.name);
  if (name.toLowerCase() !== String(current.name).toLowerCase()) {
    const clash = await rt.DB.prepare('SELECT id FROM companies WHERE lower(name) = lower(?) AND id <> ?').bind(name, id).first();
    if (clash) return NextResponse.json({ error: `A company named "${name}" already exists.`, fields: { name: 'This name is already used.' } }, { status: 409 });
  }

  let isActive = Number(current.is_active ?? 1) ? 1 : 0;
  if (body.isActive !== undefined && Boolean(body.isActive) !== Boolean(isActive)) {
    if (user.role !== 'super_admin') return forbid('Only a super admin can activate or deactivate a company.');
    isActive = body.isActive ? 1 : 0;
  }

  // Primary company (super admin only). Unticking it on the primary company passes "primary" to the
  // oldest other active company, so the primary can then be deleted / deactivated.
  let primaryNote = '';
  if (body.isPrimary !== undefined && user.role === 'super_admin') {
    const currentPrimary = await primaryCompanyId();
    if (body.isPrimary && currentPrimary !== id) {
      await setPrimary(id);
    } else if (!body.isPrimary && currentPrimary === id) {
      const next = await rt.DB.prepare('SELECT id, name FROM companies WHERE id <> ? AND is_active = 1 ORDER BY id LIMIT 1')
        .bind(id).first<{ id: number; name: string }>();
      if (!next) return NextResponse.json({ error: 'There is no other active company to make primary. Add one first.' }, { status: 409 });
      await setPrimary(Number(next.id));
      primaryNote = `"${next.name}" is now the primary company.`;
    }
  }

  const pick = (key: keyof CompanyInput, column: string) =>
    body[key] !== undefined ? String(body[key] ?? '').trim() : String(current[column] ?? '');

  await rt.DB.prepare(
    `UPDATE companies SET name = ?, address = ?, logo_key = ?, logo_url = ?, focal_person_name = ?, focal_person_email = ?,
       phone = ?, website = ?, is_active = ?, updated_by = ?, updated_at = ? WHERE id = ?`,
  ).bind(
    name,
    pick('address', 'address'),
    initialsOf(name),
    body.logoUrl !== undefined ? (body.logoUrl ? String(body.logoUrl).trim() : null) : (current.logo_url ?? null),
    pick('focalPersonName', 'focal_person_name'),
    pick('focalPersonEmail', 'focal_person_email').toLowerCase(),
    pick('phone', 'phone'),
    pick('website', 'website') || null,
    isActive,
    user.email,
    Date.now(),
    id,
  ).run();

  const row = await rt.DB.prepare(COMPANY_SELECT + ' WHERE c.id = ?').bind(id).first<Record<string, unknown>>();
  return NextResponse.json({ success: true, message: primaryNote || undefined, company: row ? publicCompany(row, await primaryCompanyId()) : null });
}

/** DELETE /api/companies?id=… — super admin, or enterprise head admin deleting a child company in their group. */
export async function DELETE(request: Request) {
  const guard = await requireCompanyUser(request);
  if (!guard.ok) return guard.response;
  const user = guard.ctx.user;
  const isSuper = user.role === 'super_admin';
  let isEnterpriseHead = false;
  if (!isSuper) {
    if (user.role === 'company_admin' && user.companyId) {
      const ent = await loadCompanyEntitlement(user.companyId);
      const parentId = await companyParentId(user.companyId);
      if (ent?.planCode === 'enterprise' && !ent.isBlocked && parentId == null) {
        isEnterpriseHead = true;
      }
    }
    if (!isEnterpriseHead) return forbid('Only a super admin or Enterprise head admin can delete child companies.');
  }

  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Company id is required.' }, { status: 400 });

  const company = await rt.DB.prepare('SELECT id, name, parent_company_id FROM companies WHERE id = ?').bind(id)
    .first<{ id: number; name: string; parent_company_id: number | null }>();
  if (!company) return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  if (!isSuper && Number(company.parent_company_id) !== Number(user.companyId)) {
    return forbid('You can only delete child companies created under your group.');
  }

  const body = (await request.json().catch(() => ({}))) as { password?: string };
  const password = String(body.password || '');
  if (!password) {
    return NextResponse.json({ error: 'Your password is required to delete a company.', requiresPassword: true }, { status: 400 });
  }
  const adminRow = await rt.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(guard.ctx.user.id).first<{ password_hash: string | null }>();
  if (!adminRow?.password_hash || !(await verifyPassword(password, adminRow.password_hash))) {
    return NextResponse.json({ error: 'Incorrect password. Company was not deleted.' }, { status: 403 });
  }

  if ((await primaryCompanyId()) === id) {
    return NextResponse.json({ error: `"${company.name}" is the primary company. Make another company primary first.` }, { status: 409 });
  }

  const deleteLogins = new URL(request.url).searchParams.get('deleteLogins') === '1';
  const count = async (sql: string) => {
    try {
      return (await rt.DB.prepare(sql).bind(id).first<{ n: number }>())?.n ?? 0;
    } catch {
      return 0;
    }
  };
  const employees = await count('SELECT COUNT(*) AS n FROM employees WHERE company_id = ?');
  const devices = await count('SELECT COUNT(*) AS n FROM biometric_devices WHERE company_id = ?');
  if (employees || devices) {
    return NextResponse.json(
      { error: `"${company.name}" still has ${employees} employee(s) and ${devices} device(s). Delete or move them first, or deactivate the company.` },
      { status: 409 },
    );
  }
  const logins = (await rt.DB.prepare('SELECT id, email FROM users WHERE company_id = ?').bind(id).all<{ id: number; email: string }>()).results;
  if (logins.some(l => l.id === guard.ctx.user.id)) return forbid('Your own login belongs to this company. Move it to another company first.');
  if (logins.length && !deleteLogins) {
    return NextResponse.json({ needsLoginConfirm: true, logins: logins.map(l => l.email), error: `"${company.name}" has ${logins.length} login(s).` }, { status: 409 });
  }

  const tryRun = async (sql: string, ...binds: unknown[]) => {
    try {
      await rt.DB.prepare(sql).bind(...binds).run();
      return true;
    } catch {
      return false;
    }
  };

  // 1) Its logins (and everything hanging off them).
  if (logins.length) {
    const loginIds = logins.map(l => l.id);
    const ph = loginIds.map(() => '?').join(',');
    for (const t of ['user_sessions WHERE user_id', 'password_resets WHERE user_id', 'leave_approvers WHERE approver_user_id', 'notifications WHERE user_id']) {
      await tryRun(`DELETE FROM ${t} IN (${ph})`, ...loginIds);
    }
    await tryRun(`DELETE FROM users WHERE id IN (${ph})`, ...loginIds);
  }

  // 2) Rows that hang off company records (not via company_id).
  await tryRun('DELETE FROM announcement_recipients WHERE announcement_id IN (SELECT id FROM announcements WHERE company_id = ?)', id);
  await tryRun('DELETE FROM leave_balances WHERE leave_type_id IN (SELECT id FROM leave_types WHERE company_id = ?)', id);

  // 3) Every other table with a company_id column: a few passes so parent/child order doesn't matter.
  let tables: string[] = [];
  try {
    tables = (await rt.DB.prepare(
      `SELECT table_name AS name FROM information_schema.columns
        WHERE table_schema = DATABASE() AND column_name = 'company_id'
          AND table_name NOT IN ('companies', 'employees', 'users', 'biometric_devices', 'd1_migrations')`,
    ).all<{ name: string }>()).results.map(r => r.name);
  } catch {
    tables = ['eod_report_recipients', 'eod_report_settings', 'eod_report_log', 'company_email_settings', 'company_rules', 'holidays',
      'announcements', 'leave_types', 'salary_options', 'payroll_policy_audit', 'communication_broadcasts', 'designations'];
  }
  let pending = tables;
  for (let pass = 0; pass < 4 && pending.length; pass++) {
    const failed: string[] = [];
    for (const t of pending) if (!(await tryRun(`DELETE FROM \`${t.replace(/`/g, '')}\` WHERE company_id = ?`, id))) failed.push(t);
    pending = failed;
  }
  await tryRun("DELETE FROM app_settings WHERE \`key\` = 'primary_company_id' AND value = ?", String(id));

  try {
    await rt.DB.prepare('DELETE FROM companies WHERE id = ?').bind(id).run();
  } catch (error) {
    return NextResponse.json(
      { error: `"${company.name}" is still referenced by: ${pending.join(', ') || 'other records'} (${(error as Error)?.message}). Deactivate it instead.` },
      { status: 409 },
    );
  }
  return NextResponse.json({ success: true, deletedLogins: logins.length });
}
