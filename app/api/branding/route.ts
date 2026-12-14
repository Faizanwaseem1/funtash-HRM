import { NextResponse } from 'next/server';
import { companyRuntime as rt } from '@/app/lib/companies/store';

/**
 * GET /api/branding  (public — used by the login page)
 * Name + logo of the primary company, so the login screen shows "<Company> HRM".
 */
export async function GET() {
  try {
    const row = await rt.DB.prepare(
      `SELECT c.name, c.logo_url FROM companies c
        WHERE c.id = COALESCE(
          (SELECT CAST(value AS SIGNED) FROM app_settings WHERE \`key\` = 'primary_company_id'),
          (SELECT MIN(id) FROM companies))`,
    ).first<{ name: string; logo_url: string | null }>();
    return NextResponse.json(
      { name: row?.name || '', logoUrl: row?.logo_url || null },
      { headers: { 'Cache-Control': 'public, max-age=300' } },
    );
  } catch {
    return NextResponse.json({ name: '', logoUrl: null });
  }
}
