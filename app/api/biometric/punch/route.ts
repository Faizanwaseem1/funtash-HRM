import { NextResponse } from 'next/server';
import { agentAuthError, runtime } from '@/app/lib/biometric/device-store';
import { ingestPunches, type DeviceRow, type IncomingPunch } from '@/app/lib/biometric/ingest';
import { getPunchFeed } from './feed';

/**
 * /api/biometric/punch
 *
 *   GET   live punch feed for the Attendance, Overview and Biometric Devices pages (see ./feed.ts).
 *   POST  the office connector sends the punches it read from a machine (Bearer connector secret).
 *
 * NOTE (2026-10-14): on 2026-10-12 this file was accidentally overwritten with a copy of
 * ./export/route.ts, which removed both handlers — punches stopped arriving and the live feed went empty.
 * The export lives in ./export/route.ts ONLY. Do not copy it here again.
 */

export async function GET(request: Request) {
  return getPunchFeed(request, runtime.DB);
}

const MAX_BATCH = 20000;

type RawPunch = Record<string, unknown>;

/** Accepts the field names used by node-zklib / zkteco-js and by our connector. */
function pickUserId(p: RawPunch): string {
  const v = p.deviceUserId ?? p.userId ?? p.user_id ?? p.uid ?? p.biometricCode ?? p.biometric_code ?? p.code ?? p.pin;
  return v == null ? '' : String(v).trim();
}

function pickTime(p: RawPunch): number | null {
  const v = p.at ?? p.punchedAt ?? p.punched_at ?? p.timestamp ?? p.recordTime ?? p.record_time ?? p.time;
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v; // seconds or ms
  const s = String(v).trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n < 1e12 ? n * 1000 : n;
  }
  // "2026-10-12 09:10:37" without a timezone = machine clock = Pakistan time.
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const t = Date.parse(s.replace(' ', 'T') + (s.length === 16 ? ':00' : '') + '+05:00');
    return Number.isNaN(t) ? null : t;
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

export async function POST(request: Request) {
  const denied = agentAuthError(request);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const deviceId = Number(body.deviceId ?? body.device_id);
  if (!Number.isInteger(deviceId) || deviceId < 1) {
    return NextResponse.json({ error: 'deviceId is required.' }, { status: 400 });
  }
  const device = await runtime.DB.prepare(
    'SELECT id, company_id, code_prefix, import_from, is_enabled FROM biometric_devices WHERE id = ?',
  ).bind(deviceId).first<DeviceRow>();
  // Error codes the office connector understands (connector/index.cjs).
  if (!device) return NextResponse.json({ error: 'Device not found in HRM.', code: 'UNKNOWN_DEVICE' }, { status: 404 });
  if (!Number(device.is_enabled)) {
    return NextResponse.json({ error: 'This device is disabled in HRM.', code: 'DEVICE_DISABLED' }, { status: 409 });
  }

  const list = (body.punches ?? body.logs ?? body.records ?? body.attendances ?? body.events) as unknown;
  const rawList: RawPunch[] = Array.isArray(list) ? (list as RawPunch[]) : pickUserId(body) ? [body] : [];
  if (!rawList.length) {
    return NextResponse.json({ ok: true, received: 0, imported: 0, duplicates: 0, skipped: 0, unmatched: 0, createdEmployees: 0 });
  }
  if (rawList.length > MAX_BATCH) {
    return NextResponse.json({ error: `Send at most ${MAX_BATCH} punches per request.` }, { status: 413 });
  }

  const prefix = String(device.code_prefix || '');
  const names = (body.users && typeof body.users === 'object') ? (body.users as Record<string, unknown>) : null;
  const punches: IncomingPunch[] = rawList.map(p => {
    let userId = pickUserId(p);
    if (prefix && userId.startsWith(prefix)) userId = userId.slice(prefix.length); // stored ids never include the prefix
    const at = pickTime(p) ?? NaN;
    // The connector sends the machine's name as "employeeName".
    const name = p.employeeName ?? p.name ?? p.userName ?? p.user_name ?? (names ? names[userId] : null);
    return { deviceUserId: userId, at, name: name == null ? null : String(name) };
  });

  // If NOTHING in the batch could be read, answer with an error (never a silent "ok"), so the connector
  // keeps the punches and retries instead of treating them as delivered.
  const readable = punches.filter(p => p.deviceUserId && Number.isFinite(p.at)).length;
  if (readable === 0) {
    const sample = rawList[0] && typeof rawList[0] === 'object' ? Object.keys(rawList[0]).slice(0, 12) : [];
    console.error('[POST /api/biometric/punch] unreadable batch, fields:', sample);
    return NextResponse.json(
      { error: `Could not read any punch (user id + time). Fields received: ${sample.join(', ') || 'none'}.` },
      { status: 422 },
    );
  }

  try {
    const result = await ingestPunches(runtime.DB, device, punches);
    // Mark the device as alive; the connector's own /agent/report call fills in the rest.
    await runtime.DB.prepare(
      "UPDATE biometric_devices SET last_communication_at = ?, status = CASE WHEN is_enabled = 0 THEN 'disabled' ELSE 'online' END WHERE id = ?",
    ).bind(Date.now(), device.id).run();
    // `duplicate` is what the connector counts (it sends one punch per request).
    return NextResponse.json({ ok: true, duplicate: result.imported === 0 && result.duplicates > 0, ...result });
  } catch (error) {
    console.error('[POST /api/biometric/punch]', error);
    return NextResponse.json(
      { error: 'Could not save punches: ' + String((error as Error)?.message || error).slice(0, 200) },
      { status: 500 },
    );
  }
}
