-- Office Geolocation Attendance (Starter Plan Manual Check-In / Check-Out)
-- Target: MySQL 8.0+ / MariaDB 10.4+ (run once via phpMyAdmin SQL tab)
-- Preserves all existing data; adds company_office_locations and nullable columns on attendance_corrections.

CREATE TABLE `company_office_locations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `company_id` INT NOT NULL,
  `latitude` DECIMAL(10,7) NOT NULL,
  `longitude` DECIMAL(10,7) NOT NULL,
  `accuracy_m` DECIMAL(8,2) NOT NULL,
  `set_by_user_id` INT NOT NULL,
  `set_at` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_company_office_locations_company` (`company_id`),
  KEY `idx_company_office_locations_user` (`set_by_user_id`),
  CONSTRAINT `fk_company_office_locations_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_company_office_locations_user` FOREIGN KEY (`set_by_user_id`) REFERENCES `users` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE `attendance_corrections`
  ADD COLUMN `latitude` DECIMAL(10,7) NULL,
  ADD COLUMN `longitude` DECIMAL(10,7) NULL,
  ADD COLUMN `accuracy_m` DECIMAL(8,2) NULL,
  ADD COLUMN `distance_m` INT NULL,
  ADD COLUMN `location_status` VARCHAR(20) NULL;
