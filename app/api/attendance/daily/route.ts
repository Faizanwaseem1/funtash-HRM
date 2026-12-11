import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { DATE_RE, buildDailyAttendance } from '@/app/lib/attendance/daily';
import { employeeIdsOnDevice, readDeviceFilter } from '@/app/lib/biometric/device-filter';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

const MAX_DAYS = 400;
const MAX_EMPLOYEES = 500;

/**
 * GET /api/attendance/daily?employeeIds=12,15,20&from=2026-01-01&to=2026-10-06
 *
 * Day-by-day attendance built from the biometric punches (see app/lib/attendance/daily.ts).
 *  - Employees can only see themselves.
 *  - Company admins only see employees of their own company (others are silently left out).
 *  - Super admins see anyone.
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const from = String(url.searchParams.get('from') || '').trim();
  const to = String(url.searchParams.get('to') || '').trim();
  let ids = String(url.searchParams.get('employeeIds') || '')
    .split(',')
    .map(s => Number(s.trim()))
    .filter(n => Number.isInteger(n) && n > 0);
  ids = Array.from(new Set(ids));
  if (!ids.length && auth.employeeScope !== null) ids = [auth.employeeScope];

  if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
    return NextResponse.json({ error: 'Choose a valid From and To date.' }, { status: 400 });
  }
  if (from > to) {
    return NextResponse.json({ error: 'The From date must be on or before the To date.' }, { status: 400 });
  }
  const days = Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1;
  if (days > MAX_DAYS) {
    return NextResponse.json({ error: `Please choose at most ${MAX_DAYS} days at a time.` }, { status: 400 });
  }
  if (!ids.length) {
    return NextResponse.json({ error: 'Select at least one employee.' }, { status: 400 });
  }
  if (ids.length > MAX_EMPLOYEES) {
    return NextResponse.json({ error: `Please select at most ${MAX_EMPLOYEES} employees at a time.` }, { status: 400 });
  }

  // Who may this user see?
  if (auth.employeeScope !== null) {
    ids = ids.filter(id => id === auth.employeeScope);
    if (!ids.length) return NextResponse.json({ error: 'You can only view your own attendance.' }, { status: 403 });
  } else if (auth.scope !== null) {
    const allowed: number[] = [];
    for (let i = 0; i < ids.length; i += 80) {
      const part = ids.slice(i, i + 80);
      const r = await runtime.DB.prepare(
        `SELECT id FROM employees WHERE company_id = ? AND id IN (${part.map(() => '?').join(',')})`,
      ).bind(auth.scope, ...part).all<{ id: number }>();
      allowed.push(...(r.results ?? []).map(x => Number(x.id)));
    }
    ids = allowed;
    if (!ids.length) return NextResponse.json({ error: 'None of these employees belong to your company.' }, { status: 403 });
  }

  // Optional biometric device filter (?deviceId=X): keep only employees who belong to that device.
  if (auth.employeeScope === null) {
    const filter = await readDeviceFilter(runtime.DB, url, auth.scope);
    if (!filter.ok) return filter.response;
    if (filter.device) {
      const onDevice = await employeeIdsOnDevice(runtime.DB, filter.device);
      ids = ids.filter(id => onDevice.has(id));
      if (!ids.length) {
        return NextResponse.json({ error: `None of the selected employees use ${filter.device.name}.` }, { status: 400 });
      }
    }
  }

  try {
    const employees = await buildDailyAttendance(runtime.DB, ids, from, to);
    return NextResponse.json({ from, to, employees }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return NextResponse.json(
      { error: 'Could not build the attendance report: ' + String((error as Error)?.message || error).slice(0, 200) },
      { status: 500 },
    );
  }
}
