import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import {
  BILLING_PERIODS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PLAN_MODULES,
  SUBSCRIPTION_STATUSES,
  addBillingPeriod,
  parsePlanFeatures,
  type BillingPeriod,
  type CompanyEntitlement,
  type SubscriptionStatus,
} from './constants';

export {
  BILLING_PERIODS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PLAN_MODULES,
  SUBSCRIPTION_STATUSES,
  addBillingPeriod,
  parsePlanFeatures,
  type BillingPeriod,
  type CompanyEntitlement,
  type SubscriptionStatus,
};

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

export async function loadCompanyEntitlement(
  companyId: number | null | undefined,
  skipParentCheck = false,
): Promise<CompanyEntitlement | null> {
  if (companyId == null || !Number.isFinite(Number(companyId))) return null;
  const cid = Number(companyId);

  if (!skipParentCheck) {
    const pRow = await db()
      .prepare('SELECT parent_company_id FROM companies WHERE id = ?')
      .bind(cid)
      .first<{ parent_company_id: number | null }>()
      .catch(() => null);
    if (pRow?.parent_company_id != null) {
      const parentEnt = await loadCompanyEntitlement(Number(pRow.parent_company_id), true);
      // If parent company downgraded from Enterprise or is blocked/expired, subcompanies inherit parent's restrictions.
      if (parentEnt && (parentEnt.isBlocked || parentEnt.planCode !== 'enterprise')) {
        return {
          ...parentEnt,
          companyId: cid,
        };
      }
    }
  }

  const row = await db()
    .prepare(
      `SELECT s.id AS sub_id, s.plan_id, s.status, s.billing_period, s.price, s.currency, s.extra_employees,
              s.starts_at, s.ends_at,
              p.code AS plan_code, p.name AS plan_name, p.max_employees, p.extra_employee_price, p.max_branches, p.max_admins, p.max_devices, p.features_json, p.is_active AS plan_active
         FROM company_subscriptions s
         JOIN subscription_plans p ON p.id = s.plan_id
        WHERE s.company_id = ?
        ORDER BY s.id DESC
        LIMIT 1`,
    )
    .bind(cid)
    .first<{
      sub_id: number;
      plan_id: number;
      status: string;
      billing_period: string;
      price: number;
      currency: string;
      extra_employees: number;
      starts_at: string;
      ends_at: string;
      plan_code: string;
      plan_name: string;
      max_employees: number;
      extra_employee_price: number;
      max_branches: number;
      max_admins: number;
      max_devices: number;
      features_json: string;
      plan_active: number;
    }>()
    .catch((err) => {
      console.error('[loadCompanyEntitlement] query failed for companyId', cid, err);
      return null;
    });

  if (!row) {
    return {
      companyId: cid,
      hasSubscription: false,
      subscriptionId: null,
      planId: null,
      planCode: null,
      planName: null,
      status: 'none',
      billingPeriod: null,
      price: 0,
      currency: 'PKR',
      startsAt: null,
      endsAt: null,
      maxEmployees: 0,
      baseMaxEmployees: 0,
      extraEmployees: 0,
      extraEmployeePrice: 0,
      maxBranches: 0,
      maxAdmins: 0,
      maxDevices: 0,
      allowedPages: [],
      isBlocked: true,
      blockReason: 'No active subscription plan is assigned to this company. Contact the Super Admin.',
    };
  }

  const today = new Date().toISOString().slice(0, 10);
  const rawStatus = String(row.status || 'active').toLowerCase() as SubscriptionStatus;
  const isExpiredByDate = Boolean(row.ends_at && row.ends_at < today && (rawStatus === 'active' || rawStatus === 'trial'));
  const effectiveStatus: SubscriptionStatus = isExpiredByDate ? 'expired' : rawStatus;

  const isPaidOrTrial = effectiveStatus === 'active' || effectiveStatus === 'trial';
  const features = isPaidOrTrial ? parsePlanFeatures(row.features_json) : [];

  let blockReason: string | null = null;
  if (effectiveStatus === 'suspended') blockReason = 'Your company subscription is suspended. Please contact the Super Admin.';
  else if (effectiveStatus === 'cancelled') blockReason = 'Your company subscription has been cancelled. Please contact the Super Admin.';
  else if (effectiveStatus === 'expired') blockReason = `Your ${row.plan_name} subscription expired on ${row.ends_at}. Please renew with the Super Admin.`;
  else if (effectiveStatus === 'past_due') blockReason = 'Your company subscription payment is past due. Please settle the invoice to restore access.';

  const baseMaxEmployees = Number(row.max_employees ?? 0);
  const extraEmployees = Number(row.extra_employees ?? 0);
  const effectiveMaxEmployees = baseMaxEmployees > 0 ? baseMaxEmployees + Math.max(0, extraEmployees) : 0;

  return {
    companyId: cid,
    hasSubscription: true,
    subscriptionId: Number(row.sub_id),
    planId: Number(row.plan_id),
    planCode: row.plan_code,
    planName: row.plan_name,
    status: effectiveStatus,
    billingPeriod: (row.billing_period as BillingPeriod) || 'monthly',
    price: Number(row.price ?? 0),
    currency: row.currency || 'PKR',
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    maxEmployees: effectiveMaxEmployees,
    baseMaxEmployees,
    extraEmployees,
    extraEmployeePrice: Number(row.extra_employee_price ?? 0),
    maxBranches: Number(row.max_branches ?? 0),
    maxAdmins: Number(row.max_admins ?? 0),
    maxDevices: Number(row.max_devices ?? 0),
    allowedPages: features,
    isBlocked: !isPaidOrTrial,
    blockReason,
  };
}

