ALTER TABLE `employees` ADD `working_email` text NOT NULL DEFAULT '';
--> statement-breakpoint
PRAGMA optimize;
