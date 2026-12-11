-- Admin copy of inventory allocate/return emails (default OFF).
ALTER TABLE company_email_settings ADD COLUMN inventory_admin_copy INTEGER NOT NULL DEFAULT 0;
ALTER TABLE company_email_settings ADD COLUMN inventory_admin_email TEXT;
