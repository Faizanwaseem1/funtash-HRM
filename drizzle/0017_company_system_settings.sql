-- Company System Settings: real logos stored per company (instead of hardcoded image URLs in the code).
-- logo_url  = what the app displays (an https URL, a /public path, or /api/companies/:id/logo for uploaded files)
-- logo_file = storage key of an uploaded logo (B2 key or inline data URL)
ALTER TABLE `companies` ADD `logo_url` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `logo_file` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `updated_by` text;--> statement-breakpoint
ALTER TABLE `companies` ADD `updated_at` integer;--> statement-breakpoint

-- Keep today's look: copy the logos that were hardcoded in the app into the database.
UPDATE `companies` SET `logo_url` = '/funtash-logo.png'
 WHERE `logo_url` IS NULL AND lower(`name`) LIKE '%funtash%';--> statement-breakpoint
UPDATE `companies` SET `logo_url` = 'https://grapetechnologies.co/wp-content/uploads/2025/03/GRAPE-TECH-LOGO-1.png'
 WHERE `logo_url` IS NULL AND lower(`name`) LIKE '%grape%';
