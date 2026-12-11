-- LOCAL / FRESH DATABASES ONLY. Do NOT run on production (these already exist there and ALTER would fail).
-- Adds the columns/tables the app uses that no numbered migration creates
-- (they were added to production before migrations were tracked).
ALTER TABLE employees ADD COLUMN department TEXT;
ALTER TABLE employees ADD COLUMN cnic_doc TEXT;
ALTER TABLE employees ADD COLUMN education_doc TEXT;
ALTER TABLE employees ADD COLUMN experience_doc TEXT;
ALTER TABLE employees ADD COLUMN emergency_whatsapp TEXT;
CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
