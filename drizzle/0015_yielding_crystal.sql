CREATE TABLE `announcement_recipients` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`announcement_id` integer NOT NULL,
	`employee_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`announcement_id`) REFERENCES `announcements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_announcement_recipients_unique` ON `announcement_recipients` (`announcement_id`,`employee_id`);--> statement-breakpoint
CREATE INDEX `idx_announcement_recipients_employee` ON `announcement_recipients` (`employee_id`);--> statement-breakpoint
CREATE TABLE `attendance_corrections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`work_date` text NOT NULL,
	`kind` text NOT NULL,
	`check_in` text,
	`check_out` text,
	`reason` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_attendance_corrections_emp_date` ON `attendance_corrections` (`employee_id`,`work_date`);--> statement-breakpoint
CREATE TABLE `company_email_settings` (
	`company_id` integer PRIMARY KEY NOT NULL,
	`sender_name` text,
	`reply_to` text,
	`smtp_enabled` integer DEFAULT false NOT NULL,
	`smtp_preset` text,
	`smtp_host` text,
	`smtp_port` integer,
	`smtp_security` text,
	`smtp_user` text,
	`smtp_from` text,
	`smtp_pass_enc` text,
	`smtp_verified_at` integer,
	`smtp_last_error` text,
	`inventory_admin_copy` integer DEFAULT false NOT NULL,
	`inventory_admin_email` text,
	`updated_by` text,
	`updated_at` integer,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `employee_salary` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`basic_salary` real NOT NULL,
	`provident_fund` real DEFAULT 0 NOT NULL,
	`accommodation` real DEFAULT 0 NOT NULL,
	`effective_month` text NOT NULL,
	`reason` text,
	`changed_by` integer,
	`changed_by_email` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_employee_salary_emp_month` ON `employee_salary` (`employee_id`,`effective_month`);--> statement-breakpoint
CREATE TABLE `eod_report_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`report_date` text NOT NULL,
	`kind` text NOT NULL,
	`status` text NOT NULL,
	`provider` text,
	`recipients` text DEFAULT '[]' NOT NULL,
	`accepted` integer DEFAULT 0 NOT NULL,
	`failed` integer DEFAULT 0 NOT NULL,
	`results` text,
	`message` text,
	`attempt` integer DEFAULT 1 NOT NULL,
	`retry_of` integer,
	`triggered_by` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_eod_log_company_date` ON `eod_report_log` (`company_id`,`report_date`);--> statement-breakpoint
CREATE INDEX `idx_eod_log_created` ON `eod_report_log` (`created_at`);--> statement-breakpoint
CREATE TABLE `eod_report_recipients` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`email` text NOT NULL,
	`created_by` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_eod_report_recipients_unique` ON `eod_report_recipients` (`company_id`,`email`);--> statement-breakpoint
CREATE TABLE `eod_report_settings` (
	`company_id` integer PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT false NOT NULL,
	`send_time` text DEFAULT '19:00' NOT NULL,
	`timezone` text DEFAULT 'Asia/Karachi' NOT NULL,
	`recipients` text DEFAULT '[]' NOT NULL,
	`send_on_non_working_days` integer DEFAULT false NOT NULL,
	`updated_by` text,
	`updated_at` integer,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `inventory_allocations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`employee_id` integer NOT NULL,
	`company_id` integer NOT NULL,
	`allocated_at` integer NOT NULL,
	`allocated_by` integer,
	`condition_at_issue` text,
	`expected_return_date` text,
	`returned_at` integer,
	`returned_by` integer,
	`condition_at_return` text,
	`return_reason` text,
	`return_reason_detail` text,
	`notes` text,
	`legacy_allocation_id` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `inventory_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_inv_alloc_item` ON `inventory_allocations` (`item_id`,`returned_at`);--> statement-breakpoint
CREATE INDEX `idx_inv_alloc_employee` ON `inventory_allocations` (`employee_id`,`returned_at`);--> statement-breakpoint
CREATE INDEX `idx_inv_alloc_company` ON `inventory_allocations` (`company_id`,`allocated_at`);--> statement-breakpoint
CREATE TABLE `inventory_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`name` text NOT NULL,
	`code_prefix` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_inv_cat_company_name` ON `inventory_categories` (`company_id`,`name`);--> statement-breakpoint
