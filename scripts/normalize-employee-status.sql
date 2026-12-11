-- One-off: store employee status consistently as 'active' / 'inactive' (lower case).
-- Some records were saved as 'Active' / 'Inactive' by the edit form, which made the punch matcher and payroll miss them.
UPDATE employees SET status = lower(status) WHERE status <> lower(status);
SELECT status, COUNT(*) AS employees FROM employees GROUP BY status;
