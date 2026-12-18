'use client';

import React, { useEffect, useState } from 'react';
import { CompanyItem, Employee, EmployeeApi, Modal, seedCompanies } from '@/app/types/hrm';
import { PageHeader } from '@/app/components/common/UI';
import { CompanyForm } from '@/app/components/modals/CompanyForm';
import { EodReports } from '@/app/components/reports/EodReports';
import { SystemSettings } from '@/app/components/companies/SystemSettings';
import { PayrollSettings } from '@/app/components/payroll/PayrollSettings';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Icon, RowMenu, StatusBadge, Tabs, useConfirm, usePasswordConfirm } from '@/app/components/common/ui-kit';

export function CompanyCard({
  company,
  onEdit,
  onDelete,
  canDelete = false,
  subCount = 0,
  onViewSubcompanies,
}: {
  company: CompanyItem;
  onEdit: (c: CompanyItem) => void;
  onDelete: (c: CompanyItem) => void;
  canDelete?: boolean;
  subCount?: number;
  onViewSubcompanies?: () => void;
}) {
  const displayWebsite = company.website && company.website !== 'Not configured' ? (
    <a
      href={company.website.startsWith('http') ? company.website : `https://${company.website}`}
      target="_blank"
      rel="noreferrer"
      style={{ color: '#382665', textDecoration: 'none' }}
    >
      {company.website.replace(/^https?:\/\//, '')}
    </a>
  ) : (
    'Not configured'
  );

  const displayFocal =
    company.focalPersonName && company.focalPersonName !== 'Not assigned' ? (
      <span>
        {company.focalPersonName}
        {company.focalPersonEmail ? (
          <small style={{ display: 'block', color: '#64748b', fontSize: '10px', fontWeight: 'normal' }}>
            {company.focalPersonEmail}
          </small>
        ) : null}
      </span>
    ) : (
      'Not assigned'
    );

  return (
    <article className="panel company-card" style={{ position: 'relative' }}>
      <div className="company-card-top">
        <span
          className="large-company-logo"
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            boxShadow: '0 2px 8px rgba(0, 0, 0, 0.05)',
            borderRadius: '10px',
            overflow: 'hidden',
          }}
        >
          {company.logoUrl ? (
            <img src={company.logoUrl} alt={company.name} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center' }} />
          ) : (
            company.logo || company.name.split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase() || 'CO'
          )}
        </span>
        <div>
          <h2>{company.name}</h2>
          <p>{company.address || 'Not configured'}</p>
        </div>
      </div>

      <dl>
        <div>
          <dt>Website</dt>
          <dd>{displayWebsite}</dd>
        </div>
        <div>
          <dt>Focal person</dt>
          <dd>{displayFocal}</dd>
        </div>
        <div>
          <dt>Owner Email</dt>
          <dd>
            <a
              href={`mailto:${company.ownerEmail || (company.name?.toLowerCase().includes('grape') ? 'hamzamalik36@gmail.com' : 'ahmadaziz764@gmail.com')}`}
              style={{ color: '#382665', fontWeight: 600, fontSize: '11.5px', wordBreak: 'break-all' }}
            >
              {company.ownerEmail || (company.name?.toLowerCase().includes('grape') ? 'hamzamalik36@gmail.com' : 'ahmadaziz764@gmail.com')}
            </a>
          </dd>
        </div>
        <div>
          <dt>HR Email</dt>
          <dd>
            <a
              href={`mailto:${company.hrEmail || (company.name?.toLowerCase().includes('grape') ? 'hrgrapetechnologies@gmail.com' : 'hrfuntash@gmail.com')}`}
              style={{ color: '#382665', fontWeight: 600, fontSize: '11.5px', wordBreak: 'break-all' }}
            >
              {company.hrEmail || (company.name?.toLowerCase().includes('grape') ? 'hrgrapetechnologies@gmail.com' : 'hrfuntash@gmail.com')}
            </a>
          </dd>
        </div>
        <div>
          <dt>Contact number</dt>
          <dd>{company.phone || 'Not configured'}</dd>
        </div>
        <div>
          <dt>Employees</dt>
          <dd>
            {company.employeeCount ?? 0}
            {company.allocatedEmployees != null ? ` / ${company.allocatedEmployees} slots` : ' active'}
          </dd>
        </div>
      </dl>

      <footer>
        {company.isPrimary ? (
          <StatusBadge status="primary" label="Primary company" tone="brand" />
        ) : (
          <StatusBadge status={company.isActive ? 'active' : 'inactive'} />
        )}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {onViewSubcompanies && (
            <button
              type="button"
              className="secondary-btn"
              onClick={onViewSubcompanies}
            >
              View Subcompanies{subCount > 0 ? ` (${subCount})` : ''}
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              className="danger-btn outline"
              onClick={() => onDelete(company)}
            >
              Delete
            </button>
          )}
          <button
            type="button"
            className="secondary-btn"
            onClick={() => onEdit(company)}
          >
            Edit details
          </button>
        </div>
      </footer>
    </article>
  );
}

