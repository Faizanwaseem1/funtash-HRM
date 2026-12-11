-- Per-company email sender: display name + reply-to, and optional "use my own email account" (SMTP).
-- The account password is stored ENCRYPTED (AES-GCM) and is never sent back to the browser.
CREATE TABLE IF NOT EXISTS `company_email_settings` (
  `company_id` integer PRIMARY KEY NOT NULL REFERENCES `companies`(`id`),
  `sender_name` text,
  `reply_to` text,
  `smtp_enabled` integer DEFAULT 0 NOT NULL,
  `smtp_preset` text,
  `smtp_host` text,
  `smtp_port` integer,
  `smtp_security` text,
  `smtp_user` text,
  `smtp_from` text,
  `smtp_pass_enc` text,
  `smtp_verified_at` integer,
  `smtp_last_error` text,
  `updated_by` text,
  `updated_at` integer
);
