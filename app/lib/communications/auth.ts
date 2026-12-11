import type { DbClient } from '@/db';
import { requireAuth } from '@/app/lib/auth/guard';
import { logActivity } from '@/app/lib/auth/access';
import { getRuntimeEnv } from '@/app/lib/runtime';

/** Worker bindings used by the communications routes (DB + email / WhatsApp settings). */
export type CommunicationRuntime = {
  DB: DbClient;
  SMTP_RELAY_URL?: string;
  RESEND_API_KEY?: string;
  COMMUNICATION_SENDER_EMAIL?: string;
  COMMUNICATION_SENDER_NAME?: string;
  WHATSAPP_ACCESS_TOKEN?: string;
  WHATSAPP_PHONE_NUMBER_ID?: string;
  WHATSAPP_TEMPLATE_NAME?: string;
  HRM_OWNER_EMAIL?: string;
} & Record<string, any>;
export const communicationRuntime = getRuntimeEnv() as unknown as CommunicationRuntime;

/**
 * Broadcast (all employees, email + WhatsApp) = super admin only, via the normal session guard.
 * No identity headers are trusted. Every send is written to the Activity log.
 * Usage in a route:  const denied = await requireCommunicationAdmin(request); if (denied) return denied;
 */
const senders = new WeakMap<Request, { id: number | null; email: string }>();

/** The logged-in super admin who passed requireCommunicationAdmin for this request. */
export function senderIdentity(request: Request): { id: number | null; email: string } {
  return senders.get(request) ?? { id: null, email: '' };
}

export async function requireCommunicationAdmin(request: Request): Promise<Response | null> {
  const guard = await requireAuth(request, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;
  senders.set(request, { id: guard.ctx.user.id, email: guard.ctx.user.email });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) {
    const u = guard.ctx.user;
    await logActivity(request, { id: u.id, email: u.email, role: u.role, companyId: u.companyId }, { roleId: null, roleName: 'Super admin', pages: [] }, 'Announcements');
  }
  return null;
}