-- Bounded, auditable leave-data correction. Each update is preceded by an
-- audit insert using the same eligibility predicate.

INSERT INTO leave_balance_audits
  (company_id, employee_id, leave_request_id, action, reason, actor_email, created_at)
SELECT e.company_id, lr.employee_id, lr.id, 'migration_company_backfill',
       'migration 0012 backfill', 'migration', CAST(strftime('%s','now') AS INTEGER) * 1000
FROM leave_requests lr
JOIN employees e ON e.id = lr.employee_id
WHERE lr.company_id IS NULL AND e.company_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM leave_balance_audits a
    WHERE a.leave_request_id = lr.id
      AND a.action = 'migration_company_backfill'
      AND a.reason = 'migration 0012 backfill'
  );
--> statement-breakpoint

UPDATE leave_requests
SET company_id = (
  SELECT e.company_id FROM employees e WHERE e.id = leave_requests.employee_id
)
WHERE company_id IS NULL
  AND EXISTS (
    SELECT 1 FROM employees e
    WHERE e.id = leave_requests.employee_id AND e.company_id IS NOT NULL
  );
--> statement-breakpoint

INSERT INTO leave_balance_audits
  (company_id, employee_id, leave_request_id, action, reason, actor_email, created_at)
SELECT lr.company_id, lr.employee_id, lr.id, 'migration_leave_type_backfill',
       'migration 0012 backfill', 'migration', CAST(strftime('%s','now') AS INTEGER) * 1000
FROM leave_requests lr
  WHERE lr.leave_type_id IS NULL
  AND lr.company_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM leave_types lt
    WHERE lt.company_id = lr.company_id AND upper(lt.code) = upper(lr.leave_type)
  )
  AND NOT EXISTS (
    SELECT 1 FROM leave_balance_audits a
    WHERE a.leave_request_id = lr.id
      AND a.action = 'migration_leave_type_backfill'
      AND a.reason = 'migration 0012 backfill'
  );
--> statement-breakpoint

UPDATE leave_requests
SET leave_type_id = (
  SELECT lt.id FROM leave_types lt
  WHERE lt.company_id = leave_requests.company_id
    AND upper(lt.code) = upper(leave_requests.leave_type)
  LIMIT 1
)
WHERE leave_type_id IS NULL
  AND company_id IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM leave_types lt
    WHERE lt.company_id = leave_requests.company_id
      AND upper(lt.code) = upper(leave_requests.leave_type)
  );
--> statement-breakpoint

INSERT INTO leave_balance_audits
  (company_id, employee_id, leave_request_id, action, reason, actor_email,
   before_paid_days, after_paid_days, before_unpaid_days, after_unpaid_days, created_at)
SELECT lr.company_id, lr.employee_id, lr.id, 'migration_leave_classification',
       'migration 0012 backfill', 'migration', lr.paid_days,
       CASE
         WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
         THEN CASE WHEN lr.is_half_day = 1 THEN 0.5 ELSE COALESCE(lr.total_days, 0) END
         ELSE 0
       END,
       lr.unpaid_days,
       CASE
         WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
         THEN 0
         ELSE CASE WHEN lr.is_half_day = 1 THEN 0.5 ELSE COALESCE(lr.total_days, 0) END
       END,
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM leave_requests lr
WHERE lr.company_id IS NOT NULL
  AND lr.employee_id IS NOT NULL
  AND lr.total_days IS NOT NULL
  AND (
    lr.total_days IS NOT CASE WHEN lr.is_half_day = 1 THEN 0.5 ELSE COALESCE(lr.total_days, 0) END
    OR lr.paid_days IS NOT CASE
      WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
      THEN CASE WHEN lr.is_half_day = 1 THEN 0.5 ELSE COALESCE(lr.total_days, 0) END
      ELSE 0
    END
    OR lr.unpaid_days IS NOT CASE
      WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
      THEN 0
      ELSE CASE WHEN lr.is_half_day = 1 THEN 0.5 ELSE COALESCE(lr.total_days, 0) END
    END
  )
  AND NOT EXISTS (
    SELECT 1 FROM leave_balance_audits a
    WHERE a.leave_request_id = lr.id
      AND a.action = 'migration_leave_classification'
      AND a.reason = 'migration 0012 backfill'
  );
--> statement-breakpoint

UPDATE leave_requests
SET total_days = CASE WHEN is_half_day = 1 THEN 0.5 ELSE COALESCE(total_days, 0) END,
    paid_days = CASE
      WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = leave_requests.leave_type_id), 0) = 1
      THEN CASE WHEN is_half_day = 1 THEN 0.5 ELSE COALESCE(total_days, 0) END
      ELSE 0
    END,
    unpaid_days = CASE
      WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = leave_requests.leave_type_id), 0) = 1
      THEN 0
      ELSE CASE WHEN is_half_day = 1 THEN 0.5 ELSE COALESCE(total_days, 0) END
    END