CREATE TABLE `inventory_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`category_id` integer,
	`asset_code` text NOT NULL,
	`name` text NOT NULL,
	`brand` text,
	`model` text,
	`serial_no` text,
	`purchase_date` text,
	`purchase_cost` real,
	`warranty_expiry` text,
	`validity_expiry` text,
	`condition` text DEFAULT 'new' NOT NULL,
	`status` text DEFAULT 'available' NOT NULL,
	`notes` text,
	`legacy_product_id` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`category_id`) REFERENCES `inventory_categories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_inv_items_company_code` ON `inventory_items` (`company_id`,`asset_code`);--> statement-breakpoint
CREATE INDEX `idx_inv_items_company_status` ON `inventory_items` (`company_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_inv_items_category` ON `inventory_items` (`company_id`,`category_id`);--> statement-breakpoint
CREATE TABLE `leave_balance_audits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`employee_id` integer NOT NULL,
	`leave_balance_id` integer,
	`leave_request_id` integer,
	`action` text NOT NULL,
	`reason` text NOT NULL,
	`actor_user_id` integer,
	`actor_email` text NOT NULL,
	`before_entitled` real,
	`after_entitled` real,
	`before_used` real,
	`after_used` real,
	`before_pending` real,
	`after_pending` real,
	`before_paid_days` real,
	`after_paid_days` real,
	`before_unpaid_days` real,
	`after_unpaid_days` real,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`leave_balance_id`) REFERENCES `leave_balances`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`leave_request_id`) REFERENCES `leave_requests`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_leave_balance_audits_employee` ON `leave_balance_audits` (`employee_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_leave_balance_audits_company` ON `leave_balance_audits` (`company_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `payroll_audit` (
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
);
--> statement-breakpoint
CREATE INDEX `idx_payroll_audit_month` ON `payroll_audit` (`payroll_month`);--> statement-breakpoint
CREATE INDEX `idx_payroll_audit_emp_month` ON `payroll_audit` (`employee_id`,`payroll_month`);--> statement-breakpoint
CREATE TABLE `payroll_policy_audit` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`action` text NOT NULL,
	`old_value` text,
	`new_value` text,
	`reason` text NOT NULL,
	`changed_by` integer,
	`changed_by_email` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_payroll_policy_audit_company_created` ON `payroll_policy_audit` (`company_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `announcements` ADD `target_type` text DEFAULT 'company' NOT NULL;--> statement-breakpoint
ALTER TABLE `announcements` ADD `target_employee_ids` text;--> statement-breakpoint
ALTER TABLE `announcements` ADD `created_by_user_id` integer;--> statement-breakpoint
ALTER TABLE `announcements` ADD `email_sent` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `announcements` ADD `email_failed` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `announcements` ADD `email_sent_at` integer;--> statement-breakpoint
ALTER TABLE `announcements` ADD `whatsapp_shared_at` integer;--> statement-breakpoint
ALTER TABLE `announcements` ADD `whatsapp_shared_by` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `comm_key` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `code_prefix` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `import_from` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `sync_requested_at` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `test_requested_at` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `last_report` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `logo_url` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `logo_file` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `updated_at` integer;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `paid_days` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `unpaid_days` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `idempotency_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_leave_requests_idempotency` ON `leave_requests` (`idempotency_key`);--> statement-breakpoint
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
ALTER TABLE `salary_records` ADD `compensation` real;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `compensation_reason` text;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `configured_allowances` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `configured_deductions` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `tax_deduction` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `overtime_pay` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `half_day_deduction` real;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `absent_deduction` real;--> statement-breakpoint
ALTER TABLE `salary_records` ADD `breakdown` text;--> statement-breakpoint
ALTER TABLE `users` ADD `display_name` text;--> statement-breakpoint
ALTER TABLE `users` ADD `designation` text;