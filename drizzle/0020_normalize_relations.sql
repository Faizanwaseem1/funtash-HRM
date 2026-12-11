-- 0020: Normalize active relationships + cross-company integrity.
--
--  1. announcement_recipients  replaces announcements.target_employee_ids (JSON) for "selected employees" notices.
--  2. eod_report_recipients    replaces eod_report_settings.recipients (JSON) for the daily report.
--     The old JSON columns are left in place (no longer read or written) so a rollback of the code still works.
--     They will be dropped in a later migration once this release is confirmed.
--  3. Triggers that stop an employee, designation, leave type, user, warning or announcement target from
--     pointing at a different company. They check NEW / CHANGED rows only; existing rows are untouched
--     (run scripts/precheck-0020.sql first to list any existing mismatches).
--
-- Snapshots stay JSON on purpose: salary_records.breakdown, eod_report_log.recipients / results,
-- notification_log.provider_response, payroll_audit / leave_balance_audits.
--
-- Apply ONCE, after a backup:
--   npx.cmd wrangler d1 execute hrm-db --remote --config wrangler.remote.jsonc --file=drizzle/0020_normalize_relations.sql

/* ---------------------------------------------------------------- 1. announcement targets */

CREATE TABLE IF NOT EXISTS announcement_recipients (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  employee_id INTEGER NOT NULL REFERENCES employees(id),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_announcement_recipients_unique ON announcement_recipients (announcement_id, employee_id);
CREATE INDEX IF NOT EXISTS idx_announcement_recipients_employee ON announcement_recipients (employee_id);

-- Copy existing "selected employees" targets (same-company employees only).
INSERT OR IGNORE INTO announcement_recipients (announcement_id, employee_id, created_at)
SELECT a.id, CAST(j.value AS INTEGER), COALESCE(a.published_at, CAST(strftime('%s','now') AS INTEGER) * 1000)
  FROM announcements a,
       json_each(CASE WHEN json_valid(a.target_employee_ids) THEN a.target_employee_ids ELSE '[]' END) j
 WHERE a.target_type = 'employees'
   AND EXISTS (SELECT 1 FROM employees e WHERE e.id = CAST(j.value AS INTEGER) AND e.company_id = a.company_id);

/* ---------------------------------------------------------------- 2. daily report recipients */

CREATE TABLE IF NOT EXISTS eod_report_recipients (
  id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  email TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  CHECK (email = lower(trim(email)) AND instr(email, '@') > 1 AND length(email) <= 254)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_eod_report_recipients_unique ON eod_report_recipients (company_id, email);

INSERT OR IGNORE INTO eod_report_recipients (company_id, email, created_by, created_at)
SELECT s.company_id, lower(trim(j.value)), 'migration-0020', CAST(strftime('%s','now') AS INTEGER) * 1000
  FROM eod_report_settings s,
       json_each(CASE WHEN json_valid(s.recipients) THEN s.recipients ELSE '[]' END) j
 WHERE j.type = 'text' AND instr(trim(j.value), '@') > 1 AND length(trim(j.value)) <= 254;

/* ---------------------------------------------------------------- 3. same-company rules */

-- Employee ↔ designation
CREATE TRIGGER IF NOT EXISTS trg_employees_designation_company_ins
BEFORE INSERT ON employees
WHEN NEW.designation_id IS NOT NULL
 AND (SELECT company_id FROM designations WHERE id = NEW.designation_id) IS NOT NEW.company_id
BEGIN
  SELECT RAISE(ABORT, 'Designation belongs to a different company than the employee.');
END;

CREATE TRIGGER IF NOT EXISTS trg_employees_designation_company_upd
BEFORE UPDATE OF company_id, designation_id ON employees
WHEN NEW.designation_id IS NOT NULL
 AND (SELECT company_id FROM designations WHERE id = NEW.designation_id) IS NOT NEW.company_id
BEGIN
  SELECT RAISE(ABORT, 'Designation belongs to a different company than the employee.');
END;

CREATE TRIGGER IF NOT EXISTS trg_designations_company_upd
BEFORE UPDATE OF company_id ON designations
WHEN NEW.company_id IS NOT OLD.company_id
 AND EXISTS (SELECT 1 FROM employees e WHERE e.designation_id = NEW.id AND e.company_id IS NOT NEW.company_id)
BEGIN
  SELECT RAISE(ABORT, 'Designation is used by employees of its current company; it cannot move to another company.');
END;

-- Leave requests ↔ employee ↔ leave type
CREATE TRIGGER IF NOT EXISTS trg_leave_requests_company_ins
BEFORE INSERT ON leave_requests
WHEN (NEW.company_id IS NOT NULL AND NEW.company_id IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id))
  OR (NEW.leave_type_id IS NOT NULL AND (SELECT company_id FROM leave_types WHERE id = NEW.leave_type_id) IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id))
BEGIN
  SELECT RAISE(ABORT, 'Leave request company or leave type does not match the employee''s company.');
END;

