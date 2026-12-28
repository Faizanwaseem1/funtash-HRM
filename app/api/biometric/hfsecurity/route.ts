import { NextResponse } from 'next/server';
import { AGENT_SEEN_KEY, runtime } from '@/app/lib/biometric/device-store';
import { ingestPunches, type DeviceRow, type IncomingPunch } from '@/app/lib/biometric/ingest';

type RawObj = Record<string, unknown>;

async function parsePayload(request: Request): Promise<RawObj> {
  const ct = (request.headers.get('content-type') || '').toLowerCase();
  const raw = await request.text().catch(() => '');
  if (!raw.trim()) return {};
  if (ct.includes('application/json') || raw.trim().startsWith('{') || raw.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return { records: parsed };
      if (parsed && typeof parsed === 'object') return parsed as RawObj;
    } catch {
      // fall through to urlencoded
    }
  }
  if (ct.includes('application/x-www-form-urlencoded') || raw.includes('=')) {
    const sp = new URLSearchParams(raw);
    const out: RawObj = {};
    for (const [k, v] of sp.entries()) {
      if ((v.startsWith('{') && v.endsWith('}')) || (v.startsWith('[') && v.endsWith(']'))) {
        try {
          out[k] = JSON.parse(v);
          continue;
        } catch {
          // keep string
        }
      }
      out[k] = v;
    }
    return out;
  }
  return {};
}

function pickStr(obj: RawObj, keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (v != null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function pickTime(obj: RawObj): number | null {
  const v =
    obj.time ?? obj.punchTime ?? obj.punch_time ?? obj.recordTimeStr ?? obj.record_time_str ??
    obj.recordTime ?? obj.record_time ?? obj.createTime ?? obj.create_time ?? obj.at ??
    obj.punchedAt ?? obj.punched_at ?? obj.timestamp;
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
  const s = String(v).trim();
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    return n < 1e12 ? n * 1000 : n;
  }
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const t = Date.parse(s.replace(' ', 'T') + (s.length === 16 ? ':00' : '') + '+05:00');
    return Number.isNaN(t) ? null : t;
  }
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : t;
}

async function resolveDevice(url: URL, body: RawObj): Promise<(DeviceRow & { name?: string }) | null> {
  const qId = Number(url.searchParams.get('deviceId') || body.deviceId || body.device_id || 0);
  if (Number.isInteger(qId) && qId > 0) {
    const row = await runtime.DB.prepare(
      'SELECT id, company_id, code_prefix, import_from, is_enabled, name FROM biometric_devices WHERE id = ? LIMIT 1',
    ).bind(qId).first<DeviceRow & { name?: string }>();
    if (row) return row;
  }

  const sn = pickStr(body, ['deviceKey', 'device_key', 'sn', 'serialNumber', 'serial_number']) || url.searchParams.get('sn') || '';
  if (sn) {
    const row = await runtime.DB.prepare(
      'SELECT id, company_id, code_prefix, import_from, is_enabled, name FROM biometric_devices WHERE serial_number = ? LIMIT 1',
    ).bind(sn).first<DeviceRow & { name?: string }>();
    if (row) return row;
  }

  const ip = pickStr(body, ['ip', 'ipAddress', 'ip_address']);
  if (ip) {
    const row = await runtime.DB.prepare(
      'SELECT id, company_id, code_prefix, import_from, is_enabled, name FROM biometric_devices WHERE ip_address = ? LIMIT 1',
    ).bind(ip).first<DeviceRow & { name?: string }>();
    if (row) return row;
  }
  return null;
}

const ID_KEYS = [
  'personId', 'person_id', 'personSn', 'person_sn', 'personCode', 'person_code',
  'userId', 'user_id', 'userSn', 'user_sn', 'employeeNo', 'employee_no',
  'biometricCode', 'biometric_code', 'customId', 'custom_id', 'code', 'pin',
];

