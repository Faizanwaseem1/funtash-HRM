INSERT OR IGNORE INTO company_rules (company_id, rule_key, rule_value, updated_at)
SELECT c.id, 'payroll.policy',
  json_object(
    'divisorMode','calendar',
    'fixedDivisorDays',30,
    'shiftStart','09:00',
    'shiftEnd','18:00',
    'graceMinutes',15,
    'halfDayCutoff','13:00',
    'halfDayGraceMinutes',0,
    'rounding','nearest_rupee',
    'overtimeEnabled',0,
    'overtimeMultiplier',1.5
  ),
  CAST(strftime('%s','now') AS INTEGER) * 1000
FROM companies c;