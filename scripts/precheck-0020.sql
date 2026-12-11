-- READ-ONLY. Run BEFORE 0020. One row: how many existing rows link records of different companies.
-- Every "mismatch" column should be 0. (D1 limits UNION ALL, so this is one SELECT with sub-counts.)
SELECT
  (SELECT COUNT(*) FROM employees e JOIN designations d ON d.id = e.designation_id WHERE d.company_id IS NOT e.company_id) AS emp_designation_mismatch,
  (SELECT COUNT(*) FROM leave_requests r JOIN employees e ON e.id = r.employee_id WHERE r.company_id IS NOT NULL AND r.company_id IS NOT e.company_id) AS leave_req_company_mismatch,
  (SELECT COUNT(*) FROM leave_requests r JOIN employees e ON e.id = r.employee_id JOIN leave_types t ON t.id = r.leave_type_id WHERE t.company_id IS NOT e.company_id) AS leave_req_type_mismatch,
  (SELECT COUNT(*) FROM leave_balances b JOIN employees e ON e.id = b.employee_id JOIN leave_types t ON t.id = b.leave_type_id WHERE t.company_id IS NOT e.company_id) AS leave_balance_mismatch,
  (SELECT COUNT(*) FROM leave_approvers a LEFT JOIN leave_types t ON t.id = a.leave_type_id LEFT JOIN employees e ON e.id = a.employee_id WHERE (a.leave_type_id IS NOT NULL AND t.company_id IS NOT a.company_id) OR (a.employee_id IS NOT NULL AND e.company_id IS NOT a.company_id)) AS leave_approver_mismatch,
  (SELECT COUNT(*) FROM users u JOIN employees e ON e.id = u.employee_id WHERE u.company_id IS NOT NULL AND u.company_id IS NOT e.company_id) AS login_company_mismatch,
  (SELECT COUNT(*) FROM salary_options s JOIN designations d ON d.id = s.designation_id WHERE d.company_id IS NOT s.company_id) AS salary_option_mismatch,
  (SELECT COUNT(*) FROM warnings w JOIN employees e ON e.id = w.employee_id WHERE w.company_id IS NOT NULL AND w.company_id IS NOT e.company_id) AS warning_mismatch,
  (SELECT COUNT(*) FROM announcements WHERE target_type = 'employees') AS info_selected_employee_notices,
  (SELECT COUNT(*) FROM eod_report_settings) AS info_report_settings_rows;
