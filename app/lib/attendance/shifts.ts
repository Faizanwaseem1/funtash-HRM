export type CompanyShift = {
  id: string;
  name: string;
  start: string; // HH:MM (24h)
  end: string;   // HH:MM (24h)
};

export const SHIFT_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function fmtShift12h(hhmm: string): string {
  if (!SHIFT_TIME_RE.test(hhmm)) return hhmm;
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${suffix}`;
}

export function normalizeCompanyShifts(raw: unknown): { ok: true; shifts: CompanyShift[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Shifts must be a list.' };
  }
  if (raw.length > 20) {
    return { ok: false, error: 'A company can have at most 20 shifts.' };
  }
  const seenIds = new Set<string>();
  const shifts: CompanyShift[] = [];

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') {
      return { ok: false, error: 'Invalid shift entry.' };
    }
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const start = typeof item.start === 'string' ? item.start.trim() : '';
    const end = typeof item.end === 'string' ? item.end.trim() : '';
    if (!name || name.length > 60) {
      return { ok: false, error: 'Each shift must have a name (1–60 characters).' };
    }
    if (!SHIFT_TIME_RE.test(start) || !SHIFT_TIME_RE.test(end)) {
      return { ok: false, error: `Shift "${name}" must have valid start and end times (HH:MM).` };
    }
    const baseId =
      (typeof item.id === 'string' && item.id.trim()) ||
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') ||
      `shift-${i + 1}`;
    let id = baseId.slice(0, 48);
    let n = 2;
    while (seenIds.has(id)) {
      id = `${baseId.slice(0, 42)}-${n++}`;
    }
    seenIds.add(id);
    shifts.push({ id, name, start, end });
  }

  return { ok: true, shifts };
}
