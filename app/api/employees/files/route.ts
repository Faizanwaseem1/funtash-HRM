import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { saveFile } from '@/app/lib/fileStorage';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { docKindInfo } from '@/app/lib/employees/document-kinds';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

async function isStarterBlocked(role: string, companyId: number | null) {
  if (role === 'super_admin' || !companyId) return false;
  const ent = await loadCompanyEntitlement(companyId);
  return ent?.planCode === 'starter';
}

type Row = { id: number; kind: string; file_key: string; file_name: string; visible_to_employee: number; uploaded_at: number | null };

const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';
const toDoc = (r: Row) => ({
  id: Number(r.id), kind: r.kind, fileKey: r.file_key, fileName: r.file_name,
  visible: Number(r.visible_to_employee) === 1, uploadedAt: r.uploaded_at ?? null,
});

async function listDocs(employeeId: number, visibleOnly = false) {
  const sql = `SELECT id, kind, file_key, file_name, visible_to_employee, uploaded_at
    FROM employee_documents WHERE employee_id = ?${visibleOnly ? ' AND visible_to_employee = 1' : ''} ORDER BY id`;
  const res = await runtime.DB.prepare(sql).bind(employeeId).all<Row>();
  return (res.results ?? []).map(toDoc);
}

/** True when the employee exists and the admin may manage them (company admins: own company only). */
async function canManage(employeeId: number, scope: number | null) {
  const row = await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?').bind(employeeId).first<{ company_id: number }>();
  return !!row && (scope === null || Number(row.company_id) === scope);
}

async function docOwner(docId: number) {
  return runtime.DB.prepare(
    'SELECT d.employee_id, e.company_id FROM employee_documents d JOIN employees e ON e.id = d.employee_id WHERE d.id = ?',
  ).bind(docId).first<{ employee_id: number; company_id: number }>();
}

/* GET ?employeeId=N — admins: all documents of that employee. Employees: only their own documents marked visible. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (await isStarterBlocked(auth.user.role, auth.scope ?? auth.user.companyId ?? null)) {
    return NextResponse.json({ error: 'Employee documents require Business or Enterprise plan.' }, { status: 403 });
  }

  if (!isAdmin(auth.user.role)) {
    if (auth.employeeScope === null) return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
    return NextResponse.json({ documents: await listDocs(auth.employeeScope, true) });
  }

  const employeeId = Number(new URL(request.url).searchParams.get('employeeId'));
  if (!Number.isFinite(employeeId) || employeeId <= 0) return NextResponse.json({ error: 'employeeId is required.' }, { status: 400 });
  if (!(await canManage(employeeId, auth.scope))) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  return NextResponse.json({ documents: await listDocs(employeeId) });
}

/* POST multipart: employeeId, kind, file (several "file" entries allowed for Degrees / Experience Letters). New files start hidden. */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (await isStarterBlocked(auth.user.role, auth.scope ?? auth.user.companyId ?? null)) {
    return NextResponse.json({ error: 'Employee documents require Business or Enterprise plan.' }, { status: 403 });
  }
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can upload documents.' }, { status: 403 });

  try {
    const fd = await request.formData();
    const employeeId = Number(fd.get('employeeId'));
    const info = docKindInfo(String(fd.get('kind') ?? ''));
    if (!Number.isFinite(employeeId) || employeeId <= 0) return NextResponse.json({ error: 'employeeId is required.' }, { status: 400 });
    if (!info) return NextResponse.json({ error: 'Unknown document type.' }, { status: 400 });
    if (!(await canManage(employeeId, auth.scope))) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });

    let files = fd.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return NextResponse.json({ error: 'Choose a file first.' }, { status: 400 });
    if (!info.multi) files = files.slice(0, 1);

    const saved: { key: string; name: string }[] = [];
    for (const f of files) {
      const key = await saveFile(f, info.kind);
      if (key) saved.push({ key, name: f.name || info.label });
    }
    if (!saved.length) return NextResponse.json({ error: 'The file could not be stored.' }, { status: 500 });

    // Single-file slots: the new upload replaces the old one (keeps its show/hide setting).
    let visible = 0;
    if (!info.multi) {
      const prev = await runtime.DB.prepare('SELECT MAX(visible_to_employee) AS v FROM employee_documents WHERE employee_id = ? AND kind = ?')
        .bind(employeeId, info.kind).first<{ v: number | null }>();
      visible = Number(prev?.v ?? 0) === 1 ? 1 : 0;
      await runtime.DB.prepare('DELETE FROM employee_documents WHERE employee_id = ? AND kind = ?').bind(employeeId, info.kind).run();
    }

    const now = Date.now();
    await runtime.DB.batch(saved.map(s => runtime.DB.prepare(
      'INSERT INTO employee_documents (employee_id, kind, file_key, file_name, visible_to_employee, uploaded_at) VALUES (?,?,?,?,?,?)',
    ).bind(employeeId, info.kind, s.key, s.name, visible, now)));

    return NextResponse.json({ ok: true, documents: await listDocs(employeeId) });
  } catch (err: any) {
    if (err?.name === 'FileTooLargeError') return NextResponse.json({ error: err.message }, { status: 413 });
    console.error('[POST /api/employees/files]', err);
    return NextResponse.json({ error: err?.message ?? 'Unable to upload the document.' }, { status: 500 });
  }
}

/* PATCH JSON: { id, visible } for one document; { employeeId, ids: [..], visible } for chosen documents;
   { employeeId, visible } for all of that employee's documents. */
export async function PATCH(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can change document access.' }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { id?: number; ids?: number[]; employeeId?: number; visible?: boolean };
  const v = body.visible ? 1 : 0;

  if (body.id) {
    const owner = await docOwner(Number(body.id));
    if (!owner || (auth.scope !== null && Number(owner.company_id) !== auth.scope)) {
      return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
    }
    await runtime.DB.prepare('UPDATE employee_documents SET visible_to_employee = ? WHERE id = ?').bind(v, Number(body.id)).run();
    return NextResponse.json({ ok: true, documents: await listDocs(Number(owner.employee_id)) });
  }

  const employeeId = Number(body.employeeId);
  if (!Number.isFinite(employeeId) || employeeId <= 0 || !(await canManage(employeeId, auth.scope))) {
    return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  }
  if (Array.isArray(body.ids)) {
    const ids = body.ids.map(Number).filter(n => Number.isFinite(n) && n > 0).slice(0, 200);
    if (!ids.length) return NextResponse.json({ error: 'Choose at least one document.' }, { status: 400 });
    await runtime.DB.prepare(
      `UPDATE employee_documents SET visible_to_employee = ? WHERE employee_id = ? AND id IN (${ids.map(() => '?').join(',')})`,
    ).bind(v, employeeId, ...ids).run();
  } else {
    await runtime.DB.prepare('UPDATE employee_documents SET visible_to_employee = ? WHERE employee_id = ?').bind(v, employeeId).run();
  }
  return NextResponse.json({ ok: true, documents: await listDocs(employeeId) });
}

/* DELETE ?id=N — removes the document from the employee's list. */
export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can delete documents.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  const owner = Number.isFinite(id) && id > 0 ? await docOwner(id) : null;
  if (!owner || (auth.scope !== null && Number(owner.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Document not found.' }, { status: 404 });
  }
  await runtime.DB.prepare('DELETE FROM employee_documents WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true, documents: await listDocs(Number(owner.employee_id)) });
}
