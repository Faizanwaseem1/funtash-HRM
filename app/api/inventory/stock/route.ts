import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { productKeyOf } from '@/app/lib/inventory/product';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

/**
 * GET /api/inventory/stock?companyId=N
 * Grouped available stock for allocate-from-employee UI (Employees or Inventory page).
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ products: [] });

  const q = new URL(request.url).searchParams;
  const companyId = auth.scope !== null ? auth.scope : Number(q.get('companyId'));
  if (!Number.isInteger(companyId) || companyId < 1) {
    return NextResponse.json({ error: 'companyId is required.' }, { status: 400 });
  }
  if (auth.scope !== null && companyId !== auth.scope) {
    return NextResponse.json({ error: 'Not allowed.' }, { status: 403 });
  }

  const rows = (await runtime.DB.prepare(
    `SELECT i.id, i.category_id, cat.name AS category, i.name, i.brand, i.model,
            i.asset_code, i.serial_no, i.status, i.created_at, i.condition
       FROM inventory_items i
       LEFT JOIN inventory_categories cat ON cat.id = i.category_id
      WHERE i.company_id = ?
        AND i.status NOT IN ('retired')
      ORDER BY cat.name, i.name, i.brand, i.model, i.created_at ASC, i.id ASC`,
  ).bind(companyId).all<Record<string, unknown>>()).results ?? [];

  type Unit = { id: number; assetCode: string; serialNo: string | null; condition: string; createdAt: number };
  type Group = {
    productKey: string;
    name: string;
    categoryId: number | null;
    category: string | null;
    brand: string | null;
    model: string | null;
    available: number;
    total: number;
    units: Unit[];
  };

  const map = new Map<string, Group>();
  for (const r of rows) {
    const categoryId = r.category_id == null ? null : Number(r.category_id);
    const name = String(r.name);
    const brand = r.brand ? String(r.brand) : null;
    const model = r.model ? String(r.model) : null;
    const key = productKeyOf({ categoryId, name, brand, model });
    let g = map.get(key);
    if (!g) {
      g = {
        productKey: key,
        name,
        categoryId,
        category: r.category ? String(r.category) : null,
        brand,
        model,
        available: 0,
        total: 0,
        units: [],
      };
      map.set(key, g);
    }
    g.total += 1;
    if (String(r.status) === 'available') {
      g.available += 1;
      g.units.push({
        id: Number(r.id),
        assetCode: String(r.asset_code),
        serialNo: r.serial_no ? String(r.serial_no) : null,
        condition: String(r.condition || 'new'),
        createdAt: Number(r.created_at),
      });
    }
  }

  const products = Array.from(map.values()).sort((a, b) =>
    `${a.category || ''}|${a.name}`.localeCompare(`${b.category || ''}|${b.name}`),
  );
  return NextResponse.json({ companyId, products });
}
