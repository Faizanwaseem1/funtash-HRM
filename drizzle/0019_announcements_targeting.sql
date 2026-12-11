-- 0019: Announcements - company / employee targeting, email delivery totals, WhatsApp share record.
-- Apply ONCE, after a backup:
--   npx.cmd wrangler d1 execute hrm-db --remote --config wrangler.remote.jsonc --file=drizzle/0019_announcements_targeting.sql

-- 'all_companies' | 'company' | 'employees'
ALTER TABLE announcements ADD COLUMN target_type TEXT NOT NULL DEFAULT 'company';
-- JSON array of employee ids when target_type = 'employees'
ALTER TABLE announcements ADD COLUMN target_employee_ids TEXT;
ALTER TABLE announcements ADD COLUMN created_by_user_id INTEGER;
ALTER TABLE announcements ADD COLUMN email_sent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE announcements ADD COLUMN email_failed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE announcements ADD COLUMN email_sent_at INTEGER;
ALTER TABLE announcements ADD COLUMN whatsapp_shared_at INTEGER;
ALTER TABLE announcements ADD COLUMN whatsapp_shared_by TEXT;

-- Older announcements had no company: keep them visible to everyone, as before.
UPDATE announcements SET target_type = 'all_companies' WHERE company_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_notif_log_announcement ON notification_log (announcement_id);