function extractRecords(body: RawObj): RawObj[] {
  for (const key of ['records', 'datas', 'data', 'punches', 'logs', 'attendances']) {
    const val = body[key];
    if (Array.isArray(val)) return val.filter((x): x is RawObj => Boolean(x && typeof x === 'object'));
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const inner = val as RawObj;
      if (pickStr(inner, [...ID_KEYS, 'id'])) {
        return [inner];
      }
    }
  }
  if (pickStr(body, [...ID_KEYS, 'recordId', 'id'])) {
    return [body];
  }
  return [];
}

/**
 * GET / POST /api/biometric/hfsecurity
 * Receives Heartbeat & Pass Record HTTP pushes directly from HFSecurity / HeyStar devices (e.g. HF-FP07).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  console.log('[hfsecurity GET]', url.pathname + url.search);
  const device = await resolveDevice(url, {});
  if (device && Number(device.is_enabled)) {
    const now = Date.now();
    await Promise.all([
      runtime.DB.prepare(
        'INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
      ).bind(AGENT_SEEN_KEY, String(now)).run(),
      runtime.DB.prepare(
        `UPDATE biometric_devices
            SET status = 'online', last_communication_at = ?, last_error_code = NULL,
                sync_requested_at = NULL, test_requested_at = NULL, updated_at = ?
          WHERE id = ?`,
      ).bind(now, now, device.id).run(),
    ]);
  }
  return NextResponse.json({ result: 1, success: true, code: '000', msg: 'success' });
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const body = await parsePayload(request);
  const rest = { ...body };
  delete rest.checkImgBase64;
  console.log('[hfsecurity POST]', url.pathname + url.search, JSON.stringify(rest).slice(0, 800));
  const device = await resolveDevice(url, body);

  if (!device) {
    return NextResponse.json({ result: 0, success: false, code: '404', msg: 'Device not found in HRM.' }, { status: 404 });
  }
  if (!Number(device.is_enabled)) {
    return NextResponse.json({ result: 0, success: false, code: '403', msg: 'Device is disabled in HRM.' }, { status: 409 });
  }

  const now = Date.now();
  const sn = pickStr(body, ['deviceKey', 'device_key', 'sn', 'serialNumber', 'serial_number']) || url.searchParams.get('sn') || null;
  const rawRecords = extractRecords(body);
  const prefix = String(device.code_prefix || '');

  const punches: IncomingPunch[] = [];
  for (const r of rawRecords) {
    let uid = pickStr(r, ID_KEYS);
    if (!uid) continue;
    if (prefix && uid.startsWith(prefix)) uid = uid.slice(prefix.length);
    const at = pickTime(r) ?? now;
    const name = pickStr(r, ['personName', 'name', 'employeeName', 'userName', 'user_name']) || null;
    punches.push({ deviceUserId: uid, at, name });
  }

  let ingestSummary: Awaited<ReturnType<typeof ingestPunches>> | null = null;
  if (punches.length > 0) {
    ingestSummary = await ingestPunches(runtime.DB, device, punches);
  }

  const report = JSON.stringify({
    at: now,
    kind: punches.length > 0 ? 'sync' : 'test',
    ok: true,
    reachable: true,
    error: null,
    imported: ingestSummary?.imported ?? 0,
    duplicates: ingestSummary?.duplicates ?? 0,
  });

  await Promise.all([
    runtime.DB.prepare(
      'INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)',
    ).bind(AGENT_SEEN_KEY, String(now)).run(),
    runtime.DB.prepare(
      `UPDATE biometric_devices
          SET status = 'online',
              last_communication_at = ?,
              last_synced_at = CASE WHEN ? > 0 THEN ? ELSE last_synced_at END,
              last_error_code = NULL,
              serial_number = COALESCE(?, serial_number),
              last_report = ?,
              sync_requested_at = NULL,
              test_requested_at = NULL,
              updated_at = ?
        WHERE id = ?`,
    ).bind(
      now,
      punches.length, now,
      sn ? sn.slice(0, 64) : null,
      report,
      now,
      device.id,
    ).run(),
  ]);

  return NextResponse.json({
    result: 1,
    success: true,
    code: '000',
    msg: 'success',
    received: punches.length,
    imported: ingestSummary?.imported ?? 0,
  });
}
