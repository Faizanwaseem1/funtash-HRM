-- Daily attendance email: optional second send time per company (e.g. 11:00 and 19:00). NULL = only one email a day.
ALTER TABLE `eod_report_settings` ADD `send_time_2` text;