export async function checkEmployeeLimit(
  companyId: number,
  additionalCount = 1,
): Promise<{
  allowed: boolean;
  current: number;
  max: number;
  planName: string | null;
  extraEmployeePrice: number;
  currency: string;
  reason?: 'group_limit' | 'allocated_limit';
  allocatedSlots?: number | null;
  groupCurrent?: number;
  groupMax?: number;
}> {
  const ent = await loadCompanyEntitlement(companyId);
  if (!ent || ent.isBlocked) {
    return {
      allowed: false,
      current: 0,
      max: ent?.maxEmployees ?? 0,
      planName: ent?.planName ?? null,
      extraEmployeePrice: ent?.extraEmployeePrice ?? 0,
      currency: ent?.currency ?? 'USD',
    };
  }

  if (ent.planCode === 'enterprise') {
    const grp = await db()
      .prepare('SELECT COALESCE(parent_company_id, id) AS root_id FROM companies WHERE id = ?')
      .bind(companyId)
      .first<{ root_id: number }>()
      .catch(() => null);
    const rootId = Number(grp?.root_id ?? companyId);
    let effectiveEnt = ent;
    if (rootId !== companyId) {
      const rootEnt = await loadCompanyEntitlement(rootId, true);
      if (rootEnt && !rootEnt.isBlocked) effectiveEnt = rootEnt;
    }
    const extraRow = await db()
      .prepare(
        `SELECT COALESCE(SUM(COALESCE(s.extra_employees, 0)), 0) AS extra_total
           FROM companies c
           LEFT JOIN company_subscriptions s ON s.id = (
             SELECT s2.id FROM company_subscriptions s2 WHERE s2.company_id = c.id ORDER BY s2.id DESC LIMIT 1
           )
          WHERE c.id = ? OR c.parent_company_id = ?`,
      )
      .bind(rootId, rootId)
      .first<{ extra_total: number }>()
      .catch(() => null);
    const groupMax =
      effectiveEnt.baseMaxEmployees > 0
        ? effectiveEnt.baseMaxEmployees + Math.max(0, Number(extraRow?.extra_total ?? effectiveEnt.extraEmployees))
        : 0;

    if (!groupMax || groupMax <= 0) {
      return {
        allowed: true,
        current: 0,
        max: 0,
        planName: effectiveEnt.planName,
        extraEmployeePrice: effectiveEnt.extraEmployeePrice,
        currency: effectiveEnt.currency,
      };
    }

    const groupRows = (
      await db()
        .prepare(
          `SELECT c.id, c.allocated_employees,
                  (SELECT COUNT(*) FROM employees e
                    WHERE e.company_id = c.id
                      AND lower(e.status) NOT IN ('terminated', 'resigned', 'inactive')) AS active_cnt
             FROM companies c
            WHERE c.id = ? OR c.parent_company_id = ?`,
        )
        .bind(rootId, rootId)
        .all<{ id: number; allocated_employees: number | null; active_cnt: number }>()
    ).results ?? [];

    const groupCurrent = groupRows.reduce((sum, r) => sum + Number(r.active_cnt ?? 0), 0);
    const target = groupRows.find(r => Number(r.id) === companyId);
    const targetActive = Number(target?.active_cnt ?? 0);
    const allocatedSlots = target?.allocated_employees == null ? null : Number(target.allocated_employees);
    const groupOk = groupCurrent + additionalCount <= groupMax;

    if (allocatedSlots != null) {
      const slotOk = targetActive + additionalCount <= allocatedSlots;
      const allowed = groupOk && slotOk;
      return {
        allowed,
        current: slotOk ? groupCurrent : targetActive,
        max: slotOk ? groupMax : allocatedSlots,
        planName: effectiveEnt.planName,
        extraEmployeePrice: effectiveEnt.extraEmployeePrice,
        currency: effectiveEnt.currency,
        reason: !slotOk ? 'allocated_limit' : !groupOk ? 'group_limit' : undefined,
        allocatedSlots,
        groupCurrent,
        groupMax,
      };
    }

    const reservedByOthers = groupRows
      .filter(r => Number(r.id) !== companyId)
      .reduce((sum, r) => {
        const act = Number(r.active_cnt ?? 0);
        const alloc = r.allocated_employees == null ? 0 : Number(r.allocated_employees);
        return sum + Math.max(act, alloc);
      }, 0);
    const remainingPool = Math.max(0, groupMax - reservedByOthers);
    const unallocatedOk = targetActive + additionalCount <= remainingPool;
    const allowed = groupOk && unallocatedOk;

    return {
      allowed,
      current: !unallocatedOk && groupOk ? targetActive : groupCurrent,
      max: !unallocatedOk && groupOk ? remainingPool : groupMax,
      planName: effectiveEnt.planName,
      extraEmployeePrice: effectiveEnt.extraEmployeePrice,
      currency: effectiveEnt.currency,
      reason: !allowed ? (!unallocatedOk && groupOk ? 'allocated_limit' : 'group_limit') : undefined,
      allocatedSlots: null,
      groupCurrent,
      groupMax,
    };
  }

  const effectiveMax = ent.maxEmployees;
  if (!effectiveMax || effectiveMax <= 0) {
    return {
      allowed: true,
      current: 0,
      max: 0,
      planName: ent.planName,
      extraEmployeePrice: ent.extraEmployeePrice,
      currency: ent.currency,
    };
  }
  const row = await db()
    .prepare(`SELECT COUNT(*) AS cnt FROM employees WHERE company_id = ? AND lower(status) NOT IN ('terminated', 'resigned', 'inactive')`)
    .bind(companyId)
    .first<{ cnt: number }>();
  const current = Number(row?.cnt ?? 0);
  return {
    allowed: current + additionalCount <= effectiveMax,
    current,
    max: effectiveMax,
    planName: ent.planName,
    extraEmployeePrice: ent.extraEmployeePrice,
    currency: ent.currency,
  };
}

