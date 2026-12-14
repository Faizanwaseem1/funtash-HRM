import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { sendCompanyEmail, type PlatformEmailEnv } from '@/app/lib/email/sender';

const env = () => getRuntimeEnv() as unknown as PlatformEmailEnv & { DB: DbClient };

export type ExpiringSubscription = {
  subscriptionId: number;
  companyId: number;
  companyName: string;
  planName: string;
  status: string;
  endsAt: string;
  daysLeft: number;
  alreadyReminded: boolean;
  recipients: string[];
};

const esc = (v: unknown) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function findExpiringSubscriptions(daysAhead = 5): Promise<ExpiringSubscription[]> {
  const rt = env();
  const todayDate = new Date();
  const today = todayDate.toISOString().slice(0, 10);
  const cutoffDate = new Date(todayDate.getTime() + daysAhead * 86400000);
  const cutoff = cutoffDate.toISOString().slice(0, 10);

  const rows = await rt.DB.prepare(
    `SELECT s.id AS sub_id, s.company_id, s.status, s.ends_at, s.expiry_reminder_sent_for,
            c.name AS company_name, c.focal_person_email,
            p.name AS plan_name
       FROM company_subscriptions s
       JOIN companies c ON c.id = s.company_id
       JOIN subscription_plans p ON p.id = s.plan_id
      WHERE s.id = (SELECT s2.id FROM company_subscriptions s2 WHERE s2.company_id = s.company_id ORDER BY s2.id DESC LIMIT 1)
        AND s.status IN ('active', 'trial')
        AND s.ends_at >= ?
        AND s.ends_at <= ?
      ORDER BY s.ends_at ASC`,
  )
    .bind(today, cutoff)
    .all<{
      sub_id: number;
      company_id: number;
      status: string;
      ends_at: string;
      expiry_reminder_sent_for: string | null;
      company_name: string;
      focal_person_email: string | null;
      plan_name: string;
    }>();

  const adminRows = await rt.DB.prepare(
    `SELECT company_id, email FROM users WHERE role = 'company_admin' AND is_active = 1`,
  ).all<{ company_id: number | null; email: string }>();

  const adminsByCompany = new Map<number, string[]>();
  for (const a of adminRows.results || []) {
    if (a.company_id == null) continue;
    const cid = Number(a.company_id);
    const list = adminsByCompany.get(cid) || [];
    if (a.email) list.push(a.email.trim().toLowerCase());
    adminsByCompany.set(cid, list);
  }

  const todayMs = new Date(today + 'T00:00:00Z').getTime();

  return (rows.results || []).map(r => {
    const cid = Number(r.company_id);
    const emails = new Set<string>(adminsByCompany.get(cid) || []);
    if (r.focal_person_email && r.focal_person_email.includes('@')) {
      emails.add(r.focal_person_email.trim().toLowerCase());
    }
    const endMs = new Date(r.ends_at + 'T00:00:00Z').getTime();
    const daysLeft = Math.max(0, Math.round((endMs - todayMs) / 86400000));

    return {
      subscriptionId: Number(r.sub_id),
      companyId: cid,
      companyName: String(r.company_name),
      planName: String(r.plan_name),
      status: String(r.status),
      endsAt: String(r.ends_at),
      daysLeft,
      alreadyReminded: r.expiry_reminder_sent_for === r.ends_at,
      recipients: Array.from(emails),
    };
  });
}

export async function sendExpiryReminders(opts: { daysAhead?: number; force?: boolean } = {}) {
  const rt = env();
  const list = await findExpiringSubscriptions(opts.daysAhead ?? 5);
  const targets = opts.force ? list : list.filter(item => !item.alreadyReminded);

  const results: {
    companyId: number;
    companyName: string;
    endsAt: string;
    recipients: string[];
    sent: number;
    failed: number;
    status: string;
    message?: string;
  }[] = [];

  for (const item of targets) {
    if (!item.recipients.length) {
      results.push({
        companyId: item.companyId,
        companyName: item.companyName,
        endsAt: item.endsAt,
        recipients: [],
        sent: 0,
        failed: 0,
        status: 'no_recipients',
        message: 'No Company Admin or focal email found.',
      });
      continue;
    }

    const daysText = item.daysLeft === 0 ? 'today' : item.daysLeft === 1 ? 'in 1 day' : `in ${item.daysLeft} days`;
    const subject = `Renewal Reminder: ${item.companyName} (${item.planName} Plan) expires ${daysText}`;
    const text = [
      `Hello ${item.companyName} Team,`,
      ``,
      `Your ${item.planName} HRM subscription is scheduled to expire on ${item.endsAt} (${daysText}).`,
      ``,
      `Please renew your subscription before ${item.endsAt} to avoid any interruption in portal access.`,
      `Note: Even if your subscription expires, all of your company and employee data remains safely preserved in our system — portal access simply pauses until your renewal is completed.`,
      ``,
      `Please contact your platform administrator to complete your renewal.`,
    ].join('\n');

    const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden">
  <div style="padding:14px 20px;background:#0f172a;color:#ffffff;font-size:13px;font-weight:700">HRM Subscription Renewal Notice</div>
  <div style="padding:22px">
    <h2 style="margin:0 0 12px;font-size:18px;color:#0f172a">Your ${esc(item.planName)} plan expires ${esc(daysText)}</h2>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155">
      Hello <strong>${esc(item.companyName)}</strong> team, your <strong>${esc(item.planName)}</strong> subscription is due to expire on <strong>${esc(item.endsAt)}</strong>.
    </p>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155">
      Please renew before <strong>${esc(item.endsAt)}</strong> to keep uninterrupted access for your admins and employees.
    </p>
    <div style="padding:12px 14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;font-size:13px;color:#475569">
      <strong>Your data is safe:</strong> Even if a subscription expires, all company, payroll, attendance, and employee records remain securely saved — access is simply paused until renewal.
    </div>
  </div>
</div></body></html>`;

    const outcome = await sendCompanyEmail(rt, item.companyId, { to: item.recipients, subject, text, html });
    if (outcome.accepted > 0) {
      await rt.DB.prepare('UPDATE company_subscriptions SET expiry_reminder_sent_for = ? WHERE id = ?')
        .bind(item.endsAt, item.subscriptionId)
        .run()
        .catch(() => {});
    }

    results.push({
      companyId: item.companyId,
      companyName: item.companyName,
      endsAt: item.endsAt,
      recipients: item.recipients,
      sent: outcome.accepted,
      failed: outcome.failed,
      status: outcome.status,
      message: outcome.message,
    });
  }

  return { checked: list.length, processed: targets.length, results };
}
