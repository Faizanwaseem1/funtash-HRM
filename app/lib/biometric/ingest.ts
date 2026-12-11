/**
 * Saves punches sent by the office connector (POST /api/biometric/punch).
 *
 *  - Each punch is stored once: the unique key is (device, "<deviceUserId>:<ISO time>"), the same key used
 *    since the start, so re-sending old punches (e.g. after an outage) never creates duplicates.
 *  - The employee is found by biometric code = device prefix + device user id (e.g. "D3-119").
 *    An unknown user gets a pending employee record (same format as before) so HR can complete it.
 *  - Punches before the device's "Import from" date are ignored.
 *  - The legacy `attendance` table (check-in / check-out / late minutes per day) is rebuilt for every
 *    employee-day that received a new punch. Payroll and the Employee Inspector read the punches directly.
 */
import { assignPunchTypes, workDateForPunch, type PunchSchedule } from '@/app/lib/attendance/punch-types';
import { classifyPunch } from '@/app/lib/attendance/classify';
import { DEFAULT_PAYROLL_POLICY, loadPayrollPolicies } from '@/app/lib/payroll/policy';

/** Work date for a punch with the company's shift (overnight shifts belong to their start date). Cached per company. */
function scheduleLoader(db: D1Database) {
  const cache = new Map<number, Promise<PunchSchedule>>();
  return (companyId: number) => {
    let hit = cache.get(companyId);
    if (!hit) {
      hit = loadPayrollPolicies(db, [companyId])
        .then(m => m.get(companyId) ?? DEFAULT_PAYROLL_POLICY)
        .catch(() => DEFAULT_PAYROLL_POLICY)
        .then(p => ({ shiftStart: p.shiftStart, shiftEnd: p.shiftEnd }));
      cache.set(companyId, hit);
    }
    return hit;
  };
}

export type IncomingPunch = {
  /** User id as stored on the machine, e.g. "119". */
  deviceUserId: string;
  /** Punch time, ms since epoch. */
  at: number;
  /** Name stored on the machine, if the connector sends it. */
  name?: string | null;
};

export type DeviceRow = { id: number; company_id: number; code_prefix: string | null; import_from: number | null; is_enabled: number };

export type IngestResult = {
  received: number;
  imported: number;
  duplicates: number;
  skipped: number;
  unmatched: number;
  createdEmployees: number;
};

const CHUNK = 80; // D1: max 100 bound values per statement
const REPEAT_MS = 5 * 60 * 1000;

