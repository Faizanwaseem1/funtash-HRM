'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { companyLogoSrc, getCompanyDetails, registerCompanies, type CompanyItem } from '@/app/types/hrm';
import { SenderSettings } from '@/app/components/reports/SenderSettings';
import { useConfirm } from '@/app/components/common/ui-kit';
import { GEO_MESSAGES, MAX_SETUP_ACCURACY_METERS, OFFICE_RADIUS_METERS } from '@/app/lib/attendance/geolocation';
import { parseCoordinates, type ParseCoordinatesResult } from '@/app/lib/attendance/parse-coordinates';
import { fmtShift12h, type CompanyShift } from '@/app/lib/attendance/shifts';

type OfficeLocation = {
  id: number;
  companyId: number;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  source?: 'gps' | 'maps_pin';
  setByUserId: number;
  setByEmail: string | null;
  setByName: string;
  setAt: number;
};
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
  const [officeLoc, setOfficeLoc] = useState<OfficeLocation | null>(null);
  const [officeLocLoading, setOfficeLocLoading] = useState(false);
  const [officeLocBusy, setOfficeLocBusy] = useState(false);
  const [officeLocError, setOfficeLocError] = useState('');
  const [mapsOpen, setMapsOpen] = useState(false);
  const [mapsInput, setMapsInput] = useState('');
  const [mapsParsed, setMapsParsed] = useState<ParseCoordinatesResult | null>(null);
  const [mapsBusy, setMapsBusy] = useState(false);
  const [mapsSubmitError, setMapsSubmitError] = useState('');
  const mapsTriggerRef = useRef<HTMLButtonElement>(null);
  const mapsInputRef = useRef<HTMLInputElement>(null);
  const [shifts, setShifts] = useState<CompanyShift[]>([]);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [shiftsBusy, setShiftsBusy] = useState(false);
  const [shiftsError, setShiftsError] = useState('');
  const [newShiftName, setNewShiftName] = useState('');
  const [newShiftStart, setNewShiftStart] = useState('09:00');
  const [newShiftEnd, setNewShiftEnd] = useState('18:00');
  const [confirm, confirmNode] = useConfirm();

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
      setOfficeLocError('');
      setOfficeLocLoading(true);
      fetch(`/api/companies/office-location?companyId=${company.id}`, { cache: 'no-store' })
        .then(r => (r.ok ? (r.json() as Promise<{ location?: OfficeLocation | null }>) : { location: null }))
        .then(d => setOfficeLoc(d.location ?? null))
        .catch(() => setOfficeLoc(null))
        .finally(() => setOfficeLocLoading(false));

      setShiftsError('');
      setShiftsLoading(true);
      fetch(`/api/companies/shifts?companyId=${company.id}`, { cache: 'no-store' })
        .then(r => (r.ok ? (r.json() as Promise<{ shifts?: CompanyShift[] }>) : { shifts: [] }))
        .then(d => setShifts(Array.isArray(d.shifts) ? d.shifts : []))
        .catch(() => setShifts([]))
        .finally(() => setShiftsLoading(false));
    }
  }, [company]);

  useEffect(() => {
    if (!mapsOpen) return;
    const t = window.setTimeout(() => {
      if (!mapsInput.trim()) {
        setMapsParsed(null);
        return;
      }
      setMapsParsed(parseCoordinates(mapsInput));
    }, 180);
    return () => window.clearTimeout(t);
  }, [mapsInput, mapsOpen]);

  useEffect(() => {
    if (!mapsOpen) return;
    mapsInputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !mapsBusy) {
        e.preventDefault();
        setMapsOpen(false);
        window.setTimeout(() => mapsTriggerRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mapsOpen, mapsBusy]);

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

  const handleSetOfficeLocation = async () => {
    if (!canEdit || officeLocBusy) return;
    setOfficeLocError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setOfficeLocError(GEO_MESSAGES.unavailable);
      return;
    }

    setOfficeLocBusy(true);
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        });
      });

      const latitude = Number(pos.coords.latitude);
      const longitude = Number(pos.coords.longitude);
      const accuracy = Number(pos.coords.accuracy);

      if (!Number.isFinite(accuracy) || accuracy > MAX_SETUP_ACCURACY_METERS) {
        setOfficeLocError(
          `Current accuracy is ${Math.round(accuracy)} m (must be within ${MAX_SETUP_ACCURACY_METERS} m). ${GEO_MESSAGES.setupAccuracyTooLow}`,
        );
        return;
      }

      const okFirst = await confirm({
        title: `Set office location for ${company.name}?`,
        message: (
          <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
            <div><strong>Coordinates:</strong> {latitude.toFixed(6)}, {longitude.toFixed(6)}</div>
            <div><strong>Accuracy:</strong> ±{Math.round(accuracy)} m</div>
            <div style={{ color: '#b45309', fontSize: 12 }}>
              Employees on Starter manual attendance will only be able to check in/out within {OFFICE_RADIUS_METERS} m of these coordinates.
            </div>
          </div>
        ),
        confirmLabel: officeLoc ? 'Continue' : 'Save office location',
      });
      if (!okFirst) return;

      if (officeLoc) {
        const okReplace = await confirm({
          title: 'Replace existing office location?',
          message: `This will replace the saved location (${officeLoc.latitude.toFixed(6)}, ${officeLoc.longitude.toFixed(6)}) for ${company.name}. The change will be recorded in the activity log.`,
          confirmLabel: 'Yes, replace office location',
          danger: true,
        });
        if (!okReplace) return;
      }

      const res = await apiFetch('/api/companies/office-location', {
        method: 'PUT',
        body: JSON.stringify({ companyId: company.id, latitude, longitude, accuracy }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not save office location.');
      }
      setOfficeLoc((data.location as OfficeLocation) ?? null);
      window.dispatchEvent(new Event('hrm-office-location-updated'));
      flash(`Office attendance location saved for ${company.name}.`);
      onChanged();
    } catch (err) {
      const geoErr = err as { code?: number; message?: string };
      if (geoErr?.code === 1) {
        setOfficeLocError(GEO_MESSAGES.denied);
      } else if (geoErr?.code === 2 || geoErr?.code === 3) {
        setOfficeLocError(GEO_MESSAGES.unavailable);
      } else {
        setOfficeLocError(geoErr?.message || 'Could not save office location.');
      }
    } finally {
      setOfficeLocBusy(false);
    }
  };

  const closeMapsDialog = () => {
    if (mapsBusy) return;
    setMapsOpen(false);
    window.setTimeout(() => mapsTriggerRef.current?.focus(), 0);
  };

  const openMapsDialog = () => {
    setMapsInput('');
    setMapsParsed(null);
    setMapsSubmitError('');
    setMapsOpen(true);
  };

  const handleSaveMapsLocation = async () => {
    if (!canEdit || mapsBusy) return;
    const immediate = parseCoordinates(mapsInput);
    setMapsParsed(immediate);
    if (!immediate.ok) return;

    const ok = await confirm({
      title: 'Save as office location?',
      message: (
        <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
          <div>
            Save these coordinates as the office location? Employees will be able to check in only within {OFFICE_RADIUS_METERS} m of this point.
            {officeLoc ? ' This replaces the current office location.' : ''}
          </div>
          <div style={{ fontSize: 12, color: '#475569' }}>
            Latitude {immediate.latitude}, Longitude {immediate.longitude}
          </div>
        </div>
      ),
      confirmLabel: 'Save as office location',
      danger: Boolean(officeLoc),
    });
    if (!ok) return;

    setMapsBusy(true);
    setMapsSubmitError('');
    try {
      const res = await apiFetch('/api/companies/office-location', {
        method: 'PUT',
        body: JSON.stringify({ companyId: company.id, mode: 'maps_pin', rawText: mapsInput }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not save office location.');
      }
      setOfficeLoc((data.location as OfficeLocation) ?? null);
      window.dispatchEvent(new Event('hrm-office-location-updated'));
      setMapsOpen(false);
      window.setTimeout(() => mapsTriggerRef.current?.focus(), 0);
      flash(data.message || `Office attendance location saved for ${company.name}.`);
      onChanged();
    } catch (err) {
      setMapsSubmitError((err as Error).message || 'Could not save office location.');
    } finally {
      setMapsBusy(false);
    }
  };

  const companyAddressQuery =
    company.address && company.address !== 'Not configured' ? company.address.trim() : '';
  const googleMapsOpenUrl = companyAddressQuery
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(companyAddressQuery)}`
    : 'https://www.google.com/maps';

  const saveCompanyShifts = async (nextShifts: CompanyShift[], successMsg: string) => {
    if (!canEdit || shiftsBusy) return false;
    setShiftsBusy(true);
    setShiftsError('');
    try {
      const res = await apiFetch('/api/companies/shifts', {
        method: 'PUT',
        body: JSON.stringify({ companyId: company.id, shifts: nextShifts }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || 'Could not save shifts.');
      setShifts(Array.isArray(data.shifts) ? (data.shifts as CompanyShift[]) : nextShifts);
      flash(successMsg);
      return true;
    } catch (err) {
      setShiftsError((err as Error).message || 'Could not save shifts.');
      return false;
    } finally {
      setShiftsBusy(false);
    }
  };

  const handleAddShift = async (e: FormEvent) => {
    e.preventDefault();
    const name = newShiftName.trim();
    if (!name) {
      setShiftsError('Enter a shift name (for example: Morning or Evening).');
      return;
    }
    const nextShifts: CompanyShift[] = [
      ...shifts,
      { id: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'shift'}-${Date.now()}`, name, start: newShiftStart, end: newShiftEnd },
    ];
    const ok = await saveCompanyShifts(nextShifts, `Shift "${name}" added for ${company.name}.`);
    if (ok) {
      setNewShiftName('');
    }
  };

  const handleRemoveShift = async (id: string) => {
    const target = shifts.find(s => s.id === id);
    const nextShifts = shifts.filter(s => s.id !== id);
    await saveCompanyShifts(nextShifts, `Shift "${target?.name || 'Shift'}" removed.`);
  };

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
            <div style={{ width: 120, height: 120, borderRadius: 16, background: '#fff', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
              <img key={logoBust} src={preview} alt={`${company.name} logo`} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center' }} />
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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Attendance location</h3>
              <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
                Fixed office coordinates for Starter manual check-in/out ({OFFICE_RADIUS_METERS} m radius).
              </p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={!canEdit || officeLocBusy}
                  onClick={handleSetOfficeLocation}
                >
                  {officeLocBusy ? 'Reading GPS…' : 'Set office location to my current location'}
                </button>
                <button
                  ref={mapsTriggerRef}
                  type="button"
                  className="secondary-btn"
                  disabled={!canEdit || officeLocBusy}
                  onClick={openMapsDialog}
                >
                  Pick office on Google Maps
                </button>
              </div>
              <span style={{ fontSize: 11.5, color: '#64748b' }}>
                GPS button: Do this while you are physically at the office.
              </span>
            </div>
          </div>

          {officeLocError && (
            <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5 }}>
              {officeLocError}
            </div>
          )}

          <div style={{ marginTop: 14, padding: '14px 16px', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            {officeLocLoading ? (
              <span style={{ fontSize: 12.5, color: '#64748b' }}>Loading office location…</span>
            ) : officeLoc ? (
              <>
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
                    {officeLoc.latitude.toFixed(6)}, {officeLoc.longitude.toFixed(6)}
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    {officeLoc.source === 'maps_pin'
                      ? 'Source: Google Maps'
                      : `Source: GPS (accuracy ${officeLoc.accuracyM !== null ? `${Math.round(officeLoc.accuracyM)} m` : 'unknown'})`}
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    Set by <strong>{officeLoc.setByName}</strong> on{' '}
                    {new Date(officeLoc.setAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' })}
                  </div>
                </div>
                <a
                  href={`https://www.google.com/maps?q=${officeLoc.latitude},${officeLoc.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="secondary-btn"
                  style={{ textDecoration: 'none' }}
                >
                  View on map
                </a>
              </>
            ) : (
              <div style={{ fontSize: 13, color: '#b45309', fontWeight: 600 }}>
                Not set — Starter employees cannot check in or out until you set the office location.
              </div>
            )}
          </div>
        </section>
      )}

      {mapsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="maps-dialog-title"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 520,
              background: '#ffffff',
              borderRadius: 16,
              padding: '22px 24px',
              boxShadow: '0 20px 50px rgba(15, 23, 42, 0.2)',
              display: 'grid',
              gap: 16,
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <h3 id="maps-dialog-title" style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>
                Pick office on Google Maps
              </h3>
              <button
                type="button"
                className="secondary-btn"
                onClick={closeMapsDialog}
                disabled={mapsBusy}
                aria-label="Close dialog"
              >
                Close
              </button>
            </div>

            <div style={{ display: 'grid', gap: 8, padding: '12px 14px', borderRadius: 12, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>Step 1: Find your office on Google Maps</div>
              <div>
                <a
                  href={googleMapsOpenUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="secondary-btn"
                  style={{ display: 'inline-block', textDecoration: 'none' }}
                >
                  Open Google Maps
                </a>
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.5 }}>
                Switch to Satellite view, zoom into your office building, right-click the exact spot (long-press on a phone), then click the first line to copy the coordinates.
              </p>
            </div>

            <div style={{ display: 'grid', gap: 8 }}>
              <label htmlFor="maps-coords-input" style={{ fontSize: 12.5, fontWeight: 700, color: '#0f172a' }}>
                Step 2: Paste coordinates or a Google Maps link
              </label>
              <input
                ref={mapsInputRef}
                id="maps-coords-input"
                type="text"
                maxLength={2000}
                value={mapsInput}
                onChange={e => setMapsInput(e.target.value)}
                placeholder="33.6844, 73.0479 or https://www.google.com/maps/..."
                disabled={mapsBusy}
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: '1px solid #cbd5e1',
                  fontSize: 13.5,
                  color: '#0f172a',
                  boxSizing: 'border-box',
                }}
              />

              {mapsParsed && mapsParsed.ok && (
                <div style={{ display: 'grid', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, fontSize: 13, color: '#15803d', fontWeight: 600 }}>
                    <span>Latitude {mapsParsed.latitude}, Longitude {mapsParsed.longitude}</span>
                    <a
                      href={`https://www.google.com/maps?q=${mapsParsed.latitude},${mapsParsed.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'underline' }}
                    >
                      Preview on map
                    </a>
                  </div>
                  {mapsParsed.source === 'map_center' && (
                    <div style={{ padding: '8px 10px', borderRadius: 8, background: '#fefce8', border: '1px solid #fde047', color: '#854d0e', fontSize: 12 }}>
                      This link only gives the map centre. Check the preview before saving.
                    </div>
                  )}
                </div>
              )}

              {mapsParsed && !mapsParsed.ok && (
                <div style={{ fontSize: 12.5, color: '#b91c1c', fontWeight: 500 }}>
                  {mapsParsed.reason}
                </div>
              )}

              {mapsSubmitError && (
                <div style={{ padding: '8px 10px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5 }}>
                  {mapsSubmitError}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="secondary-btn"
                onClick={closeMapsDialog}
                disabled={mapsBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-btn"
                disabled={!mapsParsed?.ok || mapsBusy}
                onClick={handleSaveMapsLocation}
              >
                {mapsBusy ? 'Saving…' : 'Save as office location'}
              </button>
            </div>
          </div>
        </div>
      )}

      {canEdit && (
        <section className="panel" style={{ padding: '22px 24px', borderRadius: 16 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Work shifts (optional)</h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Add multiple shifts (such as Morning, Evening, or Night) with their own timings. You can assign a shift when adding or editing an employee.
            </p>
          </div>

          {shiftsError && (
            <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5 }}>
              {shiftsError}
            </div>
          )}

          <form
            onSubmit={handleAddShift}
            style={{
              marginTop: 14,
              display: 'grid',
              gridTemplateColumns: 'minmax(160px, 1.5fr) minmax(120px, 1fr) minmax(120px, 1fr) auto',
              gap: 10,
              alignItems: 'end',
            }}
          >
            <label className="field" style={{ margin: 0 }}>
              <span>Shift name</span>
              <input
                type="text"
                maxLength={60}
                placeholder="e.g. Morning, Evening"
                value={newShiftName}
                onChange={e => setNewShiftName(e.target.value)}
                disabled={shiftsBusy}
              />
            </label>
            <label className="field" style={{ margin: 0 }}>
              <span>Start time</span>
              <input
                type="time"
                value={newShiftStart}
                onChange={e => setNewShiftStart(e.target.value)}
                disabled={shiftsBusy}
              />
            </label>
            <label className="field" style={{ margin: 0 }}>
              <span>End time</span>
              <input
                type="time"
                value={newShiftEnd}
                onChange={e => setNewShiftEnd(e.target.value)}
                disabled={shiftsBusy}
              />
            </label>
            <button type="submit" className="primary-btn" disabled={shiftsBusy}>
              {shiftsBusy ? 'Saving…' : 'Add shift'}
            </button>
          </form>

          <div style={{ marginTop: 14, display: 'grid', gap: 8 }}>
            {shiftsLoading ? (
              <span style={{ fontSize: 12.5, color: '#64748b' }}>Loading shifts…</span>
            ) : shifts.length === 0 ? (
              <div style={{ padding: '12px 14px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: 12.5, color: '#64748b' }}>
                No extra shifts added yet. Employees use the company default timing unless assigned a custom shift.
              </div>
            ) : (
              shifts.map(s => (
                <div
                  key={s.id}
                  style={{
                    padding: '10px 14px',
                    borderRadius: 10,
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 13.5, color: '#0f172a' }}>{s.name}</strong>
                    <span style={{ marginLeft: 10, fontSize: 12.5, color: '#475569' }}>
                      {fmtShift12h(s.start)} – {fmtShift12h(s.end)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="secondary-btn"
                    style={{ color: '#b91c1c' }}
                    disabled={shiftsBusy}
                    onClick={() => handleRemoveShift(s.id)}
                  >
                    Remove
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      )}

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
      {confirmNode}
    </div>
  );
}