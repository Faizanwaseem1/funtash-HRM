/**
 * Prod inventory v2 data migrate (D1 remote via Cloudflare API).
 *   --prepare  rename old qty tables → legacy_* (so 0029 can create new tables)
 *   (default)  copy categories/products/allocations into new schema + print counts
 *
 * Requires: CLOUDFLARE_API_TOKEN (via .cf-env.ps1) and account/db ids below.
 */
const ACCOUNT_ID = 'b290583998e1801515f22459ed9b5625';
const DATABASE_ID = '047bf6ff-84d5-4350-b61e-ea0f0527ff55';
const prepare = process.argv.includes('--prepare');

const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) {
  console.error('CLOUDFLARE_API_TOKEN missing. Run: Set-ExecutionPolicy -Scope Process Bypass; . .\\.cf-env.ps1');
  process.exit(1);
}

async function d1(sql, params = []) {
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/d1/database/${DATABASE_ID}/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params.length ? { sql, params } : { sql }),
    },
  );
  const json = await res.json();
  if (!json.success) {
    const msg = JSON.stringify(json.errors || json, null, 2);
    throw new Error(`D1 query failed:\n${sql}\n${msg}`);
  }
  return json.result?.[0] || { results: [], meta: {} };
}

async function hasTable(name) {
  const r = await d1(`SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?`, [name]);
  return Boolean(r.results?.length);
}

async function columns(table) {
  const r = await d1(`PRAGMA table_info(${table})`);
  return (r.results || []).map((c) => c.name);
}

