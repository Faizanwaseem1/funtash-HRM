import type { DbClient } from '@/db';
import { sendCompanyEmail, type PlatformEmailEnv } from '@/app/lib/email/sender';

export type NotificationRuntime = PlatformEmailEnv & { DB: DbClient };

export interface CompanyNotificationSettings {
  companyId: number;
  holidayRemindersEnabled: boolean;
  holidayDaysBefore: number;
  birthdayRemindersEnabled: boolean;
  birthdayDaysBefore: number;
  attendanceAlertsEnabled: boolean;
  documentExpiryEnabled: boolean;
  documentExpiryDaysBefore: number;
  leaveStatusEmailEnabled: boolean;
  noticeEmailEnabled: boolean;
  updatedAt: number;
}

export interface DispatchNotificationInput {
  companyId: number;
  userId?: string | number | null;
  employeeId?: number | null;
  kind: string;
  severity?: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  body: string;
  actionPath?: string | null;
  emailTo?: string | null;
  emailSubject?: string;
  emailHtml?: string;
  emailText?: string;
  sendEmail?: boolean;
  dedupKey?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface DispatchResult {
  notificationId: number | null;
  skipped: boolean;
  emailSent: boolean;
  emailError: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildNotificationEmailHtml(
  title: string,
  body: string,
  badge?: string,
  accentColor = '#2563eb',
): string {
  const safeTitle = escapeHtml(title);
  const safeBody = escapeHtml(body).replace(/\r?\n/g, '<br/>');
  const badgeHtml = badge
    ? `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${accentColor}15;color:${accentColor};font-size:12px;font-weight:700;margin-bottom:12px;">${escapeHtml(badge)}</span>`
    : '';
  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="height:4px;background:${accentColor};"></div>
    <div style="padding:24px 28px;">
      ${badgeHtml}
      <h2 style="margin:0 0 12px 0;font-size:18px;line-height:1.35;color:#0f172a;">${safeTitle}</h2>
      <div style="font-size:14px;line-height:1.65;color:#334155;">${safeBody}</div>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:22px 0 14px 0;"/>
      <p style="margin:0;font-size:12px;color:#64748b;">Sent by your HRM Notification Center. Please log in to the HRM portal for details.</p>
    </div>
  </div>
</body>
</html>`;
}

export async function getCompanyNotificationSettings(
  db: DbClient,
  companyId: number,
): Promise<CompanyNotificationSettings> {
  const row = await db
    .prepare(
      `SELECT company_id, holiday_reminders_enabled, holiday_days_before,
              birthday_reminders_enabled, birthday_days_before,
              attendance_alerts_enabled, document_expiry_enabled,
              document_expiry_days_before, leave_status_email_enabled,
              notice_email_enabled, updated_at
         FROM company_notification_settings
        WHERE company_id = ? LIMIT 1`,
    )
    .bind(companyId)
    .first<Record<string, unknown>>()
    .catch(() => null);

  if (!row) {
    return {
      companyId,
      holidayRemindersEnabled: true,
      holidayDaysBefore: 3,
      birthdayRemindersEnabled: true,
      birthdayDaysBefore: 1,
      attendanceAlertsEnabled: true,
      documentExpiryEnabled: true,
      documentExpiryDaysBefore: 14,
      leaveStatusEmailEnabled: true,
      noticeEmailEnabled: true,
      updatedAt: 0,
    };
  }

  return {
    companyId,
    holidayRemindersEnabled: Boolean(Number(row.holiday_reminders_enabled ?? 1)),
    holidayDaysBefore: Math.max(0, Math.min(30, Number(row.holiday_days_before ?? 3))),
    birthdayRemindersEnabled: Boolean(Number(row.birthday_reminders_enabled ?? 1)),
    birthdayDaysBefore: Math.max(0, Math.min(14, Number(row.birthday_days_before ?? 1))),
    attendanceAlertsEnabled: Boolean(Number(row.attendance_alerts_enabled ?? 1)),
    documentExpiryEnabled: Boolean(Number(row.document_expiry_enabled ?? 1)),
    documentExpiryDaysBefore: Math.max(1, Math.min(90, Number(row.document_expiry_days_before ?? 14))),
    leaveStatusEmailEnabled: Boolean(Number(row.leave_status_email_enabled ?? 1)),
    noticeEmailEnabled: Boolean(Number(row.notice_email_enabled ?? 1)),
    updatedAt: Number(row.updated_at ?? 0),
  };
}

export async function upsertCompanyNotificationSettings(
  db: DbClient,
  companyId: number,
  patch: Partial<Omit<CompanyNotificationSettings, 'companyId' | 'updatedAt'>>,
): Promise<CompanyNotificationSettings> {
  const current = await getCompanyNotificationSettings(db, companyId);
  const next: CompanyNotificationSettings = {
    companyId,
    holidayRemindersEnabled: patch.holidayRemindersEnabled ?? current.holidayRemindersEnabled,
    holidayDaysBefore: Math.max(0, Math.min(30, Number(patch.holidayDaysBefore ?? current.holidayDaysBefore))),
    birthdayRemindersEnabled: patch.birthdayRemindersEnabled ?? current.birthdayRemindersEnabled,
    birthdayDaysBefore: Math.max(0, Math.min(14, Number(patch.birthdayDaysBefore ?? current.birthdayDaysBefore))),
    attendanceAlertsEnabled: patch.attendanceAlertsEnabled ?? current.attendanceAlertsEnabled,
    documentExpiryEnabled: patch.documentExpiryEnabled ?? current.documentExpiryEnabled,
    documentExpiryDaysBefore: Math.max(1, Math.min(90, Number(patch.documentExpiryDaysBefore ?? current.documentExpiryDaysBefore))),
    leaveStatusEmailEnabled: patch.leaveStatusEmailEnabled ?? current.leaveStatusEmailEnabled,
    noticeEmailEnabled: patch.noticeEmailEnabled ?? current.noticeEmailEnabled,
    updatedAt: Date.now(),
  };

  await db
    .prepare(
      `INSERT INTO company_notification_settings
        (company_id, holiday_reminders_enabled, holiday_days_before,
         birthday_reminders_enabled, birthday_days_before,
         attendance_alerts_enabled, document_expiry_enabled,
         document_expiry_days_before, leave_status_email_enabled,
         notice_email_enabled, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         holiday_reminders_enabled = VALUES(holiday_reminders_enabled),
         holiday_days_before = VALUES(holiday_days_before),
         birthday_reminders_enabled = VALUES(birthday_reminders_enabled),
         birthday_days_before = VALUES(birthday_days_before),
         attendance_alerts_enabled = VALUES(attendance_alerts_enabled),
         document_expiry_enabled = VALUES(document_expiry_enabled),
         document_expiry_days_before = VALUES(document_expiry_days_before),
         leave_status_email_enabled = VALUES(leave_status_email_enabled),
         notice_email_enabled = VALUES(notice_email_enabled),
         updated_at = VALUES(updated_at)`,
    )
    .bind(
      companyId,
      next.holidayRemindersEnabled ? 1 : 0,
      next.holidayDaysBefore,
      next.birthdayRemindersEnabled ? 1 : 0,
      next.birthdayDaysBefore,
      next.attendanceAlertsEnabled ? 1 : 0,
      next.documentExpiryEnabled ? 1 : 0,
      next.documentExpiryDaysBefore,
      next.leaveStatusEmailEnabled ? 1 : 0,
      next.noticeEmailEnabled ? 1 : 0,
      next.updatedAt,
    )
    .run();

  return next;
}

export async function resolveEmployeeContact(
  db: DbClient,
  employeeId: number,
): Promise<{
  id: number;
  companyId: number;
  fullName: string;
  email: string | null;
  userId: string;
} | null> {
  const row = await db
    .prepare(
      `SELECT e.id, e.company_id, e.full_name, e.working_email, e.business_email, e.personal_email,
              u.id AS user_id, u.email AS user_email
         FROM employees e
         LEFT JOIN users u ON u.employee_id = e.id AND u.is_active = 1
        WHERE e.id = ?
        LIMIT 1`,
    )
    .bind(employeeId)
    .first<Record<string, unknown>>();

  if (!row) return null;
  const email =
    (typeof row.working_email === 'string' && row.working_email.trim()) ||
    (typeof row.business_email === 'string' && row.business_email.trim()) ||
    (typeof row.personal_email === 'string' && row.personal_email.trim()) ||
    (typeof row.user_email === 'string' && row.user_email.trim()) ||
    null;

  return {
    id: Number(row.id),
    companyId: Number(row.company_id),
    fullName: String(row.full_name || 'Employee'),
    email,
    userId: row.user_id != null ? String(row.user_id) : `emp:${row.id}`,
  };
}

export async function dispatchNotification(
  env: NotificationRuntime,
  input: DispatchNotificationInput,
): Promise<DispatchResult> {
  const db = env.DB;
  const now = Date.now();

  if (input.dedupKey) {
    const existing = await db
      .prepare('SELECT id FROM notifications WHERE dedup_key = ? LIMIT 1')
      .bind(input.dedupKey)
      .first<{ id: number }>()
      .catch(() => null);
    if (existing?.id) {
      return { notificationId: null, skipped: true, emailSent: false, emailError: null };
    }
  }

  let inappEnabled = true;
  let emailEnabled = true;
  if (input.employeeId) {
    const prefs = await db
      .prepare(
        `SELECT inapp_enabled, email_enabled, warnings_email_enabled, announcements_email_enabled
           FROM notification_preferences
          WHERE employee_id = ? LIMIT 1`,
      )
      .bind(input.employeeId)
      .first<Record<string, unknown>>()
      .catch(() => null);
    if (prefs) {
      inappEnabled = Boolean(Number(prefs.inapp_enabled ?? 1));
      emailEnabled = Boolean(Number(prefs.email_enabled ?? 1));
      if (input.kind === 'warning_notice' && !Boolean(Number(prefs.warnings_email_enabled ?? 1))) {
        emailEnabled = false;
      }
      if (input.kind === 'announcement' && !Boolean(Number(prefs.announcements_email_enabled ?? 1))) {
        emailEnabled = false;
      }
    }
  }

  let notificationId: number | null = null;
  if (inappEnabled) {
    const userIdStr = input.userId != null && String(input.userId).trim()
      ? String(input.userId).trim()
      : input.employeeId
        ? `emp:${input.employeeId}`
        : 'system';

    const res = await db
      .prepare(
        `INSERT IGNORE INTO notifications
          (company_id, user_id, employee_id, kind, severity, title, body, action_path,
           scheduled_for, email_to, sent_at, dedup_key, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        input.companyId,
        userIdStr,
        input.employeeId ?? null,
        input.kind,
        input.severity || 'info',
        input.title.slice(0, 255),
        input.body,
        input.actionPath ?? null,
        now,
        input.emailTo ?? null,
        now,
        input.dedupKey ?? null,
        input.metadata ? JSON.stringify(input.metadata) : null,
      )
      .run();

    if (res.meta.changes === 0 && input.dedupKey) {
      return { notificationId: null, skipped: true, emailSent: false, emailError: null };
    }
    notificationId = res.meta.last_row_id || null;
  }

  let emailSent = false;
  let emailError: string | null = null;
  const recipient = input.emailTo?.trim() || '';

  if (input.sendEmail && emailEnabled && recipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    const subject = input.emailSubject || input.title;
    const text = input.emailText || input.body;
    const html = input.emailHtml || buildNotificationEmailHtml(input.title, input.body);
    try {
      const outcome = await sendCompanyEmail(env, input.companyId, {
        to: [recipient],
        subject,
        html,
        text,
      });
      emailSent = outcome.accepted > 0;
      if (!emailSent) {
        emailError = outcome.results.find(r => !r.ok)?.error || outcome.message || 'Email delivery failed';
      }
    } catch (err) {
      emailError = err instanceof Error ? err.message : 'Email delivery error';
    }

    if (input.employeeId) {
      await db
        .prepare(
          `INSERT INTO notification_log
            (notification_id, employee_id, channel, recipient, status, error_message, attempted_at, delivered_at)
           VALUES (?, ?, 'email', ?, ?, ?, ?, ?)`,
        )
        .bind(
          notificationId,
          input.employeeId,
          recipient,
          emailSent ? 'sent' : 'failed',
          emailError,
          now,
          emailSent ? now : null,
        )
        .run()
        .catch(() => {});
    }
  }

  return { notificationId, skipped: false, emailSent, emailError };
}

const DEFAULT_TIMEZONE = 'Asia/Karachi';

export function localDateOffset(
  daysOffset: number,
  timeZone = DEFAULT_TIMEZONE,
  baseDate = new Date(),
): string {
  const todayLocal = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(baseDate);
  const [y, m, d] = todayLocal.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysOffset));
  return dt.toISOString().slice(0, 10);
}

