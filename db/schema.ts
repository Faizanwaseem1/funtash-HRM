import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const companies = sqliteTable('companies', {
  id: integer('id').primaryKey({ autoIncrement: true }), name: text('name').notNull(), address: text('address').notNull(), logoKey: text('logo_key'), focalPersonName: text('focal_person_name').notNull(), focalPersonEmail: text('focal_person_email').notNull(), phone: text('phone').notNull(), website: text('website'), isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true), createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(), logoUrl: text('logo_url'), logoFile: text('logo_file'), updatedBy: text('updated_by'), updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
}, (t) => [uniqueIndex('idx_companies_name').on(t.name)]);

export const designations = sqliteTable('designations', {
  id: integer('id').primaryKey({ autoIncrement: true }), companyId: integer('company_id').notNull().references(() => companies.id), name: text('name').notNull(), category: text('category').notNull(), department: text('department').notNull(), isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
}, (t) => [uniqueIndex('idx_designations_company_name').on(t.companyId, t.name), index('idx_designations_category').on(t.category)]);

export const employees = sqliteTable('employees', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeCode: text('employee_code').notNull(),
  companyId: integer('company_id').notNull().references(() => companies.id),
  designationId: integer('designation_id').references(() => designations.id),
  fullName: text('full_name').notNull(),
  fatherName: text('father_name').notNull(),
  cnic: text('cnic').notNull(),
  dateOfBirth: text('date_of_birth').notNull(),
  maritalStatus: text('marital_status'),
  address: text('address').notNull(),
  personalEmail: text('personal_email').notNull(),
  businessEmail: text('business_email'),
  phone: text('phone').notNull(),
  whatsapp: text('whatsapp'),
  whatsappVerified: integer('whatsapp_verified', { mode: 'boolean' }).notNull().default(false),
  teamsId: text('teams_id'),
  highestDegree: text('highest_degree'),
  educationVerified: integer('education_verified', { mode: 'boolean' }).notNull().default(false),
  nadraVerified: integer('nadra_verified', { mode: 'boolean' }).notNull().default(false),
  emergencyName: text('emergency_name').notNull(),
  emergencyRelation: text('emergency_relation').notNull(),
  emergencyPhone: text('emergency_phone').notNull(),
  emergencyWhatsapp: text('emergency_whatsapp'),
  joinedAt: text('joined_at').notNull(),
  status: text('status').notNull().default('active'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  biometricCode: text('biometric_code'),
  workingEmail: text('working_email').notNull().default(''),
  employmentCategory: text('employment_category').notNull().default('Permanent'),
  // ⚠ department, cnic_doc, education_doc, experience_doc (below) and emergency_whatsapp (above) are used by the
  //    app but no migration creates them (added before migrations were tracked). See docs/db-normalization-report.md.
  department: text('department'),
  cnicDoc: text('cnic_doc'),
  educationDoc: text('education_doc'),
  experienceDoc: text('experience_doc'),
}, (t) => [
  uniqueIndex('idx_employees_code').on(t.employeeCode),
  uniqueIndex('idx_employees_biometric_code').on(t.biometricCode),
  uniqueIndex('idx_employees_cnic').on(t.cnic),
  index('idx_employees_company_status').on(t.companyId, t.status),
  index('idx_employees_designation').on(t.designationId),
  index('idx_employees_birthday').on(t.dateOfBirth),
  index('idx_employees_department').on(t.department),
]);

export const employeeDocuments = sqliteTable('employee_documents', {
  id: integer('id').primaryKey({ autoIncrement: true }), employeeId: integer('employee_id').notNull().references(() => employees.id), kind: text('kind').notNull(), fileKey: text('file_key').notNull(), fileName: text('file_name').notNull(), verifiedAt: integer('verified_at', { mode: 'timestamp_ms' }), expiresOn: text('expires_on'),
}, (t) => [index('idx_documents_employee').on(t.employeeId), index('idx_documents_expiry').on(t.expiresOn)]);