function prefixFromName(name) {
  const parts = String(name || 'X')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'XX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase().padEnd(2, 'X');
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function mapCondition(c) {
  const s = String(c || '').toLowerCase();
  if (s.includes('damag')) return 'damaged';
  if (s.includes('fair') || s.includes('used')) return 'fair';
  if (s.includes('good')) return 'good';
  return 'new';
}

async function count(table, where = '') {
  if (!(await hasTable(table))) return 0;
  const r = await d1(`SELECT COUNT(*) AS n FROM ${table}${where ? ` WHERE ${where}` : ''}`);
  return Number(r.results?.[0]?.n || 0);
}

async function runPrepare() {
  const renamed = [];
  for (const [from, to] of [
    ['inventory_allocations', 'legacy_inventory_allocations'],
    ['inventory_products', 'legacy_inventory_products'],
    ['inventory_categories', 'legacy_inventory_categories'],
  ]) {
    if ((await hasTable(from)) && !(await hasTable(to))) {
      const cols = await columns(from);
      const isLegacy =
        (from === 'inventory_products' && cols.includes('quantity_total')) ||
        (from === 'inventory_allocations' && cols.includes('product_id')) ||
        (from === 'inventory_categories' && !cols.includes('code_prefix'));
      if (isLegacy) {
        await d1(`ALTER TABLE ${from} RENAME TO ${to}`);
        renamed.push(`${from} → ${to}`);
      }
    }
  }
  return { mode: 'prepare', renamed };
}

async function runMigrate() {
  if (!(await hasTable('legacy_inventory_products')) && !(await hasTable('inventory_items'))) {
    return { mode: 'migrate', skipped: 'no legacy inventory and no new tables' };
  }
  if (!(await hasTable('inventory_items'))) {
    return { mode: 'migrate', skipped: 'run wrangler migrations apply first' };
  }

  const before = {
    employees: await count('employees'),
    attendance: await count('attendance'),
    salary_records: await count('salary_records'),
    legacy_categories: await count('legacy_inventory_categories'),
    legacy_products: await count('legacy_inventory_products'),
    legacy_allocations: await count('legacy_inventory_allocations'),
    categories: await count('inventory_categories'),
    items: await count('inventory_items'),
    allocations: await count('inventory_allocations'),
  };

  if (before.items > 0 || before.categories > 0) {
    return { mode: 'migrate', before, after: before, note: 'already migrated — skipped' };
  }

  const now = Date.now();
  const catMap = new Map();
  if (await hasTable('legacy_inventory_categories')) {
    const cats = (await d1(`SELECT * FROM legacy_inventory_categories`)).results || [];
    for (const c of cats) {
      const prefix = prefixFromName(c.name);
      const info = await d1(
        `INSERT INTO inventory_categories (company_id, name, code_prefix, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
        [c.company_id, c.name, prefix, c.active ? 1 : 0, c.created_at || now, now],
      );
      const newId = info.results?.[0]?.id;
      if (newId == null) throw new Error(`category insert failed for legacy id ${c.id}`);
      catMap.set(c.id, Number(newId));
    }
  }

  const productItems = new Map();
  if (await hasTable('legacy_inventory_products')) {
    const products = (await d1(`SELECT * FROM legacy_inventory_products ORDER BY id`)).results || [];
    const seqByCompanyPrefix = new Map();
    for (const p of products) {
      const newCatId = p.category_id != null ? catMap.get(p.category_id) ?? null : null;
      let prefix = 'XX';
      if (newCatId) {
        const row = (
          await d1(`SELECT code_prefix FROM inventory_categories WHERE id=?`, [newCatId])
        ).results?.[0];
        prefix = row?.code_prefix || 'XX';
      }
      const key = `${p.company_id}:${prefix}`;
      let seq = seqByCompanyPrefix.get(key) || 1;
      const total = Math.max(1, Number(p.quantity_total) || 1);
      const ids = [];
      for (let i = 0; i < total; i++) {
        const code = `${prefix}-${String(seq).padStart(4, '0')}`;
        seq += 1;
        const serial = i === 0 && p.serial_no ? p.serial_no : null;
        const info = await d1(
          `INSERT INTO inventory_items
            (company_id, category_id, asset_code, name, brand, model, serial_no, purchase_date, purchase_cost,
             warranty_expiry, validity_expiry, condition, status, notes, legacy_product_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, NULL, NULL, ?, 'available', ?, ?, ?, ?)
           RETURNING id`,
          [
            p.company_id,
            newCatId,
            code,
            p.name,
            serial,
            mapCondition(p.condition),
            p.notes || (p.tracking_no ? `Tracking: ${p.tracking_no}` : null),
            p.id,
            p.created_at || now,
            p.updated_at || now,
          ],
        );
        const itemId = info.results?.[0]?.id;
        if (itemId == null) throw new Error(`item insert failed for product ${p.id}`);
        ids.push(Number(itemId));
      }
      seqByCompanyPrefix.set(key, seq);
      productItems.set(p.id, ids);
    }
  }

  if (await hasTable('legacy_inventory_allocations')) {
    const allocs = (await d1(`SELECT * FROM legacy_inventory_allocations ORDER BY id`)).results || [];
    const nextItemCursor = new Map();
    for (const a of allocs) {
      const pool = productItems.get(a.product_id) || [];
      const qty = Math.max(1, Number(a.qty) || 1);
      let cursor = nextItemCursor.get(a.product_id) || 0;
      const status = String(a.status || '').toLowerCase();
      const isOpenOld = ['pending', 'accepted', 'allocated', 'issued'].includes(status) && !a.returned_at;

      for (let q = 0; q < qty; q++) {
        const itemId = pool[cursor];
        cursor += 1;
        if (!itemId) break;

        let returnedAt = a.returned_at || null;
        let returnReason = null;
        let notes = a.return_note || a.reason || null;

        if (status === 'returned') {
          returnedAt = a.returned_at || a.responded_at || a.requested_at;
          returnReason = 'Returned';
        } else if (status === 'expired' || status === 'pending' || status === 'cancelled') {
          returnedAt = a.responded_at || a.requested_at || now;
          returnReason = 'Not accepted (old system)';
          notes = [a.reason, a.cancel_reason, a.return_note].filter(Boolean).join(' · ') || notes;
        } else if (!isOpenOld && a.returned_at) {
          returnedAt = a.returned_at;
          returnReason = 'Returned';
        }

        if (isOpenOld) {
          await d1(`UPDATE inventory_items SET status='allocated', updated_at=? WHERE id=?`, [now, itemId]);
          returnedAt = null;
          returnReason = null;
        }

        await d1(
          `INSERT INTO inventory_allocations
            (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue, expected_return_date,
             returned_at, returned_by, condition_at_return, return_reason, return_reason_detail, notes,
             legacy_allocation_id, created_at)
           VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, ?, NULL, ?, ?, ?)`,
          [
            itemId,
            a.employee_id,
            a.company_id,
            a.requested_at || now,
            a.requested_by || null,
            returnedAt,
            returnReason,
            notes,
            a.id,
            a.requested_at || now,
          ],
        );
      }
      nextItemCursor.set(a.product_id, cursor);
    }
  }

  const after = {
    employees: await count('employees'),
    attendance: await count('attendance'),
    salary_records: await count('salary_records'),
    legacy_categories: before.legacy_categories,
    legacy_products: before.legacy_products,
    legacy_allocations: before.legacy_allocations,
    categories: await count('inventory_categories'),
    items: await count('inventory_items'),
    allocations: await count('inventory_allocations'),
    items_allocated: await count('inventory_items', `status='allocated'`),
    open_allocations: await count('inventory_allocations', `returned_at IS NULL`),
  };

  return { mode: 'migrate', before, after };
}

const result = prepare ? await runPrepare() : await runMigrate();
console.log(JSON.stringify(result, null, 2));
if (!prepare && result.before && result.after) {
  const ok =
    result.before.employees === result.after.employees &&
    result.before.attendance === result.after.attendance &&
    result.before.salary_records === result.after.salary_records;
  if (!ok) {
    console.error('FAIL: employees/attendance/salary_records changed');
    process.exit(2);
  }
}
