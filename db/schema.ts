  import {
  boolean,
  customType,
  decimal,
  double,
  index,
  int,
  longtext,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';

const epochMs = customType<{ data: Date; driverData: number }>({
  dataType() {
    return 'bigint';
  },
  toDriver(value: Date): number {
    return value instanceof Date ? value.getTime() : Number(value);
  },
  fromDriver(value: number): Date {
    return new Date(Number(value));
  },
});

export const companies = mysqlTable('companies', {
  id: int('id').primaryKey().autoincrement(),
  name: varchar('name', { length: 191 }).notNull(),
  address: text('address').notNull(),
  logoKey: varchar('logo_key', { length: 255 }),
  focalPersonName: varchar('focal_person_name', { length: 191 }).notNull(),
  focalPersonEmail: varchar('focal_person_email', { length: 191 }).notNull(),
  phone: varchar('phone', { length: 64 }).notNull(),
  website: varchar('website', { length: 255 }),
  parentCompanyId: int('parent_company_id'),
  allocatedEmployees: int('allocated_employees'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: epochMs('created_at').notNull(),
  logoUrl: varchar('logo_url', { length: 512 }),
  logoFile: varchar('logo_file', { length: 255 }),
  updatedBy: varchar('updated_by', { length: 191 }),
  updatedAt: epochMs('updated_at'),
}, (t) => [uniqueIndex('idx_companies_name').on(t.name)]);

export const designations = mysqlTable('designations', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  name: varchar('name', { length: 191 }).notNull(),
  category: varchar('category', { length: 191 }).notNull(),
  department: varchar('department', { length: 191 }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
}, (t) => [
  uniqueIndex('idx_designations_company_name').on(t.companyId, t.name),
  index('idx_designations_category').on(t.category),
]);

export const employees = mysqlTable('employees', {
  id: int('id').primaryKey().autoincrement(),
  employeeCode: varchar('employee_code', { length: 64 }).notNull(),
  companyId: int('company_id').notNull().references(() => companies.id),
  designationId: int('designation_id').references(() => designations.id),
  fullName: varchar('full_name', { length: 191 }).notNull(),
  fatherName: varchar('father_name', { length: 191 }).notNull(),
  cnic: varchar('cnic', { length: 64 }).notNull(),
  dateOfBirth: varchar('date_of_birth', { length: 32 }).notNull(),
  maritalStatus: varchar('marital_status', { length: 32 }),
  address: text('address').notNull(),
  personalEmail: varchar('personal_email', { length: 191 }).notNull(),
  businessEmail: varchar('business_email', { length: 191 }),
  phone: varchar('phone', { length: 64 }).notNull(),
  whatsapp: varchar('whatsapp', { length: 64 }),
  whatsappVerified: boolean('whatsapp_verified').notNull().default(false),
  teamsId: varchar('teams_id', { length: 191 }),
  highestDegree: varchar('highest_degree', { length: 191 }),
  educationVerified: boolean('education_verified').notNull().default(false),
  nadraVerified: boolean('nadra_verified').notNull().default(false),
  emergencyName: varchar('emergency_name', { length: 191 }).notNull(),
  emergencyRelation: varchar('emergency_relation', { length: 64 }).notNull(),
  emergencyPhone: varchar('emergency_phone', { length: 64 }).notNull(),
  emergencyWhatsapp: varchar('emergency_whatsapp', { length: 64 }),
  joinedAt: varchar('joined_at', { length: 32 }).notNull(),
  status: varchar('status', { length: 64 }).notNull().default('active'),
  createdAt: epochMs('created_at').notNull(),
  biometricCode: varchar('biometric_code', { length: 64 }),
  workingEmail: varchar('working_email', { length: 191 }).notNull().default(''),
  employmentCategory: varchar('employment_category', { length: 64 }).notNull().default('Permanent'),
  department: varchar('department', { length: 191 }),
  cnicDoc: varchar('cnic_doc', { length: 255 }),
  educationDoc: varchar('education_doc', { length: 255 }),
  experienceDoc: varchar('experience_doc', { length: 255 }),
  staffId: varchar('staff_id', { length: 64 }),
  gender: varchar('gender', { length: 32 }),
  nationality: varchar('nationality', { length: 64 }),
  bloodGroup: varchar('blood_group', { length: 16 }),
  permanentAddress: text('permanent_address'),
  branch: varchar('branch', { length: 128 }),
  reportingManagerId: int('reporting_manager_id'),
  probationEndDate: varchar('probation_end_date', { length: 32 }),
  confirmationDate: varchar('confirmation_date', { length: 32 }),
  shiftStart: varchar('shift_start', { length: 16 }),
  shiftEnd: varchar('shift_end', { length: 16 }),
  bankName: varchar('bank_name', { length: 120 }),
  bankAccountTitle: varchar('bank_account_title', { length: 191 }),
  bankAccountNumber: varchar('bank_account_number', { length: 64 }),
  bankBranch: varchar('bank_branch', { length: 128 }),
}, (t) => [
  uniqueIndex('idx_employees_code').on(t.employeeCode),
  uniqueIndex('idx_employees_biometric_code').on(t.biometricCode),
  uniqueIndex('idx_employees_cnic').on(t.cnic),
  index('idx_employees_company_status').on(t.companyId, t.status),
  index('idx_employees_designation').on(t.designationId),
  index('idx_employees_birthday').on(t.dateOfBirth),
  index('idx_employees_department').on(t.department),
]);

export const employeeDocuments = mysqlTable('employee_documents', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  kind: varchar('kind', { length: 64 }).notNull(),
  fileKey: varchar('file_key', { length: 255 }).notNull(),
  fileName: varchar('file_name', { length: 255 }).notNull(),
  verificationStatus: varchar('verification_status', { length: 32 }).notNull().default('pending'),
  rejectionReason: text('rejection_reason'),
  verifiedAt: epochMs('verified_at'),
  verifiedBy: varchar('verified_by', { length: 191 }),
  expiresOn: varchar('expires_on', { length: 32 }),
  visibleToEmployee: boolean('visible_to_employee').notNull().default(false),
  uploadedAt: epochMs('uploaded_at'),
}, (t) => [
  index('idx_documents_employee').on(t.employeeId),
  index('idx_documents_expiry').on(t.expiresOn),
]);

export const biometricDevices = mysqlTable('biometric_devices', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  name: varchar('name', { length: 191 }).notNull(),
  brand: varchar('brand', { length: 64 }).notNull().default('Generic'),
  model: varchar('model', { length: 191 }).notNull(),
  deviceType: varchar('device_type', { length: 64 }).notNull().default('Fingerprint'),
  ipAddress: varchar('ip_address', { length: 64 }),
  port: int('port'),
  protocol: varchar('protocol', { length: 32 }).notNull().default('TCP'),
  machineId: varchar('machine_id', { length: 128 }),
  username: varchar('username', { length: 128 }),
  credentialRef: varchar('credential_ref', { length: 255 }),
  apiBaseUrl: varchar('api_base_url', { length: 255 }),
  apiKeyRef: varchar('api_key_ref', { length: 255 }),
  adapterType: varchar('adapter_type', { length: 64 }).notNull().default('zkteco'),
  connectionMode: varchar('connection_mode', { length: 32 }).notNull().default('LAN'),
  timeoutMs: int('timeout_ms').notNull().default(10000),
  syncIntervalSeconds: int('sync_interval_seconds').notNull().default(30),
  additionalConfig: varchar('additional_config', { length: 2048 }).notNull().default('{}'),
  location: varchar('location', { length: 191 }).notNull(),
  status: varchar('status', { length: 64 }).notNull().default('offline'),
  isEnabled: boolean('is_enabled').notNull().default(true),
  serialNumber: varchar('serial_number', { length: 128 }),
  lastCommunicationAt: epochMs('last_communication_at'),
  lastSyncedAt: epochMs('last_synced_at'),
  lastErrorCode: varchar('last_error_code', { length: 128 }),
  updatedAt: epochMs('updated_at'),
  commKey: int('comm_key').notNull().default(0),
  codePrefix: varchar('code_prefix', { length: 32 }).notNull().default(''),
  importFrom: epochMs('import_from'),
  syncRequestedAt: epochMs('sync_requested_at'),
  testRequestedAt: epochMs('test_requested_at'),
  lastReport: text('last_report'),
}, (t) => [index('idx_devices_company_status').on(t.companyId, t.status)]);

