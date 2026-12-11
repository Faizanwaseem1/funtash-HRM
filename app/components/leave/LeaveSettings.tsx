'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Tabs, useConfirm } from '@/app/components/common/ui-kit';

type LeaveType = {
  id: number;
  companyId: number;
  name: string;
  code: string;
  isPaid: boolean;
  annualQuota: number;
  accrual: string;
  carryForward: boolean;
  maxCarryForward: number | null;
  requiresApproval: boolean;
  active: boolean;
};

type Approver = {
  id: number;
  companyId: number;
  leaveTypeId: number | null;
  employeeId: number | null;
  approverUserId: number;
  priority: number;
  active: boolean;
  approverEmail: string | null;
  approverRole: string | null;
};

type EligibleUser = { id: number; email: string; role: string; companyId: number | null };
type Company = { id: number; name: string };
type EmployeeOption = { id: number; full_name: string; employee_code: string; company_id: number };
type Tab = 'Types' | 'Approvers' | 'Rules';

const WEEKDAYS: Array<{ label: string; idx: number }> = [
  { label: 'Sun', idx: 0 },
  { label: 'Mon', idx: 1 },
  { label: 'Tue', idx: 2 },
  { label: 'Wed', idx: 3 },
  { label: 'Thu', idx: 4 },
  { label: 'Fri', idx: 5 },
  { label: 'Sat', idx: 6 },
];

