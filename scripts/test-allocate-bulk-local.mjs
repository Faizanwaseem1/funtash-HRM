/**
 * Local tests for bulk allocate stock checks (no --remote).
 * Creates a controlled product with 5 available units, then:
 *   a) allocate 2 → available becomes 3
 *   b) request 4 → reject (only 3), nothing new allocated
 *   c) product with 0 available shown as out of stock
 * Cleans up all test rows afterwards.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DIR = join(process.cwd(), '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
const prefer = '93f7accafae156f3c3f400e8c765c1cc91e7424a7c96335b064fb44c5da401ff.sqlite';
const files = readdirSync(DIR).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
const file = files.includes(prefer) ? prefer : files[0];
const db = new DatabaseSync(join(DIR, file));

function productKey(r) {
  return [
    r.category_id == null ? '0' : String(r.category_id),
    String(r.name || '').trim().toLowerCase(),
    String(r.brand || '').trim().toLowerCase(),
    String(r.model || '').trim().toLowerCase(),
  ].join('|');
}

function availableIds(companyId, key) {
  const [cat, name, brand, model] = key.split('|');
  return db
    .prepare(
      `SELECT id FROM inventory_items
        WHERE company_id = ? AND status = 'available'
          AND COALESCE(category_id, 0) = ?
          AND lower(trim(name)) = ?
          AND lower(trim(COALESCE(brand, ''))) = ?
          AND lower(trim(COALESCE(model, ''))) = ?
        ORDER BY created_at ASC, id ASC`,
    )
    .all(companyId, Number(cat), name, brand, model)
    .map((r) => r.id);
}

function countAvailable(companyId, key) {
  return availableIds(companyId, key).length;
}

/** Mirror of bulk route stock gate (all-or-nothing). */
function tryAllocate(companyId, employeeId, key, qty, tag, stamp) {
  const free = availableIds(companyId, key);
  const nameRow = db
    .prepare(
      `SELECT name FROM inventory_items WHERE company_id = ? AND lower(trim(name)) = ? LIMIT 1`,
    )
    .get(companyId, key.split('|')[1]);
  const productName = nameRow?.name || 'Item';
  if (qty > free.length) {
    return {
      ok: false,
      status: 409,
      body: {
        error: 'Quantity not available',
        productName,
        productKey: key,
        requested: qty,
        available: free.length,
        message: `Quantity not available — only ${free.length} in stock`,
      },
      allocatedIds: [],
    };
  }
  const take = free.slice(0, qty);
  db.prepare('BEGIN').run();
  try {
    for (const id of take) {
      const u = db
        .prepare(
          `UPDATE inventory_items SET status='allocated', updated_at=? WHERE id=? AND status='available'`,
        )
        .run(stamp, id);
      if (u.changes !== 1) throw new Error('race');
      db.prepare(
        `INSERT INTO inventory_allocations
          (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue, notes, created_at)
         VALUES (?, ?, ?, ?, NULL, 'good', ?, ?)`,
      ).run(id, employeeId, companyId, stamp, tag, stamp);
    }
    db.prepare('COMMIT').run();
    return { ok: true, status: 200, allocatedIds: take };
  } catch (e) {
    try { db.prepare('ROLLBACK').run(); } catch { /* ignore */ }
    return { ok: false, status: 409, body: { error: String(e.message) }, allocatedIds: [] };
  }
}

const emp = db
  .prepare(
    `SELECT id, company_id, full_name FROM employees
      WHERE lower(COALESCE(status,'active')) <> 'inactive'
      ORDER BY id LIMIT 1`,
  )
  .get();
if (!emp) {
  console.error('FAIL: no active employee');
  process.exit(1);
}

const now = Date.now();
const tag = `bulk-test-${now}`;
const productName = `Bulk Stock Test ${now}`;
const itemIds = [];

