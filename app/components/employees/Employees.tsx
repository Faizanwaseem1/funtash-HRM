'use client';

import { EmployeeAvatar } from '@/app/components/common/PhotoPicker';
import { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { Employee, Modal, toneForPerson } from '@/app/types/hrm';
import { PageHeader, Summary } from '@/app/components/common/UI';
import { CompanyBadge, getCompanyBadge } from '@/app/components/common/CompanyBadge';
import { EmployeeEditModal } from './EmployeeEditModal';
import { EmployeeDocuments } from './EmployeeDocuments';
import { EmployeeAssets } from '@/app/components/inventory/EmployeeAssets';
import { AllocateInventoryModal } from '@/app/components/inventory/AllocateInventoryModal';
import { InactivationModal } from './InactivationModal';
import { RATING_LABELS, type Inactivation } from '@/app/lib/employees/inactivation';
import { withDevice } from '@/app/components/common/DeviceFilter';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Icon, RowMenu, StatusBadge, compareStaffId, useConfirm } from '@/app/components/common/ui-kit';

/** Admin-editable Employee ID (employees.staff_id). Never the database row id or the machine codes. */
export const empIdOf = (e: any): string => String(e?.staffId || e?.staff_id || '');

/* ---------- Document opener: handles both R2 keys and base64 data URLs ---------- */
function openDocument(value: string | undefined | null, download = false) {
  if (!value) return;

  if (value.startsWith('data:')) {
    if (download) {
      const a = document.createElement('a');
      a.href = value;
      a.download = 'document';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } else {
      const w = window.open();
      if (w) {
        w.document.write(
          `<title>Document</title><iframe src="${value}" style="border:0;width:100vw;height:100vh"></iframe>`
        );
      }
    }
    return;
  }

  const url = `/api/employees/documents?key=${encodeURIComponent(value)}${
    download ? '&download=1' : ''
  }`;
  window.open(url, '_blank');
}

