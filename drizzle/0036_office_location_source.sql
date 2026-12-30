-- Add Google Maps pin source support to company_office_locations
-- Target: MySQL 8.0+ / MariaDB 10.4+ (run once via phpMyAdmin SQL tab)
-- Existing rows default to source = 'gps'. Maps-sourced rows store accuracy_m = NULL.

ALTER TABLE `company_office_locations`
  ADD COLUMN `source` VARCHAR(20) NOT NULL DEFAULT 'gps',
  MODIFY COLUMN `accuracy_m` DECIMAL(8,2) NULL;
