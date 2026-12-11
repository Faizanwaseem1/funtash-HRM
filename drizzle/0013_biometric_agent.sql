-- Dynamic biometric devices managed from the Biometric Devices page.
-- The office connector ("agent") reads devices from the server instead of a config file.
ALTER TABLE `biometric_devices` ADD `comm_key` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `code_prefix` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `import_from` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `sync_requested_at` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `test_requested_at` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `last_report` text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_biometric_punch_device_time` ON `biometric_punches` (`device_id`,`punched_at`);
