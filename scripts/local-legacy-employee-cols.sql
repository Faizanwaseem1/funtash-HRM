-- Columns used by the app / migration 0025 but never added by tracked migrations
-- (see comment in db/schema.ts). Safe on a fresh local D1.
ALTER TABLE employees ADD COLUMN department TEXT;
ALTER TABLE employees ADD COLUMN cnic_doc TEXT;
ALTER TABLE employees ADD COLUMN education_doc TEXT;
ALTER TABLE employees ADD COLUMN experience_doc TEXT;
ALTER TABLE employees ADD COLUMN emergency_whatsapp TEXT;
