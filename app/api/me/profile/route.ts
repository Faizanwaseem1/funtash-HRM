import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuthD1 } from '@/app/lib/auth/d1-guard';

const runtime = getRuntimeEnv() as unknown as { DB: DbClient };

/**
 * GET /api/me/profile
 * The signed-in employee's OWN record (taken from the session, never from the request)
 * plus their company's next holiday. Used by the Employee Portal.
 */
export async function GET(request: Request) {
  const auth = await requireAuthD1(request);
  if (!auth.ok) return auth.response;
  const employeeId = auth.user.employeeId;
  if (!employeeId) return NextResponse.json({ error: 'Your login is not linked to an employee record.' }, { status: 404 });

  const e = await runtime.DB.prepare(
    `SELECT e.id, e.full_name, e.staff_id, e.cnic, e.phone, e.whatsapp, e.joined_at, e.department,
            e.working_email, e.personal_email, e.company_id, e.status,
            e.emergency_name, e.emergency_relation, e.emergency_phone,
            d.name AS designation, c.name AS company
       FROM employees e
       LEFT JOIN designations d ON d.id = e.designation_id
       LEFT JOIN companies c ON c.id = e.company_id
      WHERE e.id = ?`,
  ).bind(employeeId).first<Record<string, unknown>>();
  if (!e) return NextResponse.json({ error: 'Employee record not found.' }, { status: 404 });

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const holiday = await runtime.DB.prepare(
    `SELECT name, starts_on AS startsOn, ends_on AS endsOn
       FROM holidays
      WHERE (company_id = ? OR company_id IS NULL) AND ends_on >= ?
      ORDER BY starts_on LIMIT 1`,
  ).bind(e.company_id, today).first<{ name: string; startsOn: string; endsOn: string }>().catch(() => null);

  const clean = (v: unknown) => {
    const s = String(v ?? '').trim();
    return !s || /^pending/i.test(s) ? '' : s; // device-created placeholders ("Pending", "PENDING-ZK-…") are not shown
  };

  return NextResponse.json({
    employee: {
      id: Number(e.id),
      name: String(e.full_name || ''),
      staffId: clean(e.staff_id),
      cnic: clean(e.cnic),
      phone: clean(e.phone) || clean(e.whatsapp),
      joinedAt: clean(e.joined_at),
      designation: clean(e.designation),
      department: clean(e.department),
      company: String(e.company || ''),
      email: clean(e.working_email) || clean(e.personal_email),
      emergency: [clean(e.emergency_name), clean(e.emergency_relation) ? `(${clean(e.emergency_relation)})` : '', clean(e.emergency_phone)].filter(Boolean).join(' · ').replace(' · (', ' ('),
    },
    nextHoliday: holiday ?? null,
  }, { headers: { 'cache-control': 'no-store' } });
}