export const biometricPunches = mysqlTable('biometric_punches', {
  id: int('id').primaryKey().autoincrement(),
  deviceEventId: varchar('device_event_id', { length: 191 }).notNull(),
  deviceId: int('device_id').notNull().references(() => biometricDevices.id),
  employeeId: int('employee_id').references(() => employees.id),
  biometricCode: varchar('biometric_code', { length: 64 }).notNull(),
  punchedAt: epochMs('punched_at').notNull(),
  punchType: varchar('punch_type', { length: 32 }).notNull(),
  confidence: double('confidence'),
  recognitionStatus: varchar('recognition_status', { length: 64 }).notNull().default('recognized'),
  receivedAt: epochMs('received_at').notNull(),
}, (t) => [
  uniqueIndex('idx_biometric_punch_event').on(t.deviceId, t.deviceEventId),
  index('idx_biometric_punch_employee_time').on(t.employeeId, t.punchedAt),
  index('idx_biometric_punch_status_time').on(t.recognitionStatus, t.punchedAt),
]);

export const attendance = mysqlTable('attendance', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  workDate: varchar('work_date', { length: 32 }).notNull(),
  startAt: epochMs('start_at'),
  endAt: epochMs('end_at'),
  breakMinutes: int('break_minutes').notNull().default(60),
  lateMinutes: int('late_minutes').notNull().default(0),
  absentMinutes: int('absent_minutes').notNull().default(0),
  overtimeMinutes: int('overtime_minutes').notNull().default(0),
  payableMinutes: int('payable_minutes').notNull().default(0),
  status: varchar('status', { length: 64 }).notNull(),
  deviceId: int('device_id').references(() => biometricDevices.id),
}, (t) => [
  uniqueIndex('idx_attendance_employee_date').on(t.employeeId, t.workDate),
  index('idx_attendance_date_status').on(t.workDate, t.status),
]);

export const salaryOptions = mysqlTable('salary_options', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  designationId: int('designation_id').references(() => designations.id),
  name: varchar('name', { length: 191 }).notNull(),
  kind: varchar('kind', { length: 64 }).notNull(),
  amountType: varchar('amount_type', { length: 64 }).notNull(),
  value: double('value').notNull(),
  isTaxable: boolean('is_taxable').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
}, (t) => [index('idx_salary_options_company_designation').on(t.companyId, t.designationId)]);

export const salaryRecords = mysqlTable('salary_records', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  payrollMonth: varchar('payroll_month', { length: 32 }).notNull(),
  basicSalary: double('basic_salary').notNull(),
  providentFund: double('provident_fund').notNull().default(0),
  accommodation: double('accommodation').notNull().default(0),
  benefits: double('benefits').notNull().default(0),
  attendanceDeduction: double('attendance_deduction').notNull().default(0),
  overtimeCompensation: double('overtime_compensation').notNull().default(0),
  netSalary: double('net_salary').notNull(),
  status: varchar('status', { length: 64 }).notNull().default('draft'),
  processedAt: epochMs('processed_at'),
  lateDeduction: double('late_deduction').notNull().default(0),
  leaveDeduction: double('leave_deduction').notNull().default(0),
  basicOverride: double('basic_override'),
  deductionOverride: double('deduction_override'),
  adjustmentReason: text('adjustment_reason'),
  bonusReason: text('bonus_reason'),
  overtimeHours: varchar('overtime_hours', { length: 64 }),
  graceMinutes: int('grace_minutes'),
  updatedBy: int('updated_by'),
  updatedAt: epochMs('updated_at'),
  compensation: double('compensation'),
  compensationReason: text('compensation_reason'),
  configuredAllowances: double('configured_allowances').notNull().default(0),
  configuredDeductions: double('configured_deductions').notNull().default(0),
  taxDeduction: double('tax_deduction').notNull().default(0),
  overtimePay: double('overtime_pay').notNull().default(0),
  halfDayDeduction: double('half_day_deduction'),
  absentDeduction: double('absent_deduction'),
  breakdown: longtext('breakdown'),
  loanDeduction: double('loan_deduction').notNull().default(0),
  supportAmount: double('support_amount').notNull().default(0),
}, (t) => [
  uniqueIndex('idx_salary_employee_month').on(t.employeeId, t.payrollMonth),
  index('idx_salary_month_status').on(t.payrollMonth, t.status),
]);

