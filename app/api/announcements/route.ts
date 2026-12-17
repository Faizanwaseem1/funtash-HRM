import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import type { AuthUser } from '@/app/lib/auth/guard';
import { sendCompanyEmail, type PlatformEmailEnv } from '@/app/lib/email/sender';

/**
 * Announcements (company-scoped).
 *
 * Who sees what:
 *   super_admin    → every announcement
 *   company_admin  → "All companies" notices + their own company's notices
 *   everyone else  → "All companies" notices + their company's notices + notices addressed to them by name
 *
 * Targets (target_type):
 *   all_companies → every active employee of every company (super admin only)
 *   company       → every active employee of one company
 *   employees     → selected active employees of one company (rows in announcement_recipients, migration 0020)
 *
 * Email goes out through each company's own sender (Daily Reports → Sender settings) and every recipient is
 * logged in notification_log (sent / failed / skipped + error). WhatsApp has no API here: the browser opens
 * WhatsApp with the text ready and the person picks the chat or group; we only record that it was shared.
 *
 * GET    /api/announcements                               list (scoped)
 * GET    /api/announcements?view=recipients&companyId=1   active employees an admin can target
 * GET    /api/announcements?view=deliveries&id=12         email delivery log for one announcement
 * POST   /api/announcements                               publish (+ optional email)
 * PATCH  /api/announcements  { id, isPinned }             pin / unpin
 *        { id, action: 'edit', title, body, category, isPinned }
 *        { id, action: 'send_email' }                     (re)send the email to the stored target
 *        { id, action: 'whatsapp_shared' }                record a WhatsApp share
 * DELETE /api/announcements?id=12
 */

const runtime = getRuntimeEnv() as unknown as PlatformEmailEnv & { DB: DbClient };

const CATEGORIES = ['Office Closure', 'Birthday', 'Salary Increment', 'Policy', 'General', 'Other'];
const ADMIN_ROLES = ['super_admin', 'company_admin'];

type Row = Record<string, any>;
type Recipient = { id: number; name: string; code: string; companyId: number; company: string; email: string | null };

const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
const bad = (error: string, status = 400) => json({ error }, status);

function isAdmin(user: AuthUser) {
  return ADMIN_ROLES.includes(user.role);
}

function numId(v: unknown): number {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** The company of the logged-in person (from the user, else from their employee record). */
async function userCompanyId(user: AuthUser): Promise<number | null> {
  if (user.companyId) return Number(user.companyId);
  if (user.employeeId) {
    const r = await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?').bind(user.employeeId).first<{ company_id: number }>();
    if (r?.company_id) return Number(r.company_id);
  }
  return null;
}

async function publisherName(user: AuthUser): Promise<string> {
  if (user.employeeId) {
    const r = await runtime.DB.prepare('SELECT full_name FROM employees WHERE id = ?').bind(user.employeeId).first<{ full_name: string }>();
    if (r?.full_name) return String(r.full_name);
  }
  return user.email || 'HR Administration';
}

function parseIds(raw: unknown): number[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(arr) ? [...new Set(arr.map(Number).filter(n => Number.isFinite(n) && n > 0))] : [];
  } catch {
    return [];
  }
}

function parseChannels(raw: unknown): string[] {
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (Array.isArray(arr)) return arr.map(String).filter(c => c !== 'Teams');
  } catch {
    /* old comma format */
  }
  return String(raw || 'HRM').split(',').map(s => s.trim()).filter(c => c && c !== 'Teams');
}

function toMs(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e11 ? n : n * 1000; // older rows were stored in seconds
}

function fmtDateTime(ms: number | null) {
  if (!ms) return 'Recent';
  return new Date(ms).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi',
  });
}

/** Can this admin change / delete / send this announcement? */
function canManage(user: AuthUser, myCompany: number | null, row: Row) {
  if (user.role === 'super_admin') return true;
  if (user.role === 'company_admin') return row.target_type !== 'all_companies' && myCompany != null && Number(row.company_id) === myCompany;
  return false;
}

