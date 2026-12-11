import type { DbClient } from '@/db';
/**
 * Inventory allocate / return emails + in-app notifications.
 * Emails use the same company sender as announcements (sendCompanyEmail).
 * Never throws for mail failure — callers should already have committed DB writes.
 */
import { waitUntil } from '@/app/lib/runtime';
import { sendCompanyEmail, type PlatformEmailEnv, type SendOutcome } from '@/app/lib/email/sender';

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;
const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export type InventoryMailItem = {
  name: string;
  assetCode: string;
  category: string | null;
  condition: string;
};

export type InventoryNotifyBase = {
  companyId: number;
  companyName: string;
  employeeId: number;
  employeeName: string;
  employeeCode: string | null; // staff_id
  allocatedByName: string;
  allocatedAt: number;
  expectedReturnDate?: string | null;
  notes?: string | null;
  items: InventoryMailItem[];
};

export type InventoryReturnExtra = {
  returnedAt: number;
  conditionAtReturn: string;
  returnReason: string;
  returnReasonDetail?: string | null;
};

const fmtDate = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));

function pickEmployeeEmail(row: {
  working_email?: string | null;
  business_email?: string | null;
  personal_email?: string | null;
}) {
  for (const raw of [row.working_email, row.business_email, row.personal_email]) {
    const e = String(raw || '').trim().toLowerCase();
    if (EMAIL_RE.test(e)) return e;
  }
  return null;
}

function testOverrideTo(env?: PlatformEmailEnv) {
  const to = String(
    env?.INVENTORY_EMAIL_TEST_TO
      || (typeof process !== 'undefined' && process.env?.INVENTORY_EMAIL_TEST_TO)
      || '',
  )
    .trim()
    .toLowerCase();
  return EMAIL_RE.test(to) ? to : null;
}

