-- 0029_inventory_v2: one-row-per-asset inventory.
-- IMPORTANT: before applying on a DB that still has the old qty-based tables, run:
--   node scripts/migrate-inventory-data-local.mjs --prepare
-- which renames them to legacy_* (never drops). Fresh DBs skip that step.
-- After apply, run: node scripts/migrate-inventory-data-local.mjs  (copies data + prints counts).

CREATE TABLE inventory_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  code_prefix TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_cat_company_name ON inventory_categories (company_id, name COLLATE NOCASE);

CREATE TABLE inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  category_id INTEGER REFERENCES inventory_categories(id),
  asset_code TEXT NOT NULL,
  name TEXT NOT NULL,
  brand TEXT,
  model TEXT,
  serial_no TEXT,
  purchase_date TEXT,
  purchase_cost REAL,
  warranty_expiry TEXT,
  validity_expiry TEXT,
  condition TEXT NOT NULL DEFAULT 'new',
  status TEXT NOT NULL DEFAULT 'available',
  notes TEXT,
  legacy_product_id INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_items_company_code ON inventory_items (company_id, asset_code COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_inv_items_company_status ON inventory_items (company_id, status);
CREATE INDEX IF NOT EXISTS idx_inv_items_category ON inventory_items (company_id, category_id);
CREATE INDEX IF NOT EXISTS idx_inv_items_expiry ON inventory_items (warranty_expiry, validity_expiry);

CREATE TABLE inventory_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES inventory_items(id),
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  company_id INTEGER NOT NULL REFERENCES companies(id),
  allocated_at INTEGER NOT NULL,
  allocated_by INTEGER,
  condition_at_issue TEXT,
  expected_return_date TEXT,
  returned_at INTEGER,
  returned_by INTEGER,
  condition_at_return TEXT,
  return_reason TEXT,
  return_reason_detail TEXT,
  notes TEXT,
  legacy_allocation_id INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inv_alloc_item ON inventory_allocations (item_id, returned_at);
CREATE INDEX IF NOT EXISTS idx_inv_alloc_employee ON inventory_allocations (employee_id, returned_at);
CREATE INDEX IF NOT EXISTS idx_inv_alloc_company ON inventory_allocations (company_id, allocated_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_alloc_open_item ON inventory_allocations (item_id) WHERE returned_at IS NULL;

UPDATE access_roles
SET pages = replace(pages, '"Biometric Devices"]', '"Biometric Devices","Inventory"]'),
    updated_at = CAST(strftime('%s','now') AS INTEGER) * 1000
WHERE is_system = 1
  AND pages NOT LIKE '%"Inventory"%'
  AND pages LIKE '%"Biometric Devices"%';