function shape(row: Row, user: AuthUser, myCompany: number | null) {
  const ids = parseIds(row.target_ids);
  const published = toMs(row.published_at);
  return {
    id: `ANN-${String(row.id).padStart(3, '0')}`,
    dbId: Number(row.id),
    category: row.category || 'General',
    title: row.title,
    body: row.body,
    audience: row.audience || 'All employees',
    channels: parseChannels(row.channels),
    isPinned: Boolean(Number(row.is_pinned)),
    isOfficeClosure: Boolean(Number(row.is_office_closure)),
    isPaid: Boolean(Number(row.is_paid)),
    publishedBy: row.published_by || 'HR Administration',
    publishedRole: 'HR Office',
    publishedAt: fmtDateTime(published),
    publishedAtMs: published,
    company: row.target_type === 'all_companies' ? 'All companies' : row.company_name || 'Unknown company',
    companyId: row.company_id == null ? null : Number(row.company_id),
    targetType: row.target_type || 'company',
    targetEmployeeIds: ids,
    startDate: row.starts_on || undefined,
    endDate: row.ends_on || undefined,
    emailSent: Number(row.email_sent || 0),
    emailFailed: Number(row.email_failed || 0),
    emailSentAt: row.email_sent_at == null ? null : Number(row.email_sent_at),
    whatsappSharedAt: row.whatsapp_shared_at == null ? null : Number(row.whatsapp_shared_at),
    whatsappSharedBy: row.whatsapp_shared_by || null,
    canManage: canManage(user, myCompany, row),
  };
}

const SELECT = `SELECT a.*, c.name AS company_name,
       (SELECT CONCAT('[', COALESCE(GROUP_CONCAT(r.employee_id), ''), ']') FROM announcement_recipients r WHERE r.announcement_id = a.id) AS target_ids
  FROM announcements a LEFT JOIN companies c ON c.id = a.company_id`;

async function loadOne(id: number): Promise<Row | null> {
  return runtime.DB.prepare(`${SELECT} WHERE a.id = ?`).bind(id).first<Row>();
}