// Seed exactly 5 available units of one product
for (let i = 1; i <= 5; i++) {
  const info = db
    .prepare(
      `INSERT INTO inventory_items
        (company_id, category_id, asset_code, name, brand, model, condition, status, notes, created_at, updated_at)
       VALUES (?, NULL, ?, ?, 'TestBrand', 'M1', 'new', 'available', ?, ?, ?)`,
    )
    .run(emp.company_id, `BT-${String(now).slice(-5)}-${i}`, productName, tag, now, now);
  itemIds.push(Number(info.lastInsertRowid));
}

const key = productKey({ category_id: null, name: productName, brand: 'TestBrand', model: 'M1' });
const before = countAvailable(emp.company_id, key);

// (a) allocate 2 of 5
const a = tryAllocate(emp.company_id, emp.id, key, 2, tag, now);
const afterA = countAvailable(emp.company_id, key);
const aOk = a.ok && before === 5 && afterA === 3;

// (b) request 4 when only 3 left → 409, stock unchanged
const b = tryAllocate(emp.company_id, emp.id, key, 4, tag, now + 1);
const afterB = countAvailable(emp.company_id, key);
const bOk =
  !b.ok &&
  b.status === 409 &&
  b.body?.error === 'Quantity not available' &&
  b.body?.available === 3 &&
  b.body?.requested === 4 &&
  afterB === 3 &&
  /only 3 in stock/i.test(b.body?.message || '');

// (c) zero-available product — disable / out of stock
const zeroName = `Zero Stock ${now}`;
const zInfo = db
  .prepare(
    `INSERT INTO inventory_items
      (company_id, category_id, asset_code, name, brand, model, condition, status, notes, created_at, updated_at)
     VALUES (?, NULL, ?, ?, NULL, NULL, 'new', 'allocated', ?, ?, ?)`,
  )
  .run(emp.company_id, `ZS-${String(now).slice(-6)}`, zeroName, tag, now, now);
const zeroId = Number(zInfo.lastInsertRowid);
const zeroKey = productKey({ category_id: null, name: zeroName, brand: null, model: null });
const zeroAvail = countAvailable(emp.company_id, zeroKey);

// Stock grouping like GET /api/inventory/stock
const groups = {};
for (const r of db
  .prepare(`SELECT category_id, name, brand, model, status FROM inventory_items WHERE company_id = ? AND notes = ?`)
  .all(emp.company_id, tag)) {
  const k = productKey(r);
  if (!groups[k]) groups[k] = { name: r.name, available: 0 };
  if (r.status === 'available') groups[k].available += 1;
}
const cOk = zeroAvail === 0 && groups[zeroKey]?.available === 0;

// Cleanup: close test allocations, delete test items
const allocs = db.prepare(`SELECT id, item_id FROM inventory_allocations WHERE notes = ?`).all(tag);
for (const row of allocs) {
  db.prepare(
    `UPDATE inventory_allocations SET returned_at=?, return_reason='not needed', condition_at_return='good' WHERE id=?`,
  ).run(Date.now(), row.id);
}
db.prepare(`DELETE FROM inventory_allocations WHERE notes = ?`).run(tag);
db.prepare(`DELETE FROM inventory_items WHERE notes = ?`).run(tag);

const leftover = db.prepare(`SELECT COUNT(*) AS n FROM inventory_items WHERE notes = ?`).get(tag).n;

const report = {
  ok: aOk && bOk && cOk && leftover === 0,
  db: file.slice(0, 16),
  employee: emp.full_name,
  product: productName,
  a: { before, allocated: a.allocatedIds.length, after: afterA, ok: aOk },
  b: {
    requested: 4,
    response: b.body,
    availableAfterReject: afterB,
    ok: bOk,
  },
  c: { product: zeroName, available: zeroAvail, outOfStockBadge: groups[zeroKey]?.available === 0, ok: cOk },
  cleanup: { deletedItems: itemIds.length + 1, deletedAllocations: allocs.length, leftover },
};

console.log(JSON.stringify(report, null, 2));
db.close();
process.exit(report.ok ? 0 : 1);
