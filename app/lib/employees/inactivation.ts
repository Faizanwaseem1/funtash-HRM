import type { DbClient } from '@/db';
/** Reasons offered when an employee is marked inactive. */
export const INACTIVE_REASONS = ['Resigned', 'Terminated', 'Contract ended', 'Absconded', 'Retired', 'Other'] as const;

export const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Below average',
  3: 'Average',
  4: 'Good',
  5: 'Excellent',
};

export type Inactivation = {
  reason: string;
  lastWorkingDay: string;
  rating: number;
  notes: string;
};

/** Validates what the browser sent. Reason, rating and performance notes are required. */
export function readInactivation(raw: unknown): { ok: true; value: Inactivation } | { ok: false; error: string } {
  const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const reason = String(x.reason ?? '').trim().slice(0, 200);
  const rating = Number(x.rating);
  const notes = String(x.notes ?? '').trim().slice(0, 2000);
  const lwd = String(x.lastWorkingDay ?? '').trim();
  if (!reason || reason === 'Other' || reason === 'Other:') return { ok: false, error: 'Choose the reason for marking the employee inactive.' };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { ok: false, error: 'Give a performance rating from 1 to 5.' };
  if (!notes) return { ok: false, error: 'Write a few words about the employee\'s performance.' };
  if (lwd && !/^\d{4}-\d{2}-\d{2}$/.test(lwd)) return { ok: false, error: 'Last working day is not a valid date.' };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
  return { ok: true, value: { reason, rating, notes, lastWorkingDay: lwd || today } };
}

/** Writes one history row per employee. `info` is null when re-activating. */
export async function recordStatusChange(
  db: DbClient,
  ids: number[],
  status: 'active' | 'inactive',
  info: Inactivation | null,
  who: { userId: number | null; email: string | null },
) {
  if (!ids.length) return;
  const now = Date.now();
  await db.batch(ids.map(id => db.prepare(
    `INSERT INTO employee_status_history
       (employee_id, status, reason, last_working_day, performance_rating, performance_notes, changed_by, changed_by_email, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, status,
    info ? info.reason : 'Re-activated',
    info ? info.lastWorkingDay : null,
    info ? info.rating : null,
    info ? info.notes : null,
    who.userId, who.email, now,
  )));
}
