-- drizzle/0010_seed_leave_foundation.sql
-- Idempotent seed migration for company rules and leave types.
-- Safe to register after a manual seed because all inserts use INSERT OR IGNORE.
-- First applied manually to production on 2026-09-29.

------------------------------------------------------------
-- 1. Company rules
------------------------------------------------------------
INSERT OR IGNORE INTO company_rules (company_id, rule_key, rule_value, updated_at)
SELECT c.id, 'attendance.half_day_cutoff', '"13:00"',
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM companies c;

INSERT OR IGNORE INTO company_rules (company_id, rule_key, rule_value, updated_at)
SELECT c.id, 'attendance.weekend_days', '[6,0]',
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM companies c;

------------------------------------------------------------
-- 2. Default leave types (total paid = 20 days)
--    Annual 12 + Sick 5 + Casual 3 = 20
------------------------------------------------------------
INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Annual Leave', 'ANNUAL', 1, 12, 'yearly', 1, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000,
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM companies c;

INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Sick Leave', 'SICK', 1, 5, 'yearly', 0, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000,
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM companies c;

INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Casual Leave', 'CASUAL', 1, 3, 'yearly', 0, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000,
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM companies c;

INSERT OR IGNORE INTO leave_types
  (company_id, name, code, is_paid, annual_quota, accrual, carry_forward,
   requires_approval, approver_roles, active, created_at, updated_at)
SELECT c.id, 'Unpaid Leave', 'UNPAID', 0, 0, 'yearly', 0, 1, '["company_admin"]', 1,
       CAST(strftime('%s','now') AS INTEGER) * 1000,
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM companies c;
