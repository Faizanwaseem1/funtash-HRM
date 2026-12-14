'use client';

import { useEffect, useState } from 'react';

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

function statusClass(s: string) {
  if (s === 'active' || s === 'paid') return 'active';
  if (s === 'trial' || s === 'pending') return 'pending';
  return 'inactive';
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

  useEffect(() => { load(); }, []);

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

  if (loading) {
    return <div className="panel" style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>Loading platform metrics…</div>;
  }
  if (error || !data) {
    return <div className="panel" style={{ padding: 24, color: '#b91c1c' }}>{error || 'Unable to load platform overview.'}</div>;
  }

  const { kpis, companies, recentPayments } = data;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Platform Overview</h1>
          <p>SaaS tenants, active subscriptions, revenue, and company admin coverage</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="secondary-btn" onClick={() => onNavigate('Subscription Plans')}>
            Manage Plans
          </button>
          <button type="button" className="primary-btn" onClick={() => onNavigate('Companies & Billing')}>
            Companies & Billing
          </button>
        </div>
      </div>

      <section className="summary-strip">
        <div>
          <p>Companies</p>
          <strong>{kpis.totalCompanies}</strong>
          <small>{kpis.activeCompanies} active · {kpis.totalCompanyAdmins} company admins</small>
        </div>
        <div>
          <p>Active Subscriptions</p>
          <strong className="positive">{kpis.activeSubscriptions}</strong>
          <small>{kpis.trialSubscriptions} trial · {kpis.expiredSubscriptions} expired · {kpis.renewalsDue} renewals due (7d)</small>
        </div>
        <div>
          <p>Est. Monthly Revenue (MRR)</p>
          <strong>{fmtMoney(kpis.mrrEstimate)}</strong>
          <small>Collected: {fmtMoney(kpis.totalCollected)} ({kpis.paidCount} payments)</small>
        </div>
        <div>
          <p>Platform Workforce</p>
          <strong>{kpis.totalEmployees}</strong>
          <small>Active employees across all tenants</small>
        </div>
      </section>

      <div className="panel">
        <div className="table-toolbar" style={{ justifyContent: 'space-between' }}>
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
                <th>Account Actions</th>
              </tr>
            </thead>
            <tbody>
              {companies.map(c => (
                <tr key={c.companyId}>
                  <td>
                    <strong>{c.companyName}</strong>
                    <small>{c.focalPersonEmail || c.focalPersonName || 'No focal contact'}</small>
                  </td>
                  <td>
                    <strong>{c.planName}</strong>
                    <small>{c.featuresCount} modules enabled</small>
                  </td>
                  <td>
                    <span className={`status-pill ${statusClass(c.status)}`}>{c.status}</span>
                  </td>
                  <td>
                    <strong>{fmtMoney(c.price, c.currency)}</strong>
                    <small style={{ textTransform: 'capitalize' }}>{c.billingPeriod}</small>
                  </td>
                  <td>
                    <strong>{c.activeEmployees}{c.maxEmployees > 0 ? ` / ${c.maxEmployees}` : ''}</strong>
                    <small>{c.maxEmployees > 0 ? 'Quota limit' : 'Unlimited'}</small>
                  </td>
                  <td>{c.adminCount}</td>
                  <td>{c.endsAt || '—'}</td>
                  <td>
                    <div className="row-menu">
                      {c.subscriptionId && (
                        <button type="button" disabled={busyId === c.subscriptionId} onClick={() => updateSub(c.subscriptionId, { action: 'renew', recordPayment: true })}>
                          Renew
                        </button>
                      )}
                      {c.status === 'active' || c.status === 'trial' ? (
                        <button type="button" className="danger-link" disabled={busyId === c.subscriptionId} onClick={() => updateSub(c.subscriptionId, { status: 'suspended' })}>
                          Suspend
                        </button>
                      ) : (
                        <button type="button" disabled={busyId === c.subscriptionId} onClick={() => updateSub(c.subscriptionId, { status: 'active' })}>
                          Reactivate
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {!companies.length && (
                <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>No companies registered yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <div className="table-toolbar" style={{ justifyContent: 'space-between' }}>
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
                <th>Company</th>
                <th>Plan</th>
                <th>Amount</th>
                <th>Method</th>
                <th>Reference</th>
                <th>Status</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {recentPayments.map(p => (
                <tr key={p.id}>
                  <td><strong>{p.companyName}</strong></td>
                  <td>{p.planName}</td>
                  <td><strong>{fmtMoney(p.amount, p.currency)}</strong></td>
                  <td style={{ textTransform: 'capitalize' }}>{p.paymentMethod.replace(/_/g, ' ')}</td>
                  <td>{p.referenceNo || '—'}</td>
                  <td><span className={`status-pill ${statusClass(p.status)}`}>{p.status}</span></td>
                  <td>{p.paidAt || '—'}</td>
                </tr>
              ))}
              {!recentPayments.length && (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>No payments recorded yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
