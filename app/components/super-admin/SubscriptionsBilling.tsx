'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import type { PlanItem } from './PlansManager';
import { BILLING_PERIODS, PAYMENT_METHODS, PAYMENT_STATUSES, SUBSCRIPTION_STATUSES, addBillingPeriod, type BillingPeriod } from '@/app/lib/saas/constants';
import { Metric, PageHeader } from '@/app/components/common/UI';
import { Icon, RowMenu, StatusBadge, Tabs, useConfirm, usePasswordConfirm, type RowMenuItem } from '@/app/components/common/ui-kit';
import { apiFetch } from '@/app/lib/leave/csrf-client';

type SubRow = {
  companyId: number;
  companyName: string;
  companyActive: boolean;
  focalPersonName: string | null;
  focalPersonEmail: string | null;
  phone: string | null;
  subscriptionId: number | null;
  planId: number | null;
  planName: string | null;
  status: string;
  billingPeriod: string;
  price: number;
  currency: string;
  startsAt: string | null;
  endsAt: string | null;
  autoRenew: boolean;
  notes: string;
  maxEmployees: number;
  baseMaxEmployees: number;
  extraEmployees: number;
  extraEmployeePrice: number;
  maxBranches: number;
  activeEmployees: number;
  groupActiveEmployees?: number;
  parentCompanyId?: number | null;
  parentCompanyName?: string | null;
  admins: { id: number; email: string; displayName: string | null; isActive: boolean }[];
};

type PaymentRow = {
  id: number;
  companyId: number;
  companyName: string;
  subscriptionId: number;
  planId: number;
  planName: string;
  amount: number;
  currency: string;
  status: string;
  paymentMethod: string;
  referenceNo: string;
  paidAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  notes: string;
};

type ShareCredentials = {
  companyName: string;
  email: string;
  password: string;
  planName: string;
  billingPeriod: string;
  price: number;
  currency: string;
  status: string;
  startsAt: string;
  endsAt: string;
  mustChangePassword: boolean;
};

function generateStrongPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits + '!@#$';
  const pick = (s: string) => s[Math.floor(Math.random() * s.length)];
  const chars = [pick(upper), pick(upper), pick(lower), pick(lower), pick(digits), pick(digits)];
  for (let i = 0; i < 6; i++) chars.push(pick(all));
  return chars.sort(() => Math.random() - 0.5).join('');
}

