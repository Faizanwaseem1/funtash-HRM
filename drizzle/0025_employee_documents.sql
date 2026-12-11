-- Employee documents: show/hide switch for the Employee Portal + upload time.
ALTER TABLE employee_documents ADD COLUMN visible_to_employee INTEGER NOT NULL DEFAULT 0;
ALTER TABLE employee_documents ADD COLUMN uploaded_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_employee_documents_employee ON employee_documents(employee_id);

-- Copy the 3 old document fields into the new list (once). Inline "data:" values are skipped.
INSERT INTO employee_documents (employee_id, kind, file_key, file_name, uploaded_at)
SELECT e.id, 'cnic_front', e.cnic_doc, COALESCE(f.file_name, 'CNIC'), e.created_at
FROM employees e LEFT JOIN stored_files f ON f.key = e.cnic_doc
WHERE e.cnic_doc IS NOT NULL AND e.cnic_doc <> '' AND e.cnic_doc NOT LIKE 'data:%'
  AND NOT EXISTS (SELECT 1 FROM employee_documents d WHERE d.employee_id = e.id AND d.file_key = e.cnic_doc);

INSERT INTO employee_documents (employee_id, kind, file_key, file_name, uploaded_at)
SELECT e.id, 'degree', e.education_doc, COALESCE(f.file_name, 'Degree'), e.created_at
FROM employees e LEFT JOIN stored_files f ON f.key = e.education_doc
WHERE e.education_doc IS NOT NULL AND e.education_doc <> '' AND e.education_doc NOT LIKE 'data:%'
  AND NOT EXISTS (SELECT 1 FROM employee_documents d WHERE d.employee_id = e.id AND d.file_key = e.education_doc);

INSERT INTO employee_documents (employee_id, kind, file_key, file_name, uploaded_at)
SELECT e.id, 'experience', e.experience_doc, COALESCE(f.file_name, 'Experience letter'), e.created_at
FROM employees e LEFT JOIN stored_files f ON f.key = e.experience_doc
WHERE e.experience_doc IS NOT NULL AND e.experience_doc <> '' AND e.experience_doc NOT LIKE 'data:%'
  AND NOT EXISTS (SELECT 1 FROM employee_documents d WHERE d.employee_id = e.id AND d.file_key = e.experience_doc);

-- Employee ID unique across all companies.
CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_staff_id ON employees(staff_id) WHERE staff_id IS NOT NULL AND staff_id <> '';
