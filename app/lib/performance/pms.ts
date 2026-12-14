import type { DbClient } from '@/db';
import { RATING_LABELS } from '@/app/lib/employees/inactivation';

export { RATING_LABELS };

export const KPI_CATEGORIES = [
  'Delivery',
  'Quality',
  'Leadership',
  'Attendance & Discipline',
  'Sales & Growth',
  'Learning & Upskilling',
] as const;

export const KPI_STATUSES = ['draft', 'active', 'achieved', 'missed', 'cancelled'] as const;
export type KpiStatus = (typeof KPI_STATUSES)[number];

export const REVIEW_TYPES = ['probation', 'monthly', 'quarterly', 'annual', 'ad_hoc'] as const;
export type ReviewType = (typeof REVIEW_TYPES)[number];

export const REVIEW_TYPE_LABELS: Record<ReviewType, string> = {
  probation: 'Probation',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
  ad_hoc: 'Ad-hoc',
};

export const REVIEW_STATUSES = ['draft', 'submitted', 'acknowledged', 'finalized'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const FEEDBACK_KINDS = ['praise', 'coaching', 'feedback', 'milestone', 'warning'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_VISIBILITY = ['shared', 'private_hr'] as const;
export type FeedbackVisibility = (typeof FEEDBACK_VISIBILITY)[number];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function todayPk(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}

export function currentQuarterLabel(): string {
  const today = todayPk();
  const [y, m] = today.split('-').map(Number);
  const q = Math.ceil((m || 1) / 3);
  return `${y}-Q${q}`;
}

export type KpiItem = {
  id: number;
  companyId: number;
  companyName: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string;
  designation: string;
  title: string;
  description: string;
  category: string;
  periodLabel: string;
  targetValue: string;
  actualValue: string;
  weight: number;
  progress: number;
  status: KpiStatus;
  dueDate: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
};

export type ReviewItem = {
  id: number;
  companyId: number;
  companyName: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string;
  designation: string;
  reviewerEmployeeId: number | null;
  reviewerName: string;
  reviewerEmail: string;
  reviewType: ReviewType;
  periodLabel: string;
  reviewDate: string;
  overallRating: number | null;
  kpiScore: number | null;
  attendanceScore: number | null;
  strengths: string;
  improvements: string;
  managerFeedback: string;
  selfAssessment: string;
  goalsNextPeriod: string;
  status: ReviewStatus;
  acknowledgedAt: number | null;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
};

export type FeedbackItem = {
  id: number;
  companyId: number;
  companyName: string;
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string;
  reviewId: number | null;
  kind: FeedbackKind;
  rating: number | null;
  comment: string;
  visibility: FeedbackVisibility;
  authorName: string;
  authorEmail: string;
  createdAt: number;
};

export type StatusPerformanceEntry = {
  id: number;
  status: string;
  reason: string;
  lastWorkingDay: string | null;
  rating: number | null;
  notes: string;
  by: string;
  at: number;
};

export function computeWeightedKpiScore(kpis: Pick<KpiItem, 'weight' | 'progress' | 'status'>[]): number | null {
  const active = kpis.filter(k => k.status !== 'cancelled');
  if (!active.length) return null;
  const totalWeight = active.reduce((s, k) => s + Math.max(1, Number(k.weight) || 1), 0);
  const weighted = active.reduce((s, k) => s + Math.min(100, Math.max(0, Number(k.progress) || 0)) * Math.max(1, Number(k.weight) || 1), 0);
  return Math.round(weighted / totalWeight);
}

export function mapKpiRow(r: Record<string, unknown>): KpiItem {
  return {
    id: Number(r.id),
    companyId: Number(r.company_id),
    companyName: String(r.company_name || ''),
    employeeId: Number(r.employee_id),
    employeeCode: String(r.employee_code || ''),
    employeeName: String(r.employee_name || ''),
    department: String(r.department || ''),
    designation: String(r.designation_name || ''),
    title: String(r.title || ''),
    description: String(r.description || ''),
    category: String(r.category || 'Delivery'),
    periodLabel: String(r.period_label || ''),
    targetValue: String(r.target_value || ''),
    actualValue: String(r.actual_value || ''),
    weight: Number(r.weight ?? 25),
    progress: Number(r.progress ?? 0),
    status: (KPI_STATUSES.includes(String(r.status) as KpiStatus) ? String(r.status) : 'active') as KpiStatus,
    dueDate: String(r.due_date || ''),
    createdBy: String(r.created_by || ''),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

export function mapReviewRow(r: Record<string, unknown>): ReviewItem {
  return {
    id: Number(r.id),
    companyId: Number(r.company_id),
    companyName: String(r.company_name || ''),
    employeeId: Number(r.employee_id),
    employeeCode: String(r.employee_code || ''),
    employeeName: String(r.employee_name || ''),
    department: String(r.department || ''),
    designation: String(r.designation_name || ''),
    reviewerEmployeeId: r.reviewer_employee_id == null ? null : Number(r.reviewer_employee_id),
    reviewerName: String(r.reviewer_name || ''),
    reviewerEmail: String(r.reviewer_email || ''),
    reviewType: (REVIEW_TYPES.includes(String(r.review_type) as ReviewType) ? String(r.review_type) : 'quarterly') as ReviewType,
    periodLabel: String(r.period_label || ''),
    reviewDate: String(r.review_date || ''),
    overallRating: r.overall_rating == null ? null : Number(r.overall_rating),
    kpiScore: r.kpi_score == null ? null : Number(r.kpi_score),
    attendanceScore: r.attendance_score == null ? null : Number(r.attendance_score),
    strengths: String(r.strengths || ''),
    improvements: String(r.improvements || ''),
    managerFeedback: String(r.manager_feedback || ''),
    selfAssessment: String(r.self_assessment || ''),
    goalsNextPeriod: String(r.goals_next_period || ''),
    status: (REVIEW_STATUSES.includes(String(r.status) as ReviewStatus) ? String(r.status) : 'draft') as ReviewStatus,
    acknowledgedAt: r.acknowledged_at == null ? null : Number(r.acknowledged_at),
    createdBy: String(r.created_by || ''),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

export function mapFeedbackRow(r: Record<string, unknown>): FeedbackItem {
  return {
    id: Number(r.id),
    companyId: Number(r.company_id),
    companyName: String(r.company_name || ''),
    employeeId: Number(r.employee_id),
    employeeCode: String(r.employee_code || ''),
    employeeName: String(r.employee_name || ''),
    department: String(r.department || ''),
    reviewId: r.review_id == null ? null : Number(r.review_id),
    kind: (FEEDBACK_KINDS.includes(String(r.kind) as FeedbackKind) ? String(r.kind) : 'feedback') as FeedbackKind,
    rating: r.rating == null ? null : Number(r.rating),
    comment: String(r.comment || ''),
    visibility: String(r.visibility) === 'private_hr' ? 'private_hr' : 'shared',
    authorName: String(r.author_name || ''),
    authorEmail: String(r.author_email || ''),
    createdAt: Number(r.created_at),
  };
}

export function validateKpiInput(b: Record<string, unknown>) {
  const employeeId = Number(b.employeeId);
  const title = String(b.title ?? '').trim().slice(0, 191);
  const description = String(b.description ?? '').trim().slice(0, 2000);
  const category = String(b.category ?? 'Delivery').trim().slice(0, 64) || 'Delivery';
  const periodLabel = String(b.periodLabel ?? '').trim().slice(0, 64);
  const targetValue = String(b.targetValue ?? '').trim().slice(0, 128);
  const actualValue = String(b.actualValue ?? '').trim().slice(0, 128);
  const weight = Math.round(Number(b.weight ?? 25));
  const progress = Math.round(Number(b.progress ?? 0));
  const status = String(b.status ?? 'active').trim().toLowerCase() as KpiStatus;
  const dueDate = String(b.dueDate ?? '').trim();

  if (!Number.isInteger(employeeId) || employeeId < 1) return { ok: false as const, error: 'Select an employee.' };
  if (!title) return { ok: false as const, error: 'KPI title is required.' };
  if (!periodLabel) return { ok: false as const, error: 'Period label is required (e.g. 2026-Q4).' };
  if (!Number.isFinite(weight) || weight < 1 || weight > 100) return { ok: false as const, error: 'Weight must be between 1 and 100.' };
  if (!Number.isFinite(progress) || progress < 0 || progress > 100) return { ok: false as const, error: 'Progress must be between 0 and 100.' };
  if (!KPI_STATUSES.includes(status)) return { ok: false as const, error: 'Invalid KPI status.' };
  if (dueDate && !DATE_RE.test(dueDate)) return { ok: false as const, error: 'Invalid due date.' };

  return {
    ok: true as const,
    value: {
      employeeId, title, description, category, periodLabel,
      targetValue, actualValue, weight, progress, status, dueDate: dueDate || null,
    },
  };
}

export function validateReviewInput(b: Record<string, unknown>) {
  const employeeId = Number(b.employeeId);
  const reviewType = String(b.reviewType ?? 'quarterly').trim().toLowerCase() as ReviewType;
  const periodLabel = String(b.periodLabel ?? '').trim().slice(0, 64);
  const reviewDate = String(b.reviewDate ?? todayPk()).trim();
  const status = String(b.status ?? 'draft').trim().toLowerCase() as ReviewStatus;
  const overallRating = b.overallRating === '' || b.overallRating == null ? null : Number(b.overallRating);
  const kpiScore = b.kpiScore === '' || b.kpiScore == null ? null : Math.round(Number(b.kpiScore));
  const attendanceScore = b.attendanceScore === '' || b.attendanceScore == null ? null : Math.round(Number(b.attendanceScore));
  const reviewerEmployeeId = b.reviewerEmployeeId === '' || b.reviewerEmployeeId == null ? null : Number(b.reviewerEmployeeId);

  if (!Number.isInteger(employeeId) || employeeId < 1) return { ok: false as const, error: 'Select an employee.' };
  if (!REVIEW_TYPES.includes(reviewType)) return { ok: false as const, error: 'Invalid review type.' };
  if (!periodLabel) return { ok: false as const, error: 'Review period is required (e.g. 2026-Q4).' };
  if (!DATE_RE.test(reviewDate)) return { ok: false as const, error: 'Invalid review date.' };
  if (!REVIEW_STATUSES.includes(status)) return { ok: false as const, error: 'Invalid review status.' };
  if (overallRating !== null && (!Number.isInteger(overallRating) || overallRating < 1 || overallRating > 5)) {
    return { ok: false as const, error: 'Overall rating must be between 1 and 5.' };
  }
  if (status !== 'draft' && overallRating === null) {
    return { ok: false as const, error: 'Select a rating (1–5) before submitting or finalizing the evaluation.' };
  }
  if (kpiScore !== null && (!Number.isFinite(kpiScore) || kpiScore < 0 || kpiScore > 100)) {
    return { ok: false as const, error: 'KPI score must be between 0 and 100.' };
  }
  if (attendanceScore !== null && (!Number.isFinite(attendanceScore) || attendanceScore < 0 || attendanceScore > 100)) {
    return { ok: false as const, error: 'Attendance score must be between 0 and 100.' };
  }

  return {
    ok: true as const,
    value: {
      employeeId,
      reviewerEmployeeId: reviewerEmployeeId && Number.isInteger(reviewerEmployeeId) && reviewerEmployeeId > 0 && reviewerEmployeeId !== employeeId ? reviewerEmployeeId : null,
      reviewType,
      periodLabel,
      reviewDate,
      overallRating,
      kpiScore,
      attendanceScore,
      strengths: String(b.strengths ?? '').trim().slice(0, 3000),
      improvements: String(b.improvements ?? '').trim().slice(0, 3000),
      managerFeedback: String(b.managerFeedback ?? '').trim().slice(0, 4000),
      selfAssessment: String(b.selfAssessment ?? '').trim().slice(0, 4000),
      goalsNextPeriod: String(b.goalsNextPeriod ?? '').trim().slice(0, 3000),
      status,
    },
  };
}

export function validateFeedbackInput(b: Record<string, unknown>) {
  const employeeId = Number(b.employeeId);
  const reviewId = b.reviewId === '' || b.reviewId == null ? null : Number(b.reviewId);
  const kind = String(b.kind ?? 'feedback').trim().toLowerCase() as FeedbackKind;
  const rating = b.rating === '' || b.rating == null ? null : Number(b.rating);
  const comment = String(b.comment ?? '').trim().slice(0, 3000);
  const visibility = String(b.visibility ?? 'shared').trim().toLowerCase() as FeedbackVisibility;

  if (!Number.isInteger(employeeId) || employeeId < 1) return { ok: false as const, error: 'Select an employee.' };
  if (!FEEDBACK_KINDS.includes(kind)) return { ok: false as const, error: 'Invalid feedback type.' };
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) {
    return { ok: false as const, error: 'Rating must be between 1 and 5.' };
  }
  if (!comment) return { ok: false as const, error: 'Feedback comment is required.' };
  if (!FEEDBACK_VISIBILITY.includes(visibility)) return { ok: false as const, error: 'Invalid visibility option.' };

  return {
    ok: true as const,
    value: {
      employeeId,
      reviewId: reviewId && Number.isInteger(reviewId) && reviewId > 0 ? reviewId : null,
      kind,
      rating,
      comment,
      visibility,
    },
  };
}

export async function loadEmployeeSnapshot(db: DbClient, employeeId: number) {
  return db.prepare(
    `SELECT e.id, e.company_id, e.full_name, e.employee_code, e.department, e.reporting_manager_id,
            e.status, d.name AS designation_name, c.name AS company_name, m.full_name AS manager_name,
            m.working_email AS manager_email
       FROM employees e
       LEFT JOIN designations d ON d.id = e.designation_id
       LEFT JOIN companies c ON c.id = e.company_id
       LEFT JOIN employees m ON m.id = e.reporting_manager_id
      WHERE e.id = ?`,
  ).bind(employeeId).first<Record<string, unknown>>();
}

export async function fetchEmployeeHistory(
  db: DbClient,
  employeeId: number,
  opts: { includePrivate: boolean },
) {
  const [kpiRes, revRes, fbRes, statusRes] = await Promise.all([
    db.prepare(
      `SELECT k.*, e.full_name AS employee_name, e.employee_code, e.department, d.name AS designation_name, c.name AS company_name
         FROM performance_kpis k
         JOIN employees e ON e.id = k.employee_id
         LEFT JOIN designations d ON d.id = e.designation_id
         LEFT JOIN companies c ON c.id = k.company_id
        WHERE k.employee_id = ?
        ORDER BY k.period_label DESC, k.updated_at DESC`,
    ).bind(employeeId).all<Record<string, unknown>>(),
    db.prepare(
      `SELECT r.*, e.full_name AS employee_name, e.employee_code, e.department, d.name AS designation_name, c.name AS company_name,
              m.full_name AS reviewer_name
         FROM performance_reviews r
         JOIN employees e ON e.id = r.employee_id
         LEFT JOIN designations d ON d.id = e.designation_id
         LEFT JOIN companies c ON c.id = r.company_id
         LEFT JOIN employees m ON m.id = r.reviewer_employee_id
        WHERE r.employee_id = ?
        ORDER BY r.review_date DESC, r.id DESC`,
    ).bind(employeeId).all<Record<string, unknown>>(),
    db.prepare(
      `SELECT f.*, e.full_name AS employee_name, e.employee_code, e.department, c.name AS company_name
         FROM performance_feedback f
         JOIN employees e ON e.id = f.employee_id
         LEFT JOIN companies c ON c.id = f.company_id
        WHERE f.employee_id = ?${opts.includePrivate ? '' : " AND f.visibility = 'shared'"}
        ORDER BY f.created_at DESC, f.id DESC`,
    ).bind(employeeId).all<Record<string, unknown>>(),
    opts.includePrivate
      ? db.prepare(
          `SELECT id, status, reason, last_working_day, performance_rating, performance_notes, changed_by_email, created_at
             FROM employee_status_history
            WHERE employee_id = ? AND performance_rating IS NOT NULL
            ORDER BY created_at DESC, id DESC`,
        ).bind(employeeId).all<Record<string, unknown>>()
      : Promise.resolve({ results: [] as Record<string, unknown>[] }),
  ]);

  const kpis = (kpiRes.results ?? []).map(mapKpiRow);
  const reviews = (revRes.results ?? []).map(mapReviewRow);
  const feedback = (fbRes.results ?? []).map(mapFeedbackRow);
  const statusAssessments: StatusPerformanceEntry[] = (statusRes.results ?? []).map(r => ({
    id: Number(r.id),
    status: String(r.status || ''),
    reason: String(r.reason || ''),
    lastWorkingDay: r.last_working_day ? String(r.last_working_day) : null,
    rating: r.performance_rating == null ? null : Number(r.performance_rating),
    notes: String(r.performance_notes || ''),
    by: String(r.changed_by_email || ''),
    at: Number(r.created_at),
  }));

  const ratedReviews = reviews.filter(r => r.overallRating != null);
  const avgRating = ratedReviews.length
    ? Number((ratedReviews.reduce((s, r) => s + Number(r.overallRating || 0), 0) / ratedReviews.length).toFixed(2))
    : null;

  return {
    kpis,
    reviews,
    feedback,
    statusAssessments,
    summary: {
      totalKpis: kpis.length,
      kpiScore: computeWeightedKpiScore(kpis),
      totalReviews: reviews.length,
      latestRating: ratedReviews[0]?.overallRating ?? null,
      avgRating,
      feedbackCount: feedback.length,
    },
  };
}