/** Active employees an announcement reaches. For 'employees', pass the announcement id (targets live in announcement_recipients). */
async function resolveRecipients(targetType: string, companyId: number | null, announcementId: number | null): Promise<Recipient[]> {
  const where: string[] = [`lower(e.status) = 'active'`];
  const params: unknown[] = [];
  if (targetType !== 'all_companies') {
    if (companyId == null) return [];
    where.push('e.company_id = ?');
    params.push(companyId);
  }
  if (targetType === 'employees' || targetType === 'department' || targetType === 'branch') {
    if (!announcementId) return [];
    where.push('e.id IN (SELECT employee_id FROM announcement_recipients WHERE announcement_id = ?)');
    params.push(announcementId);
  }
  const rows = await runtime.DB.prepare(
    `SELECT e.id, e.full_name, e.employee_code, e.company_id, c.name AS company,
            COALESCE(NULLIF(trim(e.working_email), ''), NULLIF(trim(e.business_email), ''), NULLIF(trim(e.personal_email), '')) AS email
       FROM employees e LEFT JOIN companies c ON c.id = e.company_id
      WHERE ${where.join(' AND ')} ORDER BY e.full_name`,
  ).bind(...params).all<Row>();
  return (rows.results || []).map(r => {
    const email = String(r.email || '').trim();
    return {
      id: Number(r.id),
      name: String(r.full_name || ''),
      code: String(r.employee_code || ''),
      companyId: Number(r.company_id),
      company: String(r.company || ''),
      email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
    };
  });
}

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function emailContent(row: Row, companyName: string) {
  const dates = Number(row.is_office_closure) && row.starts_on
    ? `Dates: ${row.starts_on}${row.ends_on && row.ends_on !== row.starts_on ? ' to ' + row.ends_on : ''}`
    : '';
  const text = `${row.title}\n\n${row.body}${dates ? '\n\n' + dates : ''}\n\n— ${companyName} HR`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
  <div style="padding:14px 20px;background:#0f172a;color:#ffffff;font-size:13px;font-weight:700;letter-spacing:.3px">${esc(companyName)} · ${esc(row.category || 'Announcement')}</div>
  <div style="padding:20px">
    <h1 style="margin:0 0 12px;font-size:18px;line-height:1.3">${esc(row.title)}</h1>
    <div style="font-size:14px;line-height:1.6;color:#334155">${esc(row.body).replace(/\r?\n/g, '<br>')}</div>
    ${dates ? `<p style="margin:14px 0 0;padding:8px 12px;background:#fefce8;border:1px solid #fef08a;border-radius:6px;font-size:13px;color:#854d0e">${esc(dates)}</p>` : ''}
  </div>
  <div style="padding:12px 20px;border-top:1px solid #f1f5f9;font-size:11px;color:#94a3b8">Sent from the ${esc(companyName)} HRM. Please do not reply unless asked to.</div>
</div></body></html>`;
  return { subject: `${companyName}: ${row.title}`, text, html };
}

/** Sends the announcement email to its target (optionally in batches), logs each recipient, updates totals. */
async function deliverEmail(row: Row, batch?: { offset: number; limit: number }) {
  const allRecipients = await resolveRecipients(String(row.target_type || 'company'), row.company_id == null ? null : Number(row.company_id), Number(row.id));
  const withEmail = allRecipients.filter(r => Boolean(r.email));
  const noEmail = allRecipients.filter(r => !r.email);
  const offset = batch ? Math.max(0, batch.offset) : 0;
  const limit = batch ? Math.max(1, Math.min(50, batch.limit)) : Math.max(1, withEmail.length);
  const slice = batch ? withEmail.slice(offset, offset + limit) : withEmail;

  const now = Date.now();
  const logs: { employeeId: number; recipient: string; status: string; error: string | null }[] = [];
  if (!batch || offset === 0) {
    for (const r of noEmail) {
      logs.push({ employeeId: r.id, recipient: '(no email on file)', status: 'skipped', error: 'No email address on the employee profile.' });
    }
  }

  const byCompany = new Map<number, Recipient[]>();
  for (const r of slice) {
    if (!byCompany.has(r.companyId)) byCompany.set(r.companyId, []);
    byCompany.get(r.companyId)!.push(r);
  }

  for (const [companyId, list] of byCompany) {
    const companyName = list[0]?.company || 'Company';
    const { subject, text, html } = emailContent(row, companyName);
    const unique = [...new Set(list.map(r => r.email!.toLowerCase()))];
    let outcome: { status: string; results: { to: string; ok: boolean; error?: string }[]; message: string };
    try {
      outcome = await sendCompanyEmail(runtime, companyId, { to: unique, subject, html, text });
    } catch (e) {
      const error = String((e as Error)?.message || e).slice(0, 300);
      outcome = { status: 'failed', results: unique.map(to => ({ to, ok: false, error })), message: error };
    }
    const resultFor = new Map(outcome.results.map(r => [r.to.toLowerCase(), r] as const));
    for (const r of list) {
      const res = resultFor.get(r.email!.toLowerCase());
      if (outcome.status === 'not_configured') {
        logs.push({ employeeId: r.id, recipient: r.email!, status: 'failed', error: outcome.message });
      } else if (res?.ok) {
        logs.push({ employeeId: r.id, recipient: r.email!, status: 'sent', error: null });
      } else {
        logs.push({ employeeId: r.id, recipient: r.email!, status: 'failed', error: (res?.error || outcome.message || 'Not sent').slice(0, 300) });
      }
    }
  }

  // Log in chunks (D1 batch).
  const stmts = logs.map(l =>
    runtime.DB.prepare(
      `INSERT INTO notification_log (announcement_id, employee_id, channel, recipient, status, error_message, attempted_at, delivered_at)
       VALUES (?, ?, 'email', ?, ?, ?, ?, ?)`,
    ).bind(Number(row.id), l.employeeId, l.recipient, l.status, l.error, now, l.status === 'sent' ? now : null),
  );
  for (let i = 0; i < stmts.length; i += 50) await runtime.DB.batch(stmts.slice(i, i + 50));

  const totalsRows = (await runtime.DB.prepare(
    `SELECT status, COUNT(*) AS cnt FROM notification_log WHERE announcement_id = ? AND channel = 'email' GROUP BY status`,
  ).bind(Number(row.id)).all<{ status: string; cnt: number }>()).results ?? [];
  const sent = totalsRows.filter(r => r.status === 'sent').reduce((s, r) => s + Number(r.cnt), 0);
  const failed = totalsRows.filter(r => r.status === 'failed').reduce((s, r) => s + Number(r.cnt), 0);
  const skipped = totalsRows.filter(r => r.status === 'skipped').reduce((s, r) => s + Number(r.cnt), 0);

  const channels = parseChannels(row.channels);
  if (sent && !channels.includes('Email')) channels.push('Email');
  await runtime.DB.prepare('UPDATE announcements SET email_sent = ?, email_failed = ?, email_sent_at = ?, channels = ? WHERE id = ?')
    .bind(sent, failed + skipped, now, JSON.stringify(channels), Number(row.id)).run();

  const firstError = logs.find(l => l.status === 'failed')?.error || null;
  const processed = Math.min(withEmail.length, offset + slice.length);
  const remaining = Math.max(0, withEmail.length - processed);
  return {
    recipients: allRecipients.length,
    totalWithEmail: withEmail.length,
    processed,
    remaining,
    done: remaining === 0,
    sent,
    failed,
    skipped,
    firstError,
  };
}

/* ------------------------------------------------------------------ GET */

export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  const user = auth.user;
  const myCompany = await userCompanyId(user);
  const url = new URL(request.url);
  const view = url.searchParams.get('view');

  try {
    if (view === 'recipients') {
      if (!isAdmin(user)) return bad('Only admins can choose recipients.', 403);
      const requested = numId(url.searchParams.get('companyId'));
      const companyId = user.role === 'super_admin' ? requested : myCompany;
      if (!companyId) return json({ employees: [], departments: [], branches: [] });
      const [list, deptRows, branchRows] = await Promise.all([
        resolveRecipients('company', companyId, null),
        runtime.DB.prepare(
          `SELECT DISTINCT TRIM(department) AS name FROM employees
           WHERE company_id = ? AND lower(status) = 'active' AND department IS NOT NULL AND TRIM(department) != ''
           ORDER BY name ASC`,
        ).bind(companyId).all<{ name: string }>(),
        runtime.DB.prepare(
          `SELECT DISTINCT TRIM(branch) AS name FROM employees
           WHERE company_id = ? AND lower(status) = 'active' AND branch IS NOT NULL AND TRIM(branch) != ''
           ORDER BY name ASC`,
        ).bind(companyId).all<{ name: string }>(),
      ]);
      return json({
        employees: list.map(r => ({ id: r.id, name: r.name, code: r.code, hasEmail: Boolean(r.email) })),
        departments: (deptRows.results || []).map(r => r.name),
        branches: (branchRows.results || []).map(r => r.name),
      });
    }

    if (view === 'deliveries') {
      if (!isAdmin(user)) return bad('Only admins can see delivery logs.', 403);
      const row = await loadOne(numId(url.searchParams.get('id')));
      if (!row || !canManage(user, myCompany, row)) return bad('Announcement not found.', 404);
      const logs = await runtime.DB.prepare(
        `SELECT l.channel, l.recipient, l.status, l.error_message, l.attempted_at, e.full_name, e.employee_code
           FROM notification_log l LEFT JOIN employees e ON e.id = l.employee_id
          WHERE l.announcement_id = ? ORDER BY l.attempted_at DESC, e.full_name`,
      ).bind(Number(row.id)).all<Row>();
      return json({
        deliveries: (logs.results || []).map(l => ({
          channel: l.channel, recipient: l.recipient, status: l.status, error: l.error_message || null,
          at: fmtDateTime(Number(l.attempted_at)), employee: l.full_name || '', code: l.employee_code || '',
        })),
      });
    }

    let sql = SELECT;
    const params: unknown[] = [];
    if (user.role === 'super_admin') {
      // everything
    } else if (user.role === 'company_admin') {
      sql += ` WHERE (a.target_type = 'all_companies' OR a.company_id = ?)`;
      params.push(myCompany ?? -1);
    } else {
      sql += ` WHERE (a.target_type = 'all_companies'
                OR (a.target_type = 'company' AND a.company_id = ?)
                OR (a.target_type IN ('employees', 'department', 'branch') AND a.company_id = ?
                    AND EXISTS (SELECT 1 FROM announcement_recipients r WHERE r.announcement_id = a.id AND r.employee_id = ?)))`;
      params.push(myCompany ?? -1, myCompany ?? -1, user.employeeId ?? -1);
    }
    sql += ' ORDER BY a.is_pinned DESC, a.published_at DESC, a.id DESC LIMIT 300';
    const rows = await runtime.DB.prepare(sql).bind(...params).all<Row>();
    const filtered = user.role === 'employee'
      ? (rows.results || []).filter(r => parseChannels(r.channels).includes('HRM'))
      : (rows.results || []);
    return json({
      me: { role: user.role, companyId: myCompany, isAdmin: isAdmin(user) },
      announcements: filtered.map(r => shape(r, user, myCompany)),
    });
  } catch (err) {
    return bad('Announcements could not be loaded: ' + String((err as Error)?.message || err), 500);
  }
}

/* ------------------------------------------------------------------ POST (publish) */

export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  const user = auth.user;
  if (!isAdmin(user)) return bad('Only admins can publish announcements.', 403);
  const myCompany = await userCompanyId(user);

  let body: Row;
  try {
    body = (await request.json()) as Row;
  } catch {
    return bad('Invalid request.');
  }

  if (body.action === 'send_email_batch') {
    const id = numId(body.id);
    if (!id) return bad('Announcement id is required.');
    const row = await loadOne(id);
    if (!row) return bad('Announcement not found.', 404);
    if (user.role !== 'super_admin' && Number(row.company_id) !== myCompany) {
      return bad('You cannot email for another company.', 403);
    }
    const offset = Math.max(0, Number(body.offset ?? 0) || 0);
    const limit = Math.max(1, Math.min(50, Number(body.limit ?? 5) || 5));
    const email = await deliverEmail(row, { offset, limit });
    const updated = (await loadOne(id)) || row;
    return json({ success: true, announcement: shape(updated, user, myCompany), email });
  }

  const title = String(body.title || '').trim().slice(0, 200);
  const text = String(body.body || '').trim().slice(0, 5000);
  if (!title || !text) return bad('Title and message are required.');
  const category = CATEGORIES.includes(String(body.category)) ? String(body.category) : 'General';

  let targetType = ['all_companies', 'company', 'department', 'branch', 'employees'].includes(String(body.targetType))
    ? String(body.targetType)
    : 'company';
  let companyId: number | null = numId(body.companyId) || null;
  if (user.role !== 'super_admin') {
    if (targetType === 'all_companies') targetType = 'company';
    companyId = myCompany; // company admins can only publish to their own company
  }
  if (targetType === 'all_companies') companyId = null;
  if (targetType !== 'all_companies' && !companyId) return bad('Please choose a company.');

  if (companyId) {
    const exists = await runtime.DB.prepare('SELECT id FROM companies WHERE id = ?').bind(companyId).first();
    if (!exists) return bad('That company does not exist.');
  }

  let employeeIds: number[] = [];
  const targetDepartment = String(body.department || '').trim();
  const targetBranch = String(body.branch || '').trim();
  if (targetType === 'employees') {
    const wanted = parseIds(body.employeeIds);
    if (!wanted.length) return bad('Please select at least one employee.');
    // keep only active employees of this company (prevents sending to another company)
    const ok = await runtime.DB.prepare(
      `SELECT id FROM employees WHERE company_id = ? AND lower(status) = 'active' AND id IN (${wanted.map(() => '?').join(',')})`,
    ).bind(companyId, ...wanted).all<{ id: number }>();
    employeeIds = (ok.results || []).map(r => Number(r.id));
    if (!employeeIds.length) return bad('None of the selected employees are active in this company.');
  } else if (targetType === 'department') {
    if (!targetDepartment) return bad('Please select a department.');
    const ok = await runtime.DB.prepare(
      `SELECT id FROM employees WHERE company_id = ? AND lower(status) = 'active' AND lower(TRIM(department)) = lower(?)`,
    ).bind(companyId, targetDepartment).all<{ id: number }>();
    employeeIds = (ok.results || []).map(r => Number(r.id));
    if (!employeeIds.length) return bad(`No active employees found in department "${targetDepartment}".`);
  } else if (targetType === 'branch') {
    if (!targetBranch) return bad('Please select a branch.');
    const ok = await runtime.DB.prepare(
      `SELECT id FROM employees WHERE company_id = ? AND lower(status) = 'active' AND lower(TRIM(branch)) = lower(?)`,
    ).bind(companyId, targetBranch).all<{ id: number }>();
    employeeIds = (ok.results || []).map(r => Number(r.id));
    if (!employeeIds.length) return bad(`No active employees found in branch "${targetBranch}".`);
  }

  const isOfficeClosure = Boolean(body.isOfficeClosure) || category === 'Office Closure';
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.startDate || '')) ? String(body.startDate) : null;
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.endDate || '')) ? String(body.endDate) : startDate;
  const audience = targetType === 'all_companies'
    ? 'All employees · all companies'
    : targetType === 'department'
      ? `Department: ${targetDepartment} (${employeeIds.length} employee${employeeIds.length === 1 ? '' : 's'})`
      : targetType === 'branch'
        ? `Branch: ${targetBranch} (${employeeIds.length} employee${employeeIds.length === 1 ? '' : 's'})`
        : targetType === 'employees'
          ? `${employeeIds.length} selected employee${employeeIds.length === 1 ? '' : 's'}`
          : 'All employees';

  try {
    const now = Date.now();
    const showInPortal = body.showInPortal !== false;
    const ins = await runtime.DB.prepare(
      `INSERT INTO announcements (company_id, title, body, audience, channels, is_pinned, published_by, published_at, category,
          is_office_closure, is_paid, starts_on, ends_on, target_type, created_by_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      companyId, title, text, audience, JSON.stringify(showInPortal ? ['HRM'] : []), body.isPinned ? 1 : 0, await publisherName(user), now, category,
      isOfficeClosure ? 1 : 0, body.isPaid === false ? 0 : 1, isOfficeClosure ? startDate : null, isOfficeClosure ? endDate : null,
      targetType, user.id,
    ).run();
    const id = Number(ins.meta?.last_row_id);
    if (targetType === 'employees' || targetType === 'department' || targetType === 'branch') {
      const stmts = employeeIds.map(eid =>
        runtime.DB.prepare('INSERT IGNORE INTO announcement_recipients (announcement_id, employee_id, created_at) VALUES (?, ?, ?)').bind(id, eid, now),
      );
      try {
        for (let i = 0; i < stmts.length; i += 50) await runtime.DB.batch(stmts.slice(i, i + 50));
      } catch (err) {
        // never leave a "selected employees" notice without its targets
        await runtime.DB.prepare('DELETE FROM announcement_recipients WHERE announcement_id = ?').bind(id).run().catch(() => {});
        await runtime.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(id).run().catch(() => {});
        throw err;
      }
    }
    let row = await loadOne(id);
    if (!row) return bad('The announcement was saved but could not be read back.', 500);

    let email = null;
    let emailTotal = 0;
    if (body.sendEmail && body.deferEmail) {
      const recips = await resolveRecipients(targetType, companyId, id);
      emailTotal = recips.filter(r => Boolean(r.email)).length;
    } else if (body.sendEmail) {
      email = await deliverEmail(row);
      row = (await loadOne(id)) || row;
    }
    return json({
      success: true,
      announcement: shape(row, user, myCompany),
      email,
      emailPending: Boolean(body.sendEmail && body.deferEmail),
      emailTotal,
    });
  } catch (err) {
    return bad('Could not publish: ' + String((err as Error)?.message || err), 500);
  }
}