export interface AutomationRunSummary {
  companyId: number;
  holidayNotifications: number;
  birthdayNotifications: number;
  attendanceNotifications: number;
  documentExpiryNotifications: number;
  pendingApprovalNotifications: number;
  emailsSent: number;
  skippedDuplicates: number;
}

export async function getCompanyRecipients(
  db: DbClient,
  companyId: number,
): Promise<Array<{ userId: string; employeeId: number | null; email: string | null }>> {
  const { results: activeEmps } = await db
    .prepare(
      `SELECT e.id, e.working_email, e.business_email, e.personal_email,
              u.id AS user_id, u.email AS user_email
         FROM employees e
         LEFT JOIN users u ON u.employee_id = e.id AND u.is_active = 1
        WHERE e.company_id = ? AND LOWER(COALESCE(e.status, 'active')) = 'active'`,
    )
    .bind(companyId)
    .all<Record<string, unknown>>();

  const { results: admins } = await db
    .prepare(
      `SELECT id, email, employee_id
         FROM users
        WHERE company_id = ? AND role IN ('company_admin', 'hr') AND is_active = 1`,
    )
    .bind(companyId)
    .all<{ id: number; email: string; employee_id: number | null }>()
    .catch(() => ({ results: [] }));

  const seenUserIds = new Set<string>();
  const recipients: Array<{ userId: string; employeeId: number | null; email: string | null }> = [];
  for (const r of activeEmps) {
    const userId = r.user_id != null ? String(r.user_id) : `emp:${r.id}`;
    const email =
      (typeof r.working_email === 'string' && r.working_email.trim()) ||
      (typeof r.business_email === 'string' && r.business_email.trim()) ||
      (typeof r.personal_email === 'string' && r.personal_email.trim()) ||
      (typeof r.user_email === 'string' && r.user_email.trim()) ||
      null;
    seenUserIds.add(userId);
    recipients.push({ userId, employeeId: Number(r.id), email });
  }
  for (const admin of admins) {
    const uid = String(admin.id);
    if (seenUserIds.has(uid)) continue;
    seenUserIds.add(uid);
    recipients.push({
      userId: uid,
      employeeId: admin.employee_id != null ? Number(admin.employee_id) : null,
      email: typeof admin.email === 'string' && admin.email.trim() ? admin.email.trim() : null,
    });
  }
  return recipients;
}