function getInitials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'CO';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function SubscriptionsBilling({
  flash,
  onNewCompany,
}: {
  flash: (s: string) => void;
  onNewCompany: () => void;
}) {
  const [tab, setTab] = useState<'subscriptions' | 'payments'>('subscriptions');
  const [subs, setSubs] = useState<SubRow[]>([]);
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals
  const [assignModal, setAssignModal] = useState<{
    companyId: number;
    companyName: string;
    planId: number;
    billingPeriod: string;
    status: string;
    price: string;
    endsAt: string;
    recordPayment: boolean;
    paymentMethod: string;
    referenceNo: string;
    notes: string;
  } | null>(null);

  const [payModal, setPayModal] = useState<{
    companyId: number;
    companyName: string;
    subscriptionId: number | null;
    planId: number | null;
    amount: number;
    currency: string;
    status: string;
    paymentMethod: string;
    referenceNo: string;
    paidAt: string;
    notes: string;
  } | null>(null);

  const [adminModal, setAdminModal] = useState<{
    companyId: number;
    companyName: string;
    email: string;
    displayName: string;
    password: string;
  } | null>(null);

  const [onboardModal, setOnboardModal] = useState<{
    companyMode: 'new' | 'existing';
    companyId: number;
    companyName: string;
    phone: string;
    address: string;
    website: string;
    displayName: string;
    email: string;
    password: string;
    mustChangePassword: boolean;
    planId: number;
    billingPeriod: string;
    status: string;
    startsAt: string;
    endsAt: string;
    recordPayment: boolean;
    paymentMethod: string;
    referenceNo: string;
  } | null>(null);
  const [onboardError, setOnboardError] = useState('');
  const [sharedCreds, setSharedCreds] = useState<ShareCredentials | null>(null);
  const [expiringCount, setExpiringCount] = useState(0);
  const [sendingReminders, setSendingReminders] = useState(false);
  const [extraModal, setExtraModal] = useState<{
    subscriptionId: number;
    companyName: string;
    unitRate: number;
    currency: string;
    currentMax: number;
    addSlots: number;
    paymentMethod: string;
    referenceNo: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [confirm, confirmNode] = useConfirm();
  const [confirmWithPassword, passwordConfirmNode] = usePasswordConfirm();

  const filteredSubs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return subs.filter(s => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.companyName.toLowerCase().includes(q) ||
        (s.focalPersonEmail || '').toLowerCase().includes(q) ||
        (s.planName || '').toLowerCase().includes(q) ||
        s.admins.some(a => a.email.toLowerCase().includes(q))
      );
    });
  }, [subs, search, statusFilter]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter(p => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.companyName.toLowerCase().includes(q) ||
        p.planName.toLowerCase().includes(q) ||
        `pay-${p.id}`.includes(q) ||
        (p.referenceNo || '').toLowerCase().includes(q)
      );
    });
  }, [payments, search, statusFilter]);

  const activeSubsCount = subs.filter(s => s.status === 'active').length;
  const trialSubsCount = subs.filter(s => s.status === 'trial').length;
  const totalActiveEmployees = subs.reduce((acc, s) => acc + (s.activeEmployees || 0), 0);
  const paidPaymentsCount = payments.filter(p => p.status === 'paid').length;

  const loadAll = async (showSpinner = true) => {
    if (showSpinner) setLoading(true);
    try {
      const [sRes, pRes, payRes, remRes] = await Promise.all([
        fetch('/api/super-admin/subscriptions', { cache: 'no-store' }),
        fetch('/api/super-admin/plans', { cache: 'no-store' }),
        fetch('/api/super-admin/payments', { cache: 'no-store' }),
        fetch('/api/super-admin/subscriptions/reminders?days=5', { cache: 'no-store' }),
      ]);
      const [sD, pD, payD, remD] = await Promise.all([
        sRes.json() as Promise<{ subscriptions?: SubRow[] }>,
        pRes.json() as Promise<{ plans?: PlanItem[] }>,
        payRes.json() as Promise<{ payments?: PaymentRow[] }>,
        remRes.json().catch(() => ({ expiring: [] })) as Promise<{ expiring?: { alreadyReminded?: boolean }[] }>,
      ]);
      setSubs(sD.subscriptions || []);
      setPlans(pD.plans || []);
      setPayments(payD.payments || []);
      setExpiringCount((remD.expiring || []).filter(x => !x.alreadyReminded).length);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const id = setTimeout(() => { void loadAll(false); }, 0);
    return () => clearTimeout(id);
  }, []);

  const openAssign = (row: SubRow) => {
    const defaultPlan = plans.find(p => p.id === row.planId) || plans[0];
    setAssignModal({
      companyId: row.companyId,
      companyName: row.companyName,
      planId: defaultPlan?.id || 0,
      billingPeriod: row.billingPeriod || 'monthly',
      status: row.status === 'none' ? 'active' : row.status,
      price: '',
      endsAt: row.endsAt || '',
      recordPayment: true,
      paymentMethod: 'bank_transfer',
      referenceNo: '',
      notes: '',
    });
  };

  const submitAssign = async (e: FormEvent) => {
    e.preventDefault();
    if (!assignModal) return;
    setSaving(true);
    try {
      const r = await fetch('/api/super-admin/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(assignModal),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) return flash(d.error || 'Failed to update subscription.');
      flash(`Subscription updated for ${assignModal.companyName}.`);
      setAssignModal(null);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const quickRenew = async (row: SubRow) => {
    if (!row.subscriptionId) return openAssign(row);
    const r = await fetch('/api/super-admin/subscriptions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: row.subscriptionId, action: 'renew', recordPayment: true }),
    });
    const d = (await r.json()) as { endsAt?: string; error?: string };
    if (!r.ok) return flash(d.error || 'Could not renew subscription.');
    flash(`${row.companyName} renewed until ${d.endsAt}.`);
    await loadAll();
  };

  const submitExtraSlots = async (e: FormEvent) => {
    e.preventDefault();
    if (!extraModal) return;
    setSaving(true);
    try {
      const r = await fetch('/api/super-admin/subscriptions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: extraModal.subscriptionId,
          action: 'add_extra_employees',
          addSlots: extraModal.addSlots,
          paymentMethod: extraModal.paymentMethod,
          referenceNo: extraModal.referenceNo,
          recordPayment: true,
        }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) return flash(d.error || 'Could not add extra employee slots.');
      flash(`Added +${extraModal.addSlots} employee slots to ${extraModal.companyName}.`);
      setExtraModal(null);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const quickStatus = async (row: SubRow, nextStatus: string) => {
    if (!row.subscriptionId) return openAssign(row);
    const r = await fetch('/api/super-admin/subscriptions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: row.subscriptionId, status: nextStatus }),
    });
    const d = (await r.json()) as { error?: string };
    if (!r.ok) return flash(d.error || 'Could not update status.');
    flash(`${row.companyName} subscription marked ${nextStatus}.`);
    await loadAll();
  };

  const deleteCompany = async (row: SubRow) => {
    if (row.activeEmployees > 0) {
      flash(`Cannot delete "${row.companyName}" — ${row.activeEmployees} active employee(s) are assigned.`);
      return;
    }
    const password = await confirmWithPassword({
      title: `Delete "${row.companyName}"?`,
      message: 'This permanently removes the company and its subscription/payment history from HRM.',
      confirmLabel: 'Delete Company',
      danger: true,
    });
    if (!password) return;
    try {
      let res = await apiFetch(`/api/companies?id=${row.companyId}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      let data = (await res.json().catch(() => ({}))) as { error?: string; needsLoginConfirm?: boolean; logins?: string[] };
      if (res.status === 409 && data.needsLoginConfirm) {
        if (!(await confirm({
          title: 'Also delete these logins?',
          message: <>&quot;{row.companyName}&quot; has these HRM logins. They will no longer be able to sign in:<br /><b>{(data.logins || []).join(', ')}</b></>,
          confirmLabel: 'Delete logins too',
          danger: true,
        }))) return;
        res = await apiFetch(`/api/companies?id=${row.companyId}&deleteLogins=1`, {
          method: 'DELETE',
          body: JSON.stringify({ password }),
        });
        data = (await res.json().catch(() => ({}))) as { error?: string };
      }
      if (!res.ok) {
        flash(data.error || 'Company could not be deleted.');
        return;
      }
      flash(`Company "${row.companyName}" deleted.`);
      await loadAll();
    } catch {
      flash('Could not reach the server. Company not deleted.');
    }
  };

  const submitPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payModal) return;
    setSaving(true);
    try {
      const r = await fetch('/api/super-admin/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payModal),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) return flash(d.error || 'Could not record payment.');
      flash(`Payment recorded for ${payModal.companyName}.`);
      setPayModal(null);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const submitNewAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminModal) return;
    setSaving(true);
    try {
      const r = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: adminModal.email,
          displayName: adminModal.displayName,
          password: adminModal.password,
          role: 'company_admin',
          companyId: adminModal.companyId,
        }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) return flash(d.error || 'Could not create Company Admin.');
      flash(`Company Admin created for ${adminModal.companyName}.`);
      setAdminModal(null);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const openOnboard = () => {
    const firstPlan = plans.find(p => p.isActive) || plans[0];
    const today = new Date().toISOString().slice(0, 10);
    setOnboardError('');
    setSharedCreds(null);
    setOnboardModal({
      companyMode: 'new',
      companyId: subs[0]?.companyId || 0,
      companyName: '',
      phone: '',
      address: '',
      website: '',
      displayName: '',
      email: '',
      password: generateStrongPassword(),
      mustChangePassword: true,
      planId: firstPlan?.id || 0,
      billingPeriod: 'monthly',
      status: 'active',
      startsAt: today,
      endsAt: addBillingPeriod(today, 'monthly'),
      recordPayment: true,
      paymentMethod: 'bank_transfer',
      referenceNo: '',
    });
  };

  const submitOnboard = async (e: FormEvent) => {
    e.preventDefault();
    if (!onboardModal) return;
    setOnboardError('');
    setSaving(true);
    try {
      const r = await fetch('/api/super-admin/onboard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(onboardModal),
      });
      const d = (await r.json()) as { credentials?: ShareCredentials; error?: string };
      if (!r.ok) {
        setOnboardError(d.error || 'Could not create subscriber.');
        return;
      }
      flash(`Subscriber account created for ${d.credentials?.companyName || 'buyer'}.`);
      setOnboardModal(null);
      if (d.credentials) setSharedCreds(d.credentials);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const sendFiveDayReminders = async () => {
    setSendingReminders(true);
    try {
      const r = await fetch('/api/super-admin/subscriptions/reminders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: 5 }),
      });
      const d = (await r.json()) as { processed?: number; results?: { sent: number; failed: number; companyName: string }[]; error?: string };
      if (!r.ok) return flash(d.error || 'Could not send expiry reminders.');
      const sentTotal = (d.results || []).reduce((acc, x) => acc + x.sent, 0);
      flash(d.processed ? `Processed ${d.processed} expiring tenant(s): ${sentTotal} email(s) sent.` : 'No pending 5-day expiry reminders.');
      await loadAll();
    } finally {
      setSendingReminders(false);
    }
  };

  const buildInviteText = (c: ShareCredentials) => {
    const url = typeof window !== 'undefined' ? window.location.origin : '';
    return [
      `Welcome to HRM Portal — ${c.companyName}`,
      ``,
      `Your ${c.planName} (${c.billingPeriod}) subscription is ${c.status} (valid until ${c.endsAt}).`,
      ``,
      `Login URL: ${url}`,
      `Email: ${c.email}`,
      `Password: ${c.password}`,
      c.mustChangePassword ? `(You will be asked to set a new password on first login.)` : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const getRowActions = (s: SubRow): RowMenuItem[] => [
    {
      label: 'Change Plan',
      icon: 'edit',
      onClick: () => openAssign(s),
    },
    {
      label: '+ Extra Employees',
      icon: 'users',
      hidden: !(s.subscriptionId && s.maxEmployees > 0),
      onClick: () =>
        setExtraModal({
          subscriptionId: s.subscriptionId!,
          companyName: s.companyName,
          unitRate: s.extraEmployeePrice || 0,
          currency: s.currency || 'USD',
          currentMax: s.maxEmployees,
          addSlots: 5,
          paymentMethod: 'bank_transfer',
          referenceNo: '',
        }),
    },
    {
      label: 'Renew Subscription',
      icon: 'refresh',
      hidden: !s.subscriptionId,
      onClick: () => quickRenew(s),
    },
    {
      label: 'Record Payment',
      icon: 'card',
      hidden: !s.subscriptionId,
      onClick: () =>
        setPayModal({
          companyId: s.companyId,
          companyName: s.companyName,
          subscriptionId: s.subscriptionId,
          planId: s.planId,
          amount: s.price || 0,
          currency: s.currency || 'PKR',
          status: 'paid',
          paymentMethod: 'bank_transfer',
          referenceNo: '',
          paidAt: new Date().toISOString().slice(0, 10),
          notes: '',
        }),
    },
    {
      label: 'Add Company Admin',
      icon: 'user',
      onClick: () => setAdminModal({ companyId: s.companyId, companyName: s.companyName, email: '', displayName: '', password: '' }),
    },
    s.status === 'active' || s.status === 'trial'
      ? {
          label: 'Suspend',
          icon: 'x',
          danger: true,
          onClick: () => quickStatus(s, 'suspended'),
        }
      : {
          label: 'Activate',
          icon: 'check',
          onClick: () => quickStatus(s, 'active'),
        },
    {
      label: 'Delete Company',
      icon: 'trash',
      danger: true,
      onClick: () => deleteCompany(s),
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader
        eyebrow="SUPER ADMIN · BILLING"
        title="Companies, Subscriptions & Billing"
        desc="Assign paid plans, manage Company Admins, handle upgrades/downgrades, and track payments."
      >
        <button type="button" className="secondary-btn" disabled={sendingReminders} onClick={sendFiveDayReminders} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="bell" size={14} />
          {sendingReminders ? 'Sending…' : `5-Day Reminders${expiringCount > 0 ? ` (${expiringCount})` : ''}`}
        </button>
        <button type="button" className="secondary-btn" onClick={onNewCompany} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="building" size={14} />
          Register Company
        </button>
        <button type="button" className="primary-btn" onClick={openOnboard} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="plus" size={14} />
          New Subscriber & Login
        </button>
      </PageHeader>

      <section className="metrics" aria-label="Subscription summary">
        <Metric
          icon={<Icon name="building" size={18} />}
          title="Total Companies"
          value={String(subs.length)}
          trend={`${activeSubsCount} active · ${trialSubsCount} trial`}
          tone="blue"
        />
        <Metric
          icon={<Icon name="users" size={18} />}
          title="Active Employees"
          value={totalActiveEmployees.toLocaleString()}
          trend={`across ${subs.length} tenant${subs.length === 1 ? '' : 's'}`}
          tone="violet"
        />
        <Metric
          icon={<Icon name="clock" size={18} />}
          title="Expiring in 5 Days"
          value={String(expiringCount)}
          trend={expiringCount > 0 ? 'Needs renewal reminder' : 'All renewals on track'}
          tone="amber"
          warning={expiringCount > 0}
        />
        <Metric
          icon={<Icon name="card" size={18} />}
          title="Paid Invoices"
          value={String(paidPaymentsCount)}
          trend={`${payments.length} total ledger entries`}
          tone="green"
        />
      </section>

      <div className="panel" style={{ overflow: 'hidden' }}>
        <Tabs
          tabs={[
            { key: 'subscriptions', label: 'Companies & Subscriptions', badge: subs.length },
            { key: 'payments', label: 'Payment Ledger', badge: payments.length },
          ]}
          value={tab}
          onChange={k => { setTab(k); setStatusFilter('all'); }}
        />

        <div className="table-toolbar" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1 }}>
            <div className="inline-search" style={{ minWidth: 240, flex: '1 1 240px', maxWidth: 380 }}>
              <Icon name="search" size={14} />
              <input
                type="search"
                placeholder={tab === 'subscriptions' ? 'Search company, admin email, or plan…' : 'Search invoice #, company, plan, or reference…'}
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              {(tab === 'subscriptions' ? [...SUBSCRIPTION_STATUSES, 'none'] : PAYMENT_STATUSES).map(st => (
                <option key={st} value={st}>
                  {st.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => loadAll()}
            disabled={loading}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px' }}
          >
            <Icon name="refresh" size={13} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
            Loading subscriptions &amp; billing…
          </div>
        ) : tab === 'subscriptions' ? (
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Company Admins</th>
                  <th>Plan &amp; Quota</th>
                  <th>Status</th>
                  <th>Cycle &amp; Price</th>
                  <th>Period</th>
                  <th style={{ width: 64, textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredSubs.map(s => {
                  const usedForBar = s.groupActiveEmployees ?? s.activeEmployees;
                  const pct = s.maxEmployees > 0 ? Math.min(100, Math.round((usedForBar / s.maxEmployees) * 100)) : 0;
                  const barColor = pct >= 95 ? '#dc2626' : pct >= 80 ? '#d97706' : '#382665';
                  return (
                    <tr key={s.companyId}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 190 }}>
                          <span
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 9,
                              background: 'linear-gradient(135deg, #eef2ff, #dbeafe)',
                              color: '#1e3a8a',
                              display: 'grid',
                              placeItems: 'center',
                              fontWeight: 800,
                              fontSize: 11,
                              flexShrink: 0,
                              border: '1px solid #e2e8f0',
                            }}
                          >
                            {getInitials(s.companyName)}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 12.5, color: '#0f172a', lineHeight: 1.3 }}>{s.companyName}</strong>
                              {s.parentCompanyId && (
                                <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: '#eef2ff', color: '#382665', border: '1px solid #c7d2fe' }}>
                                  Sub-company{s.parentCompanyName ? ` of ${s.parentCompanyName}` : ''}
                                </span>
                              )}
                            </div>
                            <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>{s.focalPersonEmail || s.phone || 'No contact info'}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        {s.admins.length ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                            {s.admins.map(a => (
                              <span
                                key={a.id}
                                style={{
                                  fontSize: 11.5,
                                  color: a.isActive ? '#1e293b' : '#94a3b8',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                }}
                              >
                                <span
                                  style={{
                                    width: 6,
                                    height: 6,
                                    borderRadius: '50%',
                                    background: a.isActive ? '#16a34a' : '#cbd5e1',
                                    flexShrink: 0,
                                  }}
                                />
                                {a.email}
                                {!a.isActive && <span style={{ fontSize: 10, color: '#94a3b8' }}>(disabled)</span>}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ fontSize: 11.5, color: '#b45309', fontWeight: 600 }}>No Company Admin</span>
                        )}
                        <button
                          type="button"
                          className="link-button"
                          style={{ marginTop: 5, fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          onClick={() => setAdminModal({ companyId: s.companyId, companyName: s.companyName, email: '', displayName: '', password: '' })}
                        >
                          + Add Admin
                        </button>
                      </td>
                      <td>
                        <div style={{ minWidth: 165 }}>
                          <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>
                            {s.planName || 'No Plan'}{s.parentCompanyId ? ' (Shared)' : ''}
                          </strong>
                          <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>
                            {s.parentCompanyId ? (
                              <>
                                {s.activeEmployees} emp here · {s.groupActiveEmployees ?? s.activeEmployees}{s.maxEmployees > 0 ? ` / ${s.maxEmployees}` : ''} group total
                              </>
                            ) : (
                              <>
                                {s.groupActiveEmployees ?? s.activeEmployees}{s.maxEmployees > 0 ? ` / ${s.maxEmployees}` : ''} emp
                                {s.extraEmployees > 0 ? ` (+${s.extraEmployees} paid)` : ''} · {s.maxBranches > 0 ? `${s.maxBranches} branch${s.maxBranches === 1 ? '' : 'es'}` : 'Unlimited branches'}
                              </>
                            )}
                          </small>
                          {s.maxEmployees > 0 && (
                            <div style={{ marginTop: 5, height: 4, width: 120, background: '#e2e8f0', borderRadius: 99, overflow: 'hidden' }}>
                              <div style={{ width: `${pct}%`, height: '100%', background: barColor, borderRadius: 99 }} />
                            </div>
                          )}
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={s.status} label={s.status === 'none' ? 'No Plan' : undefined} />
                      </td>
                      <td>
                        <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>{s.currency} {s.price.toLocaleString()}</strong>
                        <small style={{ display: 'block', fontSize: 11, color: '#64748b', textTransform: 'capitalize', marginTop: 2 }}>{s.billingPeriod}</small>
                      </td>
                      <td>
                        <div style={{ fontSize: 11.5, color: '#334155', whiteSpace: 'nowrap' }}>
                          <div>{s.startsAt || '—'}</div>
                          <div style={{ color: '#64748b', fontSize: 11 }}>→ {s.endsAt || '—'}</div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <RowMenu items={getRowActions(s)} label={`Actions for ${s.companyName}`} />
                      </td>
                    </tr>
                  );
                })}
                {!filteredSubs.length && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#64748b', fontSize: 13 }}>
                      {subs.length ? 'No companies match your search or status filter.' : 'No companies found.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Company</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Method &amp; Reference</th>
                  <th>Status</th>
                  <th>Paid Date</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayments.map(p => (
                  <tr key={p.id}>
                    <td>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 8px',
                          borderRadius: 6,
                          background: '#f1f5f9',
                          color: '#0f172a',
                          fontSize: 11.5,
                          fontWeight: 700,
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                        }}
                      >
                        PAY-{p.id}
                      </span>
                      {(p.periodStart || p.periodEnd) && (
                        <small style={{ display: 'block', fontSize: 10.5, color: '#64748b', marginTop: 4, whiteSpace: 'nowrap' }}>
                          {p.periodStart || '—'} → {p.periodEnd || '—'}
                        </small>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 170 }}>
                        <span
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 8,
                            background: 'linear-gradient(135deg, #eef2ff, #dbeafe)',
                            color: '#1e3a8a',
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 800,
                            fontSize: 10.5,
                            flexShrink: 0,
                            border: '1px solid #e2e8f0',
                          }}
                        >
                          {getInitials(p.companyName)}
                        </span>
                        <strong style={{ fontSize: 12.5, color: '#0f172a' }}>{p.companyName}</strong>
                      </div>
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '3px 9px',
                          borderRadius: 999,
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          color: '#334155',
                          fontSize: 11.5,
                          fontWeight: 600,
                        }}
                      >
                        {p.planName}
                      </span>
                    </td>
                    <td>
                      <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>
                        {p.currency} {p.amount.toLocaleString()}
                      </strong>
                      {p.notes && (
                        <small style={{ display: 'block', fontSize: 10.5, color: '#64748b', marginTop: 2, maxWidth: 190, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.notes}>
                          {p.notes}
                        </small>
                      )}
                    </td>
                    <td>
                      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#1e293b', textTransform: 'capitalize' }}>
                        {p.paymentMethod.replace(/_/g, ' ')}
                      </span>
                      <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2, fontFamily: p.referenceNo ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined }}>
                        {p.referenceNo || 'No reference'}
                      </small>
                    </td>
                    <td><StatusBadge status={p.status} /></td>
                    <td style={{ fontSize: 12, color: '#334155', whiteSpace: 'nowrap' }}>{p.paidAt || '—'}</td>
                  </tr>
                ))}
                {!filteredPayments.length && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: '#64748b', fontSize: 13 }}>
                      {payments.length ? 'No payments match your search or status filter.' : 'No payments recorded yet.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {assignModal && (
        <div className="modal-backdrop" onClick={() => setAssignModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Upgrade / Assign Plan</p>
                <h2>{assignModal.companyName}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setAssignModal(null)}>✕</button>
            </div>
            <form onSubmit={submitAssign}>
              <div className="modal-body">
                <div className="form-grid">
                  <label className="field wide">
                    <span>Subscription Plan *</span>
                    <select value={assignModal.planId} onChange={e => setAssignModal({ ...assignModal, planId: Number(e.target.value) })}>
                      {plans.filter(p => p.isActive || p.id === assignModal.planId).map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.currency} {p.monthlyPrice.toLocaleString()}/mo · {p.maxEmployees > 0 ? `${p.maxEmployees} emp` : 'Unlimited'})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Billing Period</span>
                    <select value={assignModal.billingPeriod} onChange={e => setAssignModal({ ...assignModal, billingPeriod: e.target.value })}>
                      {BILLING_PERIODS.map(bp => <option key={bp} value={bp}>{bp}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Subscription Status</span>
                    <select value={assignModal.status} onChange={e => setAssignModal({ ...assignModal, status: e.target.value })}>
                      {SUBSCRIPTION_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Custom Price Override (optional)</span>
                    <input type="number" min={0} placeholder="Use plan default" value={assignModal.price} onChange={e => setAssignModal({ ...assignModal, price: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Expiry / End Date (optional)</span>
                    <input type="date" value={assignModal.endsAt} onChange={e => setAssignModal({ ...assignModal, endsAt: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Payment Reference</span>
                    <input type="text" placeholder="e.g. TXN-98421" value={assignModal.referenceNo} onChange={e => setAssignModal({ ...assignModal, referenceNo: e.target.value })} />
                  </label>
                  <label className="check-row wide" style={{ cursor: 'pointer' }}>
                    <input type="checkbox" checked={assignModal.recordPayment} onChange={e => setAssignModal({ ...assignModal, recordPayment: e.target.checked })} />
                    <span>Record initial payment now</span>
                  </label>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setAssignModal(null)}>Cancel</button>
                <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Saving…' : 'Save Subscription'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {payModal && (
        <div className="modal-backdrop" onClick={() => setPayModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Record Payment</p>
                <h2>{payModal.companyName}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setPayModal(null)}>✕</button>
            </div>
            <form onSubmit={submitPayment}>
              <div className="modal-body">
                <div className="form-grid">
                  <label className="field">
                    <span>Amount ({payModal.currency}) *</span>
                    <input type="number" required min={1} value={payModal.amount} onChange={e => setPayModal({ ...payModal, amount: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Status</span>
                    <select value={payModal.status} onChange={e => setPayModal({ ...payModal, status: e.target.value })}>
                      {PAYMENT_STATUSES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Payment Method</span>
                    <select value={payModal.paymentMethod} onChange={e => setPayModal({ ...payModal, paymentMethod: e.target.value })}>
                      {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Reference / Receipt No.</span>
                    <input type="text" value={payModal.referenceNo} onChange={e => setPayModal({ ...payModal, referenceNo: e.target.value })} placeholder="e.g. INV-2026-01" />
                  </label>
                  <label className="field">
                    <span>Paid Date</span>
                    <input type="date" value={payModal.paidAt} onChange={e => setPayModal({ ...payModal, paidAt: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Notes</span>
                    <input type="text" value={payModal.notes} onChange={e => setPayModal({ ...payModal, notes: e.target.value })} placeholder="Optional note" />
                  </label>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setPayModal(null)}>Cancel</button>
                <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Saving…' : 'Save Payment'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {adminModal && (
        <div className="modal-backdrop" onClick={() => setAdminModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Company Admin Account</p>
                <h2>Add Admin for {adminModal.companyName}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setAdminModal(null)}>✕</button>
            </div>
            <form onSubmit={submitNewAdmin}>
              <div className="modal-body">
                <div className="form-grid">
                  <label className="field wide">
                    <span>Display Name</span>
                    <input type="text" value={adminModal.displayName} onChange={e => setAdminModal({ ...adminModal, displayName: e.target.value })} placeholder="e.g. HR Manager" />
                  </label>
                  <label className="field wide">
                    <span>Login Email *</span>
                    <input type="email" required value={adminModal.email} onChange={e => setAdminModal({ ...adminModal, email: e.target.value })} placeholder="admin@company.com" />
                  </label>
                  <label className="field wide">
                    <span>Initial Password *</span>
                    <input type="password" required minLength={8} value={adminModal.password} onChange={e => setAdminModal({ ...adminModal, password: e.target.value })} placeholder="Minimum 8 characters" />
                  </label>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setAdminModal(null)}>Cancel</button>
                <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Creating…' : 'Create Company Admin'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {onboardModal && (
        <div className="modal-backdrop" onClick={() => setOnboardModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 660 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Buyer Onboarding</p>
                <h2>Create Subscriber Login & Package</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setOnboardModal(null)}>✕</button>
            </div>
            <form onSubmit={submitOnboard}>
              <div className="modal-body">
                {onboardError && (
                  <div style={{ marginBottom: 12, padding: '9px 12px', background: '#fef2f2', color: '#b91c1c', borderRadius: 8, fontSize: 12.5 }}>
                    {onboardError}
                  </div>
                )}
                <div className="form-grid">
                  <div className="field wide">
                    <span>Company *</span>
                    <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                      {(['new', 'existing'] as const).map(m => (
                        <label
                          key={m}
                          className="check-row"
                          style={{
                            cursor: 'pointer',
                            padding: '6px 12px',
                            borderRadius: 8,
                            border: `1px solid ${onboardModal.companyMode === m ? '#2563eb' : '#cbd5e1'}`,
                            background: onboardModal.companyMode === m ? '#eff6ff' : '#fff',
                            color: onboardModal.companyMode === m ? '#1d4ed8' : '#334155',
                            fontSize: 12.5,
                            fontWeight: onboardModal.companyMode === m ? 600 : 500,
                          }}
                        >
                          <input
                            type="radio"
                            name="companyMode"
                            checked={onboardModal.companyMode === m}
                            onChange={() => setOnboardModal({ ...onboardModal, companyMode: m })}
                          />
                          <span style={{ fontSize: 'inherit', fontWeight: 'inherit', color: 'inherit' }}>
                            {m === 'new' ? 'Create New Company' : 'Existing Company'}
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {onboardModal.companyMode === 'new' ? (
                    <>
                      <label className="field">
                        <span>Company Name *</span>
                        <input
                          type="text"
                          required
                          value={onboardModal.companyName}
                          onChange={e => setOnboardModal({ ...onboardModal, companyName: e.target.value })}
                          placeholder="e.g. Acme Pvt Ltd"
                        />
                      </label>
                      <label className="field">
                        <span>Company Phone</span>
                        <input
                          type="text"
                          value={onboardModal.phone}
                          onChange={e => setOnboardModal({ ...onboardModal, phone: e.target.value })}
                          placeholder="+92 300 0000000"
                        />
                      </label>
                      <label className="field">
                        <span>Company Address</span>
                        <input
                          type="text"
                          value={onboardModal.address}
                          onChange={e => setOnboardModal({ ...onboardModal, address: e.target.value })}
                          placeholder="City, Country"
                        />
                      </label>
                      <label className="field">
                        <span>Website (optional)</span>
                        <input
                          type="text"
                          value={onboardModal.website}
                          onChange={e => setOnboardModal({ ...onboardModal, website: e.target.value })}
                          placeholder="https://company.com"
                        />
                      </label>
                    </>
                  ) : (
                    <label className="field wide">
                      <span>Select Company *</span>
                      <select
                        value={onboardModal.companyId}
                        onChange={e => setOnboardModal({ ...onboardModal, companyId: Number(e.target.value) })}
                      >
                        {subs.map(s => (
                          <option key={s.companyId} value={s.companyId}>{s.companyName}</option>
                        ))}
                      </select>
                    </label>
                  )}

                  <label className="field">
                    <span>Buyer / Admin Name</span>
                    <input
                      type="text"
                      value={onboardModal.displayName}
                      onChange={e => setOnboardModal({ ...onboardModal, displayName: e.target.value })}
                      placeholder="e.g. Ali Raza"
                    />
                  </label>
                  <label className="field">
                    <span>Login Email *</span>
                    <input
                      type="email"
                      required
                      value={onboardModal.email}
                      onChange={e => setOnboardModal({ ...onboardModal, email: e.target.value })}
                      placeholder="buyer@company.com"
                    />
                  </label>
                  <label className="field wide">
                    <span>Initial Password * (min 10 chars, upper + lower + digit)</span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        type="text"
                        required
                        minLength={10}
                        style={{ flex: 1, fontFamily: 'monospace' }}
                        value={onboardModal.password}
                        onChange={e => setOnboardModal({ ...onboardModal, password: e.target.value })}
                      />
                      <button
                        type="button"
                        className="secondary-btn"
                        onClick={() => setOnboardModal({ ...onboardModal, password: generateStrongPassword() })}
                      >
                        Generate
                      </button>
                    </div>
                  </label>

                  <label className="field wide">
                    <span>Subscription Package (Plan) *</span>
                    <select
                      value={onboardModal.planId}
                      onChange={e => setOnboardModal({ ...onboardModal, planId: Number(e.target.value) })}
                    >
                      {plans.filter(p => p.isActive).map(p => (
                        <option key={p.id} value={p.id}>
                          {p.name} — {p.currency} {p.monthlyPrice.toLocaleString()}/mo · {p.maxEmployees > 0 ? `${p.maxEmployees} employees` : 'Unlimited employees'} ({p.features.length} modules)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Billing Period</span>
                    <select
                      value={onboardModal.billingPeriod}
                      onChange={e => {
                        const bp = e.target.value as BillingPeriod;
                        setOnboardModal({
                          ...onboardModal,
                          billingPeriod: bp,
                          endsAt: addBillingPeriod(onboardModal.startsAt, bp),
                        });
                      }}
                    >
                      {BILLING_PERIODS.map(bp => <option key={bp} value={bp}>{bp}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Subscription Status</span>
                    <select
                      value={onboardModal.status}
                      onChange={e => setOnboardModal({ ...onboardModal, status: e.target.value })}
                    >
                      <option value="active">active (Paid)</option>
                      <option value="trial">trial</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Start Date *</span>
                    <input
                      type="date"
                      required
                      value={onboardModal.startsAt}
                      onChange={e => {
                        const s = e.target.value;
                        setOnboardModal({
                          ...onboardModal,
                          startsAt: s,
                          endsAt: addBillingPeriod(s, onboardModal.billingPeriod as BillingPeriod),
                        });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Expiry Date *</span>
                    <input
                      type="date"
                      required
                      value={onboardModal.endsAt}
                      onChange={e => setOnboardModal({ ...onboardModal, endsAt: e.target.value })}
                    />
                  </label>

                  <label className="check-row" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={onboardModal.mustChangePassword}
                      onChange={e => setOnboardModal({ ...onboardModal, mustChangePassword: e.target.checked })}
                    />
                    <span>Require password change on first login</span>
                  </label>
                  <label className="check-row" style={{ cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={onboardModal.recordPayment}
                      onChange={e => setOnboardModal({ ...onboardModal, recordPayment: e.target.checked })}
                    />
                    <span>Record initial payment now</span>
                  </label>

                  {onboardModal.recordPayment && (
                    <>
                      <label className="field">
                        <span>Payment Method</span>
                        <select
                          value={onboardModal.paymentMethod}
                          onChange={e => setOnboardModal({ ...onboardModal, paymentMethod: e.target.value })}
                        >
                          {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>)}
                        </select>
                      </label>
                      <label className="field">
                        <span>Payment Reference / Receipt</span>
                        <input
                          type="text"
                          value={onboardModal.referenceNo}
                          onChange={e => setOnboardModal({ ...onboardModal, referenceNo: e.target.value })}
                          placeholder="e.g. TXN-1042"
                        />
                      </label>
                    </>
                  )}
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setOnboardModal(null)}>Cancel</button>
                <button type="submit" className="primary-btn" disabled={saving}>
                  {saving ? 'Provisioning…' : 'Create Login & Activate Plan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {sharedCreds && (
        <div className="modal-backdrop" onClick={() => setSharedCreds(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>Account Provisioned</p>
                <h2>Share Login with {sharedCreds.companyName}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setSharedCreds(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: 14, fontSize: 13, color: '#166534' }}>
                <strong>{sharedCreds.planName}</strong> plan ({sharedCreds.billingPeriod}) is <strong>{sharedCreds.status}</strong> until <strong>{sharedCreds.endsAt}</strong>.
              </div>

              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, display: 'grid', gap: 8, fontSize: 13 }}>
                <div><span style={{ color: '#64748b' }}>Login URL:</span> <strong>{typeof window !== 'undefined' ? window.location.origin : ''}</strong></div>
                <div><span style={{ color: '#64748b' }}>Email:</span> <strong>{sharedCreds.email}</strong></div>
                <div><span style={{ color: '#64748b' }}>Password:</span> <code style={{ background: '#e2e8f0', padding: '2px 7px', borderRadius: 5, fontWeight: 700 }}>{sharedCreds.password}</code></div>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(buildInviteText(sharedCreds));
                    flash('Login invite copied to clipboard.');
                  }}
                >
                  Copy Invite Message
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(buildInviteText(sharedCreds))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="secondary-btn"
                  style={{ textDecoration: 'none' }}
                >
                  Share on WhatsApp
                </a>
                <a
                  href={`mailto:${encodeURIComponent(sharedCreds.email)}?subject=${encodeURIComponent(`Your HRM Portal Login — ${sharedCreds.companyName}`)}&body=${encodeURIComponent(buildInviteText(sharedCreds))}`}
                  className="secondary-btn"
                  style={{ textDecoration: 'none' }}
                >
                  Send via Email
                </a>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setSharedCreds(null)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {extraModal && (
        <div className="modal-backdrop" onClick={() => setExtraModal(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Extra Employee Slots</p>
                <h2>{extraModal.companyName}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setExtraModal(null)}>✕</button>
            </div>
            <form onSubmit={submitExtraSlots}>
              <div className="modal-body">
                <div className="form-grid">
                  <div className="field wide" style={{ background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12.5 }}>
                    Current limit: <strong>{extraModal.currentMax}</strong> employees · Rate: <strong>+{extraModal.currency} {extraModal.unitRate.toFixed(2)}</strong> per extra employee
                  </div>
                  <label className="field">
                    <span>Extra Employees to Add *</span>
                    <input type="number" min={1} required value={extraModal.addSlots} onChange={e => setExtraModal({ ...extraModal, addSlots: Math.max(1, Number(e.target.value)) })} />
                  </label>
                  <label className="field">
                    <span>Extra Cost ({extraModal.currency})</span>
                    <input type="text" readOnly value={(extraModal.addSlots * extraModal.unitRate).toFixed(2)} style={{ background: '#f1f5f9' }} />
                  </label>
                  <label className="field">
                    <span>Payment Method</span>
                    <select value={extraModal.paymentMethod} onChange={e => setExtraModal({ ...extraModal, paymentMethod: e.target.value })}>
                      {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m.replace(/_/g, ' ')}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Payment Reference</span>
                    <input type="text" value={extraModal.referenceNo} onChange={e => setExtraModal({ ...extraModal, referenceNo: e.target.value })} placeholder="e.g. TXN-201" />
                  </label>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setExtraModal(null)}>Cancel</button>
                <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Saving…' : 'Record Payment & Add Slots'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {confirmNode}
      {passwordConfirmNode}
    </div>
  );
}
