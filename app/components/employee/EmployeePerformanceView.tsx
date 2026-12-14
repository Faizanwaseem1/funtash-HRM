'use client';

import { useCallback, useEffect, useState } from 'react';
import { StatusBadge } from '@/app/components/common/ui-kit';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import {
  RATING_LABELS,
  REVIEW_TYPE_LABELS,
  type FeedbackItem,
  type KpiItem,
  type ReviewItem,
} from '@/app/lib/performance/pms';
import { fmtDate, pmsInputStyle, pmsTextareaStyle, ProgressBar, RatingStars } from '@/app/components/performance/pmsUi';

type MyPerfResponse = {
  kpis: KpiItem[];
  reviews: ReviewItem[];
  feedback: FeedbackItem[];
  summary: {
    totalKpis: number;
    kpiScore: number | null;
    totalReviews: number;
    latestRating: number | null;
    avgRating: number | null;
    feedbackCount: number;
  };
};

export function EmployeePerformanceView({ flash }: { flash: (s: string) => void }) {
  const [data, setData] = useState<MyPerfResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingKpi, setEditingKpi] = useState<{ id: number; actualValue: string; progress: number } | null>(null);
  const [selfDraft, setSelfDraft] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/performance', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as MyPerfResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not load performance.');
      setData(json);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [flash]);

  useEffect(() => { load(); }, [load]);

  const saveKpiProgress = async () => {
    if (!editingKpi) return;
    setBusy('kpi-' + editingKpi.id);
    try {
      const res = await apiFetch('/api/performance/kpis', {
        method: 'PUT',
        body: JSON.stringify(editingKpi),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not update KPI.');
      flash('KPI progress updated.');
      setEditingKpi(null);
      await load();
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const submitReviewAction = async (review: ReviewItem, acknowledge: boolean) => {
    setBusy('rev-' + review.id);
    try {
      const selfAssessment = selfDraft[review.id] ?? review.selfAssessment ?? '';
      const res = await apiFetch('/api/performance/reviews', {
        method: 'PUT',
        body: JSON.stringify({ id: review.id, selfAssessment, acknowledge }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || 'Could not update evaluation.');
      flash(acknowledge ? 'Evaluation acknowledged.' : 'Self-assessment saved.');
      await load();
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  if (loading) return <div className="panel" style={{ padding: 24, color: '#64748b' }}>Loading your performance records…</div>;
  if (!data) return null;

  const { kpis, reviews, feedback, summary } = data;
  const rated = reviews.filter(r => r.overallRating != null);
  const avgRating = rated.length
    ? Number((rated.reduce((s, r) => s + Number(r.overallRating || 0), 0) / rated.length).toFixed(2))
    : null;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 18 }}>My Performance</h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748b' }}>
              Track your assigned KPIs, periodic evaluations, and manager feedback.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <BadgeStat label="Avg Rating" value={avgRating ? `${avgRating}/5` : '—'} />
            <BadgeStat label="Latest" value={rated[0]?.overallRating ? RATING_LABELS[rated[0].overallRating] : '—'} />
            <BadgeStat label="Active KPIs" value={String(summary.totalKpis)} />
            <BadgeStat label="Reviews" value={String(reviews.length)} />
          </div>
        </div>
      </div>

      {/* My KPIs */}
      <div className="panel" style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>My KPIs &amp; Goals ({kpis.length})</h4>
        {kpis.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No KPIs assigned to you yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {kpis.map(k => {
              const isEd = editingKpi?.id === k.id;
              return (
                <div key={k.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: 14 }}>{k.title}</strong>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                        {k.periodLabel} · {k.category} · Weight {k.weight}%
                        {k.targetValue ? ` · Target: ${k.targetValue}` : ''}
                        {k.dueDate ? ` · Due: ${fmtDate(k.dueDate)}` : ''}
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <StatusBadge status={k.status} />
                      {k.status === 'active' && !isEd && (
                        <button type="button" className="secondary-btn btn-sm"
                          onClick={() => setEditingKpi({ id: k.id, actualValue: k.actualValue || '', progress: k.progress })}>
                          Update Progress
                        </button>
                      )}
                    </div>
                  </div>
                  {k.description && <p style={{ margin: '6px 0', fontSize: 12.5, color: '#475569' }}>{k.description}</p>}
                  <div style={{ marginTop: 8 }}>
                    <ProgressBar value={k.progress} />
                  </div>
                  {isEd && editingKpi && (
                    <div style={{ marginTop: 10, padding: 10, background: '#f8fafc', borderRadius: 8, display: 'grid', gap: 10 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <label>
                          <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>Actual Result</span>
                          <input style={pmsInputStyle} value={editingKpi.actualValue}
                            onChange={e => setEditingKpi({ ...editingKpi, actualValue: e.target.value })} placeholder="e.g. 90%" />
                        </label>
                        <label>
                          <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>Progress ({editingKpi.progress}%)</span>
                          <input type="range" min={0} max={100} value={editingKpi.progress}
                            onChange={e => setEditingKpi({ ...editingKpi, progress: Number(e.target.value) })} style={{ width: '100%', marginTop: 8 }} />
                        </label>
                      </div>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                        <button type="button" className="secondary-btn btn-sm" onClick={() => setEditingKpi(null)}>Cancel</button>
                        <button type="button" className="primary-btn btn-sm" disabled={busy === 'kpi-' + k.id} onClick={saveKpiProgress}>
                          {busy === 'kpi-' + k.id ? 'Saving…' : 'Save Progress'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Periodic Evaluations */}
      <div className="panel" style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>Periodic Evaluations ({reviews.length})</h4>
        {reviews.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No performance evaluations recorded yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 12 }}>
            {reviews.map(r => (
              <div key={r.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 14 }}>{r.periodLabel}</strong>
                    <span className="soft-tag">{REVIEW_TYPE_LABELS[r.reviewType]}</span>
                    <StatusBadge status={r.status} />
                    <span style={{ fontSize: 12, color: '#64748b' }}>{fmtDate(r.reviewDate)}</span>
                  </div>
                  <RatingStars value={r.overallRating} size={16} />
                </div>

                {(r.strengths || r.improvements || r.managerFeedback || r.goalsNextPeriod) && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, marginTop: 10 }}>
                    {r.strengths && <InfoBox title="Strengths" text={r.strengths} />}
                    {r.improvements && <InfoBox title="Areas for Improvement" text={r.improvements} />}
                    {r.managerFeedback && <InfoBox title="Manager Feedback" text={r.managerFeedback} />}
                    {r.goalsNextPeriod && <InfoBox title="Next-Period Goals" text={r.goalsNextPeriod} />}
                  </div>
                )}

                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
                  <label style={{ display: 'block', marginBottom: 8 }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>My Self-Assessment</span>
                    <textarea
                      rows={2}
                      style={{ ...pmsTextareaStyle, marginTop: 4 }}
                      value={selfDraft[r.id] ?? r.selfAssessment ?? ''}
                      onChange={e => setSelfDraft(s => ({ ...s, [r.id]: e.target.value }))}
                      placeholder="Write your reflections, achievements, or comments on this review…"
                    />
                  </label>
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center' }}>
                    {r.acknowledgedAt && (
                      <span style={{ fontSize: 12, color: '#15803d', marginRight: 'auto' }}>
                        Acknowledged on {fmtDate(r.acknowledgedAt)}
                      </span>
                    )}
                    <button type="button" className="secondary-btn btn-sm" disabled={busy === 'rev-' + r.id}
                      onClick={() => submitReviewAction(r, false)}>
                      Save Self-Assessment
                    </button>
                    {r.status === 'submitted' && (
                      <button type="button" className="primary-btn btn-sm" disabled={busy === 'rev-' + r.id}
                        onClick={() => submitReviewAction(r, true)}>
                        Acknowledge Review
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Shared Manager Feedback */}
      <div className="panel" style={{ padding: 18 }}>
        <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>Manager Feedback ({feedback.length})</h4>
        {feedback.length === 0 ? (
          <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No feedback notes shared yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {feedback.map(f => (
              <div key={f.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <StatusBadge status={f.kind} />
                  <small style={{ color: '#64748b' }}>{fmtDate(f.createdAt)}</small>
                </div>
                {f.rating != null && <div style={{ marginTop: 6 }}><RatingStars value={f.rating} size={14} /></div>}
                <p style={{ margin: '6px 0 4px', fontSize: 13, color: '#1e293b', whiteSpace: 'pre-wrap' }}>{f.comment}</p>
                <small style={{ color: '#94a3b8' }}>By {f.authorName || f.authorEmail || 'Manager'}</small>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function BadgeStat({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 12px' }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{label}</div>
      <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>{value}</div>
    </div>
  );
}

function InfoBox({ title, text }: { title: string; text: string }) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px' }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#475569', textTransform: 'uppercase', marginBottom: 4 }}>{title}</div>
      <div style={{ fontSize: 12.5, color: '#1e293b', whiteSpace: 'pre-wrap' }}>{text}</div>
    </div>
  );
}
