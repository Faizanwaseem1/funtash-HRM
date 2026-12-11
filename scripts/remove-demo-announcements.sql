-- Removes the 3 demo announcements that the old code inserted automatically.
-- Run AFTER 0019 and after a backup. Pre-check (shows what will be removed):
--   SELECT id, title FROM announcements WHERE published_by = 'HR Administration' AND title IN ('Office Closure — 7 Days Eid Holidays (Paid Salary)', 'Attendance & Deduction Policy', 'Quarterly Performance & Salary Revisions Scheduled');
DELETE FROM notification_log WHERE announcement_id IN (SELECT id FROM announcements WHERE published_by = 'HR Administration' AND title IN ('Office Closure — 7 Days Eid Holidays (Paid Salary)', 'Attendance & Deduction Policy', 'Quarterly Performance & Salary Revisions Scheduled'));
DELETE FROM announcements WHERE published_by = 'HR Administration' AND title IN ('Office Closure — 7 Days Eid Holidays (Paid Salary)', 'Attendance & Deduction Policy', 'Quarterly Performance & Salary Revisions Scheduled');