export async function dispatchHolidayNotificationsForCompany(
  env: NotificationRuntime,
  companyId: number,
  holiday: { id: number; name: string; startsOn: string; endsOn: string; isPaid: boolean },
  recipients?: Array<{ userId: string; employeeId: number | null; email: string | null }>,
): Promise<{ sent: number; emailsSent: number; skippedDuplicates: number }> {
  const list = recipients ?? (await getCompanyRecipients(env.DB, companyId));
  if (list.length === 0) return { sent: 0, emailsSent: 0, skippedDuplicates: 0 };

  const dateLabel = holiday.startsOn === holiday.endsOn
    ? holiday.startsOn
    : `${holiday.startsOn} to ${holiday.endsOn}`;
  const title = `Upcoming Holiday Tomorrow: ${holiday.name}`;
  const body = `Reminder: ${holiday.name} is tomorrow (${dateLabel})${holiday.isPaid ? ' (Paid Holiday)' : ''}.`;

  let sent = 0;
  let emailsSent = 0;
  let skippedDuplicates = 0;

  for (const recipient of list) {
    const res = await dispatchNotification(env, {
      companyId,
      userId: recipient.userId,
      employeeId: recipient.employeeId,
      kind: 'holiday_reminder',
      severity: 'info',
      title,
      body,
      actionPath: recipient.employeeId ? '/portal' : '/leave',
      emailTo: recipient.email,
      emailSubject: title,
      emailHtml: buildNotificationEmailHtml(title, body, 'Upcoming Holiday', '#0284c7'),
      sendEmail: true,
      dedupKey: `holiday:${companyId}:${holiday.id}:user:${recipient.userId}:${holiday.startsOn}`,
    });
    if (res.skipped) skippedDuplicates += 1;
    else sent += 1;
    if (res.emailSent) emailsSent += 1;
  }

  return { sent, emailsSent, skippedDuplicates };
}

