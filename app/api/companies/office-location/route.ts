import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth, type AuthUser } from '@/app/lib/auth/guard';
import {
  GEO_MESSAGES,
  MAX_SETUP_ACCURACY_METERS,
  parseAndValidateGeo,
} from '@/app/lib/attendance/geolocation';
import { parseCoordinates } from '@/app/lib/attendance/parse-coordinates';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

function resolveCompanyId(
  user: AuthUser,
  rawCompanyId: unknown,
): { ok: true; companyId: number } | { ok: false; status: number; error: string } {
  if (user.role === 'super_admin') {
    const cid = Number(rawCompanyId ?? user.companyId ?? 0);
    return Number.isInteger(cid) && cid > 0
      ? { ok: true, companyId: cid }
      : { ok: false, status: 400, error: 'Company id is required.' };
  }
  const ownId = user.companyId && Number.isInteger(user.companyId) ? user.companyId : null;
  if (!ownId) {
    return { ok: false, status: 403, error: 'No company is assigned to your account.' };
  }
  if (rawCompanyId !== undefined && rawCompanyId !== null && rawCompanyId !== '' && Number(rawCompanyId) !== ownId) {
    return { ok: false, status: 403, error: 'You can only manage your own company office location.' };
  }
  return { ok: true, companyId: ownId };
}

async function loadLocationRow(companyId: number) {
  const row = await db()
    .prepare(
      `SELECT l.id, l.company_id, l.latitude, l.longitude, l.accuracy_m, l.source, l.set_by_user_id, l.set_at,
              u.email AS set_by_email, u.display_name AS set_by_name
         FROM company_office_locations l
         LEFT JOIN users u ON u.id = l.set_by_user_id
        WHERE l.company_id = ?
        LIMIT 1`,
    )
    .bind(companyId)
    .first<{
      id: number;
      company_id: number;
      latitude: string | number;
      longitude: string | number;
      accuracy_m: string | number | null;
      source: string | null;
      set_by_user_id: number;
      set_at: number;
      set_by_email: string | null;
      set_by_name: string | null;
    }>();

  if (!row) return null;
  return {
    id: Number(row.id),
    companyId: Number(row.company_id),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    accuracyM: row.accuracy_m === null || row.accuracy_m === undefined ? null : Number(row.accuracy_m),
    source: (row.source === 'maps_pin' ? 'maps_pin' : 'gps') as 'gps' | 'maps_pin',
    setByUserId: Number(row.set_by_user_id),
    setByEmail: row.set_by_email || null,
    setByName: row.set_by_name || row.set_by_email || 'Admin',
    setAt: Number(row.set_at),
  };
}

