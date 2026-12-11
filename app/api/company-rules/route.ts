import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/db';
import { companyRules } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { requireAuth } from '@/app/lib/auth/guard';
import { effectiveScope } from '@/app/lib/leave/helpers';

export async function GET(req: NextRequest) {
  const guard = await requireAuth(req, { skipCsrf: true });
  if (!guard.ok) return guard.response;

  const url = new URL(req.url);
  const requested = url.searchParams.get('companyId');
  const scope = effectiveScope(guard.ctx.user, requested ? Number(requested) : null);

  if (scope.companyId == null) return NextResponse.json({ rules: {} });

  const db = getDb();
  const rows = await db.select().from(companyRules).where(eq(companyRules.companyId, scope.companyId));

  const rules: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      rules[r.ruleKey] = JSON.parse(r.ruleValue);
    } catch {
      rules[r.ruleKey] = r.ruleValue;
    }
  }
  return NextResponse.json({ rules });
}

export async function PUT(req: NextRequest) {
  const guard = await requireAuth(req, { roles: ['company_admin', 'super_admin'] });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as { key?: string; value?: unknown; companyId?: number };
  if (typeof body.key !== 'string' || !body.key.trim()) {
    return NextResponse.json({ error: 'key is required' }, { status: 400 });
  }

  if (body.key === 'attendance.half_day_cutoff'
    && (typeof body.value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(body.value))) {
    return NextResponse.json({ error: 'Half-day cutoff must use 24-hour HH:MM format' }, { status: 400 });
  }
  if (body.key === 'attendance.weekend_days'
    && (!Array.isArray(body.value)
      || body.value.some(day => !Number.isInteger(day) || Number(day) < 0 || Number(day) > 6)
      || new Set(body.value).size !== body.value.length)) {
    return NextResponse.json({ error: 'Weekend days must be a list of unique weekday numbers from 0 to 6' }, { status: 400 });
  }

  const scope = effectiveScope(guard.ctx.user, body.companyId ? Number(body.companyId) : null);
  if (scope.companyId == null) {
    return NextResponse.json({ error: 'companyId is required' }, { status: 400 });
  }

  const valueJson = typeof body.value === 'string' ? body.value : JSON.stringify(body.value ?? null);
  const db = getDb();
  const now = new Date();

  await db.insert(companyRules).values({
      companyId: scope.companyId,
      ruleKey: body.key,
      ruleValue: valueJson,
      updatedBy: guard.ctx.user.email,
      updatedAt: now,
    }).onConflictDoUpdate({
      target: [companyRules.companyId, companyRules.ruleKey],
      set: { ruleValue: valueJson, updatedBy: guard.ctx.user.email, updatedAt: now },
    });

  return NextResponse.json({ success: true });
}
