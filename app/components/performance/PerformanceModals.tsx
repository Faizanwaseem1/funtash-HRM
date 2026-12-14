'use client';

import { useState } from 'react';
import {
  FEEDBACK_KINDS,
  KPI_CATEGORIES,
  KPI_STATUSES,
  REVIEW_STATUSES,
  REVIEW_TYPE_LABELS,
  REVIEW_TYPES,
  currentQuarterLabel,
  todayPk,
  type FeedbackKind,
  type FeedbackVisibility,
  type KpiItem,
  type KpiStatus,
  type ReviewItem,
  type ReviewStatus,
  type ReviewType,
} from '@/app/lib/performance/pms';
import { pmsInputStyle, pmsLabelStyle, pmsTextareaStyle, RatingStars } from './pmsUi';

export type EmpOption = {
  id: number;
  name: string;
  employeeCode: string;
  department: string;
  companyName: string;
  status: string;
};

/* ---------------- KPI Modal ---------------- */
export function KpiModal({
  initial,
  employees,
  defaultEmployeeId,
  onClose,
  onSaved,
  flash,
}: {
  initial: KpiItem | null;
  employees: EmpOption[];
  defaultEmployeeId?: number | null;
  onClose: () => void;
  onSaved: () => void;
  flash: (s: string) => void;
}) {
  const activeEmps = employees.filter(e => e.status.toLowerCase() === 'active' || e.id === initial?.employeeId);
  const [employeeId, setEmployeeId] = useState<number>(initial?.employeeId || defaultEmployeeId || activeEmps[0]?.id || 0);
  const [title, setTitle] = useState(initial?.title || '');
  const [description, setDescription] = useState(initial?.description || '');
  const [category, setCategory] = useState(initial?.category || KPI_CATEGORIES[0]);
  const [periodLabel, setPeriodLabel] = useState(initial?.periodLabel || currentQuarterLabel());
  const [targetValue, setTargetValue] = useState(initial?.targetValue || '');
  const [actualValue, setActualValue] = useState(initial?.actualValue || '');
  const [weight, setWeight] = useState(String(initial?.weight ?? 25));
  const [progress, setProgress] = useState(String(initial?.progress ?? 0));
  const [status, setStatus] = useState<KpiStatus>(initial?.status || 'active');
  const [dueDate, setDueDate] = useState(initial?.dueDate || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/performance/kpis', {
        method: initial ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: initial?.id,
          employeeId,
          title,
          description,
          category,
          periodLabel,
          targetValue,
          actualValue,
          weight: Number(weight),
          progress: Number(progress),
          status,
          dueDate,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not save KPI.');
      flash(initial ? 'KPI updated.' : 'KPI assigned.');
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 10000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">{initial ? 'EDIT KPI' : 'ASSIGN KPI'}</p>
            <h2 style={{ fontSize: 17 }}>{initial ? initial.title : 'Employee KPI / Goal'}</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label>
              <span style={pmsLabelStyle}>Employee *</span>
              <select style={pmsInputStyle} value={employeeId} disabled={Boolean(initial)} onChange={e => setEmployeeId(Number(e.target.value))}>
                <option value={0}>Select employee…</option>
                {activeEmps.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.name}{e.department ? ` (${e.department})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span style={pmsLabelStyle}>Period *</span>
              <input style={pmsInputStyle} value={periodLabel} onChange={e => setPeriodLabel(e.target.value)} placeholder="e.g. 2026-Q4 or Dec 2026" />
            </label>
          </div>

          <label>
            <span style={pmsLabelStyle}>KPI Title *</span>
            <input style={pmsInputStyle} value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Sprint delivery on schedule / Monthly sales quota" />
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <label>
              <span style={pmsLabelStyle}>Category</span>
              <select style={pmsInputStyle} value={category} onChange={e => setCategory(e.target.value)}>
                {KPI_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label>
              <span style={pmsLabelStyle}>Weight (%)</span>
              <input type="number" min={1} max={100} style={pmsInputStyle} value={weight} onChange={e => setWeight(e.target.value)} />
            </label>
            <label>
              <span style={pmsLabelStyle}>Due Date</span>
              <input type="date" style={pmsInputStyle} value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <label>
              <span style={pmsLabelStyle}>Target</span>
              <input style={pmsInputStyle} value={targetValue} onChange={e => setTargetValue(e.target.value)} placeholder="e.g. 95% / 12 deals" />
            </label>
            <label>
              <span style={pmsLabelStyle}>Actual</span>
              <input style={pmsInputStyle} value={actualValue} onChange={e => setActualValue(e.target.value)} placeholder="e.g. 88% / 10 deals" />
            </label>
            <label>
              <span style={pmsLabelStyle}>Status</span>
              <select style={pmsInputStyle} value={status} onChange={e => setStatus(e.target.value as KpiStatus)}>
                {KPI_STATUSES.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
              </select>
            </label>
          </div>

          <label>
            <span style={pmsLabelStyle}>Progress ({progress}%)</span>
            <input type="range" min={0} max={100} value={Number(progress) || 0} onChange={e => setProgress(e.target.value)} style={{ width: '100%' }} />
          </label>

          <label>
            <span style={pmsLabelStyle}>Description / Success Criteria</span>
            <textarea rows={3} style={pmsTextareaStyle} value={description} onChange={e => setDescription(e.target.value)} placeholder="How this KPI is measured…" />
          </label>

          {error && <div style={{ color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : initial ? 'Save KPI' : 'Assign KPI'}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Periodic Evaluation Modal ---------------- */
export function ReviewModal({
  initial,
  employees,
  defaultEmployeeId,
  onClose,
  onSaved,
  flash,
}: {
  initial: ReviewItem | null;
  employees: EmpOption[];
  defaultEmployeeId?: number | null;
  onClose: () => void;
  onSaved: () => void;
  flash: (s: string) => void;
}) {
  const activeEmps = employees.filter(e => e.status.toLowerCase() === 'active' || e.id === initial?.employeeId);
  const [employeeId, setEmployeeId] = useState<number>(initial?.employeeId || defaultEmployeeId || activeEmps[0]?.id || 0);
  const [reviewerEmployeeId, setReviewerEmployeeId] = useState<string>(initial?.reviewerEmployeeId ? String(initial.reviewerEmployeeId) : '');
  const [reviewType, setReviewType] = useState<ReviewType>(initial?.reviewType || 'quarterly');
  const [periodLabel, setPeriodLabel] = useState(initial?.periodLabel || currentQuarterLabel());
  const [reviewDate, setReviewDate] = useState(initial?.reviewDate || todayPk());
  const [overallRating, setOverallRating] = useState<number | null>(initial?.overallRating ?? null);
  const [kpiScore, setKpiScore] = useState(initial?.kpiScore != null ? String(initial.kpiScore) : '');
  const [attendanceScore, setAttendanceScore] = useState(initial?.attendanceScore != null ? String(initial.attendanceScore) : '');
  const [strengths, setStrengths] = useState(initial?.strengths || '');
  const [improvements, setImprovements] = useState(initial?.improvements || '');
  const [managerFeedback, setManagerFeedback] = useState(initial?.managerFeedback || '');
  const [goalsNextPeriod, setGoalsNextPeriod] = useState(initial?.goalsNextPeriod || '');
  const [status, setStatus] = useState<ReviewStatus>(initial?.status || 'draft');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/performance/reviews', {
        method: initial ? 'PUT' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: initial?.id,
          employeeId,
          reviewerEmployeeId: reviewerEmployeeId ? Number(reviewerEmployeeId) : null,
          reviewType,
          periodLabel,
          reviewDate,
          overallRating,
          kpiScore: kpiScore === '' ? null : Number(kpiScore),
          attendanceScore: attendanceScore === '' ? null : Number(attendanceScore),
          strengths,
          improvements,
          managerFeedback,
          goalsNextPeriod,
          status,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not save evaluation.');
      flash(initial ? 'Evaluation updated.' : 'Evaluation saved.');
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 10000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 740, maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">{initial ? 'EDIT EVALUATION' : 'NEW PERIODIC EVALUATION'}</p>
            <h2 style={{ fontSize: 17 }}>{initial ? `${initial.employeeName} · ${initial.periodLabel}` : 'Employee Performance Evaluation'}</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 14, overflowY: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label>
              <span style={pmsLabelStyle}>Employee *</span>
              <select style={pmsInputStyle} value={employeeId} disabled={Boolean(initial)} onChange={e => setEmployeeId(Number(e.target.value))}>
                <option value={0}>Select employee…</option>
                {activeEmps.map(e => (
                  <option key={e.id} value={e.id}>
                    {e.name}{e.department ? ` (${e.department})` : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span style={pmsLabelStyle}>Reviewer / Manager</span>
              <select style={pmsInputStyle} value={reviewerEmployeeId} onChange={e => setReviewerEmployeeId(e.target.value)}>
                <option value="">Default (Reporting Manager / HR)</option>
                {activeEmps.filter(e => e.id !== employeeId).map(e => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 12 }}>
            <label>
              <span style={pmsLabelStyle}>Cycle Type</span>
              <select style={pmsInputStyle} value={reviewType} onChange={e => setReviewType(e.target.value as ReviewType)}>
                {REVIEW_TYPES.map(t => <option key={t} value={t}>{REVIEW_TYPE_LABELS[t]}</option>)}
              </select>
            </label>
            <label>
              <span style={pmsLabelStyle}>Period *</span>
              <input style={pmsInputStyle} value={periodLabel} onChange={e => setPeriodLabel(e.target.value)} placeholder="e.g. 2026-Q4" />
            </label>
            <label>
              <span style={pmsLabelStyle}>Review Date *</span>
              <input type="date" style={pmsInputStyle} value={reviewDate} onChange={e => setReviewDate(e.target.value)} />
            </label>
            <label>
              <span style={pmsLabelStyle}>Status</span>
              <select style={pmsInputStyle} value={status} onChange={e => setStatus(e.target.value as ReviewStatus)}>
                {REVIEW_STATUSES.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
              </select>
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 12, alignItems: 'center', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
            <div>
              <span style={pmsLabelStyle}>Overall Rating {status !== 'draft' ? '*' : ''}</span>
              <RatingStars value={overallRating} onChange={setOverallRating} size={24} />
            </div>
            <label>
              <span style={pmsLabelStyle}>KPI Score (%)</span>
              <input type="number" min={0} max={100} style={pmsInputStyle} value={kpiScore} onChange={e => setKpiScore(e.target.value)} placeholder="Auto from KPIs" />
            </label>
            <label>
              <span style={pmsLabelStyle}>Attendance (%)</span>
              <input type="number" min={0} max={100} style={pmsInputStyle} value={attendanceScore} onChange={e => setAttendanceScore(e.target.value)} placeholder="0–100" />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label>
              <span style={pmsLabelStyle}>Key Strengths</span>
              <textarea rows={3} style={pmsTextareaStyle} value={strengths} onChange={e => setStrengths(e.target.value)} placeholder="Consistent deliverables, ownership, collaboration…" />
            </label>
            <label>
              <span style={pmsLabelStyle}>Areas for Improvement</span>
              <textarea rows={3} style={pmsTextareaStyle} value={improvements} onChange={e => setImprovements(e.target.value)} placeholder="Communication cadence, documentation, time management…" />
            </label>
          </div>

          <label>
            <span style={pmsLabelStyle}>Manager Feedback &amp; Summary</span>
            <textarea rows={3} style={pmsTextareaStyle} value={managerFeedback} onChange={e => setManagerFeedback(e.target.value)} placeholder="Overall evaluation summary shared with the employee…" />
          </label>

          <label>
            <span style={pmsLabelStyle}>Goals / Development Plan for Next Period</span>
            <textarea rows={2} style={pmsTextareaStyle} value={goalsNextPeriod} onChange={e => setGoalsNextPeriod(e.target.value)} placeholder="Action items and targets for the next cycle…" />
          </label>

          {initial?.selfAssessment && (
            <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: 10 }}>
              <span style={{ ...pmsLabelStyle, color: '#0369a1' }}>Employee Self-Assessment</span>
              <p style={{ margin: 0, fontSize: 13, color: '#0f172a', whiteSpace: 'pre-wrap' }}>{initial.selfAssessment}</p>
            </div>
          )}

          {error && <div style={{ color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : initial ? 'Save Evaluation' : 'Create Evaluation'}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------------- Manager Feedback Modal ---------------- */
export function FeedbackModal({
  employees,
  defaultEmployeeId,
  onClose,
  onSaved,
  flash,
}: {
  employees: EmpOption[];
  defaultEmployeeId?: number | null;
  onClose: () => void;
  onSaved: () => void;
  flash: (s: string) => void;
}) {
  const activeEmps = employees.filter(e => e.status.toLowerCase() === 'active');
  const [employeeId, setEmployeeId] = useState<number>(defaultEmployeeId || activeEmps[0]?.id || 0);
  const [kind, setKind] = useState<FeedbackKind>('feedback');
  const [rating, setRating] = useState<number | null>(null);
  const [visibility, setVisibility] = useState<FeedbackVisibility>('shared');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/performance/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ employeeId, kind, rating, visibility, comment }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not save feedback.');
      flash('Manager feedback recorded.');
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 10000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 540 }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">MANAGER / HR FEEDBACK</p>
            <h2 style={{ fontSize: 17 }}>Record Performance Note</h2>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 14 }}>
          <label>
            <span style={pmsLabelStyle}>Employee *</span>
            <select style={pmsInputStyle} value={employeeId} onChange={e => setEmployeeId(Number(e.target.value))}>
              <option value={0}>Select employee…</option>
              {activeEmps.map(e => (
                <option key={e.id} value={e.id}>
                  {e.name}{e.department ? ` (${e.department})` : ''}
                </option>
              ))}
            </select>
          </label>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <label>
              <span style={pmsLabelStyle}>Note Type</span>
              <select style={pmsInputStyle} value={kind} onChange={e => setKind(e.target.value as FeedbackKind)}>
                {FEEDBACK_KINDS.map(k => <option key={k} value={k}>{k.charAt(0).toUpperCase() + k.slice(1)}</option>)}
              </select>
            </label>
            <label>
              <span style={pmsLabelStyle}>Visibility</span>
              <select style={pmsInputStyle} value={visibility} onChange={e => setVisibility(e.target.value as FeedbackVisibility)}>
                <option value="shared">Shared with employee</option>
                <option value="private_hr">Private (HR &amp; Admin only)</option>
              </select>
            </label>
          </div>

          <div>
            <span style={pmsLabelStyle}>Optional Rating</span>
            <RatingStars value={rating} onChange={setRating} size={22} />
          </div>

          <label>
            <span style={pmsLabelStyle}>Feedback / Observation *</span>
            <textarea rows={4} style={pmsTextareaStyle} value={comment} onChange={e => setComment(e.target.value)} placeholder="Specific observation, recognition, or coaching note…" />
          </label>

          {error && <div style={{ color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save Feedback'}</button>
        </div>
      </div>
    </div>
  );
}
