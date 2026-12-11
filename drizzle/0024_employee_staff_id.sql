-- Admin-editable Employee ID, separate from the internal/machine codes (employee_code = ZK-D4-x, biometric_code = D4-x).
ALTER TABLE employees ADD COLUMN staff_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_staff_id ON employees(staff_id) WHERE staff_id IS NOT NULL AND staff_id <> '';