export function downloadEmployeeCV(employee: Employee) {
  const empCode = empIdOf(employee);
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const contentWidth = 180;
  let y = 16;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.4);
  doc.rect(margin, y, contentWidth, 18, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(0, 0, 0);
  doc.text('EMPLOYEE PERSONNEL RECORD & DOSSIER', margin + 6, y + 7.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(70, 70, 70);
  doc.text(`${((employee as any).company_name || employee.company || "").toUpperCase()}   |   OFFICIAL HR ARCHIVE`, margin + 6, y + 13.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(0, 0, 0);
  doc.text(`DOC REF: ${empCode || '—'}`, pageWidth - margin - 6, y + 7.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(
    `DATE: ${new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`,
    pageWidth - margin - 6,
    y + 13.5,
    { align: 'right' }
  );

  y += 22;

  const colW = { l1: 34, v1: 56, l2: 34, v2: 56 };

  const drawSectionTitle = (title: string) => {
    doc.setFillColor(30, 41, 59);
    doc.rect(margin, y, contentWidth, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text(title.toUpperCase(), margin + 4, y + 4.5);
    y += 6.5;
  };

  const draw2ColRow = (l1: string, v1: string, l2: string, v2: string, rowH = 7) => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, colW.l1, rowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(l1, margin + 2.5, y + 4.8);

    doc.setFillColor(255, 255, 255);
    doc.rect(margin + colW.l1, y, colW.v1, rowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    const splitV1 = doc.splitTextToSize(v1 || 'N/A', colW.v1 - 4);
    doc.text(splitV1[0] || '', margin + colW.l1 + 2.5, y + 4.8);

    doc.setFillColor(248, 250, 252);
    doc.rect(margin + colW.l1 + colW.v1, y, colW.l2, rowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(l2, margin + colW.l1 + colW.v1 + 2.5, y + 4.8);

    doc.setFillColor(255, 255, 255);
    doc.rect(margin + colW.l1 + colW.v1 + colW.l2, y, colW.v2, rowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    const splitV2 = doc.splitTextToSize(v2 || 'N/A', colW.v2 - 4);
    doc.text(splitV2[0] || '', margin + colW.l1 + colW.v1 + colW.l2 + 2.5, y + 4.8);

    y += rowH;
  };

  const drawFullRow = (l: string, v: string, rowH = 7) => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, colW.l1, rowH, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(l, margin + 2.5, y + 4.8);

    doc.setFillColor(255, 255, 255);
    doc.rect(margin + colW.l1, y, contentWidth - colW.l1, rowH, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(0, 0, 0);
    const splitV = doc.splitTextToSize(v || 'N/A', contentWidth - colW.l1 - 4);
    doc.text(splitV[0] || '', margin + colW.l1 + 2.5, y + 4.8);

    y += rowH;
  };

  drawSectionTitle('1. Employment Information');
  draw2ColRow('Employee ID:', empCode, 'Status:', employee.status);
  draw2ColRow('Full Name:', employee.name, 'Date of Joining:', employee.joined);
  draw2ColRow('Designation:', employee.designation, 'Category:', employee.category);
  draw2ColRow('Department:', employee.department, 'Company / Org:', employee.company);
  y += 4;

  drawSectionTitle('2. Personal Particulars');
  draw2ColRow('Father / Guardian:', employee.fatherName, 'CNIC / National ID:', employee.cnic);
  draw2ColRow('Date of Birth:', employee.dob, 'Marital Status:', employee.maritalStatus);
  drawFullRow('Residential Address:', employee.address);
  y += 4;

  drawSectionTitle('3. Contact & Communication Channels');
  draw2ColRow('Official Email:', employee.workingEmail, 'Mobile Number:', employee.phone);
  draw2ColRow('WhatsApp Number:', employee.whatsapp, 'Microsoft Teams ID:', employee.teamsId);
  y += 4;

  drawSectionTitle('4. Education & Academic Background');
  draw2ColRow(
    'Highest Degree:',
    employee.highestDegree,
    'Academic Record:',
    ((employee as any).documents?.educationDoc ?? (employee as any).education_doc ?? '') || 'Degree_Certificate.pdf'
  );
  y += 4;

  drawSectionTitle('5. Emergency Contact Details');
  draw2ColRow(
    'Contact Person:',
    (employee as any).emergency_name || employee.emergencyContact?.name || "—",
    'Relationship:',
    (employee as any).emergency_relation || employee.emergencyContact?.relation || "—"
  );
  draw2ColRow(
    'Emergency Phone:',
    employee.emergencyContact.phone,
    'Emergency WhatsApp:',
    (employee as any).emergency_whatsapp || employee.emergencyContact?.whatsapp || (employee as any).emergency_phone || employee.emergencyContact?.phone || "—"
  );
  y += 4;

  drawSectionTitle('6. Documents Archive On File');
  draw2ColRow(
    'CNIC (Front & Back):',
    ((employee as any).documents?.cnicDoc ?? (employee as any).cnic_doc ?? '') || 'CNIC_Front_Back.pdf',
    'Degree / Transcript:',
    ((employee as any).documents?.educationDoc ?? (employee as any).education_doc ?? '') || 'Degree_Certificate.pdf'
  );
  drawFullRow(
    'Recent Experience Certificate:',
    ((employee as any).documents?.experienceDoc ?? (employee as any).experience_doc ?? '') || 'Not uploaded (Optional previous experience record)'
  );
  y += 10;

  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(80, 80, 80);
  doc.text('Employee Signature: ____________________________', margin, y);
  doc.text('HR Authorized Signature: ____________________________', pageWidth - margin, y, {
    align: 'right',
  });
  y += 11;

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(140, 140, 140);
  doc.text(
    'Confidential personnel record generated electronically via HRM Platform.',
    margin,
    y
  );
  doc.text('Page 1 of 1', pageWidth - margin, y, { align: 'right' });

  const fileName = `${employee.name.replace(/[^a-zA-Z0-9]/g, '_')}${empCode ? '_' + empCode.replace(/[^a-zA-Z0-9-]/g, '') : ''}_Profile.pdf`;
  doc.save(fileName);
}

export function EmployeeProfileModal({
  employee,
  onClose,
  flash,
  onToggleStatus,
  onDelete,
  onEdit,
  onStaffIdSaved,
  onSetStatus,
  statusBusy = false,
  onAllocateInventory,
  assetsRefreshKey = 0,
}: {
  employee: Employee;
  onClose: () => void;
  flash: (s: string) => void;
  onToggleStatus: () => void;
  /** Change Active / Inactive from the Profile window (inactive asks for reason + performance). */
  onSetStatus?: (active: boolean) => void;
  statusBusy?: boolean;
  onDelete?: (e: Employee) => void;
  onEdit?: (e: Employee) => void;
  /** Kept for older callers; the Employee ID is now edited only in Edit Profile. */
  onStaffIdSaved?: (staffId: string) => void;
  onAllocateInventory?: () => void;
  assetsRefreshKey?: number;
}) {
  const empCode = empIdOf(employee);
  const isActive = String(employee.status || 'active').toLowerCase() !== 'inactive';
  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '840px' }}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <EmployeeAvatar photoUrl={employee.photoUrl} initials={employee.initials} tone={employee.tone} size={46} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <h2 style={{ margin: 0, fontSize: '18px' }}>{(employee as any).full_name || employee.name || '—'}</h2>
                {onSetStatus ? (
                  <select
                    aria-label="Employee status"
                    className={`status-select ${String(employee.status).toLowerCase() === 'inactive' ? 'off' : 'on'}`}
                    value={String(employee.status).toLowerCase() === 'inactive' ? 'inactive' : 'active'}
                    disabled={statusBusy}
                    onChange={e => onSetStatus(e.target.value === 'active')}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                ) : (
                  <StatusBadge status={String(employee.status)} />
                )}
                {empCode && <span className="soft-tag">{empCode}</span>}
              </div>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '12px' }}>
                {(employee as any).designation_name || employee.designation || "—"} · {employee.department} ({(employee as any).company_name || employee.company || "—"})
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="secondary-btn btn-sm"
              onClick={() => {
                downloadEmployeeCV(employee);
                flash(`Profile exported for ${employee.name}${empCode ? ` (${empCode})` : ''}`);
              }}
            >
              <Icon name="download" />Download profile
            </button>
            <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </div>
        </div>

        <div className="modal-body">
          <div className="profile-dossier-grid">
            <div className="profile-dossier-card">
              <h4>1. Personal Information</h4>
              <div className="dossier-fields-grid">
                <div className="dossier-field">
                  <span className="dossier-label">Father / Guardian</span>
                  <span className="dossier-val">{employee.fatherName}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">CNIC / NADRA ID</span>
                  <span className="dossier-val">{employee.cnic}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Date of Birth</span>
                  <span className="dossier-val">{employee.dob}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Marital Status</span>
                  <span className="dossier-val">{employee.maritalStatus}</span>
                </div>
                <div className="dossier-field full-width">
                  <span className="dossier-label">Residential Address</span>
                  <span className="dossier-val">{employee.address}</span>
                </div>
              </div>
            </div>

            <div className="profile-dossier-card">
              <h4>2. Contact & Communication</h4>
              <div className="dossier-fields-grid">
                <div className="dossier-field full-width">
                  <span className="dossier-label">Email Address</span>
                  <span className="dossier-val email-val">{employee.workingEmail}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Mobile Number</span>
                  <span className="dossier-val">{employee.phone}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">WhatsApp Number</span>
                  <span className="dossier-val">
                    {employee.whatsapp}{' '}
                    {employee.whatsappVerified === 'Verified' && <StatusBadge status="verified" />}
                  </span>
                </div>
                <div className="dossier-field full-width">
                  <span className="dossier-label">Microsoft Teams ID</span>
                  <span className="dossier-val">{employee.teamsId}</span>
                </div>
              </div>
            </div>

            <div className="profile-dossier-card">
              <h4>3. Employment & Education</h4>
              <div className="dossier-fields-grid">
                <div className="dossier-field">
                  <span className="dossier-label">Employee ID</span>
                  <span className="dossier-val">{empCode || <span style={{ color: '#94a3b8' }}>Not set</span>}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Company / Organization</span>
                  <span className="dossier-val">{(employee as any).company_name || employee.company || "—"}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Department</span>
                  <span className="dossier-val">{employee.department}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Designation</span>
                  <span className="dossier-val">{(employee as any).designation_name || employee.designation || "—"}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Category</span>
                  <span className="dossier-val">{employee.category}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Joining Date</span>
                  <span className="dossier-val">{employee.joined}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Highest Degree</span>
                  <span className="dossier-val">{employee.highestDegree}</span>
                </div>
              </div>
            </div>

            <div className="profile-dossier-card">
              <h4>4. Emergency Contact</h4>
              <div className="dossier-fields-grid">
                <div className="dossier-field">
                  <span className="dossier-label">Contact Person</span>
                  <span className="dossier-val">{(employee as any).emergency_name || employee.emergencyContact?.name || "—"}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Relationship</span>
                  <span className="dossier-val">{(employee as any).emergency_relation || employee.emergencyContact?.relation || "—"}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Emergency Phone</span>
                  <span className="dossier-val">{(employee as any).emergency_phone || employee.emergencyContact?.phone || "—"}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Emergency WhatsApp</span>
                  <span className="dossier-val">
                    {(employee as any).emergency_whatsapp || employee.emergencyContact?.whatsapp || (employee as any).emergency_phone || employee.emergencyContact?.phone || "—"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div style={{ marginTop: '16px' }}>
            <h4
              style={{
                margin: '0 0 10px',
                fontSize: '13px',
                color: '#0f172a',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '.05em',
              }}
            >
              5. Documents
            </h4>

            <EmployeeDocuments employeeId={Number((employee as any).id)} />
          </div>

          <div style={{ marginTop: '16px' }}>
            <h4
              style={{
                margin: '0 0 10px',
                fontSize: '13px',
                color: '#0f172a',
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '.05em',
              }}
            >
              6. Assets
            </h4>
            <EmployeeAssets
              employeeId={Number((employee as any).id)}
              editable
              refreshKey={assetsRefreshKey}
              flash={flash}
              onChanged={() => {
                window.dispatchEvent(new Event('hrm:inventory-changed'));
              }}
            />
          </div>

          <StatusHistory employeeId={Number((employee as any).id)} />
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {onEdit && (
              <button type="button" className="primary-btn" onClick={() => onEdit(employee)}>
                <Icon name="edit" />Edit profile
              </button>
            )}
            {onAllocateInventory && isActive && (
              <button type="button" className="secondary-btn" onClick={onAllocateInventory}>
                Allocate inventory
              </button>
            )}
            {onDelete && (
              <button type="button" className="danger-btn outline" onClick={() => onDelete(employee)}>
                <Icon name="trash" />Delete
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="channel-action-btn whatsapp"
              onClick={() => {
                const raw = (employee.whatsapp || employee.phone || '').replace(/\D/g, '');
                if (!raw) {
                  flash('No WhatsApp number on file for this employee.');
                  return;
                }
                let intl = raw;
                if (intl.startsWith('00')) intl = intl.slice(2);
                if (intl.startsWith('0')) intl = '92' + intl.slice(1);
                if (!intl.startsWith('92')) intl = '92' + intl;
                window.open(`https://api.whatsapp.com/send?phone=${intl}`, '_blank');
              }}
            >
              <Icon name="phone" />WhatsApp
            </button>
            <button
              type="button"
              className="channel-action-btn email"
              onClick={() => {
                if (!employee.workingEmail) {
                  flash('No email address on file for this employee.');
                  return;
                }
                window.open(`https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(employee.workingEmail)}`, '_blank');
              }}
            >
              <Icon name="mail" />Email
            </button>
            <button type="button" className="secondary-btn" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const sectionTitle: React.CSSProperties = {
  margin: '0 0 10px', fontSize: '13px', color: '#0f172a', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.05em',
};

/** Active / inactive history with reason and performance (Profile window). */
function StatusHistory({ employeeId }: { employeeId: number }) {
  type H = { id: number; status: string; reason: string; lastWorkingDay: string | null; rating: number | null; notes: string; by: string; at: number };
  const [rows, setRows] = useState<H[] | null>(null);
  useEffect(() => {
    fetch(`/api/employees/status-history?employeeId=${employeeId}`, { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ history?: H[] }>) : { history: [] }))
      .then(d => setRows(d.history || []))
      .catch(() => setRows([]));
  }, [employeeId]);
  if (!rows || rows.length === 0) return null;
  return (
    <div style={{ marginTop: '18px' }}>
      <h4 style={sectionTitle}>6. Status history</h4>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map(h => {
          const inactive = h.status === 'inactive';
          return (
            <div key={h.id} style={{ border: `1px solid ${inactive ? '#fecaca' : '#bbf7d0'}`, background: inactive ? '#fef2f2' : '#f0fdf4', borderRadius: 10, padding: '10px 12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <strong style={{ fontSize: 13, color: inactive ? '#b91c1c' : '#15803d' }}>
                  {inactive ? 'Marked inactive' : 'Marked active'} · {h.reason}
                </strong>
                <small style={{ color: '#64748b' }}>
                  {new Date(h.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' })}
                  {h.by ? ` · ${h.by}` : ''}
                </small>
              </div>
              {inactive && (
                <div style={{ marginTop: 6, fontSize: 12.5, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>
                    {h.lastWorkingDay ? <>Last working day <b>{h.lastWorkingDay}</b> · </> : null}
                    Performance{' '}
                    <span style={{ color: '#f59e0b', letterSpacing: 1 }}>{'★'.repeat(h.rating || 0)}</span>
                    <span style={{ color: '#e2e8f0', letterSpacing: 1 }}>{'★'.repeat(5 - (h.rating || 0))}</span>{' '}
                    <b>{h.rating ? RATING_LABELS[h.rating] : '—'}</b>
                  </span>
                  {h.notes && <span style={{ whiteSpace: 'pre-wrap' }}>{h.notes}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Employees({
  employees,
  setEmployees,
  openModal,
  flash,
  selectedCompany,
  deviceId = '',
}: {
  employees: Employee[];
  setEmployees: (v: Employee[]) => void;
  openModal: (m: Modal) => void;
  flash: (s: string) => void;
  selectedCompany?: string;
  /** Top-bar device filter ('' = all devices). Filtered on the server. */
  deviceId?: string;
}) {
  const [query, setQuery] = useState('');
  const [withoutDeviceCode, setWithoutDeviceCode] = useState<number | null>(null);
  const [status, setStatus] = useState('All');
  const [company, setCompany] = useState(() => {
    if (selectedCompany && selectedCompany !== 'All Companies') return selectedCompany;
    return 'All companies';
  });
  const [department, setDepartment] = useState('All departments');
  const [category, setCategory] = useState('All categories');
  // Sort: Employee ID (GX/0001 first) or joining date.
  const [sortBy, setSortBy] = useState<'id-asc' | 'id-desc' | 'joined-new' | 'joined-old'>('id-asc');
  const [confirm, confirmNode] = useConfirm();
  const [companyOptions, setCompanyOptions] = useState<string[]>([]);
  const [companyList, setCompanyList] = useState<{ id: number; name: string }[]>([]);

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

  /* ---------------- Bulk selection (Mark inactive / active, change company for many at once) ---------------- */
  const rowId = (e: Employee) => Number((e as any).id);
  const [allocateEmployee, setAllocateEmployee] = useState<Employee | null>(null);
  const [assetsRefreshKey, setAssetsRefreshKey] = useState(0);

  const openAllocate = (e: Employee) => {
    if (String(e.status || 'active').toLowerCase() === 'inactive') {
      flash('Cannot allocate inventory to an inactive employee.');
      return;
    }
    if (!Number((e as any).company_id)) {
      flash('This employee has no company set.');
      return;
    }
    setAllocateEmployee(e);
  };
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [bulkCompany, setBulkCompany] = useState('');
  const [bulkBusy, setBulkBusy] = useState('');

  /* ---------------- Employee Portal logins (create + email temporary password) ---------------- */
  type LoginResult = { employeeId: number; name: string; email?: string; status: 'sent' | 'created_not_emailed' | 'skipped'; message: string; tempPassword?: string };
  const [loginResults, setLoginResults] = useState<LoginResult[] | null>(null);
  const sendLogins = async () => {
    const ids = Array.from(picked);
    if (!ids.length) return;
    if (!(await confirm({
      title: `Send portal login to ${ids.length} employee${ids.length === 1 ? '' : 's'}?`,
      message: 'Each gets an email with the link, their email and a temporary password. If someone already has a login, their password is reset and they are signed out.',
      confirmLabel: 'Send logins',
    }))) return;
    setBulkBusy('logins');
    try {
      const res = await apiFetch('/api/employees/send-logins', { method: 'POST', body: JSON.stringify({ employeeIds: ids }) });
      const data = (await res.json().catch(() => ({}))) as { results?: LoginResult[]; error?: string };
      if (!res.ok) { flash(data.error || `Could not send logins (HTTP ${res.status}).`); return; }
      setLoginResults(data.results || []);
      setPicked(new Set());
    } catch {
      flash('Could not reach the server. No logins were sent.');
    } finally {
      setBulkBusy('');
    }
  };

  const reloadEmployees = async () => {
    try {
      const response = await fetch(withDevice('/api/employees', deviceId), { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as { employees: Employee[]; withoutDeviceCode?: number };
      setEmployees(data.employees);
      setWithoutDeviceCode(typeof data.withoutDeviceCode === 'number' ? data.withoutDeviceCode : null);
    } catch {
      /* the 60-second refresh will try again */
    }
  };

  const runBulk = async (
    action: 'deactivate' | 'activate' | 'set_company',
    ids: number[],
    companyId?: number,
    inactivation?: Inactivation,
    keepAssets?: boolean,
  ) => {
    if (!ids.length) return false;
    setBulkBusy(action);
    try {
      const res = await fetch('/api/employees/bulk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, ids, companyId, inactivation, keepAssets: keepAssets === true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: string; error?: string; code?: string;
        held?: { assetCode: string; name: string; employeeName?: string }[];
      };
      if (!res.ok) {
        if (action === 'deactivate' && data.code === 'HELD_ASSETS' && Array.isArray(data.held) && !keepAssets) {
          const list = data.held.map(h => `${h.assetCode} (${h.name})${h.employeeName ? ` — ${h.employeeName}` : ''}`).join('\n');
          const keep = window.confirm(
            `${data.error}\n\nHeld:\n${list}\n\nOK = keep pending and mark inactive anyway.\nCancel = return them on Inventory first.`,
          );
          if (keep) return runBulk(action, ids, companyId, inactivation, true);
        }
        flash(res.status === 401 ? 'Your session has expired. Please log in again.' : data.error || `Could not update employees (HTTP ${res.status}).`);
        return false;
      }
      flash(data.message || 'Employees updated.');
      await reloadEmployees();
      return true;
    } catch {
      flash('Could not reach the server. Nothing was changed.');
      return false;
    } finally {
      setBulkBusy('');
    }
  };

  // Marking inactive asks for the reason and performance first (InactivationModal).
  const [inactivating, setInactivating] = useState<number[] | null>(null);
  const bulkStatus = async (action: 'deactivate' | 'activate') => {
    const ids = Array.from(picked);
    if (action === 'deactivate') {
      const activeIds = ids.filter(id => (employees.find(e => rowId(e) === id)?.status || 'active').toLowerCase() !== 'inactive');
      if (!activeIds.length) { flash('The selected employees are already inactive.'); return; }
      setInactivating(activeIds);
      return;
    }
    if (!(await confirm({ title: `Mark ${ids.length} employee${ids.length === 1 ? '' : 's'} active?`, confirmLabel: 'Mark active' }))) return;
    if (await runBulk(action, ids)) setPicked(new Set());
  };

  const bulkMoveCompany = async () => {
    const ids = Array.from(picked);
    const target = companyList.find(c => String(c.id) === bulkCompany);
    if (!target) { flash('Choose the company first.'); return; }
    if (!(await confirm({ title: `Move ${ids.length} employee${ids.length === 1 ? '' : 's'} to ${target.name}?`, confirmLabel: 'Move' }))) return;
    if (await runBulk('set_company', ids, target.id)) {
      setPicked(new Set());
      setBulkCompany('');
    }
  };

  const [selectedEmployee, setSelectedEmployee] = useState<Employee | null>(null);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);

  useEffect(() => {
    if (selectedCompany && selectedCompany !== 'All Companies') {
      setCompany(selectedCompany);
    } else {
      setCompany('All companies');
    }
  }, [selectedCompany]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch(withDevice('/api/employees', deviceId), { cache: 'no-store' });
        if (!response.ok) throw new Error('Unable to load employees');
        const data = (await response.json()) as { employees: Employee[]; withoutDeviceCode?: number };
        if (active) {
          setEmployees(data.employees);
          setWithoutDeviceCode(typeof data.withoutDeviceCode === 'number' ? data.withoutDeviceCode : null);
        }
      } catch (err) {
        console.error('[employees load]', err);
        if (active) flash('Real employee records could not be refreshed');
      }
    };
    load();
    const timer = window.setInterval(load, 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [setEmployees, flash, deviceId]);

  // The employee list is shared with other pages (Designations, Register employee).
  // When leaving this page with a device filter on, put the full list back so those pages are not affected.
  useEffect(() => {
    return () => {
      fetch('/api/employees', { cache: 'no-store' })
        .then(res => (res.ok ? (res.json() as Promise<{ employees: Employee[] }>) : null))
        .then(data => {
          if (data && Array.isArray(data.employees)) setEmployees(data.employees);
        })
        .catch(() => {});
    };
  }, [setEmployees]);

  const filtered = useMemo(() => {
    return employees.filter(e => {
      const matchStatus = status === 'All' || (e.status || '').toLowerCase() === status.toLowerCase();
      const matchCompany = company === 'All companies' || e.company === company;
      const matchDept = department === 'All departments' || e.department === department;
      const matchCategory = category === 'All categories' || e.category === category;
      const searchTarget = [
        e.name, empIdOf(e), e.fatherName, e.cnic, e.workingEmail, e.phone, e.designation, e.department, e.company,
      ].join(' ').toLowerCase();
      const matchSearch = !query || searchTarget.includes(query.toLowerCase());
      return matchStatus && matchCompany && matchDept && matchCategory && matchSearch;
    }).sort((a, b) => {
      if (sortBy === 'id-asc') return compareStaffId(empIdOf(a), empIdOf(b));
      if (sortBy === 'id-desc') return -compareStaffId(empIdOf(a), empIdOf(b)) || 0;
      const ja = String(a.joined || ''), jb = String(b.joined || '');
      if (!ja && !jb) return 0;
      if (!ja) return 1;
      if (!jb) return -1;
      return sortBy === 'joined-new' ? jb.localeCompare(ja) : ja.localeCompare(jb);
    });
  }, [employees, query, status, company, department, category, sortBy]);

  // Status change from the Profile window.
  const setStatusFromProfile = async (emp: Employee, active: boolean) => {
    const isActive = String(emp.status || 'active').toLowerCase() !== 'inactive';
    if (active === isActive) return;
    if (!active) { setInactivating([rowId(emp)]); return; }
    if (!(await confirm({ title: `Mark ${emp.name} active?`, message: 'Their portal login is turned back on.', confirmLabel: 'Mark active' }))) return;
    if (await runBulk('activate', [rowId(emp)])) {
      setSelectedEmployee(cur => (cur && rowId(cur) === rowId(emp) ? ({ ...cur, status: 'active' } as unknown as Employee) : cur));
    }
  };

  // Single employee (profile window): now really saved on the server, same as the bulk buttons.
  const toggleStatus = async (emp: Employee) => {
    const isActive = (emp.status || '').toLowerCase() === 'active';
    return runBulk(isActive ? 'deactivate' : 'activate', [rowId(emp)]);
  };

  const activeCount = employees.filter(e => (e.status || '').toLowerCase() === 'active').length;
  const whatsappVerifiedCount = employees.filter(e => e.whatsappVerified === 'Verified').length;
  const eduVerifiedCount = employees.filter(e => e.educationVerified === 'Verified').length;

  const handleDeleteEmployee = async (emp: Employee) => {
    const code = empIdOf(emp);
    if (!(await confirm({
      title: 'Delete employee permanently?',
      message: `${emp.name}${code ? ` (${code})` : ''} and all their HRM records will be deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    }))) {
      return;
    }

    try {
      const targetId = emp.dbId || emp.id;
      const res = await fetch(`/api/employees?id=${targetId}&code=${encodeURIComponent(code)}`, { method: 'DELETE' });
      let data: { message?: string; error?: string } = {};
      try { data = (await res.json()) as { message?: string; error?: string }; } catch { /* empty body */ }
      if (res.ok) {
        setEmployees(employees.filter(e => e.id !== emp.id));
        if (selectedEmployee?.id === emp.id) {
          setSelectedEmployee(null);
        }
        flash(`Employee "${emp.name}" deleted permanently.`);
      } else {
        flash(data.error || 'Unable to delete employee record.');
      }
    } catch {
      flash('Could not reach the server. The employee was not deleted.');
    }
  };

  const handleExportDirectory = () => {
    if (filtered.length === 0) {
      flash('No employees to export for the current filter.');
      return;
    }

    const headers = [
      'Employee ID', 'Full Name', 'Status', 'Company', 'Designation', 'Department', 'Category',
      'Father Name', 'CNIC', 'Date of Birth', 'Marital Status', 'Address',
      'Email', 'Phone', 'WhatsApp', 'WhatsApp Verified',
      'Highest Degree', 'Education Verified', 'NADRA Verified', 'Joining Date',
      'Emergency Contact Name', 'Emergency Relation', 'Emergency Phone',
    ];

    const rowsHtml = filtered
      .map((e, i) => {
        const bg = i % 2 === 0 ? '#F3F1F8' : '#FFFFFF';
        const statusColor = (e.status || '').toLowerCase() === 'active' ? '#15803D' : '#B91C1C';
        const cells = [
          empIdOf(e), e.name, e.status, e.company, e.designation, e.department, e.category,
          e.fatherName, e.cnic, e.dob, e.maritalStatus, e.address,
          e.workingEmail, e.phone, e.whatsapp, e.whatsappVerified,
          e.highestDegree, e.educationVerified, e.nadraVerified ? 'Yes' : 'No', e.joined,
          e.emergencyContact.name, e.emergencyContact.relation, e.emergencyContact.phone,
        ];
        return `<tr style="background:${bg}">` +
          cells
            .map((v, idx) =>
              idx === 2
                ? `<td style="border:1px solid #E5E7EB;padding:6px 10px;color:${statusColor};font-weight:bold;">${v}</td>`
                : `<td style="border:1px solid #E5E7EB;padding:6px 10px;">${v ?? ''}</td>`
            )
            .join('') +
          `</tr>`;
      })
      .join('');

    const headerHtml = headers
      .map(h => `<th style="background:#382665;color:#FFFFFF;font-weight:bold;padding:8px 10px;border:1px solid #382665;text-align:left;">${h}</th>`)
      .join('');

    const html = `
      <html xmlns:x="urn:schemas-microsoft-com:office:excel">
      <head>
        <!--[if gte mso 9]>
        <xml>
          <x:ExcelWorkbook>
            <x:ExcelWorksheets>
              <x:ExcelWorksheet>
                <x:Name>Employees</x:Name>
                <x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
              </x:ExcelWorksheet>
            </x:ExcelWorksheets>
          </x:ExcelWorkbook>
        </xml>
        <![endif]-->
        <meta charset="UTF-8">
      </head>
      <body>
        <table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:12px;">
          <thead><tr>${headerHtml}</tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </body>
      </html>`;

    const blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const companyLabel = company === 'All companies' ? 'All_Companies' : company.replace(/\s+/g, '_');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `Employee_Directory_${companyLabel}_${dateStamp}.xls`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    flash(`Exported ${filtered.length} employee${filtered.length === 1 ? '' : 's'}.`);
  };

  return (
    <>
      <PageHeader
        eyebrow="PEOPLE DIRECTORY"
        title="Employees"
        desc="Manage employee profiles, verification statuses, biometric sync, and personnel records."
      >
        <button
          type="button"
          className="secondary-btn"
          onClick={handleExportDirectory}
        >
          <Icon name="download" />Export
        </button>
        <button
          type="button"
          className="primary-btn"
          onClick={() => openModal('employee')}
        >
          <Icon name="plus" />Register employee
        </button>
      </PageHeader>

      <div className="summary-strip">
        <Summary
          label="Total workforce"
          value={String(employees.length)}
          note={`Across ${companyOptions.length} compan${companyOptions.length === 1 ? 'y' : 'ies'}`}
        />
        <Summary
          label="Active employees"
          value={String(activeCount)}
          note={`${Math.round((activeCount / Math.max(1, employees.length)) * 100)}% of workforce`}
          good
        />
        <Summary
          label="WhatsApp authentic"
          value={String(whatsappVerifiedCount)}
          note={`${whatsappVerifiedCount} verified authentic`}
          good
        />
        <Summary
          label="Education verified"
          value={String(eduVerifiedCount)}
          note="NADRA & degree on file"
        />
      </div>

      {deviceId && (
        <div className="device-alert" style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', marginBottom: 16 }}>
          <strong>Device filter on</strong>
          <span>
            Showing only employees whose biometric code belongs to the selected device.
            {withoutDeviceCode ? ` ${withoutDeviceCode} employee${withoutDeviceCode === 1 ? ' has' : 's have'} no device code and ${withoutDeviceCode === 1 ? 'is' : 'are'} hidden — choose "All devices" to see them.` : ''}
          </span>
        </div>
      )}

      <section className="panel table-panel">
        <div className="table-toolbar" style={{ flexWrap: 'wrap', gap: '8px' }}>
          <div className="inline-search" style={{ minWidth: '280px' }}>
            <Icon name="search" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search by name, employee ID, CNIC, or email..."
            />
          </div>
          <select value={company} onChange={e => setCompany(e.target.value)}>
            <option>All companies</option>
            {companyOptions.map(name => {
              return (
                <option key={name} value={name}>
                  {name}
                </option>
              );
            })}
          </select>
          <select value={department} onChange={e => setDepartment(e.target.value)}>
            <option>All departments</option>
            {Array.from(new Set(employees.map(e => e.department).filter(Boolean))).sort().map(d => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select value={category} onChange={e => setCategory(e.target.value)}>
            <option>All categories</option>
            <option>Permanent</option>
            <option>Probation</option>
            <option>Contractual</option>
            <option>Internee</option>
            <option>Not configured</option>
          </select>
          <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
            <option value="All">All statuses</option>
            <option>Active</option>
            <option>Inactive</option>
          </select>
          <select value={sortBy} onChange={e => setSortBy(e.target.value as typeof sortBy)} aria-label="Sort">
            <option value="id-asc">Sort: Employee ID (first → last)</option>
            <option value="id-desc">Sort: Employee ID (last → first)</option>
            <option value="joined-new">Sort: Joining date (newest)</option>
            <option value="joined-old">Sort: Joining date (oldest)</option>
          </select>
        </div>

        {picked.size > 0 && (
          <div
            role="region"
            aria-label="Bulk actions"
            style={{
              display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 17px',
              background: '#f4f1fa', borderBottom: '1px solid #e6e0f3',
            }}
          >
            <strong style={{ fontSize: 13, color: '#382665', marginRight: 4 }}>
              {picked.size} selected
              {(() => {
                const hidden = Array.from(picked).filter(id => !filtered.some(e => rowId(e) === id)).length;
                return hidden ? <span style={{ fontWeight: 500, color: '#64748b' }}> ({hidden} hidden by filters)</span> : null;
              })()}
            </strong>
            <button type="button" className="danger-btn outline btn-sm" disabled={bulkBusy !== ''} onClick={() => bulkStatus('deactivate')}>
              {bulkBusy === 'deactivate' ? 'Saving…' : 'Mark inactive'}
            </button>
            <button type="button" className="secondary-btn btn-sm" disabled={bulkBusy !== ''} onClick={() => bulkStatus('activate')}>
              {bulkBusy === 'activate' ? 'Saving…' : 'Mark active'}
            </button>
            <button type="button" className="secondary-btn btn-sm" disabled={bulkBusy !== ''} onClick={sendLogins}>
              <Icon name="send" />{bulkBusy === 'logins' ? 'Sending…' : 'Send portal login'}
            </button>
            <span style={{ width: 1, height: 24, background: '#d6dbe3', margin: '0 4px' }} />
            <select value={bulkCompany} disabled={bulkBusy !== ''} onChange={e => setBulkCompany(e.target.value)} aria-label="Move to company">
              <option value="">Change company to…</option>
              {companyList.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
            </select>
            <button type="button" className="primary-btn btn-sm" disabled={bulkBusy !== '' || !bulkCompany} onClick={bulkMoveCompany}>
              {bulkBusy === 'set_company' ? 'Saving…' : 'Apply company'}
            </button>
            <button type="button" className="link-button" style={{ marginLeft: 'auto', fontSize: 12 }} disabled={bulkBusy !== ''}
              onClick={() => setPicked(new Set())}>
              Clear selection
            </button>
          </div>
        )}

        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th style={{ width: 36 }}>
                  <input
                    type="checkbox"
                    aria-label="Select all shown employees"
                    checked={filtered.length > 0 && filtered.every(e => picked.has(rowId(e)))}
                    ref={el => {
                      if (el) {
                        const some = filtered.some(e => picked.has(rowId(e)));
                        const all = filtered.length > 0 && filtered.every(e => picked.has(rowId(e)));
                        el.indeterminate = some && !all;
                      }
                    }}
                    onChange={ev => {
                      const next = new Set(picked);
                      if (ev.target.checked) filtered.forEach(e => next.add(rowId(e)));
                      else filtered.forEach(e => next.delete(rowId(e)));
                      setPicked(next);
                    }}
                  />
                </th>
                <th style={{ width: '27%' }}>Employee</th>
                <th style={{ width: '23%' }}>Designation & Company</th>
                <th style={{ width: '17%' }}>WhatsApp / Phone</th>
                <th style={{ width: '13%' }}>Documents & Edu</th>
                <th style={{ width: '7%' }}>Status</th>
                <th style={{ width: 56, textAlign: 'right' }} aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {filtered.map(e => {
                const badge = getCompanyBadge((e as any).company_name || e.company);
                const isPicked = picked.has(rowId(e));
                const code = empIdOf(e);
                return (
                  <tr key={e.id} className="clickable-row" style={isPicked ? { background: '#f4f1fa' } : undefined}
                    onClick={() => setSelectedEmployee(e)}>
                    <td onClick={ev => ev.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Select ${(e as any).full_name || e.name}`}
                        checked={isPicked}
                        onChange={() => {
                          const next = new Set(picked);
                          if (next.has(rowId(e))) next.delete(rowId(e)); else next.add(rowId(e));
                          setPicked(next);
                        }}
                      />
                    </td>
                    <td>
                      <div className="person-cell" style={{ gap: '12px' }}>
                        <EmployeeAvatar photoUrl={e.photoUrl} initials={e.initials} tone={e.tone} size={38} />
                        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontSize: '13px', color: '#0f172a' }}>{(e as any).full_name || e.name || '—'}</strong>
                            {code && (
                              <span
                                title="Employee ID"
                                style={{
                                  fontSize: '10px',
                                  color: '#64748b',
                                  background: '#f1f5f9',
                                  padding: '1px 5px',
                                  borderRadius: '4px',
                                  fontWeight: 600,
                                }}
                              >
                                {code}
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '11px', color: '#2563eb', marginTop: '2px' }}>
                            {e.workingEmail}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        {(e.designation || e.department) && (
                          <strong style={{ fontSize: '13px', color: '#1e293b' }}>{e.designation || e.department}</strong>
                        )}
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 700,
                              padding: '1.5px 7px',
                              borderRadius: '4px',
                              border: `1px solid ${badge.borderColor}`,
                              background: badge.background,
                              color: badge.color,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {(e as any).company_name || e.company || 'Not configured'}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <span style={{ fontSize: '12px', color: '#1e293b', fontWeight: 600 }}>
                          {e.whatsapp || e.phone}
                        </span>
                        <div>
                          <StatusBadge
                            status={e.whatsappVerified === 'Verified' ? 'verified' : e.whatsappVerified === 'Pending' ? 'pending' : 'unverified'}
                          />
                        </div>
                      </div>
                    </td>

                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <StatusBadge status={e.educationVerified === 'Verified' ? 'verified' : 'pending'} />
                          <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>
                            {Number((e as any).doc_count ?? 0)} Docs
                          </span>
                        </div>
                      </div>
                    </td>

                    <td>
                      <StatusBadge status={String(e.status)} />
                    </td>

                    <td style={{ textAlign: 'right' }} onClick={ev => ev.stopPropagation()}>
                      <RowMenu
                        label={`Actions for ${e.name}`}
                        items={[
                          { label: 'View profile', icon: 'user', onClick: () => setSelectedEmployee(e) },
                          { label: 'Edit', icon: 'edit', onClick: () => setEditingEmployee(e) },
                          {
                            label: 'Allocate inventory',
                            icon: 'plus',
                            onClick: () => openAllocate(e),
                            disabled: String(e.status || 'active').toLowerCase() === 'inactive',
                          },
                          { label: 'Delete', icon: 'trash', danger: true, onClick: () => handleDeleteEmployee(e) },
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="table-footer">
          <span>
            Showing {filtered.length} of {employees.length} employees
          </span>

        </div>
      </section>

      {selectedEmployee && (
        <EmployeeProfileModal
          employee={selectedEmployee}
          onClose={() => setSelectedEmployee(null)}
          flash={flash}
          onToggleStatus={async () => {
            const wasActive = (selectedEmployee.status || '').toLowerCase() === 'active';
            if (await toggleStatus(selectedEmployee)) {
              setSelectedEmployee({ ...selectedEmployee, status: (wasActive ? 'inactive' : 'active') as unknown as Employee['status'] });
            }
          }}
          onDelete={handleDeleteEmployee}
          onSetStatus={active => setStatusFromProfile(selectedEmployee, active)}
          statusBusy={bulkBusy !== ''}
          onStaffIdSaved={staffId => {
            setSelectedEmployee({ ...selectedEmployee, staffId } as Employee);
            reloadEmployees();
          }}
          onEdit={(emp) => {
            setSelectedEmployee(null);
            setEditingEmployee(emp);
          }}
          onAllocateInventory={() => openAllocate(selectedEmployee)}
          assetsRefreshKey={assetsRefreshKey}
        />
      )}

      {allocateEmployee && (
        <AllocateInventoryModal
          employee={{
            id: rowId(allocateEmployee),
            name: allocateEmployee.name || (allocateEmployee as any).full_name || 'Employee',
            companyId: Number((allocateEmployee as any).company_id),
            company: allocateEmployee.company || (allocateEmployee as any).company_name || '',
            status: String(allocateEmployee.status || 'active'),
          }}
          onClose={() => setAllocateEmployee(null)}
          onDone={(n, emailWarning) => {
            flash(emailWarning || `${n} item${n === 1 ? '' : 's'} allocated`);
            setAllocateEmployee(null);
            setAssetsRefreshKey(k => k + 1);
            window.dispatchEvent(new Event('hrm:inventory-changed'));
          }}
        />
      )}

      {loginResults && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.currentTarget === e.target) setLoginResults(null); }}>
          <div className="modal" style={{ maxWidth: 640, width: '100%' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">EMPLOYEE PORTAL LOGINS</p>
                <h2>
                  {loginResults.filter(r => r.status === 'sent').length} emailed
                  {loginResults.some(r => r.status === 'created_not_emailed') ? ` · ${loginResults.filter(r => r.status === 'created_not_emailed').length} not emailed` : ''}
                  {loginResults.some(r => r.status === 'skipped') ? ` · ${loginResults.filter(r => r.status === 'skipped').length} skipped` : ''}
                </h2>
              </div>
              <button type="button" className="modal-close-btn" aria-label="Close" onClick={() => setLoginResults(null)}>×</button>
            </div>
            <div className="modal-body" style={{ maxHeight: '60vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {loginResults.map(r => (
                <div key={r.employeeId} style={{
                  border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px',
                  background: r.status === 'sent' ? '#f0fdf4' : r.status === 'skipped' ? '#fef2f2' : '#fffbeb',
                }}>
                  <strong style={{ fontSize: 13 }}>{r.name || `Employee #${r.employeeId}`}</strong>
                  {r.email && <span style={{ fontSize: 12, color: '#475569' }}> · {r.email}</span>}
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>{r.message}</div>
                  {r.tempPassword && (
                    <div style={{ marginTop: 6, fontSize: 12 }}>
                      Temporary password: <code style={{ fontSize: 13, fontWeight: 700, background: '#fff', padding: '2px 6px', borderRadius: 4 }}>{r.tempPassword}</code>
                      <button type="button" className="link-button" style={{ marginLeft: 8, fontSize: 12 }}
                        onClick={() => { navigator.clipboard?.writeText(`Link: ${window.location.origin}\nEmail: ${r.email}\nTemporary password: ${r.tempPassword}`); flash('Login details copied.'); }}>
                        Copy login details
                      </button>
                    </div>
                  )}
                </div>
              ))}
              {loginResults.some(r => r.tempPassword) && (
                <p style={{ margin: 0, fontSize: 12, color: '#b45309' }}>
                  Temporary passwords are shown only now. Copy them before closing. Each person must set their own password at first sign-in.
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="primary-btn" onClick={() => setLoginResults(null)}>Done</button>
            </div>
          </div>
        </div>
      )}

      {inactivating && (
        <InactivationModal
          names={inactivating.map(id => employees.find(e => rowId(e) === id)?.name || `#${id}`)}
          busy={bulkBusy === 'deactivate'}
          onCancel={() => setInactivating(null)}
          onConfirm={async info => {
            if (await runBulk('deactivate', inactivating, undefined, info)) {
              const ids = new Set(inactivating);
              setSelectedEmployee(cur => (cur && ids.has(rowId(cur)) ? ({ ...cur, status: 'inactive' } as unknown as Employee) : cur));
              setInactivating(null);
              setPicked(new Set());
            }
          }}
        />
      )}

      {confirmNode}

      {editingEmployee && (
        <EmployeeEditModal
          employee={editingEmployee}
          onClose={() => { setEditingEmployee(null); reloadEmployees(); }}
          onSaved={() => {
            setEditingEmployee(null);
            reloadEmployees();
            flash('Employee updated');
          }}
        />
      )}
    </>
  );
}
