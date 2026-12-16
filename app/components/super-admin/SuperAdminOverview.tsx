'use client';

import { useEffect, useState } from 'react';
import { Metric, PageHeader } from '@/app/components/common/UI';
import { Icon, RowMenu, StatusBadge } from '@/app/components/common/ui-kit';

type OverviewData = {
  kpis: {
    totalCompanies: number;
    activeCompanies: number;
    activeSubscriptions: number;
    trialSubscriptions: number;
    expiredSubscriptions: number;
    suspendedSubscriptions: number;
    renewalsDue: number;
    attentionSubscriptions: number;
    totalEmployees: number;
    totalCompanyAdmins: number;
    mrrEstimate: number;
    totalCollected: number;
    totalPending: number;
    paidCount: number;
  };
  companies: {
    companyId: number;
    companyName: string;
    companyActive: boolean;
    focalPersonName: string | null;
    focalPersonEmail: string | null;
    subscriptionId: number | null;
    planName: string;
    status: string;
    billingPeriod: string;
    price: number;
    currency: string;
    endsAt: string | null;
    maxEmployees: number;
    activeEmployees: number;
    groupActiveEmployees?: number;
    parentCompanyId?: number | null;
    parentCompanyName?: string | null;
    adminCount: number;
    featuresCount: number;
  }[];
  recentPayments: {
    id: number;
    companyName: string;
    planName: string;
    amount: number;
    currency: string;
    status: string;
    paymentMethod: string;
    referenceNo: string | null;
    paidAt: string | null;
  }[];
};

const fmtMoney = (n: number, c = 'PKR') => `${c} ${Number(n || 0).toLocaleString()}`;

