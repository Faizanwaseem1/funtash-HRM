-- Designation categories per company + department (admin-managed).
CREATE TABLE IF NOT EXISTS designation_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  department TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (company_id, department, name)
);
-- Start with the categories already used by designations.
INSERT OR IGNORE INTO designation_categories (company_id, department, name, created_at)
SELECT DISTINCT company_id, department, category, CAST(strftime('%s','now') AS INTEGER) * 1000
FROM designations WHERE category IS NOT NULL AND category <> '' AND department IS NOT NULL AND department <> '';

-- Active / inactive history with reason and performance.
CREATE TABLE IF NOT EXISTS employee_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  status TEXT NOT NULL,
  reason TEXT,
  last_working_day TEXT,
  performance_rating INTEGER,
  performance_notes TEXT,
  changed_by INTEGER,
  changed_by_email TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_status_history_employee ON employee_status_history(employee_id);

-- Loans given to employees, repaid by monthly payroll deduction.
CREATE TABLE IF NOT EXISTS employee_loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  amount REAL NOT NULL,
  reason TEXT NOT NULL,
  installment REAL NOT NULL,
  start_month TEXT NOT NULL,
  disbursed_on TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_by INTEGER,
  created_by_email TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_loans_employee ON employee_loans(employee_id);

-- One row per loan per processed payroll month.
CREATE TABLE IF NOT EXISTS loan_repayments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  loan_id INTEGER NOT NULL REFERENCES employee_loans(id),
  employee_id INTEGER NOT NULL,
  payroll_month TEXT NOT NULL,
  amount REAL NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (loan_id, payroll_month)
);

ALTER TABLE salary_records ADD COLUMN loan_deduction REAL NOT NULL DEFAULT 0;
