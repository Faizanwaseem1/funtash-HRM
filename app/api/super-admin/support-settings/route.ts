import { NextResponse } from 'next/server';
import type { DbClient } from '@/db';
import { getRuntimeEnv } from '@/app/lib/runtime';
import { requireAuth } from '@/app/lib/auth/guard';

const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

const KEYS = ['support_email', 'support_whatsapp', 'support_hours', 'enterprise_priority_note'] as const;

export async function loadSupportSettings() {
  const rows = await db()
    .prepare(`SELECT \`key\`, value FROM app_settings WHERE \`key\` IN ('support_email','support_whatsapp','support_hours','enterprise_priority_note')`)
    .all<{ key: string; value: string }>()
    .catch(() => ({ results: [] as { key: string; value: string }[] }));

  const map = new Map((rows.results || []).map(r => [r.key, r.value]));
  return {
    supportEmail: map.get('support_email') || '',
    supportWhatsapp: map.get('support_whatsapp') || '',
    supportHours: map.get('support_hours') || 'Mon–Sat, 9:00 AM – 6:00 PM',
    enterprisePriorityNote: map.get('enterprise_priority_note') || '24/7 Priority Support & Dedicated Onboarding Specialist',
  };
}

export async function GET(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const settings = await loadSupportSettings();
  return NextResponse.json(settings);
}

export async function PUT(req: Request) {
  const guard = await requireAuth(req, { roles: ['super_admin'], skipCsrf: true });
  if (!guard.ok) return guard.response;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const pairs: [typeof KEYS[number], string][] = [
    ['support_email', String(body.supportEmail || '').trim().toLowerCase()],
    ['support_whatsapp', String(body.supportWhatsapp || '').trim()],
    ['support_hours', String(body.supportHours || '').trim()],
    ['enterprise_priority_note', String(body.enterprisePriorityNote || '').trim()],
  ];

  if (pairs[0][1] && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pairs[0][1])) {
    return NextResponse.json({ error: 'Please enter a valid support email address.' }, { status: 400 });
  }

  for (const [k, v] of pairs) {
    await db()
      .prepare('INSERT INTO app_settings (`key`, value) VALUES (?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value)')
      .bind(k, v)
      .run();
  }

  return NextResponse.json({ ok: true, ...(await loadSupportSettings()) });
}
