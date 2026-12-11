import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { prefixFromName } from '@/app/lib/inventory/constants';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

async function list(scope: number | null) {
  const sql = `SELECT cat.id, cat.company_id, c.name AS company, cat.name, cat.code_prefix, cat.active,
                      (SELECT COUNT(*) FROM inventory_items i WHERE i.category_id = cat.id) AS item_count
                 FROM inventory_categories cat
                 JOIN companies c ON c.id = cat.company_id
                 ${scope === null ? '' : 'WHERE cat.company_id = ?'}
                ORDER BY c.name, cat.name`;
  const rows = (await (scope === null
    ? runtime.DB.prepare(sql)
    : runtime.DB.prepare(sql).bind(scope)
  ).all<Record<string, unknown>>()).results ?? [];
  return rows.map(r => ({
    id: Number(r.id),
    companyId: Number(r.company_id),
    company: String(r.company || ''),
    name: String(r.name),
    codePrefix: String(r.code_prefix || ''),
    active: Number(r.active) === 1,
    itemCount: Number(r.item_count || 0),
  }));
}

export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ categories: [] });
  return NextResponse.json({ categories: await list(auth.scope) });
}

/** POST { companyId?, name, codePrefix?, active? } */
export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can manage categories.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const name = String(b.name ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const companyId = auth.scope !== null ? auth.scope : Number(b.companyId);
  const codePrefix = String(b.codePrefix ?? prefixFromName(name)).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || prefixFromName(name);
  if (!name) return NextResponse.json({ error: 'Category name is required.' }, { status: 400 });
  if (!Number.isInteger(companyId) || companyId < 1
    || !(await runtime.DB.prepare('SELECT 1 FROM companies WHERE id = ?').bind(companyId).first())) {
    return NextResponse.json({ error: 'Choose the company.' }, { status: 400 });
  }
  const dupe = await runtime.DB.prepare(
    'SELECT id FROM inventory_categories WHERE company_id = ? AND lower(name) = lower(?)',
  ).bind(companyId, name).first();
  if (dupe) return NextResponse.json({ error: `"${name}" already exists.` }, { status: 409 });

  const now = Date.now();
  await runtime.DB.prepare(
    `INSERT INTO inventory_categories (company_id, name, code_prefix, active, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?)`,
  ).bind(companyId, name, codePrefix, now, now).run();
  return NextResponse.json({ ok: true, categories: await list(auth.scope) });
}

/** PUT { id, name?, codePrefix?, active? } */
export async function PUT(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can manage categories.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const id = Number(b.id);
  const row = Number.isFinite(id) && id > 0
    ? await runtime.DB.prepare('SELECT * FROM inventory_categories WHERE id = ?').bind(id).first<Record<string, unknown>>()
    : null;
  if (!row || (auth.scope !== null && Number(row.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Category not found.' }, { status: 404 });
  }
  const name = b.name != null ? String(b.name).trim().replace(/\s+/g, ' ').slice(0, 80) : String(row.name);
  const codePrefix = b.codePrefix != null
    ? String(b.codePrefix).trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || String(row.code_prefix)
    : String(row.code_prefix);
  const active = b.active === undefined ? Number(row.active) === 1 : Boolean(b.active);
  if (!name) return NextResponse.json({ error: 'Category name is required.' }, { status: 400 });
  const dupe = await runtime.DB.prepare(
    'SELECT id FROM inventory_categories WHERE company_id = ? AND lower(name) = lower(?) AND id <> ?',
  ).bind(row.company_id, name, id).first();
  if (dupe) return NextResponse.json({ error: `"${name}" already exists.` }, { status: 409 });

  await runtime.DB.prepare(
    `UPDATE inventory_categories SET name = ?, code_prefix = ?, active = ?, updated_at = ? WHERE id = ?`,
  ).bind(name, codePrefix, active ? 1 : 0, Date.now(), id).run();
  return NextResponse.json({ ok: true, categories: await list(auth.scope) });
}

/** DELETE ?id=N — only when no items use it. */
export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR admins can manage categories.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  const row = Number.isFinite(id) && id > 0
    ? await runtime.DB.prepare('SELECT * FROM inventory_categories WHERE id = ?').bind(id).first<Record<string, unknown>>()
    : null;
  if (!row || (auth.scope !== null && Number(row.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'Category not found.' }, { status: 404 });
  }
  const used = await runtime.DB.prepare(
    'SELECT COUNT(*) AS n FROM inventory_items WHERE category_id = ?',
  ).bind(id).first<{ n: number }>();
  if (Number(used?.n || 0) > 0) {
    return NextResponse.json({ error: `"${row.name}" is used by ${used?.n} item(s). Reassign them first.` }, { status: 409 });
  }
  await runtime.DB.prepare('DELETE FROM inventory_categories WHERE id = ?').bind(id).run();
  return NextResponse.json({ ok: true, categories: await list(auth.scope) });
}
