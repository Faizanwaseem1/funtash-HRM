ALTER TABLE `employees` ADD `employment_category` text NOT NULL DEFAULT 'Permanent';
--> statement-breakpoint
PRAGMA optimize;
