-- Add optional employee bank detail columns to employees table
-- Target: MySQL 8.0+ / MariaDB 10.4+ (run once via phpMyAdmin SQL tab)

ALTER TABLE `employees`
  ADD COLUMN `bank_name` VARCHAR(120) NULL,
  ADD COLUMN `bank_account_title` VARCHAR(191) NULL,
  ADD COLUMN `bank_account_number` VARCHAR(64) NULL,
  ADD COLUMN `bank_branch` VARCHAR(128) NULL;
