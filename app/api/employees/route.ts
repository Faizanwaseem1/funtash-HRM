import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { saveFile } from '@/app/lib/fileStorage';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { savePhoto, validPhoto } from '@/app/lib/employees/photo';
import { adminEmployeeIds, deleteEmployees } from '@/app/lib/employees/delete-employees';
import { employeeOnDeviceCondition, readDeviceFilter } from '@/app/lib/biometric/device-filter';
import { readInactivation, recordStatusChange } from '@/app/lib/employees/inactivation';
import { heldAssets } from '@/app/lib/inventory/queries';
import { getNationalIdConfig } from '@/app/lib/employees/national-id';
import { checkBranchLimit, checkEmployeeLimit } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

const NON_ACTIVE_STATUSES = new Set(['inactive', 'resigned', 'terminated', 'suspended']);
const VALID_STATUSES = new Set(['active', 'probation', 'inactive', 'resigned', 'terminated', 'suspended']);
function normalizeStatus(v: unknown, fallback = 'active'): string {
  const s = String(v ?? fallback).trim().toLowerCase();
  return VALID_STATUSES.has(s) ? s : fallback;
}

/* ---------- GET: list employees, scoped by role ---------- */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  try {
    let sql = `
      SELECT
        e.*,
        c.name AS company_name,
        d.name AS designation_name,
        m.full_name AS reporting_manager_name,
        e.employment_category AS category,
        (SELECT p.updated_at FROM employee_photos p WHERE p.employee_id = e.id) AS photo_version,
        (SELECT COUNT(*) FROM employee_documents x WHERE x.employee_id = e.id) AS doc_count
      FROM employees e
      LEFT JOIN companies c ON c.id = e.company_id
      LEFT JOIN designations d ON d.id = e.designation_id
      LEFT JOIN employees m ON m.id = e.reporting_manager_id
    `;
    const params: (number | string)[] = [];
    const where: string[] = [];

    // Super admin sees everything; company admin sees their company only
    if (auth.scope !== null) {
      where.push('e.company_id = ?');
      params.push(auth.scope);
    }

    // Employees see only themselves
    if (auth.employeeScope !== null) {
      where.push('e.id = ?');
      params.push(auth.employeeScope);
    }

    // Optional biometric device filter (?deviceId=X): only employees whose code belongs to that device.
    const filter = await readDeviceFilter(runtime.DB, new URL(request.url), auth.scope);
    if (!filter.ok) return filter.response;
    let withoutDeviceCode: number | null = null;
    if (filter.device && auth.employeeScope === null) {
      const cond = employeeOnDeviceCondition(filter.device, 'e');
      where.push(cond.sql);
      params.push(...cond.binds);

      // How many employees (in the admin's scope) have no device code at all — shown as a hint on the page.
      const countSql = `SELECT COUNT(*) AS n FROM employees e WHERE (e.biometric_code IS NULL OR e.biometric_code = '')`
        + (auth.scope !== null ? ' AND e.company_id = ?' : '');
      const c = await (auth.scope !== null
        ? runtime.DB.prepare(countSql).bind(auth.scope)
        : runtime.DB.prepare(countSql)).first<{ n: number }>();
      withoutDeviceCode = Number(c?.n ?? 0);
    }

    if (where.length) sql += ` WHERE ${where.join(' AND ')}`;
    sql += ` ORDER BY e.created_at DESC`;

    const stmt = params.length > 0
      ? runtime.DB.prepare(sql).bind(...params)
      : runtime.DB.prepare(sql);

    const result = await stmt.all();
    const rows = (result.results ?? []) as any[];
    const employees = rows.map((r: any) => ({
      ...r,
      name: r.full_name ?? '',
      staffId: r.staff_id ?? '',
      fatherName: r.father_name ?? '',
      dob: r.date_of_birth ?? '',
      maritalStatus: r.marital_status ?? '',
      gender: r.gender ?? '',
      nationality: r.nationality ?? '',
      bloodGroup: r.blood_group ?? '',
      permanentAddress: r.permanent_address ?? '',
      workingEmail: r.working_email ?? '',
      phone: r.phone ?? '',
      whatsapp: r.whatsapp ?? '',
      whatsappVerified: r.whatsapp_verified === 1 ? 'Verified' : r.whatsapp_verified === 2 ? 'Not Verified' : 'Pending',
      teamsId: r.teams_id ?? '',
      company: r.company_name ?? '',
      designation: r.designation_name ?? '',
      department: r.department ?? '',
      branch: r.branch ?? '',
      reportingManagerId: r.reporting_manager_id == null ? null : Number(r.reporting_manager_id),
      reportingManagerName: r.reporting_manager_name ?? '',
      category: r.employment_category ?? 'Permanent',
      joined: r.joined_at ?? '',
      probationEndDate: r.probation_end_date ?? '',
      confirmationDate: r.confirmation_date ?? '',
      shiftStart: r.shift_start ?? '',
      shiftEnd: r.shift_end ?? '',
      bankName: r.bank_name ?? '',
      bankAccountTitle: r.bank_account_title ?? '',
      bankAccountNumber: r.bank_account_number ?? '',
      bankBranch: r.bank_branch ?? '',
      highestDegree: r.highest_degree ?? '',
      educationVerified: r.education_verified === 1 ? 'Verified' : r.education_verified === 2 ? 'Rejected' : 'Pending',
      nadraVerified: !!r.nadra_verified,
      biometricCode: r.biometric_code ?? '',
      status: r.status ?? 'active',
      emergencyContact: {
        name: r.emergency_name ?? '',
        relation: r.emergency_relation ?? '',
        phone: r.emergency_phone ?? '',
        whatsapp: r.emergency_whatsapp ?? '',
      },
      documents: {
        cnicDoc: r.cnic_doc ?? '',
        educationDoc: r.education_doc ?? '',
        experienceDoc: r.experience_doc ?? '',
      },
      initials:
        (r.full_name || '?')
          .split(' ')
          .map((s: string) => s[0] || '')
          .slice(0, 2)
          .join('')
          .toUpperCase() || '??',
      tone: 'blue',
      photoUrl: r.photo_version ? `/api/employees/photo?id=${r.id}&v=${r.photo_version}` : '',
    }));
    return NextResponse.json(withoutDeviceCode === null ? { employees } : { employees, withoutDeviceCode });
  } catch (err: any) {
    console.error('[GET /api/employees]', err);
    return NextResponse.json(
      { error: err?.message ?? 'Unable to load employees.' },
      { status: 500 }
    );
  }
}

