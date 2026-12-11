'use client';

import { useEffect, useMemo, useState } from 'react';
import type { DesignationItem } from '@/app/types/hrm';
import { DEPARTMENT_DESIGNATIONS } from '@/app/types/hrm';
import { PhotoPicker } from '@/app/components/common/PhotoPicker';
import { DOC_KINDS, MAX_DOC_LABEL, tooLargeFiles } from '@/app/lib/employees/document-kinds';

function formatCnic(digits: string) {
  const d = digits.replace(/\D/g, '').slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}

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
      .then(res => res.json() as Promise<{ companies?: { name: string }[] }>)
      .then(data => {
        if (Array.isArray(data.companies) && data.companies.length > 0) {
          setCompanyOptions(data.companies.map(c => c.name));
        }
      })
      .catch(() => {});
  }, []);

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
        <div className="section-caption">
          <strong>Personal details</strong>
          <span>Employee ID is required. Add what else you know now and complete the record later.</span>
        </div>

        <div className="form-grid">
          <PhotoPicker
            value={formData.photo || ''}
            initials={String(formData.name || '').split(' ').filter(Boolean).slice(0, 2).map((w: string) => w[0]).join('').toUpperCase()}
            onChange={photo => setFormData({ ...formData, photo })}
          />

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
            <span>CNIC / NADRA Number</span>
            <input
              type="text"
              placeholder="37405-0000000-0"
              value={formData.cnic || ''}
              maxLength={15}
              inputMode="numeric"
              onChange={e => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 13);
                setFormData({ ...formData, cnic: formatCnic(digits) });
              }}
            />
          </label>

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
        </div>
      </>
    );
  }

  if (step === 2) {
    return (
      <>
        <div className="section-caption">
          <strong>Contact</strong>
          <span>How to reach the employee, and who to call in an emergency.</span>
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
            <span>Home Residential Address *</span>
            <input
              placeholder="Full residential street address, Sector / City"
              value={formData.address || ''}
              onChange={e => setFormData({ ...formData, address: e.target.value })}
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
        <div className="section-caption">
          <strong>Job</strong>
          <span>Company, role, category and joining date.</span>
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
              onChange={e => setFormData({ ...formData, category: e.target.value })}
            >
              <option value="Permanent">Permanent</option>
              <option value="Probation">Probation</option>
              <option value="Contractual">Contractual</option>
              <option value="Internee">Internee</option>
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
        </div>
      </>
    );
  }

  if (step === 4) {
    return (
      <>
        <div className="section-caption">
          <strong>Education</strong>
          <span>Qualification and verification.</span>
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

  // Step 3: documents. Files are uploaded right after the employee is created (none are required).
  const docFiles: Record<string, File[]> = formData.docFiles || {};
  const setDocFiles = (kind: string, files: File[]) =>
    setFormData({ ...formData, docFiles: { ...docFiles, [kind]: files } });

  return (
    <>
      <div className="section-caption">
        <strong>Documents</strong>
        <span>All optional. Max {MAX_DOC_LABEL} per file. You can add or change documents later in Edit Profile. New documents are hidden from the employee until you show them.</span>
      </div>

      <div className="form-grid">
        {DOC_KINDS.map(k => {
          const files = docFiles[k.kind] || [];
          return (
            <div key={k.kind} className="field">
              <span>{k.label}{k.multi ? ' (multiple)' : ''}</span>
              <div
                style={{
                  border: `1px dashed ${files.length ? '#86efac' : '#cbd5e1'}`,
                  borderRadius: 8,
                  padding: 10,
                  background: files.length ? '#f0fdf4' : '#ffffff',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {files.map((f, i) => (
                  <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span title={f.name} style={{ flex: 1, fontSize: 11, color: '#15803d', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.name}
                    </span>
                    <button
                      type="button"
                      className="danger-btn outline btn-sm"
                      aria-label={`Remove ${f.name}`}
                      onClick={() => setDocFiles(k.kind, files.filter((_, j) => j !== i))}
                    >
                      Remove
                    </button>
                  </div>
                ))}
                <label
                  className="secondary-btn btn-sm"
                  style={{ alignSelf: 'flex-start' }}
                >
                  {k.multi ? 'Add files' : files.length ? 'Change file' : 'Choose file'}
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
            </div>
          );
        })}
      </div>
    </>
  );
}
