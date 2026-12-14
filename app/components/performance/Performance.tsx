'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Metric, PageHeader } from '@/app/components/common/UI';
import { Icon, StatusBadge, Tabs, useConfirm } from '@/app/components/common/ui-kit';
import { useCompanies } from '@/app/hooks/useCompanies';
import {
  RATING_LABELS,
  REVIEW_STATUSES,
  REVIEW_TYPE_LABELS,
  REVIEW_TYPES,
  type FeedbackItem,
  type KpiItem,
  type ReviewItem,
} from '@/app/lib/performance/pms';
import { fmtDate, ProgressBar, RatingStars } from './pmsUi';
import { FeedbackModal, KpiModal, ReviewModal, type EmpOption } from './PerformanceModals';
import { EmployeeHistoryPanel } from './EmployeeHistoryPanel';

type Tab = 'Dashboard' | 'Evaluations' | 'KPIs' | 'Feedback' | 'History';

type Summary = {
  totalKpis: number;
  achievedKpis: number;
  avgKpiProgress: number | null;
  totalReviews: number;
  pendingReviews: number;
  finalizedReviews: number;
  avgRating: number | null;
  evaluatedEmployees: number;
  feedbackCount: number;
  ratingDist: { star: number; count: number }[];
};

export function Performance({
  flash,
  selectedCompany,
}: {
  flash: (s: string) => void;
  selectedCompany: string;
}) {
  const { companies } = useCompanies();
  const [tab, setTab] = useState<Tab>('Dashboard');
  const [loading, setLoading] = useState(true);
  const [kpis, setKpis] = useState<KpiItem[]>([]);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [feedback, setFeedback] = useState<FeedbackItem[]>([]);
  const [summary, setSummary] = useState<Summary>({
    totalKpis: 0, achievedKpis: 0, avgKpiProgress: null, totalReviews: 0,
    pendingReviews: 0, finalizedReviews: 0, avgRating: null, evaluatedEmployees: 0,
    feedbackCount: 0, ratingDist: [1, 2, 3, 4, 5].map(star => ({ star, count: 0 })),
  });
  const [periods, setPeriods] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [employees, setEmployees] = useState<EmpOption[]>([]);

  // Filters
  const [q, setQ] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [historyEmpId, setHistoryEmpId] = useState<number>(0);
  const [historyRefresh, setHistoryRefresh] = useState(0);

  // Modals
  const [kpiModal, setKpiModal] = useState<{ open: boolean; item: KpiItem | null }>({ open: false, item: null });
  const [reviewModal, setReviewModal] = useState<{ open: boolean; item: ReviewItem | null }>({ open: false, item: null });
  const [feedbackModal, setFeedbackModal] = useState(false);
  const [confirm, confirmNode] = useConfirm();

  const companyIdForFilter = useMemo(() => {
    if (companyFilter) return Number(companyFilter);
    if (selectedCompany && selectedCompany !== 'All Companies') {
      return companies.find(c => c.name === selectedCompany)?.id ?? null;
    }
    return null;
  }, [companyFilter, selectedCompany, companies]);

  const loadEmployees = useCallback(async () => {
    try {
      const res = await fetch('/api/employees', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { employees?: any[] };
      const mapped: EmpOption[] = (data.employees || [])
        .map((e: any) => ({
          id: Number(e.id ?? e.dbId),
          name: String(e.name || e.full_name || ''),
          employeeCode: String(e.employee_code || e.staffId || ''),
          department: String(e.department || ''),
          companyName: String(e.company || e.company_name || ''),
          status: String(e.status || 'active'),
        }))
        .filter(e => e.id > 0);
      setEmployees(mapped);
      setHistoryEmpId(cur => (cur && mapped.some(m => m.id === cur) ? cur : (mapped[0]?.id || 0)));
    } catch { /* ignore */ }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (companyIdForFilter) params.set('companyId', String(companyIdForFilter));
      if (departmentFilter) params.set('department', departmentFilter);
      if (periodFilter) params.set('period', periodFilter);
      if (typeFilter) params.set('reviewType', typeFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (q.trim()) params.set('q', q.trim());

      const res = await fetch(`/api/performance?${params.toString()}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        kpis?: KpiItem[];
        reviews?: ReviewItem[];
        feedback?: FeedbackItem[];
        summary?: Summary;
        periods?: string[];
        departments?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Could not load performance data.');
      setKpis(data.kpis || []);
      setReviews(data.reviews || []);
      setFeedback(data.feedback || []);
      if (data.summary) setSummary(data.summary);
      if (data.periods) setPeriods(data.periods);
      if (data.departments) setDepartments(data.departments);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [companyIdForFilter, departmentFilter, periodFilter, typeFilter, statusFilter, q, flash]);

  useEffect(() => { loadEmployees(); }, [loadEmployees]);
  useEffect(() => { load(); }, [load]);

  const reloadAll = () => {
    load();
    setHistoryRefresh(k => k + 1);
  };

  const openHistory = (empId: number) => {
    setHistoryEmpId(empId);
    setTab('History');
  };

  const deleteKpi = async (k: KpiItem) => {
    if (!(await confirm({ title: `Delete KPI "${k.title}" for ${k.employeeName}?`, confirmLabel: 'Delete', danger: true }))) return;
    const res = await fetch(`/api/performance/kpis?id=${k.id}`, { method: 'DELETE' });
    if (res.ok) { flash('KPI deleted.'); reloadAll(); }
    else flash('Could not delete KPI.');
  };

  const deleteReview = async (r: ReviewItem) => {
    if (!(await confirm({ title: `Delete ${r.periodLabel} evaluation for ${r.employeeName}?`, confirmLabel: 'Delete', danger: true }))) return;
    const res = await fetch(`/api/performance/reviews?id=${r.id}`, { method: 'DELETE' });
    if (res.ok) { flash('Evaluation deleted.'); reloadAll(); }
    else flash('Could not delete evaluation.');
  };

  const deleteFeedback = async (f: FeedbackItem) => {
    if (!(await confirm({ title: `Delete feedback entry for ${f.employeeName}?`, confirmLabel: 'Delete', danger: true }))) return;
    const res = await fetch(`/api/performance/feedback?id=${f.id}`, { method: 'DELETE' });
    if (res.ok) { flash('Feedback deleted.'); reloadAll(); }
    else flash('Could not delete feedback.');
  };

  const filteredEmployees = useMemo(() => {
    if (!selectedCompany || selectedCompany === 'All Companies') return employees;
    return employees.filter(e => e.companyName === selectedCompany);
  }, [employees, selectedCompany]);

  const clearFilters = () => {
    setQ('');
    setCompanyFilter('');
    setDepartmentFilter('');
    setPeriodFilter('');
    setTypeFilter('');
    setStatusFilter('');
  };

  const hasFilters = Boolean(q || companyFilter || departmentFilter || periodFilter || typeFilter || statusFilter);

  return (
    <div className="page">
      {confirmNode}
      <PageHeader
        eyebrow="TALENT & APPRAISALS"
        title="Performance Management"
        desc="Manage employee KPIs, periodic evaluations, manager feedback, and historical assessments."
      >
        <button type="button" className="secondary-btn" onClick={() => setKpiModal({ open: true, item: null })}>
          <Icon name="plus" /> Assign KPI
        </button>
        <button type="button" className="secondary-btn" onClick={() => setFeedbackModal(true)}>
          <Icon name="plus" /> Add Feedback
        </button>
        <button type="button" className="primary-btn" onClick={() => setReviewModal({ open: true, item: null })}>
          <Icon name="star" /> New Evaluation
        </button>
      </PageHeader>

      {/* Summary KPIs */}
      <div className="kpi-grid" style={{ marginBottom: 18 }}>
        <Metric
          icon={<Icon name="star" size={18} />}
          title="Average Rating"
          value={summary.avgRating ? `${summary.avgRating} / 5` : '—'}
          trend={`${summary.evaluatedEmployees} employee${summary.evaluatedEmployees === 1 ? '' : 's'} evaluated`}
          tone="amber"
        />
        <Metric
          icon={<Icon name="check" size={18} />}
          title="KPI Attainment"
          value={summary.avgKpiProgress != null ? `${summary.avgKpiProgress}%` : '—'}
          trend={`${summary.achievedKpis} of ${summary.totalKpis} KPIs achieved`}
          tone="green"
        />
        <Metric
          icon={<Icon name="calendar" size={18} />}
          title="Periodic Evaluations"
          value={String(summary.totalReviews)}
          trend={`${summary.pendingReviews} open · ${summary.finalizedReviews} completed`}
          tone="blue"
        />
        <Metric
          icon={<Icon name="mail" size={18} />}
          title="Manager Feedback"
          value={String(summary.feedbackCount)}
          trend="Coaching, praise & notes"
          tone="purple"
        />
      </div>

      {/* Filters */}
      <div className="panel" style={{ padding: 14, marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, alignItems: 'center' }}>
          <input
            type="search"
            placeholder="Search employee or period…"
            value={q}
            onChange={e => setQ(e.target.value)}
            style={filterCtl}
          />
          {companies.length > 1 && selectedCompany === 'All Companies' && (
            <select style={filterCtl} value={companyFilter} onChange={e => setCompanyFilter(e.target.value)}>
              <option value="">All companies</option>
              {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <select style={filterCtl} value={departmentFilter} onChange={e => setDepartmentFilter(e.target.value)}>
            <option value="">All departments</option>
            {departments.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <select style={filterCtl} value={periodFilter} onChange={e => setPeriodFilter(e.target.value)}>
            <option value="">All periods</option>
            {periods.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <select style={filterCtl} value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
            <option value="">All cycle types</option>
            {REVIEW_TYPES.map(t => <option key={t} value={t}>{REVIEW_TYPE_LABELS[t]}</option>)}
          </select>
          <select style={filterCtl} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            {REVIEW_STATUSES.map(s => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
          </select>
          {hasFilters && (
            <button type="button" className="secondary-btn" onClick={clearFilters}>Clear filters</button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div style={{ marginBottom: 16 }}>
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'Dashboard', label: 'Overview & Dashboard' },
            { key: 'Evaluations', label: 'Evaluations', badge: reviews.length },
            { key: 'KPIs', label: 'KPIs & Goals', badge: kpis.length },
            { key: 'Feedback', label: 'Manager Feedback', badge: feedback.length },
            { key: 'History', label: 'Employee History' },
          ]}
        />
      </div>

      {loading && tab !== 'History' ? (
        <div className="panel" style={{ padding: 30, textAlign: 'center', color: '#64748b' }}>Loading performance records…</div>
      ) : tab === 'Dashboard' ? (
        <div style={{ display: 'grid', gap: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            {/* Rating Distribution */}
            <div className="panel" style={{ padding: 18 }}>
              <h4 style={{ margin: '0 0 12px', fontSize: 15 }}>Rating Distribution</h4>
              {[5, 4, 3, 2, 1].map(star => {
                const count = summary.ratingDist.find(d => d.star === star)?.count ?? 0;
                const totalRated = summary.ratingDist.reduce((s, d) => s + d.count, 0) || 1;
                const pct = Math.round((count / totalRated) * 100);
                return (
                  <div key={star} style={{ display: 'grid', gridTemplateColumns: '115px 1fr 48px', gap: 10, alignItems: 'center', marginBottom: 8 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
                      {star} ★ · {RATING_LABELS[star]}
                    </span>
                    <div style={{ height: 8, background: '#f1f5f9', borderRadius: 999, overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', background: star >= 4 ? '#16a34a' : star === 3 ? '#2563eb' : '#d97706' }} />
                    </div>
                    <span style={{ fontSize: 12, color: '#64748b', textAlign: 'right' }}>{count}</span>
                  </div>
                );
              })}
            </div>

            {/* Recent Evaluations */}
            <div className="panel" style={{ padding: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h4 style={{ margin: 0, fontSize: 15 }}>Recent Evaluations</h4>
                <button type="button" className="link-button" onClick={() => setTab('Evaluations')}>View all</button>
              </div>
              {reviews.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: 13 }}>No periodic evaluations yet. Click <b>New Evaluation</b> to start.</p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {reviews.slice(0, 5).map(r => (
                    <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '8px 10px', border: '1px solid #f1f5f9', borderRadius: 8 }}>
                      <div>
                        <button type="button" className="link-button" style={{ fontWeight: 700, fontSize: 13 }} onClick={() => openHistory(r.employeeId)}>
                          {r.employeeName}
                        </button>
                        <div style={{ fontSize: 11.5, color: '#64748b' }}>
                          {r.periodLabel} · {REVIEW_TYPE_LABELS[r.reviewType]} · {fmtDate(r.reviewDate)}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <RatingStars value={r.overallRating} size={14} showLabel={false} />
                        <StatusBadge status={r.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Active KPIs & Recent Feedback */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <div className="panel" style={{ padding: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h4 style={{ margin: 0, fontSize: 15 }}>Active KPIs Watchlist</h4>
                <button type="button" className="link-button" onClick={() => setTab('KPIs')}>View all</button>
              </div>
              {kpis.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: 13 }}>No KPIs assigned yet.</p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {kpis.slice(0, 5).map(k => (
                    <div key={k.id} style={{ padding: '8px 10px', border: '1px solid #f1f5f9', borderRadius: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ fontSize: 13 }}>{k.title}</strong>
                        <StatusBadge status={k.status} />
                      </div>
                      <div style={{ fontSize: 11.5, color: '#64748b', margin: '3px 0 6px' }}>
                        {k.employeeName} · {k.periodLabel} · Weight {k.weight}%
                      </div>
                      <ProgressBar value={k.progress} />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="panel" style={{ padding: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h4 style={{ margin: 0, fontSize: 15 }}>Recent Manager Feedback</h4>
                <button type="button" className="link-button" onClick={() => setTab('Feedback')}>View all</button>
              </div>
              {feedback.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: 13 }}>No feedback notes recorded yet.</p>
              ) : (
                <div style={{ display: 'grid', gap: 8 }}>
                  {feedback.slice(0, 5).map(f => (
                    <div key={f.id} style={{ padding: '8px 10px', border: '1px solid #f1f5f9', borderRadius: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <button type="button" className="link-button" style={{ fontWeight: 700, fontSize: 13 }} onClick={() => openHistory(f.employeeId)}>
                          {f.employeeName}
                        </button>
                        <StatusBadge status={f.kind} />
                      </div>
                      <p style={{ margin: '4px 0', fontSize: 12.5, color: '#334155' }}>{f.comment}</p>
                      <small style={{ color: '#94a3b8' }}>{fmtDate(f.createdAt)} · {f.authorName || f.authorEmail}</small>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : tab === 'Evaluations' ? (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Cycle &amp; Period</th>
                <th>Rating</th>
                <th>KPI / Attendance</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {reviews.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>No periodic evaluations match the current filters.</td></tr>
              ) : reviews.map(r => (
                <tr key={r.id}>
                  <td>
                    <button type="button" className="link-button" style={{ fontWeight: 700 }} onClick={() => openHistory(r.employeeId)}>
                      {r.employeeName}
                    </button>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>{[r.department, r.designation].filter(Boolean).join(' · ') || '—'}</div>
                  </td>
                  <td>
                    <b>{r.periodLabel}</b>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>{REVIEW_TYPE_LABELS[r.reviewType]} · {fmtDate(r.reviewDate)}</div>
                  </td>
                  <td><RatingStars value={r.overallRating} size={15} /></td>
                  <td style={{ fontSize: 12.5 }}>
                    KPI: <b>{r.kpiScore != null ? `${r.kpiScore}%` : '—'}</b>
                    {r.attendanceScore != null ? <> · Att: <b>{r.attendanceScore}%</b></> : null}
                  </td>
                  <td><StatusBadge status={r.status} /></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="secondary-btn btn-sm" onClick={() => setReviewModal({ open: true, item: r })}>Edit</button>
                      <button type="button" className="secondary-btn btn-sm" onClick={() => openHistory(r.employeeId)}>History</button>
                      <button type="button" className="danger-btn outline btn-sm" onClick={() => deleteReview(r)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'KPIs' ? (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>KPI / Goal</th>
                <th>Employee</th>
                <th>Period &amp; Weight</th>
                <th>Target / Actual</th>
                <th>Progress</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {kpis.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 24, color: '#64748b' }}>No KPIs match the current filters.</td></tr>
              ) : kpis.map(k => (
                <tr key={k.id}>
                  <td>
                    <b>{k.title}</b>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>{k.category}{k.dueDate ? ` · Due ${fmtDate(k.dueDate)}` : ''}</div>
                  </td>
                  <td>
                    <button type="button" className="link-button" style={{ fontWeight: 700 }} onClick={() => openHistory(k.employeeId)}>
                      {k.employeeName}
                    </button>
                    <div style={{ fontSize: 11.5, color: '#64748b' }}>{k.department || '—'}</div>
                  </td>
                  <td style={{ fontSize: 12.5 }}><b>{k.periodLabel}</b> · {k.weight}%</td>
                  <td style={{ fontSize: 12.5 }}>
                    {k.targetValue || '—'} {k.actualValue ? <span style={{ color: '#2563eb' }}>→ {k.actualValue}</span> : null}
                  </td>
                  <td><ProgressBar value={k.progress} /></td>
                  <td><StatusBadge status={k.status} /></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="secondary-btn btn-sm" onClick={() => setKpiModal({ open: true, item: k })}>Edit</button>
                      <button type="button" className="danger-btn outline btn-sm" onClick={() => deleteKpi(k)}>Delete</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : tab === 'Feedback' ? (
        <div className="panel" style={{ padding: 18 }}>
          {feedback.length === 0 ? (
            <p style={{ margin: 0, color: '#64748b', textAlign: 'center', padding: 20 }}>No manager feedback notes match the current filters.</p>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {feedback.map(f => (
                <div key={f.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 14, display: 'flex', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 260 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="link-button" style={{ fontWeight: 700, fontSize: 14 }} onClick={() => openHistory(f.employeeId)}>
                        {f.employeeName}
                      </button>
                      {f.department && <span className="soft-tag">{f.department}</span>}
                      <StatusBadge status={f.kind} />
                      <StatusBadge status={f.visibility} label={f.visibility === 'private_hr' ? 'HR Private' : 'Shared'} />
                    </div>
                    {f.rating != null && <div style={{ marginTop: 6 }}><RatingStars value={f.rating} size={14} /></div>}
                    <p style={{ margin: '8px 0 4px', fontSize: 13, color: '#1e293b', whiteSpace: 'pre-wrap' }}>{f.comment}</p>
                    <small style={{ color: '#64748b' }}>By {f.authorName || f.authorEmail || 'HR'} · {fmtDate(f.createdAt)}</small>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                    <button type="button" className="secondary-btn btn-sm" onClick={() => openHistory(f.employeeId)}>History</button>
                    <button type="button" className="danger-btn outline btn-sm" onClick={() => deleteFeedback(f)}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="panel" style={{ padding: 14, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>Employee:</strong>
            <select style={{ ...filterCtl, maxWidth: 340 }} value={historyEmpId} onChange={e => setHistoryEmpId(Number(e.target.value))}>
              {filteredEmployees.map(e => (
                <option key={e.id} value={e.id}>
                  {e.name}{e.department ? ` (${e.department})` : ''}{e.status.toLowerCase() !== 'active' ? ` · ${e.status}` : ''}
                </option>
              ))}
            </select>
            <button type="button" className="secondary-btn btn-sm" onClick={() => setKpiModal({ open: true, item: null })}>+ Assign KPI</button>
            <button type="button" className="secondary-btn btn-sm" onClick={() => setFeedbackModal(true)}>+ Add Feedback</button>
            <button type="button" className="primary-btn btn-sm" onClick={() => setReviewModal({ open: true, item: null })}>+ New Evaluation</button>
          </div>
          <EmployeeHistoryPanel
            employeeId={historyEmpId}
            refreshKey={historyRefresh}
            onEditReview={r => setReviewModal({ open: true, item: r })}
            onEditKpi={k => setKpiModal({ open: true, item: k })}
          />
        </div>
      )}

      {kpiModal.open && (
        <KpiModal
          initial={kpiModal.item}
          employees={filteredEmployees}
          defaultEmployeeId={tab === 'History' ? historyEmpId : undefined}
          onClose={() => setKpiModal({ open: false, item: null })}
          onSaved={reloadAll}
          flash={flash}
        />
      )}
      {reviewModal.open && (
        <ReviewModal
          initial={reviewModal.item}
          employees={filteredEmployees}
          defaultEmployeeId={tab === 'History' ? historyEmpId : undefined}
          onClose={() => setReviewModal({ open: false, item: null })}
          onSaved={reloadAll}
          flash={flash}
        />
      )}
      {feedbackModal && (
        <FeedbackModal
          employees={filteredEmployees}
          defaultEmployeeId={tab === 'History' ? historyEmpId : undefined}
          onClose={() => setFeedbackModal(false)}
          onSaved={reloadAll}
          flash={flash}
        />
      )}
    </div>
  );
}

const filterCtl: React.CSSProperties = {
  height: 36,
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  padding: '0 10px',
  fontSize: 13,
  background: '#fff',
  width: '100%',
  boxSizing: 'border-box',
};
