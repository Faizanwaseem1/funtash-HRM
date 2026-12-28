import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { NextResponse } from 'next/server';
import { requireAuth, type AuthUser } from '@/app/lib/auth/guard';

export const runtime = getRuntimeEnv() as unknown as {
  DB: DbClient;
  BIOMETRIC_DEVICE_SECRET?: string;
  BIOMETRIC_DEVICE_KEY?: string;
};

export const AGENT_SEEN_KEY = 'biometric_agent_last_seen';
export const DEVICE_ADMIN_ROLES = ['company_admin', 'super_admin'];

/** Admin auth for the Biometric Devices page (session cookie + CSRF on writes). */
export async function requireDeviceAdmin(request: Request) {
  const safe = ['GET', 'HEAD'].includes(request.method.toUpperCase());
  return requireAuth(request, { roles: DEVICE_ADMIN_ROLES, skipCsrf: safe });
}

/** Company admins only manage their own company's devices. Returns null for super admins. */
export function companyScope(user: AuthUser): number | null {
  return user.role === 'super_admin' ? null : user.companyId ?? -1;
}

/** Auth for the office connector (agent). Accepts either secret name used in this project. */
export function agentAuthError(request: Request) {
  const header = request.headers.get('authorization') || '';
  const token = header.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  const accepted = [runtime.BIOMETRIC_DEVICE_SECRET, runtime.BIOMETRIC_DEVICE_KEY].filter(Boolean) as string[];
  if (!accepted.length) return NextResponse.json({ error: 'Biometric connector secret is not configured on the server.' }, { status: 503 });
  if (!token || !accepted.includes(token)) return NextResponse.json({ error: 'Invalid connector credentials.' }, { status: 401 });
  return null;
}

export type DeviceInput = {
  name?: string;
  companyId?: number | string;
  location?: string;
  host?: string;
  port?: number | string;
  commKey?: number | string;
  model?: string;
  brand?: string;
  adapterType?: string;
  separateStaff?: boolean;
  codePrefix?: string;
  importFrom?: string | number | null;
  syncIntervalSeconds?: number | string;
  isEnabled?: boolean;
};

export function validateDevice(input: DeviceInput) {
  const errors: Record<string, string> = {};
  if (!String(input.name ?? '').trim()) errors.name = 'Give the device a name, e.g. "Main gate".';
  if (!Number(input.companyId)) errors.companyId = 'Choose the company these employees belong to.';
  const host = String(input.host ?? '').trim();
  if (!host) errors.host = 'Enter the IP address shown on the device (Menu → Comm → Ethernet).';
  else if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(host) && !/^[a-z0-9.-]+$/i.test(host)) errors.host = 'This does not look like an IP address.';
  else if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) && host.split('.').some(p => Number(p) > 255)) errors.host = 'Each part of the IP address must be 0–255.';
  const port = Number(input.port ?? 4370);
  if (!Number.isInteger(port) || port < 1 || port > 65535) errors.port = 'Port must be a number between 1 and 65535 (normally 4370).';
  const key = Number(input.commKey ?? 0);
  if (!Number.isInteger(key) || key < 0 || key > 999999) errors.commKey = 'Communication key must be a number (normally 0).';
  const prefix = String(input.codePrefix ?? '');
  if (prefix.length > 12 || /[^A-Za-z0-9_-]/.test(prefix)) errors.codePrefix = 'Use up to 12 letters, numbers, - or _.';
  if (input.importFrom != null && input.importFrom !== '' && Number.isNaN(toMs(input.importFrom) ?? NaN)) errors.importFrom = 'Choose a valid date.';
  return errors;
}

export function toMs(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const s = String(value).trim();
  // A plain date from <input type="date"> means midnight Pakistan time.
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00+05:00') : Date.parse(s);
  return Number.isNaN(parsed) ? null : parsed;
}

export const deviceSelect = `SELECT d.id,d.company_id,d.name,d.brand,d.model,d.device_type,d.ip_address,d.port,d.protocol,
  d.adapter_type,d.connection_mode,d.timeout_ms,d.sync_interval_seconds,d.location,d.status,d.is_enabled,d.serial_number,
  d.last_communication_at,d.last_synced_at,d.last_error_code,d.updated_at,d.comm_key,d.code_prefix,d.import_from,
  d.sync_requested_at,d.test_requested_at,d.last_report,c.name AS company_name,
  (SELECT COUNT(*) FROM biometric_punches bp WHERE bp.device_id=d.id) AS punch_count,
  (SELECT MAX(bp.punched_at) FROM biometric_punches bp WHERE bp.device_id=d.id) AS last_punch_at
  FROM biometric_devices d JOIN companies c ON c.id=d.company_id`;

function parseReport(value: unknown) {
  try {
    return value ? (JSON.parse(String(value)) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Shape sent to the browser. The communication key itself is never returned. */
export function publicDevice(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    companyId: Number(row.company_id),
    companyName: String(row.company_name ?? ''),
    name: String(row.name ?? ''),
    brand: String(row.brand ?? 'ZKTeco'),
    model: String(row.model ?? ''),
    adapterType: String(row.adapter_type ?? 'zkteco'),
    host: String(row.ip_address ?? ''),
    port: Number(row.port ?? 4370),
    location: String(row.location ?? ''),
    status: String(row.status ?? 'offline'),
    isEnabled: Boolean(Number(row.is_enabled ?? 1)),
    serialNumber: row.serial_number ? String(row.serial_number) : '',
    hasCommKey: Number(row.comm_key ?? 0) !== 0,
    codePrefix: String(row.code_prefix ?? ''),
    importFrom: row.import_from == null ? null : Number(row.import_from),
    syncIntervalSeconds: Number(row.sync_interval_seconds ?? 60),
    lastCommunicationAt: row.last_communication_at == null ? null : Number(row.last_communication_at),
    lastSyncedAt: row.last_synced_at == null ? null : Number(row.last_synced_at),
    lastErrorCode: row.last_error_code ? String(row.last_error_code) : null,
    syncRequestedAt: row.sync_requested_at == null ? null : Number(row.sync_requested_at),
    testRequestedAt: row.test_requested_at == null ? null : Number(row.test_requested_at),
    lastReport: parseReport(row.last_report),
    punchCount: Number(row.punch_count ?? 0),
    lastPunchAt: row.last_punch_at == null ? null : Number(row.last_punch_at),
    updatedAt: row.updated_at == null ? null : Number(row.updated_at),
  };
}

export type PublicDevice = ReturnType<typeof publicDevice>;

export async function agentLastSeen(): Promise<number | null> {
  const row = await runtime.DB.prepare('SELECT value FROM app_settings WHERE `key` = ?').bind(AGENT_SEEN_KEY).first<{ value: string }>();
  const n = Number(row?.value);
  return Number.isFinite(n) && n > 0 ? n : null;
}