/* ---------- POST: register employee, scoped by role ---------- */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  // Only admins can create employees
  if (auth.user.role === 'employee') {
    return NextResponse.json({ error: 'Insufficient permissions' }, { status: 403 });
  }

  try {
    const ct = request.headers.get('content-type') ?? '';
    let data: Record<string, any> = {};
    let files: { cnic?: File; education?: File; experience?: File } = {};

    if (ct.includes('multipart/form-data')) {
      const fd = await request.formData();
      const str = (k: string) => String(fd.get(k) ?? '');

      let emergencyContact: any = {};
      const rawEC = fd.get('emergencyContact');
      if (typeof rawEC === 'string' && rawEC.trim()) {
        try { emergencyContact = JSON.parse(rawEC); } catch { emergencyContact = {}; }
      }

      data = {
        name: str('name'), staffId: str('staffId'), employeeCode: str('employeeCode'), fatherName: str('fatherName'),
        idCountry: str('idCountry') || 'PK', cnic: str('cnic'),
        dob: str('dob'), maritalStatus: str('maritalStatus'), address: str('address'),
        workingEmail: str('workingEmail'), portalPassword: str('portalPassword'),
        phone: str('phone'), whatsapp: str('whatsapp'), whatsappVerified: str('whatsappVerified'),
        teamsId: str('teamsId'), company: str('company'), designation: str('designation'),
        department: str('department'), branch: str('branch'),
        reportingManagerId: str('reportingManagerId') ? Number(str('reportingManagerId')) : null,
        category: str('category'), joined: str('joined'),
        probationEndDate: str('probationEndDate'), confirmationDate: str('confirmationDate'),
        shiftStart: str('shiftStart'), shiftEnd: str('shiftEnd'),
        gender: str('gender'), nationality: str('nationality'), bloodGroup: str('bloodGroup'),
        permanentAddress: str('permanentAddress'), status: str('status'),
        highestDegree: str('highestDegree'), educationVerified: str('educationVerified'),
        bankName: str('bankName'), bankAccountTitle: str('bankAccountTitle'),
        bankAccountNumber: str('bankAccountNumber'), bankBranch: str('bankBranch'),
        emergencyContact,
        photo: str('photo'),
      };

      const cnicF = fd.get('cnicDoc');
      const eduF = fd.get('educationDoc');
      const expF = fd.get('experienceDoc');
      if (cnicF && typeof cnicF !== 'string') files.cnic = cnicF as File;
      if (eduF && typeof eduF !== 'string') files.education = eduF as File;
      if (expF && typeof expF !== 'string') files.experience = expF as File;
    } else {
      data = await request.json();
    }

    if (!data.name?.trim()) return NextResponse.json({ error: 'Full name is required.' }, { status: 400 });
    if (!data.fatherName?.trim()) return NextResponse.json({ error: 'Father/Guardian name is required.' }, { status: 400 });
    const idErr = getNationalIdConfig(data.idCountry || 'PK').validate(data.cnic ?? '');
    if (idErr) return NextResponse.json({ error: idErr }, { status: 400 });

    // Employee ID (staff_id): typed by the admin, required, unique across all companies.
    const staffId = String(data.staffId || data.employeeCode || '').trim().slice(0, 30);
    if (!staffId) return NextResponse.json({ error: 'Employee ID is required.' }, { status: 400 });
    if (await runtime.DB.prepare('SELECT 1 FROM employees WHERE staff_id = ?').bind(staffId).first()) {
      return NextResponse.json({ error: `Employee ID "${staffId}" is already used.` }, { status: 409 });
    }

    const cnicDocKey = await saveFile(files.cnic, 'cnic');
    const educationDocKey = await saveFile(files.education, 'edu');
    const experienceDocKey = await saveFile(files.experience, 'exp');

    // ---- Company scoping: company admin forced into their own company ----
    let companyId: number;
    if (auth.scope !== null) {
      companyId = auth.scope;
    } else {
      const companyRow = await runtime.DB
        .prepare('SELECT id FROM companies WHERE name = ?')
        .bind(data.company || 'Funtash Technologies')
        .first<{ id: number }>();
      companyId = companyRow?.id ?? 1;
    }

    if (auth.user.role !== 'super_admin') {
      const limit = await checkEmployeeLimit(companyId, 1);
      if (!limit.allowed) {
        if (limit.reason === 'allocated_limit') {
          return NextResponse.json(
            {
              error: `Company employee slot limit reached (${limit.current}/${limit.max} active employees). Ask your Enterprise head admin to allocate more slots.`,
            },
            { status: 403 },
          );
        }
        const extraHint = limit.extraEmployeePrice > 0
          ? ` Pay +${limit.currency} ${limit.extraEmployeePrice.toFixed(2)} per extra employee or upgrade your plan.`
          : ' Please upgrade your subscription.';
        return NextResponse.json(
          { error: `Employee limit reached for your ${limit.planName || 'current'} plan (${limit.current}/${limit.max} active employees).${extraHint}` },
          { status: 403 },
        );
      }
      const bLimit = await checkBranchLimit(companyId, data.branch);
      if (!bLimit.allowed) {
        return NextResponse.json(
          { error: `Branch limit reached for your ${bLimit.planName || 'current'} plan (${bLimit.current}/${bLimit.max} branches). Please upgrade your subscription.` },
          { status: 403 },
        );
      }
    }

    let designationId: number | null = null;
    if (data.designation) {
      const dRow = await runtime.DB
        .prepare('SELECT id FROM designations WHERE name = ? AND company_id = ? LIMIT 1')
        .bind(data.designation, companyId)
        .first<{ id: number }>();
      if (dRow) designationId = dRow.id;
    }

    const employeeCode = `EMP-${Date.now().toString().slice(-4)}`;
    const now = Date.now();
    const today = data.joined || new Date().toISOString().slice(0, 10);

    const phoneDigits = (data.phone ?? '').replace(/\D/g, '');
    const whatsappDigits = (data.whatsapp ?? '').replace(/\D/g, '');
    const emergencyPhoneDigits = (data.emergencyContact?.phone ?? '').replace(/\D/g, '');
    const emergencyWhatsappDigits = (data.emergencyContact?.whatsapp ?? '').replace(/\D/g, '');

    const bankName = String(data.bankName ?? '').trim().slice(0, 120) || null;
    const bankAccountTitle = String(data.bankAccountTitle ?? '').trim().slice(0, 191) || null;
    const bankAccountNumber = String(data.bankAccountNumber ?? '').toUpperCase().replace(/\s+/g, '').slice(0, 64) || null;
    const bankBranch = String(data.bankBranch ?? '').trim().slice(0, 128) || null;
    if (bankAccountNumber && !/^[A-Za-z0-9\-]{6,64}$/.test(bankAccountNumber)) {
      return NextResponse.json({ error: 'Account Number / IBAN must be 6–64 letters, numbers, or dashes.' }, { status: 400 });
    }

    const initialStatus = normalizeStatus(data.status, 'active');
    const managerId = Number(data.reportingManagerId);
    const reportingManagerId = Number.isInteger(managerId) && managerId > 0 ? managerId : null;

    let inserted;
    try {
      inserted = await runtime.DB.prepare(`
        INSERT INTO employees (
          employee_code, company_id, designation_id, department, branch, reporting_manager_id,
          full_name, father_name, cnic, date_of_birth, marital_status, gender, nationality, blood_group,
          address, permanent_address,
          personal_email, business_email, working_email,
          phone, whatsapp, whatsapp_verified, teams_id,
          highest_degree, education_verified, nadra_verified,
          bank_name, bank_account_title, bank_account_number, bank_branch,
          emergency_name, emergency_relation, emergency_phone, emergency_whatsapp,
          cnic_doc, education_doc, experience_doc,
          employment_category, joined_at, probation_end_date, confirmation_date, shift_start, shift_end,
          status, created_at
        ) VALUES (
          ?,?,?,?,?,?, ?,?,?,?,?,?,?,?, ?,?, ?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?,?,?, ?,?
        )
      `).bind(
        employeeCode, companyId, designationId, data.department || null, data.branch || null, reportingManagerId,
        data.name, data.fatherName, data.cnic, data.dob, data.maritalStatus || null, data.gender || null, data.nationality || null, data.bloodGroup || null,
        data.address, data.permanentAddress || null,
        data.workingEmail, data.workingEmail, data.workingEmail,
        phoneDigits, whatsappDigits || null,
        data.whatsappVerified === 'Verified' ? 1 : 0, data.teamsId || null,
        data.highestDegree || null,
        data.educationVerified === 'Verified' ? 1 : 0, 0,
        bankName, bankAccountTitle, bankAccountNumber, bankBranch,
        data.emergencyContact?.name || '',
        data.emergencyContact?.relation || '',
        emergencyPhoneDigits, emergencyWhatsappDigits || null,
        cnicDocKey || null, educationDocKey || null, experienceDocKey || null,
        data.category || 'Permanent', today, data.probationEndDate || null, data.confirmationDate || null,
        data.shiftStart || null, data.shiftEnd || null,
        initialStatus, now
      ).run();
    } catch (insertErr: any) {
      if (!/Unknown column 'bank_/i.test(String(insertErr?.message || insertErr))) throw insertErr;
      inserted = await runtime.DB.prepare(`
        INSERT INTO employees (
          employee_code, company_id, designation_id, department, branch, reporting_manager_id,
          full_name, father_name, cnic, date_of_birth, marital_status, gender, nationality, blood_group,
          address, permanent_address,
          personal_email, business_email, working_email,
          phone, whatsapp, whatsapp_verified, teams_id,
          highest_degree, education_verified, nadra_verified,
          emergency_name, emergency_relation, emergency_phone, emergency_whatsapp,
          cnic_doc, education_doc, experience_doc,
          employment_category, joined_at, probation_end_date, confirmation_date, shift_start, shift_end,
          status, created_at
        ) VALUES (
          ?,?,?,?,?,?, ?,?,?,?,?,?,?,?, ?,?, ?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?, ?,?,?, ?,?,?,?,?,?, ?,?
        )
      `).bind(
        employeeCode, companyId, designationId, data.department || null, data.branch || null, reportingManagerId,
        data.name, data.fatherName, data.cnic, data.dob, data.maritalStatus || null, data.gender || null, data.nationality || null, data.bloodGroup || null,
        data.address, data.permanentAddress || null,
        data.workingEmail, data.workingEmail, data.workingEmail,
        phoneDigits, whatsappDigits || null,
        data.whatsappVerified === 'Verified' ? 1 : 0, data.teamsId || null,
        data.highestDegree || null,
        data.educationVerified === 'Verified' ? 1 : 0, 0,
        data.emergencyContact?.name || '',
        data.emergencyContact?.relation || '',
        emergencyPhoneDigits, emergencyWhatsappDigits || null,
        cnicDocKey || null, educationDocKey || null, experienceDocKey || null,
        data.category || 'Permanent', today, data.probationEndDate || null, data.confirmationDate || null,
        data.shiftStart || null, data.shiftEnd || null,
        initialStatus, now
      ).run();
    }

    // Optional profile photo (never blocks registration).
    const photo = validPhoto(data.photo);
    const newId = Number(inserted.meta?.last_row_id);
    if (photo && newId) await savePhoto(runtime.DB, newId, photo).catch(e => console.error('[employee photo]', e));
    if (staffId && newId) await runtime.DB.prepare('UPDATE employees SET staff_id = ? WHERE id = ?').bind(staffId, newId).run();

    return NextResponse.json({ employee: { id: newId, employee_code: employeeCode, staff_id: staffId || null } });
  } catch (err: any) {
    console.error('[POST /api/employees]', err);
    return NextResponse.json({ error: err?.message ?? 'Unable to register employee.' }, { status: 500 });
  }
}
/* ---------- PUT: update existing employee (JSON body) ---------- */
export async function PUT(request: Request) {
  try {
    const auth = await requireAuthD1(request);
    if (!auth.ok) return auth.response;
    let body: Record<string, any>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const id = Number(body?.id ?? body?.employeeId ?? body?.employeeCode ?? body?._id ?? body?.employee_id ?? body?.employee_id_fk);
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ error: 'Employee id is required.' }, { status: 400 });
    }

    const existing = await runtime.DB
      .prepare('SELECT * FROM employees WHERE id = ? LIMIT 1')
      .bind(id)
      .first<Record<string, any>>();

    // Only HR admins edit employees; company admins only within their own company.
    if (auth.user.role !== 'super_admin' && auth.user.role !== 'company_admin') {
      return NextResponse.json({ error: 'Only HR admins can edit employees.' }, { status: 403 });
    }
    if (!existing || (auth.scope !== null && Number(existing.company_id) !== auth.scope)) {
      return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
    }

    // Employee ID (staff_id): admin-editable, required, unique across all companies.
    if (body.staffId !== undefined) {
      const v = String(body.staffId ?? '').trim().slice(0, 30);
      if (!v) return NextResponse.json({ error: 'Employee ID is required.' }, { status: 400 });
      if (await runtime.DB.prepare('SELECT 1 FROM employees WHERE staff_id = ? AND id <> ?').bind(v, id).first()) {
        return NextResponse.json({ error: `Employee ID "${v}" is already used.` }, { status: 409 });
      }
      await runtime.DB.prepare('UPDATE employees SET staff_id = ? WHERE id = ?').bind(v, id).run();
      // Only the Employee ID was sent: stop here so nothing else is reset.
      if (Object.keys(body).every(k => k === 'id' || k === 'staffId')) {
        return NextResponse.json({ ok: true, id, staffId: v });
      }
    }

    let companyId: number | null = existing.company_id ?? null;
    if (body.company) {
      const row = await runtime.DB
        .prepare('SELECT id FROM companies WHERE name = ? LIMIT 1')
        .bind(body.company)
        .first<{ id: number }>();
      if (!row) return NextResponse.json({ error: `Company "${body.company}" does not exist.` }, { status: 400 });
      if (auth.scope !== null && row.id !== auth.scope) {
        return NextResponse.json({ error: 'Only a super admin can move an employee to another company.' }, { status: 403 });
      }
      companyId = row.id;
    }
    const companyChanged = Number(companyId) !== Number(existing.company_id);

    // The designation must belong to the employee's (new) company.
    let designationId: number | null = existing.designation_id ?? null;
    const designationName: string | null = body.designation
      ? String(body.designation)
      : companyChanged && designationId
        ? ((await runtime.DB.prepare('SELECT name FROM designations WHERE id = ?').bind(designationId).first<{ name: string }>())?.name ?? null)
        : null;
    if (designationName) {
      const row = await runtime.DB
        .prepare('SELECT id FROM designations WHERE name = ? AND company_id = ? LIMIT 1')
        .bind(designationName, companyId)
        .first<{ id: number }>();
      if (row) designationId = row.id;
    }
    if (designationId) {
      const d = await runtime.DB.prepare('SELECT company_id FROM designations WHERE id = ?').bind(designationId).first<{ company_id: number }>();
      if (!d || Number(d.company_id) !== Number(companyId)) designationId = null;
    }

    // Marking inactive/resigned/terminated/suspended needs a reason and a performance note (saved in the status history).
    const prevStatus = normalizeStatus(existing.status, 'active');
    const newStatus = normalizeStatus(body.status, prevStatus);
    const wasActive = !NON_ACTIVE_STATUSES.has(prevStatus);
    const goingInactive = wasActive && NON_ACTIVE_STATUSES.has(newStatus);
    const inactivation = goingInactive ? readInactivation(body.inactivation) : null;
    if (inactivation && !inactivation.ok) return NextResponse.json({ error: inactivation.error }, { status: 400 });
    // Held assets must be returned/lost, or admin explicitly keeps them pending.
    if (goingInactive && !body.keepAssets) {
      const held = await heldAssets(runtime.DB, [id]);
      if (held.length) {
        return NextResponse.json({
          error: `${existing.full_name} still holds ${held.length} asset(s). Return or mark them lost first, or confirm keep pending.`,
          code: 'HELD_ASSETS',
          held,
        }, { status: 409 });
      }
    }

    const ec = body.emergencyContact ?? {};
    const phoneDigits = String(body.phone ?? existing.phone ?? '').replace(/\D/g, '');
    const whatsappDigits = String(body.whatsapp ?? existing.whatsapp ?? '').replace(/\D/g, '');
    const ecPhoneDigits = String(ec.phone ?? existing.emergency_phone ?? '').replace(/\D/g, '');

    const whatsappVerified =
      body.whatsappVerified === 'Verified' ? 1 :
      body.whatsappVerified === 'Not Verified' ? 2 :
      0;

    const educationVerified =
      body.educationVerified === 'Verified' ? 1 :
      body.educationVerified === 'Rejected' ? 2 :
      body.educationVerified === 'Pending'  ? 0 :
      (existing.education_verified ?? 0);

    const managerRaw = body.reportingManagerId !== undefined ? Number(body.reportingManagerId) : existing.reporting_manager_id;
    const nextManagerId = Number.isInteger(Number(managerRaw)) && Number(managerRaw) > 0 && Number(managerRaw) !== id ? Number(managerRaw) : null;

    const baseUpdateArgs = [
      body.name ?? existing.full_name,
      body.fatherName ?? existing.father_name,
      body.cnic ?? existing.cnic,
      body.dob ?? existing.date_of_birth,
      body.maritalStatus ?? existing.marital_status,
      body.gender !== undefined ? (body.gender || null) : (existing.gender ?? null),
      body.nationality !== undefined ? (body.nationality || null) : (existing.nationality ?? null),
      body.bloodGroup !== undefined ? (body.bloodGroup || null) : (existing.blood_group ?? null),
      body.address ?? existing.address,
      body.permanentAddress !== undefined ? (body.permanentAddress || null) : (existing.permanent_address ?? null),
      body.workingEmail ?? existing.working_email,
      body.workingEmail ?? existing.business_email,
      body.workingEmail ?? existing.personal_email,
      phoneDigits,
      whatsappDigits || null,
      whatsappVerified,
      body.teamsId ?? existing.teams_id,
      body.highestDegree ?? existing.highest_degree,
      educationVerified,
      body.nadraVerified === true ? 1 : (body.nadraVerified === false ? 0 : (existing.nadra_verified ?? 0)),
      ec.name ?? existing.emergency_name,
      ec.relation ?? existing.emergency_relation,
      ecPhoneDigits,
      (ec.whatsapp ?? existing.emergency_whatsapp ?? null),
      companyId,
      designationId,
      body.department ?? existing.department,
      body.branch !== undefined ? (body.branch || null) : (existing.branch ?? null),
      nextManagerId,
      body.category ?? existing.employment_category,
      body.joined ?? existing.joined_at,
      body.probationEndDate !== undefined ? (body.probationEndDate || null) : (existing.probation_end_date ?? null),
      body.confirmationDate !== undefined ? (body.confirmationDate || null) : (existing.confirmation_date ?? null),
      body.shiftStart !== undefined ? (body.shiftStart || null) : (existing.shift_start ?? null),
      body.shiftEnd !== undefined ? (body.shiftEnd || null) : (existing.shift_end ?? null),
    ];

    try {
      await runtime.DB.prepare(`
        UPDATE employees SET
          full_name = ?, father_name = ?, cnic = ?, date_of_birth = ?, marital_status = ?,
          gender = ?, nationality = ?, blood_group = ?, address = ?, permanent_address = ?,
          working_email = ?, business_email = ?, personal_email = ?, phone = ?, whatsapp = ?,
          whatsapp_verified = ?, teams_id = ?, highest_degree = ?, education_verified = ?, nadra_verified = ?,
          emergency_name = ?, emergency_relation = ?, emergency_phone = ?, emergency_whatsapp = ?,
          company_id = ?, designation_id = ?, department = ?, branch = ?, reporting_manager_id = ?,
          employment_category = ?, joined_at = ?, probation_end_date = ?, confirmation_date = ?,
          shift_start = ?, shift_end = ?,
          bank_name = ?, bank_account_title = ?, bank_account_number = ?, bank_branch = ?,
          status = ?
        WHERE id = ?
      `).bind(
        ...baseUpdateArgs,
        body.bankName !== undefined ? (String(body.bankName).trim().slice(0, 120) || null) : (existing.bank_name ?? null),
        body.bankAccountTitle !== undefined ? (String(body.bankAccountTitle).trim().slice(0, 191) || null) : (existing.bank_account_title ?? null),
        body.bankAccountNumber !== undefined ? (String(body.bankAccountNumber).trim().slice(0, 64) || null) : (existing.bank_account_number ?? null),
        body.bankBranch !== undefined ? (String(body.bankBranch).trim().slice(0, 128) || null) : (existing.bank_branch ?? null),
        newStatus,
        id,
      ).run();
    } catch (updateErr: any) {
      if (!/Unknown column 'bank_/i.test(String(updateErr?.message || updateErr))) throw updateErr;
      await runtime.DB.prepare(`
        UPDATE employees SET
          full_name = ?, father_name = ?, cnic = ?, date_of_birth = ?, marital_status = ?,
          gender = ?, nationality = ?, blood_group = ?, address = ?, permanent_address = ?,
          working_email = ?, business_email = ?, personal_email = ?, phone = ?, whatsapp = ?,
          whatsapp_verified = ?, teams_id = ?, highest_degree = ?, education_verified = ?, nadra_verified = ?,
          emergency_name = ?, emergency_relation = ?, emergency_phone = ?, emergency_whatsapp = ?,
          company_id = ?, designation_id = ?, department = ?, branch = ?, reporting_manager_id = ?,
          employment_category = ?, joined_at = ?, probation_end_date = ?, confirmation_date = ?,
          shift_start = ?, shift_end = ?,
          status = ?
        WHERE id = ?
      `).bind(...baseUpdateArgs, newStatus, id).run();
    }

    // Employee Portal login follows the employee's status (admin logins are not touched).
    if (newStatus !== prevStatus) {
      await recordStatusChange(runtime.DB, [id], NON_ACTIVE_STATUSES.has(newStatus) ? 'inactive' : 'active', inactivation && inactivation.ok ? inactivation.value : null,
        { userId: auth.user.id ?? null, email: auth.user.email ?? null });
      const now = Date.now();
      const portalActive = !NON_ACTIVE_STATUSES.has(newStatus);
      await runtime.DB.prepare(`UPDATE users SET is_active = ?, updated_at = ? WHERE role = 'employee' AND employee_id = ?`)
        .bind(portalActive ? 1 : 0, now, id).run();
      if (!portalActive) {
        await runtime.DB.prepare(
          `UPDATE user_sessions SET revoked_at = ? WHERE revoked_at IS NULL
             AND user_id IN (SELECT id FROM users WHERE role = 'employee' AND employee_id = ?)`,
        ).bind(now, id).run();
      }
    }

    // Keep the employee's login in the same company.
    if (companyChanged) {
      await runtime.DB.prepare(`UPDATE users SET company_id = ? WHERE employee_id = ? AND role <> 'super_admin'`).bind(companyId, id).run();
    }

    return NextResponse.json({ ok: true, id });
  } catch (err: any) {
    console.error('[PUT /api/employees]', err);
    return NextResponse.json(
      { error: err?.message ?? 'Unable to update employee.' },
      { status: 500 }
    );
  }
}

