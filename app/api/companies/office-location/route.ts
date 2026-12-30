import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth, type AuthUser } from '@/app/lib/auth/guard';
import {
  GEO_MESSAGES,
  MAX_SETUP_ACCURACY_METERS,
  parseAndValidateGeo,
} from '@/app/lib/attendance/geolocation';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

function resolveCompanyId(user: AuthUser, rawCompanyId: unknown): number | null {
  if (user.role === 'super_admin') {
    const cid = Number(rawCompanyId ?? user.companyId ?? 0);
    return Number.isInteger(cid) && cid > 0 ? cid : null;
  }
  return user.companyId && Number.isInteger(user.companyId) ? user.companyId : null;
}

async function loadLocationRow(companyId: number) {
  const row = await db()
    .prepare(
      `SELECT l.id, l.company_id, l.latitude, l.longitude, l.accuracy_m, l.set_by_user_id, l.set_at,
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
      accuracy_m: string | number;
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
    accuracyM: Number(row.accuracy_m),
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
  const companyId = resolveCompanyId(guard.ctx.user, url.searchParams.get('companyId'));
  if (!companyId) {
    return NextResponse.json({ error: 'Company id is required.' }, { status: 400 });
  }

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
    latitude?: unknown;
    longitude?: unknown;
    accuracy?: unknown;
  };

  const companyId = resolveCompanyId(user, body.companyId);
  if (!companyId) {
    return NextResponse.json({ error: 'Company id is required.' }, { status: 400 });
  }

  const company = await db().prepare('SELECT id, name FROM companies WHERE id = ?').bind(companyId).first<{ id: number; name: string }>();
  if (!company) {
    return NextResponse.json({ error: 'Company not found.' }, { status: 404 });
  }

  const parsed = parseAndValidateGeo(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const { latitude, longitude, accuracy } = parsed.value;

  if (accuracy > MAX_SETUP_ACCURACY_METERS) {
    return NextResponse.json({ error: GEO_MESSAGES.setupAccuracyTooLow }, { status: 400 });
  }

  const previous = await loadLocationRow(companyId);
  const now = Date.now();

  await db()
    .prepare(
      `INSERT INTO company_office_locations (company_id, latitude, longitude, accuracy_m, set_by_user_id, set_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         latitude = VALUES(latitude),
         longitude = VALUES(longitude),
         accuracy_m = VALUES(accuracy_m),
         set_by_user_id = VALUES(set_by_user_id),
         set_at = VALUES(set_at)`,
    )
    .bind(
      companyId,
      latitude.toFixed(7),
      longitude.toFixed(7),
      accuracy.toFixed(2),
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
        old: previous
          ? { latitude: previous.latitude, longitude: previous.longitude, accuracyM: previous.accuracyM, setAt: previous.setAt }
          : null,
        new: updated
          ? { latitude: updated.latitude, longitude: updated.longitude, accuracyM: updated.accuracyM, setAt: updated.setAt }
          : null,
      }),
      ip,
      now,
    )
    .run()
    .catch(() => {});

  return NextResponse.json({ ok: true, location: updated });
}
