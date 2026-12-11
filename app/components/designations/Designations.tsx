'use client';

import { DepartmentSelect } from '@/app/components/common/DepartmentSelect';
import React, { useEffect, useMemo, useState } from 'react';
import { DesignationItem, Employee, Modal } from '@/app/types/hrm';
import { PageHeader } from '@/app/components/common/UI';
import { CompanyBadge } from '@/app/components/common/CompanyBadge';
import { CategoriesModal, CategoryPicker } from './CategoryPicker';
import { Icon, RowMenu, StatusBadge, compareStaffId, useConfirm } from '@/app/components/common/ui-kit';


export function DesignationMembersModal({
  designation,
  employees,
  onClose,
  onAddEmployee,
}: {
  designation: DesignationItem;
  employees: Employee[];
  onClose: () => void;
  onAddEmployee: () => void;
}) {
  const assigned = employees
    .filter(e => e.designation?.toLowerCase().trim() === designation.name.toLowerCase().trim())
    .sort((a, b) => compareStaffId(String((a as any).staffId || ''), String((b as any).staffId || '')));

  return (
    <div
      className="modal-backdrop"
      onClick={e => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '680px' }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">{designation.department.toUpperCase()} DEPARTMENT</p>
            <h2>{designation.name}</h2>
            <p style={{ margin: '3px 0 0', fontSize: '12px', color: '#64748b' }}>
              {assigned.length} assigned live {assigned.length === 1 ? 'employee' : 'employees'}
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body" style={{ maxHeight: '450px', overflowY: 'auto' }}>
          {assigned.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '30px 20px',
                background: '#f8fafc',
                borderRadius: '8px',
                border: '1px dashed #cbd5e1',
              }}
            >
              <h4 style={{ margin: '10px 0 4px', color: '#0f172a', fontSize: '14px' }}>
                No active staff assigned to this role yet
              </h4>
              <p style={{ margin: '0 0 16px', color: '#64748b', fontSize: '12px' }}>
                You can register new candidates or assign existing staff to{' '}
                <strong>{designation.name}</strong>.
              </p>
              <button
                type="button"
                className="primary-btn"
                onClick={onAddEmployee}
                style={{ fontSize: '12px' }}
              >
                Register employee for this role
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {assigned.map(emp => {
                const initials = emp.name
                  .split(' ')
                  .map(n => n[0])
                  .join('')
                  .slice(0, 2)
                  .toUpperCase();
                const code = String((emp as any).staffId || (emp as any).staff_id || '');
                return (
                  <div
                    key={emp.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '12px 14px',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <div
                        style={{
                          width: '38px',
                          height: '38px',
                          borderRadius: '50%',
                          background: '#0f172a',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '13px',
                        }}
                      >
                        {initials}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <strong style={{ fontSize: '13px', color: '#0f172a' }}>{emp.name}</strong>
                          {code && (
                            <span style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace' }}>
                              ({code})
                            </span>
                          )}
                          <span className="soft-tag" style={{ fontSize: '10px' }}>
                            {emp.category}
                          </span>
                        </div>
                        <div
                          style={{
                            fontSize: '11.5px',
                            color: '#64748b',
                            marginTop: '2px',
                            display: 'flex',
                            gap: '12px',
                          }}
                        >
                          <span>{emp.workingEmail}</span>
                          <span>{emp.phone}</span>
                        </div>
                      </div>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <StatusBadge status={String(emp.status)} />
                      <p style={{ margin: '3px 0 0', fontSize: '10px', color: '#94a3b8' }}>
                        Joined {emp.joined}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose}>
            Close
          </button>
          <button type="button" className="primary-btn" onClick={onAddEmployee}>
            <Icon name="plus" />Add employee
          </button>
        </div>
      </div>
    </div>
  );
}

export function EditDesignationModal({
  designation,
  onSave,
  onClose,
}: {
  designation: DesignationItem;
  onSave: (d: DesignationItem) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    name: designation.name,
    department: designation.department,
    category: designation.category,
    description: designation.description || '',
    status: designation.status,
  });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.department.trim()) return setError('Choose the department.');
    if (!String(form.category || '').trim()) return setError('Choose a category (or add one with "New").');
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/designations/${designation.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name.trim(), department: form.department.trim(), category: form.category, status: form.status }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) { setError(data.error || `Could not save (HTTP ${res.status}).`); return; }
      onSave({ ...designation, ...form, name: form.name.trim(), department: form.department.trim() });
    } catch {
      setError('Could not reach the server.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={e => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <form className="modal" onSubmit={handleSubmit} style={{ maxWidth: '580px' }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">ORGANIZATION SETUP</p>
            <h2>Edit Designation</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body">
          <div className="form-grid">
            <label className="field wide">
              <span>Designation Name *</span>
              <input
                required
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Senior Frontend Engineer"
              />
            </label>

            <label className="field">
              <span>Department *</span>
              <DepartmentSelect value={form.department} onChange={department => setForm({ ...form, department })} />
            </label>

            <div className="field">
              <span>Category *</span>
              <CategoryPicker
                companyId={Number((designation as any).companyId) || 0}
                department={form.department}
                value={form.category}
                onChange={category => setForm(f => ({ ...f, category: category as any }))}
              />
            </div>

            <label className="field">
              <span>Status *</span>
              <select
                value={form.status}
                onChange={e => setForm({ ...form, status: e.target.value as any })}
              >
                <option value="Active">Active</option>
                <option value="Archived">Archived</option>
              </select>
            </label>

            <label className="field wide">
              <span>Role Purpose & Description</span>
              <input
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
                placeholder="Brief summary of duties and purpose"
              />
            </label>
          </div>
        </div>

        {error && <div style={{ padding: '0 20px 10px', color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="primary-btn" disabled={saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function Designations({
  designations,
  setDesignations,
  employees,
  openModal,
  flash,
}: {
  designations: DesignationItem[];
  setDesignations: (d: DesignationItem[]) => void;
  employees: Employee[];
  openModal: (m: Modal) => void;
  flash: (s: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [companyFilter, setCompanyFilter] = useState<string>('All');
  const [catFilter, setCatFilter] = useState('All');
  const [deptFilter, setDeptFilter] = useState('All');
  const [viewingMembersDesig, setViewingMembersDesig] = useState<DesignationItem | null>(null);
  const [editingDesig, setEditingDesig] = useState<DesignationItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [companies, setCompanies] = useState<{ id: number; name: string }[]>([]);
  const [showCategories, setShowCategories] = useState(false);
  const [confirm, confirmNode] = useConfirm();

  /* -------- Fetch companies (for the filter dropdown) -------- */
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/companies', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { companies?: any[] };
        if (!active || !data.companies) return;
        setCompanies(
          data.companies.map((c: any) => ({ id: c.id ?? c.dbId, name: c.name }))
        );
      } catch {
        /* silent */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  /* -------- Fetch designations from the DB -------- */
  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/designations', { cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { designations: any[] };
        if (!active) return;
        setDesignations(data.designations as DesignationItem[]);
      } catch (err) {
        console.error('[designations load]', err);
        if (active) flash('Could not refresh designations from the server');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* -------- Company-scoped slice -------- */
  const scopedByCompany = useMemo(() => {
    if (companyFilter === 'All') return designations;
    return designations.filter(d => {
      const c = (d as any).company;
      if (!c) return false;
      return c === companyFilter;
    });
  }, [designations, companyFilter]);

  const scopedEmployees = useMemo(() => {
    if (companyFilter === 'All') return employees;
    return employees.filter(e => e.company === companyFilter);
  }, [employees, companyFilter]);

  const categoryOptions = useMemo(
    () => Array.from(new Set(scopedByCompany.map(d => d.category).filter(Boolean))).sort(),
    [scopedByCompany]
  );

  const departmentOptions = useMemo(
    () => Array.from(new Set(scopedByCompany.map(d => d.department).filter(Boolean))).sort(),
    [scopedByCompany]
  );

  useEffect(() => {
    setCatFilter('All');
    setDeptFilter('All');
  }, [companyFilter]);

  const filtered = scopedByCompany.filter(d => {
    const matchSearch =
      d.name.toLowerCase().includes(search.toLowerCase()) ||
      (d.description && d.description.toLowerCase().includes(search.toLowerCase())) ||
      d.department.toLowerCase().includes(search.toLowerCase());
    const matchCat = catFilter === 'All' || d.category === catFilter;
    const matchDept = deptFilter === 'All' || d.department === deptFilter;
    return matchSearch && matchCat && matchDept;
  });

  const totalRoles = scopedByCompany.length;
  const assignedStaffCount = scopedEmployees.length;
  const departmentCount = new Set(scopedByCompany.map(d => d.department)).size;
  const interneeTracks = scopedByCompany.filter(d => d.category === 'Internee').length;

  const toggleStatus = async (id: string) => {
    const target = designations.find(d => d.id === id);
    if (!target) return;
    const next = target.status === 'Active' ? 'Archived' : 'Active';
    try {
      const res = await fetch(`/api/designations/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error();
      setDesignations(designations.map(d => (d.id === id ? { ...d, status: next } : d)));
      flash(`Designation "${target.name}" is now ${next}`);
    } catch {
      flash('Failed to update designation status.');
    }
  };

  const deleteDesig = async (d: DesignationItem) => {
    if (!(await confirm({ title: `Delete designation "${d.name}"?`, message: 'This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    try {
      const res = await fetch(`/api/designations/${d.id}`, { method: 'DELETE' });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        flash(data.error || 'Unable to delete designation.');
        return;
      }
      setDesignations(designations.filter(item => item.id !== d.id));
      flash(`Designation "${d.name}" removed successfully.`);
    } catch {
      flash('Failed to delete designation.');
    }
  };

  const scopeLabel = companyFilter === 'All' ? 'All companies' : companyFilter;

  return (
    <>
      <PageHeader
        eyebrow="ORGANIZATION STRUCTURE & ROLES"
        title="Designations"
        desc="Maintain organizational job titles, departmental mapping, and live active employee assignments."
      >
        <button type="button" className="secondary-btn" onClick={() => setShowCategories(true)}>
          <Icon name="settings" />Manage categories
        </button>
        <button type="button" className="primary-btn" onClick={() => openModal('designation')}>
          <Icon name="plus" />Add designation
        </button>
      </PageHeader>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: '14px',
          marginBottom: '20px',
        }}
      >
        {([
          ['Total Designations', loading ? '…' : totalRoles, '#0284c7'],
          ['Assigned Employees', assignedStaffCount, '#16a34a'],
          ['Departments', loading ? '…' : departmentCount, '#8b5cf6'],
          ['Internship Positions', loading ? '…' : interneeTracks, '#f59e0b'],
        ] as [string, string | number, string][]).map(([label, value, color]) => (
          <div key={label} className="panel" style={{ padding: '16px 18px', borderLeft: `4px solid ${color}` }}>
            <small style={{ color: '#64748b', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              {label}
            </small>
            <div style={{ marginTop: '6px' }}>
              <span style={{ fontSize: '26px', fontWeight: 700, color: '#0f172a', lineHeight: 1 }}>{value}</span>
            </div>
            <span style={{ fontSize: '10px', color: '#94a3b8' }}>{scopeLabel}</span>
          </div>
        ))}
      </div>

      <section className="panel table-panel">
        <div className="table-toolbar" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div className="inline-search" style={{ minWidth: '240px' }}>
            <Icon name="search" />
            <input
              placeholder="Search designations, roles, or description..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>

          <select value={companyFilter} onChange={e => setCompanyFilter(e.target.value)}>
            <option value="All">All companies</option>
            {companies.map(c => (
              <option key={c.id} value={c.name}>{c.name}</option>
            ))}
          </select>

          <select value={deptFilter} onChange={e => setDeptFilter(e.target.value)}>
            <option value="All">All departments</option>
            {departmentOptions.map(dept => (
              <option key={dept} value={dept}>{dept}</option>
            ))}
          </select>

          <select value={catFilter} onChange={e => setCatFilter(e.target.value)}>
            <option value="All">All categories</option>
            {categoryOptions.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>

        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>Designation & Role Purpose</th>
                <th>Company</th>
                <th>Department</th>
                <th>Category</th>
                <th>Live Assigned Staff</th>
                <th>Status</th>
                <th style={{ width: 56, textAlign: 'right' }} aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                    Loading designations…
                  </td>
                </tr>
              )}
              {!loading && filtered.map(d => {
                const assignedEmployees = employees.filter(
                  e => e.designation?.toLowerCase().trim() === d.name.toLowerCase().trim()
                );
                const count = assignedEmployees.length;

                return (
                  <tr key={d.id} className="clickable-row" title="View team"
                    onClick={ev => { if (!(ev.target as HTMLElement).closest('button, .ui-menu')) setViewingMembersDesig(d); }}>
                    <td>
                      <div>
                        <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>{d.name}</strong>
                        {d.description && (
                          <p style={{ margin: '2px 0 0', fontSize: '11px', color: '#64748b' }}>
                            {d.description}
                          </p>
                        )}
                      </div>
                    </td>
                    <td>
                      <CompanyBadge name={(d as any).company} />
                    </td>
                    <td>
                      <span
                        style={{
                          background: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          fontWeight: 600,
                          color: '#334155',
                        }}
                      >
                        {d.department}
                      </span>
                    </td>
                    <td>
                      <span className="soft-tag">{d.category}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setViewingMembersDesig(d)}
                        style={{
                          border: 'none',
                          background: count > 0 ? '#ecfdf5' : '#f8fafc',
                          color: count > 0 ? '#065f46' : '#64748b',
                          padding: '4px 10px',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                        }}
                      >
                        <Icon name="users" size={12} />
                        <span>{count} {count === 1 ? 'employee' : 'employees'}</span>
                      </button>
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => toggleStatus(d.id)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
                        title="Click to toggle Active / Archived status"
                      >
                        <StatusBadge status={d.status === 'Active' ? 'active' : 'archived'} />
                      </button>
                    </td>
                    <td>
                      <div style={{ textAlign: 'right' }}>
                        <RowMenu
                          label={`Actions for ${d.name}`}
                          items={[
                            { label: 'View team', icon: 'users', onClick: () => setViewingMembersDesig(d) },
                            { label: 'Edit', icon: 'edit', onClick: () => setEditingDesig(d) },
                            { label: d.status === 'Active' ? 'Archive' : 'Make active', icon: 'refresh', onClick: () => toggleStatus(d.id) },
                            { label: 'Delete', icon: 'trash', danger: true, onClick: () => deleteDesig(d) },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!loading && filtered.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                    No designations found matching your search or filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {viewingMembersDesig && (
        <DesignationMembersModal
          designation={viewingMembersDesig}
          employees={employees}
          onClose={() => setViewingMembersDesig(null)}
          onAddEmployee={() => {
            setViewingMembersDesig(null);
            openModal('employee');
          }}
        />
      )}

      {confirmNode}

      {showCategories && (
        <CategoriesModal companies={companies} onClose={() => setShowCategories(false)} />
      )}

      {editingDesig && (
        <EditDesignationModal
          designation={editingDesig}
          onSave={updated => {
            setDesignations(designations.map(item => (item.id === updated.id ? updated : item)));
            setEditingDesig(null);
            flash(`Designation "${updated.name}" updated successfully.`);
          }}
          onClose={() => setEditingDesig(null)}
        />
      )}
    </>
  );
}
