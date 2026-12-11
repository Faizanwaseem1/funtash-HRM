-- 0028_access_roles: named roles with page access, assigned to logins, plus the activity log.
-- Safe to re-run: everything is IF NOT EXISTS except the ALTER TABLE at the very end, which runs once
-- (on a re-run only that last line fails with "duplicate column name" — everything above is already applied).
-- Company admins with no access_role_id automatically get the ready-made "Company admin" role (access.ts).
CREATE TABLE IF NOT EXISTS access_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  pages TEXT NOT NULL DEFAULT '[]',        -- JSON array of page names
  is_system INTEGER NOT NULL DEFAULT 0,    -- 1 = the ready-made "Company admin" role (cannot be deleted)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_access_roles_name ON access_roles(name COLLATE NOCASE);

INSERT INTO access_roles (name, pages, is_system, created_at, updated_at, updated_by)
SELECT 'Company admin',
       '["Overview","Employees","Attendance","Payroll","Leave","Announcements","Companies","Designations","Holidays","Biometric Devices"]',
       1, CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000, 'migration'
WHERE NOT EXISTS (SELECT 1 FROM access_roles WHERE is_system = 1);


CREATE TABLE IF NOT EXISTS activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  user_email TEXT,
  user_name TEXT,
  login_role TEXT,         -- company_admin | employee
  access_role TEXT,        -- role name at the time (HR, Registrar, Company admin…)
  company_id INTEGER,
  page TEXT,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  action TEXT,
  details TEXT,            -- JSON of what was sent (passwords and files removed)
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at);
CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_log(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_activity_company ON activity_log(company_id, created_at);

-- Runs once (last on purpose).
ALTER TABLE users ADD COLUMN access_role_id INTEGER REFERENCES access_roles(id);