export const salaryRevisions = mysqlTable('salary_revisions', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  currentSalary: double('current_salary').notNull(),
  revisedSalary: double('revised_salary').notNull(),
  effectiveOn: varchar('effective_on', { length: 32 }).notNull(),
  reminderOn: varchar('reminder_on', { length: 32 }).notNull(),
  reminderEmail: varchar('reminder_email', { length: 191 }).notNull(),
  reminderSentAt: epochMs('reminder_sent_at'),
}, (t) => [
  index('idx_revisions_reminder').on(t.reminderOn, t.reminderSentAt),
  index('idx_revisions_employee').on(t.employeeId),
]);

export const companyRules = mysqlTable('company_rules', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  ruleKey: varchar('rule_key', { length: 191 }).notNull(),
  ruleValue: text('rule_value').notNull(),
  updatedBy: varchar('updated_by', { length: 191 }),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  uniqueIndex('idx_company_rules_unique').on(t.companyId, t.ruleKey),
  index('idx_company_rules_company').on(t.companyId),
]);

export const leaveTypes = mysqlTable('leave_types', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  name: varchar('name', { length: 191 }).notNull(),
  code: varchar('code', { length: 64 }).notNull(),
  isPaid: boolean('is_paid').notNull().default(true),
  annualQuota: double('annual_quota').notNull().default(0),
  accrual: varchar('accrual', { length: 32 }).notNull().default('yearly'),
  carryForward: boolean('carry_forward').notNull().default(false),
  maxCarryForward: double('max_carry_forward').default(0),
  requiresApproval: boolean('requires_approval').notNull().default(true),
  approverRoles: varchar('approver_roles', { length: 512 }).notNull().default('["company_admin"]'),
  active: boolean('active').notNull().default(true),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  uniqueIndex('idx_leave_types_company_code').on(t.companyId, t.code),
  index('idx_leave_types_company').on(t.companyId),
]);

export const leaveRequests = mysqlTable('leave_requests', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  companyId: int('company_id').references(() => companies.id),
  leaveType: varchar('leave_type', { length: 64 }).notNull(),
  leaveTypeId: int('leave_type_id').references(() => leaveTypes.id),
  startsOn: varchar('starts_on', { length: 32 }).notNull(),
  endsOn: varchar('ends_on', { length: 32 }).notNull(),
  totalDays: double('total_days'),
  paidDays: double('paid_days').notNull().default(0),
  unpaidDays: double('unpaid_days').notNull().default(0),
  idempotencyKey: varchar('idempotency_key', { length: 191 }),
  isHalfDay: boolean('is_half_day').notNull().default(false),
  halfDaySession: varchar('half_day_session', { length: 32 }),
  reason: text('reason'),
  status: varchar('status', { length: 64 }).notNull().default('pending'),
  reviewedBy: varchar('reviewed_by', { length: 191 }),
  reviewedAt: epochMs('reviewed_at'),
}, (t) => [
  uniqueIndex('idx_leave_requests_idempotency').on(t.idempotencyKey),
  index('idx_leave_status_dates').on(t.status, t.startsOn),
  index('idx_leave_employee').on(t.employeeId),
  index('idx_leave_company').on(t.companyId),
]);

export const holidays = mysqlTable('holidays', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').references(() => companies.id),
  name: varchar('name', { length: 191 }).notNull(),
  startsOn: varchar('starts_on', { length: 32 }).notNull(),
  endsOn: varchar('ends_on', { length: 32 }).notNull(),
  isPaid: boolean('is_paid').notNull().default(true),
  decidedBy: varchar('decided_by', { length: 191 }).notNull(),
}, (t) => [index('idx_holidays_company_dates').on(t.companyId, t.startsOn)]);

export const announcements = mysqlTable('announcements', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').references(() => companies.id),
  title: varchar('title', { length: 255 }).notNull(),
  body: text('body').notNull(),
  category: varchar('category', { length: 64 }).notNull().default('General'),
  audience: varchar('audience', { length: 191 }).notNull(),
  channels: varchar('channels', { length: 255 }).notNull(),
  isOfficeClosure: boolean('is_office_closure').notNull().default(false),
  isPaid: boolean('is_paid').notNull().default(true),
  startsOn: varchar('starts_on', { length: 32 }),
  endsOn: varchar('ends_on', { length: 32 }),
  isPinned: boolean('is_pinned').notNull().default(false),
  publishedBy: varchar('published_by', { length: 191 }).notNull(),
  publishedAt: epochMs('published_at').notNull(),
  expiresAt: epochMs('expires_at'),
  targetType: varchar('target_type', { length: 64 }).notNull().default('company'),
  targetEmployeeIds: text('target_employee_ids'),
  createdByUserId: int('created_by_user_id'),
  emailSent: int('email_sent').notNull().default(0),
  emailFailed: int('email_failed').notNull().default(0),
  emailSentAt: epochMs('email_sent_at'),
  whatsappSharedAt: epochMs('whatsapp_shared_at'),
  whatsappSharedBy: varchar('whatsapp_shared_by', { length: 191 }),
}, (t) => [
  index('idx_announcements_company_published').on(t.companyId, t.publishedAt),
  index('idx_announcements_category').on(t.category),
]);

export const notifications = mysqlTable('notifications', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').references(() => companies.id),
  userId: varchar('user_id', { length: 191 }).notNull(),
  employeeId: int('employee_id').references(() => employees.id),
  kind: varchar('kind', { length: 64 }).notNull(),
  severity: varchar('severity', { length: 32 }).notNull().default('info'),
  title: varchar('title', { length: 255 }).notNull(),
  body: text('body').notNull(),
  actionPath: varchar('action_path', { length: 255 }),
  scheduledFor: epochMs('scheduled_for').notNull(),
  emailTo: varchar('email_to', { length: 191 }),
  sentAt: epochMs('sent_at'),
  readAt: epochMs('read_at'),
  dedupKey: varchar('dedup_key', { length: 191 }),
  metadata: text('metadata'),
}, (t) => [
  index('idx_notifications_user_read').on(t.userId, t.readAt),
  index('idx_notifications_schedule').on(t.scheduledFor, t.sentAt),
  index('idx_notifications_employee').on(t.employeeId, t.readAt),
  uniqueIndex('uq_notifications_dedup').on(t.dedupKey),
  index('idx_notifications_company').on(t.companyId, t.scheduledFor),
]);

