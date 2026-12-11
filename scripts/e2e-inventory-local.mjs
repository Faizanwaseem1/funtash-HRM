/**
 * Local E2E for inventory v2 on the vinext D1 file (no --remote).
 * create → allocate → held on employee → return → history has both legs.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { copyFileSync } from 'node:fs';

const DIR = join(process.cwd(), '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
const prefer = '93f7accafae156f3c3f400e8c765c1cc91e7424a7c96335b064fb44c5da401ff.sqlite';
const files = readdirSync(DIR).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
const file = files.includes(prefer) ? prefer : files[0];
const path = join(DIR, file);

// Safety: work on a temp copy then copy back only on success? For local test we mutate live local DB — use a unique asset code and clean up.
const db = new DatabaseSync(path);
const now = Date.now();
const tag = `E2E-${now}`;

const company = db.prepare(`SELECT id FROM companies ORDER BY id LIMIT 1`).get();
const emp = db.prepare(
  `SELECT id, full_name FROM employees WHERE company_id = ? AND lower(COALESCE(status,'active')) <> 'inactive' ORDER BY id LIMIT 1`,
).get(company.id);
if (!company || !emp) {
  console.error('FAIL: need a company and an active employee');
  process.exit(1);
}

let cat = db.prepare(`SELECT id, code_prefix FROM inventory_categories WHERE company_id = ? LIMIT 1`).get(company.id);
if (!cat) {
  const info = db.prepare(
    `INSERT INTO inventory_categories (company_id, name, code_prefix, active, created_at, updated_at) VALUES (?, ?, 'E2', 1, ?, ?)`,
  ).run(company.id, `E2E Cat ${tag}`, now, now);
  cat = { id: Number(info.lastInsertRowid), code_prefix: 'E2' };
}

const code = `E2-${String(now).slice(-6)}`;
const itemInfo = db.prepare(
  `INSERT INTO inventory_items
    (company_id, category_id, asset_code, name, brand, model, serial_no, purchase_date, purchase_cost,
     warranty_expiry, validity_expiry, condition, status, notes, created_at, updated_at)
   VALUES (?, ?, ?, ?, 'TestBrand', 'T1', 'SN-E2E', date('now'), 100, NULL, NULL, 'new', 'available', ?, ?, ?)`,
).run(company.id, cat.id, code, `E2E Item ${tag}`, tag, now, now);
const itemId = Number(itemInfo.lastInsertRowid);

db.prepare(
  `INSERT INTO inventory_allocations
    (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue, expected_return_date, notes, created_at)
   VALUES (?, ?, ?, ?, NULL, 'good', NULL, ?, ?)`,
).run(itemId, emp.id, company.id, now, tag, now);
db.prepare(`UPDATE inventory_items SET status='allocated', updated_at=? WHERE id=?`).run(now, itemId);

const held = db.prepare(
  `SELECT i.asset_code, e.full_name FROM inventory_allocations a
     JOIN inventory_items i ON i.id = a.item_id
     JOIN employees e ON e.id = a.employee_id
    WHERE a.employee_id = ? AND a.returned_at IS NULL AND i.id = ?`,
).get(emp.id, itemId);

if (!held) {
  console.error('FAIL: item not visible as held for employee after allocate');
  process.exit(1);
}

const open = db.prepare(`SELECT id FROM inventory_allocations WHERE item_id = ? AND returned_at IS NULL`).get(itemId);
db.prepare(
  `UPDATE inventory_allocations SET returned_at=?, returned_by=NULL, condition_at_return='good',
     return_reason='not needed', notes=? WHERE id=?`,
).run(now + 1, tag, open.id);
db.prepare(`UPDATE inventory_items SET status='available', updated_at=? WHERE id=?`).run(now + 1, itemId);

const history = db.prepare(
  `SELECT COUNT(*) AS n FROM inventory_allocations WHERE item_id = ?`,
).get(itemId);
const stillOpen = db.prepare(
  `SELECT COUNT(*) AS n FROM inventory_allocations WHERE item_id = ? AND returned_at IS NULL`,
).get(itemId);
const status = db.prepare(`SELECT status FROM inventory_items WHERE id = ?`).get(itemId);

// Unique open alloc constraint check
let uniqueOk = true;
try {
  db.prepare(
    `INSERT INTO inventory_allocations
      (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue, created_at)
     VALUES (?, ?, ?, ?, NULL, 'good', ?)`,
  ).run(itemId, emp.id, company.id, now + 2, now + 2);
  db.prepare(`UPDATE inventory_items SET status='allocated' WHERE id=?`).run(itemId);
  // second open should fail
  try {
    db.prepare(
      `INSERT INTO inventory_allocations
        (item_id, employee_id, company_id, allocated_at, allocated_by, condition_at_issue, created_at)
       VALUES (?, ?, ?, ?, NULL, 'good', ?)`,
    ).run(itemId, emp.id, company.id, now + 3, now + 3);
    uniqueOk = false;
  } catch {
    uniqueOk = true;
  }
  // close the test open
  db.prepare(`UPDATE inventory_allocations SET returned_at=? WHERE item_id=? AND returned_at IS NULL`).run(now + 4, itemId);
  db.prepare(`UPDATE inventory_items SET status='available' WHERE id=?`).run(itemId);
} catch (e) {
  console.error('FAIL unique-open setup', e.message);
  process.exit(1);
}

const counts = {
  categories: db.prepare(`SELECT COUNT(*) n FROM inventory_categories`).get().n,
  items: db.prepare(`SELECT COUNT(*) n FROM inventory_items`).get().n,
  allocations: db.prepare(`SELECT COUNT(*) n FROM inventory_allocations`).get().n,
  legacy_products: db.prepare(`SELECT COUNT(*) n FROM legacy_inventory_products`).get().n,
  legacy_allocations: db.prepare(`SELECT COUNT(*) n FROM legacy_inventory_allocations`).get().n,
};

db.close();

const ok = held.asset_code === code && Number(history.n) >= 1 && Number(stillOpen.n) === 0 && status.status === 'available' && uniqueOk;
console.log(JSON.stringify({
  ok,
  db: file.slice(0, 16),
  employee: emp.full_name,
  assetCode: code,
  heldAfterAllocate: held,
  historyRows: history.n,
  openAfterReturn: stillOpen.n,
  statusAfterReturn: status.status,
  uniqueOpenEnforced: uniqueOk,
  counts,
}, null, 2));
process.exit(ok ? 0 : 1);