export const biometricDevices = sqliteTable('biometric_devices', {
  id: integer('id').primaryKey({ autoIncrement: true }), companyId: integer('company_id').notNull().references(() => companies.id), name: text('name').notNull(), brand: text('brand').notNull().default('Generic'), model: text('model').notNull(), deviceType: text('device_type').notNull().default('Fingerprint'), ipAddress: text('ip_address'), port: integer('port'), protocol: text('protocol').notNull().default('TCP'), machineId: text('machine_id'), username: text('username'), credentialRef: text('credential_ref'), apiBaseUrl: text('api_base_url'), apiKeyRef: text('api_key_ref'), adapterType: text('adapter_type').notNull().default('zkteco'), connectionMode: text('connection_mode').notNull().default('LAN'), timeoutMs: integer('timeout_ms').notNull().default(10000), syncIntervalSeconds: integer('sync_interval_seconds').notNull().default(30), additionalConfig: text('additional_config').notNull().default('{}'), location: text('location').notNull(), status: text('status').notNull().default('offline'), isEnabled: integer('is_enabled', { mode: 'boolean' }).notNull().default(true), serialNumber: text('serial_number'), lastCommunicationAt: integer('last_communication_at', { mode: 'timestamp_ms' }), lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }), lastErrorCode: text('last_error_code'), updatedAt: integer('updated_at', { mode: 'timestamp_ms' }), commKey: integer('comm_key').notNull().default(0), codePrefix: text('code_prefix').notNull().default(''), importFrom: integer('import_from', { mode: 'timestamp_ms' }), syncRequestedAt: integer('sync_requested_at', { mode: 'timestamp_ms' }), testRequestedAt: integer('test_requested_at', { mode: 'timestamp_ms' }), lastReport: text('last_report'),
}, (t) => [index('idx_devices_company_status').on(t.companyId, t.status)]);

export const biometricPunches = sqliteTable('biometric_punches', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  deviceEventId: text('device_event_id').notNull(),
  deviceId: integer('device_id').notNull().references(() => biometricDevices.id),
  employeeId: integer('employee_id').references(() => employees.id),
  biometricCode: text('biometric_code').notNull(),
  punchedAt: integer('punched_at', { mode: 'timestamp_ms' }).notNull(),
  punchType: text('punch_type').notNull(),
  confidence: real('confidence'),
  recognitionStatus: text('recognition_status').notNull().default('recognized'),
  receivedAt: integer('received_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_biometric_punch_event').on(t.deviceId, t.deviceEventId),
  index('idx_biometric_punch_employee_time').on(t.employeeId, t.punchedAt),
  index('idx_biometric_punch_status_time').on(t.recognitionStatus, t.punchedAt),
]);

export const attendance = sqliteTable('attendance', {
  id: integer('id').primaryKey({ autoIncrement: true }), employeeId: integer('employee_id').notNull().references(() => employees.id), workDate: text('work_date').notNull(), startAt: integer('start_at', { mode: 'timestamp_ms' }), endAt: integer('end_at', { mode: 'timestamp_ms' }), breakMinutes: integer('break_minutes').notNull().default(60), lateMinutes: integer('late_minutes').notNull().default(0), absentMinutes: integer('absent_minutes').notNull().default(0), overtimeMinutes: integer('overtime_minutes').notNull().default(0), payableMinutes: integer('payable_minutes').notNull().default(0), status: text('status').notNull(), deviceId: integer('device_id').references(() => biometricDevices.id),
}, (t) => [uniqueIndex('idx_attendance_employee_date').on(t.employeeId, t.workDate), index('idx_attendance_date_status').on(t.workDate, t.status)]);

export const salaryOptions = sqliteTable('salary_options', {
  id: integer('id').primaryKey({ autoIncrement: true }), companyId: integer('company_id').notNull().references(() => companies.id), designationId: integer('designation_id').references(() => designations.id), name: text('name').notNull(), kind: text('kind').notNull(), amountType: text('amount_type').notNull(), value: real('value').notNull(), isTaxable: integer('is_taxable', { mode: 'boolean' }).notNull().default(false), isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
}, (t) => [index('idx_salary_options_company_designation').on(t.companyId, t.designationId)]);