export function Companies({
  companies: externalCompanies,
  setCompanies: externalSetCompanies,
  employees: externalEmployees,
  openModal,
  flash: externalFlash,
  isSuper = false,
  isEnterprise = false,
  hasReports = true,
  isStarter = false,
}: {
  companies?: CompanyItem[];
  setCompanies?: (c: CompanyItem[]) => void;
  employees?: Employee[];
  openModal: (m: Modal) => void;
  flash?: (s: string) => void;
  isSuper?: boolean;
  isEnterprise?: boolean;
  hasReports?: boolean;
  isStarter?: boolean;
}) {
  const [internalCompanies, setInternalCompanies] = useState<CompanyItem[]>(
    externalCompanies || []
  );
  const [editingCompany, setEditingCompany] = useState<CompanyItem | null>(null);
  const [addingCompany, setAddingCompany] = useState(false);
  const [viewingParent, setViewingParent] = useState<CompanyItem | null>(null);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'companies' | 'branches' | 'settings'>('companies');
  const [branches, setBranches] = useState<{ id: number; name: string; address: string; fromEmployeesOnly?: boolean }[]>([]);
  const [branchQuota, setBranchQuota] = useState<{ used: number; max: number; planName: string | null }>({ used: 0, max: 0, planName: null });
  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchAddress, setNewBranchAddress] = useState('');
  const [savingBranch, setSavingBranch] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [payrollRulesOpen, setPayrollRulesOpen] = useState(false);
  const [payrollRulesCompanyId, setPayrollRulesCompanyId] = useState<number | ''>('');
  const [allocOpen, setAllocOpen] = useState(false);
  const [allocLoading, setAllocLoading] = useState(false);
  const [allocSaving, setAllocSaving] = useState(false);
  const [allocData, setAllocData] = useState<{
    rootCompanyId: number;
    groupMax: number;
    groupActive: number;
    companies: Array<{ id: number; name: string; parentCompanyId: number | null; activeEmployees: number; allocatedEmployees: number | null }>;
  } | null>(null);
  const [allocDraft, setAllocDraft] = useState<Record<number, string>>({});
  const [confirm, confirmNode] = useConfirm();
  const [confirmWithPassword, passwordConfirmNode] = usePasswordConfirm();

  const companies = externalCompanies || internalCompanies;
  const setCompanies = (updated: CompanyItem[]) => {
    if (externalSetCompanies) externalSetCompanies(updated);
    setInternalCompanies(updated);
  };

  const flash = (msg: string) => {
    if (externalFlash) externalFlash(msg);
  };

  const loadBranches = async () => {
    try {
      const r = await fetch('/api/companies/branches', { cache: 'no-store' });
      if (!r.ok) return;
      const d = (await r.json()) as { branches?: typeof branches; quota?: typeof branchQuota };
      setBranches(d.branches || []);
      if (d.quota) setBranchQuota(d.quota);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (tab === 'branches') loadBranches();
  }, [tab]);

  const addBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim()) return;
    setSavingBranch(true);
    try {
      const r = await fetch('/api/companies/branches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newBranchName.trim(), address: newBranchAddress.trim() }),
      });
      const d = (await r.json()) as { error?: string };
      if (!r.ok) return flash(d.error || 'Could not add branch.');
      setNewBranchName('');
      setNewBranchAddress('');
      flash('Branch added to your company.');
      await loadBranches();
    } finally {
      setSavingBranch(false);
    }
  };

  const deleteBranch = async (id: number, name: string) => {
    const r = await fetch(`/api/companies/branches?id=${id}`, { method: 'DELETE' });
    if (r.ok) {
      flash(`Branch "${name}" removed.`);
      await loadBranches();
    }
  };

  // Sync / fetch live companies & employee counts from API
  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const [compRes, empRes] = await Promise.all([
          fetch('/api/companies', { cache: 'no-store' }),
          fetch('/api/employees', { cache: 'no-store' }),
        ]);

        let empList: EmployeeApi[] = [];
        if (empRes.ok) {
          const empData = (await empRes.json()) as { employees: EmployeeApi[] };
          empList = empData.employees || [];
        }

        if (compRes.ok) {
          const compData = (await compRes.json()) as { companies: CompanyItem[] };
          if (compData.companies && compData.companies.length > 0 && active) {
            const mapped = compData.companies.map(c => {
              const countFromEmployees = empList.filter(
                e => e.company_name?.toLowerCase().trim() === c.name?.toLowerCase().trim()
              ).length;
              return {
                ...c,
                employeeCount: countFromEmployees > 0 ? countFromEmployees : (c.employeeCount || 0),
              };
            });
            setCompanies(mapped);
          }
        }
      } catch {
        // Continue with local data
      }
    };

    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [reloadKey]);

  const handleSaveCompany = (saved: CompanyItem) => {
    const exists = companies.some(c => c.id === saved.id);
    let updatedList: CompanyItem[];

    if (exists) {
      updatedList = companies.map(c => {
        if (c.id === saved.id) return saved;
        // If the edited company became primary, unmark other companies
        if (saved.isPrimary && c.id !== saved.id) return { ...c, isPrimary: false };
        return c;
      });
    } else {
      updatedList = saved.isPrimary
        ? [saved, ...companies.map(c => ({ ...c, isPrimary: false }))]
        : [...companies, saved];
    }

    setCompanies(updatedList);
    setEditingCompany(null);
    setAddingCompany(false);
    setReloadKey(k => k + 1); // primary company may have moved to another company on the server
  };

  const handleTogglePrimary = async (id: number | string) => {
    const target = companies.find(c => c.id === id);
    if (!target) return;

    try {
      const res = await apiFetch('/api/companies', { method: 'PUT', body: JSON.stringify({ id: target.id, isPrimary: true }) });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        flash(data.error || 'Primary company could not be changed.');
        return;
      }
      setCompanies(companies.map(c => ({ ...c, isPrimary: c.id === id })));
      flash(`"${target.name}" is now the primary company.`);
    } catch {
      flash('Could not reach the server. Primary company not changed.');
    }

  };

  const handleToggleStatus = async (id: number | string) => {
    const target = companies.find(c => c.id === id);
    if (!target) return;

    const nextStatus = !target.isActive;
    const updated = companies.map(c =>
      c.id === id ? { ...c, isActive: nextStatus } : c
    );
    setCompanies(updated);
    flash(`Company "${target.name}" is now ${nextStatus ? 'Active' : 'Inactive'}.`);

    try {
      const res = await apiFetch('/api/companies', {
        method: 'PUT',
        body: JSON.stringify({ id: target.id, isActive: nextStatus }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        flash(data.error || 'Status could not be changed.');
        setReloadKey(k => k + 1);
      }
    } catch {
      flash('Could not reach the server. Status not changed.');
      setReloadKey(k => k + 1);
    }
  };

  const handleDelete = async (comp: CompanyItem) => {
    if (comp.employeeCount && comp.employeeCount > 0) {
      flash(`Cannot delete "${comp.name}" — ${comp.employeeCount} employee(s) are assigned.`);
      return;
    }

    if (comp.isPrimary) {
      flash(`Cannot delete "${comp.name}" because it is the primary company.`);
      return;
    }

    const password = await confirmWithPassword({
      title: `Delete "${comp.name}"?`,
      message: 'This company is permanently removed from HRM.',
      confirmLabel: 'Delete Company',
      ...(isSuper ? {} : {
        passwordLabel: 'Enter your Admin password to confirm',
        passwordPlaceholder: 'Admin password',
      }),
      danger: true,
    });
    if (!password) return;

    try {
      let res = await apiFetch(`/api/companies?id=${comp.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      let data = (await res.json().catch(() => ({}))) as { error?: string; needsLoginConfirm?: boolean; logins?: string[] };
      if (res.status === 409 && data.needsLoginConfirm) {
        if (!(await confirm({
          title: 'Also delete these logins?',
          message: <>&quot;{comp.name}&quot; has these HRM logins. They will no longer be able to sign in:<br /><b>{(data.logins || []).join(', ')}</b></>,
          confirmLabel: 'Delete logins too',
          danger: true,
        }))) return;
        res = await apiFetch(`/api/companies?id=${comp.id}&deleteLogins=1`, {
          method: 'DELETE',
          body: JSON.stringify({ password }),
        });
        data = (await res.json().catch(() => ({}))) as { error?: string };
      }
      if (!res.ok) {
        flash(data.error || 'Company could not be deleted.');
        return;
      }
      setCompanies(companies.filter(c => c.id !== comp.id));
      flash(`Company "${comp.name}" removed.`);
    } catch {
      flash('Could not reach the server. Company not deleted.');
    }
  };

  const filteredCompanies = companies.filter(c => {
    const term = search.toLowerCase();
    return (
      c.name.toLowerCase().includes(term) ||
      c.address?.toLowerCase().includes(term) ||
      c.focalPersonName?.toLowerCase().includes(term) ||
      c.phone?.toLowerCase().includes(term)
    );
  });

  const totalCompanies = companies.length;
  const primaryCompany = companies.find(c => c.isPrimary) || companies[0];
  const totalEmployees = companies.reduce((acc, c) => acc + (c.employeeCount || 0), 0);
  const activeCount = companies.filter(c => c.isActive).length;

  const isSubAdmin = !isSuper && companies.length > 0 && companies.every(c => (c as any).parentCompanyId != null);
  const canAddCompany = isSuper || (isEnterprise && !isSubAdmin);
  const canDistributeSlots = (isEnterprise && !isSubAdmin) || (isSuper && Boolean(viewingParent));

  const openAllocModal = async (rootId?: number) => {
    setAllocOpen(true);
    setAllocLoading(true);
    try {
      const q = rootId ? `?rootCompanyId=${rootId}` : '';
      const r = await fetch(`/api/companies/allocations${q}`, { cache: 'no-store' });
      const d = (await r.json()) as {
        error?: string;
        rootCompanyId: number;
        groupMax: number;
        groupActive: number;
        companies: Array<{ id: number; name: string; parentCompanyId: number | null; activeEmployees: number; allocatedEmployees: number | null }>;
      };
      if (!r.ok) {
        flash(d.error || 'Could not load employee slot distribution.');
        setAllocOpen(false);
        return;
      }
      setAllocData(d);
      const draft: Record<number, string> = {};
      for (const c of d.companies || []) {
        draft[c.id] = c.allocatedEmployees == null ? '' : String(c.allocatedEmployees);
      }
      setAllocDraft(draft);
    } catch {
      flash('Could not load employee slot distribution.');
      setAllocOpen(false);
    } finally {
      setAllocLoading(false);
    }
  };

  const saveAllocations = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allocData) return;
    setAllocSaving(true);
    try {
      const allocations = allocData.companies.map(c => ({
        companyId: c.id,
        allocatedEmployees: allocDraft[c.id]?.trim() ? Number(allocDraft[c.id].trim()) : null,
      }));
      const r = await apiFetch('/api/companies/allocations', {
        method: 'PUT',
        body: JSON.stringify({ rootCompanyId: allocData.rootCompanyId, allocations }),
      });
      const d = (await r.json()) as {
        error?: string;
        rootCompanyId: number;
        groupMax: number;
        groupActive: number;
        companies: Array<{ id: number; name: string; parentCompanyId: number | null; activeEmployees: number; allocatedEmployees: number | null }>;
      };
      if (!r.ok) {
        flash(d.error || 'Could not save employee slot distribution.');
        return;
      }
      const byId = new Map<number, number | null>(
        (d.companies || []).map((c: { id: number; allocatedEmployees: number | null }) => [Number(c.id), c.allocatedEmployees]),
      );
      setCompanies(
        companies.map(c => (byId.has(Number(c.id)) ? { ...c, allocatedEmployees: byId.get(Number(c.id)) ?? null } : c)),
      );
      setAllocOpen(false);
      flash('Employee slot distribution updated.');
    } catch {
      flash('Could not save employee slot distribution.');
    } finally {
      setAllocSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="ORGANIZATION SETUP"
        title="Companies"
        desc="Manage legal entities, offices and company focal persons."
      >
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {canDistributeSlots && (
            <button
              type="button"
              className="secondary-btn"
              onClick={() => openAllocModal(viewingParent ? Number(viewingParent.id) : undefined)}
            >
              Distribute Employee Slots
            </button>
          )}
          {canAddCompany && (
            <button
              type="button"
              className="primary-btn"
              onClick={() => setAddingCompany(true)}
            >
              <Icon name="plus" /> Add company
            </button>
          )}
        </div>
      </PageHeader>

      <Tabs
        tabs={[
          { key: 'companies' as const, label: 'Companies' },
          { key: 'branches' as const, label: 'Branches' },
          { key: 'settings' as const, label: 'System Settings' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'branches' ? (
        <section className="panel" style={{ padding: '22px 24px', borderRadius: 16, border: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Company Branches</h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Manage branches within your own company ({branchQuota.used}{branchQuota.max > 0 ? ` / ${branchQuota.max}` : ''} used{branchQuota.max === 0 ? ' · Unlimited' : ''}). Branches are private to your company.
              </p>
            </div>
          </div>

          <form onSubmit={addBranch} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
            <input
              type="text"
              required
              placeholder="Branch name (e.g. Lahore Regional Office)"
              value={newBranchName}
              onChange={e => setNewBranchName(e.target.value)}
              style={{ flex: '1 1 220px', height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 12px', fontSize: 13 }}
            />
            <input
              type="text"
              placeholder="Address / City (optional)"
              value={newBranchAddress}
              onChange={e => setNewBranchAddress(e.target.value)}
              style={{ flex: '1 1 220px', height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 12px', fontSize: 13 }}
            />
            <button type="submit" className="primary-btn" disabled={savingBranch}>
              {savingBranch ? 'Adding…' : '+ Add Branch'}
            </button>
          </form>

          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Branch Name</th>
                  <th>Address</th>
                  <th>Source</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((b, i) => (
                  <tr key={`${b.id}-${b.name}-${i}`}>
                    <td><strong>{b.name}</strong></td>
                    <td>{b.address || '—'}</td>
                    <td>
                      <span className="status-pill active">{b.fromEmployeesOnly ? 'From Employee Profile' : 'Configured Branch'}</span>
                    </td>
                    <td>
                      {!b.fromEmployeesOnly ? (
                        <button type="button" className="link-button" style={{ color: '#dc2626' }} onClick={() => deleteBranch(b.id, b.name)}>
                          Remove
                        </button>
                      ) : (
                        <small style={{ color: '#64748b' }}>Assigned to employees</small>
                      )}
                    </td>
                  </tr>
                ))}
                {!branches.length && (
                  <tr><td colSpan={4} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>No branches added yet.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : tab === 'settings' ? (
        <>
          {!isStarter && (
            <section className="panel" style={{ padding: '22px 24px', borderRadius: 16, marginBottom: 16, border: '1px solid #e2e8f0' }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Payroll rules</h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Shift hours, grace periods, divisor mode, rounding, overtime and salary components per company.
                Every change requires a reason and is written to the audit log.
              </p>
              <div style={{ display: 'flex', gap: 10, marginTop: 14, alignItems: 'center', flexWrap: 'wrap' }}>
                <select
                  value={payrollRulesCompanyId === '' ? '' : String(payrollRulesCompanyId)}
                  onChange={e => setPayrollRulesCompanyId(e.target.value === '' ? '' : Number(e.target.value))}
                  style={{ height: 36, borderRadius: 6, border: '1px solid #dfe5ec', padding: '0 10px', fontSize: 13, minWidth: 240 }}
                >
                  <option value="">Pick a company…</option>
                  {companies.map(c => (
                    <option key={c.id} value={String(c.id)}>{c.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={payrollRulesCompanyId === ''}
                  onClick={() => setPayrollRulesOpen(true)}
                >
                  <Icon name="settings" /> Open payroll rules
                </button>
              </div>
            </section>
          )}
          <SystemSettings flash={flash} onChanged={() => setReloadKey(k => k + 1)} />
          {hasReports && (
            <section className="panel" style={{ marginTop: 16, padding: '22px 24px', borderRadius: 16, border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4, color: '#382665' }}>
                <Icon name="mail" size={18} />
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Daily Attendance Email Report</h3>
              </div>
              <p style={{ margin: '0 0 14px', fontSize: 12.5, color: '#64748b' }}>
                Automatic end-of-day attendance summary for the selected company.
              </p>
              <div style={{ background: '#ffffff', borderRadius: 12, padding: 16, border: '1px solid #e2e8f0' }}>
                <EodReports flash={flash} />
              </div>
            </section>
          )}
        </>
      ) : (
        <>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '14px',
              marginBottom: '20px',
            }}
          >
            <div className="panel" style={{ padding: '16px 18px', borderLeft: '4px solid #382665' }}>
              <small
                style={{
                  color: '#64748b',
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                Total Companies
              </small>
              <div style={{ marginTop: '6px' }}>
                <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', lineHeight: 1 }}>
                  {totalCompanies}
                </span>
              </div>
            </div>

            <div className="panel" style={{ padding: '16px 18px', borderLeft: '4px solid #16a34a' }}>
              <small
                style={{
                  color: '#64748b',
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                Primary Organization
              </small>
              <div style={{ marginTop: '6px' }}>
                <span
                  style={{
                    fontSize: '16px',
                    fontWeight: 700,
                    color: '#0f172a',
                    lineHeight: 1.2,
                    display: 'block',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {primaryCompany ? primaryCompany.name : 'None'}
                </span>
              </div>
            </div>

            <div className="panel" style={{ padding: '16px 18px', borderLeft: '4px solid #382665' }}>
              <small
                style={{
                  color: '#64748b',
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                Assigned Staff
              </small>
              <div style={{ marginTop: '6px' }}>
                <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', lineHeight: 1 }}>
                  {totalEmployees}
                </span>
              </div>
            </div>

            <div className="panel" style={{ padding: '16px 18px', borderLeft: '4px solid #f59e0b' }}>
              <small
                style={{
                  color: '#64748b',
                  fontSize: '11px',
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                Active Legal Entities
              </small>
              <div style={{ marginTop: '6px' }}>
                <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', lineHeight: 1 }}>
                  {activeCount}
                </span>
              </div>
            </div>
          </div>

          {companies.length > 2 && (
            <div style={{ marginBottom: '16px' }}>
              <div className="inline-search" style={{ maxWidth: '380px' }}>
                <Icon name="search" />
                <input
                  placeholder="Search companies by name, location, or focal..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>
            </div>
          )}

          {viewingParent && (
            <div className="panel" style={{ padding: '12px 16px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="secondary-btn btn-sm" onClick={() => setViewingParent(null)}>
                  ← All Companies
                </button>
                <strong style={{ fontSize: 14, color: '#0f172a' }}>
                  Subcompanies of {viewingParent.name}
                </strong>
              </div>
              {canAddCompany && (
                <button type="button" className="primary-btn btn-sm" onClick={() => setAddingCompany(true)}>
                  <Icon name="plus" /> Add Subcompany
                </button>
              )}
            </div>
          )}

          <div className="company-grid">
            {filteredCompanies
              .filter(comp => {
                if (isSubAdmin) return true;
                if (viewingParent) return Number((comp as any).parentCompanyId) === Number(viewingParent.id);
                return !(comp as any).parentCompanyId;
              })
              .map(comp => {
                const subCount = companies.filter(c => Number((c as any).parentCompanyId) === Number(comp.id)).length;
                const showSubBtn = !viewingParent && !isSubAdmin && (isSuper || isEnterprise) && !(comp as any).parentCompanyId;
                return (
                  <CompanyCard
                    key={comp.id}
                    company={comp}
                    canDelete={isSuper || (isEnterprise && Boolean((comp as any).parentCompanyId))}
                    subCount={subCount}
                    onViewSubcompanies={showSubBtn ? () => setViewingParent(comp) : undefined}
                    onEdit={c => setEditingCompany(c)}
                    onDelete={handleDelete}
                  />
                );
              })}
          </div>

          {filteredCompanies.length === 0 && (
            <div
              className="panel"
              style={{
                padding: '40px 20px',
                textAlign: 'center',
                color: '#64748b',
                marginTop: '16px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '12px' }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="4" y="2" width="16" height="20" rx="2" ry="2"></rect>
                  <line x1="9" y1="22" x2="9" y2="22.01"></line>
                  <line x1="15" y1="22" x2="15" y2="22.01"></line>
                  <line x1="9" y1="6" x2="9" y2="6.01"></line>
                  <line x1="15" y1="6" x2="15" y2="6.01"></line>
                  <line x1="9" y1="10" x2="9" y2="10.01"></line>
                  <line x1="15" y1="10" x2="15" y2="10.01"></line>
                  <line x1="9" y1="14" x2="9" y2="14.01"></line>
                  <line x1="15" y1="14" x2="15" y2="14.01"></line>
                  <line x1="9" y1="18" x2="9" y2="18.01"></line>
                  <line x1="15" y1="18" x2="15" y2="18.01"></line>
                </svg>
              </div>
              <h3 style={{ margin: '0 0 6px', color: '#0f172a' }}>No companies found</h3>
              <p style={{ margin: 0, fontSize: '13px' }}>
                {search ? 'Try adjusting your search terms.' : 'Click "Add company" to register your first company.'}
              </p>
            </div>
          )}

        </>
      )}

      {/* Edit Company Modal */}
      {editingCompany && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setEditingCompany(null);
          }}
        >
          <div className="modal" style={{ maxWidth: '720px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">ORGANIZATION SETUP</p>
                <h2>Edit Company Details</h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setEditingCompany(null)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <CompanyForm
                company={editingCompany}
                onSave={handleSaveCompany}
                close={() => setEditingCompany(null)}
                flash={flash}
              />
            </div>
          </div>
        </div>
      )}

      {/* Add Company Modal */}
      {addingCompany && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setAddingCompany(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '720px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">ORGANIZATION SETUP</p>
                <h2>Add New Company</h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setAddingCompany(false)}
              >
                ×
              </button>
            </div>
            <div className="modal-body">
              <CompanyForm
                onSave={handleSaveCompany}
                close={() => setAddingCompany(false)}
                flash={flash}
                parentCompanies={isSuper ? companies.filter(c => !(c as any).parentCompanyId) : undefined}
                defaultParentCompanyId={viewingParent ? Number(viewingParent.id) : undefined}
              />
            </div>
          </div>
        </div>
      )}


      {payrollRulesOpen && payrollRulesCompanyId !== '' && (
        <PayrollSettings
          companyId={Number(payrollRulesCompanyId)}
          companyName={companies.find(c => Number(c.id) === Number(payrollRulesCompanyId))?.name || ''}
          onClose={() => setPayrollRulesOpen(false)}
          onSaved={() => setReloadKey(k => k + 1)}
        />
      )}

      {allocOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setAllocOpen(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '640px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">ENTERPRISE SHARED POOL</p>
                <h2>Distribute Employee Slots</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setAllocOpen(false)}>×</button>
            </div>
            <div className="modal-body">
              {allocLoading || !allocData ? (
                <p style={{ color: '#64748b', fontSize: 13 }}>Loading group companies and employee usage…</p>
              ) : (
                <form onSubmit={saveAllocations}>
                  {(() => {
                    const reserved = allocData.companies.reduce((sum, c) => {
                      const raw = allocDraft[c.id]?.trim();
                      const val = raw ? Number(raw) : 0;
                      return sum + Math.max(c.activeEmployees, Number.isFinite(val) ? val : 0);
                    }, 0);
                    const over = allocData.groupMax > 0 && reserved > allocData.groupMax;
                    const belowActive = allocData.companies.some(c => {
                      const raw = allocDraft[c.id]?.trim();
                      return raw !== '' && raw !== undefined && Number(raw) < c.activeEmployees;
                    });
                    return (
                      <>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '12px 14px', borderRadius: 12, background: over ? '#fef2f2' : '#f8fafc', border: `1px solid ${over ? '#fecaca' : '#e2e8f0'}`, marginBottom: 14 }}>
                          <div>
                            <div style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>
                              Shared Group Pool: {allocData.groupActive} active / {allocData.groupMax > 0 ? allocData.groupMax : 'Unlimited'} total
                            </div>
                            <div style={{ fontSize: 12, color: over ? '#dc2626' : '#64748b', marginTop: 2 }}>
                              Allocated + unallocated active: <strong>{reserved}</strong> {allocData.groupMax > 0 ? `/ ${allocData.groupMax}` : ''}
                              {over ? ' — exceeds group limit!' : allocData.groupMax > 0 ? ` (${Math.max(0, allocData.groupMax - reserved)} remaining)` : ''}
                            </div>
                          </div>
                        </div>

                        <p style={{ fontSize: 12.5, color: '#64748b', margin: '0 0 12px' }}>
                          Assign an explicit employee cap per company, or leave blank to share from the remaining unallocated pool.
                        </p>

                        <div style={{ display: 'grid', gap: 10, maxHeight: 340, overflowY: 'auto', marginBottom: 16 }}>
                          {allocData.companies.map(c => {
                            const raw = allocDraft[c.id] ?? '';
                            const invalidMin = raw.trim() !== '' && Number(raw) < c.activeEmployees;
                            return (
                              <div key={c.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 12px', borderRadius: 10, border: `1px solid ${invalidMin ? '#fecaca' : '#e2e8f0'}`, background: '#fff' }}>
                                <div>
                                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
                                    {c.name} {c.parentCompanyId == null ? <span style={{ fontSize: 11, color: '#2563eb', fontWeight: 600 }}>(Head)</span> : <span style={{ fontSize: 11, color: '#64748b', fontWeight: 500 }}>(Subcompany)</span>}
                                  </div>
                                  <div style={{ fontSize: 12, color: invalidMin ? '#dc2626' : '#64748b' }}>
                                    {c.activeEmployees} active employee(s){invalidMin ? ` — minimum ${c.activeEmployees}` : ''}
                                  </div>
                                </div>
                                <input
                                  type="number"
                                  min={c.activeEmployees}
                                  placeholder="Flexible"
                                  value={raw}
                                  onChange={e => setAllocDraft(prev => ({ ...prev, [c.id]: e.target.value }))}
                                  style={{ width: 120, height: 36, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 13, textAlign: 'right' }}
                                />
                              </div>
                            );
                          })}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                          <button type="button" className="secondary-btn" onClick={() => setAllocOpen(false)}>Cancel</button>
                          <button type="submit" className="primary-btn" disabled={allocSaving || over || belowActive}>
                            {allocSaving ? 'Saving…' : 'Save Distribution'}
                          </button>
                        </div>
                      </>
                    );
                  })()}
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmNode}
      {passwordConfirmNode}
    </>
  );
}
