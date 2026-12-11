-- scripts/backfill_leave.sql
-- Idempotent. Safe to re-run.
-- Populates: leave_requests.company_id, leave_type_id, total_days; leave_balances.

-- 1. Set leave_requests.company_id from employee
UPDATE leave_requests
SET company_id = (
  SELECT e.company_id FROM employees e WHERE e.id = leave_requests.employee_id
)
WHERE company_id IS NULL
  AND employee_id IS NOT NULL;

-- 2a. Match leave_type text to leave_types.code/name (same company, case-insensitive)
UPDATE leave_requests
SET leave_type_id = (
  SELECT lt.id FROM leave_types lt
  WHERE lt.company_id = leave_requests.company_id
    AND (
      LOWER(lt.code) = LOWER(leave_requests.leave_type)
      OR LOWER(lt.name) = LOWER(leave_requests.leave_type)
    )
  LIMIT 1
)
WHERE leave_type_id IS NULL
  AND company_id IS NOT NULL
  AND leave_type IS NOT NULL;

-- 2b. Fuzzy fallback: medical / sick
UPDATE leave_requests
SET leave_type_id = (
  SELECT lt.id FROM leave_types lt
  WHERE lt.company_id = leave_requests.company_id AND lt.code = 'SICK'
  LIMIT 1
)
WHERE leave_type_id IS NULL
  AND company_id IS NOT NULL
  AND (LOWER(leave_type) LIKE '%medical%' OR LOWER(leave_type) LIKE '%sick%');

-- 2c. Fuzzy fallback: casual
UPDATE leave_requests
SET leave_type_id = (
  SELECT lt.id FROM leave_types lt
  WHERE lt.company_id = leave_requests.company_id AND lt.code = 'CASUAL'
  LIMIT 1
)
WHERE leave_type_id IS NULL
  AND company_id IS NOT NULL
  AND LOWER(leave_type) LIKE '%casual%';

-- 2d. Fuzzy fallback: annual / paid
UPDATE leave_requests
SET leave_type_id = (
  SELECT lt.id FROM leave_types lt
  WHERE lt.company_id = leave_requests.company_id AND lt.code = 'ANNUAL'
  LIMIT 1
)
WHERE leave_type_id IS NULL
  AND company_id IS NOT NULL
  AND (LOWER(leave_type) LIKE '%annual%' OR LOWER(leave_type) LIKE '%paid%');

-- 2e. Fuzzy fallback: unpaid
UPDATE leave_requests
SET leave_type_id = (
  SELECT lt.id FROM leave_types lt
  WHERE lt.company_id = leave_requests.company_id AND lt.code = 'UNPAID'
  LIMIT 1
)
WHERE leave_type_id IS NULL
  AND company_id IS NOT NULL
  AND LOWER(leave_type) LIKE '%unpaid%';

-- 3. total_days = inclusive day count
UPDATE leave_requests
SET total_days = (julianday(ends_on) - julianday(starts_on)) + 1
WHERE total_days IS NULL
  AND starts_on IS NOT NULL
  AND ends_on IS NOT NULL;

-- 4. Create leave_balances for active employees x active leave types (current year)
INSERT OR IGNORE INTO leave_balances (employee_id, leave_type_id, year, entitled, used, pending, updated_at)
SELECT
  e.id,
  lt.id,
  CAST(strftime('%Y', 'now') AS INTEGER),
  lt.annual_quota,
  0,
  0,
  CAST(strftime('%s','now') AS INTEGER) * 1000
FROM employees e
JOIN leave_types lt ON lt.company_id = e.company_id
WHERE lt.active = 1
  AND LOWER(COALESCE(e.status, 'active')) = 'active';

-- 5. Recompute used/pending from existing requests (current year)
UPDATE leave_balances
SET
  used = COALESCE((
    SELECT SUM(lr.total_days) FROM leave_requests lr
    WHERE lr.employee_id = leave_balances.employee_id
      AND lr.leave_type_id = leave_balances.leave_type_id
      AND lr.status = 'approved'
      AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = leave_balances.year
  ), 0),
  pending = COALESCE((
    SELECT SUM(lr.total_days) FROM leave_requests lr
    WHERE lr.employee_id = leave_balances.employee_id
      AND lr.leave_type_id = leave_balances.leave_type_id
      AND lr.status = 'pending'
      AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = leave_balances.year
  ), 0),
  updated_at = CAST(strftime('%s','now') AS INTEGER) * 1000
WHERE year = CAST(strftime('%Y', 'now') AS INTEGER);
