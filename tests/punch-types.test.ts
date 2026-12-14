import { describe, expect, it } from 'vitest';
import { assignPunchTypes, karachiDay, workDateForPunch } from '@/app/lib/attendance/punch-types';

describe('biometric punch classification', () => {
  it('assigns IN before cutoff, OUT after cutoff, and flags repeat scans within 5 minutes', () => {
    const morning = Date.parse('2026-12-14T09:05:00+05:00');
    const repeat = Date.parse('2026-12-14T09:06:30+05:00');
    const evening = Date.parse('2026-12-14T18:02:00+05:00');

    const res = assignPunchTypes(
      [
        { id: 1, punched_at: morning, emp: 'E1' },
        { id: 2, punched_at: repeat, emp: 'E1' },
        { id: 3, punched_at: evening, emp: 'E1' },
      ],
      r => r.emp,
    );

    expect(res[0].punch_type).toBe('IN');
    expect(res[0].repeat_scan).toBe(false);
    expect(res[1].punch_type).toBe('IN');
    expect(res[1].repeat_scan).toBe(true);
    expect(res[2].punch_type).toBe('OUT');
    expect(res[2].repeat_scan).toBe(false);
  });

  it('treats first punch between 13:30 and 16:00 as late IN', () => {
    const lateFirst = Date.parse('2026-12-14T14:15:00+05:00');
    const res = assignPunchTypes([{ id: 1, punched_at: lateFirst, emp: 'E2' }], r => r.emp);
    expect(res[0].punch_type).toBe('IN');
  });

  it('maps post-midnight punches on overnight shifts to the previous work date', () => {
    const postMidnight = Date.parse('2026-12-15T01:30:00+05:00');
    expect(karachiDay(postMidnight)).toBe('2026-12-15');
    expect(workDateForPunch(postMidnight, { shiftStart: '21:00', shiftEnd: '06:00' })).toBe('2026-12-14');
    expect(workDateForPunch(postMidnight, { shiftStart: '09:00', shiftEnd: '18:00' })).toBe('2026-12-15');
  });
});
