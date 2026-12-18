'use client';

import { useEffect, useMemo, useState } from 'react';
import type { DesignationItem } from '@/app/types/hrm';
import { DEPARTMENT_DESIGNATIONS } from '@/app/types/hrm';
import { PhotoPicker } from '@/app/components/common/PhotoPicker';
import { DOC_KINDS, MAX_DOC_LABEL, tooLargeFiles } from '@/app/lib/employees/document-kinds';
import { NATIONAL_ID_CONFIGS, getNationalIdConfig } from '@/app/lib/employees/national-id';

function designationLabel(d: any): string {
  return d?.title ?? d?.name ?? '';
}

function normalizeCompanyName(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/technologies$/, 'technology')
    .replace(/[^a-z0-9]/g, '')
    .replace(/s$/, '');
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
    />
  );
}

export function EmployeeForm({
  step,
  formData,
  setFormData,
  designations = [],
}: {
  step: number;
  formData: any;
  setFormData: (d: any) => void;
  designations?: DesignationItem[];
}) {
  const [companyOptions, setCompanyOptions] = useState<string[]>(['Funtash Technologies', 'Grape Technologies']);
  const [companyList, setCompanyList] = useState<{ id: number; name: string }[]>([]);
  const [branchOptions, setBranchOptions] = useState<string[]>([]);
  // Step 3: error for a file refused for size, shown under that document.
  const [docError, setDocError] = useState<{ kind: string; msg: string } | null>(null);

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
  }, []);

  const selectedCompanyId = useMemo(
    () => companyList.find(c => c.name === (formData.company || ''))?.id ?? null,
    [companyList, formData.company],
  );

  useEffect(() => {
    if (!selectedCompanyId) { setBranchOptions([]); return; }
    fetch(`/api/companies/branches?companyId=${selectedCompanyId}`, { cache: 'no-store' })
      .then(res => (res.ok ? (res.json() as Promise<{ branches?: { name: string }[] }>) : { branches: [] }))
      .then(data => {
        const names = Array.isArray(data.branches) ? data.branches.map(b => b.name).filter(Boolean) : [];
        setBranchOptions(Array.from(new Set(names)));
      })
      .catch(() => setBranchOptions([]));
  }, [selectedCompanyId]);

  /* ⭐ Company-scoped designations. Strictly filtered by the selected company —
     no fallback to "Funtash Technologies" for rows without a company field. */
  const mergedDesignations = useMemo<DesignationItem[]>(() => {
    // The company selector defaults to Funtash even before the user changes it.
    // Use that same default here so live DB roles are available immediately.
    const selectedCompany = formData.company || 'Funtash Technologies';

    // Only designations that belong to the selected company.
    const live = (designations || []).filter((d: any) => {
      const c = d.company;
      // Prefer the company name from the API, but tolerate historic variants
      // such as "Grape Technology" / "Grape Technologies" in existing rows.
      return Boolean(c) && normalizeCompanyName(c) === normalizeCompanyName(selectedCompany);
    });

    // The static fallback map only applies when the user hasn't picked a company
    // yet, or they explicitly picked Funtash.
    const statics = live.length === 0 && normalizeCompanyName(selectedCompany) === normalizeCompanyName('Funtash Technologies')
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
    return merged;
  }, [designations, formData.company]);

  if (step === 1) {
    return (
      <>
        <div className="form-step-banner">
          <div className="form-step-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Personal details</div>
            <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
              Employee ID is required. Add what else you know now and complete the record later.
            </div>
          </div>
        </div>

        <div className="form-grid">
          <div className="form-photo-card">
            <PhotoPicker
              value={formData.photo || ''}
              initials={String(formData.name || '').split(' ').filter(Boolean).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase()}
              onChange={photo => setFormData({ ...formData, photo })}
            />
          </div>

          <label className="field">
            <span>Employee ID *</span>
            <input
              required
              maxLength={30}
              placeholder="e.g. GX-001 (must be unique)"
              value={formData.staffId || ''}
              onChange={e => setFormData({ ...formData, staffId: e.target.value.replace(/\s+/g, '') })}
            />
          </label>

          <label className="field">
            <span>Full Name *</span>
            <input
              placeholder="e.g. Employee Full Name"
              value={formData.name || ''}
              onChange={e =>
                setFormData({
                  ...formData,
                  name: e.target.value.replace(/[^a-zA-Z\s]/g, ''),
                })
              }
            />
          </label>

          <label className="field">
          <span>Father / Guardian Name *</span>
            <input
              placeholder="Father or guardian name"
              value={formData.fatherName || ''}
              onChange={e =>
                setFormData({
                  ...formData,
                  fatherName: e.target.value.replace(/[^a-zA-Z\s]/g, ''),
                })
              }
            />
          </label>

          <label className="field">
            <span>ID Country / Format</span>
            <select
              value={formData.idCountry || 'PK'}
              onChange={e => {
                const nextCountry = e.target.value;
                const cfg = getNationalIdConfig(nextCountry);
                setFormData({
                  ...formData,
                  idCountry: nextCountry,
                  cnic: formData.cnic ? cfg.format(formData.cnic) : '',
                });
              }}
            >
              {NATIONAL_ID_CONFIGS.map(cfg => (
                <option key={cfg.code} value={cfg.code}>{cfg.country}</option>
              ))}
            </select>
          </label>

          {(() => {
            const idCfg = getNationalIdConfig(formData.idCountry);
            return (
              <label className="field">
                <span>{idCfg.label} *</span>
                <input
                  type="text"
                  placeholder={idCfg.placeholder}
                  value={formData.cnic || ''}
                  maxLength={idCfg.maxLength}
                  inputMode={idCfg.numericOnly ? 'numeric' : 'text'}
                  onChange={e => {
                    setFormData({ ...formData, cnic: idCfg.format(e.target.value) });
                  }}
                />
                <small style={{ color: '#64748b', fontSize: 11 }}>{idCfg.hint}</small>
              </label>
            );
          })()}

          <label className="field">
            <span>Date of Birth * (For Birthday Alerts)</span>
            <input
              type="date"
              value={formData.dob || ''}
              min={minDobDate}
              max={maxDobDate}
              onChange={e => setFormData({ ...formData, dob: e.target.value })}
            />
            <small style={{ color: '#64748b', fontSize: '11px' }}>
              Employee must be between 18 and 65 years old.
            </small>
          </label>

          <label className="field">
            <span>Marital Status</span>
            <select
              value={formData.maritalStatus || 'Single'}
              onChange={e => setFormData({ ...formData, maritalStatus: e.target.value })}
            >
              <option value="Single">Single</option>
              <option value="Married">Married</option>
              <option value="Other">Other</option>
            </select>
          </label>

          <label className="field">
            <span>Gender</span>
            <select
              value={formData.gender || ''}
              onChange={e => setFormData({ ...formData, gender: e.target.value })}
            >
              <option value="">Select gender…</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
              <option value="Prefer not to say">Prefer not to say</option>
            </select>
          </label>

          <label className="field">
            <span>Nationality</span>
            <input
              placeholder="e.g. Pakistani"
              value={formData.nationality || ''}
              onChange={e => setFormData({ ...formData, nationality: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Blood Group</span>
            <select
              value={formData.bloodGroup || ''}
              onChange={e => setFormData({ ...formData, bloodGroup: e.target.value })}
            >
              <option value="">Select blood group…</option>
              {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map(bg => (
                <option key={bg} value={bg}>{bg}</option>
              ))}
            </select>
          </label>
        </div>
      </>
    );
  }

  if (step === 2) {
    return (
      <>
        <div className="form-step-banner">
          <div className="form-step-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Contact &amp; Emergency</div>
            <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
              How to reach the employee, residential addresses, and emergency contact details.
            </div>
          </div>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Email *</span>
            <input
              type="email"
              placeholder="name@company.com"
              value={formData.workingEmail || ''}
              onChange={e => setFormData({ ...formData, workingEmail: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Mobile Calling Number *</span>
            <LocalPhoneInput
              value={formData.phone || ''}
              onChange={v => setFormData({ ...formData, phone: v })}
            />
          </label>

          <div className="field">
            <span>WhatsApp & Authentic Verification Status</span>
            <div style={{ display: 'flex', gap: '8px' }}>
              <div style={{ flex: 1 }}>
                <WhatsAppInput
                  value={formData.whatsapp ?? '+92 '}
                  onChange={v => setFormData({ ...formData, whatsapp: v })}
                />
              </div>
              <select
                style={{ width: '130px' }}
                value={formData.whatsappVerified || 'Pending'}
                onChange={e => setFormData({ ...formData, whatsappVerified: e.target.value })}
              >
                <option value="Verified">Verified</option>
                <option value="Pending">Pending</option>
                <option value="Not Verified">Unverified</option>
              </select>
            </div>
          </div>

          <label className="field wide">
            <span>Current Residential Address *</span>
            <input
              placeholder="Full residential street address, Sector / City"
              value={formData.address || ''}
              onChange={e => setFormData({ ...formData, address: e.target.value })}
            />
          </label>

          <label className="field wide">
            <span>Permanent Address</span>
            <input
              placeholder="Permanent residential address (if different from current)"
              value={formData.permanentAddress || ''}
              onChange={e => setFormData({ ...formData, permanentAddress: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Microsoft Teams ID</span>
            <input
              placeholder="name@company.com"
              value={formData.teamsId || ''}
              onChange={e => setFormData({ ...formData, teamsId: e.target.value })}
            />
          </label>

          <div className="form-section-title">Emergency contact</div>

          <label className="field">
            <span>Emergency Contact Name *</span>
            <input
              placeholder="e.g. Tariq Mehmood"
              value={formData.emergencyContact?.name || ''}
              onChange={e =>
                setFormData({
                  ...formData,
                  emergencyContact: { ...formData.emergencyContact, name: e.target.value },
                })
              }
            />
          </label>

          <label className="field">
            <span>Relationship *</span>
            <select
              value={formData.emergencyContact?.relation || 'Father'}
              onChange={e =>
                setFormData({
                  ...formData,
                  emergencyContact: { ...formData.emergencyContact, relation: e.target.value },
                })
              }
            >
              <option value="Father">Father</option>
              <option value="Mother">Mother</option>
              <option value="Spouse">Spouse</option>
              <option value="Brother">Brother</option>
              <option value="Sister">Sister</option>
              <option value="Other">Other</option>
            </select>
          </label>

          <label className="field">
            <span>Emergency Calling Phone *</span>
            <LocalPhoneInput
              value={formData.emergencyContact?.phone || ''}
              onChange={v =>
                setFormData({
                  ...formData,
                  emergencyContact: { ...formData.emergencyContact, phone: v },
                })
              }
            />
          </label>

          <label className="field">
            <span>Emergency WhatsApp Number</span>
            <WhatsAppInput
              value={formData.emergencyContact?.whatsapp ?? '+92 '}
              onChange={v =>
                setFormData({
                  ...formData,
                  emergencyContact: { ...formData.emergencyContact, whatsapp: v },
                })
              }
            />
          </label>
        </div>
      </>
    );
  }

  if (step === 3) {
    const departments = Array.from(
      new Set(mergedDesignations.map(d => d.department).filter(Boolean))
    ).sort();

    const rolesForDept = formData.department
      ? mergedDesignations
          .filter(d => d.department === formData.department)
          .map(designationLabel)
          .filter(Boolean)
      : mergedDesignations.map(designationLabel).filter(Boolean);

    return (
      <>
        <div className="form-step-banner">
          <div className="form-step-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="20" height="14" x="2" y="7" rx="2" ry="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Job &amp; Assignment</div>
            <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
              Company, department, designation, branch, category, joining date, and shift.
            </div>
          </div>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Company *</span>
            <select
              value={formData.company || 'Funtash Technologies'}
              onChange={e =>
                setFormData({
                  ...formData,
                  company: e.target.value,
                  // Reset department + designation so the user picks from the new company's list
                  department: '',
                  designation: '',
                })
              }
            >
              <option value="">Select company…</option>
              {companyOptions.map(name => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Department *</span>
            <select
              value={formData.department || ''}
              onChange={e => {
                const newDept = e.target.value;
                const firstMatch = mergedDesignations.find(d => d.department === newDept);
                setFormData({
                  ...formData,
                  department: newDept,
                  designation: firstMatch ? designationLabel(firstMatch) : '',
                });
              }}
            >
              <option value="">Select department…</option>
              {departments.map(dept => (
                <option key={dept} value={dept}>
                  {dept}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Designation / Role *</span>
            <select
              value={formData.designation || ''}
              onChange={e => setFormData({ ...formData, designation: e.target.value })}
            >
              <option value="">Select role…</option>
              {rolesForDept.map(role => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Employment Category *</span>
            <select
              value={formData.category || 'Permanent'}
              onChange={e => {
                const nextCat = e.target.value;
                setFormData({
                  ...formData,
                  category: nextCat,
                  ...(nextCat !== 'Probation'
                    ? {
                        probationEndDate: '',
                        confirmationDate: '',
                        status: formData.status === 'probation' ? 'active' : formData.status,
                      }
                    : {}),
                });
              }}
            >
              <option value="Permanent">Permanent</option>
              <option value="Probation">Probation</option>
              <option value="Contractual">Contractual</option>
              <option value="Internee">Internee</option>
              <option value="Part-time">Part-time</option>
            </select>
          </label>

          <label className="field">
            <span>Branch / Office</span>
            <select
              value={formData.branch || ''}
              onChange={e => setFormData({ ...formData, branch: e.target.value })}
            >
              <option value="">Select branch…</option>
              {formData.branch && !branchOptions.includes(formData.branch) && (
                <option value={formData.branch}>{formData.branch}</option>
              )}
              {branchOptions.map(b => (
                <option key={b} value={b}>{b}</option>
              ))}
            </select>
          </label>

          <label className="field">
            <span>Joining Date *</span>
            <input
              type="date"
              value={formData.joined || ''}
              onChange={e => setFormData({ ...formData, joined: e.target.value })}
            />
          </label>

          {(formData.category || 'Permanent') === 'Probation' && (
            <>
              <label className="field">
                <span>Probation End Date</span>
                <input
                  type="date"
                  value={formData.probationEndDate || ''}
                  onChange={e => setFormData({ ...formData, probationEndDate: e.target.value })}
                />
              </label>

              <label className="field">
                <span>Confirmation Date</span>
                <input
                  type="date"
                  value={formData.confirmationDate || ''}
                  onChange={e => setFormData({ ...formData, confirmationDate: e.target.value })}
                />
              </label>
            </>
          )}

          <label className="field">
            <span>Assigned Shift (Optional Override)</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="time"
                aria-label="Shift start"
                value={formData.shiftStart || ''}
                onChange={e => setFormData({ ...formData, shiftStart: e.target.value })}
              />
              <span style={{ color: '#64748b', fontSize: 12 }}>to</span>
              <input
                type="time"
                aria-label="Shift end"
                value={formData.shiftEnd || ''}
                onChange={e => setFormData({ ...formData, shiftEnd: e.target.value })}
              />
            </div>
          </label>

          <label className="field">
            <span>Employment Status</span>
            <select
              value={formData.status || 'active'}
              onChange={e => setFormData({ ...formData, status: e.target.value })}
            >
              <option value="active">Active</option>
              {(formData.category || 'Permanent') === 'Probation' && (
                <option value="probation">Probation</option>
              )}
            </select>
          </label>
        </div>
      </>
    );
  }

  if (step === 4) {
    return (
      <>
        <div className="form-step-banner">
          <div className="form-step-icon">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Education</div>
            <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
              Academic qualification and verification status.
            </div>
          </div>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Highest Degree / Qualification *</span>
            <input
              placeholder="e.g. BS Computer Science (FAST-NUCES)"
              value={formData.highestDegree || ''}
              onChange={e => setFormData({ ...formData, highestDegree: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Education Verification Status</span>
            <select
              value={formData.educationVerified || 'Pending'}
              onChange={e => setFormData({ ...formData, educationVerified: e.target.value })}
            >
              <option value="Verified">Verified</option>
              <option value="Pending">Pending Verification</option>
              <option value="Rejected">Rejected</option>
            </select>
          </label>
        </div>
      </>
    );
  }

  if (step === 5) {
    return (
      <>
        <div className="doc-upload-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 34, height: 34, borderRadius: 9, background: '#e0f2fe', color: '#0369a1', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="5" width="20" height="14" rx="2" /><line x1="2" y1="10" x2="22" y2="10" /></svg>
            </div>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Payroll &amp; bank details</div>
              <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
                Optional bank account information for salary disbursement. Accessible only to authorized HR administrators.
              </div>
            </div>
          </div>
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Bank Name</span>
            <input
              placeholder="e.g. Meezan Bank, HBL, UBL"
              maxLength={120}
              value={formData.bankName || ''}
              onChange={e => setFormData({ ...formData, bankName: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Account Holder Name</span>
            <input
              placeholder="Full name as on bank account"
              maxLength={191}
              value={formData.bankAccountTitle || ''}
              onChange={e => setFormData({ ...formData, bankAccountTitle: e.target.value })}
            />
          </label>

          <label className="field">
            <span>Account Number / IBAN</span>
            <input
              placeholder="e.g. PK36MEZN0002110101234567"
              maxLength={64}
              value={formData.bankAccountNumber || ''}
              onChange={e => setFormData({ ...formData, bankAccountNumber: e.target.value.toUpperCase().replace(/\s+/g, '') })}
              style={{ fontFamily: formData.bankAccountNumber ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined }}
            />
          </label>

          <label className="field">
            <span>Branch Name / Code</span>
            <input
              placeholder="e.g. Gulberg III Branch (0211)"
              maxLength={128}
              value={formData.bankBranch || ''}
              onChange={e => setFormData({ ...formData, bankBranch: e.target.value })}
            />
          </label>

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
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0" /></svg>
            <span>Bank details are stored securely and restricted to authorized HR &amp; Payroll administrators.</span>
          </div>
        </div>
      </>
    );
  }

  // Step 6: documents. Files are uploaded right after the employee is created (none are required).
  const docFiles: Record<string, File[]> = formData.docFiles || {};
  const setDocFiles = (kind: string, files: File[]) =>
    setFormData({ ...formData, docFiles: { ...docFiles, [kind]: files } });
  const totalAttached = Object.values(docFiles).reduce((sum, list) => sum + (list?.length || 0), 0);

  return (
    <>
      <div className="doc-upload-banner">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: '#dbeafe', color: '#2563eb', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><polyline points="9 15 12 12 15 15"/></svg>
          </div>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Employee Documents</div>
            <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
              All optional · Max {MAX_DOC_LABEL} per file · Can be updated later in Edit Profile (hidden from employee until shared).
            </div>
          </div>
        </div>
        <span className={`doc-upload-badge ${totalAttached ? 'attached' : ''}`}>
          {totalAttached} {totalAttached === 1 ? 'file' : 'files'} attached
        </span>
      </div>

      <div className="doc-upload-grid">
        {DOC_KINDS.map(k => {
          const files = docFiles[k.kind] || [];
          return (
            <div key={k.kind} className={`doc-upload-card ${files.length ? 'has-files' : ''}`}>
              <div className="doc-upload-card-head">
                <span className="doc-upload-title">{k.label}</span>
                <span className={`doc-upload-badge ${files.length ? 'attached' : ''}`}>
                  {files.length ? `${files.length} attached` : k.multi ? 'Multiple' : 'Optional'}
                </span>
              </div>

              {files.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {files.map((f, i) => (
                    <div key={i} className="doc-file-chip">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div title={f.name} style={{ fontSize: 11.5, color: '#15803d', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {f.name}
                        </div>
                        <div style={{ fontSize: 10, color: '#64748b' }}>
                          {f.size >= 1024 * 1024 ? `${(f.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(f.size / 1024))} KB`}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setDocFiles(k.kind, files.filter((_, j) => j !== i))}
                        style={{ border: '1px solid #fecaca', background: '#fff5f5', color: '#dc2626', borderRadius: 6, width: 22, height: 22, display: 'grid', placeItems: 'center', cursor: 'pointer', fontSize: 13, lineHeight: 1, flexShrink: 0 }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <label className="doc-upload-btn">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                <span>{k.multi ? 'Add files' : files.length ? 'Replace file' : 'Choose file'}</span>
                <input
                  type="file"
                  multiple={k.multi}
                  style={{ display: 'none' }}
                  onChange={e => {
                    const all = Array.from(e.target.files || []);
                    const big = tooLargeFiles(all);
                    setDocError(big.length
                      ? { kind: k.kind, msg: `Not added: ${big.join(', ')} ${big.length === 1 ? 'is' : 'are'} over ${MAX_DOC_LABEL}.` }
                      : null);
                    const picked = all.filter(f => !tooLargeFiles([f]).length);
                    if (picked.length) setDocFiles(k.kind, k.multi ? [...files, ...picked] : picked.slice(0, 1));
                    e.target.value = '';
                  }}
                />
              </label>

              {docError?.kind === k.kind && (
                <small style={{ color: '#b91c1c', fontWeight: 600, fontSize: 11 }}>{docError.msg}</small>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
