-- Rollback for 0036_office_location_source.sql
-- Target: MySQL 8.0+ / MariaDB 10.4+
-- NOTE: Maps-sourced rows store accuracy_m = NULL. Restoring NOT NULL sets those NULLs to 0.00,
-- so Maps-sourced rows lose their "no accuracy" meaning after this rollback.

UPDATE `company_office_locations`
  SET `accuracy_m` = 0.00
  WHERE `accuracy_m` IS NULL;

ALTER TABLE `company_office_locations`
  MODIFY COLUMN `accuracy_m` DECIMAL(8,2) NOT NULL,
  DROP COLUMN `source`;
