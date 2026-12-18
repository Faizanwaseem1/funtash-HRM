'use client';

import { useEffect, useState } from 'react';
import { AnnouncementItem, CompanyItem, DesignationItem, Employee, Modal } from '@/app/types/hrm';
import { EmployeeForm } from '@/app/components/modals/EmployeeForm';
import { DesignationForm } from '@/app/components/modals/DesignationForm';
import { AnnouncementForm } from '@/app/components/modals/AnnouncementForm';
import { CompanyForm } from '@/app/components/modals/CompanyForm';
import { Tabs } from '@/app/components/common/ui-kit';
import { getNationalIdConfig } from '@/app/lib/employees/national-id';

/** Register Employee sections (same grouping as Edit Profile). */
const REG_STEPS = [
  { key: 1, label: 'Personal' },
  { key: 2, label: 'Contact' },
  { key: 3, label: 'Job' },
  { key: 4, label: 'Education' },
  { key: 5, label: 'Payroll' },
  { key: 6, label: 'Documents' },
] as const;
const LAST_STEP = 6;

function designationLabel(d: any): string {
  return d?.title ?? d?.name ?? '';
}

export function ModalDialog({
  type,
  close,
  employees,
  setEmployees,
  designations,
  setDesignations,
  announcements,
  setAnnouncements,
  companies,
  setCompanies,
  flash,
  hasDocuments = true,
}: {
  type: Exclude<Modal, null>;
  close: () => void;
  employees: Employee[];
  setEmployees: (e: Employee[]) => void;
  designations: DesignationItem[];
  setDesignations: (d: DesignationItem[]) => void;
  announcements: AnnouncementItem[];
  setAnnouncements: (a: AnnouncementItem[]) => void;
  companies?: CompanyItem[];
  setCompanies?: (c: CompanyItem[]) => void;
  flash: (s: string) => void;
  hasDocuments?: boolean;
}) {
  const regSteps = hasDocuments ? REG_STEPS : REG_STEPS.filter(s => s.key !== 6);
  const lastStep = hasDocuments ? LAST_STEP : 5;
  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [stepErrors, setStepErrors] = useState<string[]>([]);

  const [empForm, setEmpForm] = useState<any>({
    staffId: '',
    name: '',
    fatherName: '',
    idCountry: 'PK',
    cnic: '',
    dob: '',
    maritalStatus: 'Single',
    address: '',
    workingEmail: '',
    phone: '',
    whatsapp: '+92',
    whatsappVerified: 'Not Verified',
    teamsId: '',
    // Keep the form state aligned with the company shown by EmployeeForm's
    // default select value so company scoped designations load on first open.
    company: 'Funtash Technologies',
    designation: '',
    department: '',
    category: 'Permanent',
    joined: new Date().toISOString().slice(0, 10),
    highestDegree: '',
    educationVerified: 'Pending',
    bankName: '',
    bankAccountTitle: '',
    bankAccountNumber: '',
    bankBranch: '',
    // Documents chosen on step 6, per kind (uploaded after the employee is created).
    docFiles: {} as Record<string, File[]>,
    emergencyContact: {
      name: '',
      relation: 'Father',
      phone: '',
      whatsapp: '+92',
    },
  });

  // Auto-pick the first department when live designations arrive (scoped to the selected company).
  useEffect(() => {
    if (type !== 'employee') return;
    if (!designations || designations.length === 0) return;
    setEmpForm((f: any) => {
      if (f.department) return f;
      const company = f.company;
      if (!company) return f;
      const first = (designations as any[]).find((d: any) => d.company === company);
      if (!first) return f;
      return {
        ...f,
        department: (first as any).department || '',
        designation: designationLabel(first),
      };
    });
  }, [designations, type, empForm.company]);

  const getEmployeeStepErrors = (checkStep: number, form: typeof empForm): string[] => {
    const errors: string[] = [];
    if (checkStep === 1) {
      if (!String(form.staffId || '').trim()) errors.push('Employee ID');
      if (!form.name.trim()) errors.push('Full Name');
      if (!form.fatherName.trim()) errors.push('Father / Guardian Name');
      const idErr = getNationalIdConfig(form.idCountry).validate(form.cnic || '');
      if (idErr) errors.push(idErr);
      if (!form.dob.trim()) {
        errors.push('Date of Birth');
      } else {
        const dobDate = new Date(form.dob);
        const today = new Date();
        let age = today.getFullYear() - dobDate.getFullYear();
        const monthDiff = today.getMonth() - dobDate.getMonth();
        if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dobDate.getDate())) age--;
        if (age < 18) errors.push('Date of Birth (employee must be at least 18 years old)');
        if (age > 65) errors.push('Date of Birth (employee must be under 65 years old)');
      }
    }
    if (checkStep === 2) {
      if (!form.workingEmail.trim()) errors.push('Email');
      if (!form.phone.trim()) errors.push('Mobile Calling Number');
      if (!form.address.trim()) errors.push('Home Residential Address');
      if (!form.emergencyContact.name.trim()) errors.push('Emergency Contact Name');
      if (!form.emergencyContact.relation.trim()) errors.push('Relationship');
      if (!form.emergencyContact.phone.trim()) errors.push('Emergency Calling Phone');
    }
    if (checkStep === 3) {
      if (!form.department.trim()) errors.push('Department');
      if (!form.designation.trim()) errors.push('Designation / Role');
    }
    if (checkStep === 4) {
      if (!form.highestDegree.trim()) errors.push('Highest Degree / Qualification');
    }
    if (checkStep === 5) {
      const acct = String(form.bankAccountNumber || '').trim();
      if (acct && !/^[A-Za-z0-9\-]{6,64}$/.test(acct)) {
        errors.push('Account Number / IBAN (6–64 letters/digits)');
      }
    }
    return errors;
  };

  /** First section (before `target`) that still has missing fields, or 0. */
  const firstIncomplete = (target: number) => {
    for (let s = 1; s < target; s++) if (getEmployeeStepErrors(s, empForm).length) return s;
    return 0;
  };

  const handleContinue = () => {
    const errors = getEmployeeStepErrors(step, empForm);
    if (errors.length > 0) {
      setStepErrors(errors);
      flash(`Please fill in required fields: ${errors.join(', ')}`);
      return;
    }
    setStepErrors([]);
    setStep(step + 1);
  };

  const handleTabClick = (targetStep: number) => {
    setStepErrors([]);
    if (targetStep <= step) { setStep(targetStep); return; }
    const missing = firstIncomplete(targetStep);
    if (!missing) { setStep(targetStep); return; }
    setStep(missing);
    setStepErrors(getEmployeeStepErrors(missing, empForm));
    flash('Please complete the required fields first.');
  };

  const title = {
    employee: 'Register employee',
    designation: 'Add designation',
    company: 'Add company',
    announcement: 'New announcement & broadcast',
  }[type];

  const submit = async () => {
    if (type === 'employee' && step < lastStep) {
      handleContinue();
      return;
    }

    if (type === 'employee') {
      const missing = firstIncomplete(lastStep);
      if (missing) {
        const errs = getEmployeeStepErrors(missing, empForm);
        setStepErrors(errs);
        flash(`Please complete required fields: ${errs.join(', ')}`);
        setStep(missing);
        return;
      }

      setSubmitting(true);
      try {
        const fd = new FormData();
        fd.append('staffId', String(empForm.staffId || '').trim());
        fd.append('name', empForm.name);
        fd.append('fatherName', empForm.fatherName);
        fd.append('idCountry', empForm.idCountry || 'PK');
        fd.append('cnic', empForm.cnic);
        fd.append('dob', empForm.dob);
        fd.append('maritalStatus', empForm.maritalStatus);
        if (empForm.gender) fd.append('gender', empForm.gender);
        if (empForm.nationality) fd.append('nationality', empForm.nationality);
        if (empForm.bloodGroup) fd.append('bloodGroup', empForm.bloodGroup);
        fd.append('address', empForm.address);
        if (empForm.permanentAddress) fd.append('permanentAddress', empForm.permanentAddress);
        fd.append('workingEmail', empForm.workingEmail);
        fd.append('phone', empForm.phone);
        fd.append('whatsapp', empForm.whatsapp);
        fd.append('whatsappVerified', empForm.whatsappVerified);
        fd.append('teamsId', empForm.teamsId);
        fd.append('company', empForm.company);
        fd.append('designation', empForm.designation);
        fd.append('department', empForm.department);
        if (empForm.branch) fd.append('branch', empForm.branch);
        if (empForm.reportingManagerId) fd.append('reportingManagerId', String(empForm.reportingManagerId));
        fd.append('category', empForm.category);
        fd.append('joined', empForm.joined);
        if (empForm.probationEndDate) fd.append('probationEndDate', empForm.probationEndDate);
        if (empForm.confirmationDate) fd.append('confirmationDate', empForm.confirmationDate);
        if (empForm.shiftStart) fd.append('shiftStart', empForm.shiftStart);
        if (empForm.shiftEnd) fd.append('shiftEnd', empForm.shiftEnd);
        if (empForm.status) fd.append('status', empForm.status);
        fd.append('highestDegree', empForm.highestDegree);
        fd.append('educationVerified', empForm.educationVerified);
        if (empForm.bankName) fd.append('bankName', String(empForm.bankName).trim());
        if (empForm.bankAccountTitle) fd.append('bankAccountTitle', String(empForm.bankAccountTitle).trim());
        if (empForm.bankAccountNumber) fd.append('bankAccountNumber', String(empForm.bankAccountNumber).trim().toUpperCase());
        if (empForm.bankBranch) fd.append('bankBranch', String(empForm.bankBranch).trim());
        fd.append('emergencyContact', JSON.stringify(empForm.emergencyContact));
        if (empForm.photo) fd.append('photo', empForm.photo);

        const response = await fetch('/api/employees', {
          method: 'POST',
          body: fd,
        });
        const data = (await response.json()) as {
          error?: string;
          employee?: { id?: number; employee_code?: string; staff_id?: string | null };
        };
        if (!response.ok) {
          flash(data.error || 'Unable to register employee.');
          if (response.status === 409 || /employee id/i.test(data.error || '')) setStep(1);
          return;
        }

        // Upload the chosen documents (one request per document type). The employee is already saved.
        const newId = Number(data.employee?.id);
        const failedDocs: string[] = [];
        let docCount = 0;
        if (newId) {
          for (const [kind, files] of Object.entries((empForm.docFiles || {}) as Record<string, File[]>)) {
            if (!files?.length) continue;
            const dfd = new FormData();
            dfd.append('employeeId', String(newId));
            dfd.append('kind', kind);
            files.forEach(f => dfd.append('file', f));
            try {
              const r = await fetch('/api/employees/files', { method: 'POST', body: dfd });
              if (r.ok) docCount += files.length; else failedDocs.push(kind);
            } catch {
              failedDocs.push(kind);
            }
          }
        }

        const inits =
          empForm.name
            .split(' ')
            .filter(Boolean)
            .map((w: string) => w[0])
            .slice(0, 2)
            .join('')
            .toUpperCase() || 'NE';

        const newEmp = {
          id: data.employee?.id ?? `new-${Date.now()}`,
          staffId: data.employee?.staff_id || '',
          name: empForm.name || 'Pending Employee',
          fatherName: empForm.fatherName,
          cnic: empForm.cnic,
          dob: empForm.dob,
          maritalStatus: empForm.maritalStatus,
          gender: empForm.gender || '',
          nationality: empForm.nationality || '',
          bloodGroup: empForm.bloodGroup || '',
          address: empForm.address,
          permanentAddress: empForm.permanentAddress || '',
          workingEmail: empForm.workingEmail,
          phone: empForm.phone,
          whatsapp: empForm.whatsapp,
          whatsappVerified: empForm.whatsappVerified,
          teamsId: empForm.teamsId,
          company: empForm.company,
          designation: empForm.designation,
          department: empForm.department,
          branch: empForm.branch || '',
          reportingManagerId: empForm.reportingManagerId || null,
          category: empForm.category,
          joined: empForm.joined,
          probationEndDate: empForm.probationEndDate || '',
          confirmationDate: empForm.confirmationDate || '',
          shiftStart: empForm.shiftStart || '',
          shiftEnd: empForm.shiftEnd || '',
          highestDegree: empForm.highestDegree,
          educationVerified: empForm.educationVerified,
          bankName: String(empForm.bankName || '').trim(),
          bankAccountTitle: String(empForm.bankAccountTitle || '').trim(),
          bankAccountNumber: String(empForm.bankAccountNumber || '').trim().toUpperCase(),
          bankBranch: String(empForm.bankBranch || '').trim(),
          nadraVerified: true,
          documents: {},
          doc_count: docCount,
          emergencyContact: empForm.emergencyContact,
          status: empForm.status || 'active',
          initials: inits,
          tone: 'blue',
          photoUrl: empForm.photo || '',
        } as unknown as Employee;
        setEmployees([newEmp, ...employees]);
        flash(failedDocs.length
          ? `Employee "${empForm.name}" registered, but ${failedDocs.length} document type(s) did not upload. Add them in Edit Profile.`
          : `Employee "${empForm.name}" registered successfully`);
        close();
      } catch {
        flash('Unable to connect to the employee database. Please restart the app and try again.');
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.currentTarget === e.target) close();
      }}
    >
      <div
        className="modal"
        style={{ maxWidth: type === 'employee' ? '760px' : '720px' }}
      >
        <div className="modal-header">
          <div>
            <p className="eyebrow">
              {type === 'employee' ? `STEP ${step} OF ${lastStep}` : 'ORGANIZATION SETUP'}
            </p>
            <h2>{title}</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={close}>
            ×
          </button>
        </div>

        {type === 'employee' && (
          <Tabs tabs={regSteps} value={step} onChange={k => handleTabClick(k)} />
        )}

        <div className="modal-body">
          {stepErrors.length > 0 && (
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                borderRadius: 6,
                padding: '10px 12px',
                fontSize: 12,
                marginBottom: 12,
              }}
            >
              <strong>Please fill in the following required fields:</strong>
              <ul style={{ margin: '6px 0 0 16px', padding: 0 }}>
                {stepErrors.map(err => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {type === 'employee' ? (
            <EmployeeForm
              step={step}
              formData={empForm}
              setFormData={setEmpForm}
              designations={designations}
            />
          ) : type === 'designation' ? (
            <DesignationForm
              onAdd={d => setDesignations([d, ...designations])}
              close={close}
              flash={flash}
            />
          ) : type === 'company' ? (
            <CompanyForm
              onSave={c => {
                if (setCompanies && companies) {
                  const updated = c.isPrimary
                    ? [c, ...companies.map(item => ({ ...item, isPrimary: false }))]
                    : [...companies, c];
                  setCompanies(updated);
                }
              }}
              close={close}
              flash={flash}
            />
          ) : (
            <AnnouncementForm
              onAdd={a => setAnnouncements([a, ...announcements])}
              close={close}
              flash={flash}
            />
          )}
        </div>

        {type !== 'announcement' && type !== 'designation' && type !== 'company' && (
          <div className="modal-footer">
            <button
              type="button"
              className="secondary-btn"
              onClick={step > 1 ? () => setStep(step - 1) : close}
            >
              {step > 1 ? 'Back' : 'Cancel'}
            </button>

            {type === 'employee' && step < lastStep ? (
              <button type="button" className="primary-btn" onClick={handleContinue}>
                Next: {regSteps[step]?.label}
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn"
                disabled={submitting}
                onClick={submit}
              >
                {submitting ? 'Saving…' : type === 'employee' ? 'Register employee' : 'Save'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