export const communicationBroadcasts = mysqlTable('communication_broadcasts', {
  id: int('id').primaryKey().autoincrement(),
  subject: varchar('subject', { length: 255 }).notNull(),
  message: text('message').notNull(),
  senderUserId: varchar('sender_user_id', { length: 191 }).notNull(),
  senderEmail: varchar('sender_email', { length: 191 }),
  channels: varchar('channels', { length: 255 }).notNull(),
  recipientCount: int('recipient_count').notNull().default(0),
  emailAccepted: int('email_accepted').notNull().default(0),
  emailFailed: int('email_failed').notNull().default(0),
  emailSkipped: int('email_skipped').notNull().default(0),
  whatsappAccepted: int('whatsapp_accepted').notNull().default(0),
  whatsappFailed: int('whatsapp_failed').notNull().default(0),
  whatsappSkipped: int('whatsapp_skipped').notNull().default(0),
  status: varchar('status', { length: 64 }).notNull().default('pending'),
  idempotencyKey: varchar('idempotency_key', { length: 191 }).notNull(),
  createdAt: epochMs('created_at').notNull(),
  completedAt: epochMs('completed_at'),
  companyId: int('company_id'),
}, (t) => [
  uniqueIndex('idx_communication_broadcast_idempotency').on(t.idempotencyKey),
  index('idx_communication_broadcast_created').on(t.createdAt),
]);

export const meetingNotes = mysqlTable('meeting_notes', {
  id: varchar('id', { length: 191 }).primaryKey(),
  roomCode: varchar('room_code', { length: 191 }).notNull(),
  meetingTitle: varchar('meeting_title', { length: 255 }).notNull(),
  organizer: varchar('organizer', { length: 191 }).notNull().default('Host'),
  participants: varchar('participants', { length: 2048 }).notNull().default('[]'),
  language: varchar('language', { length: 64 }).notNull().default('English'),
  summary: text('summary'),
  discussionTopics: text('discussion_topics'),
  decisions: text('decisions'),
  actionItems: text('action_items'),
  nextSteps: text('next_steps'),
  rawTranscript: longtext('raw_transcript'),
  formattedMom: longtext('formatted_mom').notNull(),
  duration: varchar('duration', { length: 64 }),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  index('idx_meeting_notes_room').on(t.roomCode),
  index('idx_meeting_notes_created').on(t.createdAt),
]);

export const appSettings = mysqlTable('app_settings', {
  key: varchar('key', { length: 191 }).primaryKey(),
  value: text('value').notNull(),
});

export const warnings = mysqlTable('warnings', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  companyId: int('company_id').references(() => companies.id),
  type: varchar('type', { length: 64 }).notNull(),
  severity: varchar('severity', { length: 32 }).notNull().default('warning'),
  title: varchar('title', { length: 255 }).notNull(),
  reason: text('reason').notNull(),
  evidenceDate: varchar('evidence_date', { length: 32 }),
  evidenceData: text('evidence_data'),
  issuedBy: varchar('issued_by', { length: 191 }).notNull().default('system'),
  issuedAt: epochMs('issued_at').notNull(),
  acknowledgedAt: epochMs('acknowledged_at'),
  employeeResponse: text('employee_response'),
  status: varchar('status', { length: 64 }).notNull().default('issued'),
  expiresAt: epochMs('expires_at'),
}, (t) => [
  index('idx_warnings_employee').on(t.employeeId),
  index('idx_warnings_status_date').on(t.status, t.evidenceDate),
  index('idx_warnings_type').on(t.type),
]);

export const notificationTemplates = mysqlTable('notification_templates', {
  id: int('id').primaryKey().autoincrement(),
  key: varchar('key', { length: 128 }).notNull(),
  name: varchar('name', { length: 191 }).notNull(),
  channel: varchar('channel', { length: 64 }).notNull(),
  kind: varchar('kind', { length: 64 }).notNull(),
  subject: varchar('subject', { length: 255 }),
  body: text('body').notNull(),
  variables: varchar('variables', { length: 1024 }).notNull().default('[]'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  uniqueIndex('idx_templates_key_channel').on(t.key, t.channel),
  index('idx_templates_kind').on(t.kind),
]);

export const notificationLog = mysqlTable('notification_log', {
  id: int('id').primaryKey().autoincrement(),
  notificationId: int('notification_id').references(() => notifications.id),
  announcementId: int('announcement_id').references(() => announcements.id),
  warningId: int('warning_id').references(() => warnings.id),
  broadcastId: int('broadcast_id').references(() => communicationBroadcasts.id),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  channel: varchar('channel', { length: 64 }).notNull(),
  recipient: varchar('recipient', { length: 191 }).notNull(),
  status: varchar('status', { length: 64 }).notNull().default('queued'),
  providerId: varchar('provider_id', { length: 191 }),
  providerResponse: text('provider_response'),
  errorMessage: text('error_message'),
  attemptedAt: epochMs('attempted_at').notNull(),
  deliveredAt: epochMs('delivered_at'),
}, (t) => [
  index('idx_notif_log_employee').on(t.employeeId),
  index('idx_notif_log_status').on(t.status),
  index('idx_notif_log_channel_date').on(t.channel, t.attemptedAt),
]);

export const notificationPreferences = mysqlTable('notification_preferences', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  inappEnabled: boolean('inapp_enabled').notNull().default(true),
  emailEnabled: boolean('email_enabled').notNull().default(true),
  whatsappEnabled: boolean('whatsapp_enabled').notNull().default(true),
  warningsEmailEnabled: boolean('warnings_email_enabled').notNull().default(true),
  announcementsEmailEnabled: boolean('announcements_email_enabled').notNull().default(true),
  quietHoursStart: varchar('quiet_hours_start', { length: 16 }),
  quietHoursEnd: varchar('quiet_hours_end', { length: 16 }),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  uniqueIndex('idx_notif_prefs_employee').on(t.employeeId),
]);

