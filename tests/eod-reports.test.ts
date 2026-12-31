import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbClient, PreparedStatement } from '@/db';

const { sendCompanyEmailMock } = vi.hoisted(() => ({
  sendCompanyEmailMock: vi.fn(),
}));

vi.mock('@/app/lib/email/sender', () => ({
  platformProvider: () => 'smtp',
  sendCompanyEmail: sendCompanyEmailMock,
  describeSender: () => ({ ready: true, mode: 'platform', label: 'SMTP' }),
  getSender: async () => ({ mode: 'platform' }),
}));

import {
  EMAIL_RE,
  TIME_RE,
  isValidTimeZone,
  localNow,
  schedulerTick,
  type EodRuntime,   
} from '@/app/lib/reports/eod';
import { POST as cronPost } from '@/app/api/reports/eod/cron/route';
import { eodRuntime } from '@/app/lib/reports/eod-auth';

type MockLogRow = {
  id: number;
  company_id: number;
  report_date: string;
  kind: string;
  status: string;
  attempt: number;
  created_at: number;  
};

function createMockDb(opts: {
  companyRow: Record<string, unknown>;
  logs?: MockLogRow[];
  weekendDays?: number[];
  holidayName?: string | null;
}): { db: DbClient; logs: MockLogRow[] } {
  const logs: MockLogRow[] = [...(opts.logs || [])];
  let nextLogId = 100;

  const execSql = (sql: string, params: unknown[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('INSERT INTO app_settings')) {
      return { results: [], success: true, meta: { changes: 1, last_row_id: 0 } };
    }
    if (q.includes('FROM companies c LEFT JOIN eod_report_settings s')) {
      return { results: [opts.companyRow], success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    if (q.includes('FROM eod_report_log') && q.includes('SELECT status, attempt, created_at')) {
      const [cid, date, k1, k2] = params as [number, string, string, string];
      const matched = logs
        .filter(l => l.company_id === cid && l.report_date === date && (l.kind === k1 || l.kind === k2))
        .sort((a, b) => b.created_at - a.created_at);
      return { results: matched, success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    if (q.includes('FROM holidays')) {
      return {
        results: opts.holidayName ? [{ name: opts.holidayName }] : [],
        success: true,
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (q.includes("rule_key = 'attendance.weekend_days'")) {
      return {
        results: [{ rule_value: JSON.stringify(opts.weekendDays ?? [6, 0]) }],
        success: true,
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (q.startsWith('SELECT id, name FROM companies')) {
      return {
        results: [{ id: opts.companyRow.id, name: opts.companyRow.company_name }],
        success: true,
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (q.includes('FROM employees e LEFT JOIN designations d')) {
      return {
        results: [{ id: 1, employee_code: 'EMP-1', full_name: 'Test Employee', department: 'Ops', designation: 'Staff' }],
        success: true,
        meta: { changes: 0, last_row_id: 0 },
      };
    }
    if (q.includes('FROM leave_requests')) {
      return { results: [], success: true, meta: { changes: 0, last_row_id: 0 } };
    }
    if (q.startsWith('INSERT INTO eod_report_log')) {
      const [companyId, reportDate, kind, status, , , , , , , attempt] = params as [
        number,
        string,
        string,
        string,
        unknown,
        unknown,
        unknown,
        unknown,
        unknown,
        unknown,
        number,
      ];
      const id = ++nextLogId;
      logs.push({
        id,
        company_id: companyId,
        report_date: reportDate,
        kind,
        status,
        attempt: Number(attempt ?? 1),
        created_at: Date.now(),
      });
      return { results: [], success: true, meta: { changes: 1, last_row_id: id } };
    }
    return { results: [], success: true, meta: { changes: 0, last_row_id: 0 } };
  };

  const makeStmt = (sql: string, bound: unknown[] = []): PreparedStatement => ({
    _sql: sql,
    _params: bound,
    bind(...values: unknown[]) {
      return makeStmt(sql, values);
    },
    async first<T = Record<string, unknown>>() {
      const res = execSql(sql, bound);
      return (res.results[0] ?? null) as T | null;
    },
    async all<T = Record<string, unknown>>() {
      return execSql(sql, bound) as { results: T[]; success: boolean; meta: { changes: number; last_row_id: number } };
    },
    async run() {
      return execSql(sql, bound);
    },
  });

  const db: DbClient = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch<T = Record<string, unknown>>(stmts: PreparedStatement[]) {
      return Promise.all(stmts.map(s => s.run())) as unknown as Promise<import('@/db').DbResult<T>[]>;
    },
    async exec() { },
  };

  return { db, logs };
}

describe('EOD & Daily Attendance Email Scheduler', () => {
  beforeEach(() => {
    sendCompanyEmailMock.mockReset();
    sendCompanyEmailMock.mockResolvedValue({
      status: 'sent',
      provider: 'smtp',
      accepted: 1,
      failed: 0,
      results: [{ to: 'admin@example.com', ok: true }],
      message: 'Delivered',
    });
  });

  it('validates time, email, and timezone helpers', () => {
    expect(TIME_RE.test('09:30')).toBe(true);
    expect(TIME_RE.test('24:00')).toBe(false);
    expect(EMAIL_RE.test('admin@company.com')).toBe(true);
    expect(EMAIL_RE.test('invalid-email')).toBe(false);
    expect(isValidTimeZone('Asia/Karachi')).toBe(true);
    expect(isValidTimeZone('Invalid/Zone')).toBe(false);
  });

  it('sends morning & evening attendance reports in company timezone and prevents duplicates', async () => {
    // Friday 2026-12-18 19:05 Asia/Karachi = 14:05 UTC
    const now = Date.parse('2026-12-18T14:05:00Z');
    const local = localNow('Asia/Karachi', now);
    expect(local).toEqual({ date: '2026-12-18', time: '19:05' });

    const { db, logs } = createMockDb({
      companyRow: {
        id: 2,
        company_name: 'Test Co',
        enabled: 0,
        send_time: '19:00',
        send_time_2: null,
        attendance_report_enabled: 1,
        morning_report_time: '11:00',
        evening_report_time: '19:00',
        timezone: 'Asia/Karachi',
        recipients: 'admin@example.com',
        send_on_non_working_days: 0,
        updated_by: 'admin@example.com',
        updated_at: Date.parse('2026-12-17T08:00:00Z'),
      },
      weekendDays: [6, 0],
    });

    const rt: EodRuntime = { DB: db, SMTP_HOST: 'smtp.test', SMTP_USER: 'u', SMTP_PASS: 'p' };

    const first = await schedulerTick(rt, now);
    expect(first).toEqual([
      { companyId: 2, action: 'sent (2@11:00:morning)' },
      { companyId: 2, action: 'sent (2@19:00:evening)' },
    ]);
    expect(sendCompanyEmailMock).toHaveBeenCalledTimes(2);
    expect(logs.map(l => l.kind)).toEqual(['morning_scheduled', 'evening_scheduled']);

    // Second tick on the same day must not send duplicates
    const second = await schedulerTick(rt, now + 5 * 60 * 1000);
    expect(second).toEqual([
      { companyId: 2, action: 'done (2@11:00:morning)' },
      { companyId: 2, action: 'done (2@19:00:evening)' },
    ]);
    expect(sendCompanyEmailMock).toHaveBeenCalledTimes(2);
  });

  it('skips weekends/holidays when sendOnNonWorkingDays is false and logs skipped', async () => {
    // Saturday 2026-12-19 19:05 Asia/Karachi = 14:05 UTC
    const now = Date.parse('2026-12-19T14:05:00Z');
    const { db, logs } = createMockDb({
      companyRow: {
        id: 2,
        company_name: 'Test Co',
        enabled: 0,
        send_time: '19:00',
        send_time_2: null,
        attendance_report_enabled: 1,
        morning_report_time: '11:00',
        evening_report_time: '19:00',
        timezone: 'Asia/Karachi',
        recipients: 'admin@example.com',
        send_on_non_working_days: 0,
        updated_by: 'admin@example.com',
        updated_at: Date.parse('2026-12-17T08:00:00Z'),
      },
      weekendDays: [6, 0],
    });

    const rt: EodRuntime = { DB: db, SMTP_HOST: 'smtp.test', SMTP_USER: 'u', SMTP_PASS: 'p' };
    const outcomes = await schedulerTick(rt, now);
    expect(outcomes).toEqual([
      { companyId: 2, action: 'skipped, non-working day (2@11:00:morning)' },
      { companyId: 2, action: 'skipped, non-working day (2@19:00:evening)' },
    ]);
    expect(sendCompanyEmailMock).not.toHaveBeenCalled();
    expect(logs.every(l => l.status === 'skipped')).toBe(true);
  });

  it('enforces retry cooldown (15m) and stops after 3 failed attempts', async () => {
    const now = Date.parse('2026-12-18T14:05:00Z');
    const { db } = createMockDb({
      companyRow: {
        id: 2,
        company_name: 'Test Co',
        enabled: 0,
        send_time: '19:00',
        send_time_2: null,
        attendance_report_enabled: 1,
        morning_report_time: '11:00',
        evening_report_time: '19:00',
        timezone: 'Asia/Karachi',
        recipients: 'admin@example.com',
        send_on_non_working_days: 0,
        updated_by: 'admin@example.com',
        updated_at: Date.parse('2026-12-17T08:00:00Z'),
      },
      logs: [
        { id: 1, company_id: 2, report_date: '2026-12-18', kind: 'morning_scheduled', status: 'failed', attempt: 1, created_at: now - 5 * 60 * 1000 },
        { id: 2, company_id: 2, report_date: '2026-12-18', kind: 'evening_scheduled', status: 'failed', attempt: 1, created_at: now - 40 * 60 * 1000 },
        { id: 3, company_id: 2, report_date: '2026-12-18', kind: 'evening_retry', status: 'failed', attempt: 2, created_at: now - 25 * 60 * 1000 },
        { id: 4, company_id: 2, report_date: '2026-12-18', kind: 'evening_retry', status: 'failed', attempt: 3, created_at: now - 20 * 60 * 1000 },
      ],
    });

    const rt: EodRuntime = { DB: db, SMTP_HOST: 'smtp.test', SMTP_USER: 'u', SMTP_PASS: 'p' };
    const outcomes = await schedulerTick(rt, now);
    expect(outcomes).toEqual([
      { companyId: 2, action: 'waiting to retry (2@11:00:morning)' },
      { companyId: 2, action: 'gave up (2@19:00:evening)' },
    ]);
    expect(sendCompanyEmailMock).not.toHaveBeenCalled();
  });

  it('enforces Bearer EOD_CRON_SECRET on POST /api/reports/eod/cron', async () => {
    const prev = process.env.EOD_CRON_SECRET;
    try {
      delete process.env.EOD_CRON_SECRET;
      const missingRes = await cronPost(new Request('http://localhost/api/reports/eod/cron', { method: 'POST' }));
      expect(missingRes.status).toBe(503);

      process.env.EOD_CRON_SECRET = 'test-cron-secret';
      expect(eodRuntime.EOD_CRON_SECRET).toBe('test-cron-secret');
      const badRes = await cronPost(
        new Request('http://localhost/api/reports/eod/cron', {
          method: 'POST',
          headers: { Authorization: 'Bearer wrong-secret' },
        }),
      );
      expect(badRes.status).toBe(401);
    } finally {
      if (prev !== undefined) process.env.EOD_CRON_SECRET = prev;
      else delete process.env.EOD_CRON_SECRET;
    }
  });
});
