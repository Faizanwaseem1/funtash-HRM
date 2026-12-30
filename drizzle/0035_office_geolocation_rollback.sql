-- Rollback for 0035_office_geolocation.sql
-- Target: MySQL 8.0+ / MariaDB 10.4+

ALTER TABLE `attendance_corrections`
  DROP COLUMN `location_status`,
  DROP COLUMN `distance_m`,
  DROP COLUMN `accuracy_m`,
  DROP COLUMN `longitude`,
  DROP COLUMN `latitude`;

DROP TABLE IF EXISTS `company_office_locations`;
