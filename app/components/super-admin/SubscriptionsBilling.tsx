'use client';

import { FormEvent, useEffect, useState } from 'react';
import type { PlanItem } from './PlansManager';
import { BILLING_PERIODS, PAYMENT_METHODS, PAYMENT_STATUSES, SUBSCRIPTION_STATUSES } from '@/app/lib/saas/constants';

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
  activeEmployees: number;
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

function badgeClass(s: string) {
  if (s === 'active' || s === 'paid') return 'active';
  if (s === 'trial' || s === 'pending') return 'pending';
  return 'inactive';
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

  const [saving, setSaving] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [sRes, pRes, payRes] = await Promise.all([
        fetch('/api/super-admin/subscriptions', { cache: 'no-store' }),
        fetch('/api/super-admin/plans', { cache: 'no-store' }),
        fetch('/api/super-admin/payments', { cache: 'no-store' }),
      ]);
      const [sD, pD, payD] = await Promise.all([
        sRes.json() as Promise<{ subscriptions?: SubRow[] }>,
        pRes.json() as Promise<{ plans?: PlanItem[] }>,
        payRes.json() as Promise<{ payments?: PaymentRow[] }>,
      ]);
      setSubs(sD.subscriptions || []);
      setPlans(pD.plans || []);
      setPayments(payD.payments || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadAll(); }, []);

  const openAssign = (row: SubRow) => {
    const defaultPlan = plans.find(p => p.id === row.planId) || plans[0];
    setAssignModal({
      companyId: row.companyId,
      companyName: row.companyName,
      planId: defaultPlan?.id || 0,
      billingPeriod: row.billingPeriod || 'monthly',
      status: row.status === 'none' ? 'active' : row.status,
      price: '',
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1>Companies, Subscriptions & Billing</h1>
          <p>Assign paid plans, manage Company Admins, handle upgrades/downgrades, and track payments</p>
        </div>
        <button type="button" className="primary-btn" onClick={onNewCompany}>
          + Register Company
        </button>
      </div>

      <div className="tabs">
        <button type="button" className={tab === 'subscriptions' ? 'active' : ''} onClick={() => setTab('subscriptions')}>
          Companies & Subscriptions ({subs.length})
        </button>
        <button type="button" className={tab === 'payments' ? 'active' : ''} onClick={() => setTab('payments')}>
          Payment Ledger ({payments.length})
        </button>
      </div>

      {loading ? (
        <div className="panel" style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>Loading…</div>
      ) : tab === 'subscriptions' ? (
        <div className="panel">
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Company Admins</th>
                  <th>Plan & Quota</th>
                  <th>Status</th>
                  <th>Cycle & Price</th>
                  <th>Period</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {subs.map(s => (
                  <tr key={s.companyId}>
                    <td>
                      <strong>{s.companyName}</strong>
                      <small>{s.focalPersonEmail || s.phone || 'No contact info'}</small>
                    </td>
                    <td>
                      {s.admins.length ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                          {s.admins.map(a => (
                            <span key={a.id} style={{ fontSize: 11.5, color: a.isActive ? '#0f172a' : '#94a3b8' }}>
                              {a.email} {!a.isActive && '(disabled)'}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <small style={{ color: '#b45309' }}>No Company Admin</small>
                      )}
                      <button
                        type="button"
                        className="link-button"
                        style={{ marginTop: 4 }}
                        onClick={() => setAdminModal({ companyId: s.companyId, companyName: s.companyName, email: '', displayName: '', password: '' })}
                      >
                        + Add Admin
                      </button>
                    </td>
                    <td>
                      <strong>{s.planName || 'No Plan'}</strong>
                      <small>{s.activeEmployees}{s.maxEmployees > 0 ? ` / ${s.maxEmployees} emp` : ' emp (Unlimited)'}</small>
                    </td>
                    <td>
                      <span className={`status-pill ${badgeClass(s.status)}`}>{s.status}</span>
                    </td>
                    <td>
                      <strong>{s.currency} {s.price.toLocaleString()}</strong>
                      <small style={{ textTransform: 'capitalize' }}>{s.billingPeriod}</small>
                    </td>
                    <td>
                      <small>{s.startsAt || '—'} → {s.endsAt || '—'}</small>
                    </td>
                    <td>
                      <div className="row-menu" style={{ flexWrap: 'wrap' }}>
                        <button type="button" onClick={() => openAssign(s)}>Change Plan</button>
                        {s.subscriptionId && (
                          <button
                            type="button"
                            onClick={() =>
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
                              })
                            }
                          >
                            Record Payment
                          </button>
                        )}
                        {s.status === 'active' || s.status === 'trial' ? (
                          <button type="button" className="danger-link" onClick={() => quickStatus(s, 'suspended')}>
                            Suspend
                          </button>
                        ) : (
                          <button type="button" onClick={() => quickStatus(s, 'active')}>
                            Activate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="panel">
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Company</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th>Status</th>
                  <th>Paid Date</th>
                </tr>
              </thead>
              <tbody>
                {payments.map(p => (
                  <tr key={p.id}>
                    <td><strong>PAY-{p.id}</strong></td>
                    <td>{p.companyName}</td>
                    <td>{p.planName}</td>
                    <td><strong>{p.currency} {p.amount.toLocaleString()}</strong></td>
                    <td style={{ textTransform: 'capitalize' }}>{p.paymentMethod.replace(/_/g, ' ')}</td>
                    <td>{p.referenceNo || '—'}</td>
                    <td><span className={`status-pill ${badgeClass(p.status)}`}>{p.status}</span></td>
                    <td>{p.paidAt || '—'}</td>
                  </tr>
                ))}
                {!payments.length && (
                  <tr><td colSpan={8} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>No payments recorded yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
    </div>
  );
}
