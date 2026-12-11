import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { saveFile } from '@/app/lib/fileStorage';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/** POST /api/employees/documents/upload — HR admins only, and only for employees of their company. */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return NextResponse.json({ error: 'Only HR administrators can upload employee documents.' }, { status: 403 });
  }

  try {
    const ct = request.headers.get('content-type') ?? '';
    if (!ct.includes('multipart/form-data')) {
      return NextResponse.json({ error: 'Expected multipart/form-data.' }, { status: 400 });
    }

    const fd = await request.formData();
    const id = Number(fd.get('id'));
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ error: 'Employee id is required.' }, { status: 400 });
    }

    const existing = await runtime.DB
      .prepare('SELECT id, company_id, cnic_doc, education_doc, experience_doc FROM employees WHERE id = ? LIMIT 1')
      .bind(id)
      .first<{ id: number; company_id: number; cnic_doc: string | null; education_doc: string | null; experience_doc: string | null }>();

    if (!existing || (auth.scope !== null && Number(existing.company_id) !== auth.scope)) {
      return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
    }

    const cnicF = fd.get('cnicDoc');
    const eduF = fd.get('educationDoc');
    const expF = fd.get('experienceDoc');

    const cnicKey = cnicF instanceof File && cnicF.size > 0 ? await saveFile(cnicF, 'cnic') : existing.cnic_doc;
    const eduKey  = eduF  instanceof File && eduF.size  > 0 ? await saveFile(eduF,  'edu')  : existing.education_doc;
    const expKey  = expF  instanceof File && expF.size  > 0 ? await saveFile(expF,  'exp')  : existing.experience_doc;

    await runtime.DB
      .prepare('UPDATE employees SET cnic_doc = ?, education_doc = ?, experience_doc = ? WHERE id = ?')
      .bind(cnicKey, eduKey, expKey, id)
      .run();

    return NextResponse.json({ ok: true, id, documents: { cnicDoc: cnicKey, educationDoc: eduKey, experienceDoc: expKey } });
  } catch (err: any) {
    if (err?.name === 'FileTooLargeError') return NextResponse.json({ error: err.message }, { status: 413 });
    console.error('[POST /api/employees/documents/upload]', err);
    return NextResponse.json({ error: err?.message ?? 'Unable to upload documents.' }, { status: 500 });
  }
}