function chunks<T>(list: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export function biometricCodeFor(device: DeviceRow, deviceUserId: string) {
  const prefix = String(device.code_prefix || '');
  const raw = String(deviceUserId).trim();
  return prefix && !raw.startsWith(prefix) ? prefix + raw : raw;
}

export function eventIdFor(deviceUserId: string, at: number) {
  return `${String(deviceUserId).trim()}:${new Date(at).toISOString()}`;
}

export async function ingestPunches(db: D1Database, device: DeviceRow, incoming: IncomingPunch[]): Promise<IngestResult> {
  const now = Date.now();
  const result: IngestResult = { received: incoming.length, imported: 0, duplicates: 0, skipped: 0, unmatched: 0, createdEmployees: 0 };

  // 1) Clean + de-duplicate inside the batch
  const seen = new Set<string>();
  const punches: (IncomingPunch & { code: string; eventId: string })[] = [];
  for (const p of incoming) {
    const userId = String(p.deviceUserId ?? '').trim();
    const at = Number(p.at);
    if (!userId || !Number.isFinite(at) || at <= 0 || at > now + 24 * 60 * 60 * 1000) { result.skipped++; continue; }
    if (device.import_from != null && at < Number(device.import_from)) { result.skipped++; continue; }
    const eventId = eventIdFor(userId, at);
    if (seen.has(eventId)) { result.duplicates++; continue; }
    seen.add(eventId);
    punches.push({ deviceUserId: userId, at, name: p.name, code: biometricCodeFor(device, userId), eventId });
  }
  if (!punches.length) return result;

  // 2) Which of these are already stored?
  const existing = new Set<string>();
  for (const part of chunks(punches.map(p => p.eventId), CHUNK)) {
    const r = await db.prepare(
      `SELECT device_event_id FROM biometric_punches WHERE device_id = ? AND device_event_id IN (${part.map(() => '?').join(',')})`,
    ).bind(device.id, ...part).all<{ device_event_id: string }>();
    for (const row of r.results ?? []) existing.add(row.device_event_id);
  }
  const fresh = punches.filter(p => !existing.has(p.eventId));
  result.duplicates += punches.length - fresh.length;
  if (!fresh.length) return result;

  // 3) Employees for these codes (create pending ones for unknown users)
  const codes = Array.from(new Set(fresh.map(p => p.code)));
  const empByCode = new Map<string, { id: number; full_name: string; company_id: number }>();
  for (const part of chunks(codes, CHUNK)) {
    const r = await db.prepare(
      `SELECT id, full_name, company_id, biometric_code FROM employees WHERE biometric_code IN (${part.map(() => '?').join(',')})`,
    ).bind(...part).all<{ id: number; full_name: string; company_id: number; biometric_code: string }>();
    for (const e of r.results ?? []) empByCode.set(e.biometric_code, { id: Number(e.id), full_name: e.full_name, company_id: Number(e.company_id) });
  }
  // Names from the machine. The connector sends "Biometric User D3-5" / "Employee D3-5" when the
  // machine has no name: those are placeholders, not names.
  const isPlaceholder = (n: string) => /^(Biometric User|Employee)\s/i.test(n);
  const nameByCode = new Map<string, string>();
  for (const p of fresh) {
    const n = String(p.name ?? '').trim();
    if (n && !isPlaceholder(n)) nameByCode.set(p.code, n.slice(0, 120));
  }

  const today = new Date(now + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  for (const code of codes) {
    let known = empByCode.get(code);
    const name = nameByCode.get(code);

    if (!known) {
      // Auto-created earlier but its biometric code was cleared/changed: find it by its employee code.
      const byEmpCode = await db.prepare(
        "SELECT id, full_name, company_id, biometric_code FROM employees WHERE employee_code = ? AND (biometric_code IS NULL OR trim(biometric_code) = '')",
      ).bind(`ZK-${code}`).first<{ id: number; full_name: string; company_id: number }>();
      if (byEmpCode) {
        await db.prepare('UPDATE employees SET biometric_code = ? WHERE id = ?').bind(code, byEmpCode.id).run();
        known = { id: Number(byEmpCode.id), full_name: byEmpCode.full_name, company_id: Number(byEmpCode.company_id) };
        empByCode.set(code, known);
      }
    }

    if (known) {
      // Placeholder employee created by an earlier sync, and the machine now has a real name:
      // use the name and make the employee active (as the original connector route did).
      if (name && isPlaceholder(known.full_name)) {
        await db.prepare(
          "UPDATE employees SET full_name = ?, status = CASE WHEN cnic LIKE 'PENDING-%' THEN 'active' ELSE status END WHERE id = ?",
        ).bind(name, known.id).run();
        known.full_name = name;
      }
      continue;
    }

    const empCode = `ZK-${code}`;
    await db.prepare(
      `INSERT OR IGNORE INTO employees
         (employee_code, company_id, full_name, father_name, cnic, date_of_birth, address, personal_email, phone,
          emergency_name, emergency_relation, emergency_phone, joined_at, status, created_at, biometric_code, working_email, employment_category)
       VALUES (?, ?, ?, 'Pending', ?, '1900-01-01', 'Pending', ?, 'Pending', 'Pending', 'Pending', 'Pending', ?, ?, ?, ?, '', 'Permanent')`,
    ).bind(
      empCode, device.company_id, name || `Biometric User ${code}`, `PENDING-${empCode}`, `zk-${code}@pending.local`,
      today, name ? 'active' : 'inactive', now, code,
    ).run();
    const created = await db.prepare('SELECT id, full_name, company_id FROM employees WHERE biometric_code = ?')
      .bind(code).first<{ id: number; full_name: string; company_id: number }>();
    if (created) {
      empByCode.set(code, { id: Number(created.id), full_name: created.full_name, company_id: Number(created.company_id) });
      result.createdEmployees++;
    }
  }

  // Earlier punches of these people that were saved without an employee: link them now.
  for (const [code, emp] of empByCode) {
    await db.prepare(
      "UPDATE biometric_punches SET employee_id = ?, recognition_status = 'recognized' WHERE employee_id IS NULL AND biometric_code = ?",
    ).bind(emp.id, code).run();
  }

  // 4) Insert the punches (INSERT OR IGNORE = safe if the connector sends the same batch twice at once)
  const statements = fresh.map(p => {
    const emp = empByCode.get(p.code);
    if (!emp) result.unmatched++;
    return db.prepare(
      `INSERT OR IGNORE INTO biometric_punches
         (device_event_id, device_id, employee_id, biometric_code, punched_at, punch_type, confidence, recognition_status, received_at)
       VALUES (?, ?, ?, ?, ?, 'IN', NULL, ?, ?)`,
    ).bind(p.eventId, device.id, emp?.id ?? null, p.code, p.at, emp ? 'recognized' : 'unmatched', now);
  });
  for (const part of chunks(statements, 50)) {
    const res = await db.batch(part);
    for (const r of res) result.imported += Number(r.meta?.changes ?? 0);
  }
  result.duplicates += fresh.length - result.imported;

  // 5) Rebuild IN/OUT types and the legacy attendance rows for every employee-day that got a new punch
  const scheduleFor = scheduleLoader(db);
  const touched = new Map<string, { employeeId: number; companyId: number; workDate: string }>();
  for (const p of fresh) {
    const emp = empByCode.get(p.code);
    if (!emp) continue;
    const workDate = workDateForPunch(p.at, await scheduleFor(emp.company_id));
    touched.set(`${emp.id}|${workDate}`, { employeeId: emp.id, companyId: emp.company_id, workDate });
  }
  for (const t of touched.values()) {
    try {
      await rebuildDay(db, t.employeeId, t.companyId, t.workDate, await scheduleFor(t.companyId));
    } catch (error) {
      console.error('[biometric ingest] attendance rebuild failed', t, error);
    }
  }

  return result;
}

/** Recomputes punch_type for the day's punches and upserts the legacy attendance row. */
async function rebuildDay(db: D1Database, employeeId: number, companyId: number, workDate: string, schedule: PunchSchedule) {
  // Load the calendar day plus the next morning (covers overnight shifts); keep only this work date.
  const start = Date.parse(`${workDate}T00:00:00+05:00`);
  const r = await db.prepare(
    `SELECT id, punched_at, device_id FROM biometric_punches
      WHERE employee_id = ? AND punched_at >= ? AND punched_at < ? ORDER BY punched_at ASC, id ASC`,
  ).bind(employeeId, start, start + 36 * 60 * 60 * 1000).all<{ id: number; punched_at: number; device_id: number }>();
  const all = r.results ?? [];
  const day = all.filter(p => workDateForPunch(Number(p.punched_at), schedule) === workDate);
  if (!day.length) return;

  const typed = assignPunchTypes(day.map(p => ({ ...p, punched_at: Number(p.punched_at) })), () => String(employeeId));
  await db.batch(typed.map(p => db.prepare('UPDATE biometric_punches SET punch_type = ? WHERE id = ?').bind(p.punch_type, p.id)));

  const first = typed[0];
  const lastReal = [...typed].reverse().find(p => !p.repeat_scan && p.punched_at - first.punched_at >= REPEAT_MS) ?? null;
  const startAt = first.punched_at;
  const endAt = lastReal && lastReal.punch_type === 'OUT' ? lastReal.punched_at : null;
  const cls = await classifyPunch(db, companyId, workDate, startAt);
  const status = cls.status === 'weekend' || cls.status === 'holiday' ? 'present' : cls.status;
  const worked = endAt ? Math.max(0, Math.floor((endAt - startAt) / 60000) - 60) : 0;

  await db.prepare(
    `INSERT INTO attendance (employee_id, work_date, start_at, end_at, break_minutes, late_minutes, absent_minutes, overtime_minutes, payable_minutes, status, device_id)
     VALUES (?, ?, ?, ?, 60, ?, 0, 0, ?, ?, ?)
     ON CONFLICT(employee_id, work_date) DO UPDATE SET
       start_at = excluded.start_at, end_at = excluded.end_at, late_minutes = excluded.late_minutes,
       payable_minutes = excluded.payable_minutes, status = excluded.status, device_id = excluded.device_id`,
  ).bind(employeeId, workDate, startAt, endAt, cls.lateMinutes, worked, status, first.device_id).run();
}
