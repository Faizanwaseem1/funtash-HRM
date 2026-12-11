import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1, type D1AuthOk } from '@/app/lib/auth/d1-guard';
import type { EodRuntime } from './eod';

export const eodRuntime = getRuntimeEnv() as unknown as EodRuntime;

/** HR admins only. Company admins are limited to their own company. */
export async function requireReportAdmin(request: Request): Promise<{ auth: D1AuthOk } | { response: Response }> {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return { response: auth.response };
  if (!['super_admin', 'company_admin'].includes(auth.user.role)) {
    return { response: NextResponse.json({ error: 'Only HR administrators can manage daily reports.' }, { status: 403 }) };
  }
  return { auth };
}

export function companyAllowed(auth: D1AuthOk, companyId: number) {
  return Number.isInteger(companyId) && companyId > 0 && (auth.scope === null || auth.scope === companyId);
}