function itemsTableHtml(items: InventoryMailItem[], extraCols?: { header: string; value: (i: InventoryMailItem) => string }[]) {
  const extras = extraCols || [];
  const head = ['Item', 'Asset code', 'Category', 'Condition', ...extras.map((c) => c.header)]
    .map((h) => `<th style="padding:8px 10px;text-align:left;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:12px;color:#64748b">${esc(h)}</th>`)
    .join('');
  const body = items
    .map((i) => {
      const cells = [
        i.name,
        i.assetCode,
        i.category || '—',
        i.condition,
        ...extras.map((c) => c.value(i)),
      ]
        .map((v) => `<td style="padding:8px 10px;border-bottom:1px solid #f1f5f9;font-size:13px;color:#334155">${esc(v)}</td>`)
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');
  return `<table style="width:100%;border-collapse:collapse;margin:12px 0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">${head ? `<thead><tr>${head}</tr></thead>` : ''}<tbody>${body}</tbody></table>`;
}

function itemsTableText(items: InventoryMailItem[]) {
  return items
    .map(
      (i, n) =>
        `${n + 1}. ${i.name} · ${i.assetCode}${i.category ? ` · ${i.category}` : ''} · condition: ${i.condition}`,
    )
    .join('\n');
}

function wrapHtml(companyName: string, title: string, inner: string) {
  return `<!doctype html><html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
  <div style="padding:14px 20px;background:#0f172a;color:#ffffff;font-size:13px;font-weight:700;letter-spacing:.3px">${esc(companyName)} · Inventory</div>
  <div style="padding:20px">
    <h1 style="margin:0 0 12px;font-size:18px;line-height:1.3">${esc(title)}</h1>
    ${inner}
  </div>
  <div style="padding:12px 20px;border-top:1px solid #f1f5f9;font-size:11px;color:#94a3b8">Sent from the ${esc(companyName)} HRM. Please do not reply unless asked to.</div>
</div></body></html>`;
}

export function buildAllocateMail(p: InventoryNotifyBase) {
  const n = p.items.length;
  const subject = `Inventory allocated to you — ${n} item(s)`;
  const idLine = p.employeeCode ? `${p.employeeCode} · ${p.employeeName}` : p.employeeName;
  const text = [
    `Dear ${p.employeeName},`,
    '',
    `${n} inventory item(s) have been allocated to you (${idLine}).`,
    '',
    itemsTableText(p.items),
    '',
    `Allocation date: ${fmtDate(p.allocatedAt)}`,
    p.expectedReturnDate ? `Expected return: ${p.expectedReturnDate}` : null,
    p.notes ? `Notes: ${p.notes}` : null,
    `Allocated by: ${p.allocatedByName}`,
    `Company: ${p.companyName}`,
    '',
    'Open the employee portal → My Assets to see your current holdings.',
  ]
    .filter((x) => x != null)
    .join('\n');

  const html = wrapHtml(
    p.companyName,
    subject,
    `<p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#334155">Dear ${esc(p.employeeName)},</p>
<p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#334155"><b>${n}</b> inventory item(s) have been allocated to you.</p>
<p style="margin:0 0 4px;font-size:12px;color:#64748b">Employee</p>
<p style="margin:0 0 12px;font-size:14px"><b>${esc(idLine)}</b></p>
${itemsTableHtml(p.items)}
<p style="margin:8px 0 0;font-size:13px;color:#334155"><b>Allocation date:</b> ${esc(fmtDate(p.allocatedAt))}</p>
${p.expectedReturnDate ? `<p style="margin:4px 0 0;font-size:13px;color:#334155"><b>Expected return:</b> ${esc(p.expectedReturnDate)}</p>` : ''}
${p.notes ? `<p style="margin:4px 0 0;font-size:13px;color:#334155"><b>Notes:</b> ${esc(p.notes)}</p>` : ''}
<p style="margin:4px 0 0;font-size:13px;color:#334155"><b>Allocated by:</b> ${esc(p.allocatedByName)}</p>
<p style="margin:14px 0 0;font-size:13px;color:#64748b">Open the employee portal → <b>My Assets</b> to see your current holdings.</p>`,
  );
  return { subject, text, html };
}

export function buildReturnMail(p: InventoryNotifyBase & InventoryReturnExtra) {
  const n = p.items.length;
  const subject = `Inventory return recorded — ${n} item(s)`;
  const idLine = p.employeeCode ? `${p.employeeCode} · ${p.employeeName}` : p.employeeName;
  const reason = p.returnReasonDetail
    ? `${p.returnReason} — ${p.returnReasonDetail}`
    : p.returnReason;
  const text = [
    `Dear ${p.employeeName},`,
    '',
    `A return of ${n} inventory item(s) has been recorded for you (${idLine}).`,
    '',
    itemsTableText(p.items),
    '',
    `Return date: ${fmtDate(p.returnedAt)}`,
    `Condition at return: ${p.conditionAtReturn}`,
    `Reason: ${reason}`,
    p.notes ? `Notes: ${p.notes}` : null,
    `Recorded by: ${p.allocatedByName}`,
    `Company: ${p.companyName}`,
  ]
    .filter((x) => x != null)
    .join('\n');

  const html = wrapHtml(
    p.companyName,
    subject,
    `<p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#334155">Dear ${esc(p.employeeName)},</p>
<p style="margin:0 0 10px;font-size:14px;line-height:1.5;color:#334155">A return of <b>${n}</b> inventory item(s) has been recorded.</p>
<p style="margin:0 0 4px;font-size:12px;color:#64748b">Employee</p>
<p style="margin:0 0 12px;font-size:14px"><b>${esc(idLine)}</b></p>
${itemsTableHtml(p.items)}
<p style="margin:8px 0 0;font-size:13px;color:#334155"><b>Return date:</b> ${esc(fmtDate(p.returnedAt))}</p>
<p style="margin:4px 0 0;font-size:13px;color:#334155"><b>Condition at return:</b> ${esc(p.conditionAtReturn)}</p>
<p style="margin:4px 0 0;font-size:13px;color:#334155"><b>Reason:</b> ${esc(reason)}</p>
${p.notes ? `<p style="margin:4px 0 0;font-size:13px;color:#334155"><b>Notes:</b> ${esc(p.notes)}</p>` : ''}
<p style="margin:4px 0 0;font-size:13px;color:#334155"><b>Recorded by:</b> ${esc(p.allocatedByName)}</p>`,
  );
  return { subject, text, html };
}

async function adminCopyAddress(db: DbClient, companyId: number) {
  try {
    const row = await db
      .prepare(
        `SELECT inventory_admin_copy, inventory_admin_email FROM company_email_settings WHERE company_id = ?`,
      )
      .bind(companyId)
      .first<{ inventory_admin_copy: number; inventory_admin_email: string | null }>();
    if (!row || !Number(row.inventory_admin_copy)) return null;
    const email = String(row.inventory_admin_email || '').trim().toLowerCase();
    return EMAIL_RE.test(email) ? email : null;
  } catch {
    return null; // column missing before migration
  }
}

async function insertNotification(
  db: DbClient,
  opts: {
    employeeId: number;
    kind: 'inventory_allocated' | 'inventory_returned';
    title: string;
    body: string;
  },
) {
  const user = await db
    .prepare(`SELECT id FROM users WHERE employee_id = ? AND is_active = 1 ORDER BY id LIMIT 1`)
    .bind(opts.employeeId)
    .first<{ id: number }>();
  if (!user) {
    console.log(`[inventory-notify] no portal user for employee_id=${opts.employeeId} — skip notification row`);
    return;
  }
  await db
    .prepare(
      `INSERT INTO notifications
        (user_id, employee_id, kind, severity, title, body, action_path, scheduled_for, email_to, sent_at, read_at)
       VALUES (?, ?, ?, 'info', ?, ?, '/portal?tab=Assets', ?, NULL, NULL, NULL)`,
    )
    .bind(String(user.id), opts.employeeId, opts.kind, opts.title, opts.body, Date.now())
    .run();
}

export type InventoryNotifyResult = {
  emailWarning: string | null;
  emailedTo: string | null;
  skippedReason: string | null;
  outcome: SendOutcome | null;
};

/**
 * After a successful allocate: notification row + employee email (+ optional admin copy).
 * Safe to await after commit; never throws.
 */
export async function notifyInventoryAllocated(
  env: PlatformEmailEnv,
  p: InventoryNotifyBase,
): Promise<InventoryNotifyResult> {
  const n = p.items.length;
  const title = n === 1 ? `Allocated: ${p.items[0].name}` : `Allocated: ${n} items`;
  const body = p.items.map((i) => `${i.assetCode} · ${i.name}`).join(', ');
  try {
    await insertNotification(env.DB, {
      employeeId: p.employeeId,
      kind: 'inventory_allocated',
      title,
      body: body.slice(0, 500),
    });
  } catch (e) {
    console.error('[inventory-notify] notification insert failed', e);
  }

  const emp = await env.DB.prepare(
    `SELECT working_email, business_email, personal_email FROM employees WHERE id = ?`,
  )
    .bind(p.employeeId)
    .first<{ working_email: string | null; business_email: string | null; personal_email: string | null }>();

  const realTo = emp ? pickEmployeeEmail(emp) : null;
  const testTo = testOverrideTo(env);
  if (!realTo && !testTo) {
    console.log(
      `[inventory-notify] skip allocate email — employee_id=${p.employeeId} has no work/personal email`,
    );
    return {
      emailWarning: 'Allocated, but email could not be sent (no email on employee profile).',
      emailedTo: null,
      skippedReason: 'no_employee_email',
      outcome: null,
    };
  }

  const to = testTo || realTo!;
  if (testTo) {
    console.log(`[inventory-notify] TEST MODE — redirecting allocate email to ${testTo} (employee would be ${realTo || 'none'})`);
  }

  const mail = buildAllocateMail(p);
  // In local test mode, only the override address — never BCC admin copy.
  const recipients = testTo ? [to] : [to];
  if (!testTo) {
    const admin = await adminCopyAddress(env.DB, p.companyId);
    if (admin && admin !== to) recipients.push(admin);
  }

  try {
    const outcome = await sendCompanyEmail(env, p.companyId, {
      to: recipients,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
    if (outcome.status === 'sent') {
      return { emailWarning: null, emailedTo: to, skippedReason: null, outcome };
    }
    const err = outcome.results.find((r) => !r.ok)?.error || outcome.message;
    console.error('[inventory-notify] allocate email failed', err);
    return {
      emailWarning: 'Allocated, but email could not be sent',
      emailedTo: to,
      skippedReason: null,
      outcome,
    };
  } catch (e) {
    console.error('[inventory-notify] allocate email threw', e);
    return {
      emailWarning: 'Allocated, but email could not be sent',
      emailedTo: to,
      skippedReason: null,
      outcome: null,
    };
  }
}

export async function notifyInventoryReturned(
  env: PlatformEmailEnv,
  p: InventoryNotifyBase & InventoryReturnExtra,
): Promise<InventoryNotifyResult> {
  const n = p.items.length;
  const title = n === 1 ? `Returned: ${p.items[0].name}` : `Returned: ${n} items`;
  const body = p.items.map((i) => `${i.assetCode} · ${i.name}`).join(', ');
  try {
    await insertNotification(env.DB, {
      employeeId: p.employeeId,
      kind: 'inventory_returned',
      title,
      body: body.slice(0, 500),
    });
  } catch (e) {
    console.error('[inventory-notify] return notification insert failed', e);
  }

  const emp = await env.DB.prepare(
    `SELECT working_email, business_email, personal_email FROM employees WHERE id = ?`,
  )
    .bind(p.employeeId)
    .first<{ working_email: string | null; business_email: string | null; personal_email: string | null }>();

  const realTo = emp ? pickEmployeeEmail(emp) : null;
  const testTo = testOverrideTo(env);
  if (!realTo && !testTo) {
    console.log(
      `[inventory-notify] skip return email — employee_id=${p.employeeId} has no work/personal email`,
    );
    return {
      emailWarning: 'Returned, but email could not be sent (no email on employee profile).',
      emailedTo: null,
      skippedReason: 'no_employee_email',
      outcome: null,
    };
  }

  const to = testTo || realTo!;
  if (testTo) {
    console.log(`[inventory-notify] TEST MODE — redirecting return email to ${testTo} (employee would be ${realTo || 'none'})`);
  }

  const mail = buildReturnMail(p);
  const recipients = [to];
  if (!testTo) {
    const admin = await adminCopyAddress(env.DB, p.companyId);
    if (admin && admin !== to) recipients.push(admin);
  }

  try {
    const outcome = await sendCompanyEmail(env, p.companyId, {
      to: recipients,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
    });
    if (outcome.status === 'sent') {
      return { emailWarning: null, emailedTo: to, skippedReason: null, outcome };
    }
    console.error('[inventory-notify] return email failed', outcome.message);
    return {
      emailWarning: 'Returned, but email could not be sent',
      emailedTo: to,
      skippedReason: null,
      outcome,
    };
  } catch (e) {
    console.error('[inventory-notify] return email threw', e);
    return {
      emailWarning: 'Returned, but email could not be sent',
      emailedTo: to,
      skippedReason: null,
      outcome: null,
    };
  }
}

/**
 * Prefer waitUntil so the Worker stays alive after the response.
 * Callers that need emailWarning for an admin toast should await notify* instead.
 */
export function afterResponse(task: Promise<unknown>) {
  try {
    waitUntil(task.catch((e) => console.error('[inventory-notify] background task', e)));
  } catch {
    void task.catch((e) => console.error('[inventory-notify] background task', e));
  }
}