export const salaryRecords = sqliteTable('salary_records', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  payrollMonth: text('payroll_month').notNull(),
  basicSalary: real('basic_salary').notNull(),
  providentFund: real('provident_fund').notNull().default(0),
  accommodation: real('accommodation').notNull().default(0),
  benefits: real('benefits').notNull().default(0), // bonus amount (reason in bonus_reason)
  attendanceDeduction: real('attendance_deduction').notNull().default(0),
  overtimeCompensation: real('overtime_compensation').notNull().default(0), // legacy, always 0 (no automatic overtime)
  netSalary: real('net_salary').notNull(),
  status: text('status').notNull().default('draft'),
  processedAt: integer('processed_at', { mode: 'timestamp_ms' }),
  // 0014_payroll_integrity
  lateDeduction: real('late_deduction').notNull().default(0),
  leaveDeduction: real('leave_deduction').notNull().default(0),
  basicOverride: real('basic_override'),
  deductionOverride: real('deduction_override'),
  adjustmentReason: text('adjustment_reason'),
  bonusReason: text('bonus_reason'),
  overtimeHours: text('overtime_hours'),
  graceMinutes: integer('grace_minutes'),
  updatedBy: integer('updated_by'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
  // 0018_attendance_corrections_payroll
  compensation: real('compensation'),
  compensationReason: text('compensation_reason'),
  configuredAllowances: real('configured_allowances').notNull().default(0),
  configuredDeductions: real('configured_deductions').notNull().default(0),
  taxDeduction: real('tax_deduction').notNull().default(0),
  overtimePay: real('overtime_pay').notNull().default(0),
  halfDayDeduction: real('half_day_deduction'),
  absentDeduction: real('absent_deduction'),
  breakdown: text('breakdown'), // immutable JSON snapshot of the processed month
}, (t) => [uniqueIndex('idx_salary_employee_month').on(t.employeeId, t.payrollMonth), index('idx_salary_month_status').on(t.payrollMonth, t.status)]);

export const salaryRevisions = sqliteTable('salary_revisions', {
  id: integer('id').primaryKey({ autoIncrement: true }), employeeId: integer('employee_id').notNull().references(() => employees.id), currentSalary: real('current_salary').notNull(), revisedSalary: real('revised_salary').notNull(), effectiveOn: text('effective_on').notNull(), reminderOn: text('reminder_on').notNull(), reminderEmail: text('reminder_email').notNull(), reminderSentAt: integer('reminder_sent_at', { mode: 'timestamp_ms' }),
}, (t) => [index('idx_revisions_reminder').on(t.reminderOn, t.reminderSentAt), index('idx_revisions_employee').on(t.employeeId)]);

export const companyRules = sqliteTable('company_rules', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  ruleKey: text('rule_key').notNull(),
  ruleValue: text('rule_value').notNull(),
  updatedBy: text('updated_by'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_company_rules_unique').on(t.companyId, t.ruleKey),
  index('idx_company_rules_company').on(t.companyId),
]);

export const leaveTypes = sqliteTable('leave_types', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  name: text('name').notNull(),
  code: text('code').notNull(),
  isPaid: integer('is_paid', { mode: 'boolean' }).notNull().default(true),
  annualQuota: real('annual_quota').notNull().default(0),
  accrual: text('accrual').notNull().default('yearly'),
  carryForward: integer('carry_forward', { mode: 'boolean' }).notNull().default(false),
  maxCarryForward: real('max_carry_forward').default(0),
  requiresApproval: integer('requires_approval', { mode: 'boolean' }).notNull().default(true),
  approverRoles: text('approver_roles').notNull().default('["company_admin"]'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_leave_types_company_code').on(t.companyId, t.code),
  index('idx_leave_types_company').on(t.companyId),
]);
export const leaveRequests = sqliteTable('leave_requests', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  companyId: integer('company_id').references(() => companies.id),
  leaveType: text('leave_type').notNull(),
  leaveTypeId: integer('leave_type_id').references(() => leaveTypes.id),
  startsOn: text('starts_on').notNull(),
  endsOn: text('ends_on').notNull(),
  totalDays: real('total_days'),
  paidDays: real('paid_days').notNull().default(0),
  unpaidDays: real('unpaid_days').notNull().default(0),
  idempotencyKey: text('idempotency_key'),
  isHalfDay: integer('is_half_day', { mode: 'boolean' }).notNull().default(false),
  halfDaySession: text('half_day_session'),
  reason: text('reason'),
  status: text('status').notNull().default('pending'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: integer('reviewed_at', { mode: 'timestamp_ms' }),
}, (t) => [
  uniqueIndex('idx_leave_requests_idempotency').on(t.idempotencyKey),
  index('idx_leave_status_dates').on(t.status, t.startsOn),
  index('idx_leave_employee').on(t.employeeId),
  index('idx_leave_company').on(t.companyId),
]);

