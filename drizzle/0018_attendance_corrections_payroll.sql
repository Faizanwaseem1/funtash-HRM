-- 0018: HR attendance corrections + payroll compensation / breakdown.
-- Apply ONCE, after a backup:
--   npx wrangler d1 execute hrm-db --remote --config wrangler.remote.jsonc --file=drizzle/0018_attendance_corrections_payroll.sql

-- One correction per employee per day, made by HR in the Employee Inspector.
--   kind 'present' : the day is paid in full (forgot to punch, official duty, etc.)
--   kind 'times'   : HR-entered check-in and/or check-out replace the machine's; the day is judged normally.
CREATE TABLE IF NOT EXISTS attendance_corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  work_date TEXT NOT NULL,
  kind TEXT NOT NULL,
  check_in TEXT,
  check_out TEXT,
  reason TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_by TEXT,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_corrections_emp_date ON attendance_corrections (employee_id, work_date);

-- Payroll: compensation (replaces automatic overtime) and a frozen per-day breakdown for processed months.
ALTER TABLE salary_records ADD COLUMN compensation REAL;
ALTER TABLE salary_records ADD COLUMN compensation_reason TEXT;
ALTER TABLE salary_records ADD COLUMN half_day_deduction REAL;
ALTER TABLE salary_records ADD COLUMN absent_deduction REAL;
ALTER TABLE salary_records ADD COLUMN breakdown TEXT;
