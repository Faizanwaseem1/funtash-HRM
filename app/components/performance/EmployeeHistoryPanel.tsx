'use client';

import { useEffect, useState } from 'react';
import { StatusBadge } from '@/app/components/common/ui-kit';
import {
  RATING_LABELS,
  REVIEW_TYPE_LABELS,
  type FeedbackItem,
  type KpiItem,
  type ReviewItem,
  type StatusPerformanceEntry,
} from '@/app/lib/performance/pms';
import { fmtDate, ProgressBar, RatingStars } from './pmsUi';

type HistoryResponse = {
  employee: {
    id: number;
    name: string;
    employeeCode: string;
    department: string;
    designation: string;
    companyName: string;
    managerName: string;
    status: string;
  };
  kpis: KpiItem[];
  reviews: ReviewItem[];
  feedback: FeedbackItem[];
  statusAssessments: StatusPerformanceEntry[];
  summary: {
    totalKpis: number;
    kpiScore: number | null;
    totalReviews: number;
    latestRating: number | null;
    avgRating: number | null;
    feedbackCount: number;
  };
};

export function EmployeeHistoryPanel({
  employeeId,
  refreshKey = 0,
  onEditReview,
  onEditKpi,
}: {
  employeeId: number;
  refreshKey?: number;
  onEditReview?: (r: ReviewItem) => void;
  onEditKpi?: (k: KpiItem) => void;
}) {
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!employeeId) return;
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/performance/history?employeeId=${employeeId}`, { cache: 'no-store' })
      .then(async res => {
        const json = (await res.json().catch(() => ({}))) as HistoryResponse & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Could not load performance history.');
        if (active) setData(json);
      })
      .catch(e => { if (active) setError((e as Error).message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [employeeId, refreshKey]);

  if (!employeeId) return <div className="panel" style={{ padding: 24, color: '#64748b' }}>Select an employee to view their performance history.</div>;
  if (loading) return <div className="panel" style={{ padding: 24, color: '#64748b' }}>Loading performance history…</div>;
  if (error) return <div className="panel" style={{ padding: 24, color: '#b91c1c' }}>{error}</div>;
  if (!data) return null;

  const { employee, kpis, reviews, feedback, statusAssessments, summary } = data;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Employee summary banner */}
      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 18 }}>{employee.name}</h3>
              <StatusBadge status={employee.status} />
              {employee.employeeCode && <span className="soft-tag">{employee.employeeCode}</span>}
            </div>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              {[employee.designation, employee.department, employee.companyName].filter(Boolean).join(' · ')}
              {employee.managerName ? ` · Manager: ${employee.managerName}` : ''}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            <StatChip label="Avg Rating" value={summary.avgRating ? `${summary.avgRating} / 5` : '—'} />
            <StatChip label="Latest Rating" value={summary.latestRating ? RATING_LABELS[summary.latestRating] : '—'} />
            <StatChip label="KPI Score" value={summary.kpiScore != null ? `${summary.kpiScore}%` : '—'} />
            <StatChip label="Evaluations" value={String(summary.totalReviews)} />
            <StatChip label="Feedback" value={String(summary.feedbackCount)} />
          </div>
        </div>
      </div>

      {/* Periodic Evaluations History */}
      <div className="panel" style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>Periodic Evaluations &amp; Assessments ({reviews.length})</h4>
        {reviews.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No periodic evaluations recorded yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {reviews.map(r => (
              <div key={r.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, background: '#fff' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>{r.periodLabel}</strong>
                    <span className="soft-tag">{REVIEW_TYPE_LABELS[r.reviewType]}</span>
                    <StatusBadge status={r.status} />
                    <span style={{ fontSize: 12, color: '#64748b' }}>{fmtDate(r.reviewDate)}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <RatingStars value={r.overallRating} size={16} />
                    {onEditReview && (
                      <button type="button" className="secondary-btn btn-sm" onClick={() => onEditReview(r)}>Edit</button>
                    )}
                  </div>
                </div>

                {(r.kpiScore != null || r.attendanceScore != null || r.reviewerName) && (
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, color: '#475569', marginTop: 8 }}>
                    {r.kpiScore != null && <span>KPI Score: <b>{r.kpiScore}%</b></span>}
                    {r.attendanceScore != null && <span>Attendance: <b>{r.attendanceScore}%</b></span>}
                    {r.reviewerName && <span>Reviewer: <b>{r.reviewerName}</b></span>}
                    {r.acknowledgedAt && <span>Acknowledged: <b>{fmtDate(r.acknowledgedAt)}</b></span>}
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 10 }}>
                  {r.strengths && <NoteBox title="Strengths" text={r.strengths} />}
                  {r.improvements && <NoteBox title="Improvements" text={r.improvements} />}
                  {r.managerFeedback && <NoteBox title="Manager Feedback" text={r.managerFeedback} />}
                  {r.selfAssessment && <NoteBox title="Self-Assessment" text={r.selfAssessment} />}
                  {r.goalsNextPeriod && <NoteBox title="Next-Period Goals" text={r.goalsNextPeriod} />}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* KPIs */}
      <div className="panel" style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>KPIs &amp; Goals ({kpis.length})</h4>
        {kpis.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No KPIs assigned yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {kpis.map(k => (
              <div key={k.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 220, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 13.5 }}>{k.title}</strong>
                    <span className="soft-tag">{k.periodLabel}</span>
                    <span className="soft-tag">{k.category}</span>
                    <StatusBadge status={k.status} />
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                    Weight: <b>{k.weight}%</b>
                    {k.targetValue ? ` · Target: ${k.targetValue}` : ''}
                    {k.actualValue ? ` · Actual: ${k.actualValue}` : ''}
                    {k.dueDate ? ` · Due: ${fmtDate(k.dueDate)}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ProgressBar value={k.progress} />
                  {onEditKpi && <button type="button" className="secondary-btn btn-sm" onClick={() => onEditKpi(k)}>Edit</button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Continuous Feedback & Status History Assessments */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        <div className="panel" style={{ padding: 18 }}>
          <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>Manager &amp; HR Feedback ({feedback.length})</h4>
          {feedback.length === 0 ? (
            <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No feedback notes recorded.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {feedback.map(f => (
                <div key={f.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 11 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <StatusBadge status={f.kind} />
                      <StatusBadge status={f.visibility} label={f.visibility === 'private_hr' ? 'HR Private' : 'Shared'} />
                    </div>
                    <small style={{ color: '#64748b' }}>{fmtDate(f.createdAt)}</small>
                  </div>
                  {f.rating != null && <div style={{ marginTop: 6 }}><RatingStars value={f.rating} size={14} /></div>}
                  <p style={{ margin: '6px 0 4px', fontSize: 13, color: '#1e293b', whiteSpace: 'pre-wrap' }}>{f.comment}</p>
                  <small style={{ color: '#94a3b8' }}>By {f.authorName || f.authorEmail || 'HR'}</small>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="panel" style={{ padding: 18 }}>
          <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>Status / Exit Performance Records ({statusAssessments.length})</h4>
          {statusAssessments.length === 0 ? (
            <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No exit/inactivation ratings in status history.</p>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {statusAssessments.map(s => (
                <div key={s.id} style={{ border: '1px solid #fecaca', background: '#fef2f2', borderRadius: 10, padding: 11 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong style={{ fontSize: 13, color: '#b91c1c' }}>{s.reason || 'Marked inactive'}</strong>
                    <small style={{ color: '#64748b' }}>{fmtDate(s.at)}</small>
                  </div>
                  <div style={{ marginTop: 6 }}><RatingStars value={s.rating} size={14} /></div>
                  {s.notes && <p style={{ margin: '6px 0 2px', fontSize: 12.5, color: '#334155', whiteSpace: 'pre-wrap' }}>{s.notes}</p>}
                  {s.by && <small style={{ color: '#64748b' }}>Recorded by {s.by}</small>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatChip({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 12px', minWidth: 96 }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', marginTop: 2 }}>{value}</div>
    </div>
  );
}

function NoteBox({ title, text }: { title: string; text: string }) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px' }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 12.5, color: '#1e293b', whiteSpace: 'pre-wrap' }}>{text}</div>
    </div>
  );
}