/* ---------- DELETE: permanently delete one employee and all their HRM records ---------- */
export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return NextResponse.json({ error: 'Only HR administrators can delete employees.' }, { status: 403 });
  }

  const url = new URL(request.url);
  const rawId = url.searchParams.get('id') ?? '';
  const code = url.searchParams.get('code') ?? '';
  let row: { id: number; company_id: number; full_name: string; status: string | null } | null = null;
  if (/^\d+$/.test(rawId)) {
    row = await runtime.DB.prepare('SELECT id, company_id, full_name, status FROM employees WHERE id = ?')
      .bind(Number(rawId)).first<{ id: number; company_id: number; full_name: string; status: string | null }>();
  }
  if (!row && (code || rawId)) {
    row = await runtime.DB.prepare('SELECT id, company_id, full_name, status FROM employees WHERE employee_code = ? LIMIT 1')
      .bind(code || rawId).first<{ id: number; company_id: number; full_name: string; status: string | null }>();
  }
  if (!row || (auth.scope !== null && row.company_id !== auth.scope)) {
    return NextResponse.json({ error: 'Employee not found. It may already have been deleted.' }, { status: 404 });
  }
  if (auth.user.employeeId === row.id) {
    return NextResponse.json({ error: 'You cannot delete your own employee record.' }, { status: 409 });
  }
  if ((await adminEmployeeIds(runtime.DB, [row.id])).length) {
    return NextResponse.json({ error: 'This employee has an HR admin login. Remove their admin access first.' }, { status: 409 });
  }

  const isInactive = NON_ACTIVE_STATUSES.has(String(row.status || '').toLowerCase());
  try {
    await deleteEmployees(runtime.DB, [row.id], { includePayroll: isInactive });
    return NextResponse.json({ message: `Employee "${row.full_name}" deleted permanently.` });
  } catch (error) {
    return NextResponse.json({ error: 'Could not delete employee: ' + ((error as Error)?.message || 'unknown error') }, { status: 500 });
  }
}
