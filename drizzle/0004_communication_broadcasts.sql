CREATE TABLE `communication_broadcasts` (
  `id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  `subject` text NOT NULL,
  `message` text NOT NULL,
  `sender_user_id` text NOT NULL,
  `sender_email` text,
  `channels` text NOT NULL,
  `recipient_count` integer DEFAULT 0 NOT NULL,
  `email_accepted` integer DEFAULT 0 NOT NULL,
  `email_failed` integer DEFAULT 0 NOT NULL,
  `email_skipped` integer DEFAULT 0 NOT NULL,
  `whatsapp_accepted` integer DEFAULT 0 NOT NULL,
  `whatsapp_failed` integer DEFAULT 0 NOT NULL,
  `whatsapp_skipped` integer DEFAULT 0 NOT NULL,
  `status` text DEFAULT 'pending' NOT NULL,
  `idempotency_key` text NOT NULL,
  `created_at` integer NOT NULL,
  `completed_at` integer
);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_communication_broadcast_idempotency` ON `communication_broadcasts` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `idx_communication_broadcast_created` ON `communication_broadcasts` (`created_at`);--> statement-breakpoint
PRAGMA optimize;