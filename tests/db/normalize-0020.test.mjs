// Local test for migration 0020 (no Cloudflare, no production).
// Run from the project folder:  node --test tests/db/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const root = process.cwd();
const migrations = readdirSync(join(root, 'drizzle')).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
const sql = f => readFileSync(join(root, f), 'utf8');

function freshDb({ upTo }) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const f of migrations) {
    if (f.slice(0, 4) > upTo) break;
    db.exec(sql(join('drizzle', f)));
  }
  db.exec(sql('scripts/local-baseline-drift.sql'));
  return db;
}

function seed(db) {
  db.exec(`
    INSERT INTO companies (id, name, address, logo_key, focal_person_name, focal_person_email, phone, website, is_active, created_at)
    VALUES (1, 'Funtash', 'a', 'FT', 'x', 'x@x.com', '1', 'w', 1, 0), (2, 'Grape', 'a', 'GT', 'x', 'x@x.com', '1', 'w', 1, 0);
    INSERT INTO designations (id, company_id, name, category, department, is_active) VALUES
      (10, 1, 'Developer', 'Tech', 'Engineering', 1), (11, 2, 'Developer', 'Tech', 'Engineering', 1), (12, 1, 'Designer', 'Tech', 'Design', 1);
  `);
  const emp = db.prepare(`INSERT INTO employees (id, employee_code, company_id, designation_id, full_name, father_name, cnic, date_of_birth,
      address, personal_email, phone, emergency_name, emergency_relation, emergency_phone, joined_at, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'f', ?, '1990-01-01', 'a', ?, '1', 'e', 'r', '1', '2026-01-01', 'active', 0)`);
  emp.run(1, 'E1', 1, 10, 'Ali', 'c1', 'ali@x.com');
  emp.run(2, 'E2', 1, 12, 'Sara', 'c2', 'sara@x.com');
  emp.run(3, 'E3', 2, 11, 'Hamza', 'c3', 'hamza@x.com');
  db.exec(`
    INSERT INTO leave_types (id, company_id, name, code, is_paid, annual_quota, accrual, carry_forward, requires_approval, approver_roles, active, created_at, updated_at)
    VALUES (100, 1, 'Casual F', 'CLF', 1, 10, 'yearly', 0, 1, '[]', 1, 0, 0), (200, 2, 'Casual G', 'CLG', 1, 10, 'yearly', 0, 1, '[]', 1, 0, 0);
  `);
}

const throwsCompany = (fn, msg) => assert.throws(fn, err => /company/i.test(String(err.message)), msg);

test('0020 copies JSON targets/recipients into child tables (same company only, cleaned)', () => {
  const db = freshDb({ upTo: '0019' });
  seed(db);
  db.exec(`
    INSERT INTO announcements (id, company_id, title, body, audience, channels, is_pinned, published_by, published_at, target_type, target_employee_ids)
    VALUES (1, 1, 'T', 'B', '2 selected', '["HRM"]', 0, 'hr', 1000, 'employees', '[1, 3, 999]'),
           (2, 1, 'T2', 'B', 'All', '["HRM"]', 0, 'hr', 1000, 'company', NULL),
           (3, 1, 'Bad', 'B', 'x', '["HRM"]', 0, 'hr', 1000, 'employees', 'not json');
    INSERT INTO eod_report_settings (company_id, recipients) VALUES
      (1, '["Boss@X.com", " hr@x.com ", "not-an-email", 5]'),
      (2, '["a@x.com","b@x.com","c@x.com","d@x.com"]');
  `);
  db.exec(sql('drizzle/0020_normalize_relations.sql'));

  const targets = db.prepare('SELECT announcement_id, employee_id FROM announcement_recipients ORDER BY employee_id').all();
  assert.deepEqual(targets.map(r => [r.announcement_id, r.employee_id]), [[1, 1]], 'only same-company, existing employees are copied');

  const emails = db.prepare('SELECT email FROM eod_report_recipients WHERE company_id = 1 ORDER BY email').all().map(r => r.email);
  assert.deepEqual(emails, ['boss@x.com', 'hr@x.com']);
  // company 2 keeps all its addresses
  assert.equal(db.prepare('SELECT COUNT(*) n FROM eod_report_recipients WHERE company_id = 2').get().n, 4);

  // the query eod.ts uses returns a JSON list in insertion order
  const row = db.prepare(`SELECT (SELECT json_group_array(email) FROM (SELECT r.email FROM eod_report_recipients r WHERE r.company_id = c.id ORDER BY r.id)) AS recipients FROM companies c WHERE c.id = 1`).get();
  assert.deepEqual(JSON.parse(row.recipients), ['boss@x.com', 'hr@x.com']);
});

