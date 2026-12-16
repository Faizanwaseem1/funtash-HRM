-- Enterprise Plan: Multiple companies under one group
ALTER TABLE `companies`
  ADD COLUMN IF NOT EXISTS `parent_company_id` INT NULL;
