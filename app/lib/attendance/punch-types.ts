/**
 * The ONE rule for deciding whether a punch is IN or OUT. Used by the server (when a punch arrives),
 * the live feed and the Excel export, so all three always agree.
 *
 * Office hours: 9:00 AM to 6:00 PM (Pakistan time). IN/OUT is decided by the TIME of the punch:
 *  - Punch before 1:30 PM               → IN   (arriving, e.g. 9:00 AM)
 *  - Punch from 1:30 PM onwards         → OUT  (leaving, e.g. 6:00 PM)
 *  - Exception: the person's FIRST punch of the day between 1:30 PM and 4:00 PM is a late
 *    (half-day) arrival → IN.
 *  - Repeat scans: the same person scanning again within 5 minutes keeps the same type
 *    (e.g. 09:13:47 and 09:13:54 → both IN) and does not change the attendance record.
 *  - Every day is separate. A missed checkout yesterday never affects today.
 *
 * To change office hours, edit the numbers below.
 */

export const SHIFT_START = '09:00';          // office start (used for wording only)
export const SHIFT_END = '18:00';            // office end   (used for wording only)
export const IN_OUT_CUTOFF = '13:30';        // before this = IN, from this = OUT
export const LATE_ARRIVAL_LIMIT = '16:00';   // a first punch of the day before this time = IN
export const REPEAT_SCAN_WINDOW_MS = 5 * 60 * 1000; // 5 minutes

export type PunchType = 'IN' | 'OUT';
export type PunchSchedule = { shiftStart: string; shiftEnd: string };

const PK_OFFSET_MS = 5 * 60 * 60 * 1000; // Pakistan is UTC+5 all year (no daylight saving)
const DAY_MS = 24 * 60 * 60 * 1000;

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** YYYY-MM-DD in Pakistan time. */
export function karachiDay(ms: number) {
  return dayFormat.format(new Date(ms));
}

function toMinutes(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes since midnight, Pakistan time. */
export function karachiMinuteOfDay(ms: number) {
  return Math.floor((((ms + PK_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS / 60000);
}

/** Work-date for a punch in a company shift; post-midnight punches belong to an overnight shift's start date. */
export function workDateForPunch(ms: number, schedule?: PunchSchedule) {
  const date = karachiDay(ms);
  if (!schedule) return date;
  const start = toMinutes(schedule.shiftStart);
  const end = toMinutes(schedule.shiftEnd);
  const minute = karachiMinuteOfDay(ms);
  if (end <= start && minute < end) {
    const previous = new Date(`${date}T00:00:00.000Z`);
    previous.setUTCDate(previous.getUTCDate() - 1);
    return previous.toISOString().slice(0, 10);
  }
  return date;
}

/**
 * Returns the rows sorted OLDEST first, each with `punch_type` (IN/OUT) and `repeat_scan`
 * (true when it was a duplicate scan within the repeat window).
 */
export function assignPunchTypes<T extends { punched_at: number }>(
  rows: T[],
  personKey: (row: T) => string,
  schedule?: PunchSchedule,
): (T & { punch_type: PunchType; repeat_scan: boolean })[] {
  const cutoff = toMinutes(IN_OUT_CUTOFF);
  const lateLimit = toMinutes(LATE_ARRIVAL_LIMIT);
  const sorted = [...rows].sort((a, b) => a.punched_at - b.punched_at);
  const state = new Map<string, { day: string; type: PunchType; lastAt: number }>();

  return sorted.map(row => {
    const key = personKey(row) || 'unknown';
    const day = workDateForPunch(row.punched_at, schedule);
    const prev = state.get(key);
    const sameDay = Boolean(prev && prev.day === day);

    let type: PunchType;
    let repeat = false;
    if (sameDay && row.punched_at - prev!.lastAt < REPEAT_SCAN_WINDOW_MS) {
      type = prev!.type;
      repeat = true;
    } else {
      if (schedule) type = sameDay ? 'OUT' : 'IN';
      else {
        const minute = karachiMinuteOfDay(row.punched_at);
        if (minute < cutoff) type = 'IN';
        else if (!sameDay && minute < lateLimit) type = 'IN'; // first punch of the day, late arrival
        else type = 'OUT';
      }
    }

    state.set(key, { day, type, lastAt: row.punched_at });
    return { ...row, punch_type: type, repeat_scan: repeat };
  });
}
