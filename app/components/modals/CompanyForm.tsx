'use client';

import React, { useState } from 'react';
import { CompanyItem } from '@/app/types/hrm';
import { apiFetch } from '@/app/lib/leave/csrf-client';

export function CompanyForm({
  company,
  onSave,
  close,
  flash,
  parentCompanies,
  defaultParentCompanyId,
}: {
  company?: CompanyItem | null;
  onSave: (c: CompanyItem) => void;
  close: () => void;
  flash: (s: string) => void;
  parentCompanies?: { id: number | string; name: string }[];
  defaultParentCompanyId?: number;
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

  const [form, setForm] = useState({
    name: company?.name || '',
    address: company?.address === 'Not configured' ? '' : (company?.address || ''),
    website: company?.website === 'Not configured' ? '' : (company?.website || ''),
    phone: company?.phone === 'Not configured' ? '' : (company?.phone || ''),
    focalPersonName: company?.focalPersonName === 'Not assigned' ? '' : (company?.focalPersonName || ''),
    focalPersonEmail: company?.focalPersonEmail || '',
    ownerEmail: company?.ownerEmail || '',
    hrEmail: company?.hrEmail || '',
    logo: getInitialLogo(),
    isActive: company ? company.isActive : true,
    isPrimary: company ? Boolean(company.isPrimary) : false,
  });

  const [saving, setSaving] = useState(false);
  const [parentCompanyId, setParentCompanyId] = useState<string>(defaultParentCompanyId ? String(defaultParentCompanyId) : '');
  const [subAdminName, setSubAdminName] = useState('');
  const [subAdminEmail, setSubAdminEmail] = useState('');
  const [subAdminPassword, setSubAdminPassword] = useState('');
  const [showSubPass, setShowSubPass] = useState(false);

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

    const payload: CompanyItem & { parentCompanyId?: number | null; subAdminName?: string; subAdminEmail?: string; subAdminPassword?: string } = {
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
      ...(!isEditing && parentCompanyId ? { parentCompanyId: Number(parentCompanyId) } : {}),
      ...(!isEditing && (subAdminEmail.trim() || subAdminPassword)
        ? {
            subAdminName: subAdminName.trim(),
            subAdminEmail: subAdminEmail.trim().toLowerCase(),
            subAdminPassword,
          }
        : {}),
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
            placeholder="e.g. owner@company.com"
            value={form.ownerEmail}
            onChange={e => setForm({ ...form, ownerEmail: e.target.value })}
          />
        </label>

        <label className="field">
          <span>HR Email *</span>
          <input
            type="email"
            required
            placeholder="e.g. hr@company.com"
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

        {!isEditing && parentCompanies && parentCompanies.length > 0 && (
          <label className="field wide">
            <span>Parent Company (Optional — leave blank for top-level company)</span>
            <select value={parentCompanyId} onChange={e => setParentCompanyId(e.target.value)}>
              <option value="">None — Top-level / Head Company</option>
              {parentCompanies.map(pc => (
                <option key={pc.id} value={String(pc.id)}>{pc.name}</option>
              ))}
            </select>
          </label>
        )}

        {!isEditing && (
          <div className="wide" style={{ marginTop: 8, padding: 14, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
            <strong style={{ fontSize: 13, color: '#0f172a', display: 'block' }}>Sub-Admin Login (Optional)</strong>
            <p style={{ margin: '2px 0 10px', fontSize: 11.5, color: '#64748b' }}>
              Create a login and password for the sub-admin of this company. They will only see and manage this company.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label className="field">
                <span>Sub-Admin Name</span>
                <input
                  placeholder="e.g. Ayesha Khan"
                  value={subAdminName}
                  onChange={e => setSubAdminName(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Sub-Admin Email</span>
                <input
                  type="email"
                  placeholder="e.g. admin@newcompany.com"
                  value={subAdminEmail}
                  onChange={e => setSubAdminEmail(e.target.value)}
                />
              </label>
              <label className="field" style={{ gridColumn: '1 / -1' }}>
                <span>Sub-Admin Password</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type={showSubPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="At least 10 characters with upper, lower & number"
                    value={subAdminPassword}
                    onChange={e => setSubAdminPassword(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button type="button" className="secondary-btn btn-sm" onClick={() => setShowSubPass(s => !s)}>
                    {showSubPass ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>
            </div>
          </div>
        )}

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
