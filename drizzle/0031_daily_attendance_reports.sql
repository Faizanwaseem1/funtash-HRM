-- Automated Daily Attendance Reports (Morning & Evening)
-- MariaDB 10.4+ compatible, rerunnable, preserves existing EOD settings & data.

ALTER TABLE `eod_report_settings`
  ADD COLUMN IF NOT EXISTS `attendance_report_enabled` TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS `morning_report_time` VARCHAR(16) NOT NULL DEFAULT '11:00',
  ADD COLUMN IF NOT EXISTS `evening_report_time` VARCHAR(16) NOT NULL DEFAULT '19:00';
