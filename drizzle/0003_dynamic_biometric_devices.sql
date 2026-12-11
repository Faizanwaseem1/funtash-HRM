ALTER TABLE `biometric_devices` ADD `brand` text DEFAULT 'Generic' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `device_type` text DEFAULT 'Fingerprint' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `port` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `protocol` text DEFAULT 'TCP' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `machine_id` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `username` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `credential_ref` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `api_base_url` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `api_key_ref` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `adapter_type` text DEFAULT 'zkteco' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `connection_mode` text DEFAULT 'LAN' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `timeout_ms` integer DEFAULT 10000 NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `sync_interval_seconds` integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `additional_config` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `is_enabled` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `serial_number` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `last_communication_at` integer;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `last_error_code` text;--> statement-breakpoint
ALTER TABLE `biometric_devices` ADD `updated_at` integer;--> statement-breakpoint
PRAGMA optimize;