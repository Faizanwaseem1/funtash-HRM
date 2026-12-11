-- Company-scoped payroll policy audit and stored component totals for frozen payroll snapshots.
CREATE TABLE IF NOT EXISTS payroll_policy_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  action TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  reason TEXT NOT NULL,
  changed_by INTEGER,
  changed_by_email TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payroll_policy_audit_company_created
  ON payroll_policy_audit (company_id, created_at);

ALTER TABLE salary_records ADD COLUMN configured_allowances REAL NOT NULL DEFAULT 0;
ALTER TABLE salary_records ADD COLUMN configured_deductions REAL NOT NULL DEFAULT 0;
ALTER TABLE salary_records ADD COLUMN tax_deduction REAL NOT NULL DEFAULT 0;
ALTER TABLE salary_records ADD COLUMN overtime_pay REAL NOT NULL DEFAULT 0;