/**
 * Immediately dispatches holiday notifications if the created/updated holiday
 * starts tomorrow (exactly 1 day from today in Asia/Karachi). Future holidays
 * (> 1 day away) are left for the scheduled 1-day-before job.
 */
export async function notifyHolidayIfTomorrow(
  env: NotificationRuntime,
  holiday: {
    id: number;
    companyId: number | null;
    name: string;
    startsOn: string;
    endsOn: string;
    isPaid: boolean;
  },
): Promise<{ triggered: boolean; sent: number; emailsSent: number; skippedDuplicates: number }> {
  const tomorrowStr = localDateOffset(1);
  if (holiday.startsOn !== tomorrowStr) {
    return { triggered: false, sent: 0, emailsSent: 0, skippedDuplicates: 0 };
  }

  const companyIds: number[] = [];
  if (holiday.companyId != null) {
    companyIds.push(holiday.companyId);
  } else {
    const { results } = await env.DB
      .prepare(`SELECT id FROM companies WHERE LOWER(COALESCE(status, 'active')) = 'active'`)
      .all<{ id: number }>();
    for (const row of results) companyIds.push(Number(row.id));
  }

  let sent = 0;
  let emailsSent = 0;
  let skippedDuplicates = 0;

  for (const cid of companyIds) {
    const settings = await getCompanyNotificationSettings(env.DB, cid);
    if (!settings.holidayRemindersEnabled) continue;
    const res = await dispatchHolidayNotificationsForCompany(env, cid, {
      id: holiday.id,
      name: holiday.name,
      startsOn: holiday.startsOn,
      endsOn: holiday.endsOn,
      isPaid: holiday.isPaid,
    });
    sent += res.sent;
    emailsSent += res.emailsSent;
    skippedDuplicates += res.skippedDuplicates;
  }

  return { triggered: true, sent, emailsSent, skippedDuplicates };
}