function getInitials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'CO';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function SuperAdminOverview({
  onNavigate,
}: {
  onNavigate: (page: string) => void;
}) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportForm, setSupportForm] = useState({
    supportEmail: '',
    supportWhatsapp: '',
    supportHours: 'Mon–Sat, 9:00 AM – 6:00 PM',
    enterprisePriorityNote: '24/7 Priority Support & Dedicated Onboarding Specialist',
  });
  const [savingSupport, setSavingSupport] = useState(false);
  const [supportMsg, setSupportMsg] = useState('');

  const load = () => {
    setLoading(true);
    fetch('/api/super-admin/overview', { cache: 'no-store' })
      .then(async r => {
        const d = (await r.json()) as OverviewData & { error?: string };
        if (!r.ok) throw new Error(d.error || 'Could not load platform overview.');
        setData(d);
      })
      .catch(e => setError((e as Error).message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const id = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(id);
  }, []);

  const updateSub = async (subId: number | null, payload: Record<string, unknown>) => {
    if (!subId) return onNavigate('Companies & Billing');
    setBusyId(subId);
    try {
      const r = await fetch('/api/super-admin/subscriptions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: subId, ...payload }),
      });
      if (r.ok) load();
    } finally {
      setBusyId(null);
    }
  };

  const openSupportSettings = async () => {
    setSupportMsg('');
    setSupportOpen(true);
    try {
      const r = await fetch('/api/super-admin/support-settings', { cache: 'no-store' });
      if (r.ok) {
        const d = (await r.json()) as typeof supportForm;
        setSupportForm({
          supportEmail: d.supportEmail || '',
          supportWhatsapp: d.supportWhatsapp || '',
          supportHours: d.supportHours || 'Mon–Sat, 9:00 AM – 6:00 PM',
          enterprisePriorityNote: d.enterprisePriorityNote || '24/7 Priority Support & Dedicated Onboarding Specialist',
        });
      }
    } catch { /* ignore */ }
  };

  const saveSupportSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSupportMsg('');
    setSavingSupport(true);
    try {
      const r = await fetch('/api/super-admin/support-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(supportForm),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) {
        setSupportMsg(d.error || 'Could not save support settings.');
        return;
      }
      setSupportOpen(false);
    } finally {
      setSavingSupport(false);
    }
  };

  if (loading) {
    return <div className="panel" style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>Loading platform metrics…</div>;
  }
  if (error || !data) {
    return <div className="panel" style={{ padding: 24, color: '#b91c1c' }}>{error || 'Unable to load platform overview.'}</div>;
  }

  const { kpis, companies, recentPayments } = data;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader
        eyebrow="SUPER ADMIN · OVERVIEW"
        title="Platform Overview"
        desc="SaaS tenants, active subscriptions, revenue, and company admin coverage."
      >
        <button type="button" className="secondary-btn" onClick={openSupportSettings} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          Support Settings
        </button>
        <button type="button" className="secondary-btn" onClick={() => onNavigate('Subscription Plans')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="star" size={14} />
          Manage Plans
        </button>
        <button type="button" className="primary-btn" onClick={() => onNavigate('Companies & Billing')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="card" size={14} />
          Companies &amp; Billing
        </button>
      </PageHeader>

      <section className="metrics" aria-label="Platform metrics">
        <Metric
          icon={<Icon name="building" size={18} />}
          title="Companies"
          value={String(kpis.totalCompanies)}
          trend={`${kpis.activeCompanies} active · ${kpis.totalCompanyAdmins} admins`}
          tone="blue"
        />
        <Metric
          icon={<Icon name="check" size={18} />}
          title="Active Subscriptions"
          value={String(kpis.activeSubscriptions)}
          trend={`${kpis.trialSubscriptions} trial · ${kpis.expiredSubscriptions} expired · ${kpis.renewalsDue} due (7d)`}
          tone="green"
          warning={kpis.expiredSubscriptions > 0 || kpis.renewalsDue > 0}
        />
        <Metric
          icon={<Icon name="card" size={18} />}
          title="Est. Monthly Revenue"
          value={fmtMoney(kpis.mrrEstimate)}
          trend={`Collected: ${fmtMoney(kpis.totalCollected)} (${kpis.paidCount})`}
          tone="violet"
        />
        <Metric
          icon={<Icon name="users" size={18} />}
          title="Platform Workforce"
          value={String(kpis.totalEmployees)}
          trend="Active employees across tenants"
          tone="amber"
        />
      </section>

      <div className="panel" style={{ overflow: 'hidden' }}>
        <div className="table-toolbar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <strong style={{ fontSize: 14, color: '#0f172a' }}>Tenant Subscriptions</strong>
            <div style={{ fontSize: 12, color: '#64748b' }}>Plan entitlements, employee quotas, and renewal dates</div>
          </div>
          <button type="button" className="secondary-btn btn-sm" onClick={() => onNavigate('Companies & Billing')}>
            Manage Subscriptions →
          </button>
        </div>
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>Company</th>
                <th>Plan</th>
                <th>Status</th>
                <th>Billing</th>
                <th>Employees</th>
                <th>Admins</th>
                <th>Renews / Ends</th>
                <th style={{ width: 64, textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {companies.map(c => (
                <tr key={c.companyId}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 180 }}>
                      <span
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: 8,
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
                        {getInitials(c.companyName)}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: 12.5, color: '#0f172a' }}>{c.companyName}</strong>
                          {c.parentCompanyId && (
                            <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: '#eef2ff', color: '#382665', border: '1px solid #c7d2fe' }}>
                              Sub-company{c.parentCompanyName ? ` of ${c.parentCompanyName}` : ''}
                            </span>
                          )}
                        </div>
                        <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>{c.focalPersonEmail || c.focalPersonName || 'No focal contact'}</small>
                      </div>
                    </div>
                  </td>
                  <td>
                    <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>
                      {c.planName}{c.parentCompanyId ? ' (Shared)' : ''}
                    </strong>
                    <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>{c.featuresCount} modules enabled</small>
                  </td>
                  <td>
                    <StatusBadge status={c.status} />
                  </td>
                  <td>
                    <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>{fmtMoney(c.price, c.currency)}</strong>
                    <small style={{ display: 'block', fontSize: 11, color: '#64748b', textTransform: 'capitalize', marginTop: 2 }}>{c.billingPeriod}</small>
                  </td>
                  <td>
                    {c.parentCompanyId ? (
                      <>
                        <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>
                          {c.activeEmployees} emp here
                        </strong>
                        <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>
                          {c.groupActiveEmployees ?? c.activeEmployees}{c.maxEmployees > 0 ? ` / ${c.maxEmployees}` : ''} group total
                        </small>
                      </>
                    ) : (
                      <>
                        <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>
                          {c.groupActiveEmployees ?? c.activeEmployees}{c.maxEmployees > 0 ? ` / ${c.maxEmployees}` : ''}
                        </strong>
                        <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>{c.maxEmployees > 0 ? 'Quota limit' : 'Unlimited'}</small>
                      </>
                    )}
                  </td>
                  <td style={{ fontSize: 12.5, fontWeight: 600, color: '#1e293b' }}>{c.adminCount}</td>
                  <td style={{ fontSize: 12, color: '#334155', whiteSpace: 'nowrap' }}>{c.endsAt || '—'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <RowMenu
                      label={`Actions for ${c.companyName}`}
                      items={[
                        {
                          label: 'Renew Subscription',
                          icon: 'refresh',
                          hidden: !c.subscriptionId,
                          disabled: busyId === c.subscriptionId,
                          onClick: () => updateSub(c.subscriptionId, { action: 'renew', recordPayment: true }),
                        },
                        c.status === 'active' || c.status === 'trial'
                          ? {
                              label: 'Suspend',
                              icon: 'x',
                              danger: true,
                              disabled: busyId === c.subscriptionId,
                              onClick: () => updateSub(c.subscriptionId, { status: 'suspended' }),
                            }
                          : {
                              label: 'Reactivate',
                              icon: 'check',
                              disabled: busyId === c.subscriptionId,
                              onClick: () => updateSub(c.subscriptionId, { status: 'active' }),
                            },
                        {
                          label: 'Open in Billing',
                          icon: 'card',
                          onClick: () => onNavigate('Companies & Billing'),
                        },
                      ]}
                    />
                  </td>
                </tr>
              ))}
              {!companies.length && (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 32, color: '#64748b' }}>No companies registered yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel" style={{ overflow: 'hidden' }}>
        <div className="table-toolbar" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <strong style={{ fontSize: 14, color: '#0f172a' }}>Recent Subscription Payments</strong>
            <div style={{ fontSize: 12, color: '#64748b' }}>Latest recorded invoices and collections</div>
          </div>
          <button type="button" className="secondary-btn btn-sm" onClick={() => onNavigate('Companies & Billing')}>
            View All Payments →
          </button>
        </div>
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
              {recentPayments.map(p => (
                <tr key={p.id}>
                  <td>
                    <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 6, background: '#f1f5f9', color: '#0f172a', fontSize: 11.5, fontWeight: 700, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                      PAY-{p.id}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 160 }}>
                      <span style={{ width: 28, height: 28, borderRadius: 7, background: 'linear-gradient(135deg, #eef2ff, #dbeafe)', color: '#1e3a8a', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 10, flexShrink: 0, border: '1px solid #e2e8f0' }}>
                        {getInitials(p.companyName)}
                      </span>
                      <strong style={{ fontSize: 12.5, color: '#0f172a' }}>{p.companyName}</strong>
                    </div>
                  </td>
                  <td>
                    <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 999, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155', fontSize: 11.5, fontWeight: 600 }}>
                      {p.planName}
                    </span>
                  </td>
                  <td><strong style={{ fontSize: 12.5, color: '#0f172a' }}>{fmtMoney(p.amount, p.currency)}</strong></td>
                  <td>
                    <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#1e293b', textTransform: 'capitalize' }}>{p.paymentMethod.replace(/_/g, ' ')}</span>
                    <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>{p.referenceNo || 'No reference'}</small>
                  </td>
                  <td><StatusBadge status={p.status} /></td>
                  <td style={{ fontSize: 12, color: '#334155', whiteSpace: 'nowrap' }}>{p.paidAt || '—'}</td>
                </tr>
              ))}
              {!recentPayments.length && (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>No payments recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {supportOpen && (
        <div className="modal-backdrop" onClick={() => setSupportOpen(false)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Platform Support</p>
                <h2>Support Contact Settings</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setSupportOpen(false)}>✕</button>
            </div>
            <form onSubmit={saveSupportSettings}>
              <div className="modal-body">
                {supportMsg && (
                  <div style={{ marginBottom: 12, padding: '9px 12px', background: '#fef2f2', color: '#b91c1c', borderRadius: 8, fontSize: 12.5 }}>
                    {supportMsg}
                  </div>
                )}
                <div className="form-grid">
                  <label className="field wide">
                    <span>Support Email Address (Starter, Business, Enterprise)</span>
                    <input
                      type="email"
                      value={supportForm.supportEmail}
                      onChange={e => setSupportForm({ ...supportForm, supportEmail: e.target.value })}
                      placeholder="support@yourcompany.com"
                    />
                  </label>
                  <label className="field">
                    <span>WhatsApp Support Number (Business &amp; Enterprise)</span>
                    <input
                      type="text"
                      value={supportForm.supportWhatsapp}
                      onChange={e => setSupportForm({ ...supportForm, supportWhatsapp: e.target.value })}
                      placeholder="+92 300 1234567"
                    />
                  </label>
                  <label className="field">
                    <span>Business Hours (for Business Plan)</span>
                    <input
                      type="text"
                      value={supportForm.supportHours}
                      onChange={e => setSupportForm({ ...supportForm, supportHours: e.target.value })}
                      placeholder="Mon–Sat, 9:00 AM – 6:00 PM"
                    />
                  </label>
                  <label className="field wide">
                    <span>Enterprise Priority &amp; Onboarding Note</span>
                    <input
                      type="text"
                      value={supportForm.enterprisePriorityNote}
                      onChange={e => setSupportForm({ ...supportForm, enterprisePriorityNote: e.target.value })}
                      placeholder="24/7 Priority Support & Dedicated Onboarding Specialist"
                    />
                  </label>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setSupportOpen(false)}>Cancel</button>
                <button type="submit" className="primary-btn" disabled={savingSupport}>
                  {savingSupport ? 'Saving…' : 'Save Support Settings'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
