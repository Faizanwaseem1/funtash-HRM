import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth, type AuthUser } from '@/app/lib/auth/guard';
import { normalizeCompanyShifts, type CompanyShift } from '@/app/lib/attendance/shifts';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;
const RULE_KEY = 'attendance.shifts';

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
    return { ok: false, status: 403, error: 'You can only manage your own company shifts.' };
  }
  return { ok: true, companyId: ownId };
}

async function loadShifts(companyId: number): Promise<CompanyShift[]> {
  const row = await db()
    .prepare('SELECT rule_value FROM company_rules WHERE company_id = ? AND rule_key = ? LIMIT 1')
    .bind(companyId, RULE_KEY)
    .first<{ rule_value: string }>()
    .catch(() => null);
  if (!row?.rule_value) return [];
  try {
    const parsed = JSON.parse(row.rule_value);
    const norm = normalizeCompanyShifts(parsed);
    return norm.ok ? norm.shifts : [];
  } catch {
    return [];
  }
}

/** GET /api/companies/shifts?companyId=... */
export async function GET(request: Request) {
  const guard = await requireAuth(request, { skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(request.url);
  const resolved = resolveCompanyId(guard.ctx.user, url.searchParams.get('companyId'));
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const shifts = await loadShifts(resolved.companyId);
  return NextResponse.json({ shifts });
}

/** PUT /api/companies/shifts — HR admin saves optional named shifts for a company. */
export async function PUT(request: Request) {
  const guard = await requireAuth(request, { roles: ['super_admin', 'company_admin'] });
  if (!guard.ok) return guard.response;

  const body = (await request.json().catch(() => ({}))) as {
    companyId?: number | string;
    shifts?: unknown;
  };
  const resolved = resolveCompanyId(guard.ctx.user, body.companyId);
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const norm = normalizeCompanyShifts(body.shifts ?? []);
  if (!norm.ok) {
    return NextResponse.json({ error: norm.error }, { status: 400 });
  }

  const now = Date.now();
  await db()
    .prepare(
      `INSERT INTO company_rules (company_id, rule_key, rule_value, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         rule_value = VALUES(rule_value),
         updated_by = VALUES(updated_by),
         updated_at = VALUES(updated_at)`,
    )
    .bind(
      resolved.companyId,
      RULE_KEY,
      JSON.stringify(norm.shifts),
      guard.ctx.user.email,
      now,
    )
    .run();

  return NextResponse.json({ ok: true, shifts: norm.shifts });
}
