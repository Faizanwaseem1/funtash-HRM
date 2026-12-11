/**
 * Local-only inventory v2 data migrate.
 *   --prepare  rename old qty tables → legacy_* (so 0029 can create new tables)
 *   (default)  copy categories/products/allocations into new schema + print counts
 */
import { copyFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DIR = join(process.cwd(), '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
const prepare = process.argv.includes('--prepare');

function dbs() {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite')
    .map((f) => join(DIR, f));
}

function hasTable(db, name) {
  return Boolean(
    db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name=?`).get(name),
  );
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

function prepareDb(path) {
  const db = new DatabaseSync(path);
  const renamed = [];
  for (const [from, to] of [
    ['inventory_allocations', 'legacy_inventory_allocations'],
    ['inventory_products', 'legacy_inventory_products'],
    ['inventory_categories', 'legacy_inventory_categories'],
  ]) {
    if (hasTable(db, from) && !hasTable(db, to)) {
      // Only rename if this is the OLD qty schema (has quantity_total / qty).
      const cols = db.prepare(`PRAGMA table_info(${from})`).all().map((c) => c.name);
      const isLegacy =
        (from === 'inventory_products' && cols.includes('quantity_total')) ||
        (from === 'inventory_allocations' && cols.includes('product_id')) ||
        (from === 'inventory_categories' && !cols.includes('code_prefix'));
      if (isLegacy) {
        db.exec(`ALTER TABLE ${from} RENAME TO ${to}`);
        renamed.push(`${from} → ${to}`);
      }
    }
  }
  db.close();
  return renamed;
}

function migrateDb(path) {
  const db = new DatabaseSync(path);
  if (!hasTable(db, 'legacy_inventory_products') && !hasTable(db, 'inventory_items')) {
    db.close();
    return { path, skipped: 'no legacy inventory and no new tables' };
  }
  if (!hasTable(db, 'inventory_items')) {
    db.close();
    return { path, skipped: 'run wrangler migrations apply first' };
  }

  const before = {
    legacy_categories: hasTable(db, 'legacy_inventory_categories')
      ? db.prepare(`SELECT COUNT(*) AS n FROM legacy_inventory_categories`).get().n
      : 0,
    legacy_products: hasTable(db, 'legacy_inventory_products')
      ? db.prepare(`SELECT COUNT(*) AS n FROM legacy_inventory_products`).get().n
      : 0,
    legacy_allocations: hasTable(db, 'legacy_inventory_allocations')
      ? db.prepare(`SELECT COUNT(*) AS n FROM legacy_inventory_allocations`).get().n
      : 0,
    items: db.prepare(`SELECT COUNT(*) AS n FROM inventory_items`).get().n,
    allocations: db.prepare(`SELECT COUNT(*) AS n FROM inventory_allocations`).get().n,
    categories: db.prepare(`SELECT COUNT(*) AS n FROM inventory_categories`).get().n,
  };

  if (before.items > 0 || before.categories > 0) {
    db.close();
    return { path, before, after: before, note: 'already migrated — skipped' };
  }

  const now = Date.now();
  db.exec('BEGIN');
  try {
    const catMap = new Map(); // legacyCatId → newCatId
    if (hasTable(db, 'legacy_inventory_categories')) {
      const cats = db.prepare(`SELECT * FROM legacy_inventory_categories`).all();
      const ins = db.prepare(
        `INSERT INTO inventory_categories (company_id, name, code_prefix, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      );
      for (const c of cats) {
        const prefix = prefixFromName(c.name);
        const info = ins.run(c.company_id, c.name, prefix, c.active ? 1 : 0, c.created_at || now, now);
        catMap.set(c.id, Number(info.lastInsertRowid));
      }
    }

    /** legacy_product_id → [itemId, ...] in creation order */
    const productItems = new Map();
    if (hasTable(db, 'legacy_inventory_products')) {
      const products = db.prepare(`SELECT * FROM legacy_inventory_products ORDER BY id`).all();
      const seqByCompanyPrefix = new Map(); // `${companyId}:${prefix}` → next number
      const insItem = db.prepare(
        `INSERT INTO inventory_items
          (company_id, category_id, asset_code, name, brand, model, serial_no, purchase_date, purchase_cost,
           warranty_expiry, validity_expiry, condition, status, notes, legacy_product_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, NULL, NULL, ?, 'available', ?, ?, ?, ?)`,
      );

      for (const p of products) {
        const newCatId = p.category_id != null ? catMap.get(p.category_id) ?? null : null;
        let prefix = 'XX';
        if (newCatId) {
          const row = db.prepare(`SELECT code_prefix FROM inventory_categories WHERE id=?`).get(newCatId);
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
          const info = insItem.run(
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
          );
          ids.push(Number(info.lastInsertRowid));
        }
        seqByCompanyPrefix.set(key, seq);
        productItems.set(p.id, ids);
      }
    }

    if (hasTable(db, 'legacy_inventory_allocations')) {
      const allocs = db
        .prepare(`SELECT * FROM legacy_inventory_allocations ORDER BY id`)
        .all();
      const insAlloc = db.prepare(
        `INSERT INTO inventory_allocations
          (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue, expected_return_date,
           returned_at, returned_by, condition_at_return, return_reason, return_reason_detail, notes,
           legacy_allocation_id, created_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, NULL, ?, NULL, ?, ?, ?)`,
      );
      const nextItemCursor = new Map(); // productId → index into productItems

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
            // Keep open → mark item allocated
            db.prepare(`UPDATE inventory_items SET status='allocated', updated_at=? WHERE id=?`).run(now, itemId);
            returnedAt = null;
            returnReason = null;
          }

          insAlloc.run(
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
          ); // 10 binds: item, emp, co, alloc_at, by, returned_at, reason, notes, legacy_id, created_at
        }
        nextItemCursor.set(a.product_id, cursor);
      }
    }

    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    db.close();
    throw e;
  }

  const after = {
    legacy_categories: before.legacy_categories,
    legacy_products: before.legacy_products,
    legacy_allocations: before.legacy_allocations,
    categories: db.prepare(`SELECT COUNT(*) AS n FROM inventory_categories`).get().n,
    items: db.prepare(`SELECT COUNT(*) AS n FROM inventory_items`).get().n,
    allocations: db.prepare(`SELECT COUNT(*) AS n FROM inventory_allocations`).get().n,
    items_allocated: db.prepare(`SELECT COUNT(*) AS n FROM inventory_items WHERE status='allocated'`).get().n,
    open_allocations: db.prepare(`SELECT COUNT(*) AS n FROM inventory_allocations WHERE returned_at IS NULL`).get().n,
  };
  db.close();
  return { path, before, after };
}

const results = [];
for (const path of dbs()) {
  if (prepare) {
    const renamed = prepareDb(path);
    results.push({ path, renamed });
  } else {
    results.push(migrateDb(path));
  }
}
console.log(JSON.stringify({ mode: prepare ? 'prepare' : 'migrate', results }, null, 2));
