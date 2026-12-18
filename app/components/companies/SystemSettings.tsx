'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { companyLogoSrc, getCompanyDetails, registerCompanies, type CompanyItem } from '@/app/types/hrm';
import { SenderSettings } from '@/app/components/reports/SenderSettings';
type Me = { role: string; companyId: number | null; email: string };

type Draft = {
  name: string;
  address: string;
  phone: string;
  website: string;
  focalPersonName: string;
  focalPersonEmail: string;
  logoUrl: string;
};

async function readJson(res: Response) {
  try {
    return (await res.json()) as Record<string, any>;
  } catch {
    return {} as Record<string, any>;
  }
}

const toDraft = (c: CompanyItem): Draft => ({
  name: c.name || '',
  address: c.address === 'Not configured' ? '' : c.address || '',
  phone: c.phone === 'Not configured' ? '' : c.phone || '',
  website: c.website || '',
  focalPersonName: c.focalPersonName === 'Not assigned' ? '' : c.focalPersonName || '',
  focalPersonEmail: c.focalPersonEmail || '',
  logoUrl: c.logoUrl || '',
});

/**
 * System Settings: the source of truth for each company's identity (name, logo, contact details)
 * and who its emails come from. Super admins can switch company; company admins only see their own.
 */
export function SystemSettings({ flash, onChanged }: { flash: (s: string) => void; onChanged: () => void }) {
  const [me, setMe] = useState<Me | null>(null);
  const [companies, setCompanies] = useState<CompanyItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [logoBust, setLogoBust] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [meRes, coRes] = await Promise.all([
        fetch('/api/auth/me', { cache: 'no-store' }),
        fetch('/api/companies', { cache: 'no-store' }),
      ]);
      const meData = await readJson(meRes);
      const coData = await readJson(coRes);
      if (!coRes.ok) throw new Error(coData.error || 'Companies could not be loaded.');
      const user = meData.user || {};
      setMe({ role: String(user.role || ''), companyId: user.companyId ?? null, email: String(user.email || '') });
      const list = (coData.companies || []) as CompanyItem[];
      registerCompanies(list as any);
      setCompanies(list);
      setSelectedId(cur => {
        if (cur && list.some(c => Number(c.id) === cur)) return cur;
        const own = list.find(c => Number(c.id) === Number(user.companyId));
        return Number((own || list[0])?.id) || null;
      });
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const company = companies.find(c => Number(c.id) === selectedId) || null;
  const isSuper = me?.role === 'super_admin';
  const canEdit = Boolean(me && company && (isSuper || (me.role === 'company_admin' && Number(me.companyId) === Number(company.id))));

  useEffect(() => {
    if (company) {
      setDraft(toDraft(company));
      setFields({});
    }
  }, [company]);

  if (error) {
    return (
      <div className="device-alert error">
        <strong>System settings unavailable</strong>
        <span>{error}</span>
        <button type="button" onClick={load}>Retry</button>
      </div>
    );
  }
  if (!company || !draft || !me) return <p style={{ fontSize: 13, color: '#64748b' }}>Loading…</p>;

  const set = (key: keyof Draft, value: string) => setDraft({ ...draft, [key]: value });
  const changed = JSON.stringify(draft) !== JSON.stringify(toDraft(company));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('save');
    setFields({});
    try {
      const res = await apiFetch('/api/companies', {
        method: 'PUT',
        body: JSON.stringify({ id: company.id, ...draft, logoUrl: draft.logoUrl || null }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        if (data.fields) setFields(data.fields);
        throw new Error(data.error || 'Could not save.');
      }
      flash(`Settings saved for ${draft.name}.`);
      await load();
      onChanged();
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const upload = async (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      flash('The image is larger than 2 MB. Please use a smaller file.');
      return;
    }
    setBusy('logo');
    try {
      const fd = new FormData();
      fd.append('logo', file);
      const headers = new Headers();
      const token = document.cookie.match(/(?:^|;\s*)hrm_csrf=([^;]+)/)?.[1];
      if (token) headers.set('x-csrf-token', decodeURIComponent(token));
      const res = await fetch(`/api/companies/${company.id}/logo`, { method: 'POST', body: fd, headers });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || `Upload failed (HTTP ${res.status}).`);
      flash('Logo updated.');
      setLogoBust(Date.now());
      await load();
      onChanged();
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeLogo = async () => {
    if (!window.confirm('Remove the logo? The company initials will be shown instead.')) return;
    setBusy('logo');
    try {
      const res = await apiFetch(`/api/companies/${company.id}/logo`, { method: 'DELETE' });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || 'Could not remove the logo.');
      flash('Logo removed.');
      await load();
      onChanged();
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setBusy('');
    }
  };

  const preview = companyLogoSrc({ ...getCompanyDetails(company.name), logo: company.logoUrl || '' });
  const field = (key: keyof Draft, label: string, extra: Record<string, unknown> = {}) => (
    <label className={`field ${fields[key] ? 'has-error' : ''}`}>
      <span>{label}</span>
      <input value={draft[key]} onChange={e => set(key, e.target.value)} disabled={!canEdit} {...extra} />
      {fields[key] && <small>{fields[key]}</small>}
    </label>
  );

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <section className="panel" style={{ padding: '22px 24px', borderRadius: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Company identity</h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Name and logo are used across the HRM: sidebar badges, payslips and reports.
            </p>
          </div>
          {isSuper && companies.length > 1 ? (
            <select value={selectedId ?? ''} onChange={e => setSelectedId(Number(e.target.value))}
              style={{ fontSize: 13, padding: '6px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 600 }}>
              {companies.map(c => <option key={c.id} value={c.id}>{c.name}{c.isActive ? '' : ' (inactive)'}</option>)}
            </select>
          ) : (
            <strong style={{ fontSize: 13, color: '#334155' }}>{company.name}</strong>
          )}
        </div>

        {!canEdit && (
          <div className="device-alert" style={{ marginTop: 14, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#475569' }}>
            <strong>View only</strong>
            <span>Only HR administrators of this company can change these settings.</span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 22, marginTop: 18, alignItems: 'start' }}>
          {/* Logo */}
          <div style={{ display: 'grid', gap: 10, justifyItems: 'center', border: '1px solid #e2e8f0', borderRadius: 12, padding: 16, background: '#f8fafc' }}>
            <div style={{ width: 120, height: 120, borderRadius: 16, background: '#fff', border: '1px solid #e2e8f0', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
              <img key={logoBust} src={preview} alt={`${company.name} logo`} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            </div>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden
              onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); }} />
            <button type="button" className="secondary-btn" style={{ width: '100%' }} disabled={!canEdit || busy === 'logo'}
              onClick={() => fileRef.current?.click()}>
              {busy === 'logo' ? 'Uploading…' : company.logoUrl ? 'Replace logo' : 'Upload logo'}
            </button>
            {company.logoUrl && (
              <button type="button" className="link-button" style={{ fontSize: 11.5, color: '#cf5151' }} disabled={!canEdit || busy === 'logo'} onClick={removeLogo}>
                Remove logo
              </button>
            )}
            <small style={{ fontSize: 10.5, color: '#94a3b8', textAlign: 'center' }}>PNG, JPG, WebP or SVG · max 2 MB · square works best</small>
          </div>

          {/* Details */}
          <form onSubmit={save} style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              {field('name', 'Company name', { required: true })}
              {field('website', 'Website', { placeholder: 'https://yourcompany.com' })}
              {field('phone', 'Phone', { placeholder: '+92 51 000 0000' })}
              {field('address', 'Address', { placeholder: 'Office address' })}
              {field('focalPersonName', 'HR contact person', { placeholder: 'Full name' })}
              {field('focalPersonEmail', 'HR contact email', { type: 'email', placeholder: 'hr@yourcompany.com' })}
            </div>
            <details>
              <summary style={{ fontSize: 11.5, color: '#64748b', cursor: 'pointer' }}>Use a logo link instead of uploading</summary>
              <div style={{ marginTop: 8 }}>
                {field('logoUrl', 'Logo image link', { placeholder: 'https://yourcompany.com/logo.png' })}
              </div>
            </details>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <small style={{ color: '#94a3b8', fontSize: 11 }}>
                {(company as any).updatedAt ? `Last changed by ${(company as any).updatedBy || 'unknown'} on ${new Date((company as any).updatedAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' })}` : ''}
              </small>
              <button type="submit" className="primary-btn" disabled={!canEdit || !changed || busy === 'save'}>
                {busy === 'save' ? 'Saving…' : 'Save company settings'}
              </button>
            </div>
          </form>
        </div>
      </section>

      {canEdit && (
        <section className="panel" style={{ padding: '22px 24px', borderRadius: 16 }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Outgoing email</h3>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
            Who emails from the HRM (daily reports, announcements) come from for <b>{company.name}</b>.
          </p>
          <SenderSettings
            key={company.id}
            companyId={Number(company.id)}
            companyName={company.name}
            myEmail={me.email}
            flash={flash}
            onSaved={onChanged}
          />
        </section>
      )}
    </div>
  );
}