test('0020 can run twice without duplicating rows', () => {
  const db = freshDb({ upTo: '0019' });
  seed(db);
  db.exec(`INSERT INTO eod_report_settings (company_id, recipients) VALUES (1, '["a@x.com"]')`);
  db.exec(sql('drizzle/0020_normalize_relations.sql'));
  const before = db.prepare('SELECT COUNT(*) n FROM eod_report_recipients').get().n;
  db.exec(sql('drizzle/0020_normalize_relations.sql'));
  assert.equal(db.prepare('SELECT COUNT(*) n FROM eod_report_recipients').get().n, before);
});

test('employee ↔ designation must be the same company', () => {
  const db = freshDb({ upTo: '0020' });
  seed(db);
  throwsCompany(() => db.exec(`UPDATE employees SET designation_id = 11 WHERE id = 1`), 'designation of company 2 on company 1 employee');
  throwsCompany(() => db.exec(`UPDATE employees SET company_id = 2 WHERE id = 1`), 'moving company without fixing designation');
  // what /api/employees/bulk does: re-link to same-named designation in the new company
  db.prepare(`UPDATE employees
      SET designation_id = (SELECT d2.id FROM designations d1 JOIN designations d2 ON d2.name = d1.name AND d2.company_id = ?
                             WHERE d1.id = employees.designation_id LIMIT 1),
          company_id = ?
    WHERE id IN (SELECT value FROM json_each(?)) AND COALESCE(company_id, 0) <> ?`).run(2, 2, '[1,2]', 2);
  const moved = db.prepare('SELECT id, company_id, designation_id FROM employees WHERE id IN (1,2) ORDER BY id').all();
  assert.deepEqual(moved.map(r => [r.id, r.company_id, r.designation_id]), [[1, 2, 11], [2, 2, null]]);
  throwsCompany(() => db.exec(`UPDATE designations SET company_id = 1 WHERE id = 11`), 'designation in use cannot move company');
});

test('leave requests, balances and approvers must match the employee company', () => {
  const db = freshDb({ upTo: '0020' });
  seed(db);
  const insReq = (emp, company, type) => db.prepare(`INSERT INTO leave_requests (employee_id, leave_type, starts_on, ends_on, status, company_id, leave_type_id, is_half_day, paid_days, unpaid_days)
      VALUES (?, 'Casual', '2026-10-01', '2026-10-01', 'pending', ?, ?, 0, 1, 0)`).run(emp, company, type);
  insReq(1, 1, 100);
  throwsCompany(() => insReq(1, 2, 100), 'wrong company on request');
  throwsCompany(() => insReq(1, 1, 200), 'leave type of other company');
  // approving (status change) is not blocked
  db.exec(`UPDATE leave_requests SET status = 'approved' WHERE employee_id = 1`);
  db.exec(`INSERT INTO leave_balances (employee_id, leave_type_id, year, entitled, used, pending, updated_at) VALUES (1, 100, 2026, 10, 0, 0, 0)`);
  throwsCompany(() => db.exec(`INSERT INTO leave_balances (employee_id, leave_type_id, year, entitled, used, pending, updated_at) VALUES (3, 100, 2026, 10, 0, 0, 0)`));
  db.exec(`INSERT INTO users (id, email, employee_id, password_hash, role, company_id, is_active, must_change_password, failed_login_count, created_at, updated_at)
           VALUES (50, 'a@x.com', NULL, 'h', 'company_admin', 1, 1, 0, 0, 0, 0)`);
  throwsCompany(() => db.exec(`INSERT INTO leave_approvers (company_id, leave_type_id, employee_id, approver_user_id, priority, active) VALUES (1, 200, NULL, 50, 1, 1)`));
  throwsCompany(() => db.exec(`INSERT INTO leave_approvers (company_id, leave_type_id, employee_id, approver_user_id, priority, active) VALUES (1, NULL, 3, 50, 1, 1)`));
});

