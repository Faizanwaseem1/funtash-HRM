# HRM database review: sources of truth, normalization, schema alignment

Reviewed on 7 Oct 2026 from the project source, migrations `0000`–`0019` replayed into a local SQLite database and compared with `db/schema.ts` and with what the code actually reads and writes. Production was **not** queried. Section 6 lists the read-only checks needed to confirm production.

## 1. Source of truth per area

| Area | Canonical source (today) | Duplicates / problems found | Done in this change |
|---|---|---|---|
| Employee documents | `employees.cnic_doc`, `education_doc`, `experience_doc` (one file key each). Written by `/api/employees` (POST) and `/api/employees/documents/upload` | Table `employee_documents` (kind, file, verified, expiry) exists but nothing writes or reads it, except employee delete. The three columns have **no migration**. | Reported only. Recommended: make `employee_documents` canonical (any number of documents, verification, expiry) and move the 3 columns into it in a later step. |
| Departments | `designations.department` (each designation belongs to one department, per company) | `employees.department` is a free-text copy that can disagree with the employee's designation. It has **no migration**. There is no departments table. | Reported only. Recommended: derive the department from the designation and retire `employees.department`. |
| Company logos | `companies.logo_url` (what every screen shows). It holds either an external link or `/api/companies/{id}/logo`, which serves the uploaded file in `companies.logo_file` | `companies.logo_key` actually stores the initials badge text, not a logo. | Reported only (naming). |
| Leave types / company | `leave_types` (per company, unique code per company) + `leave_requests.leave_type_id`, `company_id`, `paid_days`, `unpaid_days` | `leave_requests.leave_type` is a text copy of the name. Attendance (`daily.ts`) and the EOD report still read that text and ignore `paid_days` / `unpaid_days`, so all approved leave counts as paid (payroll brief item 1). | Same-company is now enforced (section 3). The paid/unpaid fix is part of the payroll work. |
| Attendance | `biometric_punches` + `attendance_corrections` + approved leave + `holidays` + `company_rules`, combined in `app/lib/attendance/daily.ts` (payroll, inspector, Excel, EOD) | The legacy `attendance` table is still written by the punch route and `/api/attendance`, but payroll no longer reads it. Grace minutes come from the global `app_settings` table (**no migration**), while weekend and half-day rules are per company. | Reported (payroll brief item 6). |
| Payroll snapshots | `salary_records` (amounts) + `salary_records.breakdown` (immutable JSON per processed month); salary history in `employee_salary`; every change in `payroll_audit` | `db/schema.ts` described `attendance_breakdown` and lacked 15 real columns. Employee delete used to delete `salary_records`, so processed payroll could be lost. | Schema aligned. Delete is now **refused** for employees with processed payroll, payroll audit or salary history: mark them inactive instead. |
| Leave balances | `leave_balances` (entitled / used / pending per type per year) + `leave_balance_audits` | The same totals can also be derived from `leave_requests.paid_days`, so the two can drift. | Same-company enforced. Reconciliation is left for the leave/payroll work. |

## 2. JSON columns

**Replaced by child tables** (these were active relationships):

| Old JSON column | New table | Keys |
|---|---|---|
| `announcements.target_employee_ids` | `announcement_recipients (announcement_id, employee_id)` | unique (announcement_id, employee_id); FK to both; deleted with the announcement |
| `eod_report_settings.recipients` | `eod_report_recipients (company_id, email)` | unique (company_id, email); email stored lower-case (CHECK) |

The old columns stay in the database, but the code no longer reads or writes them, so the previous code version still works if a rollback is needed. Drop them in a later migration once this release is confirmed. They are marked DEPRECATED in `db/schema.ts`.

**Kept as JSON on purpose** (immutable snapshots, provider responses or configuration, not relationships):
- Snapshots: `salary_records.breakdown`, `eod_report_log.recipients` / `results`, `warnings.evidence_data`, `communication_broadcasts.channels`, `biometric_devices.last_report`.
- Provider responses: `notification_log.provider_response`.
- Configuration values: `company_rules.rule_value`, `biometric_devices.additional_config`, `notification_templates.variables`, `leave_types.approver_roles` (role names, not row references), `announcements.channels` (which channels were used).

## 3. Same-company rules (triggers in 0020)