CREATE TRIGGER IF NOT EXISTS trg_leave_requests_company_upd
BEFORE UPDATE OF employee_id, company_id, leave_type_id ON leave_requests
WHEN (NEW.company_id IS NOT NULL AND NEW.company_id IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id))
  OR (NEW.leave_type_id IS NOT NULL AND (SELECT company_id FROM leave_types WHERE id = NEW.leave_type_id) IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id))
BEGIN
  SELECT RAISE(ABORT, 'Leave request company or leave type does not match the employee''s company.');
END;

-- Leave balances ↔ employee ↔ leave type
CREATE TRIGGER IF NOT EXISTS trg_leave_balances_company_ins
BEFORE INSERT ON leave_balances
WHEN (SELECT company_id FROM leave_types WHERE id = NEW.leave_type_id) IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Leave balance: leave type belongs to a different company than the employee.');
END;

CREATE TRIGGER IF NOT EXISTS trg_leave_balances_company_upd
BEFORE UPDATE OF employee_id, leave_type_id ON leave_balances
WHEN (SELECT company_id FROM leave_types WHERE id = NEW.leave_type_id) IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Leave balance: leave type belongs to a different company than the employee.');
END;

-- Leave approvers ↔ company / leave type / employee
CREATE TRIGGER IF NOT EXISTS trg_leave_approvers_company_ins
BEFORE INSERT ON leave_approvers
WHEN (NEW.leave_type_id IS NOT NULL AND (SELECT company_id FROM leave_types WHERE id = NEW.leave_type_id) IS NOT NEW.company_id)
  OR (NEW.employee_id IS NOT NULL AND (SELECT company_id FROM employees WHERE id = NEW.employee_id) IS NOT NEW.company_id)
BEGIN
  SELECT RAISE(ABORT, 'Leave approver: leave type or employee belongs to a different company.');
END;

CREATE TRIGGER IF NOT EXISTS trg_leave_approvers_company_upd
BEFORE UPDATE OF company_id, leave_type_id, employee_id ON leave_approvers
WHEN (NEW.leave_type_id IS NOT NULL AND (SELECT company_id FROM leave_types WHERE id = NEW.leave_type_id) IS NOT NEW.company_id)
  OR (NEW.employee_id IS NOT NULL AND (SELECT company_id FROM employees WHERE id = NEW.employee_id) IS NOT NEW.company_id)
BEGIN
  SELECT RAISE(ABORT, 'Leave approver: leave type or employee belongs to a different company.');
END;

-- Logins ↔ employee (super admins may have no company)
CREATE TRIGGER IF NOT EXISTS trg_users_company_ins
BEFORE INSERT ON users
WHEN NEW.employee_id IS NOT NULL AND NEW.company_id IS NOT NULL
 AND NEW.company_id IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Login company does not match the employee''s company.');
END;

CREATE TRIGGER IF NOT EXISTS trg_users_company_upd
BEFORE UPDATE OF employee_id, company_id ON users
WHEN NEW.employee_id IS NOT NULL AND NEW.company_id IS NOT NULL
 AND NEW.company_id IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Login company does not match the employee''s company.');
END;

-- Salary options ↔ designation
CREATE TRIGGER IF NOT EXISTS trg_salary_options_company_ins
BEFORE INSERT ON salary_options
WHEN NEW.designation_id IS NOT NULL AND (SELECT company_id FROM designations WHERE id = NEW.designation_id) IS NOT NEW.company_id
BEGIN
  SELECT RAISE(ABORT, 'Salary option: designation belongs to a different company.');
END;

CREATE TRIGGER IF NOT EXISTS trg_salary_options_company_upd
BEFORE UPDATE OF company_id, designation_id ON salary_options
WHEN NEW.designation_id IS NOT NULL AND (SELECT company_id FROM designations WHERE id = NEW.designation_id) IS NOT NEW.company_id
BEGIN
  SELECT RAISE(ABORT, 'Salary option: designation belongs to a different company.');
END;

-- Warnings ↔ employee
CREATE TRIGGER IF NOT EXISTS trg_warnings_company_ins
BEFORE INSERT ON warnings
WHEN NEW.company_id IS NOT NULL AND NEW.company_id IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Warning company does not match the employee''s company.');
END;

CREATE TRIGGER IF NOT EXISTS trg_warnings_company_upd
BEFORE UPDATE OF employee_id, company_id ON warnings
WHEN NEW.company_id IS NOT NULL AND NEW.company_id IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Warning company does not match the employee''s company.');
END;

-- Announcement targets ↔ announcement company
CREATE TRIGGER IF NOT EXISTS trg_announcement_recipients_company_ins
BEFORE INSERT ON announcement_recipients
WHEN (SELECT company_id FROM announcements WHERE id = NEW.announcement_id) IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Announcement target belongs to a different company than the announcement.');
END;

CREATE TRIGGER IF NOT EXISTS trg_announcement_recipients_company_upd
BEFORE UPDATE OF announcement_id, employee_id ON announcement_recipients
WHEN (SELECT company_id FROM announcements WHERE id = NEW.announcement_id) IS NOT (SELECT company_id FROM employees WHERE id = NEW.employee_id)
BEGIN
  SELECT RAISE(ABORT, 'Announcement target belongs to a different company than the announcement.');
END;
