-- HR attendance corrections are append-only so each correction retains its actor, timestamp, and reason.
CREATE TABLE IF NOT EXISTS attendance_corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  work_date TEXT NOT NULL,
  correction_type TEXT NOT NULL CHECK (correction_type IN ('mark_present', 'set_times')),
  check_in INTEGER,
  check_out INTEGER,
  reason TEXT NOT NULL,
  corrected_by INTEGER NOT NULL REFERENCES users(id),
  corrected_by_email TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idx_attendance_corrections_employee_date
  ON attendance_corrections (employee_id, work_date, id);
--> statement-breakpoint
ALTER TABLE salary_records ADD COLUMN attendance_breakdown TEXT;
