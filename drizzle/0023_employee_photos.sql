-- Employee profile photos (small JPEG, stored as a data URL). Kept out of the employees
-- table so employee lists stay small; the photo is loaded only when shown.
CREATE TABLE IF NOT EXISTS employee_photos (
  employee_id INTEGER PRIMARY KEY REFERENCES employees(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
