'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Employee } from '@/app/types/hrm';
import { EmployeeAvatar } from '@/app/components/common/PhotoPicker';
import { EmployeeDocuments } from './EmployeeDocuments';
import { EmployeeAssets } from '@/app/components/inventory/EmployeeAssets';
import { RATING_LABELS } from '@/app/lib/employees/inactivation';
import { Icon, StatusBadge, Tabs } from '@/app/components/common/ui-kit';
import { downloadEmployeeCV, empIdOf } from './employeeCvPdf';

type ProfileTab = 'personal' | 'contact' | 'employment' | 'payroll' | 'documents' | 'assets' | 'activity';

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
  hasInventory = true,
  hasPerformance = true,
  hasDocuments = true,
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
  hasInventory?: boolean;
  hasPerformance?: boolean;
  hasDocuments?: boolean;
}) {
  const empCode = empIdOf(employee);
  const isActive = String(employee.status || 'active').toLowerCase() !== 'inactive';
  const [tab, setTab] = useState<ProfileTab>('personal');

  const navTabs = useMemo(() => {
    const items: { key: ProfileTab; label: string }[] = [
      { key: 'personal', label: 'Personal' },
      { key: 'contact', label: 'Contact' },
      { key: 'employment', label: 'Employment' },
      { key: 'payroll', label: 'Payroll' },
    ];
    if (hasDocuments) items.push({ key: 'documents', label: 'Documents' });
    if (hasInventory) items.push({ key: 'assets', label: 'Assets' });
    items.push({ key: 'activity', label: hasPerformance ? 'History & Performance' : 'Status History' });
    return items;
  }, [hasDocuments, hasInventory, hasPerformance]);

  const eAny = employee as unknown as Record<string, string | null | undefined>;
  const fullName = eAny.full_name || employee.name || '—';
  const companyName = eAny.company_name || employee.company || '—';
  const designationName = eAny.designation_name || employee.designation || '—';

  return (
    <div
      className="modal-backdrop"
      onMouseDown={e => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <div className="modal" style={{ maxWidth: '880px', borderRadius: 14, overflow: 'hidden' }}>
        <div className="modal-header" style={{ background: 'linear-gradient(to right, #ffffff, #f8fafc)', padding: '18px 24px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
            <EmployeeAvatar photoUrl={employee.photoUrl} initials={employee.initials} tone={employee.tone} size={48} />
            <div style={{ minWidth: 0 }}>
              <p className="eyebrow" style={{ margin: 0 }}>EMPLOYEE PROFILE</p>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: 2 }}>
                <h2 style={{ margin: 0, fontSize: '18px', color: '#0f172a' }}>{fullName}</h2>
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
                {empCode && (
                  <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#f1f5f9', color: '#475569' }}>
                    {empCode}
                  </span>
                )}
              </div>
              <p style={{ margin: '4px 0 0', color: '#64748b', fontSize: '12px' }}>
                {designationName}{employee.department ? ` · ${employee.department}` : ''} ({companyName})
              </p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
            <button
              type="button"
              className="secondary-btn btn-sm"
              onClick={() => {
                downloadEmployeeCV(employee);
                flash(`Profile exported for ${employee.name}${empCode ? ` (${empCode})` : ''}`);
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Icon name="download" size={14} />Download profile
            </button>
            <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>
              ×
            </button>
          </div>
        </div>

        <Tabs tabs={navTabs} value={tab} onChange={setTab} />

        <div className="modal-body" style={{ minHeight: 360, padding: '20px 24px', background: '#ffffff' }}>
          {tab === 'personal' && (
            <div className="profile-dossier-card" style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px', background: '#fcfdff' }}>
              <SectionBanner icon="user" title="Personal Information" desc="Identity, demographics, and residential addresses." />
              <div className="dossier-fields-grid" style={{ marginTop: 14 }}>
                <DossierField label="Father / Guardian" value={employee.fatherName} />
                <DossierField label="CNIC / NADRA ID" value={employee.cnic} mono />
                <DossierField label="Date of Birth" value={employee.dob} />
                <DossierField label="Marital Status" value={employee.maritalStatus} />
                <DossierField label="Gender" value={eAny.gender} />
                <DossierField label="Nationality" value={eAny.nationality} />
                <DossierField label="Blood Group" value={eAny.bloodGroup || eAny.blood_group} />
                <DossierField label="Current Address" value={employee.address} full />
                <DossierField label="Permanent Address" value={eAny.permanentAddress || eAny.permanent_address} full />
              </div>
            </div>
          )}

          {tab === 'contact' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
              <div className="profile-dossier-card" style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px', background: '#fcfdff' }}>
                <SectionBanner icon="mail" title="Contact & Communication" desc="Primary work email, phone, and messaging channels." />
                <div className="dossier-fields-grid" style={{ marginTop: 14 }}>
                  <DossierField label="Email Address" value={employee.workingEmail} full accent />
                  <DossierField label="Mobile Number" value={employee.phone} />
                  <div className="dossier-field">
                    <span className="dossier-label">WhatsApp Number</span>
                    <span className="dossier-val" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {employee.whatsapp || '—'}
                      {employee.whatsappVerified === 'Verified' && <StatusBadge status="verified" />}
                    </span>
                  </div>
                  <DossierField label="Microsoft Teams ID" value={employee.teamsId} full />
                </div>
              </div>

              <div className="profile-dossier-card" style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px', background: '#fcfdff' }}>
                <SectionBanner icon="phone" title="Emergency Contact" desc="Person to notify in case of an urgent situation." />
                <div className="dossier-fields-grid" style={{ marginTop: 14 }}>
                  <DossierField label="Contact Person" value={eAny.emergency_name || employee.emergencyContact?.name} />
                  <DossierField label="Relationship" value={eAny.emergency_relation || employee.emergencyContact?.relation} />
                  <DossierField label="Emergency Phone" value={eAny.emergency_phone || employee.emergencyContact?.phone} />
                  <DossierField
                    label="Emergency WhatsApp"
                    value={eAny.emergency_whatsapp || employee.emergencyContact?.whatsapp || eAny.emergency_phone || employee.emergencyContact?.phone}
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'employment' && (
            <div className="profile-dossier-card" style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px', background: '#fcfdff' }}>
              <SectionBanner icon="building" title="Employment & Education" desc="Organization assignment, shift schedule, and qualification." />
              <div className="dossier-fields-grid" style={{ marginTop: 14 }}>
                <DossierField label="Employee ID" value={empCode || 'Not set'} muted={!empCode} />
                <DossierField label="Company / Organization" value={companyName} />
                <DossierField label="Department" value={employee.department} />
                <DossierField label="Branch" value={eAny.branch} />
                <DossierField label="Designation" value={designationName} />
                <DossierField label="Category" value={employee.category} />
                <DossierField label="Joining Date" value={employee.joined} />
                {employee.category === 'Probation' && (
                  <>
                    <DossierField label="Probation End Date" value={eAny.probationEndDate || eAny.probation_end_date} />
                    <DossierField label="Confirmation Date" value={eAny.confirmationDate || eAny.confirmation_date} />
                  </>
                )}
                <DossierField
                  label="Assigned Shift"
                  value={(eAny.shiftStart || eAny.shift_start) && (eAny.shiftEnd || eAny.shift_end)
                    ? `${eAny.shiftStart || eAny.shift_start} – ${eAny.shiftEnd || eAny.shift_end}`
                    : 'Company Default'}
                />
                <DossierField label="Highest Degree" value={employee.highestDegree} />
              </div>
            </div>
          )}

          {tab === 'payroll' && (
            <div className="profile-dossier-card" style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px', background: '#fcfdff' }}>
              <SectionBanner icon="card" title="Payroll & Bank Details" desc="Bank account information used for salary disbursement." />
              <div className="dossier-fields-grid" style={{ marginTop: 14 }}>
                <DossierField label="Bank Name" value={eAny.bankName || eAny.bank_name} />
                <DossierField label="Account Holder Name" value={eAny.bankAccountTitle || eAny.bank_account_title} />
                <DossierField label="Account Number / IBAN" value={eAny.bankAccountNumber || eAny.bank_account_number} mono />
                <DossierField label="Branch Name / Code" value={eAny.bankBranch || eAny.bank_branch} />
              </div>
            </div>
          )}

          {hasDocuments && tab === 'documents' && (
            <div className="profile-dossier-card" style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px', background: '#fcfdff' }}>
              <SectionBanner icon="file" title="Documents" desc="Uploaded and verified employee files." />
              <div style={{ marginTop: 12 }}>
                <EmployeeDocuments employeeId={Number(eAny.id)} />
              </div>
            </div>
          )}

          {hasInventory && tab === 'assets' && (
            <div className="profile-dossier-card" style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: '18px 20px', background: '#fcfdff' }}>
              <SectionBanner icon="device" title="Assigned Assets" desc="Company equipment currently allocated to this employee." />
              <div style={{ marginTop: 12 }}>
                <EmployeeAssets
                  employeeId={Number(eAny.id)}
                  editable
                  refreshKey={assetsRefreshKey}
                  flash={flash}
                  onChanged={() => {
                    window.dispatchEvent(new Event('hrm:inventory-changed'));
                  }}
                />
              </div>
            </div>
          )}

          {tab === 'activity' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <StatusHistory employeeId={Number(eAny.id)} />
              {hasPerformance && <PerformanceSummary employeeId={Number(eAny.id)} />}
            </div>
          )}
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

/** Recent evaluations & KPI attainment inside the Employee Profile dossier. */
function PerformanceSummary({ employeeId }: { employeeId: number }) {
  type PerfSnap = {
    summary: { totalKpis: number; kpiScore: number | null; totalReviews: number; latestRating: number | null; avgRating: number | null; feedbackCount: number };
    reviews: { id: number; periodLabel: string; reviewType: string; reviewDate: string; overallRating: number | null; status: string }[];
  };
  const [snap, setSnap] = useState<PerfSnap | null>(null);
  useEffect(() => {
    if (!employeeId) return;
    fetch(`/api/performance/history?employeeId=${employeeId}`, { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<PerfSnap>) : null))
      .then(d => { if (d?.summary) setSnap(d); })
      .catch(() => {});
  }, [employeeId]);

  if (!snap || (snap.summary.totalReviews === 0 && snap.summary.totalKpis === 0 && snap.summary.feedbackCount === 0)) {
    return null;
  }

  return (
    <div style={{ marginTop: '18px' }}>
      <h4 style={sectionTitle}>7. Performance history</h4>
      <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '12px 14px', background: '#f8fafc', display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12.5, color: '#334155' }}>
          <span>Avg rating: <b>{snap.summary.avgRating ? `${snap.summary.avgRating} / 5` : '—'}</b></span>
          <span>Latest: <b>{snap.summary.latestRating ? RATING_LABELS[snap.summary.latestRating] : '—'}</b></span>
          <span>KPI score: <b>{snap.summary.kpiScore != null ? `${snap.summary.kpiScore}%` : '—'}</b> ({snap.summary.totalKpis} KPIs)</span>
          <span>Evaluations: <b>{snap.summary.totalReviews}</b></span>
          <span>Feedback notes: <b>{snap.summary.feedbackCount}</b></span>
        </div>
        {snap.reviews.slice(0, 3).map(r => (
          <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 10px' }}>
            <span><b>{r.periodLabel}</b> ({r.reviewType}) · {r.reviewDate}</span>
            <span>
              <span style={{ color: '#f59e0b' }}>{'★'.repeat(r.overallRating || 0)}</span>
              <span style={{ color: '#e2e8f0' }}>{'★'.repeat(5 - (r.overallRating || 0))}</span>
              {' '}<b>{r.overallRating ? RATING_LABELS[r.overallRating] : r.status}</b>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SectionBanner({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 12, borderBottom: '1px solid #e2e8f0' }}>
      <span
        style={{
          width: 32,
          height: 32,
          borderRadius: 8,
          background: '#eef2ff',
          color: '#382665',
          display: 'grid',
          placeItems: 'center',
          flexShrink: 0,
        }}
      >
        <Icon name={icon} size={15} />
      </span>
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>{title}</div>
        <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 1 }}>{desc}</div>
      </div>
    </div>
  );
}

function DossierField({
  label,
  value,
  full = false,
  mono = false,
  accent = false,
  muted = false,
}: {
  label: string;
  value?: string | null;
  full?: boolean;
  mono?: boolean;
  accent?: boolean;
  muted?: boolean;
}) {
  const display = value && String(value).trim() ? String(value) : '—';
  return (
    <div className={`dossier-field${full ? ' full-width' : ''}`}>
      <span className="dossier-label">{label}</span>
      <span
        className={`dossier-val${accent ? ' email-val' : ''}`}
        style={{
          fontFamily: mono && display !== '—' ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : undefined,
          color: muted || display === '—' ? '#94a3b8' : undefined,
          wordBreak: 'break-word',
        }}
      >
        {display}
      </span>
    </div>
  );
}