export const users = mysqlTable('users', {
  id: int('id').primaryKey().autoincrement(),
  email: varchar('email', { length: 191 }).notNull(),
  employeeId: int('employee_id').references(() => employees.id),
  passwordHash: text('password_hash').notNull(),
  role: varchar('role', { length: 64 }).notNull(),
  companyId: int('company_id').references(() => companies.id),
  isActive: boolean('is_active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  lastLoginAt: epochMs('last_login_at'),
  failedLoginCount: int('failed_login_count').notNull().default(0),
  lockedUntil: epochMs('locked_until'),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
  displayName: varchar('display_name', { length: 191 }),
  designation: varchar('designation', { length: 191 }),
  accessRoleId: int('access_role_id'),
}, (t) => [
  uniqueIndex('idx_users_email').on(t.email),
  index('idx_users_employee').on(t.employeeId),
]);

export const attendanceCorrections = mysqlTable('attendance_corrections', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  workDate: varchar('work_date', { length: 32 }).notNull(),
  kind: varchar('kind', { length: 32 }).notNull(),
  checkIn: varchar('check_in', { length: 16 }),
  checkOut: varchar('check_out', { length: 16 }),
  reason: text('reason').notNull(),
  latitude: decimal('latitude', { precision: 10, scale: 7 }),
  longitude: decimal('longitude', { precision: 10, scale: 7 }),
  accuracyM: decimal('accuracy_m', { precision: 8, scale: 2 }),
  distanceM: int('distance_m'),
  locationStatus: varchar('location_status', { length: 20 }),
  createdBy: varchar('created_by', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
  updatedBy: varchar('updated_by', { length: 191 }),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [uniqueIndex('idx_attendance_corrections_emp_date').on(t.employeeId, t.workDate)]);

export const companyOfficeLocations = mysqlTable('company_office_locations', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  latitude: decimal('latitude', { precision: 10, scale: 7 }).notNull(),
  longitude: decimal('longitude', { precision: 10, scale: 7 }).notNull(),
  accuracyM: decimal('accuracy_m', { precision: 8, scale: 2 }),
  source: varchar('source', { length: 20 }).notNull().default('gps'),
  setByUserId: int('set_by_user_id').notNull().references(() => users.id),
  setAt: epochMs('set_at').notNull(),
}, (t) => [uniqueIndex('idx_company_office_locations_company').on(t.companyId)]);

export const userSessions = mysqlTable('user_sessions', {
  id: varchar('id', { length: 191 }).primaryKey(),
  userId: int('user_id').notNull().references(() => users.id),
  tokenHash: varchar('token_hash', { length: 191 }).notNull(),
  csrfToken: varchar('csrf_token', { length: 191 }).notNull(),
  ipAddress: varchar('ip_address', { length: 64 }),
  userAgent: text('user_agent'),
  createdAt: epochMs('created_at').notNull(),
  lastSeenAt: epochMs('last_seen_at').notNull(),
  expiresAt: epochMs('expires_at').notNull(),
  revokedAt: epochMs('revoked_at'),
}, (t) => [
  uniqueIndex('idx_sessions_token').on(t.tokenHash),
  index('idx_sessions_user').on(t.userId),
]);

export const passwordResets = mysqlTable('password_resets', {
  id: int('id').primaryKey().autoincrement(),
  userId: int('user_id').notNull().references(() => users.id),
  codeHash: varchar('code_hash', { length: 191 }).notNull(),
  attempts: int('attempts').notNull().default(0),
  expiresAt: epochMs('expires_at').notNull(),
  consumedAt: epochMs('consumed_at'),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_resets_user').on(t.userId),
]);

export const loginAttempts = mysqlTable('login_attempts', {
  id: int('id').primaryKey().autoincrement(),
  email: varchar('email', { length: 191 }).notNull(),
  ipAddress: varchar('ip_address', { length: 64 }).notNull(),
  success: boolean('success').notNull(),
  attemptedAt: epochMs('attempted_at').notNull(),
}, (t) => [
  index('idx_login_attempts_email_ip_time').on(t.email, t.ipAddress, t.attemptedAt),
]);

export const leaveBalances = mysqlTable('leave_balances', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  leaveTypeId: int('leave_type_id').notNull().references(() => leaveTypes.id),
  year: int('year').notNull(),
  entitled: double('entitled').notNull().default(0),
  used: double('used').notNull().default(0),
  pending: double('pending').notNull().default(0),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  uniqueIndex('idx_leave_balances_unique').on(t.employeeId, t.leaveTypeId, t.year),
  index('idx_leave_balances_employee').on(t.employeeId),
]);

export const leaveApprovers = mysqlTable('leave_approvers', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  leaveTypeId: int('leave_type_id').references(() => leaveTypes.id),
  employeeId: int('employee_id').references(() => employees.id),
  approverUserId: int('approver_user_id').notNull().references(() => users.id),
  priority: int('priority').notNull().default(1),
  active: boolean('active').notNull().default(true),
}, (t) => [
  index('idx_leave_approvers_company').on(t.companyId),
  index('idx_leave_approvers_approver').on(t.approverUserId),
]);

export const leaveBalanceAudits = mysqlTable('leave_balance_audits', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  leaveBalanceId: int('leave_balance_id').references(() => leaveBalances.id),
  leaveRequestId: int('leave_request_id').references(() => leaveRequests.id),
  action: varchar('action', { length: 64 }).notNull(),
  reason: text('reason').notNull(),
  actorUserId: int('actor_user_id').references(() => users.id),
  actorEmail: varchar('actor_email', { length: 191 }).notNull(),
  beforeEntitled: double('before_entitled'),
  afterEntitled: double('after_entitled'),
  beforeUsed: double('before_used'),
  afterUsed: double('after_used'),
  beforePending: double('before_pending'),
  afterPending: double('after_pending'),
  beforePaidDays: double('before_paid_days'),
  afterPaidDays: double('after_paid_days'),
  beforeUnpaidDays: double('before_unpaid_days'),
  afterUnpaidDays: double('after_unpaid_days'),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_leave_balance_audits_employee').on(t.employeeId, t.createdAt),
  index('idx_leave_balance_audits_company').on(t.companyId, t.createdAt),
]);

