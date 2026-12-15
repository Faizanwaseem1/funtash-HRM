'use client';

import { FormEvent, useEffect, useState } from 'react';
import { PLAN_MODULES } from '@/app/lib/saas/constants';
import { Metric, PageHeader } from '@/app/components/common/UI';
import { Icon, RowMenu, StatusBadge, useConfirm } from '@/app/components/common/ui-kit';

export type PlanItem = {
  id: number;
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  quarterlyPrice: number;
  annualPrice: number;
  extraEmployeePrice: number;
  currency: string;
  maxEmployees: number;
  maxBranches: number;
  maxAdmins: number;
  maxDevices: number;
  features: string[];
  highlights: string[];
  isPopular: boolean;
  ctaLabel: string;
  isActive: boolean;
  sortOrder: number;
  activeCompanies: number;
};

export function PlansManager({ flash }: { flash: (s: string) => void }) {
  const [plans, setPlans] = useState<PlanItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<PlanItem> | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirm, confirmNode] = useConfirm();

  const load = async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/super-admin/plans', { cache: 'no-store' });
      const d = (await r.json()) as { plans?: PlanItem[]; error?: string };
      if (!r.ok) throw new Error(d.error || 'Could not load plans.');
      setPlans(d.plans || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const id = setTimeout(() => { void load(); }, 0);
    return () => clearTimeout(id);
  }, []);

  const openNew = () => {
    setError('');
    setEditing({
      code: '',
      name: '',
      description: '',
      monthlyPrice: 10.84,
      quarterlyPrice: 29.9,
      annualPrice: 108.4,
      extraEmployeePrice: 0.36,
      currency: 'USD',
      maxEmployees: 25,
      maxBranches: 5,
      maxAdmins: 1,
      maxDevices: 0,
      features: ['Overview', 'Employees', 'Attendance', 'Leave', 'Holidays', 'Companies'],
      highlights: ['Manual check-in/out', 'Employee records, leave and holidays', 'Email support'],
      isPopular: false,
      ctaLabel: 'Start 14-day free trial',
      isActive: true,
      sortOrder: plans.length + 1,
    });
  };

  const toggleFeature = (key: string) => {
    if (!editing) return;
    const cur = editing.features || [];
    setEditing({
      ...editing,
      features: cur.includes(key) ? cur.filter(x => x !== key) : [...cur, key],
    });
  };

  const savePlan = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError('');
    setSaving(true);
    try {
      const isEdit = Boolean(editing.id);
      const r = await fetch('/api/super-admin/plans', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) throw new Error(d.error || 'Could not save plan.');
      flash(isEdit ? 'Subscription plan updated.' : 'Subscription plan created.');
      setEditing(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (p: PlanItem) => {
    const r = await fetch('/api/super-admin/plans', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: p.id, isActive: !p.isActive }),
    });
    const d = (await r.json()) as { error?: string };
    if (!r.ok) return flash(d.error || 'Could not update plan status.');
    flash(`Plan "${p.name}" ${p.isActive ? 'deactivated' : 'activated'}.`);
    await load();
  };

  const removePlan = async (p: PlanItem) => {
    if (!(await confirm({
      title: `Delete "${p.name}"?`,
      message: 'This removes or deactivates the subscription plan.',
      confirmLabel: 'Delete Plan',
      danger: true,
    }))) return;
    const r = await fetch(`/api/super-admin/plans?id=${p.id}`, { method: 'DELETE' });
    const d = (await r.json()) as { message?: string; error?: string };
    if (!r.ok) return flash(d.error || 'Could not delete plan.');
    flash(d.message || `Plan "${p.name}" deleted.`);
    await load();
  };

  const groups = ['Core HR', 'Payroll & Growth', 'Setup & Hardware'] as const;
  const activePlansCount = plans.filter(p => p.isActive).length;
  const totalSubscribers = plans.reduce((acc, p) => acc + (p.activeCompanies || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader
        eyebrow="SUPER ADMIN · PLANS"
        title="Subscription Plans"
        desc="Configure pricing tiers, billing periods, employee quotas, and module permissions."
      >
        <button type="button" className="primary-btn" onClick={openNew} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="plus" size={14} />
          Create Plan
        </button>
      </PageHeader>

      <section className="metrics" aria-label="Plan summary">
        <Metric icon={<Icon name="star" size={18} />} title="Total Plans" value={String(plans.length)} trend={`${activePlansCount} active`} tone="blue" />
        <Metric icon={<Icon name="check" size={18} />} title="Active Plans" value={String(activePlansCount)} trend="Available for assignment" tone="green" />
        <Metric icon={<Icon name="building" size={18} />} title="Active Subscribers" value={String(totalSubscribers)} trend="Across all plans" tone="violet" />
      </section>

      {error && !editing && <div className="panel" style={{ padding: 14, color: '#b91c1c' }}>{error}</div>}

      {loading ? (
        <div className="panel" style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>Loading plans…</div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
          {plans.map(p => (
            <div key={p.id} className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12, opacity: p.isActive ? 1 : 0.65 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <h2 style={{ margin: 0, fontSize: 17, color: '#0f172a' }}>{p.name}</h2>
                    {p.isPopular && (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: '#fef3c7', color: '#b45309' }}>
                        Popular
                      </span>
                    )}
                  </div>
                  <small style={{ color: '#64748b', fontSize: 11.5 }}>Code: {p.code}</small>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <StatusBadge status={p.isActive ? 'active' : 'inactive'} />
                  <RowMenu
                    label={`Actions for ${p.name}`}
                    items={[
                      { label: 'Edit Plan', icon: 'edit', onClick: () => { setError(''); setEditing({ ...p }); } },
                      { label: p.isActive ? 'Deactivate' : 'Activate', icon: p.isActive ? 'x' : 'check', onClick: () => toggleActive(p) },
                      { label: 'Delete Plan', icon: 'trash', danger: true, onClick: () => removePlan(p) },
                    ]}
                  />
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 12.5, color: '#475569', minHeight: 34 }}>
                {p.description || 'Custom subscription tier'}
              </p>

              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 10.5, color: '#64748b' }}>Monthly</div>
                  <strong style={{ fontSize: 13 }}>{p.currency} {p.monthlyPrice.toLocaleString()}</strong>
                </div>
                <div>
                  <div style={{ fontSize: 10.5, color: '#64748b' }}>Quarterly</div>
                  <strong style={{ fontSize: 13 }}>{p.currency} {p.quarterlyPrice.toLocaleString()}</strong>
                </div>
                <div>
                  <div style={{ fontSize: 10.5, color: '#64748b' }}>Annual</div>
                  <strong style={{ fontSize: 13 }}>{p.currency} {p.annualPrice.toLocaleString()}</strong>
                </div>
              </div>

              <div style={{ fontSize: 12, color: '#334155', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                <span>Employees: <strong>{p.maxEmployees > 0 ? p.maxEmployees : 'Unlimited'}</strong></span>
                <span>Branches: <strong>{p.maxBranches > 0 ? p.maxBranches : 'Unlimited'}</strong></span>
                <span>Subscribers: <strong>{p.activeCompanies}</strong></span>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {p.features.map(f => (
                  <span key={f} style={{ fontSize: 11, background: '#eff6ff', color: '#1d4ed8', padding: '2px 8px', borderRadius: 999, fontWeight: 600 }}>
                    {f}
                  </span>
                ))}
              </div>

              <div style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11.5, color: '#64748b' }}>
                  Extra emp: <strong>{p.currency} {p.extraEmployeePrice.toFixed(2)}</strong>
                </span>
                <button type="button" className="secondary-btn btn-sm" onClick={() => { setError(''); setEditing({ ...p }); }}>
                  Edit Plan
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 680 }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#2563eb', textTransform: 'uppercase' }}>Subscription Plan</p>
                <h2>{editing.id ? `Edit ${editing.name}` : 'Create Subscription Plan'}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setEditing(null)}>✕</button>
            </div>
            <form onSubmit={savePlan}>
              <div className="modal-body">
                {error && <div style={{ marginBottom: 12, padding: '8px 12px', background: '#fef2f2', color: '#b91c1c', borderRadius: 8, fontSize: 12.5 }}>{error}</div>}
                <div className="form-grid">
                  <label className="field">
                    <span>Plan Name *</span>
                    <input type="text" required value={editing.name || ''} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. Growth" />
                  </label>
                  <label className="field">
                    <span>Plan Code *</span>
                    <input type="text" required disabled={Boolean(editing.id)} value={editing.code || ''} onChange={e => setEditing({ ...editing, code: e.target.value })} placeholder="e.g. growth" />
                  </label>
                  <label className="field wide">
                    <span>Description</span>
                    <input type="text" value={editing.description || ''} onChange={e => setEditing({ ...editing, description: e.target.value })} placeholder="What this plan is built for" />
                  </label>
                  <label className="field">
                    <span>Monthly Price</span>
                    <input type="number" step="0.01" min={0} value={editing.monthlyPrice ?? 0} onChange={e => setEditing({ ...editing, monthlyPrice: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Quarterly Price</span>
                    <input type="number" step="0.01" min={0} value={editing.quarterlyPrice ?? 0} onChange={e => setEditing({ ...editing, quarterlyPrice: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Annual Price</span>
                    <input type="number" step="0.01" min={0} value={editing.annualPrice ?? 0} onChange={e => setEditing({ ...editing, annualPrice: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Extra Employee Rate</span>
                    <input type="number" step="0.01" min={0} value={editing.extraEmployeePrice ?? 0} onChange={e => setEditing({ ...editing, extraEmployeePrice: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Base Currency</span>
                    <select value={editing.currency || 'USD'} onChange={e => setEditing({ ...editing, currency: e.target.value })}>
                      {['USD', 'PKR', 'GBP', 'EUR', 'AED', 'SAR', 'CAD', 'AUD'].map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                  <label className="field">
                    <span>Max Active Employees (0 = Unlimited)</span>
                    <input type="number" min={0} value={editing.maxEmployees ?? 0} onChange={e => setEditing({ ...editing, maxEmployees: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Max Branches (0 = Unlimited)</span>
                    <input type="number" min={0} value={editing.maxBranches ?? 0} onChange={e => setEditing({ ...editing, maxBranches: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Max Admin Logins (0 = Unlimited)</span>
                    <input type="number" min={0} value={editing.maxAdmins ?? 0} onChange={e => setEditing({ ...editing, maxAdmins: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>Max Biometric Machines (0 = Unlimited)</span>
                    <input type="number" min={0} value={editing.maxDevices ?? 0} onChange={e => setEditing({ ...editing, maxDevices: Number(e.target.value) })} />
                  </label>
                  <label className="field">
                    <span>CTA Button Text</span>
                    <input type="text" value={editing.ctaLabel || ''} onChange={e => setEditing({ ...editing, ctaLabel: e.target.value })} placeholder="Start 14-day free trial" />
                  </label>
                  <label className="check-row" style={{ cursor: 'pointer', alignSelf: 'end', paddingBottom: 8 }}>
                    <input type="checkbox" checked={Boolean(editing.isPopular)} onChange={e => setEditing({ ...editing, isPopular: e.target.checked })} />
                    <span>Mark as &ldquo;Most popular&rdquo;</span>
                  </label>
                  <label className="field wide">
                    <span>Public Pricing Bullet Highlights (one per line)</span>
                    <textarea
                      rows={4}
                      value={(editing.highlights || []).join('\n')}
                      onChange={e => setEditing({ ...editing, highlights: e.target.value.split('\n') })}
                      placeholder="Manual check-in/out&#10;Employee records, leave and holidays&#10;Email support"
                    />
                  </label>
                  <label className="field">
                    <span>Status</span>
                    <select value={editing.isActive === false ? '0' : '1'} onChange={e => setEditing({ ...editing, isActive: e.target.value === '1' })}>
                      <option value="1">Active (available to assign)</option>
                      <option value="0">Inactive (hidden)</option>
                    </select>
                  </label>

                  <div className="field wide">
                    <span>Included Modules & Permissions *</span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
                      {groups.map(grp => (
                        <div key={grp} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 10 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 8 }}>{grp}</div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(185px, 1fr))', gap: 8 }}>
                            {PLAN_MODULES.filter(m => m.group === grp).map(m => {
                              const checked = (editing.features || []).includes(m.key);
                              return (
                                <label key={m.key} className="check-row" style={{ cursor: 'pointer', fontSize: 12.5 }}>
                                  <input type="checkbox" checked={checked} onChange={() => toggleFeature(m.key)} />
                                  <span style={{ fontSize: 12.5, fontWeight: checked ? 600 : 400, color: '#1e293b' }}>{m.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => setEditing(null)}>Cancel</button>
                <button type="submit" className="primary-btn" disabled={saving}>{saving ? 'Saving…' : 'Save Plan'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {confirmNode}
    </div>
  );
}
