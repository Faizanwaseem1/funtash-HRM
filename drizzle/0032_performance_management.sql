-- Performance Management System (PMS)
-- MariaDB 10.4+ compatible, rerunnable, preserves all existing data.

CREATE TABLE IF NOT EXISTS `performance_kpis` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `company_id` INT NOT NULL,
  `employee_id` INT NOT NULL,
  `title` VARCHAR(191) NOT NULL,
  `description` TEXT NULL,
  `category` VARCHAR(64) NOT NULL DEFAULT 'Delivery',
  `period_label` VARCHAR(64) NOT NULL,
  `target_value` VARCHAR(128) NULL,
  `actual_value` VARCHAR(128) NULL,
  `weight` INT NOT NULL DEFAULT 25,
  `progress` INT NOT NULL DEFAULT 0,
  `status` VARCHAR(32) NOT NULL DEFAULT 'active',
  `due_date` VARCHAR(32) NULL,
  `created_by` VARCHAR(191) NULL,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  INDEX `idx_perf_kpis_company` (`company_id`),
  INDEX `idx_perf_kpis_emp_period` (`employee_id`, `period_label`),
  CONSTRAINT `fk_perf_kpis_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `fk_perf_kpis_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`)
);

CREATE TABLE IF NOT EXISTS `performance_reviews` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `company_id` INT NOT NULL,
  `employee_id` INT NOT NULL,
  `reviewer_employee_id` INT NULL,
  `reviewer_email` VARCHAR(191) NULL,
  `review_type` VARCHAR(32) NOT NULL DEFAULT 'quarterly',
  `period_label` VARCHAR(64) NOT NULL,
  `review_date` VARCHAR(32) NOT NULL,
  `overall_rating` INT NULL,
  `kpi_score` INT NULL,
  `attendance_score` INT NULL,
  `strengths` TEXT NULL,
  `improvements` TEXT NULL,
  `manager_feedback` TEXT NULL,
  `self_assessment` TEXT NULL,
  `goals_next_period` TEXT NULL,
  `status` VARCHAR(32) NOT NULL DEFAULT 'draft',
  `acknowledged_at` BIGINT NULL,
  `created_by` VARCHAR(191) NULL,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  INDEX `idx_perf_reviews_company_period` (`company_id`, `period_label`),
  INDEX `idx_perf_reviews_emp_date` (`employee_id`, `review_date`),
  CONSTRAINT `fk_perf_reviews_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `fk_perf_reviews_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`)
);

CREATE TABLE IF NOT EXISTS `performance_feedback` (
  `id` INT AUTO_INCREMENT PRIMARY KEY,
  `company_id` INT NOT NULL,
  `employee_id` INT NOT NULL,
  `review_id` INT NULL,
  `kind` VARCHAR(32) NOT NULL DEFAULT 'feedback',
  `rating` INT NULL,
  `comment` TEXT NOT NULL,
  `visibility` VARCHAR(32) NOT NULL DEFAULT 'shared',
  `author_name` VARCHAR(191) NULL,
  `author_email` VARCHAR(191) NULL,
  `created_at` BIGINT NOT NULL,
  INDEX `idx_perf_feedback_emp_created` (`employee_id`, `created_at`),
  INDEX `idx_perf_feedback_company` (`company_id`),
  CONSTRAINT `fk_perf_feedback_company` FOREIGN KEY (`company_id`) REFERENCES `companies` (`id`),
  CONSTRAINT `fk_perf_feedback_employee` FOREIGN KEY (`employee_id`) REFERENCES `employees` (`id`)
);

-- Grant the new Performance page to the ready-made system Company admin role (if present) without disturbing custom roles.
UPDATE `access_roles`
   SET `pages` = CONCAT(SUBSTRING(`pages`, 1, CHAR_LENGTH(`pages`) - 1), ',"Performance"]')
 WHERE `is_system` = 1
   AND `pages` LIKE '[%]'
   AND `pages` NOT LIKE '%"Performance"%';
