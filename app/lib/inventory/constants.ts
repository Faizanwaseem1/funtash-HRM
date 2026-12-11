/** Inventory shared constants and date helpers (Asia/Karachi). */

export const ITEM_STATUSES = ['available', 'allocated', 'under_repair', 'retired', 'lost'] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const ITEM_CONDITIONS = ['new', 'good', 'fair', 'damaged'] as const;
export type ItemCondition = (typeof ITEM_CONDITIONS)[number];

export const RETURN_REASONS = ['resigned', 'replaced', 'damaged', 'not needed', 'lost', 'other'] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

export const karachiToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

/** Days until yyyy-mm-dd in Karachi calendar. Negative = past. Null = no date. */
export function daysUntilKarachi(isoDate: string | null | undefined): number | null {
  const d = String(isoDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const today = karachiToday();
  const t0 = Date.parse(`${today}T00:00:00+05:00`);
  const t1 = Date.parse(`${d}T00:00:00+05:00`);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return null;
  return Math.round((t1 - t0) / 86_400_000);
}

export type ExpiryBadge = 'expired' | 'expiring' | null;

/** Badge only — never changes status. No date = never expired. */
export function expiryBadge(warranty?: string | null, validity?: string | null): ExpiryBadge {
  const days = [daysUntilKarachi(warranty), daysUntilKarachi(validity)].filter((n): n is number => n != null);
  if (!days.length) return null;
  const soonest = Math.min(...days);
  if (soonest < 0) return 'expired';
  if (soonest <= 30) return 'expiring';
  return null;
}

export function prefixFromName(name: string) {
  const parts = String(name || 'X')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return 'XX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase().padEnd(2, 'X');
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