export const employeeSalary = mysqlTable('employee_salary', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  basicSalary: double('basic_salary').notNull(),
  providentFund: double('provident_fund').notNull().default(0),
  accommodation: double('accommodation').notNull().default(0),
  effectiveMonth: varchar('effective_month', { length: 32 }).notNull(),
  reason: text('reason'),
  changedBy: int('changed_by'),
  changedByEmail: varchar('changed_by_email', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [index('idx_employee_salary_emp_month').on(t.employeeId, t.effectiveMonth)]);

export const payrollAudit = mysqlTable('payroll_audit', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull(),
  payrollMonth: varchar('payroll_month', { length: 32 }).notNull(),
  action: varchar('action', { length: 64 }).notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  reason: text('reason'),
  changedBy: int('changed_by'),
  changedByEmail: varchar('changed_by_email', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_payroll_audit_month').on(t.payrollMonth),
  index('idx_payroll_audit_emp_month').on(t.employeeId, t.payrollMonth),
]);

export const payrollPolicyAudit = mysqlTable('payroll_policy_audit', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  action: varchar('action', { length: 64 }).notNull(),
  oldValue: text('old_value'),
  newValue: text('new_value'),
  reason: text('reason').notNull(),
  changedBy: int('changed_by'),
  changedByEmail: varchar('changed_by_email', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [index('idx_payroll_policy_audit_company_created').on(t.companyId, t.createdAt)]);

export const eodReportSettings = mysqlTable('eod_report_settings', {
  companyId: int('company_id').primaryKey().references(() => companies.id),
  enabled: boolean('enabled').notNull().default(false),
  sendTime: varchar('send_time', { length: 16 }).notNull().default('19:00'),
  sendTime2: varchar('send_time_2', { length: 16 }),
  attendanceReportEnabled: boolean('attendance_report_enabled').notNull().default(false),
  morningReportTime: varchar('morning_report_time', { length: 16 }).notNull().default('11:00'),
  eveningReportTime: varchar('evening_report_time', { length: 16 }).notNull().default('19:00'),
  timezone: varchar('timezone', { length: 64 }).notNull().default('Asia/Karachi'),
  recipients: varchar('recipients', { length: 2048 }).notNull().default('[]'),
  sendOnNonWorkingDays: boolean('send_on_non_working_days').notNull().default(false),
  updatedBy: varchar('updated_by', { length: 191 }),
  updatedAt: epochMs('updated_at'),
});

export const eodReportLog = mysqlTable('eod_report_log', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull(),
  reportDate: varchar('report_date', { length: 32 }).notNull(),
  kind: varchar('kind', { length: 64 }).notNull(),
  status: varchar('status', { length: 64 }).notNull(),
  provider: varchar('provider', { length: 64 }),
  recipients: varchar('recipients', { length: 2048 }).notNull().default('[]'),
  accepted: int('accepted').notNull().default(0),
  failed: int('failed').notNull().default(0),
  results: text('results'),
  message: text('message'),
  attempt: int('attempt').notNull().default(1),
  retryOf: int('retry_of'),
  triggeredBy: varchar('triggered_by', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_eod_log_company_date').on(t.companyId, t.reportDate),
  index('idx_eod_log_created').on(t.createdAt),
]);

export const companyEmailSettings = mysqlTable('company_email_settings', {
  companyId: int('company_id').primaryKey().references(() => companies.id),
  senderName: varchar('sender_name', { length: 191 }),
  replyTo: varchar('reply_to', { length: 191 }),
  smtpEnabled: boolean('smtp_enabled').notNull().default(false),
  smtpPreset: varchar('smtp_preset', { length: 64 }),
  smtpHost: varchar('smtp_host', { length: 191 }),
  smtpPort: int('smtp_port'),
  smtpSecurity: varchar('smtp_security', { length: 32 }),
  smtpUser: varchar('smtp_user', { length: 191 }),
  smtpFrom: varchar('smtp_from', { length: 191 }),
  smtpPassEnc: text('smtp_pass_enc'),
  smtpVerifiedAt: epochMs('smtp_verified_at'),
  smtpLastError: text('smtp_last_error'),
  inventoryAdminCopy: boolean('inventory_admin_copy').notNull().default(false),
  inventoryAdminEmail: varchar('inventory_admin_email', { length: 191 }),
  updatedBy: varchar('updated_by', { length: 191 }),
  updatedAt: epochMs('updated_at'),
});

export const announcementRecipients = mysqlTable('announcement_recipients', {
  id: int('id').primaryKey().autoincrement(),
  announcementId: int('announcement_id').notNull().references(() => announcements.id, { onDelete: 'cascade' }),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  uniqueIndex('idx_announcement_recipients_unique').on(t.announcementId, t.employeeId),
  index('idx_announcement_recipients_employee').on(t.employeeId),
]);

export const eodReportRecipients = mysqlTable('eod_report_recipients', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  email: varchar('email', { length: 191 }).notNull(),
  createdBy: varchar('created_by', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [uniqueIndex('idx_eod_report_recipients_unique').on(t.companyId, t.email)]);

export const inventoryCategories = mysqlTable('inventory_categories', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  name: varchar('name', { length: 191 }).notNull(),
  codePrefix: varchar('code_prefix', { length: 32 }).notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [uniqueIndex('idx_inv_cat_company_name').on(t.companyId, t.name)]);

export const inventoryItems = mysqlTable('inventory_items', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  categoryId: int('category_id').references(() => inventoryCategories.id),
  assetCode: varchar('asset_code', { length: 64 }).notNull(),
  name: varchar('name', { length: 191 }).notNull(),
  brand: varchar('brand', { length: 128 }),
  model: varchar('model', { length: 128 }),
  serialNo: varchar('serial_no', { length: 128 }),
  purchaseDate: varchar('purchase_date', { length: 32 }),
  purchaseCost: double('purchase_cost'),
  warrantyExpiry: varchar('warranty_expiry', { length: 32 }),
  validityExpiry: varchar('validity_expiry', { length: 32 }),
  condition: varchar('condition', { length: 64 }).notNull().default('new'),
  status: varchar('status', { length: 64 }).notNull().default('available'),
  notes: text('notes'),
  legacyProductId: int('legacy_product_id'),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  uniqueIndex('idx_inv_items_company_code').on(t.companyId, t.assetCode),
  index('idx_inv_items_company_status').on(t.companyId, t.status),
  index('idx_inv_items_category').on(t.companyId, t.categoryId),
]);

export const inventoryAllocations = mysqlTable('inventory_allocations', {
  id: int('id').primaryKey().autoincrement(),
  itemId: int('item_id').notNull().references(() => inventoryItems.id),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  companyId: int('company_id').notNull().references(() => companies.id),
  allocatedAt: epochMs('allocated_at').notNull(),
  allocatedBy: int('allocated_by'),
  conditionAtIssue: varchar('condition_at_issue', { length: 64 }),
  expectedReturnDate: varchar('expected_return_date', { length: 32 }),
  returnedAt: epochMs('returned_at'),
  returnedBy: int('returned_by'),
  conditionAtReturn: varchar('condition_at_return', { length: 64 }),
  returnReason: varchar('return_reason', { length: 191 }),
  returnReasonDetail: text('return_reason_detail'),
  notes: text('notes'),
  legacyAllocationId: int('legacy_allocation_id'),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_inv_alloc_item').on(t.itemId, t.returnedAt),
  index('idx_inv_alloc_employee').on(t.employeeId, t.returnedAt),
  index('idx_inv_alloc_company').on(t.companyId, t.allocatedAt),
]);

const longblob = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'longblob';
  },
});

