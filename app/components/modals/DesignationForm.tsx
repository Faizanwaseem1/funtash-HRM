'use client';

import { DepartmentSelect } from '@/app/components/common/DepartmentSelect';
import React, { useEffect, useState } from 'react';
import { DesignationItem } from '@/app/types/hrm';
import { CategoryPicker } from '@/app/components/designations/CategoryPicker';

export function DesignationForm({
  onAdd,
  close,
  flash,
}: {
  onAdd: (d: DesignationItem) => void;
  close: () => void;
  flash: (s: string) => void;
}) {
  const [companyOptions, setCompanyOptions] = useState<{ id: number; name: string }[]>([]);

  useEffect(() => {
    fetch('/api/companies', { cache: 'no-store' })
      .then(res => res.json() as Promise<{ companies?: { id: number; name: string }[] }>)
      .then(data => {
        if (Array.isArray(data.companies) && data.companies.length > 0) {
          setCompanyOptions(data.companies);
        }
      })
      .catch(() => {});
  }, []);

  const [form, setForm] = useState({
    name: '',
    companyId: 0,
    department: 'Engineering',
    category: '' as DesignationItem['category'],
    status: 'Active' as DesignationItem['status'],
    description: '',
  });

  // Default to the first real company once the list loads
  useEffect(() => {
    if (companyOptions.length > 0 && !form.companyId) {
      setForm(f => ({ ...f, companyId: companyOptions[0].id }));
    }
  }, [companyOptions]);

  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    if (!form.department.trim()) {
      flash('Please choose or type a department.');
      return;
    }
    if (!form.companyId) {
      flash('Please select which company this designation belongs to.');
      return;
    }
    if (!String(form.category || '').trim()) {
      flash('Please choose a category (or add one with "＋ New").');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/designations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          companyId: form.companyId,
          department: form.department.trim(),
          category: form.category,
          status: form.status,
        }),
      });
      const data = (await res.json()) as { designation?: DesignationItem; error?: string };
      if (!res.ok || !data.designation) {
        flash(data.error || 'Unable to create designation.');
        setSaving(false);
        return;
      }
      const companyName = companyOptions.find(c => c.id === form.companyId)?.name || '';
      onAdd(data.designation);
      flash(`Designation "${data.designation.name}" created under ${companyName} — ${data.designation.department}!`);
      close();
    } catch {
      flash('Failed to create designation.');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit}>
      <div className="form-step-banner">
        <div className="form-step-icon">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="14" x="2" y="7" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Designation details</div>
          <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
            Assign a job role under a company, department, and category.
          </div>
        </div>
      </div>
      <div className="form-grid">
        <label className="field wide">
          <span>Designation Name *</span>
          <input
            required
            autoFocus
            placeholder="e.g. DevOps Engineer / Cloud Specialist"
            value={form.name}
            onChange={e => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label className="field">
          <span>Company *</span>
          <select
            value={form.companyId}
            onChange={e => setForm({ ...form, companyId: Number(e.target.value) })}
          >
            <option value={0} disabled>
              Select company…
            </option>
            {companyOptions.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Department *</span>
          <DepartmentSelect value={form.department} onChange={department => setForm({ ...form, department })} />
        </label>
        <div className="field">
          <span>Category *</span>
          <CategoryPicker
            companyId={form.companyId}
            department={form.department}
            value={form.category}
            onChange={category => setForm(f => ({ ...f, category: category as any }))}
          />
        </div>
        <label className="field">
          <span>Status</span>
          <select
            value={form.status}
            onChange={e => setForm({ ...form, status: e.target.value as any })}
          >
            <option value="Active">Active</option>
            <option value="Archived">Archived</option>
          </select>
        </label>
        <label className="field wide">
          <span>Role Description & Purpose</span>
          <input
            placeholder="e.g. Infrastructure automation, CI/CD pipelines and cloud reliability"
            value={form.description}
            onChange={e => setForm({ ...form, description: e.target.value })}
          />
        </label>
      </div>
      <div
        className="modal-footer"
        style={{ padding: '16px 0 0', marginTop: '16px', borderTop: '1px solid #e2e8f0' }}
      >
        <button type="button" className="secondary-btn" onClick={close}>
          Cancel
        </button>
        <button type="submit" className="primary-btn" disabled={saving}>
          {saving ? 'Saving…' : 'Create Designation'}
        </button>
      </div>
    </form>
  );
}