CREATE TABLE `biometric_punches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`device_event_id` text NOT NULL,
	`device_id` integer NOT NULL,
	`employee_id` integer,
	`biometric_code` text NOT NULL,
	`punched_at` integer NOT NULL,
	`punch_type` text NOT NULL,
	`confidence` real,
	`recognition_status` text DEFAULT 'recognized' NOT NULL,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `biometric_devices`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_biometric_punch_event` ON `biometric_punches` (`device_id`,`device_event_id`);--> statement-breakpoint
CREATE INDEX `idx_biometric_punch_employee_time` ON `biometric_punches` (`employee_id`,`punched_at`);--> statement-breakpoint
CREATE INDEX `idx_biometric_punch_status_time` ON `biometric_punches` (`recognition_status`,`punched_at`);--> statement-breakpoint
ALTER TABLE `employees` ADD `biometric_code` text;--> statement-breakpoint
CREATE UNIQUE INDEX `idx_employees_biometric_code` ON `employees` (`biometric_code`);
--> statement-breakpoint
PRAGMA optimize;