/** GET /api/companies/office-location?companyId=... */
export async function GET(request: Request) {
  const guard = await requireAuth(request, { roles: ['super_admin', 'company_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const resolved = resolveCompanyId(guard.ctx.user, url.searchParams.get('companyId'));
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  const companyId = resolved.companyId;

  try {
    const location = await loadLocationRow(companyId);
    return NextResponse.json({ location });
  } catch (err) {
    const msg = String((err as Error)?.message || err);
    if (/doesn't exist|no such table/i.test(msg)) {
      return NextResponse.json({ location: null, migrationPending: true });
    }
    return NextResponse.json({ error: 'Could not load office location.' }, { status: 500 });
  }
}

/** PUT /api/companies/office-location — admin saves/updates the fixed office location for their company. */
export async function PUT(request: Request) {
  const guard = await requireAuth(request, { roles: ['super_admin', 'company_admin'] });
  if (!guard.ok) return guard.response;

  const user = guard.ctx.user;
  const body = (await request.json().catch(() => ({}))) as {
    companyId?: number | string;
    mode?: string;
    rawText?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    accuracy?: unknown;
  };

  const resolved = resolveCompanyId(user, body.companyId);
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }
  const companyId = resolved.companyId;

  try {
    const company = await db().prepare('SELECT id, name FROM companies WHERE id = ?').bind(companyId).first<{ id: number; name: string }>();
    if (!company) {
      return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
    }

    const isMapsMode = body.mode === 'maps_pin' || body.rawText !== undefined;
    let latitude: number;
    let longitude: number;
    let accuracy: number | null;
    let source: 'gps' | 'maps_pin';

    if (isMapsMode) {
      if (typeof body.rawText !== 'string') {
        return NextResponse.json({ error: 'Paste the coordinates or a Google Maps link first.' }, { status: 400 });
      }
      if (body.rawText.length > 2000) {
        return NextResponse.json({ error: 'Pasted text must be 2000 characters or fewer.' }, { status: 400 });
      }
      const parsed = parseCoordinates(body.rawText);
      if (!parsed.ok) {
        return NextResponse.json({ error: parsed.reason }, { status: 400 });
      }
      latitude = parsed.latitude;
      longitude = parsed.longitude;
      accuracy = null;
      source = 'maps_pin';
    } else {
      const parsed = parseAndValidateGeo(body);
      if (!parsed.ok) {
        return NextResponse.json({ error: parsed.error }, { status: 400 });
      }
      latitude = parsed.value.latitude;
      longitude = parsed.value.longitude;
      accuracy = parsed.value.accuracy;
      source = 'gps';

      if (accuracy > MAX_SETUP_ACCURACY_METERS) {
        return NextResponse.json({ error: GEO_MESSAGES.setupAccuracyTooLow }, { status: 400 });
      }
    }

    const previous = await loadLocationRow(companyId);
    if (
      previous &&
      Number(previous.latitude.toFixed(7)) === Number(latitude.toFixed(7)) &&
      Number(previous.longitude.toFixed(7)) === Number(longitude.toFixed(7))
    ) {
      return NextResponse.json({
        ok: true,
        unchanged: true,
        message: 'Already set to these coordinates.',
        location: previous,
      });
    }

    const now = Date.now();

    await db()
      .prepare(
        `INSERT INTO company_office_locations (company_id, latitude, longitude, accuracy_m, source, set_by_user_id, set_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           latitude = VALUES(latitude),
           longitude = VALUES(longitude),
           accuracy_m = VALUES(accuracy_m),
           source = VALUES(source),
           set_by_user_id = VALUES(set_by_user_id),
           set_at = VALUES(set_at)`,
      )
      .bind(
        companyId,
        latitude.toFixed(7),
        longitude.toFixed(7),
        accuracy === null ? null : accuracy.toFixed(2),
        source,
        user.id,
        now,
      )
      .run();

    const updated = await loadLocationRow(companyId);

    const ip =
      request.headers.get('cf-connecting-ip') ||
      request.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
      null;

    await db()
      .prepare(
        `INSERT INTO activity_log
         (user_id, user_email, user_name, login_role, access_role, company_id, page, method, path, action, details, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'Companies', 'PUT', '/api/companies/office-location', ?, ?, ?, ?)`,
      )
      .bind(
        user.id,
        user.email,
        user.email,
        user.role,
        user.role === 'super_admin' ? 'Super admin' : 'Company admin',
        companyId,
        previous ? 'Updated office attendance location' : 'Set office attendance location',
        JSON.stringify({
          companyId,
          companyName: company.name,
          source,
          old: previous
            ? {
                latitude: previous.latitude,
                longitude: previous.longitude,
                accuracyM: previous.accuracyM,
                source: previous.source,
                setAt: previous.setAt,
              }
            : null,
          new: updated
            ? {
                latitude: updated.latitude,
                longitude: updated.longitude,
                accuracyM: updated.accuracyM,
                source: updated.source,
                setAt: updated.setAt,
              }
            : null,
        }),
        ip,
        now,
      )
      .run()
      .catch(() => {});

    return NextResponse.json({ ok: true, location: updated });
  } catch (err) {
    const msg = String((err as Error)?.message || err);
    if (/doesn't exist|no such table|Unknown column|cannot be null/i.test(msg)) {
      return NextResponse.json(
        {
          error:
            'Office location database table or columns are missing. Please run 0035_office_geolocation.sql and 0036_office_location_source.sql in phpMyAdmin.',
        },
        { status: 500 },
      );
    }
    return NextResponse.json({ error: 'Could not save office location.' }, { status: 500 });
  }
}
