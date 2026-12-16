-- Employee Document Verification System (Business & Enterprise)
ALTER TABLE `employee_documents`
  ADD COLUMN IF NOT EXISTS `verification_status` VARCHAR(32) NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS `rejection_reason` TEXT NULL,
  ADD COLUMN IF NOT EXISTS `verified_by` VARCHAR(191) NULL;
