import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { PLAN_MODULES, parsePlanFeatures } from '@/app/lib/saas/plans';
import { loadSupportSettings } from '@/app/api/super-admin/support-settings/route';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

export const dynamic = 'force-dynamic';

/** GET /api/public/plans — public active SaaS plans + primary brand info (no auth required). */
export async function GET() {
  try {
    const [supportCfg, brandRow, planRows] = await Promise.all([
      loadSupportSettings(),
      db()
        .prepare(
          `SELECT c.name, c.logo_url, c.focal_person_email, c.phone
             FROM companies c
            WHERE c.id = COALESCE(
              (SELECT CAST(value AS SIGNED) FROM app_settings WHERE \`key\` = 'primary_company_id'),
              (SELECT MIN(id) FROM companies)
            )`,
        )
        .first<{ name: string; logo_url: string | null; focal_person_email: string | null; phone: string | null }>(),
      db()
        .prepare(
          `SELECT id, code, name, description, monthly_price, quarterly_price, annual_price, extra_employee_price,
                  currency, max_employees, max_branches, max_admins, features_json, highlights_json, is_popular, cta_label, sort_order
             FROM subscription_plans
            WHERE is_active = 1
            ORDER BY sort_order ASC, id ASC`,
        )
        .all<Record<string, unknown>>(),
    ]);

    return NextResponse.json({
      brand: {
        name: brandRow?.name || 'HRM Platform',
        logoUrl: brandRow?.logo_url || null,
        email: supportCfg.supportEmail || brandRow?.focal_person_email || null,
        phone: supportCfg.supportWhatsapp || brandRow?.phone || null,
      },
      modules: PLAN_MODULES,
      plans: (planRows.results || []).map(r => ({
        id: Number(r.id),
        code: String(r.code),
        name: String(r.name),
        description: r.description ? String(r.description) : '',
        monthlyPrice: Number(r.monthly_price ?? 0),
        quarterlyPrice: Number(r.quarterly_price ?? 0),
        annualPrice: Number(r.annual_price ?? 0),
        extraEmployeePrice: Number(r.extra_employee_price ?? 0),
        currency: String(r.currency || 'USD'),
        maxEmployees: Number(r.max_employees ?? 0),
        maxBranches: Number(r.max_branches ?? 0),
        maxAdmins: Number(r.max_admins ?? 0),
        features: parsePlanFeatures(r.features_json),
        highlights: (() => {
          try {
            const a = JSON.parse(String(r.highlights_json || '[]'));
            return Array.isArray(a) ? a.map((x: unknown) => String(x || '')).filter(Boolean) : [];
          } catch {
            return [];
          }
        })(),
        isPopular: Boolean(r.is_popular),
        ctaLabel: r.cta_label ? String(r.cta_label) : 'Get started',
      })),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message || 'Could not load plans.' }, { status: 500 });
  }
}
