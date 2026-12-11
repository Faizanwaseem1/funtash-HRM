-- Payroll integrity: ongoing salary per employee, frozen monthly snapshots, full edit history.

-- 1) Ongoing salary structure, with history. The row with the latest effective_month <= payroll month applies.
CREATE TABLE IF NOT EXISTS `employee_salary` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `employee_id` integer NOT NULL REFERENCES `employees`(`id`),
  `basic_salary` real NOT NULL,
  `provident_fund` real DEFAULT 0 NOT NULL,
  `accommodation` real DEFAULT 0 NOT NULL,
  `effective_month` text NOT NULL,
  `reason` text,
  `changed_by` integer,
  `changed_by_email` text,
  `created_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_employee_salary_emp_month` ON `employee_salary` (`employee_id`, `effective_month`);--> statement-breakpoint

-- 2) Month record: one-month adjustments + frozen breakdown when processed.
ALTER TABLE `salary_records` ADD `late_deduction` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `leave_deduction` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `basic_override` real;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `deduction_override` real;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `adjustment_reason` text;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `bonus_reason` text;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `overtime_hours` text;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `grace_minutes` integer;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `updated_by` integer;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `updated_at` integer;--> statement-breakpoint

-- 3) Every payroll change: who, when, what, why.
CREATE TABLE IF NOT EXISTS `payroll_audit` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `employee_id` integer NOT NULL,
  `payroll_month` text NOT NULL,
  `action` text NOT NULL,
  `old_value` text,
  `new_value` text,
  `reason` text,
  `changed_by` integer,
  `changed_by_email` text,
  `created_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_payroll_audit_emp_month` ON `payroll_audit` (`employee_id`, `payroll_month`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_payroll_audit_month` ON `payroll_audit` (`payroll_month`);--> statement-breakpoint

-- 4) Seed ongoing salaries from each employee's most recent saved payroll so nobody drops to zero.
INSERT INTO `employee_salary` (employee_id, basic_salary, provident_fund, accommodation, effective_month, reason, created_at)
SELECT sr.employee_id, sr.basic_salary, sr.provident_fund, sr.accommodation, '2000-01',
       'Imported from last saved payroll (' || sr.payroll_month || ') - please verify', CAST(strftime('%s','now') AS integer) * 1000
  FROM salary_records sr
 WHERE sr.payroll_month = (SELECT MAX(x.payroll_month) FROM salary_records x WHERE x.employee_id = sr.employee_id)
   AND NOT EXISTS (SELECT 1 FROM employee_salary es WHERE es.employee_id = sr.employee_id);