export function LeaveSettings({ flash }: { flash: (s: string) => void }) {
  const [me, setMe] = useState<{ role: string; companyId: number | null } | null>(null);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activeCompanyId, setActiveCompanyId] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('Types');
  const [loading, setLoading] = useState(true);
  const [confirm, confirmNode] = useConfirm();

  // Types
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<LeaveType> & { applyToExistingBalances?: boolean }>({});
  const [showAddType, setShowAddType] = useState(false);
  const [newType, setNewType] = useState({ name: '', code: '', isPaid: true, annualQuota: 0, accrual: 'yearly', carryForward: false, maxCarryForward: 0, requiresApproval: true });

  // Approvers
  const [approvers, setApprovers] = useState<Approver[]>([]);
  const [eligible, setEligible] = useState<EligibleUser[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [newApproverUserId, setNewApproverUserId] = useState<number | ''>('');
  const [newApproverLeaveTypeId, setNewApproverLeaveTypeId] = useState<number | ''>('');
  const [newApproverEmployeeId, setNewApproverEmployeeId] = useState<number | ''>('');

  // Rules
  const [halfDayCutoff, setHalfDayCutoff] = useState('13:00');
  const [weekendDays, setWeekendDays] = useState<number[]>([6, 0]);

  // ---------- bootstrap ----------
  useEffect(() => {
    (async () => {
      try {
        const meRes = await apiFetch('/api/auth/me');
        const meData = await meRes.json() as any;
        const role = meData?.user?.role ?? '';
        const companyId = meData?.user?.companyId ?? null;
        setMe({ role, companyId });

        if (role === 'super_admin') {
          const coRes = await apiFetch('/api/companies');
          const coData = await coRes.json() as any;
          const list: Company[] = Array.isArray(coData?.companies) ? coData.companies : [];
          setCompanies(list);
          setActiveCompanyId(list[0]?.id ?? null);
        } else {
          setActiveCompanyId(companyId);
        }
      } catch {
        flash('Failed to load session');
      }
    })();
  }, []);

  useEffect(() => {
    if (activeCompanyId == null) return;
    loadAll(activeCompanyId);
  }, [activeCompanyId]);

  async function loadAll(companyId: number) {
    setLoading(true);
    try {
      const [typesRes, apprsRes, eligRes, rulesRes, employeesRes] = await Promise.all([
        apiFetch('/api/leave-types?companyId=' + companyId),
        apiFetch('/api/leave-approvers?companyId=' + companyId),
        apiFetch('/api/leave-approvers/eligible?companyId=' + companyId),
        apiFetch('/api/company-rules?companyId=' + companyId),
        apiFetch('/api/employees'),
      ]);
      const typesData = await typesRes.json() as any;
      const apprsData = await apprsRes.json() as any;
      const eligData = await eligRes.json() as any;
      const rulesData = await rulesRes.json() as any;
      const employeesData = await employeesRes.json() as any;

      setTypes(Array.isArray(typesData?.leaveTypes) ? typesData.leaveTypes : []);
      setApprovers(Array.isArray(apprsData?.approvers) ? apprsData.approvers : []);
      setEligible(Array.isArray(eligData?.users) ? eligData.users : []);
      setEmployees(Array.isArray(employeesData?.employees)
        ? employeesData.employees.filter((e: any) => Number(e.company_id) === companyId)
        : []);

      const r = rulesData?.rules ?? {};
      if (typeof r['attendance.half_day_cutoff'] === 'string') setHalfDayCutoff(r['attendance.half_day_cutoff']);
      if (Array.isArray(r['attendance.weekend_days'])) setWeekendDays(r['attendance.weekend_days']);
    } catch {
      flash('Failed to load leave settings');
    } finally {
      setLoading(false);
    }
  }

  // ---------- Types handlers ----------
  function startEdit(t: LeaveType) {
    setEditingId(t.id);
    setEditDraft({
      name: t.name,
      code: t.code,
      isPaid: t.isPaid,
      annualQuota: t.annualQuota,
      accrual: t.accrual,
      carryForward: t.carryForward,
      maxCarryForward: t.maxCarryForward,
      requiresApproval: t.requiresApproval,
      active: t.active,
      applyToExistingBalances: false,
    });
  }

  async function saveEdit() {
    if (editingId == null) return;
    const body: Record<string, unknown> = { ...editDraft };
    delete body.id;
    delete body.companyId;
    const res = await apiFetch('/api/leave-types/' + editingId, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      flash(data.error || 'Update failed');
      return;
    }
    flash('Leave type updated');
    setEditingId(null);
    setEditDraft({});
    if (activeCompanyId != null) loadAll(activeCompanyId);
  }

  async function deactivate(id: number) {
    if (!(await confirm({ title: 'Deactivate this leave type?', message: 'Pending requests are cancelled and their balances restored.', confirmLabel: 'Deactivate', danger: true }))) return;
    const res = await apiFetch('/api/leave-types/' + id, { method: 'DELETE' });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      flash(data.error || 'Deactivate failed');
      return;
    }
    flash('Leave type deactivated' + (data.cancelledRequests ? ' (' + data.cancelledRequests + ' requests cancelled)' : ''));
    if (activeCompanyId != null) loadAll(activeCompanyId);
  }

  async function reactivate(t: LeaveType) {
    const res = await apiFetch('/api/leave-types/' + t.id, {
      method: 'PATCH',
      body: JSON.stringify({ active: true }),
    });
    if (!res.ok) {
      flash('Reactivate failed');
      return;
    }
    flash('Reactivated');
    if (activeCompanyId != null) loadAll(activeCompanyId);
  }

  async function addType() {
    if (!newType.name.trim() || !newType.code.trim()) {
      flash('Name and code are required');
      return;
    }
    if (activeCompanyId == null) {
      flash('Pick a company first');
      return;
    }
    const res = await apiFetch('/api/leave-types', {
      method: 'POST',
      body: JSON.stringify({
        companyId: activeCompanyId,
        name: newType.name.trim(),
        code: newType.code.trim().toUpperCase(),
        isPaid: newType.isPaid,
        annualQuota: Number(newType.annualQuota) || 0,
        accrual: newType.accrual,
        carryForward: newType.carryForward,
        maxCarryForward: Number(newType.maxCarryForward) || 0,
        requiresApproval: newType.requiresApproval,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      flash(data.error || 'Add failed');
      return;
    }
    flash('Leave type added');
    setNewType({ name: '', code: '', isPaid: true, annualQuota: 0, accrual: 'yearly', carryForward: false, maxCarryForward: 0, requiresApproval: true });
    setShowAddType(false);
    if (activeCompanyId != null) loadAll(activeCompanyId);
  }

  // ---------- Approvers handlers ----------
  async function addApprover() {
    if (newApproverUserId === '' || activeCompanyId == null) {
      flash('Pick a user');
      return;
    }
    const res = await apiFetch('/api/leave-approvers', {
      method: 'POST',
      body: JSON.stringify({
        companyId: activeCompanyId,
        approverUserId: Number(newApproverUserId),
        leaveTypeId: newApproverLeaveTypeId === '' ? null : Number(newApproverLeaveTypeId),
        employeeId: newApproverEmployeeId === '' ? null : Number(newApproverEmployeeId),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      flash(data.error || 'Add approver failed');
      return;
    }
    flash('Approver added');
    setNewApproverUserId('');
    setNewApproverLeaveTypeId('');
    setNewApproverEmployeeId('');
    if (activeCompanyId != null) loadAll(activeCompanyId);
  }

  async function removeApprover(id: number) {
    if (!(await confirm({ title: 'Remove this approver?', confirmLabel: 'Remove', danger: true }))) return;
    const res = await apiFetch('/api/leave-approvers?id=' + id, { method: 'DELETE' });
    if (!res.ok) {
      flash('Remove failed');
      return;
    }
    flash('Approver removed');
    if (activeCompanyId != null) loadAll(activeCompanyId);
  }

  // ---------- Rules handlers ----------
  async function saveRule(key: string, value: unknown) {
    if (activeCompanyId == null) return;
    const res = await apiFetch('/api/company-rules', {
      method: 'PUT',
      body: JSON.stringify({ companyId: activeCompanyId, key, value }),
    });
    if (!res.ok) {
      flash('Save failed');
      return;
    }
    flash('Rule saved');
  }

  function toggleWeekend(idx: number) {
    setWeekendDays(prev => (prev.includes(idx) ? prev.filter(x => x !== idx) : [...prev, idx].sort()));
  }

  // ---------- render ----------
  if (loading || activeCompanyId == null) {
    return (
      <div className="panel" style={{ padding: '24px', color: '#64748b' }}>
        Loading settings…
      </div>
    );
  }

  const subTabs: Tab[] = ['Types', 'Approvers', 'Rules'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {/* Company picker (superadmin only) */}
      {me?.role === 'super_admin' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>COMPANY</span>
          <select
            value={activeCompanyId}
            onChange={e => setActiveCompanyId(Number(e.target.value))}
            style={{ height: '34px', minWidth: '220px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 10px', fontSize: '13px' }}
          >
            {companies.map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      )}

      <Tabs tabs={subTabs.map(t => ({ key: t, label: t }))} value={tab} onChange={setTab} />

      {/* ---------------- TYPES ---------------- */}
      {tab === 'Types' && (
        <section className="panel" style={{ padding: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <h2 style={{ fontSize: '15px', margin: 0, color: '#0f172a' }}>Leave Types</h2>
            <button type="button" className="primary-btn" style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => setShowAddType(s => !s)}>
              {showAddType ? 'Cancel' : '+ Add Leave Type'}
            </button>
          </div>

          {showAddType && (
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 0.8fr 0.8fr 1fr 1fr 1fr 1fr auto', gap: '8px', marginBottom: '16px', alignItems: 'end' }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontSize: '11px', color: '#64748b' }}>Name</span>
                <input value={newType.name} onChange={e => setNewType({ ...newType, name: e.target.value })} style={{ height: '32px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 8px', fontSize: '13px' }} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontSize: '11px', color: '#64748b' }}>Code</span>
                <input value={newType.code} onChange={e => setNewType({ ...newType, code: e.target.value.toUpperCase() })} style={{ height: '32px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 8px', fontSize: '13px', fontFamily: 'monospace' }} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontSize: '11px', color: '#64748b' }}>Quota</span>
                <input type="number" min={0} value={newType.annualQuota} onChange={e => setNewType({ ...newType, annualQuota: Number(e.target.value) })} style={{ height: '32px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 8px', fontSize: '13px' }} />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', paddingBottom: '6px' }}>
                <input type="checkbox" checked={newType.isPaid} onChange={e => setNewType({ ...newType, isPaid: e.target.checked })} /> Paid
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontSize: '11px', color: '#64748b' }}>Accrual</span>
                <select value={newType.accrual} onChange={e => setNewType({ ...newType, accrual: e.target.value })}>
                  <option value="yearly">Yearly</option><option value="monthly">Monthly</option>
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', paddingBottom: '6px' }}>
                <input type="checkbox" checked={newType.carryForward} onChange={e => setNewType({ ...newType, carryForward: e.target.checked })} /> Carry forward
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <span style={{ fontSize: '11px', color: '#64748b' }}>Max carry</span>
                <input type="number" min={0} value={newType.maxCarryForward} onChange={e => setNewType({ ...newType, maxCarryForward: Number(e.target.value) })} />
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', paddingBottom: '6px' }}>
                <input type="checkbox" checked={newType.requiresApproval} onChange={e => setNewType({ ...newType, requiresApproval: e.target.checked })} /> Approval
              </label>
              <button type="button" className="primary-btn" style={{ padding: '6px 12px', fontSize: '12px' }} onClick={addType}>Save</button>
            </div>
          )}

          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Paid</th>
                  <th>Quota</th>
                  <th>Accrual</th>
                  <th>Carry Forward</th>
                  <th>Approval</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {types.map(t => {
                  const editing = editingId === t.id;
                  return (
                    <tr key={t.id}>
                      <td>
                        {editing ? (
                          <input value={editDraft.code ?? ''} onChange={e => setEditDraft({ ...editDraft, code: e.target.value.toUpperCase() })} style={{ width: '90px', height: '28px', borderRadius: '4px', border: '1px solid #dfe5ec', padding: '0 6px', fontFamily: 'monospace', fontSize: '12px' }} />
                        ) : (
                          <span style={{ fontFamily: 'monospace', fontSize: '12px', fontWeight: 600 }}>{t.code}</span>
                        )}
                      </td>
                      <td>
                        {editing ? (
                          <input value={editDraft.name ?? ''} onChange={e => setEditDraft({ ...editDraft, name: e.target.value })} style={{ width: '160px', height: '28px', borderRadius: '4px', border: '1px solid #dfe5ec', padding: '0 6px', fontSize: '12px' }} />
                        ) : (
                          <strong style={{ fontSize: '13px' }}>{t.name}</strong>
                        )}
                      </td>
                      <td>
                        {editing ? (
                          <input type="checkbox" checked={!!editDraft.isPaid} onChange={e => setEditDraft({ ...editDraft, isPaid: e.target.checked })} />
                        ) : (
                          <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: t.isPaid ? '#f0fdf4' : '#fef2f2', color: t.isPaid ? '#166534' : '#dc2626', border: '1px solid ' + (t.isPaid ? '#bbf7d0' : '#fecaca') }}>
                            {t.isPaid ? 'PAID' : 'UNPAID'}
                          </span>
                        )}
                      </td>
                      <td>
                        {editing ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <input type="number" min={0} value={editDraft.annualQuota ?? 0} onChange={e => setEditDraft({ ...editDraft, annualQuota: Number(e.target.value) })} style={{ width: '80px', height: '28px', borderRadius: '4px', border: '1px solid #dfe5ec', padding: '0 6px', fontSize: '12px' }} />
                            <label style={{ fontSize: '10px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '4px' }}>
                              <input type="checkbox" checked={!!editDraft.applyToExistingBalances} onChange={e => setEditDraft({ ...editDraft, applyToExistingBalances: e.target.checked })} />
                              Apply to existing
                            </label>
                          </div>
                        ) : (
                          <span style={{ fontSize: '13px', fontWeight: 600 }}>{t.annualQuota}</span>
                        )}
                      </td>
                      <td>
                        {editing ? (
                          <select value={editDraft.accrual ?? 'yearly'} onChange={e => setEditDraft({ ...editDraft, accrual: e.target.value })}>
                            <option value="yearly">Yearly</option><option value="monthly">Monthly</option>
                          </select>
                        ) : <span style={{ fontSize: '12px' }}>{t.accrual}</span>}
                      </td>
                      <td>
                        {editing ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <label style={{ fontSize: '10px' }}><input type="checkbox" checked={!!editDraft.carryForward} onChange={e => setEditDraft({ ...editDraft, carryForward: e.target.checked })} /> Enabled</label>
                            <input type="number" min={0} aria-label="Maximum carry-forward days" value={editDraft.maxCarryForward ?? 0} onChange={e => setEditDraft({ ...editDraft, maxCarryForward: Number(e.target.value) })} />
                          </div>
                        ) : <span style={{ fontSize: '12px' }}>{t.carryForward ? `Up to ${t.maxCarryForward ?? 0} days` : 'No'}</span>}
                      </td>
                      <td>
                        {editing ? (
                          <label style={{ fontSize: '11px' }}><input type="checkbox" checked={editDraft.requiresApproval !== false} onChange={e => setEditDraft({ ...editDraft, requiresApproval: e.target.checked })} /> Required</label>
                        ) : <span style={{ fontSize: '12px' }}>{t.requiresApproval ? 'Required' : 'Automatic'}</span>}
                      </td>
                      <td>
                        <span style={{ fontSize: '11px', fontWeight: 600, color: t.active ? '#16a34a' : '#64748b' }}>
                          {t.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {editing ? (
                          <>
                            <button type="button" className="primary-btn" style={{ padding: '4px 10px', fontSize: '11px', marginRight: '6px' }} onClick={saveEdit}>Save</button>
                            <button type="button" className="secondary-btn" style={{ padding: '4px 10px', fontSize: '11px' }} onClick={() => { setEditingId(null); setEditDraft({}); }}>Cancel</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="secondary-btn" style={{ padding: '4px 10px', fontSize: '11px', marginRight: '6px' }} onClick={() => startEdit(t)}>Edit</button>
                            {t.active ? (
                              <button type="button" className="danger-btn btn-sm" onClick={() => deactivate(t.id)}>Deactivate</button>
                            ) : (
                              <button type="button" className="secondary-btn btn-sm" onClick={() => reactivate(t)}>Reactivate</button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ---------------- APPROVERS ---------------- */}
      {tab === 'Approvers' && (
        <section className="panel" style={{ padding: '16px' }}>
          <h2 style={{ fontSize: '15px', margin: '0 0 12px', color: '#0f172a' }}>Approvers</h2>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 2fr auto', gap: '8px', marginBottom: '16px', alignItems: 'end' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', color: '#64748b' }}>User</span>
              <select value={newApproverUserId} onChange={e => setNewApproverUserId(e.target.value === '' ? '' : Number(e.target.value))} style={{ height: '32px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 8px', fontSize: '13px' }}>
                <option value="">Pick a user…</option>
                {eligible.map(u => (
                  <option key={u.id} value={u.id}>{u.email} ({u.role})</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', color: '#64748b' }}>Leave Type (optional)</span>
              <select value={newApproverLeaveTypeId} onChange={e => setNewApproverLeaveTypeId(e.target.value === '' ? '' : Number(e.target.value))} style={{ height: '32px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 8px', fontSize: '13px' }}>
                <option value="">All leave types</option>
                {types.map(t => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <span style={{ fontSize: '11px', color: '#64748b' }}>Employee (optional)</span>
              <select value={newApproverEmployeeId} onChange={e => setNewApproverEmployeeId(e.target.value === '' ? '' : Number(e.target.value))} style={{ height: '32px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 8px', fontSize: '13px' }}>
                <option value="">All employees</option>
                {employees.map(employee => <option key={employee.id} value={employee.id}>{employee.full_name} ({employee.employee_code})</option>)}
              </select>
            </label>
            <button type="button" className="primary-btn" style={{ padding: '6px 12px', fontSize: '12px' }} onClick={addApprover}>+ Add Approver</button>
          </div>

          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Scope</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {approvers.length === 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                      No company approvers assigned. Super admins can still see all requests; assign company admins here to let them review requests.
                    </td>
                  </tr>
                )}
                {approvers.map(a => {
                  const lt = a.leaveTypeId != null ? types.find(t => t.id === a.leaveTypeId) : null;
                  return (
                    <tr key={a.id}>
                      <td><strong style={{ fontSize: '13px' }}>{a.approverEmail || '—'}</strong></td>
                      <td><span style={{ fontSize: '11px', color: '#64748b' }}>{a.approverRole}</span></td>
                      <td>
                        <span style={{ fontSize: '11px', fontWeight: 600 }}>
                          {lt ? lt.name : 'All leave types'}{a.employeeId != null ? ` · ${employees.find(e => e.id === a.employeeId)?.full_name || `Employee #${a.employeeId}`}` : ' · All employees'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="danger-btn btn-sm" onClick={() => removeApprover(a.id)}>Remove</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* ---------------- RULES ---------------- */}
      {tab === 'Rules' && (
        <section className="panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <h2 style={{ fontSize: '15px', margin: 0, color: '#0f172a' }}>Attendance Rules</h2>

          <div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a', marginBottom: '6px' }}>Half-day cutoff</div>
            <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '8px' }}>
              Employees who arrive after this time are marked as half-day.
            </div>
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
              <input
                type="time"
                value={halfDayCutoff}
                onChange={e => setHalfDayCutoff(e.target.value)}
                style={{ height: '34px', borderRadius: '6px', border: '1px solid #dfe5ec', padding: '0 10px', fontSize: '13px' }}
              />
              <button type="button" className="primary-btn" style={{ padding: '6px 12px', fontSize: '12px' }} onClick={() => saveRule('attendance.half_day_cutoff', halfDayCutoff)}>Save</button>
            </div>
          </div>

          <div>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#0f172a', marginBottom: '6px' }}>Weekend days</div>
            <div style={{ fontSize: '11px', color: '#64748b', marginBottom: '8px' }}>
              Days marked here are treated as weekends and never counted as absent.
            </div>
            <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
              {WEEKDAYS.map(d => (
                <label key={d.idx} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                  <input type="checkbox" checked={weekendDays.includes(d.idx)} onChange={() => toggleWeekend(d.idx)} />
                  {d.label}
                </label>
              ))}
            </div>
            <button type="button" className="primary-btn" style={{ marginTop: '10px', padding: '6px 12px', fontSize: '12px' }} onClick={() => saveRule('attendance.weekend_days', weekendDays)}>
              Save Weekend Days
            </button>
          </div>
        </section>
      )}
      {confirmNode}
    </div>
  );
}
