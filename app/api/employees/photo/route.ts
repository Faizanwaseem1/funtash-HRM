import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { savePhoto, validPhoto } from '@/app/lib/employees/photo';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/** Is this employee visible to the logged-in user? */
async function canSee(auth: { scope: number | null; employeeScope: number | null }, id: number) {
  if (auth.employeeScope !== null && auth.employeeScope !== id) return false;
  const row = await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?').bind(id).first<{ company_id: number }>();
  if (!row) return false;
  return auth.scope === null || row.company_id === auth.scope;
}

/** GET /api/employees/photo?id=N  → the image itself (URL carries &v=<version> so browsers can cache it). */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1 || !(await canSee(auth, id))) return new Response('Not found', { status: 404 });

  const row = await runtime.DB.prepare('SELECT data FROM employee_photos WHERE employee_id = ?').bind(id).first<{ data: string }>();
  const m = row && /^data:(image\/[a-z]+);base64,(.+)$/.exec(row.data);
  if (!m) return new Response('Not found', { status: 404 });
  const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
  return new Response(bytes, {
    headers: { 'Content-Type': m[1], 'Cache-Control': 'private, max-age=31536000, immutable' },
  });
}

/** PUT /api/employees/photo  body { id, photo: dataUrl }  — HR admins only. */
export async function PUT(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role === 'employee') return NextResponse.json({ error: 'Only HR admins can change photos.' }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { id?: number; photo?: string };
  const id = Number(body.id);
  if (!Number.isInteger(id) || id < 1 || !(await canSee(auth, id))) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  const photo = validPhoto(body.photo);
  if (!photo) return NextResponse.json({ error: 'Photo must be a JPG/PNG image under 300 KB.' }, { status: 400 });
  const version = await savePhoto(runtime.DB, id, photo);
  return NextResponse.json({ ok: true, photoUrl: `/api/employees/photo?id=${id}&v=${version}` });
}

/** DELETE /api/employees/photo?id=N — HR admins only. */
export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role === 'employee') return NextResponse.json({ error: 'Only HR admins can change photos.' }, { status: 403 });
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1 || !(await canSee(auth, id))) return NextResponse.json({ error: 'Employee not found.' }, { status: 404 });
  await runtime.DB.prepare('DELETE FROM employee_photos WHERE employee_id = ?').bind(id).run();
  return NextResponse.json({ ok: true });
}
