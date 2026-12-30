import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';
import {
  GEO_MESSAGES,
  OFFICE_RADIUS_METERS,
  evaluatePunchLocation,
  parseAndValidateGeo,
} from '@/app/lib/attendance/geolocation';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

const karachiDay = (ms: number) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));

const karachiHm = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(ms));

function fmt12h(hhmm: string | null | undefined): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${mStr} ${suffix}`;
}

async function requireStarterEmployee(request: Request, skipCsrf: boolean) {
  const auth = await requireAuth(request, { roles: ['employee'], skipCsrf });
  if (!auth.ok) return { ok: false as const, response: auth.response };

  const user = auth.ctx.user;
  if (!user.employeeId || !user.companyId) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'Your login is not linked to an active employee profile.' }, { status: 403 }),
    };
  }

  const ent = await loadCompanyEntitlement(user.companyId);
  if (!ent || ent.isBlocked) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: ent?.blockReason || 'Company subscription is inactive.' }, { status: 403 }),
    };
  }
  if (ent.planCode !== 'starter') {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'Manual self check-in/out is only available on the Starter plan.' }, { status: 403 }),
    };
  }

  return { ok: true as const, user, employeeId: user.employeeId, companyId: user.companyId };
}

async function loadShiftLabel(employeeId: number, companyId: number): Promise<string> {
  const emp = await runtime.DB.prepare('SELECT shift_start, shift_end FROM employees WHERE id = ?')
    .bind(employeeId)
    .first<{ shift_start: string | null; shift_end: string | null }>()
    .catch(() => null);
  const rule = await runtime.DB.prepare('SELECT work_start, work_end FROM company_rules WHERE company_id = ? LIMIT 1')
    .bind(companyId)
    .first<{ work_start: string | null; work_end: string | null }>()
    .catch(() => null);

  const start = emp?.shift_start || rule?.work_start || '09:00';
  const end = emp?.shift_end || rule?.work_end || '18:00';
  return `${fmt12h(start)} – ${fmt12h(end)}`;
}

async function loadTodayRecord(employeeId: number, today: string) {
  const row = await runtime.DB.prepare(
    'SELECT id, kind, check_in, check_out, reason FROM attendance_corrections WHERE employee_id = ? AND work_date = ? LIMIT 1',
  )
    .bind(employeeId, today)
    .first<{ id: number; kind: string; check_in: string | null; check_out: string | null; reason: string | null }>()
    .catch(() => null);

  const checkIn = row?.check_in || null;
  const checkOut = row?.check_out || null;
  const status: 'not_checked_in' | 'checked_in' | 'checked_out' =
    row?.kind === 'present' || (checkIn && checkOut)
      ? 'checked_out'
      : checkIn
        ? 'checked_in'
        : 'not_checked_in';

  return { row, checkIn, checkOut, status, remarks: row?.reason || '' };
}

/** GET /api/attendance/self-punch — Starter plan employee's today manual check-in/out status & server time. */
export async function GET(request: Request) {
  const g = await requireStarterEmployee(request, true);
  if (!g.ok) return g.response;

  const now = Date.now();
  const today = karachiDay(now);
  const [shiftLabel, state] = await Promise.all([
    loadShiftLabel(g.employeeId, g.companyId),
    loadTodayRecord(g.employeeId, today),
  ]);

  return NextResponse.json({
    serverNowMs: now,
    today,
    shiftLabel,
    status: state.status,
    checkIn: state.checkIn,
    checkOut: state.checkOut,
    checkInLabel: fmt12h(state.checkIn),
    checkOutLabel: fmt12h(state.checkOut),
    remarks: state.remarks,
  });
}

async function logRejectedPunch(
  request: Request,
  user: { id: number; email: string; role: string; companyId: number | null },
  action: string,
  reason: string,
  geo?: { latitude: number; longitude: number; accuracy: number },
) {
  try {
    const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || null;
    await runtime.DB.prepare(
      `INSERT INTO activity_log
       (user_id, user_email, user_name, login_role, access_role, company_id, page, method, path, action, details, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        user.id,
        user.email,
        user.email,
        user.role,
        user.role,
        user.companyId,
        'EmployeePortal',
        'POST',
        '/api/attendance/self-punch',
        `self_punch_rejected:${action}`,
        JSON.stringify({ reason, ...(geo ? { lat: geo.latitude, lng: geo.longitude, accuracy: geo.accuracy } : {}) }),
        ip,
        Date.now(),
      )
      .run();
  } catch {
    // Do not mask the 4xx geolocation response if audit logging fails.
  }
}

