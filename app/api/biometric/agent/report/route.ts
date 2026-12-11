import { NextResponse } from 'next/server';
import { agentAuthError, runtime } from '@/app/lib/biometric/device-store';

type Report = {
  deviceId?: number;
  reachable?: boolean;
  kind?: 'sync' | 'test';
  error?: string | null;
  errorCode?: string | null;
  serialNumber?: string | null;
  usersOnDevice?: number | null;
  logsOnDevice?: number | null;
  imported?: number | null;
  duplicates?: number | null;
  handledSyncRequestAt?: number | null;
  handledTestRequestAt?: number | null;
};

/**
 * POST /api/biometric/agent/report  (Bearer connector secret)
 * The connector reports the result of every sync / connection test for one device.
 */
export async function POST(request: Request) {
  const denied = agentAuthError(request);
  if (denied) return denied;

  let body: Report;
  try {
    body = (await request.json()) as Report;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 });
  }
  const id = Number(body.deviceId);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'deviceId is required.' }, { status: 400 });

  const device = await runtime.DB.prepare('SELECT id, is_enabled FROM biometric_devices WHERE id = ?').bind(id).first<{ id: number; is_enabled: number }>();
  if (!device) return NextResponse.json({ error: 'Device not found.' }, { status: 404 });

  const now = Date.now();
  const reachable = body.reachable === true;
  const report = JSON.stringify({
    at: now,
    kind: body.kind === 'test' ? 'test' : 'sync',
    ok: reachable && !body.error,
    reachable,
    error: body.error ? String(body.error).slice(0, 300) : null,
    usersOnDevice: body.usersOnDevice ?? null,
    logsOnDevice: body.logsOnDevice ?? null,
    imported: body.imported ?? null,
    duplicates: body.duplicates ?? null,
  });

  await runtime.DB.prepare(
    `UPDATE biometric_devices SET
       status = CASE WHEN is_enabled = 0 THEN 'disabled' WHEN ? THEN 'online' ELSE 'offline' END,
       last_communication_at = CASE WHEN ? THEN ? ELSE last_communication_at END,
       last_synced_at = CASE WHEN ? AND ? = 'sync' AND ? IS NULL THEN ? ELSE last_synced_at END,
       last_error_code = ?,
       serial_number = COALESCE(?, serial_number),
       last_report = ?,
       sync_requested_at = CASE WHEN ? IS NOT NULL AND sync_requested_at <= ? THEN NULL ELSE sync_requested_at END,
       test_requested_at = CASE WHEN ? IS NOT NULL AND test_requested_at <= ? THEN NULL ELSE test_requested_at END,
       updated_at = ?
     WHERE id = ?`,
  ).bind(
    reachable ? 1 : 0,
    reachable ? 1 : 0, now,
    reachable ? 1 : 0, body.kind === 'test' ? 'test' : 'sync', body.error ?? null, now,
    body.errorCode ?? (reachable && !body.error ? null : 'DEVICE_UNREACHABLE'),
    body.serialNumber ? String(body.serialNumber).slice(0, 64) : null,
    report,
    body.handledSyncRequestAt ?? null, body.handledSyncRequestAt ?? 0,
    body.handledTestRequestAt ?? null, body.handledTestRequestAt ?? 0,
    now,
    id,
  ).run();

  return NextResponse.json({ ok: true });
}
