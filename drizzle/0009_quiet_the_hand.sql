CREATE TABLE `company_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`rule_key` text NOT NULL,
	`rule_value` text NOT NULL,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_company_rules_unique` ON `company_rules` (`company_id`,`rule_key`);--> statement-breakpoint
CREATE INDEX `idx_company_rules_company` ON `company_rules` (`company_id`);--> statement-breakpoint
CREATE TABLE `leave_approvers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`leave_type_id` integer,
	`employee_id` integer,
	`approver_user_id` integer NOT NULL,
	`priority` integer DEFAULT 1 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`leave_type_id`) REFERENCES `leave_types`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approver_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_leave_approvers_company` ON `leave_approvers` (`company_id`);--> statement-breakpoint
CREATE INDEX `idx_leave_approvers_approver` ON `leave_approvers` (`approver_user_id`);--> statement-breakpoint
CREATE TABLE `leave_balances` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`leave_type_id` integer NOT NULL,
	`year` integer NOT NULL,
	`entitled` real DEFAULT 0 NOT NULL,
	`used` real DEFAULT 0 NOT NULL,
	`pending` real DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`leave_type_id`) REFERENCES `leave_types`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_leave_balances_unique` ON `leave_balances` (`employee_id`,`leave_type_id`,`year`);--> statement-breakpoint
CREATE INDEX `idx_leave_balances_employee` ON `leave_balances` (`employee_id`);--> statement-breakpoint
CREATE TABLE `leave_types` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`name` text NOT NULL,
	`code` text NOT NULL,
	`is_paid` integer DEFAULT true NOT NULL,
	`annual_quota` real DEFAULT 0 NOT NULL,
	`accrual` text DEFAULT 'yearly' NOT NULL,
	`carry_forward` integer DEFAULT false NOT NULL,
	`max_carry_forward` real DEFAULT 0,
	`requires_approval` integer DEFAULT true NOT NULL,
	`approver_roles` text DEFAULT '["company_admin"]' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_leave_types_company_code` ON `leave_types` (`company_id`,`code`);--> statement-breakpoint
CREATE INDEX `idx_leave_types_company` ON `leave_types` (`company_id`);--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `company_id` integer REFERENCES companies(id);--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `leave_type_id` integer REFERENCES leave_types(id);--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `total_days` real;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `is_half_day` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `leave_requests` ADD `half_day_session` text;--> statement-breakpoint
CREATE INDEX `idx_leave_company` ON `leave_requests` (`company_id`);