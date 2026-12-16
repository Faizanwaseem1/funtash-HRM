'use client';

import { useEffect, useState } from 'react';
import type { Employee } from '@/app/types/hrm';
import { EmployeeAvatar } from '@/app/components/common/PhotoPicker';
import { EmployeeDocuments } from './EmployeeDocuments';
import { EmployeeAssets } from '@/app/components/inventory/EmployeeAssets';
import { RATING_LABELS } from '@/app/lib/employees/inactivation';
import { Icon, StatusBadge } from '@/app/components/common/ui-kit';
import { downloadEmployeeCV, empIdOf, openDocument } from './employeeCvPdf';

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
                <div className="dossier-field">
                  <span className="dossier-label">Gender</span>
                  <span className="dossier-val">{(employee as any).gender || '—'}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Nationality</span>
                  <span className="dossier-val">{(employee as any).nationality || '—'}</span>
                </div>
                <div className="dossier-field">
                  <span className="dossier-label">Blood Group</span>
                  <span className="dossier-val">{(employee as any).bloodGroup || (employee as any).blood_group || '—'}</span>
                </div>
                <div className="dossier-field full-width">
                  <span className="dossier-label">Current Address</span>
                  <span className="dossier-val">{employee.address}</span>
                </div>
                <div className="dossier-field full-width">
                  <span className="dossier-label">Permanent Address</span>
                  <span className="dossier-val">{(employee as any).permanentAddress || (employee as any).permanent_address || '—'}</span>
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
                  <span className="dossier-label">Branch</span>
                  <span className="dossier-val">{(employee as any).branch || '—'}</span>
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
                {employee.category === 'Probation' && (
                  <>
                    <div className="dossier-field">
                      <span className="dossier-label">Probation End Date</span>
                      <span className="dossier-val">{(employee as any).probationEndDate || (employee as any).probation_end_date || '—'}</span>
                    </div>
                    <div className="dossier-field">
                      <span className="dossier-label">Confirmation Date</span>
                      <span className="dossier-val">{(employee as any).confirmationDate || (employee as any).confirmation_date || '—'}</span>
                    </div>
                  </>
                )}
                <div className="dossier-field">
                  <span className="dossier-label">Assigned Shift</span>
                  <span className="dossier-val">
                    {((employee as any).shiftStart || (employee as any).shift_start) && ((employee as any).shiftEnd || (employee as any).shift_end)
                      ? `${(employee as any).shiftStart || (employee as any).shift_start} – ${(employee as any).shiftEnd || (employee as any).shift_end}`
                      : 'Company Default'}
                  </span>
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

          {hasDocuments && (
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
          )}

          {hasInventory && (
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
          )}

          <StatusHistory employeeId={Number((employee as any).id)} />
          {hasPerformance && <PerformanceSummary employeeId={Number((employee as any).id)} />}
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
