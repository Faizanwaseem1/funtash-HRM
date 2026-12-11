import type { DbClient } from '@/db';
/** Server helpers for employee profile photos (table employee_photos). */
const MAX_BYTES = 400_000; // ~300 KB image after base64

export function validPhoto(value: unknown): string | null {
  const s = String(value ?? '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s)) return null;
  return s.length <= MAX_BYTES ? s : null;
}

export async function savePhoto(db: DbClient, employeeId: number, dataUrl: string) {
  const now = Date.now();
  await db.prepare(
    `INSERT INTO employee_photos (employee_id, data, updated_at) VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)`,
  ).bind(employeeId, dataUrl, now).run();
  return now;
}

/** id → photo URL for the employees that have a photo. Never throws (returns an empty map if the table is missing). */
export async function photoUrls(db: DbClient, ids: number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  for (let i = 0; i < ids.length; i += 90) {
    const part = ids.slice(i, i + 90);
    try {
      const r = await db.prepare(
        `SELECT employee_id, updated_at FROM employee_photos WHERE employee_id IN (${part.map(() => '?').join(',')})`,
      ).bind(...part).all<{ employee_id: number; updated_at: number }>();
      for (const row of r.results ?? []) out.set(Number(row.employee_id), `/api/employees/photo?id=${row.employee_id}&v=${row.updated_at}`);
    } catch {
      return out;
    }
  }
  return out;
}
