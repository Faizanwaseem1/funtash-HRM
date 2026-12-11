import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/app/lib/auth/guard';
import { assignPunchTypes } from '@/app/lib/attendance/punch-types';
import { readDeviceFilter } from '@/app/lib/biometric/device-filter';

/**
 * GET /api/biometric/punch/export?from=2026-01-01&to=2026-10-06[&company=Funtash%20Technologies]
 *
 * Every punch between two dates (Pakistan time, both days included) for the Attendance
 * "Export report" button. Unlike the live feed this has NO 500-row limit.
 *  - HR admins only.
 *  - Company admins always get only their own company (the `company` filter is ignored for them).
 *  - Super admins get all companies, or one company when `company` is given.
 */

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ROWS = 100000;

type Row = {
  id: number;
  biometric_code: string;
  punched_at: number;
  recognition_status: string;
  full_name: string | null;
  employee_code: string | null;
  device_name: string | null;
  company_name: string | null;
};

export async function GET(request: Request) {
  const guard = await requireAuth(request, { roles: ['super_admin', 'company_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;
  const user = guard.ctx.user;

  const url = new URL(request.url);
  const from = String(url.searchParams.get('from') || '').trim();
  const to = String(url.searchParams.get('to') || '').trim();
  const companyName = String(url.searchParams.get('company') || '').trim();

  if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
    return NextResponse.json({ error: 'Choose a valid From and To date.' }, { status: 400 });
  }
  if (from > to) {
    return NextResponse.json({ error: 'The From date must be on or before the To date.' }, { status: 400 });
  }

  // Whole days in Pakistan time: from 00:00 on "from" up to (not including) 00:00 the day after "to".
  const startMs = Date.parse(`${from}T00:00:00+05:00`);
  const endMs = Date.parse(`${to}T00:00:00+05:00`) + 24 * 60 * 60 * 1000;
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return NextResponse.json({ error: 'Choose a valid From and To date.' }, { status: 400 });
  }

  // A punch belongs to the employee's company; unmatched punches fall back to the device's company.
  // Inactive employees' punches are kept in the database but never shown or exported.
  const where: string[] = ['p.punched_at >= ?', 'p.punched_at < ?', "(p.employee_id IS NULL OR lower(e.status) = 'active')"];
  const binds: (string | number)[] = [startMs, endMs];

  if (user.role !== 'super_admin') {
    const own = user.companyId ?? -1;
    where.push('COALESCE(e.company_id, d.company_id) = ?');
    binds.push(own);
  } else if (companyName && companyName !== 'All Companies') {
    where.push('c.name = ?');
    binds.push(companyName);
  }

  // Optional biometric device filter (?deviceId=X): only punches recorded by that device.
  const filter = await readDeviceFilter(runtime.DB, url, user.role === 'super_admin' ? null : (user.companyId ?? -1));
  if (!filter.ok) return filter.response;
  if (filter.device) {
    where.push('p.device_id = ?');
    binds.push(filter.device.id);
  }

  try {
    const result = await runtime.DB.prepare(
      `SELECT p.id, p.biometric_code, p.punched_at, p.recognition_status,
              e.full_name, e.employee_code, d.name AS device_name, c.name AS company_name
         FROM biometric_punches p
         LEFT JOIN employees e ON e.id = p.employee_id
         LEFT JOIN biometric_devices d ON d.id = p.device_id
         LEFT JOIN companies c ON c.id = COALESCE(e.company_id, d.company_id)
        WHERE ${where.join(' AND ')}
        ORDER BY p.punched_at ASC, p.id ASC
        LIMIT ${MAX_ROWS + 1}`,
    ).bind(...binds).all<Row>();

    const rows = result.results ?? [];
    const truncated = rows.length > MAX_ROWS;
    if (truncated) rows.length = MAX_ROWS;

    // Same office-hours IN/OUT rule as the live feed and the server (morning = IN, evening = OUT).
    const punches = assignPunchTypes(rows, r => r.employee_code || r.biometric_code || 'unknown').map(r => ({
      id: r.id,
      employee_code: r.employee_code,
      biometric_code: r.biometric_code,
      full_name: r.full_name,
      company_name: r.company_name,
      device_name: r.device_name,
      punched_at: r.punched_at,
      punch_type: r.punch_type,
      repeat_scan: r.repeat_scan,
      recognition_status: r.recognition_status,
    }));

    return NextResponse.json(
      { from, to, count: punches.length, truncated, punches },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch {
    return NextResponse.json({ error: 'Could not read attendance from the database.' }, { status: 500 });
  }
}
