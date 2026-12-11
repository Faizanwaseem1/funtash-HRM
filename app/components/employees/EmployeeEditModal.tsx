'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Employee, DesignationItem } from '@/app/types/hrm';
import { DEPARTMENT_DESIGNATIONS } from '@/app/types/hrm';

/* ============================================================
   Constraint helpers — mirrored verbatim from EmployeeForm.tsx
   ============================================================ */

function formatCnic(digits: string) {
  const d = digits.replace(/\D/g, '').slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}

function designationLabel(d: any): string {
  return d?.title ?? d?.name ?? '';
}

function fromStaticMap(): DesignationItem[] {
  const out: any[] = [];
  Object.entries(DEPARTMENT_DESIGNATIONS).forEach(([department, roles]) => {
    (roles as string[]).forEach((title, i) => {
      out.push({
        id: `${department}-${i}`,
        title,
        name: title,
        department,
        category: 'Technical',
        status: 'Active',
      });
    });
  });
  return out as DesignationItem[];
}

/* ---------- Phone inputs — same masking rules as EmployeeForm ---------- */

function LocalPhoneInput({
  value,
  onChange,
  placeholder = '03XX XXXXXXX',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <input
      type="tel"
      inputMode="numeric"
      autoComplete="off"
      placeholder={placeholder}
      value={value || ''}
      onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 11))}
      onKeyDown={e => {
        const ok = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End'];
        if (ok.includes(e.key) || e.ctrlKey || e.metaKey) return;
        if (!/^[0-9]$/.test(e.key)) e.preventDefault();
      }}
      style={inputStyle}
    />
  );
}

function WhatsAppInput({
  value,
  onChange,
  placeholder = '+92 3XX XXXXXXX',
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <input
      type="tel"
      autoComplete="off"
      placeholder={placeholder}
      value={value ?? '+92 '}
      onChange={e => {
        const raw = e.target.value;
        if ((raw.match(/\d/g) || []).length > 12) return;
        onChange(raw);
      }}
      style={inputStyle}
    />
  );
}

/* ============================================================
   Modal
   ============================================================ */

