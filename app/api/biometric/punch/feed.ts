import type { DbClient } from '@/db';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { assignPunchTypes, karachiDay } from '@/app/lib/attendance/punch-types';
import { readDeviceFilter } from '@/app/lib/biometric/device-filter';
import { photoUrls } from '@/app/lib/employees/photo';

/**
 * GET /api/biometric/punch[?from=YYYY-MM-DD&to=YYYY-MM-DD][&deviceId=3]
 *
 * Live punch feed for the Attendance page, the Overview page and the Biometric Devices page.
 *  - No dates  → today only (Pakistan time).
 *  - With dates → every day between them (both included), newest first, at most 1000 rows.
 *  - Company admins only see their own company. Employees only see their own punches.
 *  - Inactive employees' punches are kept in the database but not shown.
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_ROWS = 1000;
const MAX_DAYS = 400;

type Row = {
  id: number;
  employee_id: number | null;
  biometric_code: string;
  punched_at: number;
  received_at: number;
  recognition_status: string;
  full_name: string | null;
  employee_code: string | null;
  device_name: string | null;
  location: string | null;
  company_name: string | null;
};

export async function getPunchFeed(request: Request, db: DbClient) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const today = karachiDay(Date.now());
  const from = String(url.searchParams.get('from') || '').trim() || today;
  const to = String(url.searchParams.get('to') || '').trim() || from;

  if (!DATE_RE.test(from) || !DATE_RE.test(to)) {
    return NextResponse.json({ error: 'Choose a valid From and To date.' }, { status: 400 });
  }
  if (from > to) {
    return NextResponse.json({ error: 'The From date must be on or before the To date.' }, { status: 400 });
  }
  const startMs = Date.parse(`${from}T00:00:00+05:00`);
  const endMs = Date.parse(`${to}T00:00:00+05:00`) + DAY_MS;
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return NextResponse.json({ error: 'Choose a valid From and To date.' }, { status: 400 });
  }
  if ((endMs - startMs) / DAY_MS > MAX_DAYS) {
    return NextResponse.json({ error: `Please choose at most ${MAX_DAYS} days at a time.` }, { status: 400 });
  }

  const where: string[] = ['p.punched_at >= ?', 'p.punched_at < ?', "(p.employee_id IS NULL OR lower(e.status) = 'active')"];
  const binds: (string | number)[] = [startMs, endMs];

  if (auth.employeeScope !== null) {
    where.push('p.employee_id = ?');
    binds.push(auth.employeeScope);
  } else if (auth.scope !== null) {
    where.push('COALESCE(e.company_id, d.company_id) = ?');
    binds.push(auth.scope);
  }

  if (auth.employeeScope === null) {
    const filter = await readDeviceFilter(db, url, auth.scope);
    if (!filter.ok) return filter.response;
    if (filter.device) {
      where.push('p.device_id = ?');
      binds.push(filter.device.id);
    }
  }

  const whereSql = where.join(' AND ');
  const joins = `FROM biometric_punches p
         LEFT JOIN employees e ON e.id = p.employee_id
         LEFT JOIN biometric_devices d ON d.id = p.device_id
         LEFT JOIN companies c ON c.id = COALESCE(e.company_id, d.company_id)`;

  try {
    const [list, totals] = await Promise.all([
      db.prepare(
        `SELECT p.id, p.employee_id, p.biometric_code, p.punched_at, p.received_at, p.recognition_status,
                e.full_name, e.employee_code, d.name AS device_name, d.location, c.name AS company_name
           ${joins}
          WHERE ${whereSql}
          ORDER BY p.punched_at DESC, p.id DESC
          LIMIT ${MAX_ROWS}`,
      ).bind(...binds).all<Row>(),
      db.prepare(
        `SELECT COUNT(DISTINCT p.employee_id) AS recognized,
                SUM(CASE WHEN p.employee_id IS NULL THEN 1 ELSE 0 END) AS unmatched,
                MIN(p.punched_at) AS first_punch,
                MAX(p.received_at) AS last_received,
                COUNT(*) AS total
           ${joins}
          WHERE ${whereSql}`,
      ).bind(...binds).first<{ recognized: number; unmatched: number | null; first_punch: number | null; last_received: number | null; total: number }>(),
    ]);

    const rows = list.results ?? [];
    const photos = await photoUrls(db, Array.from(new Set(rows.map(r => Number(r.employee_id)).filter(Boolean))));
    // Same office-hours IN/OUT rule as the export and the Excel download.
    const punches = assignPunchTypes(rows, r => r.employee_code || r.biometric_code || 'unknown')
      .sort((a, b) => b.punched_at - a.punched_at || b.id - a.id)
      .map(r => ({
        id: r.id,
        employee_id: r.employee_id,
        employee_code: r.employee_code,
        biometric_code: r.biometric_code,
        full_name: r.full_name,
        photo_url: (r.employee_id && photos.get(Number(r.employee_id))) || '',
        company_name: r.company_name,
        device_name: r.device_name || '',
        location: r.location || '',
        punched_at: r.punched_at,
        received_at: r.received_at,
        punch_type: r.punch_type,
        repeat_scan: r.repeat_scan,
        recognition_status: r.recognition_status,
      }));

    return NextResponse.json(
      {
        from,
        to,
        total: Number(totals?.total ?? 0),
        truncated: Number(totals?.total ?? 0) > rows.length,
        punches,
        stats: {
          recognized: Number(totals?.recognized ?? 0),
          unmatched: Number(totals?.unmatched ?? 0),
          firstPunch: totals?.first_punch == null ? null : Number(totals.first_punch),
          lastPunch: totals?.last_received == null ? null : Number(totals.last_received),
        },
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: 'Could not read punches: ' + String((error as Error)?.message || error).slice(0, 200) },
      { status: 500 },
    );
  }
}