WHERE company_id IS NOT NULL
  AND employee_id IS NOT NULL
  AND total_days IS NOT NULL
  AND (
    total_days IS NOT CASE WHEN is_half_day = 1 THEN 0.5 ELSE COALESCE(total_days, 0) END
    OR paid_days IS NOT CASE
      WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = leave_requests.leave_type_id), 0) = 1
      THEN CASE WHEN is_half_day = 1 THEN 0.5 ELSE COALESCE(total_days, 0) END
      ELSE 0
    END
    OR unpaid_days IS NOT CASE
      WHEN COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = leave_requests.leave_type_id), 0) = 1
      THEN 0
      ELSE CASE WHEN is_half_day = 1 THEN 0.5 ELSE COALESCE(total_days, 0) END
    END
  );
--> statement-breakpoint

INSERT INTO leave_balance_audits
  (company_id, employee_id, leave_balance_id, action, reason, actor_email,
   before_used, after_used, before_pending, after_pending, created_at)
SELECT e.company_id, lb.employee_id, lb.id, 'migration_leave_balance_halfday_correction',
       'migration 0012 backfill', 'migration', lb.used,
       MAX(0, lb.used - (
         SELECT COUNT(*) * 0.5 FROM leave_requests lr
         WHERE lr.employee_id = lb.employee_id AND lr.leave_type_id = lb.leave_type_id
           AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = lb.year
           AND lr.status = 'approved' AND lr.is_half_day = 1
           AND COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
       )),
       lb.pending,
       MAX(0, lb.pending - (
         SELECT COUNT(*) * 0.5 FROM leave_requests lr
         WHERE lr.employee_id = lb.employee_id AND lr.leave_type_id = lb.leave_type_id
           AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = lb.year
           AND lr.status = 'pending' AND lr.is_half_day = 1
           AND COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
       )),
       CAST(strftime('%s','now') AS INTEGER) * 1000
FROM leave_balances lb
JOIN employees e ON e.id = lb.employee_id
WHERE e.company_id IS NOT NULL
  AND (
    (lb.used > 0 AND EXISTS (
      SELECT 1 FROM leave_requests lr
      WHERE lr.employee_id = lb.employee_id AND lr.leave_type_id = lb.leave_type_id
        AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = lb.year
        AND lr.status = 'approved' AND lr.is_half_day = 1
        AND COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
    ))
    OR (lb.pending > 0 AND EXISTS (
      SELECT 1 FROM leave_requests lr
      WHERE lr.employee_id = lb.employee_id AND lr.leave_type_id = lb.leave_type_id
        AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = lb.year
        AND lr.status = 'pending' AND lr.is_half_day = 1
        AND COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
    ))
  )
  AND NOT EXISTS (
    SELECT 1 FROM leave_balance_audits a
    WHERE a.leave_balance_id = lb.id
      AND a.action = 'migration_leave_balance_halfday_correction'
      AND a.reason = 'migration 0012 backfill'
  );
--> statement-breakpoint

UPDATE leave_balances
SET used = MAX(0, used - (
      SELECT COUNT(*) * 0.5 FROM leave_requests lr
      WHERE lr.employee_id = leave_balances.employee_id
        AND lr.leave_type_id = leave_balances.leave_type_id
        AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = leave_balances.year
        AND lr.status = 'approved' AND lr.is_half_day = 1
        AND COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
    )),
    pending = MAX(0, pending - (
      SELECT COUNT(*) * 0.5 FROM leave_requests lr
      WHERE lr.employee_id = leave_balances.employee_id
        AND lr.leave_type_id = leave_balances.leave_type_id
        AND CAST(strftime('%Y', lr.starts_on) AS INTEGER) = leave_balances.year
        AND lr.status = 'pending' AND lr.is_half_day = 1
        AND COALESCE((SELECT lt.is_paid FROM leave_types lt WHERE lt.id = lr.leave_type_id), 0) = 1
    ))
WHERE EXISTS (
    SELECT 1 FROM employees e
    WHERE e.id = leave_balances.employee_id AND e.company_id IS NOT NULL
  )
  AND EXISTS (
    SELECT 1 FROM leave_balance_audits a
    WHERE a.leave_balance_id = leave_balances.id
      AND a.action = 'migration_leave_balance_halfday_correction'
      AND a.reason = 'migration 0012 backfill'
      AND a.before_used = leave_balances.used
      AND a.before_pending = leave_balances.pending
  );
--> statement-breakpoint