/** POST /api/attendance/self-punch — Starter plan employee records today's manual check-in or check-out. */
export async function POST(request: Request) {
  const g = await requireStarterEmployee(request, false);
  if (!g.ok) return g.response;

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    remarks?: string;
    latitude?: unknown;
    longitude?: unknown;
    accuracy?: unknown;
  };
  const action = body.action === 'check_in' || body.action === 'check_out' ? body.action : null;
  if (!action) {
    return NextResponse.json({ error: 'Choose check_in or check_out.' }, { status: 400 });
  }

  const geo = parseAndValidateGeo(body);
  if (!geo.ok) {
    await logRejectedPunch(request, g.user, action, geo.error);
    return NextResponse.json({ error: geo.error }, { status: 400 });
  }

  const office = await runtime.DB.prepare(
    'SELECT latitude, longitude FROM company_office_locations WHERE company_id = ? LIMIT 1',
  )
    .bind(g.companyId)
    .first<{ latitude: string | number; longitude: string | number }>();

  if (!office) {
    await logRejectedPunch(request, g.user, action, GEO_MESSAGES.officeNotSet, geo.value);
    return NextResponse.json({ error: GEO_MESSAGES.officeNotSet }, { status: 403 });
  }

  const evalRes = evaluatePunchLocation(geo.value, {
    latitude: Number(office.latitude),
    longitude: Number(office.longitude),
  });
  if (!evalRes.ok) {
    await logRejectedPunch(request, g.user, action, evalRes.error, geo.value);
    return NextResponse.json(
      {
        error: evalRes.error,
        distanceMeters: evalRes.distanceRounded,
        allowedRadiusMeters: OFFICE_RADIUS_METERS,
      },
      { status: evalRes.status },
    );
  }

  const now = Date.now();
  const today = karachiDay(now);
  const hhmm = karachiHm(now);
  const remarksInput = String(body.remarks ?? '').trim().slice(0, 280);

  const month = today.slice(0, 7);
  const locked = await runtime.DB.prepare(
    "SELECT 1 FROM salary_records WHERE employee_id = ? AND month = ? AND lower(status) = 'processed' LIMIT 1",
  )
    .bind(g.employeeId, month)
    .first()
    .catch(() => null);
  if (locked) {
    return NextResponse.json({ error: `Payroll for ${month} is already processed.` }, { status: 409 });
  }

  const state = await loadTodayRecord(g.employeeId, today);

  if (action === 'check_in') {
    if (state.status !== 'not_checked_in') {
      return NextResponse.json({ error: 'You have already checked in today.' }, { status: 409 });
    }
    const reason = remarksInput || 'Manual self check-in';
    if (state.row?.id) {
      await runtime.DB.prepare(
        `UPDATE attendance_corrections
            SET kind = 'times', check_in = ?, check_out = NULL, reason = ?,
                latitude = ?, longitude = ?, accuracy_m = ?, distance_m = ?, location_status = ?,
                updated_by = ?, updated_at = ?
          WHERE id = ?`,
      )
        .bind(
          hhmm,
          reason,
          geo.value.latitude,
          geo.value.longitude,
          geo.value.accuracy,
          evalRes.distanceRounded,
          evalRes.locationStatus,
          g.user.email,
          now,
          state.row.id,
        )
        .run();
    } else {
      await runtime.DB.prepare(
        `INSERT INTO attendance_corrections
         (employee_id, work_date, kind, check_in, check_out, reason,
          latitude, longitude, accuracy_m, distance_m, location_status,
          created_by, created_at, updated_by, updated_at)
         VALUES (?, ?, 'times', ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(
          g.employeeId,
          today,
          hhmm,
          reason,
          geo.value.latitude,
          geo.value.longitude,
          geo.value.accuracy,
          evalRes.distanceRounded,
          evalRes.locationStatus,
          g.user.email,
          now,
          g.user.email,
          now,
        )
        .run();
    }

    return NextResponse.json({
      ok: true,
      serverNowMs: now,
      today,
      status: 'checked_in' as const,
      checkIn: hhmm,
      checkOut: null,
      checkInLabel: fmt12h(hhmm),
      checkOutLabel: '',
      remarks: reason,
      message: `Checked in at ${fmt12h(hhmm)}.`,
    });
  }

  // check_out
  if (state.status === 'not_checked_in' || !state.checkIn) {
    return NextResponse.json({ error: 'Please check in first before checking out.' }, { status: 400 });
  }
  if (state.status === 'checked_out') {
    return NextResponse.json({ error: 'You have already checked out today.' }, { status: 409 });
  }

  const nextReason = remarksInput
    ? state.remarks && state.remarks !== 'Manual self check-in'
      ? `${state.remarks} | Out: ${remarksInput}`.slice(0, 295)
      : remarksInput
    : state.remarks || 'Manual self check-in/out';

  await runtime.DB.prepare(
    `UPDATE attendance_corrections
        SET check_out = ?, reason = ?,
            latitude = ?, longitude = ?, accuracy_m = ?, distance_m = ?, location_status = ?,
            updated_by = ?, updated_at = ?
      WHERE id = ?`,
  )
    .bind(
      hhmm,
      nextReason,
      geo.value.latitude,
      geo.value.longitude,
      geo.value.accuracy,
      evalRes.distanceRounded,
      evalRes.locationStatus,
      g.user.email,
      now,
      state.row!.id,
    )
    .run();

  return NextResponse.json({
    ok: true,
    serverNowMs: now,
    today,
    status: 'checked_out' as const,
    checkIn: state.checkIn,
    checkOut: hhmm,
    checkInLabel: fmt12h(state.checkIn),
    checkOutLabel: fmt12h(hhmm),
    remarks: nextReason,
    message: `Checked out at ${fmt12h(hhmm)}.`,
  });
}
