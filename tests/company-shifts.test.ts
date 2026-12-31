import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbClient, PreparedStatement } from '@/db';
import { NextResponse } from 'next/server';

const { requireAuthMock, state, mockDb } = vi.hoisted(() => {
  const state = {
    rules: new Map<string, string>(),
  };

  const execSql = (sql: string, params: unknown[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT rule_value FROM company_rules')) {
      const [cid, key] = params as [number, string];
      const val = state.rules.get(`${cid}|${key}`);
      return { first: val ? { rule_value: val } : null, results: val ? [{ rule_value: val }] : [] };
    }
    if (q.startsWith('INSERT INTO company_rules')) {
      const [cid, key, val] = params as [number, string, string];
      state.rules.set(`${cid}|${key}`, val);
      return { first: null, results: [], meta: { changes: 1, last_row_id: 1 } };
    }
    return { first: null, results: [], meta: { changes: 0, last_row_id: 0 } };
  };

  const makeStmt = (sql: string, bound: unknown[] = []): PreparedStatement => ({
    _sql: sql,
    _params: bound,
    bind: (...args: unknown[]) => makeStmt(sql, args),
    first: (async () => execSql(sql, bound).first) as PreparedStatement['first'],
    all: (async () => ({
      results: execSql(sql, bound).results,
      success: true,
      meta: { changes: 0, last_row_id: 0 },
    })) as PreparedStatement['all'],
    run: async () => {
      const m = execSql(sql, bound).meta;
      return {
        success: true,
        results: [],
        meta: { changes: m?.changes ?? 0, last_row_id: m?.last_row_id ?? 0 },
      };
    },
  });

  const mockDb: DbClient = {
    prepare: (sql: string) => makeStmt(sql),
    batch: async () => [],
    exec: async () => {},
  };

  return {
    requireAuthMock: vi.fn(),
    state,
    mockDb,
  };
});

vi.mock('@/app/lib/runtime', () => ({
  getRuntimeEnv: () => ({ DB: mockDb }),
}));

vi.mock('@/app/lib/auth/guard', () => ({
  requireAuth: requireAuthMock,
}));

import { fmtShift12h, normalizeCompanyShifts } from '@/app/lib/attendance/shifts';
import { GET as shiftsGet, PUT as shiftsPut } from '@/app/api/companies/shifts/route';

describe('company shifts', () => {
  beforeEach(() => {
    state.rules.clear();
    requireAuthMock.mockReset();
  });

  it('normalizes and validates named shifts', () => {
    expect(fmtShift12h('14:30')).toBe('02:30 PM');
    expect(normalizeCompanyShifts([{ name: 'Morning', start: '09:00', end: '18:00' }, { name: 'Evening', start: '14:00', end: '23:00' }])).toEqual({
      ok: true,
      shifts: [
        { id: 'morning', name: 'Morning', start: '09:00', end: '18:00' },
        { id: 'evening', name: 'Evening', start: '14:00', end: '23:00' },
      ],
    });
    expect(normalizeCompanyShifts([{ name: '', start: '09:00', end: '18:00' }]).ok).toBe(false);
    expect(normalizeCompanyShifts([{ name: 'Night', start: '25:00', end: '06:00' }]).ok).toBe(false);
  });

  it('enforces company isolation and saves/loads shifts via /api/companies/shifts', async () => {
    requireAuthMock.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
    });
    const empPut = await shiftsPut(
      new Request('https://example.com/api/companies/shifts', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ shifts: [] }),
      }),
    );
    expect(empPut.status).toBe(403);

    requireAuthMock.mockResolvedValue({
      ok: true,
      ctx: {
        user: { id: 5, email: 'hr@example.com', role: 'company_admin', companyId: 10, employeeId: null },
        accessRole: 'company_admin',
      },
    });

    const crossPut = await shiftsPut(
      new Request('https://example.com/api/companies/shifts', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ companyId: 99, shifts: [{ name: 'Morning', start: '09:00', end: '18:00' }] }),
      }),
    );
    expect(crossPut.status).toBe(403);

    const okPut = await shiftsPut(
      new Request('https://example.com/api/companies/shifts', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          shifts: [
            { name: 'Morning', start: '09:00', end: '18:00' },
            { name: 'Evening', start: '14:00', end: '23:00' },
          ],
        }),
      }),
    );
    expect(okPut.status).toBe(200);

    const getRes = await shiftsGet(new Request('https://example.com/api/companies/shifts'));
    const getJson = (await getRes.json()) as { shifts: Array<{ id: string; name: string; start: string; end: string }> };
    expect(getRes.status).toBe(200);
    expect(getJson.shifts).toHaveLength(2);
    expect(getJson.shifts[1]).toMatchObject({ name: 'Evening', start: '14:00', end: '23:00' });
  });
});
