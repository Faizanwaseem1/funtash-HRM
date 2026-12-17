import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuth, type AuthUser } from '@/app/lib/auth/guard';

export const companyRuntime = getRuntimeEnv() as unknown as { DB: DbClient };

/** Logged-in users only. GET skips CSRF; changes require the CSRF header (sent by apiFetch). */
export async function requireCompanyUser(request: Request) {
  const safe = ['GET', 'HEAD'].includes(request.method.toUpperCase());
  return requireAuth(request, { skipCsrf: safe });
}

export function canEditCompany(user: AuthUser, companyId: number) {
  return user.role === 'super_admin' || (user.role === 'company_admin' && user.companyId === companyId);
}

export function forbid(message = 'You do not have permission to change this company.') {
  return NextResponse.json({ error: message }, { status: 403 });
}

export function initialsOf(name: string) {
  return (
    name.trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || 'CO'
  );
}

export const COMPANY_SELECT = `SELECT c.id, c.name, c.address, c.logo_key, c.logo_url, c.focal_person_name, c.focal_person_email,
  c.phone, c.website, c.parent_company_id, c.allocated_employees, c.is_active, c.created_at, c.updated_by, c.updated_at,
  (SELECT COUNT(*) FROM employees e WHERE e.company_id = c.id AND lower(e.status) NOT IN ('terminated', 'resigned', 'inactive')) AS employee_count
  FROM companies c`;

/** Shape returned to the browser (keeps the fields older screens already use). */
export function publicCompany(r: Record<string, unknown>, primaryId: number | null) {
  const name = String(r.name ?? '');
  const initials = String(r.logo_key || '') && String(r.logo_key).length <= 3 ? String(r.logo_key) : initialsOf(name);
  const focalEmail = String(r.focal_person_email || '');
  const website = String(r.website || '');
  return {
    id: Number(r.id),
    name,
    address: String(r.address || ''),
    logo: initials,
    logoKey: initials,
    logoUrl: r.logo_url ? String(r.logo_url) : null,
    focalPersonName: String(r.focal_person_name || ''),
    focalPersonEmail: focalEmail,
    ownerEmail: focalEmail,
    hrEmail: focalEmail,
    phone: String(r.phone || ''),
    website: website === 'Not configured' ? '' : website,
    isActive: Boolean(Number(r.is_active ?? 1)),
    parentCompanyId: r.parent_company_id == null ? null : Number(r.parent_company_id),
    allocatedEmployees: r.allocated_employees == null ? null : Number(r.allocated_employees),
    isPrimary: primaryId != null && Number(r.id) === primaryId,
    createdAt: r.created_at == null ? null : Number(r.created_at),
    updatedBy: r.updated_by ? String(r.updated_by) : null,
    updatedAt: r.updated_at == null ? null : Number(r.updated_at),
    employeeCount: Number(r.employee_count || 0),
  };
}

export type CompanyInput = {
  name?: string;
  address?: string;
  focalPersonName?: string;
  focalPersonEmail?: string;
  phone?: string;
  website?: string;
  isActive?: boolean;
  isPrimary?: boolean;
  logoUrl?: string | null;
};

/** Placeholder text the form shows for empty fields — never saved as real values. */
const PLACEHOLDERS = /^(not configured|not assigned|address pending|n\/a|-)$/i;
export function cleanText(v: unknown) {
  const s = String(v ?? '').trim();
  return PLACEHOLDERS.test(s) ? '' : s;
}

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/;

export function validateCompany(input: CompanyInput, creating: boolean) {
  const fields: Record<string, string> = {};
  for (const k of ['address', 'focalPersonName', 'focalPersonEmail', 'phone', 'website'] as const) {
    if (input[k] !== undefined) input[k] = cleanText(input[k]);
  }
  if (input.website && !/^https?:\/\//i.test(input.website)) input.website = 'https://' + input.website.replace(/^\/+/, '');
  const name = String(input.name ?? '').trim();
  if (creating || input.name !== undefined) {
    if (!name) fields.name = 'Company name is required.';
    else if (name.length > 120) fields.name = 'Keep the name under 120 characters.';
  }
  const email = String(input.focalPersonEmail ?? '').trim();
  if (email && !EMAIL_RE.test(email)) fields.focalPersonEmail = 'Enter a valid email address.';
  const website = String(input.website ?? '').trim();
  if (website && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(website)) fields.website = 'Enter a website like yourcompany.com, or leave it empty.';
  const logoUrl = input.logoUrl;
  if (logoUrl && !/^(https:\/\/[^\s]+|\/[A-Za-z0-9._\-/?=&]+)$/.test(String(logoUrl))) fields.logoUrl = 'Use an https:// image link, or upload a file.';
  return fields;
}
