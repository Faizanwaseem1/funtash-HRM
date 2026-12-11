import { NextResponse } from 'next/server';
import { companyScope, requireDeviceAdmin, runtime } from '@/app/lib/biometric/device-store';

type Context = { params: Promise<{ id: string }> };

/**
 * POST /api/biometric/devices/:id/request  body: { action: 'sync' | 'test' }
 * Queues a job for the office connector. The connector checks for jobs every few seconds,
 * so this works from any computer, not only the connector PC.
 */
export async function POST(request: Request, { params }: Context) {
  const guard = await requireDeviceAdmin(request);
  if (!guard.ok) return guard.response;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id < 1) return NextResponse.json({ error: 'Invalid device.' }, { status: 400 });

  let action = '';
  try {
    action = String(((await request.json()) as { action?: string }).action || '');
  } catch {
    // fall through
  }
  if (action !== 'sync' && action !== 'test') return NextResponse.json({ error: 'action must be "sync" or "test".' }, { status: 400 });

  const device = await runtime.DB.prepare('SELECT id, company_id, is_enabled FROM biometric_devices WHERE id = ?')
    .bind(id).first<{ id: number; company_id: number; is_enabled: number }>();
  const scope = companyScope(guard.ctx.user);
  if (!device || (scope != null && device.company_id !== scope)) {
    return NextResponse.json({ error: 'Device not found. It may already have been removed.' }, { status: 404 });
  }
  if (!device.is_enabled) return NextResponse.json({ error: 'This device is disconnected. Re-enable it first.' }, { status: 409 });

  const now = Date.now();
  const column = action === 'sync' ? 'sync_requested_at' : 'test_requested_at';
  await runtime.DB.prepare(`UPDATE biometric_devices SET ${column} = ?, updated_at = ? WHERE id = ?`).bind(now, now, id).run();
  return NextResponse.json({ queued: true, action, requestedAt: now });
}