export const holidays = sqliteTable('holidays', {
  id: integer('id').primaryKey({ autoIncrement: true }), companyId: integer('company_id').references(() => companies.id), name: text('name').notNull(), startsOn: text('starts_on').notNull(), endsOn: text('ends_on').notNull(), isPaid: integer('is_paid', { mode: 'boolean' }).notNull().default(true), decidedBy: text('decided_by').notNull(),
}, (t) => [index('idx_holidays_company_dates').on(t.companyId, t.startsOn)]);

export const announcements = sqliteTable('announcements', {
  id: integer('id').primaryKey({ autoIncrement: true }), companyId: integer('company_id').references(() => companies.id), title: text('title').notNull(), body: text('body').notNull(), category: text('category').notNull().default('General'), audience: text('audience').notNull(), channels: text('channels').notNull(), isOfficeClosure: integer('is_office_closure', { mode: 'boolean' }).notNull().default(false), isPaid: integer('is_paid', { mode: 'boolean' }).notNull().default(true), startsOn: text('starts_on'), endsOn: text('ends_on'), isPinned: integer('is_pinned', { mode: 'boolean' }).notNull().default(false), publishedBy: text('published_by').notNull(), publishedAt: integer('published_at', { mode: 'timestamp_ms' }).notNull(), expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
  // 0019_announcements_targeting
  targetType: text('target_type').notNull().default('company'), // all_companies | company | employees
  targetEmployeeIds: text('target_employee_ids'), // DEPRECATED (0020): targets are in announcement_recipients
  createdByUserId: integer('created_by_user_id'),
  emailSent: integer('email_sent').notNull().default(0),
  emailFailed: integer('email_failed').notNull().default(0),
  emailSentAt: integer('email_sent_at', { mode: 'timestamp_ms' }),
  whatsappSharedAt: integer('whatsapp_shared_at', { mode: 'timestamp_ms' }),
  whatsappSharedBy: text('whatsapp_shared_by'),
}, (t) => [index('idx_announcements_company_published').on(t.companyId, t.publishedAt), index('idx_announcements_category').on(t.category)]);

export const notifications = sqliteTable('notifications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: text('user_id').notNull(),
  employeeId: integer('employee_id').references(() => employees.id),   // ← NEW
  kind: text('kind').notNull(),
  severity: text('severity').notNull().default('info'),                 // ← NEW: info | warning | critical
  title: text('title').notNull(),
  body: text('body').notNull(),
  actionPath: text('action_path'),
  scheduledFor: integer('scheduled_for', { mode: 'timestamp_ms' }).notNull(),
  emailTo: text('email_to'),
  sentAt: integer('sent_at', { mode: 'timestamp_ms' }),
  readAt: integer('read_at', { mode: 'timestamp_ms' }),
}, (t) => [
  index('idx_notifications_user_read').on(t.userId, t.readAt),
  index('idx_notifications_schedule').on(t.scheduledFor, t.sentAt),
  index('idx_notifications_employee').on(t.employeeId, t.readAt),       // ← NEW
]);
export const communicationBroadcasts = sqliteTable('communication_broadcasts', {
  id: integer('id').primaryKey({ autoIncrement: true }), subject: text('subject').notNull(), message: text('message').notNull(), senderUserId: text('sender_user_id').notNull(), senderEmail: text('sender_email'), channels: text('channels').notNull(), recipientCount: integer('recipient_count').notNull().default(0), emailAccepted: integer('email_accepted').notNull().default(0), emailFailed: integer('email_failed').notNull().default(0), emailSkipped: integer('email_skipped').notNull().default(0), whatsappAccepted: integer('whatsapp_accepted').notNull().default(0), whatsappFailed: integer('whatsapp_failed').notNull().default(0), whatsappSkipped: integer('whatsapp_skipped').notNull().default(0), status: text('status').notNull().default('pending'), idempotencyKey: text('idempotency_key').notNull(), createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(), completedAt: integer('completed_at', { mode: 'timestamp_ms' }),
}, (t) => [uniqueIndex('idx_communication_broadcast_idempotency').on(t.idempotencyKey), index('idx_communication_broadcast_created').on(t.createdAt)]);

