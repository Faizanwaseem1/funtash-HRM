import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { parsePlanFeatures } from '@/app/lib/saas/plans';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

export async function GET(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  try {
    const [
      compStats,
      empStats,
      adminStats,
      subRows,
      payStats,
      recentPayments,
    ] = await Promise.all([
      db().prepare(`SELECT COUNT(*) AS total, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active FROM companies`).first<{ total: number; active: number }>(),
      db().prepare(`SELECT COUNT(*) AS total FROM employees WHERE lower(status) NOT IN ('terminated', 'resigned', 'inactive')`).first<{ total: number }>(),
      db().prepare(`SELECT COUNT(*) AS total FROM users WHERE role = 'company_admin' AND is_active = 1`).first<{ total: number }>(),
      db().prepare(
        `SELECT c.id AS company_id, c.name AS company_name, c.is_active AS company_active, c.parent_company_id,
                parent.name AS parent_company_name, c.focal_person_name, c.focal_person_email,
                s.id AS sub_id, s.status AS sub_status, s.billing_period, s.price, s.currency, s.extra_employees, s.starts_at, s.ends_at,
                p.id AS plan_id, p.name AS plan_name, p.code AS plan_code, p.max_employees, p.features_json,
                (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND lower(e.status) NOT IN ('terminated','resigned','inactive')) AS active_employees,
                (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.role = 'company_admin' AND u.is_active = 1) AS admin_count
           FROM companies c
           LEFT JOIN companies parent ON parent.id = c.parent_company_id
           LEFT JOIN company_subscriptions s ON s.id = (
             SELECT s2.id FROM company_subscriptions s2 WHERE s2.company_id = c.id ORDER BY s2.id DESC LIMIT 1
           )
           LEFT JOIN subscription_plans p ON p.id = s.plan_id
          ORDER BY COALESCE(c.parent_company_id, c.id) ASC, c.parent_company_id IS NOT NULL ASC, c.id ASC`,
      ).all<Record<string, unknown>>(),
      db().prepare(
        `SELECT COALESCE(SUM(CASE WHEN status = 'paid' THEN amount ELSE 0 END), 0) AS total_collected,
                COALESCE(SUM(CASE WHEN status = 'pending' THEN amount ELSE 0 END), 0) AS total_pending,
                COUNT(CASE WHEN status = 'paid' THEN 1 END) AS paid_count
           FROM subscription_payments`,
      ).first<{ total_collected: number; total_pending: number; paid_count: number }>(),
      db().prepare(
        `SELECT pay.id, pay.amount, pay.currency, pay.status, pay.payment_method, pay.reference_no, pay.paid_at, pay.created_at,
                c.name AS company_name, p.name AS plan_name
           FROM subscription_payments pay
           JOIN companies c ON c.id = pay.company_id
           JOIN subscription_plans p ON p.id = pay.plan_id
          ORDER BY pay.id DESC
          LIMIT 8`,
      ).all<Record<string, unknown>>(),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const inSevenDays = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    let activeSubs = 0;
    let trialSubs = 0;
    let expiredSubs = 0;
    let suspendedSubs = 0;
    let renewalsDue = 0;
    let attentionSubs = 0;
    let mrrEstimate = 0;

    const groupTotals = new Map<number, number>();
    const groupExtras = new Map<number, number>();
    for (const r of subRows.results || []) {
      const cid = Number(r.company_id);
      const rootId = r.parent_company_id != null ? Number(r.parent_company_id) : cid;
      groupTotals.set(rootId, (groupTotals.get(rootId) || 0) + Number(r.active_employees ?? 0));
      groupExtras.set(rootId, (groupExtras.get(rootId) || 0) + Math.max(0, Number(r.extra_employees ?? 0)));
    }

    const companies = (subRows.results || []).map(r => {
      const cid = Number(r.company_id);
      const parentCompanyId = r.parent_company_id == null ? null : Number(r.parent_company_id);
      const rootId = parentCompanyId ?? cid;
      const rawStatus = r.sub_status ? String(r.sub_status) : 'none';
      const endsAt = r.ends_at ? String(r.ends_at) : null;
      const effectiveStatus = endsAt && endsAt < today && (rawStatus === 'active' || rawStatus === 'trial') ? 'expired' : rawStatus;
      const price = Number(r.price ?? 0);
      const period = String(r.billing_period || 'monthly');

      if (effectiveStatus === 'active') {
        activeSubs++;
        mrrEstimate += period === 'annual' ? Math.round(price / 12) : period === 'quarterly' ? Math.round(price / 3) : price;
        if (endsAt && endsAt >= today && endsAt <= inSevenDays) renewalsDue++;
      } else if (effectiveStatus === 'trial') {
        trialSubs++;
        if (endsAt && endsAt >= today && endsAt <= inSevenDays) renewalsDue++;
      } else {
        attentionSubs++;
        if (effectiveStatus === 'expired') expiredSubs++;
        if (effectiveStatus === 'suspended') suspendedSubs++;
      }

      return {
        companyId: Number(r.company_id),
        companyName: String(r.company_name),
        companyActive: Boolean(r.company_active),
        focalPersonName: r.focal_person_name ? String(r.focal_person_name) : null,
        focalPersonEmail: r.focal_person_email ? String(r.focal_person_email) : null,
        subscriptionId: r.sub_id ? Number(r.sub_id) : null,
        planId: r.plan_id ? Number(r.plan_id) : null,
        planName: r.plan_name ? String(r.plan_name) : 'Unassigned',
        planCode: r.plan_code ? String(r.plan_code) : null,
        status: effectiveStatus,
        billingPeriod: period,
        price,
        currency: String(r.currency || 'PKR'),
        startsAt: r.starts_at ? String(r.starts_at) : null,
        endsAt,
        maxEmployees: Number(r.max_employees ?? 0) > 0
          ? Number(r.max_employees ?? 0) + (r.plan_code === 'enterprise' ? (groupExtras.get(rootId) ?? 0) : Math.max(0, Number(r.extra_employees ?? 0)))
          : 0,
        activeEmployees: Number(r.active_employees ?? 0),
        groupActiveEmployees: groupTotals.get(rootId) ?? Number(r.active_employees ?? 0),
        parentCompanyId,
        parentCompanyName: r.parent_company_name ? String(r.parent_company_name) : null,
        adminCount: Number(r.admin_count ?? 0),
        featuresCount: parsePlanFeatures(r.features_json).length,
      };
    });

    return NextResponse.json({
      kpis: {
        totalCompanies: Number(compStats?.total ?? 0),
        activeCompanies: Number(compStats?.active ?? 0),
        activeSubscriptions: activeSubs,
        trialSubscriptions: trialSubs,
        expiredSubscriptions: expiredSubs,
        suspendedSubscriptions: suspendedSubs,
        renewalsDue,
        attentionSubscriptions: attentionSubs,
        totalEmployees: Number(empStats?.total ?? 0),
        totalCompanyAdmins: Number(adminStats?.total ?? 0),
        mrrEstimate,
        totalCollected: Number(payStats?.total_collected ?? 0),
        totalPending: Number(payStats?.total_pending ?? 0),
        paidCount: Number(payStats?.paid_count ?? 0),
      },
      companies,
      recentPayments: (recentPayments.results || []).map(p => ({
        id: Number(p.id),
        companyName: String(p.company_name),
        planName: String(p.plan_name),
        amount: Number(p.amount ?? 0),
        currency: String(p.currency || 'PKR'),
        status: String(p.status),
        paymentMethod: String(p.payment_method || 'manual'),
        referenceNo: p.reference_no ? String(p.reference_no) : null,
        paidAt: p.paid_at ? String(p.paid_at) : null,
      })),
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message || 'Failed to load overview.' }, { status: 500 });
  }
}