export async function runCompanyAutomatedNotifications(
  env: NotificationRuntime,
  companyId: number,
): Promise<AutomationRunSummary> {
  const db = env.DB;
  const settings = await getCompanyNotificationSettings(db, companyId);
  const todayStr = localDateOffset(0);
  const tomorrowStr = localDateOffset(1);

  const summary: AutomationRunSummary = {
    companyId,
    holidayNotifications: 0,
    birthdayNotifications: 0,
    attendanceNotifications: 0,
    documentExpiryNotifications: 0,
    pendingApprovalNotifications: 0,
    emailsSent: 0,
    skippedDuplicates: 0,
  };

  const { results: activeEmps } = await db
    .prepare(
      `SELECT e.id, e.full_name, e.date_of_birth, e.probation_end_date,
              e.working_email, e.business_email, e.personal_email,
              u.id AS user_id, u.email AS user_email
         FROM employees e
         LEFT JOIN users u ON u.employee_id = e.id AND u.is_active = 1
        WHERE e.company_id = ? AND LOWER(COALESCE(e.status, 'active')) = 'active'`,
    )
    .bind(companyId)
    .all<Record<string, unknown>>();

  const empList = activeEmps.map(r => ({
    id: Number(r.id),
    fullName: String(r.full_name || 'Employee'),
    dob: typeof r.date_of_birth === 'string' ? r.date_of_birth.trim() : '',
    probationEndDate: typeof r.probation_end_date === 'string' ? r.probation_end_date.trim() : '',
    email:
      (typeof r.working_email === 'string' && r.working_email.trim()) ||
      (typeof r.business_email === 'string' && r.business_email.trim()) ||
      (typeof r.personal_email === 'string' && r.personal_email.trim()) ||
      (typeof r.user_email === 'string' && r.user_email.trim()) ||
      null,
    userId: r.user_id != null ? String(r.user_id) : `emp:${r.id}`,
  }));

  const { results: admins } = await db
    .prepare(
      `SELECT id, email, employee_id
         FROM users
        WHERE company_id = ? AND role IN ('company_admin', 'hr') AND is_active = 1`,
    )
    .bind(companyId)
    .all<{ id: number; email: string; employee_id: number | null }>()
    .catch(() => ({ results: [] }));

  // Combined deduplicated recipient list: active employees + Company Admin/HR users
  const seenUserIds = new Set<string>();
  const companyRecipients: Array<{ userId: string; employeeId: number | null; email: string | null }> = [];
  for (const emp of empList) {
    seenUserIds.add(emp.userId);
    companyRecipients.push({ userId: emp.userId, employeeId: emp.id, email: emp.email });
  }
  for (const admin of admins) {
    const uid = String(admin.id);
    if (seenUserIds.has(uid)) continue;
    seenUserIds.add(uid);
    companyRecipients.push({
      userId: uid,
      employeeId: admin.employee_id != null ? Number(admin.employee_id) : null,
      email: typeof admin.email === 'string' && admin.email.trim() ? admin.email.trim() : null,
    });
  }

  // 1. Upcoming Company & Public Holidays (exactly 1 day before: starts_on = tomorrowStr)
  if (settings.holidayRemindersEnabled && companyRecipients.length > 0) {
    const { results: upcomingHolidays } = await db
      .prepare(
        `SELECT id, name, starts_on, ends_on, is_paid
           FROM holidays
          WHERE (company_id = ? OR company_id IS NULL)
            AND starts_on = ?`,
      )
      .bind(companyId, tomorrowStr)
      .all<Record<string, unknown>>();

    for (const h of upcomingHolidays) {
      const hRes = await dispatchHolidayNotificationsForCompany(
        env,
        companyId,
        {
          id: Number(h.id),
          name: String(h.name || 'Company Holiday'),
          startsOn: String(h.starts_on),
          endsOn: String(h.ends_on || h.starts_on),
          isPaid: Boolean(Number(h.is_paid ?? 1)),
        },
        companyRecipients,
      );
      summary.holidayNotifications += hRes.sent;
      summary.emailsSent += hRes.emailsSent;
      summary.skippedDuplicates += hRes.skippedDuplicates;
    }
  }

  // 2. Upcoming Employee Birthdays (exactly 1 day before: generic company-wide greeting to employees + Admin/HR)
  if (settings.birthdayRemindersEnabled && companyRecipients.length > 0 && empList.length > 0) {
    const tomorrowMmDd = tomorrowStr.slice(5);
    const hasBirthdayTomorrow = empList.some(
      emp => /^\d{4}-\d{2}-\d{2}$/.test(emp.dob) && emp.dob.slice(5) === tomorrowMmDd,
    );

    if (hasBirthdayTomorrow) {
      const title = 'Upcoming Team Birthday Celebration';
      const body = `Warmest birthday wishes to our team members celebrating tomorrow (${tomorrowStr}). Wishing everyone a wonderful year ahead!`;

      for (const recipient of companyRecipients) {
        const res = await dispatchNotification(env, {
          companyId,
          userId: recipient.userId,
          employeeId: recipient.employeeId,
          kind: 'birthday_greeting',
          severity: 'success',
          title,
          body,
          actionPath: recipient.employeeId ? '/portal' : '/',
          emailTo: recipient.email,
          emailSubject: title,
          emailHtml: buildNotificationEmailHtml(title, body, 'Birthday Wishes', '#7c3aed'),
          sendEmail: true,
          dedupKey: `birthday_company:${companyId}:user:${recipient.userId}:${tomorrowStr}`,
        });
        if (res.skipped) summary.skippedDuplicates += 1;
        else summary.birthdayNotifications += 1;
        if (res.emailSent) summary.emailsSent += 1;
      }
    }
  }

  // 3. Attendance Irregularities & Missed Punches (yesterday)
  if (settings.attendanceAlertsEnabled && empList.length > 0) {
    const yesterday = localDateOffset(-1);
    const { results: irregRows } = await db
      .prepare(
        `SELECT a.employee_id, a.work_date, a.start_at, a.end_at, a.late_minutes, a.status
           FROM attendance a
           JOIN employees e ON e.id = a.employee_id
          WHERE e.company_id = ?
            AND a.work_date = ?
            AND (
              (a.start_at IS NOT NULL AND a.end_at IS NULL)
              OR LOWER(COALESCE(a.status, '')) = 'absent'
              OR COALESCE(a.late_minutes, 0) >= 30
            )`,
      )
      .bind(companyId, yesterday)
      .all<Record<string, unknown>>()
      .catch(() => ({ results: [] }));

    const empMap = new Map(empList.map(e => [e.id, e]));
    for (const r of irregRows) {
      const emp = empMap.get(Number(r.employee_id));
      if (!emp) continue;
      const missedOut = r.start_at != null && r.end_at == null;
      const lateMins = Number(r.late_minutes ?? 0);
      const workDate = String(r.work_date);
      const title = missedOut
        ? `Missed Punch Alert (${workDate})`
        : lateMins >= 30
          ? `Late Arrival Notice (${workDate})`
          : `Attendance Irregularity (${workDate})`;
      const body = missedOut
        ? `Your check-out punch for ${workDate} was not recorded. Please submit an attendance correction if needed.`
        : lateMins >= 30
          ? `You were recorded ${lateMins} minutes late on ${workDate}. Please review your attendance log.`
          : `Your attendance on ${workDate} was marked as ${String(r.status || 'irregular')}.`;

      const res = await dispatchNotification(env, {
        companyId,
        userId: emp.userId,
        employeeId: emp.id,
        kind: 'attendance_irregularity',
        severity: 'warning',
        title,
        body,
        actionPath: '/portal',
        emailTo: emp.email,
        emailSubject: title,
        emailHtml: buildNotificationEmailHtml(title, body, 'Attendance Alert', '#d97706'),
        sendEmail: true,
        dedupKey: `att_irreg:${companyId}:${emp.id}:${workDate}`,
      });
      if (res.skipped) summary.skippedDuplicates += 1;
      else summary.attendanceNotifications += 1;
      if (res.emailSent) summary.emailsSent += 1;
    }
  }

  // 4. Document & Probation Expiry Reminders
  if (settings.documentExpiryEnabled) {
    const maxDocDate = localDateOffset(settings.documentExpiryDaysBefore);
    const { results: expiringDocs } = await db
      .prepare(
        `SELECT d.id, d.employee_id, d.kind, d.file_name, d.expires_on
           FROM employee_documents d
           JOIN employees e ON e.id = d.employee_id
          WHERE e.company_id = ?
            AND d.expires_on IS NOT NULL
            AND d.expires_on >= ?
            AND d.expires_on <= ?`,
      )
      .bind(companyId, todayStr, maxDocDate)
      .all<Record<string, unknown>>()
      .catch(() => ({ results: [] }));

    const empMap = new Map(empList.map(e => [e.id, e]));
    for (const doc of expiringDocs) {
      const emp = empMap.get(Number(doc.employee_id));
      if (!emp) continue;
      const docId = Number(doc.id);
      const expiresOn = String(doc.expires_on);
      const label = String(doc.file_name || doc.kind || 'Document');
      const title = `Document Expiring Soon: ${label}`;
      const body = `Your document "${label}" is scheduled to expire on ${expiresOn}. Please upload an updated copy in your portal.`;

      const res = await dispatchNotification(env, {
        companyId,
        userId: emp.userId,
        employeeId: emp.id,
        kind: 'document_expiry',
        severity: 'warning',
        title,
        body,
        actionPath: '/portal',
        emailTo: emp.email,
        emailSubject: title,
        emailHtml: buildNotificationEmailHtml(title, body, 'Document Expiry', '#d97706'),
        sendEmail: true,
        dedupKey: `doc_expiry:${companyId}:${docId}:${expiresOn}`,
      });
      if (res.skipped) summary.skippedDuplicates += 1;
      else summary.documentExpiryNotifications += 1;
      if (res.emailSent) summary.emailsSent += 1;
    }

    // Notify Company Admins about pending leave requests & expiring probations
    for (const emp of empList) {
      if (!emp.probationEndDate || emp.probationEndDate < todayStr || emp.probationEndDate > maxDocDate) continue;
      for (const admin of admins) {
        const title = `Probation Ending Soon: ${emp.fullName}`;
        const body = `${emp.fullName}'s probation period ends on ${emp.probationEndDate}. Please review confirmation status.`;
        const res = await dispatchNotification(env, {
          companyId,
          userId: String(admin.id),
          employeeId: null,
          kind: 'probation_expiry',
          severity: 'info',
          title,
          body,
          actionPath: '/employees',
          emailTo: admin.email,
          emailSubject: title,
          emailHtml: buildNotificationEmailHtml(title, body, 'Probation Review', '#2563eb'),
          sendEmail: false,
          dedupKey: `probation:${companyId}:${emp.id}:admin:${admin.id}:${emp.probationEndDate}`,
        });
        if (res.skipped) summary.skippedDuplicates += 1;
        else summary.documentExpiryNotifications += 1;
      }
    }

    const pendingLeaves = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM leave_requests WHERE company_id = ? AND status = 'pending'`)
      .bind(companyId)
      .first<{ cnt: number }>()
      .catch(() => ({ cnt: 0 }));

    if ((pendingLeaves?.cnt ?? 0) > 0) {
      for (const admin of admins) {
        const title = `Pending Leave Approvals (${pendingLeaves?.cnt})`;
        const body = `You have ${pendingLeaves?.cnt} pending leave request(s) awaiting review.`;
        const res = await dispatchNotification(env, {
          companyId,
          userId: String(admin.id),
          employeeId: null,
          kind: 'pending_approvals',
          severity: 'info',
          title,
          body,
          actionPath: '/leave',
          emailTo: admin.email,
          sendEmail: false,
          dedupKey: `pending_leaves:${companyId}:admin:${admin.id}:${todayStr}`,
        });
        if (res.skipped) summary.skippedDuplicates += 1;
        else summary.pendingApprovalNotifications += 1;
      }
    }
  }

  return summary;
}

const dailyAutoTriggerCache = new Map<string, string>();

/**
 * Automatically runs daily company notifications once per company per UTC day
 * when users access the portal/notifications, without blocking or duplicating.
 */
export async function ensureCompanyNotificationsTriggered(
  env: NotificationRuntime,
  companyId: number,
): Promise<void> {
  if (!Number.isInteger(companyId) || companyId <= 0) return;
  const todayStr = localDateOffset(0);
  const cacheKey = `${companyId}`;
  if (dailyAutoTriggerCache.get(cacheKey) === todayStr) return;

  const settingKey = `notif_auto_last_run:${companyId}`;
  try {
    const existing = await env.DB
      .prepare('SELECT value FROM app_settings WHERE `key` = ? LIMIT 1')
      .bind(settingKey)
      .first<{ value: string }>()
      .catch(() => null);
    if (existing?.value === todayStr) {
      dailyAutoTriggerCache.set(cacheKey, todayStr);
      return;
    }
    dailyAutoTriggerCache.set(cacheKey, todayStr);
    await env.DB
      .prepare('INSERT INTO app_settings (`key`, `value`) VALUES (?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)')
      .bind(settingKey, todayStr)
      .run()
      .catch(() => {});
    await runCompanyAutomatedNotifications(env, companyId);
  } catch {
    // Non-fatal background check
  }
}
