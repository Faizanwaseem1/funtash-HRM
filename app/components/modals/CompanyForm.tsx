'use client';

import React, { useState } from 'react';
import { CompanyItem } from '@/app/types/hrm';
import { apiFetch } from '@/app/lib/leave/csrf-client';

export function CompanyForm({
  company,
  onSave,
  close,
  flash,
}: {
  company?: CompanyItem | null;
  onSave: (c: CompanyItem) => void;
  close: () => void;
  flash: (s: string) => void;
}) {
  const isEditing = Boolean(company);

  const getInitialLogo = () => {
    if (company?.logo && company.logo !== 'CO') return company.logo;
    if (company?.name) {
      return company.name
        .split(' ')
        .filter(Boolean)
        .map(w => w[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();
    }
    return 'CO';
  };

  const isGrape = company?.name?.toLowerCase().includes('grape');
  const defaultOwner = isGrape ? 'hamzamalik36@gmail.com' : 'ahmadaziz764@gmail.com';
  const defaultHr = isGrape ? 'hrgrapetechnologies@gmail.com' : 'hrfuntash@gmail.com';

  const [form, setForm] = useState({
    name: company?.name || '',
    address: company?.address === 'Not configured' ? '' : (company?.address || ''),
    website: company?.website === 'Not configured' ? '' : (company?.website || ''),
    phone: company?.phone === 'Not configured' ? '' : (company?.phone || ''),
    focalPersonName: company?.focalPersonName === 'Not assigned' ? '' : (company?.focalPersonName || ''),
    focalPersonEmail: company?.focalPersonEmail || defaultHr,
    ownerEmail: company?.ownerEmail || defaultOwner,
    hrEmail: company?.hrEmail || defaultHr,
    logo: getInitialLogo(),
    isActive: company ? company.isActive : true,
    isPrimary: company ? Boolean(company.isPrimary) : false,
  });

  const [saving, setSaving] = useState(false);

  const handleNameChange = (nameVal: string) => {
    const updated = { ...form, name: nameVal };
    // Auto-update logo initials if user hasn't typed a custom one
    if (!form.logo || form.logo === getInitialLogo() || form.logo === 'CO') {
      const initials = nameVal
        .split(' ')
        .filter(Boolean)
        .map(w => w[0])
        .slice(0, 2)
        .join('')
        .toUpperCase();
      if (initials) updated.logo = initials;
    }
    setForm(updated);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;

    setSaving(true);
    const logoVal =
      form.logo.trim().toUpperCase() ||
      form.name
        .split(' ')
        .filter(Boolean)
        .map(w => w[0])
        .slice(0, 2)
        .join('')
        .toUpperCase() ||
      'CO';

    const payload: CompanyItem = {
      id: company?.id || `COMP-${Date.now()}`,
      name: form.name.trim(),
      address: form.address.trim() || 'Not configured',
      website: form.website.trim() || 'Not configured',
      phone: form.phone.trim() || 'Not configured',
      focalPersonName: form.focalPersonName.trim() || 'Not assigned',
      focalPersonEmail: form.focalPersonEmail.trim(),
      ownerEmail: form.ownerEmail.trim(),
      hrEmail: form.hrEmail.trim(),
      logo: logoVal,
      logoKey: logoVal,
      isActive: form.isActive,
      isPrimary: form.isPrimary,
      employeeCount: company?.employeeCount || 0,
    };

    try {
      const method = isEditing ? 'PUT' : 'POST';
      const res = await apiFetch('/api/companies', {
        method,
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) {
        const firstField = data.fields ? Object.values(data.fields as Record<string, string>)[0] : '';
        flash((data.error || 'Company could not be saved.') + (firstField ? ` ${firstField}` : ''));
        setSaving(false);
        return;
      }
      if (data.company) {
        Object.assign(payload, data.company);
      }
      if (data.message) flash(data.message);
    } catch {
      flash('Could not reach the server. Nothing was saved.');
      setSaving(false);
      return;
    }

    onSave(payload);
    flash(
      `Company "${payload.name}" ${isEditing ? 'details updated' : 'added'} successfully.`
    );
    setSaving(false);
    close();
  };

  return (
    <form onSubmit={handleSubmit}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '18px', padding: '12px 14px', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
        <div
          style={{
            width: '48px',
            height: '48px',
            borderRadius: '10px',
            background: 'linear-gradient(135deg, #dce8ff, #a9c5fa)',
            color: '#2455ac',
            display: 'grid',
            placeItems: 'center',
            fontWeight: 800,
            fontSize: '17px',
            letterSpacing: '0.05em',
            boxShadow: '0 2px 6px rgba(36,85,172,0.15)',
          }}
        >
          {form.logo || 'CO'}
        </div>
        <div>
          <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>
            {form.name || 'New Company Name'}
          </strong>
          <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>
            {form.address || 'Address pending'} {form.isPrimary ? '• Primary Organization' : ''}
          </p>
        </div>
      </div>

      <div className="form-grid">
        <label className="field wide">
          <span>Company Name *</span>
          <input
            required
            autoFocus
            placeholder="e.g. Funtash Technologies"
            value={form.name}
            onChange={e => handleNameChange(e.target.value)}
          />
        </label>

        <label className="field wide">
          <span>Office Address / Location *</span>
          <input
            required
            placeholder="e.g. House 14, Street 22, Sector I-8/2, Islamabad HQ"
            value={form.address}
            onChange={e => setForm({ ...form, address: e.target.value })}
          />
        </label>

        <label className="field">
          <span>Website</span>
          <input
            placeholder="e.g. https://funtashtech.com"
            value={form.website}
            onChange={e => setForm({ ...form, website: e.target.value })}
          />
        </label>

        <label className="field">
          <span>Contact Phone Number *</span>
          <input
            required
            placeholder="e.g. +92 51 000 0000"
            value={form.phone}
            onChange={e => setForm({ ...form, phone: e.target.value })}
          />
        </label>

        <label className="field">
          <span>Focal Person Name *</span>
          <input
            required
            placeholder="e.g. HR Administrator"
            value={form.focalPersonName}
            onChange={e => setForm({ ...form, focalPersonName: e.target.value })}
          />
        </label>

        <label className="field">
          <span>Focal Person Email</span>
          <input
            type="email"
            placeholder="e.g. focal@company.com"
            value={form.focalPersonEmail}
            onChange={e => setForm({ ...form, focalPersonEmail: e.target.value })}
          />
        </label>

        <label className="field">
          <span>Owner Email *</span>
          <input
            type="email"
            required
            placeholder="e.g. ahmadaziz764@gmail.com"
            value={form.ownerEmail}
            onChange={e => setForm({ ...form, ownerEmail: e.target.value })}
          />
        </label>

        <label className="field">
          <span>HR Email *</span>
          <input
            type="email"
            required
            placeholder="e.g. hrfuntash@gmail.com"
            value={form.hrEmail}
            onChange={e => setForm({ ...form, hrEmail: e.target.value })}
          />
        </label>

        <label className="field">
          <span>Company Logo Initials (2 Letters)</span>
          <input
            maxLength={4}
            placeholder="e.g. FT"
            value={form.logo}
            onChange={e => setForm({ ...form, logo: e.target.value.toUpperCase() })}
          />
        </label>

        <label className="field">
          <span>Status *</span>
          <select
            value={form.isActive ? 'Active' : 'Inactive'}
            onChange={e => setForm({ ...form, isActive: e.target.value === 'Active' })}
          >
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </select>
        </label>

        <div className="wide" style={{ marginTop: '4px' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px', color: '#334155' }}>
            <input
              type="checkbox"
              checked={form.isPrimary}
              onChange={e => setForm({ ...form, isPrimary: e.target.checked })}
              style={{ width: '16px', height: '16px', cursor: 'pointer' }}
            />
            <span style={{ fontWeight: 600 }}>Set as Primary Workspace Company</span>
          </label>
        </div>
      </div>

      <div
        className="modal-footer"
        style={{ padding: '16px 0 0', marginTop: '16px', borderTop: '1px solid #e2e8f0' }}
      >
        <button type="button" className="secondary-btn" onClick={close} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="primary-btn" disabled={saving}>
          {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Company'}
        </button>
      </div>
    </form>
  );
}
