CREATE TABLE `announcements` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`audience` text NOT NULL,
	`channels` text NOT NULL,
	`is_pinned` integer DEFAULT false NOT NULL,
	`published_by` text NOT NULL,
	`published_at` integer NOT NULL,
	`expires_at` integer,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_announcements_company_published` ON `announcements` (`company_id`,`published_at`);--> statement-breakpoint
CREATE TABLE `attendance` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`work_date` text NOT NULL,
	`start_at` integer,
	`end_at` integer,
	`break_minutes` integer DEFAULT 60 NOT NULL,
	`late_minutes` integer DEFAULT 0 NOT NULL,
	`absent_minutes` integer DEFAULT 0 NOT NULL,
	`overtime_minutes` integer DEFAULT 0 NOT NULL,
	`payable_minutes` integer DEFAULT 0 NOT NULL,
	`status` text NOT NULL,
	`device_id` integer,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`device_id`) REFERENCES `biometric_devices`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_attendance_employee_date` ON `attendance` (`employee_id`,`work_date`);--> statement-breakpoint
CREATE INDEX `idx_attendance_date_status` ON `attendance` (`work_date`,`status`);--> statement-breakpoint
CREATE TABLE `biometric_devices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`name` text NOT NULL,
	`model` text NOT NULL,
	`ip_address` text,
	`location` text NOT NULL,
	`status` text DEFAULT 'offline' NOT NULL,
	`last_synced_at` integer,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_devices_company_status` ON `biometric_devices` (`company_id`,`status`);--> statement-breakpoint
CREATE TABLE `companies` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`address` text NOT NULL,
	`logo_key` text,
	`focal_person_name` text NOT NULL,
	`focal_person_email` text NOT NULL,
	`phone` text NOT NULL,
	`website` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_companies_name` ON `companies` (`name`);--> statement-breakpoint
CREATE TABLE `designations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`department` text NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_designations_company_name` ON `designations` (`company_id`,`name`);--> statement-breakpoint
CREATE INDEX `idx_designations_category` ON `designations` (`category`);--> statement-breakpoint
CREATE TABLE `employee_documents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`kind` text NOT NULL,
	`file_key` text NOT NULL,
	`file_name` text NOT NULL,
	`verified_at` integer,
	`expires_on` text,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_documents_employee` ON `employee_documents` (`employee_id`);--> statement-breakpoint
CREATE INDEX `idx_documents_expiry` ON `employee_documents` (`expires_on`);--> statement-breakpoint
CREATE TABLE `employees` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_code` text NOT NULL,
	`company_id` integer NOT NULL,
	`designation_id` integer,
	`full_name` text NOT NULL,
	`father_name` text NOT NULL,
	`cnic` text NOT NULL,
	`date_of_birth` text NOT NULL,
	`marital_status` text,
	`address` text NOT NULL,
	`personal_email` text NOT NULL,
	`business_email` text,
	`phone` text NOT NULL,
	`whatsapp` text,
	`whatsapp_verified` integer DEFAULT false NOT NULL,
	`teams_id` text,
	`highest_degree` text,
	`education_verified` integer DEFAULT false NOT NULL,
	`nadra_verified` integer DEFAULT false NOT NULL,
	`emergency_name` text NOT NULL,
	`emergency_relation` text NOT NULL,
	`emergency_phone` text NOT NULL,
	`joined_at` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`designation_id`) REFERENCES `designations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employees_code` ON `employees` (`employee_code`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employees_cnic` ON `employees` (`cnic`);--> statement-breakpoint
CREATE INDEX `idx_employees_company_status` ON `employees` (`company_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_employees_designation` ON `employees` (`designation_id`);--> statement-breakpoint
CREATE INDEX `idx_employees_birthday` ON `employees` (`date_of_birth`);--> statement-breakpoint
CREATE TABLE `holidays` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer,
	`name` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`is_paid` integer DEFAULT true NOT NULL,
	`decided_by` text NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_holidays_company_dates` ON `holidays` (`company_id`,`starts_on`);--> statement-breakpoint
CREATE TABLE `leave_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`leave_type` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`reason` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`reviewed_by` text,
	`reviewed_at` integer,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_leave_status_dates` ON `leave_requests` (`status`,`starts_on`);--> statement-breakpoint
CREATE INDEX `idx_leave_employee` ON `leave_requests` (`employee_id`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`action_path` text,
	`scheduled_for` integer NOT NULL,
	`email_to` text,
	`sent_at` integer,
	`read_at` integer
);
--> statement-breakpoint
CREATE INDEX `idx_notifications_user_read` ON `notifications` (`user_id`,`read_at`);--> statement-breakpoint
CREATE INDEX `idx_notifications_schedule` ON `notifications` (`scheduled_for`,`sent_at`);--> statement-breakpoint
CREATE TABLE `salary_options` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`company_id` integer NOT NULL,
	`designation_id` integer,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`amount_type` text NOT NULL,
	`value` real NOT NULL,
	`is_taxable` integer DEFAULT false NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`designation_id`) REFERENCES `designations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_salary_options_company_designation` ON `salary_options` (`company_id`,`designation_id`);--> statement-breakpoint
CREATE TABLE `salary_records` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`payroll_month` text NOT NULL,
	`basic_salary` real NOT NULL,
	`provident_fund` real DEFAULT 0 NOT NULL,
	`accommodation` real DEFAULT 0 NOT NULL,
	`benefits` real DEFAULT 0 NOT NULL,
	`attendance_deduction` real DEFAULT 0 NOT NULL,
	`overtime_compensation` real DEFAULT 0 NOT NULL,
	`net_salary` real NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`processed_at` integer,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_salary_employee_month` ON `salary_records` (`employee_id`,`payroll_month`);--> statement-breakpoint
CREATE INDEX `idx_salary_month_status` ON `salary_records` (`payroll_month`,`status`);--> statement-breakpoint
CREATE TABLE `salary_revisions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`employee_id` integer NOT NULL,
	`current_salary` real NOT NULL,
	`revised_salary` real NOT NULL,
	`effective_on` text NOT NULL,
	`reminder_on` text NOT NULL,
	`reminder_email` text NOT NULL,
	`reminder_sent_at` integer,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_revisions_reminder` ON `salary_revisions` (`reminder_on`,`reminder_sent_at`);--> statement-breakpoint
CREATE INDEX `idx_revisions_employee` ON `salary_revisions` (`employee_id`);
--> statement-breakpoint
PRAGMA optimize;
