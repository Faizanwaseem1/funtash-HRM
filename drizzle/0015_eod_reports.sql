-- Daily end-of-day report: per-company settings and a delivery log.

CREATE TABLE IF NOT EXISTS `eod_report_settings` (
  `company_id` integer PRIMARY KEY NOT NULL REFERENCES `companies`(`id`),
  `enabled` integer DEFAULT 0 NOT NULL,
  `send_time` text DEFAULT '19:00' NOT NULL,
  `timezone` text DEFAULT 'Asia/Karachi' NOT NULL,
  `recipients` text DEFAULT '[]' NOT NULL,
  `send_on_non_working_days` integer DEFAULT 0 NOT NULL,
  `updated_by` text,
  `updated_at` integer
);--> statement-breakpoint

CREATE TABLE IF NOT EXISTS `eod_report_log` (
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
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_eod_log_company_date` ON `eod_report_log` (`company_id`, `report_date`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_eod_log_created` ON `eod_report_log` (`created_at`);--> statement-breakpoint

-- Every company starts DISABLED, with the four addresses the old report was hardcoded to send to.
-- Review the list on the Companies page and switch it on.
INSERT INTO `eod_report_settings` (company_id, enabled, send_time, timezone, recipients, send_on_non_working_days, updated_by, updated_at)
SELECT id, 0, '19:00', 'Asia/Karachi',
       '["ahmadaziz764@gmail.com","hrfuntash@gmail.com","hamzamalik36@gmail.com","hrgrapetechnologies@gmail.com"]',
       0, 'migration', CAST(strftime('%s','now') AS integer) * 1000
  FROM companies
 WHERE id NOT IN (SELECT company_id FROM eod_report_settings);
