import { NextResponse } from 'next/server';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import type { DbClient } from '@/db';
import {
  buildNotificationEmailHtml,
  dispatchNotification,
  getCompanyNotificationSettings,
  resolveEmployeeContact,
  type NotificationRuntime,
} from '@/app/lib/notifications/service';

export async function GET(request: Request) {
  const guard = await requireAuthD1(request);
  if (!guard.ok) return guard.response;

  const runtime = getRuntimeEnv() as unknown as { DB: DbClient };
  const db = runtime.DB;
  const user = guard.user;
  const url = new URL(request.url);
  const rawEmployeeId = url.searchParams.get('employeeId');
  const noticeType = url.searchParams.get('type');

  let targetEmployeeId: number | null = rawEmployeeId ? Number(rawEmployeeId) : null;
  if (rawEmployeeId && (!Number.isInteger(targetEmployeeId) || (targetEmployeeId as number) <= 0)) {
    return NextResponse.json({ error: 'Invalid employeeId' }, { status: 400 });
  }

  if (user.role === 'employee') {
    if (!user.employeeId) {
      return NextResponse.json({ notices: [] });
    }
    if (targetEmployeeId !== null && targetEmployeeId !== user.employeeId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    targetEmployeeId = user.employeeId;
  } else if (user.role !== 'super_admin' && user.role !== 'company_admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (user.role === 'company_admin') {
    if (!user.companyId) return NextResponse.json({ error: 'Company context required' }, { status: 400 });
    conditions.push('n.company_id = ?');
    params.push(user.companyId);
  }

  if (targetEmployeeId !== null) {
    conditions.push('n.employee_id = ?');
    params.push(targetEmployeeId);
  }

  if (noticeType === 'appreciation' || noticeType === 'warning') {
    conditions.push('n.notice_type = ?');
    params.push(noticeType);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { results } = await db
    .prepare(
      `SELECT n.id, n.company_id, n.employee_id, n.notice_type, n.subject, n.message,
              n.issued_by_user_id, n.issued_by_name, n.email_sent, n.email_error,
              n.notification_id, n.created_at,
              e.full_name AS employee_name, e.employee_code
         FROM employee_notices n
         JOIN employees e ON e.id = n.employee_id
         ${whereClause}
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT 200`,
    )
    .bind(...params)
    .all<Record<string, unknown>>();

  return NextResponse.json({
    notices: results.map(r => ({
      id: Number(r.id),
      companyId: Number(r.company_id),
      employeeId: Number(r.employee_id),
      employeeName: String(r.employee_name || ''),
      employeeCode: String(r.employee_code || ''),
      noticeType: String(r.notice_type) as 'appreciation' | 'warning',
      subject: String(r.subject || ''),
      message: String(r.message || ''),
      issuedByUserId: r.issued_by_user_id != null ? Number(r.issued_by_user_id) : null,
      issuedByName: String(r.issued_by_name || 'HR Administration'),
      emailSent: Boolean(Number(r.email_sent ?? 0)),
      emailError: r.email_error ? String(r.email_error) : null,
      notificationId: r.notification_id != null ? Number(r.notification_id) : null,
      createdAt: Number(r.created_at),
    })),
  });
}

export async function POST(request: Request) {
  const guard = await requireAuthD1(request);
  if (!guard.ok) return guard.response;

  const user = guard.user;
  if (user.role !== 'super_admin' && user.role !== 'company_admin') {
    return NextResponse.json({ error: 'Only Admin/HR users can issue employee notices' }, { status: 403 });
  }

  const runtime = getRuntimeEnv() as unknown as NotificationRuntime;
  const db = runtime.DB;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const employeeId = Number(body.employeeId);
  const noticeType = body.noticeType === 'appreciation' || body.noticeType === 'warning' ? body.noticeType : null;
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (!Number.isInteger(employeeId) || employeeId <= 0) {
    return NextResponse.json({ error: 'Valid employeeId is required' }, { status: 400 });
  }
  if (!noticeType) {
    return NextResponse.json({ error: 'noticeType must be appreciation or warning' }, { status: 400 });
  }
  if (!subject || subject.length > 255) {
    return NextResponse.json({ error: 'Subject is required (max 255 characters)' }, { status: 400 });
  }
  if (!message) {
    return NextResponse.json({ error: 'Message is required' }, { status: 400 });
  }

  const contact = await resolveEmployeeContact(db, employeeId);
  if (!contact) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }
  if (user.role === 'company_admin' && user.companyId !== contact.companyId) {
    return NextResponse.json({ error: 'Forbidden: employee belongs to another company' }, { status: 403 });
  }

  const settings = await getCompanyNotificationSettings(db, contact.companyId);
  const isAppreciation = noticeType === 'appreciation';
  const badge = isAppreciation ? 'Appreciation Notice' : 'Warning Notice';
  const accentColor = isAppreciation ? '#059669' : '#dc2626';
  const issuedByName = user.email || 'HR Administration';
  const notifTitle = `${badge}: ${subject}`;

  const dispatchRes = await dispatchNotification(runtime, {
    companyId: contact.companyId,
    userId: contact.userId,
    employeeId: contact.id,
    kind: isAppreciation ? 'appreciation_notice' : 'warning_notice',
    severity: isAppreciation ? 'success' : 'warning',
    title: notifTitle,
    body: message,
    actionPath: '/portal?tab=Notices',
    emailTo: contact.email,
    emailSubject: notifTitle,
    emailHtml: buildNotificationEmailHtml(
      notifTitle,
      `Dear ${contact.fullName},\n\n${message}\n\nIssued by: ${issuedByName}`,
      badge,
      accentColor,
    ),
    emailText: `Dear ${contact.fullName},\n\n${message}\n\nIssued by: ${issuedByName}`,
    sendEmail: settings.noticeEmailEnabled,
    metadata: { noticeType, issuedByName },
  });

  const now = Date.now();
  const insertRes = await db
    .prepare(
      `INSERT INTO employee_notices
        (company_id, employee_id, notice_type, subject, message,
         issued_by_user_id, issued_by_name, email_sent, email_error, notification_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      contact.companyId,
      contact.id,
      noticeType,
      subject,
      message,
      user.id,
      issuedByName,
      dispatchRes.emailSent ? 1 : 0,
      dispatchRes.emailError,
      dispatchRes.notificationId,
      now,
    )
    .run();

  return NextResponse.json({
    success: true,
    notice: {
      id: insertRes.meta.last_row_id,
      companyId: contact.companyId,
      employeeId: contact.id,
      employeeName: contact.fullName,
      noticeType,
      subject,
      message,
      issuedByUserId: user.id,
      issuedByName,
      emailSent: dispatchRes.emailSent,
      emailError: dispatchRes.emailError,
      notificationId: dispatchRes.notificationId,
      createdAt: now,
    },
  });
}