export const meetingNotes = sqliteTable('meeting_notes', {
  id: text('id').primaryKey(),
  roomCode: text('room_code').notNull(),
  meetingTitle: text('meeting_title').notNull(),
  organizer: text('organizer').notNull().default('Host'),
  participants: text('participants').notNull().default('[]'),
  language: text('language').notNull().default('English'),
  summary: text('summary'),
  discussionTopics: text('discussion_topics'),
  decisions: text('decisions'),
  actionItems: text('action_items'),
  nextSteps: text('next_steps'),
  rawTranscript: text('raw_transcript'),
  formattedMom: text('formatted_mom').notNull(),
  duration: text('duration'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  index('idx_meeting_notes_room').on(t.roomCode),
  index('idx_meeting_notes_created').on(t.createdAt),
]);

// ⭐ app_settings exists in production but no migration creates it (see docs/db-normalization-report.md).
// d1_migrations is Wrangler's own migration table.
// meeting_notes / capture_sessions are created by the meetings API at runtime (CREATE TABLE IF NOT EXISTS).
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const d1Migrations = sqliteTable('d1_migrations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  appliedAt: text('applied_at').notNull(),
});

// ============================================================
// NOTIFICATION & WARNING AUTOMATION TABLES
// ============================================================

export const warnings = sqliteTable('warnings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  companyId: integer('company_id').references(() => companies.id),
  type: text('type').notNull(),          // late | absence | repeated_late | policy | manual
  severity: text('severity').notNull().default('warning'), // info | warning | final_warning | suspension
  title: text('title').notNull(),
  reason: text('reason').notNull(),
  evidenceDate: text('evidence_date'),   // YYYY-MM-DD
  evidenceData: text('evidence_data'),   // JSON: {"lateMinutes":25,"monthlyCount":3}
  issuedBy: text('issued_by').notNull().default('system'), // 'system' or admin email/id
  issuedAt: integer('issued_at', { mode: 'timestamp_ms' }).notNull(),
  acknowledgedAt: integer('acknowledged_at', { mode: 'timestamp_ms' }),
  employeeResponse: text('employee_response'),
  status: text('status').notNull().default('issued'), // issued | acknowledged | disputed | resolved | expired
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
}, (t) => [
  index('idx_warnings_employee').on(t.employeeId),
  index('idx_warnings_status_date').on(t.status, t.evidenceDate),
  index('idx_warnings_type').on(t.type),
]);

export const notificationTemplates = sqliteTable('notification_templates', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  key: text('key').notNull(),            // 'late_warning_v1'
  name: text('name').notNull(),
  channel: text('channel').notNull(),    // inapp | email | whatsapp
  kind: text('kind').notNull(),          // announcement | warning_late | warning_absence | ...
  subject: text('subject'),              // email only
  body: text('body').notNull(),          // supports {{placeholders}}
  variables: text('variables').notNull().default('[]'), // JSON: ["employeeName","date"]
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_templates_key_channel').on(t.key, t.channel),
  index('idx_templates_kind').on(t.kind),
]);

export const notificationLog = sqliteTable('notification_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  notificationId: integer('notification_id').references(() => notifications.id),
  announcementId: integer('announcement_id').references(() => announcements.id),
  warningId: integer('warning_id').references(() => warnings.id),
  broadcastId: integer('broadcast_id').references(() => communicationBroadcasts.id),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  channel: text('channel').notNull(),    // inapp | email | whatsapp | sms
  recipient: text('recipient').notNull(), // email address, phone, or 'inapp'
  status: text('status').notNull().default('queued'), // queued | sent | delivered | failed | bounced | opened
  providerId: text('provider_id'),       // Resend message ID, etc.
  providerResponse: text('provider_response'),
  errorMessage: text('error_message'),
  attemptedAt: integer('attempted_at', { mode: 'timestamp_ms' }).notNull(),
  deliveredAt: integer('delivered_at', { mode: 'timestamp_ms' }),
}, (t) => [
  index('idx_notif_log_employee').on(t.employeeId),
  index('idx_notif_log_status').on(t.status),
  index('idx_notif_log_channel_date').on(t.channel, t.attemptedAt),
]);

