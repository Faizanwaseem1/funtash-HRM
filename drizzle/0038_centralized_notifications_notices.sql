-- Centralized Employee Notification & Notice Management System

ALTER TABLE `notifications`
  ADD COLUMN `company_id` INT NULL,
  ADD COLUMN `dedup_key` VARCHAR(191) NULL,
  ADD COLUMN `metadata` TEXT NULL,
  ADD UNIQUE INDEX `uq_notifications_dedup` (`dedup_key`),
  ADD INDEX `idx_notifications_company` (`company_id`, `scheduled_for`);

CREATE TABLE IF NOT EXISTS `employee_notices` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `company_id` INT NOT NULL,
  `employee_id` INT NOT NULL,
  `notice_type` VARCHAR(32) NOT NULL,
  `subject` VARCHAR(255) NOT NULL,
  `message` TEXT NOT NULL,
  `issued_by_user_id` INT NULL,
  `issued_by_name` VARCHAR(191) NOT NULL,
  `email_sent` TINYINT(1) NOT NULL DEFAULT 0,
  `email_error` TEXT NULL,
  `notification_id` INT NULL,
  `created_at` BIGINT NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_emp_notices_company_emp` (`company_id`, `employee_id`, `created_at`),
  INDEX `idx_emp_notices_type` (`notice_type`),
  CONSTRAINT `fk_emp_notices_company` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`),
  CONSTRAINT `fk_emp_notices_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `company_notification_settings` (
  `company_id` INT NOT NULL,
  `holiday_reminders_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `holiday_days_before` INT NOT NULL DEFAULT 3,
  `birthday_reminders_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `birthday_days_before` INT NOT NULL DEFAULT 1,
  `attendance_alerts_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `document_expiry_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `document_expiry_days_before` INT NOT NULL DEFAULT 14,
  `leave_status_email_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `notice_email_enabled` TINYINT(1) NOT NULL DEFAULT 1,
  `updated_at` BIGINT NOT NULL,
  PRIMARY KEY (`company_id`),
  CONSTRAINT `fk_comp_notif_settings_company` FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
