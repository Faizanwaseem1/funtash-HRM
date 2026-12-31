import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { notifyHolidayIfTomorrow, type NotificationRuntime } from '@/app/lib/notifications/service';

const runtime = getRuntimeEnv() as unknown as NotificationRuntime;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isAdmin = (role: string) => role === 'super_admin' || role === 'company_admin';

/**
 * Holidays.
 *  GET    — any signed-in user: global holidays (company_id NULL) + their own company's.
 *           Super admin sees all.
 *  POST   — HR admins. Company admin: always their own company.
 *           Super admin: { companyId } or empty = all companies.
 *  DELETE — HR admins, ?id=. Company admins only their own company's holidays.
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;

  let companyId: number | null = auth.scope;
  if (companyId === null && auth.employeeScope !== null) {
    const e = await runtime.DB.prepare('SELECT company_id FROM employees WHERE id = ?').bind(auth.employeeScope)
      .first<{ company_id: number }>();
    companyId = e ? Number(e.company_id) : -1;
  }
  const all = auth.user.role === 'super_admin';

  const rows = await runtime.DB.prepare(
    `SELECT h.id, h.company_id AS companyId, c.name AS companyName, h.name, h.starts_on AS startsOn, h.ends_on AS endsOn,
            h.is_paid AS isPaid, h.decided_by AS decidedBy
       FROM holidays h LEFT JOIN companies c ON c.id = h.company_id
      ${all ? '' : 'WHERE h.company_id IS NULL OR h.company_id = ?'}
      ORDER BY h.starts_on ASC`,
  ).bind(...(all ? [] : [companyId ?? -1])).all();

  return NextResponse.json({ holidays: rows.results ?? [] }, { headers: { 'cache-control': 'no-store' } });
}

export async function POST(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR administrators can add holidays.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as {
    name?: string; startsOn?: string; endsOn?: string; isPaid?: boolean; decidedBy?: string; companyId?: unknown;
  };
  const name = String(b.name ?? '').trim().slice(0, 120);
  const startsOn = String(b.startsOn ?? '');
  const endsOn = String(b.endsOn ?? '') || startsOn;
  if (!name || !DATE_RE.test(startsOn) || !DATE_RE.test(endsOn)) {
    return NextResponse.json({ error: 'Enter a name and valid dates.' }, { status: 400 });
  }
  if (endsOn < startsOn) return NextResponse.json({ error: 'The end date must be on or after the start date.' }, { status: 400 });

  let companyId: number | null;
  if (auth.user.role === 'super_admin') {
    const raw = b.companyId;
    companyId = raw == null || raw === '' ? null : Number(raw);
    if (companyId !== null) {
      const ok = Number.isInteger(companyId) && await runtime.DB.prepare('SELECT 1 FROM companies WHERE id = ?').bind(companyId).first();
      if (!ok) return NextResponse.json({ error: 'Unknown company.' }, { status: 400 });
    }
  } else {
    if (auth.scope === null) return NextResponse.json({ error: 'Your login is not assigned to a company.' }, { status: 403 });
    companyId = auth.scope;
  }

  const isPaid = b.isPaid !== false;
  const decidedBy = String(b.decidedBy ?? '').trim().slice(0, 120) || auth.user.email;
  const res = await runtime.DB.prepare(
    'INSERT INTO holidays (company_id, name, starts_on, ends_on, is_paid, decided_by) VALUES (?, ?, ?, ?, ?, ?)',
  ).bind(companyId, name, startsOn, endsOn, isPaid ? 1 : 0, decidedBy).run();
  const id = Number(res.meta?.last_row_id);

  let notificationResult: { triggered: boolean; sent: number; emailsSent: number; skippedDuplicates: number } | null = null;
  try {
    notificationResult = await notifyHolidayIfTomorrow(runtime, {
      id,
      companyId,
      name,
      startsOn,
      endsOn,
      isPaid,
    });
  } catch {
    // Non-fatal: holiday creation succeeds even if notification/email fails
  }

  return NextResponse.json({
    success: true,
    id,
    holiday: { id, companyId, name, startsOn, endsOn, isPaid, decidedBy },
    notifications: notificationResult,
  });
}

export async function PATCH(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR administrators can update holidays.' }, { status: 403 });

  const b = (await request.json().catch(() => ({}))) as {
    id?: unknown; name?: string; startsOn?: string; endsOn?: string; isPaid?: boolean; decidedBy?: string;
  };
  const id = Number(b.id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Missing holiday id.' }, { status: 400 });

  const existing = await runtime.DB.prepare(
    'SELECT id, company_id, name, starts_on, ends_on, is_paid, decided_by FROM holidays WHERE id = ?',
  ).bind(id).first<Record<string, unknown>>();
  if (!existing) return NextResponse.json({ error: 'Holiday not found.' }, { status: 404 });

  const existingCompanyId = existing.company_id == null ? null : Number(existing.company_id);
  if (auth.user.role !== 'super_admin' && (existingCompanyId == null || existingCompanyId !== auth.scope)) {
    return NextResponse.json({ error: 'You can only update your own company\'s holidays.' }, { status: 403 });
  }

  const name = b.name !== undefined ? String(b.name).trim().slice(0, 120) : String(existing.name);
  const startsOn = b.startsOn !== undefined ? String(b.startsOn) : String(existing.starts_on);
  const endsOn = b.endsOn !== undefined ? (String(b.endsOn) || startsOn) : String(existing.ends_on || startsOn);
  if (!name || !DATE_RE.test(startsOn) || !DATE_RE.test(endsOn)) {
    return NextResponse.json({ error: 'Enter a name and valid dates.' }, { status: 400 });
  }
  if (endsOn < startsOn) return NextResponse.json({ error: 'The end date must be on or after the start date.' }, { status: 400 });

  const isPaid = b.isPaid !== undefined ? Boolean(b.isPaid) : Boolean(Number(existing.is_paid ?? 1));
  const decidedBy = b.decidedBy !== undefined ? String(b.decidedBy).trim().slice(0, 120) : String(existing.decided_by || auth.user.email);

  await runtime.DB.prepare(
    'UPDATE holidays SET name = ?, starts_on = ?, ends_on = ?, is_paid = ?, decided_by = ? WHERE id = ?',
  ).bind(name, startsOn, endsOn, isPaid ? 1 : 0, decidedBy, id).run();

  let notificationResult: { triggered: boolean; sent: number; emailsSent: number; skippedDuplicates: number } | null = null;
  try {
    notificationResult = await notifyHolidayIfTomorrow(runtime, {
      id,
      companyId: existingCompanyId,
      name,
      startsOn,
      endsOn,
      isPaid,
    });
  } catch {
    // Non-fatal
  }

  return NextResponse.json({
    success: true,
    id,
    holiday: { id, companyId: existingCompanyId, name, startsOn, endsOn, isPaid, decidedBy },
    notifications: notificationResult,
  });
}

export async function DELETE(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (!isAdmin(auth.user.role)) return NextResponse.json({ error: 'Only HR administrators can delete holidays.' }, { status: 403 });

  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Missing holiday id.' }, { status: 400 });

  const h = await runtime.DB.prepare('SELECT company_id FROM holidays WHERE id = ?').bind(id).first<{ company_id: number | null }>();
  if (!h) return NextResponse.json({ error: 'Holiday not found.' }, { status: 404 });
  if (auth.user.role !== 'super_admin' && (h.company_id == null || Number(h.company_id) !== auth.scope)) {
    return NextResponse.json({ error: 'You can only delete your own company\'s holidays.' }, { status: 403 });
  }

  await runtime.DB.prepare('DELETE FROM holidays WHERE id = ?').bind(id).run();
  return NextResponse.json({ success: true, id });
}