export const notificationPreferences = sqliteTable('notification_preferences', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  inappEnabled: integer('inapp_enabled', { mode: 'boolean' }).notNull().default(true),
  emailEnabled: integer('email_enabled', { mode: 'boolean' }).notNull().default(true),
  whatsappEnabled: integer('whatsapp_enabled', { mode: 'boolean' }).notNull().default(true),
  warningsEmailEnabled: integer('warnings_email_enabled', { mode: 'boolean' }).notNull().default(true),
  announcementsEmailEnabled: integer('announcements_email_enabled', { mode: 'boolean' }).notNull().default(true),
  quietHoursStart: text('quiet_hours_start'), // "22:00"
  quietHoursEnd: text('quiet_hours_end'),     // "08:00"
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_notif_prefs_employee').on(t.employeeId),
]);

// ============================================================
// AUTH — users, sessions, password resets, rate limiting
// ============================================================

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull(),
  employeeId: integer('employee_id').references(() => employees.id),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull(),                          // 'super_admin' | 'company_admin' | 'employee'
  companyId: integer('company_id').references(() => companies.id),   // null = all companies (super admin only)
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull().default(false),
  lastLoginAt: integer('last_login_at', { mode: 'timestamp_ms' }),
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: integer('locked_until', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    displayName: text('display_name'),
  designation: text('designation'),
}, (t) => [
  uniqueIndex('idx_users_email').on(t.email),
  index('idx_users_employee').on(t.employeeId),
]);