test('logins, warnings and announcement targets must match the company', () => {
  const db = freshDb({ upTo: '0020' });
  seed(db);
  throwsCompany(() => db.exec(`INSERT INTO users (email, employee_id, password_hash, role, company_id, is_active, must_change_password, failed_login_count, created_at, updated_at)
                               VALUES ('ali@x.com', 1, 'h', 'employee', 2, 1, 0, 0, 0, 0)`));
  db.exec(`INSERT INTO users (email, employee_id, password_hash, role, company_id, is_active, must_change_password, failed_login_count, created_at, updated_at)
           VALUES ('root@x.com', 1, 'h', 'super_admin', NULL, 1, 0, 0, 0, 0)`); // super admin without company is fine
  throwsCompany(() => db.exec(`INSERT INTO warnings (employee_id, company_id, type, severity, title, reason, issued_by, issued_at, status)
                               VALUES (1, 2, 'late', 'low', 't', 'r', 'hr', 0, 'issued')`));
  db.exec(`INSERT INTO announcements (id, company_id, title, body, audience, channels, is_pinned, published_by, published_at, target_type)
           VALUES (7, 1, 'T', 'B', 'sel', '["HRM"]', 0, 'hr', 1, 'employees')`);
  db.exec(`INSERT INTO announcement_recipients (announcement_id, employee_id, created_at) VALUES (7, 1, 1)`);
  throwsCompany(() => db.exec(`INSERT INTO announcement_recipients (announcement_id, employee_id, created_at) VALUES (7, 3, 1)`));
  assert.throws(() => db.exec(`INSERT INTO announcement_recipients (announcement_id, employee_id, created_at) VALUES (7, 1, 2)`), /UNIQUE/);
  db.exec(`DELETE FROM announcements WHERE id = 7`);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM announcement_recipients').get().n, 0, 'targets are removed with the announcement');
});

test('eod recipients: unique per company, stored lower-case', () => {
  const db = freshDb({ upTo: '0020' });
  seed(db);
  db.exec(`DELETE FROM eod_report_recipients`);
  db.exec(`INSERT INTO eod_report_recipients (company_id, email, created_at) VALUES (1, 'a@x.com', 0), (2, 'a@x.com', 0)`);
  assert.throws(() => db.exec(`INSERT INTO eod_report_recipients (company_id, email, created_at) VALUES (1, 'a@x.com', 0)`), /UNIQUE/);
  assert.throws(() => db.exec(`INSERT INTO eod_report_recipients (company_id, email, created_at) VALUES (1, 'B@X.com', 0)`), /CHECK/);
});

test('historical payroll snapshots and audits are untouched by 0020', () => {
  const db = freshDb({ upTo: '0019' });
  seed(db);
  db.exec(`INSERT INTO salary_records (employee_id, payroll_month, basic_salary, net_salary, status, breakdown) VALUES (1, '2026-09', 65000, 32672, 'processed', '{"days":[1,2]}')`);
  db.exec(`INSERT INTO payroll_audit (employee_id, payroll_month, action, reason, created_at) VALUES (1, '2026-09', 'process', 'ok', 0)`);
  db.exec(sql('drizzle/0020_normalize_relations.sql'));
  assert.equal(db.prepare('SELECT breakdown FROM salary_records').get().breakdown, '{"days":[1,2]}');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM payroll_audit').get().n, 1);
});
