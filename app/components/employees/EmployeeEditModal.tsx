'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Employee, DesignationItem } from '@/app/types/hrm';
import { DEPARTMENT_DESIGNATIONS } from '@/app/types/hrm';
import { NATIONAL_ID_CONFIGS, detectNationalIdCountry, getNationalIdConfig } from '@/app/lib/employees/national-id';
import { fmtShift12h, type CompanyShift } from '@/app/lib/attendance/shifts';

/* ============================================================
   Constraint helpers — mirrored verbatim from EmployeeForm.tsx
   ============================================================ */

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
  { key: 'payroll', label: 'Payroll' },
  { key: 'portal', label: 'Portal Login' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

interface Props {
  employee: Employee | null;
  onClose: () => void;
  onSaved: () => void;
  hasDocuments?: boolean;
}

import { PhotoPicker } from '@/app/components/common/PhotoPicker';
import { EmployeeDocuments } from './EmployeeDocuments';
import { InactivationModal } from './InactivationModal';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Tabs, useConfirm, Icon, StatusBadge } from '@/app/components/common/ui-kit';

export function EmployeeEditModal({ employee, onClose, onSaved, hasDocuments = true }: Props) {
  const [form, setForm] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [companyOptions, setCompanyOptions] = useState<string[]>([]);
  const [companyList, setCompanyList] = useState<{ id: number; name: string }[]>([]);
  const [branchOptions, setBranchOptions] = useState<string[]>([]);
  const [shiftOptions, setShiftOptions] = useState<CompanyShift[]>([]);
  const [liveDesignations, setLiveDesignations] = useState<DesignationItem[]>([]);
  // Profile photo: current URL, a new data URL, or '' (removed).
  const [photo, setPhoto] = useState<string>(employee?.photoUrl || '');
  // Pop-ups opened from this window.
  const [tab, setTab] = useState<TabKey>('personal');
  const [askInactive, setAskInactive] = useState<string | false>(false);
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
      .then(res => res.json() as Promise<{ companies?: { id: number; name: string }[] }>)
      .then(data => {
        if (Array.isArray(data.companies) && data.companies.length > 0) {
          setCompanyOptions(data.companies.map(c => c.name));
          setCompanyList(data.companies.map(c => ({ id: Number(c.id), name: c.name })));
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
      idCountry: detectNationalIdCountry(employee.cnic, (employee as any).nationality),
      cnic: employee.cnic ?? '',
      dob: employee.dob ?? '',
      maritalStatus: employee.maritalStatus ?? 'Single',
      gender: (employee as any).gender ?? '',
      nationality: (employee as any).nationality ?? '',
      bloodGroup: (employee as any).bloodGroup ?? (employee as any).blood_group ?? '',
      address: employee.address ?? '',
      permanentAddress: (employee as any).permanentAddress ?? (employee as any).permanent_address ?? '',
      workingEmail: employee.workingEmail ?? '',
      phone: employee.phone ?? '',
      whatsapp: employee.whatsapp ?? '+92 ',
      whatsappVerified: employee.whatsappVerified ?? 'Pending',
      teamsId: employee.teamsId ?? '',
      company: employee.company ?? '',
      designation: employee.designation ?? '',
      department: employee.department ?? '',
      branch: (employee as any).branch ?? '',
      reportingManagerId: (employee as any).reportingManagerId ?? (employee as any).reporting_manager_id ?? null,
      category: employee.category ?? 'Permanent',
      joined: employee.joined ?? '',
      probationEndDate: (employee as any).probationEndDate ?? (employee as any).probation_end_date ?? '',
      confirmationDate: (employee as any).confirmationDate ?? (employee as any).confirmation_date ?? '',
      shiftStart: (employee as any).shiftStart ?? (employee as any).shift_start ?? '',
      shiftEnd: (employee as any).shiftEnd ?? (employee as any).shift_end ?? '',
      bankName: (employee as any).bankName ?? (employee as any).bank_name ?? '',
      bankAccountTitle: (employee as any).bankAccountTitle ?? (employee as any).bank_account_title ?? '',
      bankAccountNumber: (employee as any).bankAccountNumber ?? (employee as any).bank_account_number ?? '',
      bankBranch: (employee as any).bankBranch ?? (employee as any).bank_branch ?? '',
      highestDegree: employee.highestDegree ?? '',
      educationVerified: employee.educationVerified ?? 'Pending',
      nadraVerified: employee.nadraVerified ?? false,
      status: String(employee.status ?? 'active').toLowerCase(),
      emergencyContact: {
        name: employee.emergencyContact?.name ?? '',
        relation: employee.emergencyContact?.relation ?? '',
        phone: employee.emergencyContact?.phone ?? '',
        whatsapp: employee.emergencyContact?.whatsapp ?? '+92 ',
      },
    });
    setError('');
  }, [employee]);

  const selectedCompanyId = useMemo(
    () => companyList.find(c => c.name === (form?.company || ''))?.id ?? null,
    [companyList, form?.company],
  );

  useEffect(() => {
    if (!selectedCompanyId) { setBranchOptions([]); setShiftOptions([]); return; }
    fetch(`/api/companies/branches?companyId=${selectedCompanyId}`, { cache: 'no-store' })
      .then(res => (res.ok ? (res.json() as Promise<{ branches?: { name: string }[] }>) : { branches: [] }))
      .then(data => {
        const names = Array.isArray(data.branches) ? data.branches.map(b => b.name).filter(Boolean) : [];
        setBranchOptions(Array.from(new Set(names)));
      })
      .catch(() => setBranchOptions([]));
    fetch(`/api/companies/shifts?companyId=${selectedCompanyId}`, { cache: 'no-store' })
      .then(res => (res.ok ? (res.json() as Promise<{ shifts?: CompanyShift[] }>) : { shifts: [] }))
      .then(data => setShiftOptions(Array.isArray(data.shifts) ? data.shifts : []))
      .catch(() => setShiftOptions([]));
  }, [selectedCompanyId]);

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
      <div className="modal" style={{ maxWidth: '860px', borderRadius: 14, overflow: 'hidden' }}>
        {/* Header */}
        <div className="modal-header" style={{ background: 'linear-gradient(to right, #ffffff, #f8fafc)', padding: '18px 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <span
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: 'linear-gradient(135deg, #eef2ff, #dbeafe)',
                color: '#1e3a8a',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
                fontSize: 13,
                flexShrink: 0,
                border: '1px solid #e2e8f0',
              }}
            >
              {employee.initials || (employee.name || 'EM').slice(0, 2).toUpperCase()}
            </span>
            <div style={{ minWidth: 0 }}>
              <p className="eyebrow" style={{ margin: 0 }}>EDIT EMPLOYEE PROFILE</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
                <h2 style={{ fontSize: 17.5, margin: 0, color: '#0f172a' }}>{employee.name}</h2>
                {form.staffId && (
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#f1f5f9', color: '#475569' }}>
                    {form.staffId}
                  </span>
                )}
                <StatusBadge status={form.status || 'active'} />
              </div>
            </div>
          </div>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>

        {/* Section tabs */}
        <Tabs tabs={hasDocuments ? TABS : TABS.filter(t => t.key !== 'documents')} value={tab} onChange={setTab} />

        {/* Body */}
        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, alignContent: 'start', minHeight: 380, padding: '20px 24px', background: '#ffffff' }}>
          {tab === 'personal' && (
            <>
              <TabHeading title="Personal details" desc="Identity and basic information." />
            <div className="form-photo-card">
              <PhotoPicker value={photo} initials={employee.initials} onChange={setPhoto} />
            </div>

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

            <Field label="ID Country / Format">
              <select
                value={form.idCountry || 'PK'}
                onChange={e => {
                  const nextCountry = e.target.value;
                  const cfg = getNationalIdConfig(nextCountry);
                  set('idCountry', nextCountry);
                  if (form.cnic) set('cnic', cfg.format(form.cnic));
                }}
                style={inputStyle}
              >
                {NATIONAL_ID_CONFIGS.map(cfg => (
                  <option key={cfg.code} value={cfg.code}>{cfg.country}</option>
                ))}
              </select>
            </Field>

            {(() => {
              const idCfg = getNationalIdConfig(form.idCountry);
              return (
                <Field label={idCfg.label}>
                  <input
                    type="text"
                    value={form.cnic}
                    placeholder={idCfg.placeholder}
                    maxLength={idCfg.maxLength}
                    inputMode={idCfg.numericOnly ? 'numeric' : 'text'}
                    onChange={e => set('cnic', idCfg.format(e.target.value))}
                    style={inputStyle}
                  />
                  <small style={{ color: '#64748b', fontSize: 11 }}>{idCfg.hint}</small>
                </Field>
              );
            })()}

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

            <Field label="Gender">
              <select
                value={form.gender || ''}
                onChange={e => set('gender', e.target.value)}
                style={inputStyle}
              >
                <option value="">Select gender…</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
                <option value="Prefer not to say">Prefer not to say</option>
              </select>
            </Field>

            <Field label="Nationality">
              <input
                placeholder="e.g. Pakistani"
                value={form.nationality || ''}
                onChange={e => set('nationality', e.target.value)}
                style={inputStyle}
              />
            </Field>

            <Field label="Blood Group">
              <select
                value={form.bloodGroup || ''}
                onChange={e => set('bloodGroup', e.target.value)}
                style={inputStyle}
              >
                <option value="">Select blood group…</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(bg => (
                  <option key={bg} value={bg}>{bg}</option>
                ))}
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
              <Field label="Current Residential Address *">
                <input
                  value={form.address}
                  onChange={e => set('address', e.target.value)}
                  style={inputStyle}
                />
              </Field>
            </div>

            <div style={{ gridColumn: '1 / -1' }}>
              <Field label="Permanent Address">
                <input
                  placeholder="Permanent residential address (if different)"
                  value={form.permanentAddress || ''}
                  onChange={e => set('permanentAddress', e.target.value)}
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
                onChange={e => {
                  const nextCat = e.target.value;
                  setForm((f: any) => ({
                    ...f,
                    category: nextCat,
                    ...(nextCat !== 'Probation'
                      ? {
                          probationEndDate: '',
                          confirmationDate: '',
                          status: f.status === 'probation' ? 'active' : f.status,
                        }
                      : {}),
                  }));
                }}
                style={inputStyle}
              >
                <option value="Permanent">Permanent</option>
                <option value="Probation">Probation</option>
                <option value="Contractual">Contractual</option>
                <option value="Internee">Internee</option>
                <option value="Part-time">Part-time</option>
              </select>
            </Field>

            <Field label="Branch / Office">
              <select
                value={form.branch || ''}
                onChange={e => set('branch', e.target.value)}
                style={inputStyle}
              >
                <option value="">Select branch…</option>
                {form.branch && !branchOptions.includes(form.branch) && (
                  <option value={form.branch}>{form.branch}</option>
                )}
                {branchOptions.map(b => (
                  <option key={b} value={b}>{b}</option>
                ))}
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

            {form.category === 'Probation' && (
              <>
                <Field label="Probation End Date">
                  <input
                    type="date"
                    value={form.probationEndDate || ''}
                    onChange={e => set('probationEndDate', e.target.value)}
                    style={inputStyle}
                  />
                </Field>

                <Field label="Confirmation Date">
                  <input
                    type="date"
                    value={form.confirmationDate || ''}
                    onChange={e => set('confirmationDate', e.target.value)}
                    style={inputStyle}
                  />
                </Field>
              </>
            )}

            <Field label="Assigned Shift (Optional Override)">
              {shiftOptions.length > 0 && (
                <select
                  aria-label="Select shift preset"
                  value={
                    !form.shiftStart && !form.shiftEnd
                      ? ''
                      : shiftOptions.find(s => s.start === form.shiftStart && s.end === form.shiftEnd)?.id ?? '__custom__'
                  }
                  onChange={e => {
                    const val = e.target.value;
                    if (!val) {
                      setForm((f: any) => ({ ...f, shiftStart: '', shiftEnd: '' }));
                      return;
                    }
                    if (val === '__custom__') return;
                    const found = shiftOptions.find(s => s.id === val);
                    if (found) setForm((f: any) => ({ ...f, shiftStart: found.start, shiftEnd: found.end }));
                  }}
                  style={{ ...inputStyle, marginBottom: 8 }}
                >
                  <option value="">Company default (no override)</option>
                  {shiftOptions.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({fmtShift12h(s.start)} – {fmtShift12h(s.end)})
                    </option>
                  ))}
                  {(form.shiftStart || form.shiftEnd) &&
                    !shiftOptions.some(s => s.start === form.shiftStart && s.end === form.shiftEnd) && (
                      <option value="__custom__">Custom timing</option>
                    )}
                </select>
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="time"
                  aria-label="Shift start"
                  value={form.shiftStart || ''}
                  onChange={e => set('shiftStart', e.target.value)}
                  style={inputStyle}
                />
                <span style={{ color: '#64748b', fontSize: 12 }}>to</span>
                <input
                  type="time"
                  aria-label="Shift end"
                  value={form.shiftEnd || ''}
                  onChange={e => set('shiftEnd', e.target.value)}
                  style={inputStyle}
                />
              </div>
            </Field>

            <Field label="Status">
              <select
                value={form.status}
                onChange={e => {
                  const v = e.target.value;
                  const wasActive = !['inactive', 'resigned', 'terminated', 'suspended'].includes(String(employee.status ?? 'active').toLowerCase());
                  const goingOff = ['inactive', 'resigned', 'terminated', 'suspended'].includes(v);
                  if (goingOff && wasActive) { setAskInactive(v); return; }
                  setForm((f: any) => ({ ...f, status: v, inactivation: undefined }));
                }}
                style={inputStyle}
              >
                <option value="active">Active</option>
                {form.category === 'Probation' && <option value="probation">Probation</option>}
                <option value="inactive">Inactive</option>
                <option value="resigned">Resigned</option>
                <option value="terminated">Terminated</option>
                <option value="suspended">Suspended</option>
              </select>
              {form.inactivation && (
                <small style={{ color: '#b91c1c', fontSize: 11 }}>
                  {form.inactivation.reason} · rated {form.inactivation.rating}/5 ·{' '}
                  <button type="button" onClick={() => setAskInactive(form.status || 'inactive')} style={{ border: 0, background: 'none', color: '#382665', cursor: 'pointer', fontSize: 11, padding: 0 }}>edit</button>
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

          {hasDocuments && tab === 'documents' && (
            <>
              <TabHeading title="Documents" desc="Upload, view and choose what the employee can see. Saved immediately." />
            <div style={{ gridColumn: '1 / -1' }}>
              <EmployeeDocuments employeeId={Number(employee.id)} editable />
            </div>
            </>
          )}

          {tab === 'payroll' && (
            <>
              <TabHeading title="Payroll & bank details" desc="Bank account information for salary disbursement. Accessible only to authorized HR administrators." />
              <Field label="Bank Name">
                <input
                  placeholder="e.g. Meezan Bank, HBL, UBL"
                  maxLength={120}
                  value={form.bankName || ''}
                  onChange={e => set('bankName', e.target.value)}
                  style={inputStyle}
                />
              </Field>

              <Field label="Account Holder Name">
                <input
                  placeholder="Full name as on bank account"
                  maxLength={191}
                  value={form.bankAccountTitle || ''}
                  onChange={e => set('bankAccountTitle', e.target.value)}
                  style={inputStyle}
                />
              </Field>

              <Field label="Account Number / IBAN">
                <input
                  placeholder="e.g. PK36MEZN0002110101234567"
                  maxLength={64}
                  value={form.bankAccountNumber || ''}
                  onChange={e => set('bankAccountNumber', e.target.value.toUpperCase().replace(/\s+/g, ''))}
                  style={{ ...inputStyle, fontFamily: form.bankAccountNumber ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined }}
                />
              </Field>

              <Field label="Branch Name / Code">
                <input
                  placeholder="e.g. Gulberg III Branch (0211)"
                  maxLength={128}
                  value={form.bankBranch || ''}
                  onChange={e => set('bankBranch', e.target.value)}
                  style={inputStyle}
                />
              </Field>

              <div
                style={{
                  gridColumn: '1 / -1',
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  fontSize: 12,
                  color: '#475569',
                }}
              >
                <Icon name="lock" size={15} />
                <span>Bank details are stored securely and restricted to authorized HR &amp; Payroll administrators.</span>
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
            setForm((f: any) => ({ ...f, status: typeof askInactive === 'string' ? askInactive : 'inactive', inactivation: info }));
            setAskInactive(false);
          }}
        />
      )}

    </div>
  );
}

/* ---------- Small presentational helpers ---------- */

const inputStyle: React.CSSProperties = {
  height: 39,
  padding: '0 12px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  fontSize: 12.5,
  color: '#0f172a',
  outline: 'none',
  width: '100%',
  background: '#ffffff',
  boxSizing: 'border-box',
};

function TabHeading({ title, desc }: { title: string; desc: string }) {
  return (
    <div
      className="form-step-banner"
      style={{
        gridColumn: '1 / -1',
        marginBottom: 4,
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        borderRadius: 10,
        padding: '12px 14px',
      }}
    >
      <div className="form-step-icon">
        <Icon name="edit" size={15} />
      </div>
      <div>
        <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{title}</div>
        <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{desc}</div>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span style={{ fontSize: 11.5, fontWeight: 600, color: '#334155' }}>{label}</span>
      {children}
    </label>
  );
}
