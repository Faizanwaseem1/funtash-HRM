import { NextResponse } from 'next/server';
import {
  companyScope, deviceSelect, publicDevice, requireDeviceAdmin, runtime, toMs, validateDevice,
  type DeviceInput,
} from '@/app/lib/biometric/device-store';
import { deleteEmployees } from '@/app/lib/employees/delete-employees';

type Context = { params: Promise<{ id: string }> };

async function loadScoped(request: Request, params: Context['params']) {
  const guard = await requireDeviceAdmin(request);
  if (!guard.ok) return { response: guard.response };
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) return { response: NextResponse.json({ error: 'Invalid device.' }, { status: 400 }) };
  const row = await runtime.DB.prepare(deviceSelect + ' WHERE d.id = ?').bind(id).first<Record<string, unknown>>();
  const scope = companyScope(guard.ctx.user);
  if (!row || (scope != null && Number(row.company_id) !== scope)) {
    return { response: NextResponse.json({ error: 'Device not found. It may already have been removed.' }, { status: 404 }) };
  }
  return { id, row, scope };
}

/** PATCH /api/biometric/devices/:id — edit, enable or disable a device. */
export async function PATCH(request: Request, { params }: Context) {
  const loaded = await loadScoped(request, params);
  if ('response' in loaded) return loaded.response;
  const { id, row, scope } = loaded;

  let body: DeviceInput;
  try {
    body = (await request.json()) as DeviceInput;
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }

  const current = publicDevice(row);
  const merged: DeviceInput = {
    name: body.name ?? current.name,
    companyId: scope ?? body.companyId ?? current.companyId,
    location: body.location ?? current.location,
    host: body.host ?? current.host,
    port: body.port ?? current.port,
    commKey: body.commKey === undefined || body.commKey === '' ? Number(row.comm_key ?? 0) : body.commKey,
    model: body.model ?? current.model,
    brand: body.brand ?? current.brand,
    adapterType: body.adapterType ?? current.adapterType,
    codePrefix: body.separateStaff === false
      ? ''
      : body.separateStaff === true && !String(body.codePrefix ?? '').trim()
        ? (current.codePrefix || `D${id}-`)
        : body.codePrefix ?? current.codePrefix,
    importFrom: body.importFrom === undefined ? current.importFrom : body.importFrom,
    syncIntervalSeconds: body.syncIntervalSeconds ?? current.syncIntervalSeconds,
  };
  const errors = validateDevice(merged);
  if (Object.keys(errors).length) {
    return NextResponse.json({ error: 'Please correct the highlighted fields.', fields: errors }, { status: 400 });
  }

  const host = String(merged.host).trim();
  const port = Number(merged.port);
  const enabling = body.isEnabled === true && !current.isEnabled;
  const enabled = body.isEnabled === undefined ? current.isEnabled : body.isEnabled;

  if (enabled) {
    const duplicate = await runtime.DB.prepare(
      'SELECT id, name FROM biometric_devices WHERE ip_address = ? AND port = ? AND is_enabled = 1 AND id <> ?',
    ).bind(host, port, id).first<{ id: number; name: string }>();
    if (duplicate) {
      return NextResponse.json(
        { error: `"${duplicate.name}" already uses ${host}:${port}.`, fields: { host: 'Another active device already uses this IP address.' } },
        { status: 409 },
      );
    }
  }

  const adapterType = merged.adapterType === 'hfsecurity' ? 'hfsecurity' : 'zkteco';
  const isPush = adapterType === 'hfsecurity';
  const connectionChanged = host !== current.host || port !== current.port || Number(merged.commKey) !== Number(row.comm_key ?? 0);
  const now = Date.now();
  const requestTest = !isPush && enabled && (connectionChanged || enabling);

  await runtime.DB.prepare(
    `UPDATE biometric_devices SET
       name = ?, company_id = ?, location = ?, ip_address = ?, port = ?, comm_key = ?, model = ?, brand = ?,
       adapter_type = ?, protocol = ?,
       code_prefix = ?, import_from = ?, sync_interval_seconds = ?, is_enabled = ?,
       status = ?, test_requested_at = CASE WHEN ? THEN ? ELSE test_requested_at END, updated_at = ?
     WHERE id = ?`,
  ).bind(
    String(merged.name).trim(),
    Number(merged.companyId),
    String(merged.location || 'Not specified').trim(),
    host,
    port,
    Number(merged.commKey ?? 0),
    String(merged.model || (isPush ? 'HF-FP07' : 'ZKTeco')).trim(),
    String(merged.brand || (isPush ? 'HFSecurity' : 'ZKTeco')).trim(),
    adapterType,
    isPush ? 'HTTP' : 'TCP',
    String(merged.codePrefix ?? '').trim(),
    toMs(merged.importFrom),
    Math.max(30, Number(merged.syncIntervalSeconds) || 60),
    enabled ? 1 : 0,
    !enabled ? 'disabled' : requestTest ? 'connecting' : current.status === 'disabled' ? 'connecting' : current.status,
    requestTest ? 1 : 0,
    now,
    now,
    id,
  ).run();

  const updated = await runtime.DB.prepare(deviceSelect + ' WHERE d.id = ?').bind(id).first<Record<string, unknown>>();
  return NextResponse.json({ device: updated ? publicDevice(updated) : null });
}

