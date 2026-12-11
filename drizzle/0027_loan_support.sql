-- 0027_loan_support
-- Support: money given to an employee, recorded next to loans.
--   kind       'loan' | 'support'
--   repayable  1 = deducted monthly from salary (no interest); 0 = added to the salary of its month, never repaid
-- "Deduct from salary: No" uses the existing status 'paused'.
ALTER TABLE employee_loans ADD COLUMN kind TEXT NOT NULL DEFAULT 'loan';
ALTER TABLE employee_loans ADD COLUMN repayable INTEGER NOT NULL DEFAULT 1;
-- Non-repayable support paid with a processed month (frozen with the payslip).
ALTER TABLE salary_records ADD COLUMN support_amount REAL NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_loans_support_month ON employee_loans(repayable, start_month);
