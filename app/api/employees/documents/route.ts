import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { fetchFileResponse } from '@/app/lib/fileStorage';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';
import { loadCompanyEntitlement } from '@/app/lib/saas/plans';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/**
 * GET /api/employees/documents?key=...&download=1
 * Signed-in only. The file must belong to an employee the user may see:
 *  - super admin: any employee
 *  - company admin: employees of their company
 *  - employee: only their own documents that HR marked "shown"
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  if (auth.user.role !== 'super_admin') {
    const cid = auth.scope ?? auth.user.companyId;
    if (cid) {
      const ent = await loadCompanyEntitlement(cid);
      if (ent?.planCode === 'starter') {
        return new Response('Employee documents require Business or Enterprise plan.', { status: 403 });
      }
    }
  }

  const url = new URL(request.url);
  const key = url.searchParams.get('key');
  const download = url.searchParams.get('download') === '1';
  if (!key) return new Response('Missing key', { status: 400 });

  // Who owns this file?
  let owner = await runtime.DB.prepare(
    'SELECT id, company_id FROM employees WHERE cnic_doc = ? OR education_doc = ? OR experience_doc = ? LIMIT 1',
  ).bind(key, key, key).first<{ id: number; company_id: number }>();
  if (!owner) {
    owner = await runtime.DB.prepare(
      'SELECT e.id, e.company_id FROM employee_documents d JOIN employees e ON e.id = d.employee_id WHERE d.file_key = ? LIMIT 1',
    ).bind(key).first<{ id: number; company_id: number }>().catch(() => null);
  }
  if (!owner) return new Response('File not found', { status: 404 });

  const isAdmin = auth.user.role === 'super_admin' || auth.user.role === 'company_admin';
  let allowed =
    auth.user.role === 'super_admin' ||
    (auth.user.role === 'company_admin' && auth.scope !== null && Number(owner.company_id) === auth.scope);
  if (!isAdmin && auth.employeeScope !== null && Number(owner.id) === auth.employeeScope) {
    // Employees open only documents HR has made visible to them.
    allowed = !!(await runtime.DB.prepare(
      'SELECT 1 FROM employee_documents WHERE file_key = ? AND employee_id = ? AND visible_to_employee = 1 LIMIT 1',
    ).bind(key, auth.employeeScope).first());
  }
  if (!allowed) return new Response('File not found', { status: 404 });

  const response = await fetchFileResponse(key, download);
  if (!response) return new Response('File not found', { status: 404 });
  try { response.headers.set('cache-control', 'private, no-store'); } catch { /* immutable headers */ }
  return response;
}
