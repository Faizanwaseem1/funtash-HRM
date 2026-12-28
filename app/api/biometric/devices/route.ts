import { NextResponse } from 'next/server';
import {
  agentLastSeen, companyScope, deviceSelect, publicDevice, requireDeviceAdmin, runtime, toMs, validateDevice,
  type DeviceInput,
} from '@/app/lib/biometric/device-store';
import { checkDeviceLimit } from '@/app/lib/saas/plans';

/** GET /api/biometric/devices — devices for the Biometric Devices page + connector status. */
export async function GET(request: Request) {
  const guard = await requireDeviceAdmin(request);
  if (!guard.ok) return guard.response;
  try {
    const scope = companyScope(guard.ctx.user);
    const rows = scope == null
      ? await runtime.DB.prepare(deviceSelect + ' ORDER BY d.is_enabled DESC, d.name').all<Record<string, unknown>>()
      : await runtime.DB.prepare(deviceSelect + ' WHERE d.company_id = ? ORDER BY d.is_enabled DESC, d.name').bind(scope).all<Record<string, unknown>>();
    return NextResponse.json({
      devices: rows.results.map(publicDevice),
      agent: { lastSeenAt: await agentLastSeen(), serverTime: Date.now() },
    });
  } catch {
    return NextResponse.json(
      { error: 'Device database is not ready. Apply the latest database migration (0013_biometric_agent).' },
      { status: 503 },
    );
  }
}

/** POST /api/biometric/devices — add a device from the page. */
export async function POST(request: Request) {
  const guard = await requireDeviceAdmin(request);
  if (!guard.ok) return guard.response;

  let body: DeviceInput;
  try {
    body = (await request.json()) as DeviceInput;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const scope = companyScope(guard.ctx.user);
  if (scope != null) body.companyId = scope;

  const errors = validateDevice(body);
  if (Object.keys(errors).length) {
    return NextResponse.json({ error: 'Please correct the highlighted fields.', fields: errors }, { status: 400 });
  }

  const companyId = Number(body.companyId);
  const company = await runtime.DB.prepare('SELECT id FROM companies WHERE id = ?').bind(companyId).first<{ id: number }>();
  if (!company) return NextResponse.json({ error: 'That company no longer exists.', fields: { companyId: 'Choose a company.' } }, { status: 400 });

  if (guard.ctx.user.role !== 'super_admin') {
    const devLimit = await checkDeviceLimit(companyId);
    if (!devLimit.allowed) {
      return NextResponse.json(
        { error: `Biometric machine limit reached for your ${devLimit.planName || 'current'} plan (${devLimit.current}/${devLimit.max} machines). Upgrade to Enterprise for unlimited machines.` },
        { status: 403 },
      );
    }
  }

  const host = String(body.host).trim();
  const port = Number(body.port ?? 4370);
  const duplicate = await runtime.DB.prepare(
    'SELECT id, name FROM biometric_devices WHERE ip_address = ? AND port = ? AND is_enabled = 1',
  ).bind(host, port).first<{ id: number; name: string }>();
  if (duplicate) {
    return NextResponse.json(
      { error: `"${duplicate.name}" already uses ${host}:${port}.`, fields: { host: 'Another active device already uses this IP address.' } },
      { status: 409 },
    );
  }

  const adapterType = body.adapterType === 'hfsecurity' ? 'hfsecurity' : 'zkteco';
  const isPush = adapterType === 'hfsecurity';
  const now = Date.now();
  const importFrom = toMs(body.importFrom) ?? now;
  const result = await runtime.DB.prepare(
    `INSERT INTO biometric_devices
      (company_id, name, brand, model, device_type, ip_address, port, protocol, adapter_type, connection_mode,
       timeout_ms, sync_interval_seconds, additional_config, location, status, is_enabled, updated_at,
       comm_key, code_prefix, import_from, test_requested_at, sync_requested_at)
     VALUES (?, ?, ?, ?, 'Fingerprint + Face', ?, ?, ?, ?, 'LAN', 10000, ?, '{}', ?, 'connecting', 1, ?, ?, '', ?, ?, ?)`,
  ).bind(
    companyId,
    String(body.name).trim(),
    String(body.brand || (isPush ? 'HFSecurity' : 'ZKTeco')).trim(),
    String(body.model || (isPush ? 'HF-FP07' : 'ZKTeco')).trim(),
    host,
    port,
    isPush ? 'HTTP' : 'TCP',
    adapterType,
    Math.max(30, Number(body.syncIntervalSeconds) || 60),
    String(body.location || 'Not specified').trim(),
    now,
    Number(body.commKey ?? 0),
    importFrom,
    isPush ? null : now,
    isPush ? null : now,
  ).run();

  const id = Number(result.meta.last_row_id);
  // Separate staff (default): give this device its own employee-code prefix so its user IDs
  // can never collide with another device's user IDs.
  const prefix = body.separateStaff === false ? '' : (String(body.codePrefix ?? '').trim() || `D${id}-`);
  await runtime.DB.prepare('UPDATE biometric_devices SET code_prefix = ? WHERE id = ?').bind(prefix, id).run();

  const row = await runtime.DB.prepare(deviceSelect + ' WHERE d.id = ?').bind(id).first<Record<string, unknown>>();
  return NextResponse.json({ device: row ? publicDevice(row) : null }, { status: 201 });
}
