import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';

type Runtime = { DB: DbClient; BIOMETRIC_DEVICE_KEY?: string };
const runtime = getRuntimeEnv() as unknown as Runtime;

function bearer(request: Request): string | null {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

export async function POST(request: Request) {
  try {
    const expected = runtime.BIOMETRIC_DEVICE_KEY;
    if (!expected) {
      return NextResponse.json({ error: 'Biometric sync is not configured on the server.' }, { status: 503 });
    }
    const token = bearer(request);
    if (!token || token !== expected) {
      return NextResponse.json({ error: 'Invalid device credentials.' }, { status: 401 });
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }

    const companyName = String(body?.companyName || 'Funtash Technologies').trim();
    const users = Array.isArray(body?.users) ? body.users : [];

    const companyRow = await runtime.DB
      .prepare('SELECT id FROM companies WHERE name = ? LIMIT 1')
      .bind(companyName)
      .first<{ id: number }>();
    const companyId = companyRow?.id ?? 1;

    let matched = 0, unmatched = 0, updated = 0;
    const samples: Array<{ biometricCode: string; name: string; result: string }> = [];

    for (const u of users) {
      const biometricCode = String(u?.biometricCode ?? '').trim();
      const name = String(u?.name ?? '').trim() || `Biometric User ${biometricCode}`;
      if (!biometricCode) continue;

      // 1) match on biometric_code already set
      const byCode = await runtime.DB
        .prepare('SELECT id, full_name, cnic, status FROM employees WHERE biometric_code = ? LIMIT 1')
        .bind(biometricCode)
        .first<{ id: number; full_name: string; cnic: string; status: string }>();
      if (byCode) {
        // Auto-created placeholder ("Biometric User D3-5", hidden as inactive) and the machine has a real
        // name now: give it the name and make it active so its punches show on the Attendance pages.
        const realName = !/^(Biometric User|Employee)\s/i.test(name);
        if (realName && /^(Biometric User|Employee)\s/i.test(String(byCode.full_name)) && String(byCode.cnic || '').startsWith('PENDING-')) {
          await runtime.DB
            .prepare("UPDATE employees SET full_name = ?, status = 'active' WHERE id = ?")
            .bind(name.slice(0, 120), byCode.id)
            .run();
          updated++;
        }
        matched++;
        if (samples.length < 5) samples.push({ biometricCode, name, result: 'already-mapped' });
        continue;
      }

      // 2) match on exact full_name (case-insensitive)
      const byName = await runtime.DB
        .prepare('SELECT id, biometric_code FROM employees WHERE lower(trim(full_name)) = lower(?) LIMIT 1')
        .bind(name)
        .first<{ id: number; biometric_code: string | null }>();
      if (byName) {
        if (!byName.biometric_code) {
          await runtime.DB
            .prepare('UPDATE employees SET biometric_code = ? WHERE id = ?')
            .bind(biometricCode, byName.id)
            .run();
          updated++;
        }
        matched++;
        if (samples.length < 5) samples.push({ biometricCode, name, result: 'matched-by-name' });
        continue;
      }

      // 3) match on employee_code = biometricCode
      const byEmp = await runtime.DB
        .prepare('SELECT id, biometric_code FROM employees WHERE employee_code = ? LIMIT 1')
        .bind(biometricCode)
        .first<{ id: number; biometric_code: string | null }>();
      if (byEmp) {
        if (!byEmp.biometric_code) {
          await runtime.DB
            .prepare('UPDATE employees SET biometric_code = ? WHERE id = ?')
            .bind(biometricCode, byEmp.id)
            .run();
          updated++;
        }
        matched++;
        if (samples.length < 5) samples.push({ biometricCode, name, result: 'matched-by-employee-code' });
        continue;
      }

      unmatched++;
      if (samples.length < 5) samples.push({ biometricCode, name, result: 'unmatched' });
    }

    return NextResponse.json({
      synced: users.length,
      companyId,
      matched,
      updated,
      unmatched,
      samples,
    });
  } catch (err: any) {
    console.error('[POST /api/biometric/employees]', err);
    return NextResponse.json({ error: err?.message ?? 'Unable to sync biometric employees.' }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({ error: 'Use POST.' }, { status: 405 });
}