INSERT OR IGNORE INTO company_rules (company_id, rule_key, rule_value, updated_at)
SELECT c.id, 'attendance.half_day_cutoff', '"13:00"', CAST(strftime('%s','now') AS INTEGER) * 1000 FROM companies c;

INSERT OR IGNORE INTO company_rules (company_id, rule_key, rule_value, updated_at)
SELECT c.id, 'attendance.weekend_days', '[6,0]', CAST(strftime('%s','now') AS INTEGER) * 1000 FROM companies c;

INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Annual Leave', 'ANNUAL', 1, 14, 'yearly', 1, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000 FROM companies c;

INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Sick Leave', 'SICK', 1, 8, 'yearly', 0, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000 FROM companies c;

INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Casual Leave', 'CASUAL', 1, 10, 'yearly', 0, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000 FROM companies c;

INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Unpaid Leave', 'UNPAID', 0, 0, 'yearly', 0, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000, CAST(strftime('%s','now') AS INTEGER) * 1000 FROM companies c;

INSERT INTO leave_approvers (company_id, leave_type_id, employee_id, approver_user_id, priority, active)
SELECT u.company_id, NULL, NULL, u.id, 1, 1 FROM users u
WHERE u.role = 'company_admin' AND u.company_id IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM leave_approvers la
    WHERE la.company_id = u.company_id AND la.approver_user_id = u.id
      AND la.leave_type_id IS NULL AND la.employee_id IS NULL);

INSERT INTO leave_approvers (company_id, leave_type_id, employee_id, approver_user_id, priority, active)
SELECT c.id, NULL, NULL, u.id, 1, 1 FROM companies c, users u
WHERE c.name LIKE 'Funtash%' AND u.email = 'superadmin@funtashtech.com'
  AND NOT EXISTS (SELECT 1 FROM leave_approvers la
    WHERE la.company_id = c.id AND la.approver_user_id = u.id
      AND la.leave_type_id IS NULL AND la.employee_id IS NULL);