export const accessRoles = mysqlTable('access_roles', {
  id: int('id').primaryKey().autoincrement(),
  name: varchar('name', { length: 191 }).notNull(),
  pages: varchar('pages', { length: 2048 }).notNull().default('[]'),
  isSystem: boolean('is_system').notNull().default(false),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
  updatedBy: varchar('updated_by', { length: 191 }),
  companyId: int('company_id').references(() => companies.id),
});

export const activityLog = mysqlTable('activity_log', {
  id: int('id').primaryKey().autoincrement(),
  userId: int('user_id'),
  userEmail: varchar('user_email', { length: 191 }),
  userName: varchar('user_name', { length: 191 }),
  loginRole: varchar('login_role', { length: 64 }),
  accessRole: varchar('access_role', { length: 191 }),
  companyId: int('company_id'),
  page: varchar('page', { length: 191 }),
  method: varchar('method', { length: 16 }).notNull(),
  path: varchar('path', { length: 255 }).notNull(),
  action: varchar('action', { length: 191 }),
  details: longtext('details'),
  ip: varchar('ip', { length: 64 }),
  createdAt: epochMs('created_at').notNull(),
});

export const designationCategories = mysqlTable('designation_categories', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  department: varchar('department', { length: 191 }).notNull(),
  name: varchar('name', { length: 191 }).notNull(),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [uniqueIndex('idx_desig_cat_unique').on(t.companyId, t.department, t.name)]);

export const employeeLoans = mysqlTable('employee_loans', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  amount: double('amount').notNull(),
  reason: text('reason').notNull(),
  installment: double('installment').notNull(),
  startMonth: varchar('start_month', { length: 32 }).notNull(),
  disbursedOn: varchar('disbursed_on', { length: 32 }),
  notes: text('notes'),
  status: varchar('status', { length: 64 }).notNull().default('active'),
  createdBy: int('created_by'),
  createdByEmail: varchar('created_by_email', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at'),
  kind: varchar('kind', { length: 32 }).notNull().default('loan'),
  repayable: boolean('repayable').notNull().default(true),
});

export const employeePhotos = mysqlTable('employee_photos', {
  employeeId: int('employee_id').primaryKey().references(() => employees.id, { onDelete: 'cascade' }),
  data: longtext('data').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
});

export const employeeStatusHistory = mysqlTable('employee_status_history', {
  id: int('id').primaryKey().autoincrement(),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  status: varchar('status', { length: 64 }).notNull(),
  reason: text('reason'),
  lastWorkingDay: varchar('last_working_day', { length: 32 }),
  performanceRating: int('performance_rating'),
  performanceNotes: text('performance_notes'),
  changedBy: int('changed_by'),
  changedByEmail: varchar('changed_by_email', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
});

export const loanRepayments = mysqlTable('loan_repayments', {
  id: int('id').primaryKey().autoincrement(),
  loanId: int('loan_id').notNull().references(() => employeeLoans.id),
  employeeId: int('employee_id').notNull(),
  payrollMonth: varchar('payroll_month', { length: 32 }).notNull(),
  amount: double('amount').notNull(),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [uniqueIndex('idx_loan_repayments_unique').on(t.loanId, t.payrollMonth)]);

export const scheduledMeetings = mysqlTable('scheduled_meetings', {
  id: varchar('id', { length: 191 }).primaryKey(),
  topic: varchar('topic', { length: 255 }).notNull(),
  meetingCode: varchar('meeting_code', { length: 191 }).notNull(),
  hostName: varchar('host_name', { length: 191 }).notNull(),
  hostEmail: varchar('host_email', { length: 191 }),
  scheduledAt: epochMs('scheduled_at').notNull(),
  durationMinutes: int('duration_minutes').notNull().default(30),
  attendees: varchar('attendees', { length: 2048 }).notNull().default('[]'),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [uniqueIndex('idx_scheduled_meetings_code').on(t.meetingCode)]);

export const storedFiles = mysqlTable('stored_files', {
  key: varchar('key', { length: 255 }).primaryKey(),
  fileName: varchar('file_name', { length: 255 }).notNull(),
  mime: varchar('mime', { length: 191 }).notNull(),
  size: int('size').notNull(),
  chunks: int('chunks').notNull(),
  createdAt: epochMs('created_at').notNull(),
});

export const storedFileChunks = mysqlTable('stored_file_chunks', {
  key: varchar('key', { length: 255 }).notNull(),
  idx: int('idx').notNull(),
  data: longblob('data').notNull(),
}, (t) => [uniqueIndex('idx_stored_file_chunks_pk').on(t.key, t.idx)]);

export const performanceKpis = mysqlTable('performance_kpis', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  title: varchar('title', { length: 191 }).notNull(),
  description: text('description'),
  category: varchar('category', { length: 64 }).notNull().default('Delivery'),
  periodLabel: varchar('period_label', { length: 64 }).notNull(),
  targetValue: varchar('target_value', { length: 128 }),
  actualValue: varchar('actual_value', { length: 128 }),
  weight: int('weight').notNull().default(25),
  progress: int('progress').notNull().default(0),
  status: varchar('status', { length: 32 }).notNull().default('active'),
  dueDate: varchar('due_date', { length: 32 }),
  createdBy: varchar('created_by', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  index('idx_perf_kpis_company').on(t.companyId),
  index('idx_perf_kpis_emp_period').on(t.employeeId, t.periodLabel),
]);

export const performanceReviews = mysqlTable('performance_reviews', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  reviewerEmployeeId: int('reviewer_employee_id'),
  reviewerEmail: varchar('reviewer_email', { length: 191 }),
  reviewType: varchar('review_type', { length: 32 }).notNull().default('quarterly'),
  periodLabel: varchar('period_label', { length: 64 }).notNull(),
  reviewDate: varchar('review_date', { length: 32 }).notNull(),
  overallRating: int('overall_rating'),
  kpiScore: int('kpi_score'),
  attendanceScore: int('attendance_score'),
  strengths: text('strengths'),
  improvements: text('improvements'),
  managerFeedback: text('manager_feedback'),
  selfAssessment: text('self_assessment'),
  goalsNextPeriod: text('goals_next_period'),
  status: varchar('status', { length: 32 }).notNull().default('draft'),
  acknowledgedAt: epochMs('acknowledged_at'),
  createdBy: varchar('created_by', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  index('idx_perf_reviews_company_period').on(t.companyId, t.periodLabel),
  index('idx_perf_reviews_emp_date').on(t.employeeId, t.reviewDate),
]);

export const performanceFeedback = mysqlTable('performance_feedback', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  reviewId: int('review_id'),
  kind: varchar('kind', { length: 32 }).notNull().default('feedback'),
  rating: int('rating'),
  comment: text('comment').notNull(),
  visibility: varchar('visibility', { length: 32 }).notNull().default('shared'),
  authorName: varchar('author_name', { length: 191 }),
  authorEmail: varchar('author_email', { length: 191 }),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_perf_feedback_emp_created').on(t.employeeId, t.createdAt),
  index('idx_perf_feedback_company').on(t.companyId),
]);


// ---------- SaaS Plans, Subscriptions & Billing ----------

export const subscriptionPlans = mysqlTable('subscription_plans', {
  id: int('id').primaryKey().autoincrement(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 80 }).notNull(),
  description: text('description'),
  monthlyPrice: double('monthly_price').notNull().default(0),
  quarterlyPrice: double('quarterly_price').notNull().default(0),
  annualPrice: double('annual_price').notNull().default(0),
  extraEmployeePrice: double('extra_employee_price').notNull().default(0),
  currency: varchar('currency', { length: 10 }).notNull().default('USD'),
  maxEmployees: int('max_employees').notNull().default(0), // 0 = unlimited
  maxBranches: int('max_branches').notNull().default(0), // 0 = unlimited
  maxAdmins: int('max_admins').notNull().default(0), // 0 = unlimited
  maxDevices: int('max_devices').notNull().default(0), // 0 = unlimited
  featuresJson: text('features_json').notNull(), // JSON array of enabled PAGES/modules
  highlightsJson: text('highlights_json'), // JSON array of marketing bullet points
  isPopular: boolean('is_popular').notNull().default(false),
  ctaLabel: varchar('cta_label', { length: 60 }),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: int('sort_order').notNull().default(0),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
});

export const companySubscriptions = mysqlTable('company_subscriptions', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  planId: int('plan_id').notNull().references(() => subscriptionPlans.id),
  status: varchar('status', { length: 30 }).notNull().default('active'), // active | trial | past_due | suspended | cancelled | expired
  billingPeriod: varchar('billing_period', { length: 20 }).notNull().default('monthly'), // monthly | quarterly | annual
  price: int('price').notNull().default(0),
  currency: varchar('currency', { length: 10 }).notNull().default('PKR'),
  extraEmployees: int('extra_employees').notNull().default(0),
  startsAt: varchar('starts_at', { length: 32 }).notNull(),
  endsAt: varchar('ends_at', { length: 32 }).notNull(),
  autoRenew: boolean('auto_renew').notNull().default(true),
  expiryReminderSentFor: varchar('expiry_reminder_sent_for', { length: 32 }),
  notes: text('notes'),
  createdAt: epochMs('created_at').notNull(),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  index('idx_company_subs_company').on(t.companyId),
  index('idx_company_subs_status').on(t.status),
]);