export async function checkBranchLimit(companyId: number, branchName: string | null | undefined): Promise<{ allowed: boolean; current: number; max: number; planName: string | null }> {
  const b = String(branchName || '').trim();
  const ent = await loadCompanyEntitlement(companyId);
  if (!ent || ent.isBlocked) {
    return { allowed: false, current: 0, max: ent?.maxBranches ?? 0, planName: ent?.planName ?? null };
  }
  if (!b || !ent.maxBranches || ent.maxBranches <= 0) {
    return { allowed: true, current: 0, max: ent.maxBranches, planName: ent.planName };
  }
  const [empRows, branchRows] = await Promise.all([
    db()
      .prepare(`SELECT DISTINCT lower(TRIM(branch)) AS b FROM employees WHERE company_id = ? AND branch IS NOT NULL AND TRIM(branch) != ''`)
      .bind(companyId)
      .all<{ b: string }>(),
    db()
      .prepare(`SELECT DISTINCT lower(TRIM(name)) AS b FROM company_branches WHERE company_id = ?`)
      .bind(companyId)
      .all<{ b: string }>()
      .catch(() => ({ results: [] as { b: string }[] })),
  ]);
  const existing = new Set([
    ...(empRows.results || []).map(r => r.b),
    ...(branchRows.results || []).map(r => r.b),
  ]);
  const allowed = existing.has(b.toLowerCase()) || existing.size < ent.maxBranches;
  return {
    allowed,
    current: existing.size,
    max: ent.maxBranches,
    planName: ent.planName,
  };
}

export async function checkAdminLimit(companyId: number): Promise<{ allowed: boolean; current: number; max: number; planName: string | null }> {
  const ent = await loadCompanyEntitlement(companyId);
  if (!ent || ent.isBlocked) {
    return { allowed: false, current: 0, max: ent?.maxAdmins ?? 0, planName: ent?.planName ?? null };
  }
  if (!ent.maxAdmins || ent.maxAdmins <= 0) {
    return { allowed: true, current: 0, max: 0, planName: ent.planName };
  }
  const row = await db()
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE company_id = ? AND role = 'company_admin' AND is_active = 1`)
    .bind(companyId)
    .first<{ cnt: number }>();
  const current = Number(row?.cnt ?? 0);
  return {
    allowed: current < ent.maxAdmins,
    current,
    max: ent.maxAdmins,
    planName: ent.planName,
  };
}

export async function checkDeviceLimit(companyId: number): Promise<{ allowed: boolean; current: number; max: number; planName: string | null }> {
  const ent = await loadCompanyEntitlement(companyId);
  if (!ent || ent.isBlocked || !ent.allowedPages.includes('Biometric Devices')) {
    return { allowed: false, current: 0, max: ent?.maxDevices ?? 0, planName: ent?.planName ?? null };
  }
  if (!ent.maxDevices || ent.maxDevices <= 0) {
    return { allowed: true, current: 0, max: 0, planName: ent.planName };
  }
  const row = await db()
    .prepare(`SELECT COUNT(*) AS cnt FROM biometric_devices WHERE company_id = ? AND is_enabled = 1`)
    .bind(companyId)
    .first<{ cnt: number }>();
  const current = Number(row?.cnt ?? 0);
  return {
    allowed: current < ent.maxDevices,
    current,
    max: ent.maxDevices,
    planName: ent.planName,
  };
}
