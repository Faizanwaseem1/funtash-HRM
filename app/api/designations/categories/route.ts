import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

async function list(scope: number | null) {
  const res = await runtime.DB.prepare(
    `SELECT dc.id, dc.company_id, c.name AS company, dc.department, dc.name,
            (SELECT COUNT(*) FROM designations d
              WHERE d.company_id = dc.company_id AND d.department = dc.department AND d.category = dc.name) AS in_use
       FROM designation_categories dc LEFT JOIN companies c ON c.id = dc.company_id
      ${scope === null ? '' : 'WHERE dc.company_id = ?'}
      ORDER BY c.name, dc.department, dc.name`,
  );
  const rows = (await (scope === null ? res : res.bind(scope)).all<Record<string, any>>()).results ?? [];
  return rows.map(r => ({
    id: Number(r.id), companyId: Number(r.company_id), company: r.company || '',
    department: String(r.department), name: String(r.name), inUse: Number(r.in_use || 0),
  }));
}

/** GET — categories per company + department. Company admins see their own company only. */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ categories: [] });
  return NextResponse.json({ categories: await list(auth.scope) });
}

/** POST { companyId, department, name } */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can add categories.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const department = String(b.department ?? '').trim().slice(0, 80);
  const name = String(b.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const companyId = auth.scope !== null ? auth.scope : Number(b.companyId);
  if (!department) return NextResponse.json({ error: 'Choose the department.' }, { status: 400 });
  if (!name) return NextResponse.json({ error: 'Type the category name.' }, { status: 400 });
  if (!Number.isInteger(companyId) || companyId < 1
    || !(await runtime.DB.prepare('SELECT 1 FROM companies WHERE id = ?').bind(companyId).first())) {
    return NextResponse.json({ error: 'Choose the company.' }, { status: 400 });
  }
  const dupe = await runtime.DB.prepare(
    'SELECT id FROM designation_categories WHERE company_id = ? AND department = ? AND lower(name) = lower(?)',
  ).bind(companyId, department, name).first();
  if (dupe) return NextResponse.json({ error: `"${name}" already exists in ${department}.` }, { status: 409 });

  await runtime.DB.prepare(
    'INSERT INTO designation_categories (company_id, department, name, created_at) VALUES (?, ?, ?, ?)',
  ).bind(companyId, department, name, Date.now()).run();
  return NextResponse.json({ ok: true, categories: await list(auth.scope) });
}

/** DELETE ?id=N — only when no designation uses it. */
export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can delete categories.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  const row = Number.isFinite(id) && id > 0
    ? await runtime.DB.prepare('SELECT * FROM designation_categories WHERE id = ?').bind(id).first<Record<string, any>>()
    : null;
  if (!row || (auth.scope !== null && Number(row.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Category not found.' }, { status: 404 });
  }
  const used = await runtime.DB.prepare(
    'SELECT COUNT(*) AS n FROM designations WHERE company_id = ? AND department = ? AND category = ?',
  ).bind(row.company_id, row.department, row.name).first<{ n: number }>();
  if (Number(used?.n || 0) > 0) {
    return NextResponse.json({ error: `"${row.name}" is used by ${used?.n} designation(s). Change them to another category first.` }, { status: 409 });
  }
  await runtime.DB.prepare('DELETE FROM designation_categories WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true, categories: await list(auth.scope) });
}
