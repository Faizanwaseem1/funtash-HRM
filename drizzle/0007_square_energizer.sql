CREATE TABLE `warnings` (
        `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
        `employee_id` integer NOT NULL,
        `company_id` integer,
        `type` text NOT NULL,
        `severity` text DEFAULT 'warning' NOT NULL,
        `title` text NOT NULL,
        `reason` text NOT NULL,
        `evidence_date` text,
        `evidence_data` text,
        `issued_by` text DEFAULT 'system' NOT NULL,
        `issued_at` integer NOT NULL,
        `acknowledged_at` integer,
        `employee_response` text,
        `status` text DEFAULT 'issued' NOT NULL,
        `expires_at` integer,
        FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action,
        FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_warnings_employee` ON `warnings` (`employee_id`);--> statement-breakpoint
CREATE INDEX `idx_warnings_status_date` ON `warnings` (`status`,`evidence_date`);--> statement-breakpoint
CREATE INDEX `idx_warnings_type` ON `warnings` (`type`);--> statement-breakpoint
CREATE TABLE `notification_templates` (
        `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
        `key` text NOT NULL,
        `name` text NOT NULL,
        `channel` text NOT NULL,
        `kind` text NOT NULL,
        `subject` text,
        `body` text NOT NULL,
        `variables` text DEFAULT '[]' NOT NULL,
        `is_active` integer DEFAULT true NOT NULL,
        `created_at` integer NOT NULL,
        `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_templates_key_channel` ON `notification_templates` (`key`,`channel`);--> statement-breakpoint
CREATE INDEX `idx_templates_kind` ON `notification_templates` (`kind`);--> statement-breakpoint
CREATE TABLE `notification_log` (
        `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
        `notification_id` integer,
        `announcement_id` integer,
        `warning_id` integer,
        `broadcast_id` integer,
        `employee_id` integer NOT NULL,
        `channel` text NOT NULL,
        `recipient` text NOT NULL,
        `status` text DEFAULT 'queued' NOT NULL,
        `provider_id` text,
        `provider_response` text,
        `error_message` text,
        `attempted_at` integer NOT NULL,
        `delivered_at` integer,
        FOREIGN KEY (`notification_id`) REFERENCES `notifications`(`id`) ON UPDATE no action ON DELETE no action,
        FOREIGN KEY (`announcement_id`) REFERENCES `announcements`(`id`) ON UPDATE no action ON DELETE no action,
        FOREIGN KEY (`warning_id`) REFERENCES `warnings`(`id`) ON UPDATE no action ON DELETE no action,
        FOREIGN KEY (`broadcast_id`) REFERENCES `communication_broadcasts`(`id`) ON UPDATE no action ON DELETE no action,
        FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_notif_log_employee` ON `notification_log` (`employee_id`);--> statement-breakpoint
CREATE INDEX `idx_notif_log_status` ON `notification_log` (`status`);--> statement-breakpoint
CREATE INDEX `idx_notif_log_channel_date` ON `notification_log` (`channel`,`attempted_at`);--> statement-breakpoint
CREATE TABLE `notification_preferences` (
        `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
        `employee_id` integer NOT NULL,
        `inapp_enabled` integer DEFAULT true NOT NULL,
        `email_enabled` integer DEFAULT true NOT NULL,
        `whatsapp_enabled` integer DEFAULT true NOT NULL,
        `warnings_email_enabled` integer DEFAULT true NOT NULL,
        `announcements_email_enabled` integer DEFAULT true NOT NULL,
        `quiet_hours_start` text,
        `quiet_hours_end` text,
        `updated_at` integer NOT NULL,
        FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idx_notif_prefs_employee` ON `notification_preferences` (`employee_id`);--> statement-breakpoint
ALTER TABLE `notifications` ADD `employee_id` integer REFERENCES employees(id);--> statement-breakpoint
ALTER TABLE `notifications` ADD `severity` text DEFAULT 'info' NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_notifications_employee` ON `notifications` (`employee_id`,`read_at`);