/** Employees whose punches came ONLY from this device (admins with HRM logins are never included). */
async function employeesOnlyOnDevice(id: number): Promise<number[]> {
  const rows = await runtime.DB.prepare(
    `SELECT DISTINCT p.employee_id AS id FROM biometric_punches p
      WHERE p.device_id = ? AND p.employee_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM biometric_punches o WHERE o.employee_id = p.employee_id AND o.device_id <> ?)
        AND NOT EXISTS (SELECT 1 FROM users u WHERE u.employee_id = p.employee_id AND u.role IN ('super_admin', 'company_admin'))`,
  ).bind(id, id).all<{ id: number }>();
  return rows.results.map(r => Number(r.id));
}

/**
 * DELETE /api/biometric/devices/:id
 *   no history                         → deleted completely
 *   ?mode=disconnect                   → stop syncing, keep all punches & attendance
 *   ?mode=wipe                         → delete the device, its punches and the attendance days only it recorded
 *   ?mode=wipe&deleteEmployees=1       → also delete employees who only ever punched on this device
 * Only HRM data is deleted — nothing on the physical machine is touched.
 */
export async function DELETE(request: Request, { params }: Context) {
  const loaded = await loadScoped(request, params);
  if ('response' in loaded) return loaded.response;
  const { id } = loaded;

  const url = new URL(request.url);
  const mode = url.searchParams.get('mode');
  const withEmployees = url.searchParams.get('deleteEmployees') === '1';
  const punches = (await runtime.DB.prepare('SELECT COUNT(*) AS n FROM biometric_punches WHERE device_id = ?').bind(id).first<{ n: number }>())?.n ?? 0;
  const attendanceRows = (await runtime.DB.prepare('SELECT COUNT(*) AS n FROM attendance WHERE device_id = ?').bind(id).first<{ n: number }>())?.n ?? 0;

  if (punches === 0 && attendanceRows === 0) {
    await runtime.DB.prepare('DELETE FROM biometric_devices WHERE id = ?').bind(id).run();
    return NextResponse.json({ success: true, action: 'deleted', deviceId: id });
  }

  if (mode !== 'disconnect' && mode !== 'wipe') {
    const onlyHere = await employeesOnlyOnDevice(id);
    return NextResponse.json(
      { error: 'This device has attendance history.', needsChoice: true, punches, attendanceRows, employeesOnlyHere: onlyHere.length },
      { status: 409 },
    );
  }

  if (mode === 'disconnect') {
    await runtime.DB.prepare(
      `UPDATE biometric_devices SET is_enabled = 0, status = 'disabled', sync_requested_at = NULL, test_requested_at = NULL, updated_at = ? WHERE id = ?`,
    ).bind(Date.now(), id).run();
    return NextResponse.json({ success: true, action: 'disconnected', deviceId: id, punches, attendanceRows });
  }

  // Wipe. Stop the connector from syncing this device while we delete.
  await runtime.DB.prepare(`UPDATE biometric_devices SET is_enabled = 0, status = 'disabled', updated_at = ? WHERE id = ?`).bind(Date.now(), id).run();

  let deletedEmployees = 0;
  if (withEmployees) {
    try {
      deletedEmployees = await deleteEmployees(runtime.DB, await employeesOnlyOnDevice(id));
    } catch (error) {
      return NextResponse.json(
        { error: 'Some employees could not be deleted: ' + ((error as Error)?.message || 'unknown error') + '. The device is disconnected; nothing else was removed from it.' },
        { status: 500 },
      );
    }
  }

  // Attendance days that also have punches from another device are kept and re-pointed,
  // so deleting one device never removes a day another device recorded.
  const statements = [
    runtime.DB.prepare(
      `UPDATE attendance SET device_id = (
         SELECT bp.device_id FROM biometric_punches bp
          WHERE bp.employee_id = attendance.employee_id AND bp.device_id <> ?
            AND date(bp.punched_at/1000, 'unixepoch', '+5 hours') = attendance.work_date
          ORDER BY bp.punched_at DESC LIMIT 1)
       WHERE device_id = ? AND EXISTS (
         SELECT 1 FROM biometric_punches bp
          WHERE bp.employee_id = attendance.employee_id AND bp.device_id <> ?
            AND date(bp.punched_at/1000, 'unixepoch', '+5 hours') = attendance.work_date)`,
    ).bind(id, id, id),
    runtime.DB.prepare('DELETE FROM attendance WHERE device_id = ?').bind(id),
    runtime.DB.prepare('DELETE FROM biometric_punches WHERE device_id = ?').bind(id),
    runtime.DB.prepare('DELETE FROM biometric_devices WHERE id = ?').bind(id),
  ];
  const results = await runtime.DB.batch(statements);
  return NextResponse.json({
    success: true,
    action: 'wiped',
    deviceId: id,
    deletedEmployees,
    deletedAttendance: (results[1]?.meta?.changes ?? 0),
    deletedPunches: (results[2]?.meta?.changes ?? 0),
  });
}