const TABS = [
  { key: 'personal', label: 'Personal' },
  { key: 'contact', label: 'Contact' },
  { key: 'job', label: 'Job' },
  { key: 'education', label: 'Education' },
  { key: 'documents', label: 'Documents' },
  { key: 'portal', label: 'Portal Login' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

interface Props {
  employee: Employee | null;
  onClose: () => void;
  onSaved: () => void;
}

import { PhotoPicker } from '@/app/components/common/PhotoPicker';
import { EmployeeDocuments } from './EmployeeDocuments';
import { InactivationModal } from './InactivationModal';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Tabs, useConfirm } from '@/app/components/common/ui-kit';

export function EmployeeEditModal({ employee, onClose, onSaved }: Props) {
  const [form, setForm] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [companyOptions, setCompanyOptions] = useState<string[]>([]);
  const [liveDesignations, setLiveDesignations] = useState<DesignationItem[]>([]);
  // Profile photo: current URL, a new data URL, or '' (removed).
  const [photo, setPhoto] = useState<string>(employee?.photoUrl || '');
  // Pop-ups opened from this window.
  const [tab, setTab] = useState<TabKey>('personal');
  const [askInactive, setAskInactive] = useState(false);
  const [confirm, confirmNode] = useConfirm();

  // Employee Portal login (status + send / resend login email).
  type PortalLogin = { email: string; role: string; isActive: boolean; mustChangePassword: boolean; lastLoginAt: number | null };
  const [portal, setPortal] = useState<PortalLogin | null | undefined>(undefined); // undefined = loading
  const [portalBusy, setPortalBusy] = useState(false);
  const [portalMsg, setPortalMsg] = useState<{ ok: boolean; text: string; tempPassword?: string; email?: string } | null>(null);
  const loadPortal = () => {
    if (!employee) return;
    fetch(`/api/employees/send-logins?employeeId=${Number(employee.id)}`, { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ login: PortalLogin | null }>) : { login: null }))
      .then(d => setPortal(d.login))
      .catch(() => setPortal(null));
  };
  useEffect(loadPortal, [employee?.id]);
  const sendPortalLogin = async () => {
    if (!employee) return;
    const again = Boolean(portal);
    if (!(await confirm(again
      ? { title: 'Reset portal login?', message: `${employee.name} gets a new temporary password by email, is signed out and must set a new password.`, confirmLabel: 'Reset & send' }
      : { title: 'Send portal login?', message: `A portal login is created for ${employee.name} and emailed to them.`, confirmLabel: 'Send login' }))) return;
    setPortalBusy(true);
    setPortalMsg(null);
    try {
      const res = await apiFetch('/api/employees/send-logins', { method: 'POST', body: JSON.stringify({ employeeIds: [Number(employee.id)] }) });
      const data = (await res.json().catch(() => ({}))) as { results?: { status: string; message: string; tempPassword?: string; email?: string }[]; error?: string };
      const r = data.results?.[0];
      if (!res.ok || !r) setPortalMsg({ ok: false, text: data.error || `Could not send (HTTP ${res.status}).` });
      else setPortalMsg({ ok: r.status === 'sent', text: r.status === 'sent' ? `Login emailed to ${r.email}.` : r.message, tempPassword: r.tempPassword, email: r.email });
      loadPortal();
    } catch {
      setPortalMsg({ ok: false, text: 'Could not reach the server.' });
    } finally {
      setPortalBusy(false);
    }
  };

  // Same 18–65 DOB range as EmployeeForm
  const { minDobDate, maxDobDate } = useMemo(() => {
    const today = new Date();
    const max = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
    const min = new Date(today.getFullYear() - 65, today.getMonth(), today.getDate());
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    return { minDobDate: fmt(min), maxDobDate: fmt(max) };
  }, []);

  useEffect(() => {
    fetch('/api/companies', { cache: 'no-store' })
      .then(res => res.json() as Promise<{ companies?: { name: string }[] }>)
      .then(data => {
        if (Array.isArray(data.companies) && data.companies.length > 0) {
          setCompanyOptions(data.companies.map(c => c.name));
        }
      })
      .catch(() => {});

    fetch('/api/designations', { cache: 'no-store' })
      .then(res => res.json())
      .then((data: any) => {
        const list = Array.isArray(data) ? data : data?.designations ?? [];
        setLiveDesignations(list);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!employee) {
      setForm(null);
      return;
    }
    setForm({
      employeeCode: employee.id,
      dbId: employee.dbId,
      // Admin-editable Employee ID (employees.staff_id), saved by PUT /api/employees.
      staffId: String((employee as any).staffId ?? (employee as any).staff_id ?? ''),
      name: employee.name ?? '',
      fatherName: employee.fatherName ?? '',
      cnic: employee.cnic ?? '',
      dob: employee.dob ?? '',
      maritalStatus: employee.maritalStatus ?? 'Single',
      address: employee.address ?? '',
      workingEmail: employee.workingEmail ?? '',
      phone: employee.phone ?? '',
      whatsapp: employee.whatsapp ?? '+92 ',
      whatsappVerified: employee.whatsappVerified ?? 'Pending',
      teamsId: employee.teamsId ?? '',
      company: employee.company ?? '',
      designation: employee.designation ?? '',
      department: employee.department ?? '',
      category: employee.category ?? 'Permanent',
      joined: employee.joined ?? '',
      highestDegree: employee.highestDegree ?? '',
      educationVerified: employee.educationVerified ?? 'Pending',
      nadraVerified: employee.nadraVerified ?? false,
      // DB stores 'active' / 'inactive'; the dropdown uses 'Active' / 'Inactive'.
      status: String(employee.status ?? 'active').toLowerCase() === 'inactive' ? 'Inactive' : 'Active',
      emergencyContact: {
        name: employee.emergencyContact?.name ?? '',
        relation: employee.emergencyContact?.relation ?? '',
        phone: employee.emergencyContact?.phone ?? '',
        whatsapp: employee.emergencyContact?.whatsapp ?? '+92 ',
      },
    });
    setError('');
  }, [employee]);

  // Company-scoped designations — identical logic to EmployeeForm
  const mergedDesignations = useMemo<DesignationItem[]>(() => {
    if (!form) return [];
    const selectedCompany = form.company || '';

    const live = (liveDesignations || []).filter((d: any) => {
      const c = d.company;
      if (!c) return false;
      return c === selectedCompany;
    });

    const statics =
      !selectedCompany || selectedCompany === 'Funtash Technologies'
        ? fromStaticMap()
        : [];

    if (live.length === 0) return statics;

    const seen = new Set<string>();
    const merged: DesignationItem[] = [];
    const push = (d: any) => {
      const key = `${d.department}||${designationLabel(d)}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push(d as DesignationItem);
    };
    live.forEach(push);
    statics.forEach(push);
    return merged;
  }, [liveDesignations, form?.company]);

  if (!employee || !form) return null;

  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  const setEC = (k: string, v: any) =>
    setForm((f: any) => ({ ...f, emergencyContact: { ...f.emergencyContact, [k]: v } }));

  const departments = Array.from(
    new Set(mergedDesignations.map(d => d.department).filter(Boolean))
  ).sort();

  const rolesForDept = form.department
    ? mergedDesignations
        .filter(d => d.department === form.department)
        .map(designationLabel)
        .filter(Boolean)
    : mergedDesignations.map(designationLabel).filter(Boolean);

  const handleSave = async (opts?: { keepAssets?: boolean }) => {
    if (!String(form.staffId || '').trim()) {
      setError('Employee ID is required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/employees', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, keepAssets: opts?.keepAssets === true }),
      });
      const data = (await res.json()) as { error?: string; employee?: any; code?: string; held?: { assetCode: string; name: string }[] };
      if (!res.ok) {
        if (data?.code === 'HELD_ASSETS' && Array.isArray(data.held)) {
          const list = data.held.map(h => `${h.assetCode} (${h.name})`).join('\n');
          const keep = window.confirm(
            `${data.error}\n\nHeld:\n${list}\n\nOK = keep pending and mark inactive anyway.\nCancel = go return them on Inventory first.`,
          );
          if (keep) {
            await handleSave({ keepAssets: true });
            return;
          }
        }
        setError(data?.error ?? 'Failed to update.');
        setSaving(false);
        return;
      }

      // Profile photo (only if it changed). Documents save on their own when uploaded.
      if (photo !== (employee.photoUrl || '')) {
        const pid = Number(form.employeeCode);
        const phRes = photo
          ? await fetch('/api/employees/photo', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: pid, photo }),
            })
          : await fetch(`/api/employees/photo?id=${pid}`, { method: 'DELETE' });
        if (!phRes.ok) {
          const phErr = (await phRes.json().catch(() => ({}))) as { error?: string };
          setError(phErr?.error ?? 'Employee saved, but the photo could not be saved.');
          setSaving(false);
          return;
        }
      }

      onSaved();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'Network error.');
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => { if (e.currentTarget === e.target) onClose(); }}
    >
      <div className="modal" style={{ maxWidth: '840px' }}>
        {/* Header */}
        <div className="modal-header">
          <div>
            <p className="eyebrow">EDIT PROFILE</p>
            <h2 style={{ fontSize: 17 }}>{employee.name}</h2>
          </div>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>

        {/* Section tabs */}
        <Tabs tabs={TABS} value={tab} onChange={setTab} />

        {/* Body */}
        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, alignContent: 'start', minHeight: 380 }}>
          {tab === 'personal' && (
            <>
              <TabHeading title="Personal details" desc="Identity and basic information." />
            <PhotoPicker value={photo} initials={employee.initials} onChange={setPhoto} />

            <Field label="Employee ID *">
              <input
                value={form.staffId}
                maxLength={30}
                required
                placeholder="e.g. GX-001"
                onChange={e => set('staffId', e.target.value.replace(/\s+/g, ''))}
                style={inputStyle}
              />
            </Field>

            <Field label="Full Name *">
              <input
                value={form.name}
                onChange={e => set('name', e.target.value.replace(/[^a-zA-Z\s]/g, ''))}
                style={inputStyle}
              />
            </Field>

            <Field label="Father / Guardian Name *">
              <input
                value={form.fatherName}
                onChange={e => set('fatherName', e.target.value.replace(/[^a-zA-Z\s]/g, ''))}
                style={inputStyle}
              />
            </Field>

            <Field label="CNIC / NADRA Number">
              <input
                type="text"
                value={form.cnic}
                maxLength={15}
                inputMode="numeric"
                onChange={e => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 13);
                  set('cnic', formatCnic(digits));
                }}
                style={inputStyle}
              />
            </Field>

            <Field label="Date of Birth * (For Birthday Alerts)">
              <input
                type="date"
                value={form.dob}
                min={minDobDate}
                max={maxDobDate}
                onChange={e => set('dob', e.target.value)}
                style={inputStyle}
              />
              <small style={{ color: '#64748b', fontSize: 11 }}>
                Employee must be between 18 and 65 years old.
              </small>
            </Field>

            <Field label="Marital Status">
              <select
                value={form.maritalStatus}
                onChange={e => set('maritalStatus', e.target.value)}
                style={inputStyle}
              >
                <option value="Single">Single</option>
                <option value="Married">Married</option>
                <option value="Other">Other</option>
              </select>
            </Field>

            </>
          )}

          {tab === 'contact' && (
            <>
              <TabHeading title="Contact" desc="How to reach the employee, and who to call in an emergency." />
            <Field label="Email *">
              <input
                type="email"
                value={form.workingEmail}
                onChange={e => set('workingEmail', e.target.value)}
                style={inputStyle}
              />
            </Field>

            <Field label="Mobile Calling Number *">
              <LocalPhoneInput value={form.phone} onChange={v => set('phone', v)} />
            </Field>

            <Field label="WhatsApp & Authentic Verification Status">
              <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
                <div style={{ flex: 1, display: 'flex', alignItems: 'stretch', border: '1px solid #cbd5e1', borderRadius: 7, overflow: 'hidden', background: '#fff' }}>
                  <span style={{ padding: '8px 10px', background: '#f1f5f9', color: '#334155', fontSize: 13, fontWeight: 600, borderRight: '1px solid #e2e8f0', display: 'flex', alignItems: 'center' }}>+92</span>
                  <input
                    type="tel"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="3XX XXXXXXX"
                    value={((form.whatsapp || '').replace(/\D/g, '').replace(/^92/, '')).slice(0, 10)}
                    onChange={e => {
                      const d = e.target.value.replace(/\D/g, '').slice(0, 10);
                      set('whatsapp', d ? `+92 ${d}` : '');
                    }}
                    onKeyDown={e => {
                      const ok = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End'];
                      if (ok.includes(e.key) || e.ctrlKey || e.metaKey) return;
                      if (!/^[0-9]$/.test(e.key)) e.preventDefault();
                    }}
                    style={{ flex: 1, border: 'none', padding: '8px 10px', fontSize: 13, outline: 'none', background: 'transparent' }}
                  />
                </div>
                <select
                  style={{ ...inputStyle, width: 160, flexShrink: 0 }}
                  value={form.whatsappVerified}
                  onChange={e => set('whatsappVerified', e.target.value)}
                >
                  <option value="Verified">Verified</option>
                  <option value="Pending">Pending</option>
                  <option value="Not Verified">Unverified</option>
                </select>
              </div>
            </Field>

            <div style={{ gridColumn: '1 / -1' }}>
              <Field label="Home Residential Address *">
                <input
                  value={form.address}
                  onChange={e => set('address', e.target.value)}
                  style={inputStyle}
                />
              </Field>
            </div>

            <Field label="Microsoft Teams ID">
              <input
                value={form.teamsId}
                onChange={e => set('teamsId', e.target.value)}
                style={inputStyle}
              />
            </Field>

            <div className="form-section-title">Emergency contact</div>
            <Field label="Contact Name *">
              <input
                value={form.emergencyContact.name}
                onChange={e => setEC('name', e.target.value)}
                style={inputStyle}
              />
            </Field>

            <Field label="Relationship *">
              <select
                value={form.emergencyContact.relation}
                onChange={e => setEC('relation', e.target.value)}
                style={inputStyle}
              >
                <option value="Father">Father</option>
                <option value="Mother">Mother</option>
                <option value="Spouse">Spouse</option>
                <option value="Brother">Brother</option>
                <option value="Sister">Sister</option>
                <option value="Other">Other</option>
              </select>
            </Field>

            <Field label="Emergency Calling Phone *">
              <LocalPhoneInput
                value={form.emergencyContact.phone}
                onChange={v => setEC('phone', v)}
              />
            </Field>

            <Field label="Emergency WhatsApp Number">
              <WhatsAppInput
                value={form.emergencyContact.whatsapp ?? '+92 '}
                onChange={v => setEC('whatsapp', v)}
              />
            </Field>

            </>
          )}

          {tab === 'job' && (
            <>
              <TabHeading title="Job" desc="Company, role, category and status." />

            <Field label="Company *">
              <select
                value={form.company || ''}
                onChange={e => {
                  const v = e.target.value;
                  // Reset dept + designation so user picks from new company's list
                  setForm((f: any) => ({ ...f, company: v, department: '', designation: '' }));
                }}
                style={inputStyle}
              >
                <option value="">Select company…</option>
                {companyOptions.map(name => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Department *">
              <select
                value={form.department || ''}
                onChange={e => {
                  const newDept = e.target.value;
                  const firstMatch = mergedDesignations.find(d => d.department === newDept);
                  setForm((f: any) => ({
                    ...f,
                    department: newDept,
                    designation: firstMatch ? designationLabel(firstMatch) : '',
                  }));
                }}
                style={inputStyle}
              >
                <option value="">Select department…</option>
                {departments.map(dept => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Designation / Role *">
              <select
                value={form.designation || ''}
                onChange={e => set('designation', e.target.value)}
                style={inputStyle}
              >
                <option value="">Select role…</option>
                {rolesForDept.map(role => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Employment Category *">
              <select
                value={form.category}
                onChange={e => set('category', e.target.value)}
                style={inputStyle}
              >
                <option value="Permanent">Permanent</option>
                <option value="Probation">Probation</option>
                <option value="Contractual">Contractual</option>
                <option value="Internee">Internee</option>
              </select>
            </Field>

            <Field label="Joining Date *">
              <input
                type="date"
                value={form.joined}
                onChange={e => set('joined', e.target.value)}
                style={inputStyle}
              />
            </Field>

            <Field label="Status">
              <select
                value={form.status}
                onChange={e => {
                  const v = e.target.value;
                  const wasActive = String(employee.status ?? 'active').toLowerCase() !== 'inactive';
                  // Going inactive asks for the reason and performance first.
                  if (v === 'Inactive' && wasActive) { setAskInactive(true); return; }
                  setForm((f: any) => ({ ...f, status: v, inactivation: undefined }));
                }}
                style={inputStyle}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
              {form.inactivation && (
                <small style={{ color: '#b91c1c', fontSize: 11 }}>
                  {form.inactivation.reason} · rated {form.inactivation.rating}/5 ·{' '}
                  <button type="button" onClick={() => setAskInactive(true)} style={{ border: 0, background: 'none', color: '#382665', cursor: 'pointer', fontSize: 11, padding: 0 }}>edit</button>
                </small>
              )}
            </Field>

            </>
          )}

          {tab === 'education' && (
            <>
              <TabHeading title="Education" desc="Qualification and verification." />
            <Field label="Highest Degree / Qualification *">
              <input
                value={form.highestDegree}
                onChange={e => set('highestDegree', e.target.value)}
                style={inputStyle}
              />
            </Field>

            <Field label="Education Verification Status">
              <select
                value={form.educationVerified}
                onChange={e => set('educationVerified', e.target.value)}
                style={inputStyle}
              >
                <option value="Verified">Verified</option>
                <option value="Pending">Pending Verification</option>
                <option value="Rejected">Rejected</option>
              </select>
            </Field>

            </>
          )}

          {tab === 'documents' && (
            <>
              <TabHeading title="Documents" desc="Upload, view and choose what the employee can see. Saved immediately." />
            <div style={{ gridColumn: '1 / -1' }}>
              <EmployeeDocuments employeeId={Number(employee.id)} editable />
            </div>
            </>
          )}

          {tab === 'portal' && (
            <>
              <TabHeading title="Portal login" desc="Employee portal access and login email." />
            <div style={{ gridColumn: '1 / -1', border: '1px solid #e2e8f0', borderRadius: 8, padding: '12px 14px', background: '#f8fafc', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
                  {portal === undefined ? 'Checking…' : portal ? (
                    <>
                      <b>Login email:</b> {portal.email}<br />
                      <b>Status:</b>{' '}
                      {!portal.isActive
                        ? <span style={{ color: '#b91c1c' }}>Disabled</span>
                        : portal.mustChangePassword
                          ? <span style={{ color: '#b45309' }}>Sent, waiting for first sign-in</span>
                          : <span style={{ color: '#15803d' }}>Active</span>}
                      {' · '}<b>Last sign-in:</b>{' '}
                      {portal.lastLoginAt
                        ? new Date(portal.lastLoginAt).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                        : 'Never'}
                    </>
                  ) : (
                    <>No portal login yet. It will use the <b>Email</b> above as the login.</>
                  )}
                </div>
                <button
                  type="button"
                  className="primary-btn"
                  style={{ whiteSpace: 'nowrap' }}
                  disabled={portalBusy || portal === undefined || portal?.role === 'company_admin' || portal?.role === 'super_admin'
                    || (form.workingEmail || '') !== (employee.workingEmail || '')}
                  onClick={sendPortalLogin}
                >
                  {portalBusy ? 'Sending…' : portal ? 'Reset & resend login' : 'Send login email'}
                </button>
              </div>
              {portal && (employee.workingEmail || '').trim() && portal.email.toLowerCase() !== (employee.workingEmail || '').trim().toLowerCase() && (
                <small style={{ color: '#b45309' }}>
                  The login email ({portal.email}) is different from the profile email. Click Reset &amp; resend login to switch the login to {(employee.workingEmail || '').trim()}.
                </small>
              )}
              {portal && !(employee.workingEmail || '').trim() && (
                <small style={{ color: '#b45309' }}>No email on the profile. The existing login still works with {portal.email}; add an email to resend.</small>
              )}
              {(form.workingEmail || '') !== (employee.workingEmail || '') && (
                <small style={{ color: '#b45309' }}>You changed the email. Click Save Changes first, then open Edit again to send the login.</small>
              )}
              {(portal?.role === 'company_admin' || portal?.role === 'super_admin') && (
                <small style={{ color: '#64748b' }}>This person has an admin login. Manage it on Users &amp; Access.</small>
              )}
              {portalMsg && (
                <div style={{ fontSize: 12.5, color: portalMsg.ok ? '#15803d' : '#b45309' }}>
                  {portalMsg.text}
                  {portalMsg.tempPassword && (
                    <div style={{ marginTop: 4, color: '#0f172a' }}>
                      Temporary password: <code style={{ fontWeight: 700, background: '#fff', padding: '1px 6px', borderRadius: 4 }}>{portalMsg.tempPassword}</code>
                      <button type="button" style={{ marginLeft: 8, border: 'none', background: 'none', color: '#382665', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}
                        onClick={() => navigator.clipboard?.writeText(`Link: ${window.location.origin}\nEmail: ${portalMsg.email}\nTemporary password: ${portalMsg.tempPassword}`)}>
                        Copy
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            </>
          )}

        </div>

        {/* Error */}
        {error && (
          <div style={{ padding: '0 20px 10px', color: '#dc2626', fontSize: 13 }}>{error}</div>
        )}

        {/* Footer */}
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="primary-btn" onClick={() => { void handleSave(); }} disabled={saving}>
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>

      {confirmNode}
      {askInactive && (
        <InactivationModal
          names={[employee.name]}
          onCancel={() => setAskInactive(false)}
          onConfirm={info => {
            setForm((f: any) => ({ ...f, status: 'Inactive', inactivation: info }));
            setAskInactive(false);
          }}
        />
      )}

    </div>
  );
}

/* ---------- Small presentational helpers ---------- */

const inputStyle: React.CSSProperties = {
  padding: '8px 10px',
  borderRadius: 7,
  border: '1px solid #d1d5db',
  fontSize: 13,
  outline: 'none',
  width: '100%',
  background: '#ffffff',
  boxSizing: 'border-box',
};

function TabHeading({ title, desc }: { title: string; desc: string }) {
  return (
    <div style={{ gridColumn: '1 / -1', paddingBottom: 8, borderBottom: '1px solid #f1f5f9', marginBottom: 2 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>{title}</div>
      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{desc}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 11, fontWeight: 600, color: '#6b7280' }}>{label}</span>
      {children}
    </label>
  );
}
