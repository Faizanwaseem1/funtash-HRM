ALTER TABLE `announcements` ADD `category` text DEFAULT 'General' NOT NULL;--> statement-breakpoint
ALTER TABLE `announcements` ADD `is_office_closure` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `announcements` ADD `is_paid` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `announcements` ADD `starts_on` text;--> statement-breakpoint
ALTER TABLE `announcements` ADD `ends_on` text;--> statement-breakpoint
CREATE INDEX `idx_announcements_category` ON `announcements` (`category`);
--> statement-breakpoint
PRAGMA optimize;