export const subscriptionPayments = mysqlTable('subscription_payments', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  subscriptionId: int('subscription_id').notNull().references(() => companySubscriptions.id),
  planId: int('plan_id').notNull().references(() => subscriptionPlans.id),
  amount: int('amount').notNull().default(0),
  currency: varchar('currency', { length: 10 }).notNull().default('PKR'),
  status: varchar('status', { length: 20 }).notNull().default('paid'), // paid | pending | failed | refunded
  paymentMethod: varchar('payment_method', { length: 40 }).notNull().default('bank_transfer'),
  referenceNo: varchar('reference_no', { length: 100 }),
  paidAt: varchar('paid_at', { length: 32 }),
  periodStart: varchar('period_start', { length: 32 }),
  periodEnd: varchar('period_end', { length: 32 }),
  notes: text('notes'),
  recordedBy: int('recorded_by'),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_sub_payments_company').on(t.companyId),
  index('idx_sub_payments_sub').on(t.subscriptionId),
]);


export const companyBranches = mysqlTable('company_branches', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  name: varchar('name', { length: 120 }).notNull(),
  address: varchar('address', { length: 255 }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  uniqueIndex('uq_company_branch').on(t.companyId, t.name),
]);

export const employeeNotices = mysqlTable('employee_notices', {
  id: int('id').primaryKey().autoincrement(),
  companyId: int('company_id').notNull().references(() => companies.id),
  employeeId: int('employee_id').notNull().references(() => employees.id),
  noticeType: varchar('notice_type', { length: 32 }).notNull(), // appreciation | warning
  subject: varchar('subject', { length: 255 }).notNull(),
  message: text('message').notNull(),
  issuedByUserId: int('issued_by_user_id'),
  issuedByName: varchar('issued_by_name', { length: 191 }).notNull(),
  emailSent: boolean('email_sent').notNull().default(false),
  emailError: text('email_error'),
  notificationId: int('notification_id'),
  createdAt: epochMs('created_at').notNull(),
}, (t) => [
  index('idx_emp_notices_company_emp').on(t.companyId, t.employeeId, t.createdAt),
  index('idx_emp_notices_type').on(t.noticeType),
]);

export const companyNotificationSettings = mysqlTable('company_notification_settings', {
  companyId: int('company_id').primaryKey().references(() => companies.id),
  holidayRemindersEnabled: boolean('holiday_reminders_enabled').notNull().default(true),
  holidayDaysBefore: int('holiday_days_before').notNull().default(3),
  birthdayRemindersEnabled: boolean('birthday_reminders_enabled').notNull().default(true),
  birthdayDaysBefore: int('birthday_days_before').notNull().default(1),
  attendanceAlertsEnabled: boolean('attendance_alerts_enabled').notNull().default(true),
  documentExpiryEnabled: boolean('document_expiry_enabled').notNull().default(true),
  documentExpiryDaysBefore: int('document_expiry_days_before').notNull().default(14),
  leaveStatusEmailEnabled: boolean('leave_status_email_enabled').notNull().default(true),
  noticeEmailEnabled: boolean('notice_email_enabled').notNull().default(true),
  updatedAt: epochMs('updated_at').notNull(),
});