// 0018_attendance_corrections_payroll — one HR correction per employee per day.
export const attendanceCorrections = sqliteTable('attendance_corrections', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  workDate: text('work_date').notNull(),
  kind: text('kind').notNull(), // 'present' | 'times'
  checkIn: text('check_in'),   // 'HH:MM' when kind = 'times'
  checkOut: text('check_out'),
  reason: text('reason').notNull(),
  createdBy: text('created_by'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedBy: text('updated_by'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [uniqueIndex('idx_attendance_corrections_emp_date').on(t.employeeId, t.workDate)]);

export const userSessions = sqliteTable('user_sessions', {
  id: text('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id),
  tokenHash: text('token_hash').notNull(),
  csrfToken: text('csrf_token').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  revokedAt: integer('revoked_at', { mode: 'timestamp_ms' }),
}, (t) => [
  uniqueIndex('idx_sessions_token').on(t.tokenHash),
  index('idx_sessions_user').on(t.userId),
]);

export const passwordResets = sqliteTable('password_resets', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  consumedAt: integer('consumed_at', { mode: 'timestamp_ms' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  index('idx_resets_user').on(t.userId),
]);

export const loginAttempts = sqliteTable('login_attempts', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull(),
  ipAddress: text('ip_address').notNull(),
  success: integer('success', { mode: 'boolean' }).notNull(),
  attemptedAt: integer('attempted_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  index('idx_login_attempts_email_ip_time').on(t.email, t.ipAddress, t.attemptedAt),
]);

export const leaveBalances = sqliteTable('leave_balances', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  leaveTypeId: integer('leave_type_id').notNull().references(() => leaveTypes.id),
  year: integer('year').notNull(),
  entitled: real('entitled').notNull().default(0),
  used: real('used').notNull().default(0),
  pending: real('pending').notNull().default(0),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_leave_balances_unique').on(t.employeeId, t.leaveTypeId, t.year),
  index('idx_leave_balances_employee').on(t.employeeId),
]);

export const leaveApprovers = sqliteTable('leave_approvers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  leaveTypeId: integer('leave_type_id').references(() => leaveTypes.id),
  employeeId: integer('employee_id').references(() => employees.id),
  approverUserId: integer('approver_user_id').notNull().references(() => users.id),
  priority: integer('priority').notNull().default(1),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
}, (t) => [
  index('idx_leave_approvers_company').on(t.companyId),
  index('idx_leave_approvers_approver').on(t.approverUserId),
]);

export const leaveBalanceAudits = sqliteTable('leave_balance_audits', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  leaveBalanceId: integer('leave_balance_id').references(() => leaveBalances.id),
  leaveRequestId: integer('leave_request_id').references(() => leaveRequests.id),
  action: text('action').notNull(),
  reason: text('reason').notNull(),
  actorUserId: integer('actor_user_id').references(() => users.id),
  actorEmail: text('actor_email').notNull(),
  beforeEntitled: real('before_entitled'),
  afterEntitled: real('after_entitled'),
  beforeUsed: real('before_used'),
  afterUsed: real('after_used'),
  beforePending: real('before_pending'),
  afterPending: real('after_pending'),
  beforePaidDays: real('before_paid_days'),
  afterPaidDays: real('after_paid_days'),
  beforeUnpaidDays: real('before_unpaid_days'),
  afterUnpaidDays: real('after_unpaid_days'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  index('idx_leave_balance_audits_employee').on(t.employeeId, t.createdAt),
  index('idx_leave_balance_audits_company').on(t.companyId, t.createdAt),
]);

// ============================================================
// TABLES CREATED BY MIGRATIONS 0014–0020 (previously missing here)
// ============================================================

// 0014_payroll_integrity — salary history (effective from a month)
export const employeeSalary = sqliteTable('employee_salary', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  basicSalary: real('basic_salary').notNull(),
  providentFund: real('provident_fund').notNull().default(0),
  accommodation: real('accommodation').notNull().default(0),
  effectiveMonth: text('effective_month').notNull(),
  reason: text('reason'),
  changedBy: integer('changed_by'),
  changedByEmail: text('changed_by_email'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [index('idx_employee_salary_emp_month').on(t.employeeId, t.effectiveMonth)]);

// 0014_payroll_integrity — every payroll change (who, when, why)
export const payrollAudit = sqliteTable('payroll_audit', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  employeeId: integer('employee_id').notNull(),
  payrollMonth: text('payroll_month').notNull(),
  action: text('action').notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  reason: text('reason'),
  changedBy: integer('changed_by'),
  changedByEmail: text('changed_by_email'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [index('idx_payroll_audit_month').on(t.payrollMonth), index('idx_payroll_audit_emp_month').on(t.employeeId, t.payrollMonth)]);

export const payrollPolicyAudit = sqliteTable('payroll_policy_audit', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  action: text('action').notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  reason: text('reason').notNull(),
  changedBy: integer('changed_by'),
  changedByEmail: text('changed_by_email'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [index('idx_payroll_policy_audit_company_created').on(t.companyId, t.createdAt)]);

// 0015_eod_reports
export const eodReportSettings = sqliteTable('eod_report_settings', {
  companyId: integer('company_id').primaryKey().references(() => companies.id),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(false),
  sendTime: text('send_time').notNull().default('19:00'),
  timezone: text('timezone').notNull().default('Asia/Karachi'),
  recipients: text('recipients').notNull().default('[]'), // DEPRECATED (0020): use eodReportRecipients
  sendOnNonWorkingDays: integer('send_on_non_working_days', { mode: 'boolean' }).notNull().default(false),
  updatedBy: text('updated_by'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
});

// 0015_eod_reports — delivery log. recipients/results are an immutable snapshot of each send (JSON on purpose).
export const eodReportLog = sqliteTable('eod_report_log', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull(),
  reportDate: text('report_date').notNull(),
  kind: text('kind').notNull(),
  status: text('status').notNull(),
  provider: text('provider'),
  recipients: text('recipients').notNull().default('[]'),
  accepted: integer('accepted').notNull().default(0),
  failed: integer('failed').notNull().default(0),
  results: text('results'),
  message: text('message'),
  attempt: integer('attempt').notNull().default(1),
  retryOf: integer('retry_of'),
  triggeredBy: text('triggered_by'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [index('idx_eod_log_company_date').on(t.companyId, t.reportDate), index('idx_eod_log_created').on(t.createdAt)]);

// 0016_company_email_sender (+ 0030 inventory admin copy)
export const companyEmailSettings = sqliteTable('company_email_settings', {
  companyId: integer('company_id').primaryKey().references(() => companies.id),
  senderName: text('sender_name'),
  replyTo: text('reply_to'),
  smtpEnabled: integer('smtp_enabled', { mode: 'boolean' }).notNull().default(false),
  smtpPreset: text('smtp_preset'),
  smtpHost: text('smtp_host'),
  smtpPort: integer('smtp_port'),
  smtpSecurity: text('smtp_security'),
  smtpUser: text('smtp_user'),
  smtpFrom: text('smtp_from'),
  smtpPassEnc: text('smtp_pass_enc'),
  smtpVerifiedAt: integer('smtp_verified_at', { mode: 'timestamp_ms' }),
  smtpLastError: text('smtp_last_error'),
  inventoryAdminCopy: integer('inventory_admin_copy', { mode: 'boolean' }).notNull().default(false),
  inventoryAdminEmail: text('inventory_admin_email'),
  updatedBy: text('updated_by'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }),
});

// 0020_normalize_relations — "selected employees" targets of an announcement
export const announcementRecipients = sqliteTable('announcement_recipients', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  announcementId: integer('announcement_id').notNull().references(() => announcements.id, { onDelete: 'cascade' }),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_announcement_recipients_unique').on(t.announcementId, t.employeeId),
  index('idx_announcement_recipients_employee').on(t.employeeId),
]);

// 0020_normalize_relations — daily report recipients (one row per company + address)
export const eodReportRecipients = sqliteTable('eod_report_recipients', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  email: text('email').notNull(), // lower-case
  createdBy: text('created_by'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [uniqueIndex('idx_eod_report_recipients_unique').on(t.companyId, t.email)]);

// 0029_inventory_v2 — one physical asset per row
export const inventoryCategories = sqliteTable('inventory_categories', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  name: text('name').notNull(),
  codePrefix: text('code_prefix').notNull().default(''),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [uniqueIndex('idx_inv_cat_company_name').on(t.companyId, t.name)]);

export const inventoryItems = sqliteTable('inventory_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id),
  categoryId: integer('category_id').references(() => inventoryCategories.id),
  assetCode: text('asset_code').notNull(),
  name: text('name').notNull(),
  brand: text('brand'),
  model: text('model'),
  serialNo: text('serial_no'),
  purchaseDate: text('purchase_date'),
  purchaseCost: real('purchase_cost'),
  warrantyExpiry: text('warranty_expiry'),
  validityExpiry: text('validity_expiry'),
  condition: text('condition').notNull().default('new'),
  status: text('status').notNull().default('available'),
  notes: text('notes'),
  legacyProductId: integer('legacy_product_id'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  uniqueIndex('idx_inv_items_company_code').on(t.companyId, t.assetCode),
  index('idx_inv_items_company_status').on(t.companyId, t.status),
  index('idx_inv_items_category').on(t.companyId, t.categoryId),
]);

export const inventoryAllocations = sqliteTable('inventory_allocations', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  itemId: integer('item_id').notNull().references(() => inventoryItems.id),
  employeeId: integer('employee_id').notNull().references(() => employees.id),
  companyId: integer('company_id').notNull().references(() => companies.id),
  allocatedAt: integer('allocated_at', { mode: 'timestamp_ms' }).notNull(),
  allocatedBy: integer('allocated_by'),
  conditionAtIssue: text('condition_at_issue'),
  expectedReturnDate: text('expected_return_date'),
  returnedAt: integer('returned_at', { mode: 'timestamp_ms' }),
  returnedBy: integer('returned_by'),
  conditionAtReturn: text('condition_at_return'),
  returnReason: text('return_reason'),
  returnReasonDetail: text('return_reason_detail'),
  notes: text('notes'),
  legacyAllocationId: integer('legacy_allocation_id'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
}, (t) => [
  index('idx_inv_alloc_item').on(t.itemId, t.returnedAt),
  index('idx_inv_alloc_employee').on(t.employeeId, t.returnedAt),
  index('idx_inv_alloc_company').on(t.companyId, t.allocatedAt),
]);