New or changed rows are rejected with a clear message when:
- an employee's designation belongs to another company (insert, or change of company/designation), or a designation that is in use is moved to another company;
- a leave request's company or leave type doesn't match the employee's company;
- a leave balance's leave type is from another company;
- a leave approver rule's leave type or employee is from a company other than the rule's;
- a login's company differs from its employee's company (super admins without a company are allowed);
- a salary option's designation is from another company;
- a warning's company differs from the employee's;
- an announcement target employee is from another company than the announcement.

The UPDATE triggers fire only when the linking columns change. For example, approving a leave request (a status change) is never blocked.

**App changes that go with the triggers:**
- `/api/employees` (edit) now requires an HR admin. A company admin can only edit their own company's employees and cannot move them to another company. A designation is only linked if it belongs to the employee's company. A company move also moves the employee's login.
- `/api/employees/bulk` (Change company) re-links each employee to the same-named designation in the new company, or clears it if there is none, and moves the logins, in one transaction.

## 4. `db/schema.ts` now matches the migrations

- `salary_records`: all 27 real columns. The non-existent `attendance_breakdown` is removed.
- `attendance_corrections`: real 0018 design (`kind`, `check_in` / `check_out` as `HH:MM` text, `created_by`, `updated_*`, unique per employee and day). The unapplied alternative design is removed.
- `announcements`: 0019 columns added.
- Added the missing tables: `employee_salary`, `payroll_audit`, `eod_report_settings`, `eod_report_log`, `company_email_settings`, plus the new `announcement_recipients` and `eod_report_recipients`.
- **Known drift that is documented, not invented:**
  - `employees.department`, `cnic_doc`, `education_doc`, `experience_doc`, `emergency_whatsapp` and the `app_settings` table are used by the app and exist in production, but no numbered migration creates them.
  - For fresh or local databases, run `scripts/local-baseline-drift.sql` after the migrations. **Never run it on production.**
  - `meeting_notes` and `capture_sessions` are created by the meetings API at runtime.
- Also left alone: the `.../0018_payroll_attendance_corrections.sql` file in `drizzle-unused` (do not apply), and the `drizzle/meta` journal, which `drizzle-kit generate` would need regenerated.

## 5. Files changed

| File | Change |
|---|---|
| `drizzle/0020_normalize_relations.sql` | NEW: child tables, copy of existing JSON data, 17 triggers |
| `scripts/precheck-0020.sql` | NEW: read-only list of existing cross-company mismatches |
| `scripts/local-baseline-drift.sql` | NEW: local/fresh DB only |
| `tests/db/normalize-0020.test.mjs` | NEW: 7 local tests (Node's built-in SQLite) |
| `db/schema.ts` | aligned (section 4) |
| `app/api/announcements/route.ts` | targets read/written via `announcement_recipients` |
| `app/lib/reports/eod.ts`, `app/api/reports/eod/settings/route.ts` | recipients via `eod_report_recipients`, saved in one transaction |
| `app/api/employees/route.ts`, `app/api/employees/bulk/route.ts` | company validation (section 3) |
| `app/api/companies/route.ts` | company delete also removes its report recipients |
| `app/lib/employees/delete-employees.ts` | refuses to delete payroll history; removes new child rows |

## 6. Verification

**Done locally:**
- All migrations `0000`–`0020` replay on SQLite 3.51.
- `node --test tests/db/normalize-0020.test.mjs`: 7/7 pass. The tests cover the data copy, re-running the migration, every trigger, the bulk-move SQL, unique keys, delete cascade, and untouched payroll snapshots.
- `tsc --noEmit`: only the 3 errors that already existed in `EmployeePortal.tsx` (lines 457–459).
- `vinext build`: succeeds.

**Not verified (needs production, read-only first):**
- That production really has the drift columns and tables from section 4, and nothing else unexpected (schema dump).
- Existing cross-company mismatches (`scripts/precheck-0020.sql`).
- The running app against a real D1 database (Cloudflare D1 supports triggers and `json_each`; this was tested on SQLite, not on D1).

**Order when you decide to go live:** backup → run `precheck-0020.sql` (all 0) → apply `0020` → build → deploy. The new code needs the 0020 tables, so never deploy it before applying 0020.