/* ------------------------------------------------------------------ PATCH */

export async function PATCH(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  const user = auth.user;
  if (!isAdmin(user)) return bad('Only admins can change announcements.', 403);
  const myCompany = await userCompanyId(user);

  let body: Row;
  try {
    body = (await request.json()) as Row;
  } catch {
    return bad('Invalid request.');
  }

  if (body.action === 'send_email_batch') {
    const id = numId(body.id);
    if (!id) return bad('Announcement id is required.');
    const row = await loadOne(id);
    if (!row) return bad('Announcement not found.', 404);
    if (user.role !== 'super_admin' && Number(row.company_id) !== myCompany) {
      return bad('You cannot email for another company.', 403);
    }
    const offset = Math.max(0, Number(body.offset ?? 0) || 0);
    const limit = Math.max(1, Math.min(50, Number(body.limit ?? 5) || 5));
    const email = await deliverEmail(row, { offset, limit });
    const updated = (await loadOne(id)) || row;
    return json({ success: true, announcement: shape(updated, user, myCompany), email });
  }
  const row = await loadOne(numId(body.id ?? body.dbId));
  if (!row) return bad('Announcement not found.', 404);
  if (!canManage(user, myCompany, row)) return bad('You can only change your own company\'s announcements.', 403);
  const id = Number(row.id);

  try {
    if (body.action === 'send_email') {
      const email = await deliverEmail(row);
      return json({ success: true, email, announcement: shape((await loadOne(id)) || row, user, myCompany) });
    }

    if (body.action === 'whatsapp_shared') {
      const channels = parseChannels(row.channels);
      if (!channels.includes('WhatsApp')) channels.push('WhatsApp');
      await runtime.DB.prepare('UPDATE announcements SET whatsapp_shared_at = ?, whatsapp_shared_by = ?, channels = ? WHERE id = ?')
        .bind(Date.now(), user.email, JSON.stringify(channels), id).run();
      return json({ success: true, announcement: shape((await loadOne(id)) || row, user, myCompany) });
    }

    if (body.action === 'edit') {
      const title = String(body.title || '').trim().slice(0, 200);
      const text = String(body.body || '').trim().slice(0, 5000);
      if (!title || !text) return bad('Title and message are required.');
      const category = CATEGORIES.includes(String(body.category)) ? String(body.category) : String(row.category || 'General');
      await runtime.DB.prepare('UPDATE announcements SET title = ?, body = ?, category = ?, is_office_closure = ?, is_pinned = ? WHERE id = ?')
        .bind(title, text, category, category === 'Office Closure' ? 1 : 0, body.isPinned ? 1 : 0, id).run();
      return json({ success: true, announcement: shape((await loadOne(id)) || row, user, myCompany) });
    }

    if (typeof body.isPinned === 'boolean') {
      await runtime.DB.prepare('UPDATE announcements SET is_pinned = ? WHERE id = ?').bind(body.isPinned ? 1 : 0, id).run();
      return json({ success: true, announcement: shape((await loadOne(id)) || row, user, myCompany) });
    }

    return bad('Nothing to change.');
  } catch (err) {
    return bad('Could not update: ' + String((err as Error)?.message || err), 500);
  }
}

/* ------------------------------------------------------------------ DELETE */

export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  const user = auth.user;
  if (!isAdmin(user)) return bad('Only admins can delete announcements.', 403);
  const myCompany = await userCompanyId(user);

  const row = await loadOne(numId(new URL(request.url).searchParams.get('id')));
  if (!row) return bad('Announcement not found.', 404);
  if (!canManage(user, myCompany, row)) return bad('You can only delete your own company\'s announcements.', 403);

  try {
    await runtime.DB.batch([
      runtime.DB.prepare('DELETE FROM notification_log WHERE announcement_id = ?').bind(Number(row.id)),
      runtime.DB.prepare('DELETE FROM announcement_recipients WHERE announcement_id = ?').bind(Number(row.id)),
      runtime.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(Number(row.id)),
    ]);
    return json({ success: true });
  } catch (err) {
    return bad('Could not delete: ' + String((err as Error)?.message || err), 500);
  }
}
