import { NextResponse } from 'next/server';
import { AGENT_SEEN_KEY, agentAuthError, runtime } from '@/app/lib/biometric/device-store';

/**
 * GET /api/biometric/agent/devices  (Bearer connector secret)
 * The office connector calls this every few seconds to learn which devices to sync
 * and whether anyone pressed "Sync now" / "Test connection" on the page.
 * Pass ?heartbeat=1 (about once a minute) to mark the connector as online.
 */
export async function GET(request: Request) {
  const denied = agentAuthError(request);
  if (denied) return denied;

  const now = Date.now();
  if (new URL(request.url).searchParams.get('heartbeat') === '1') {
    await runtime.DB.prepare(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    ).bind(AGENT_SEEN_KEY, String(now)).run();
  }

  const rows = await runtime.DB.prepare(
    `SELECT d.id, d.name, d.model, d.ip_address, d.port, d.comm_key, d.timeout_ms, d.sync_interval_seconds,
            d.code_prefix, d.import_from, d.sync_requested_at, d.test_requested_at, d.location, c.name AS company_name
       FROM biometric_devices d JOIN companies c ON c.id = d.company_id
      WHERE d.is_enabled = 1 AND d.adapter_type = 'zkteco' AND d.ip_address IS NOT NULL AND d.ip_address <> ''
      ORDER BY d.id`,
  ).all<Record<string, unknown>>();

  return NextResponse.json({
    serverTime: now,
    devices: rows.results.map(r => ({
      id: Number(r.id),
      name: String(r.name),
      model: String(r.model ?? ''),
      host: String(r.ip_address),
      port: Number(r.port ?? 4370),
      commKey: Number(r.comm_key ?? 0),
      timeoutMs: Number(r.timeout_ms ?? 10000),
      syncIntervalSeconds: Math.max(30, Number(r.sync_interval_seconds ?? 60)),
      codePrefix: String(r.code_prefix ?? ''),
      importFrom: r.import_from == null ? null : Number(r.import_from),
      syncRequestedAt: r.sync_requested_at == null ? null : Number(r.sync_requested_at),
      testRequestedAt: r.test_requested_at == null ? null : Number(r.test_requested_at),
      location: String(r.location ?? ''),
      companyName: String(r.company_name ?? ''),
    })),
  });
}
