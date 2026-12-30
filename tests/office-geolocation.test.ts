import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DbClient, PreparedStatement } from '@/db';

const {
  requireAuthMock,
  loadCompanyEntitlementMock,
  logActivityMock,
  state,
  mockDb,
} = vi.hoisted(() => {
  const state = {
    officeRow: null as null | {
      id: number;
      company_id: number;
      latitude: string | number;
      longitude: string | number;
      accuracy_m: string | number;
      set_by_user_id: number;
      set_by_name?: string;
      set_by_email?: string;
      set_at: number;
    },
    corrections: [] as Array<{
      id: number;
      employee_id: number;
      work_date: string;
      kind: string;
      check_in: string | null;
      check_out: string | null;
      reason: string;
      latitude: number | null;
      longitude: number | null;
      accuracy_m: number | null;
      distance_m: number | null;
      location_status: string | null;
    }>,
    activityLogs: [] as Array<{ action: string; details: string }>,
  };

  let nextCorrId = 1;
  const execSql = (sql: string, params: unknown[]) => {
    const q = sql.replace(/\s+/g, ' ').trim();

    if (q.startsWith('SELECT') && q.includes('FROM companies')) {
      return { first: { id: 12, name: 'Test Co' }, results: [{ id: 12, name: 'Test Co' }] };
    }

    if (q.startsWith('SELECT') && q.includes('FROM company_office_locations')) {
      return { first: state.officeRow, results: state.officeRow ? [state.officeRow] : [] };
    }

    if (q.startsWith('INSERT INTO company_office_locations')) {
      const [companyId, lat, lng, acc, userId, setAt] = params as [
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      state.officeRow = {
        id: 1,
        company_id: companyId,
        latitude: Number(lat).toFixed(7),
        longitude: Number(lng).toFixed(7),
        accuracy_m: Number(acc).toFixed(2),
        set_by_user_id: userId,
        set_by_name: 'Admin User',
        set_by_email: 'admin@example.com',
        set_at: setAt,
      };
      return { first: null, results: [], meta: { changes: 1, last_row_id: 1 } };
    }

    if (q.startsWith('INSERT INTO activity_log')) {
      const action = String(params.length === 10 ? params[6] : params[9] ?? '');
      const details = String(params.length === 10 ? params[7] : params[10] ?? '');
      state.activityLogs.push({ action, details });
      return { first: null, results: [], meta: { changes: 1, last_row_id: state.activityLogs.length } };
    }

    if (q.includes('FROM employee_shifts')) {
      return { first: null, results: [] };
    }

    if (q.includes('FROM salary_records')) {
      return { first: null, results: [] };
    }

    if (q.includes('FROM attendance_corrections') && q.startsWith('SELECT')) {
      const [empId, workDate] = params as [number, string];
      const row = state.corrections.find(c => c.employee_id === empId && c.work_date === workDate) ?? null;
      return { first: row, results: row ? [row] : [] };
    }

    if (q.startsWith('INSERT INTO attendance_corrections')) {
      const [empId, workDate, checkIn, reason, lat, lng, acc, dist, locStatus] = params as [
        number,
        string,
        string,
        string,
        number,
        number,
        number,
        number,
        string,
      ];
      const row = {
        id: nextCorrId++,
        employee_id: empId,
        work_date: workDate,
        kind: 'times',
        check_in: checkIn,
        check_out: null,
        reason,
        latitude: lat,
        longitude: lng,
        accuracy_m: acc,
        distance_m: dist,
        location_status: locStatus,
      };
      state.corrections.push(row);
      return { first: null, results: [], meta: { changes: 1, last_row_id: row.id } };
    }

    if (q.startsWith('UPDATE attendance_corrections') && q.includes('check_out = NULL')) {
      const [checkIn, reason, lat, lng, acc, dist, locStatus, , , id] = params as [
        string,
        string,
        number,
        number,
        number,
        number,
        string,
        string,
        number,
        number,
      ];
      const row = state.corrections.find(c => c.id === id);
      if (row) {
        row.check_in = checkIn;
        row.check_out = null;
        row.reason = reason;
        row.latitude = lat;
        row.longitude = lng;
        row.accuracy_m = acc;
        row.distance_m = dist;
        row.location_status = locStatus;
      }
      return { first: null, results: [], meta: { changes: row ? 1 : 0 } };
    }

    if (q.startsWith('UPDATE attendance_corrections') && q.includes('SET check_out = ?')) {
      const [checkOut, reason, lat, lng, acc, dist, locStatus, , , id] = params as [
        string,
        string,
        number,
        number,
        number,
        number,
        string,
        string,
        number,
        number,
      ];
      const row = state.corrections.find(c => c.id === id);
      if (row) {
        row.check_out = checkOut;
        row.reason = reason;
        row.latitude = lat;
        row.longitude = lng;
        row.accuracy_m = acc;
        row.distance_m = dist;
        row.location_status = locStatus;
      }
      return { first: null, results: [], meta: { changes: row ? 1 : 0 } };
    }

    return { first: null, results: [], meta: { changes: 0 } };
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
    loadCompanyEntitlementMock: vi.fn(),
    logActivityMock: vi.fn(),
    state,
    mockDb,
  };
});

vi.mock('@/app/lib/runtime', () => ({
  getRuntimeEnv: () => ({ DB: mockDb }),
}));

vi.mock('@/app/lib/auth/guard', () => ({
  requireAuth: requireAuthMock,
  logActivity: logActivityMock,
}));

vi.mock('@/app/lib/saas/plans', () => ({
  loadCompanyEntitlement: loadCompanyEntitlementMock,
}));

import {
  GEO_MESSAGES,
  MAX_CHECKIN_ACCURACY_METERS,
  MAX_SETUP_ACCURACY_METERS,
  OFFICE_RADIUS_METERS,
  evaluatePunchLocation,
  haversineMeters,
  parseAndValidateGeo,
} from '@/app/lib/attendance/geolocation';
import { GET as officeGet, PUT as officePut } from '@/app/api/companies/office-location/route';
import { POST as selfPunchPost } from '@/app/api/attendance/self-punch/route';

describe('geolocation helpers', () => {
  it('exposes the required constants', () => {
    expect(OFFICE_RADIUS_METERS).toBe(80);
    expect(MAX_CHECKIN_ACCURACY_METERS).toBe(100);
    expect(MAX_SETUP_ACCURACY_METERS).toBe(50);
  });

  it('validates payload bounds strictly', () => {
    expect(parseAndValidateGeo({}).ok).toBe(false);
    expect(parseAndValidateGeo({ latitude: 90.1, longitude: 0, accuracy: 10 }).ok).toBe(false);
    expect(parseAndValidateGeo({ latitude: 0, longitude: -180.1, accuracy: 10 }).ok).toBe(false);
    expect(parseAndValidateGeo({ latitude: 0, longitude: 0, accuracy: -1 }).ok).toBe(false);
    expect(parseAndValidateGeo({ latitude: Number.NaN, longitude: 0, accuracy: 10 }).ok).toBe(false);
    expect(parseAndValidateGeo({ latitude: -90, longitude: 180, accuracy: 0 })).toEqual({
      ok: true,
      value: { latitude: -90, longitude: 180, accuracy: 0 },
    });
  });

  it('compares exact unrounded distance and rounds stored value', () => {
    const office = { latitude: 24.8607, longitude: 67.0011 };
    // ~80.3 meters north of office (1 deg lat ≈ 111,195 m -> 0.000722 deg ≈ 80.3 m)
    const justOutsideLat = office.latitude + 80.3 / 111_195;
    const distOutside = haversineMeters(office.latitude, office.longitude, justOutsideLat, office.longitude);
    expect(distOutside).toBeGreaterThan(80);
    expect(Math.round(distOutside)).toBe(80);

    const outsideEval = evaluatePunchLocation(
      { latitude: justOutsideLat, longitude: office.longitude, accuracy: 15 },
      office,
    );
    expect(outsideEval.ok).toBe(false);
    if (!outsideEval.ok) {
      expect(outsideEval.status).toBe(403);
      expect(outsideEval.error).toBe(GEO_MESSAGES.outsideRadius(80));
    }

    // ~79.7 meters north of office
    const insideLat = office.latitude + 79.7 / 111_195;
    const insideEval = evaluatePunchLocation(
      { latitude: insideLat, longitude: office.longitude, accuracy: 100 },
      office,
    );
    expect(insideEval).toEqual({
      ok: true,
      distanceExact: expect.any(Number),
      distanceRounded: 80,
      locationStatus: 'verified',
    });

    const lowAccEval = evaluatePunchLocation(
      { latitude: office.latitude, longitude: office.longitude, accuracy: 100.1 },
      office,
    );
    expect(lowAccEval).toEqual({
      ok: false,
      status: 400,
      error: GEO_MESSAGES.accuracyTooLow,
      distanceExact: 0,
      distanceRounded: 0,
      locationStatus: 'low_accuracy',
    });
  });
});

describe('/api/companies/office-location & /api/attendance/self-punch', () => {
  beforeEach(() => {
    state.officeRow = null;
    state.corrections = [];
    state.activityLogs = [];
    requireAuthMock.mockReset();
    loadCompanyEntitlementMock.mockReset();
    logActivityMock.mockReset();
  });

  it('allows company_admin to save office location (<= 50m) and audit-logs old/new values', async () => {
    requireAuthMock.mockResolvedValue({
      ok: true,
      ctx: {
        user: {
          id: 7,
          email: 'admin@example.com',
          name: 'Admin User',
          role: 'company_admin',
          companyId: 12,
        },
        accessRole: 'company_admin',
      },
    });

    const badReq = new Request('https://example.com/api/companies/office-location', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ latitude: 24.8607, longitude: 67.0011, accuracy: 51 }),
    });
    const badRes = await officePut(badReq);
    expect(badRes.status).toBe(400);
    expect(state.officeRow).toBeNull();

    const okReq = new Request('https://example.com/api/companies/office-location', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ latitude: 24.8607, longitude: 67.0011, accuracy: 12.5 }),
    });
    const okRes = await officePut(okReq);
    expect(okRes.status).toBe(200);
    expect(state.activityLogs).toHaveLength(1);
    expect(state.activityLogs[0].action).toBe('Set office attendance location');

    const getRes = await officeGet(new Request('https://example.com/api/companies/office-location'));
    const getJson = (await getRes.json()) as { location: { latitude: number; longitude: number; accuracyM: number } };
    expect(getRes.status).toBe(200);
    expect(getJson.location.latitude).toBeCloseTo(24.8607, 5);
    expect(getJson.location.longitude).toBeCloseTo(67.0011, 5);
    expect(getJson.location.accuracyM).toBe(12.5);
  });

  it('fails closed when office location is unset, rejects outside/inaccurate punches, and allows <= 80m check-in & check-out', async () => {
    requireAuthMock.mockResolvedValue({
      ok: true,
      ctx: {
        user: {
          id: 99,
          email: 'emp@example.com',
          name: 'Starter Employee',
          role: 'employee',
          companyId: 12,
          employeeId: 501,
        },
        accessRole: 'employee',
      },
    });
    loadCompanyEntitlementMock.mockResolvedValue({ planCode: 'starter' });

    const makePunch = (body: Record<string, unknown>) =>
      selfPunchPost(
        new Request('https://example.com/api/attendance/self-punch', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );

    // 1. Office not set -> 403 fail closed
    const unsetRes = await makePunch({
      action: 'check_in',
      latitude: 24.8607,
      longitude: 67.0011,
      accuracy: 10,
    });
    expect(unsetRes.status).toBe(403);
    expect(((await unsetRes.json()) as { error: string }).error).toBe(GEO_MESSAGES.officeNotSet);
    expect(state.corrections).toHaveLength(0);
    expect(state.activityLogs).toHaveLength(1);

    // Seed office location
    state.officeRow = {
      id: 1,
      company_id: 12,
      latitude: '24.8607000',
      longitude: '67.0011000',
      accuracy_m: '10.00',
      set_by_user_id: 7,
      set_at: Date.now(),
    };

    // 2. Accuracy > 100 m -> 400
    const accRes = await makePunch({
      action: 'check_in',
      latitude: 24.8607,
      longitude: 67.0011,
      accuracy: 120,
    });
    expect(accRes.status).toBe(400);
    expect(((await accRes.json()) as { error: string }).error).toBe(GEO_MESSAGES.accuracyTooLow);
    expect(state.corrections).toHaveLength(0);

    // 3. Outside 80 m -> 403
    const farRes = await makePunch({
      action: 'check_in',
      latitude: 24.862,
      longitude: 67.0011,
      accuracy: 15,
    });
    expect(farRes.status).toBe(403);
    expect(((await farRes.json()) as { error: string }).error).toContain('Check-in is only allowed within 80 m.');
    expect(state.corrections).toHaveLength(0);

    // 4. Inside 80 m -> check_in succeeds
    const inRes = await makePunch({
      action: 'check_in',
      remarks: 'Morning arrival',
      latitude: 24.8608,
      longitude: 67.0011,
      accuracy: 20,
    });
    expect(inRes.status).toBe(200);
    expect(state.corrections).toHaveLength(1);
    expect(state.corrections[0].location_status).toBe('verified');
    expect(state.corrections[0].distance_m).toBeGreaterThanOrEqual(0);
    expect(state.corrections[0].distance_m).toBeLessThanOrEqual(80);

    // 5. Check-out outside 80 m -> 403
    const outFarRes = await makePunch({
      action: 'check_out',
      latitude: 24.862,
      longitude: 67.0011,
      accuracy: 20,
    });
    expect(outFarRes.status).toBe(403);
    expect(state.corrections[0].check_out).toBeNull();

    // 6. Check-out inside 80 m -> 200
    const outOkRes = await makePunch({
      action: 'check_out',
      latitude: 24.86075,
      longitude: 67.00115,
      accuracy: 18,
    });
    expect(outOkRes.status).toBe(200);
    expect(state.corrections[0].check_out).not.toBeNull();
    expect(state.corrections[0].location_status).toBe('verified');
  });
});
