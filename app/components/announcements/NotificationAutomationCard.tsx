'use client';

import { useEffect, useState } from 'react';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Icon, StatusBadge } from '@/app/components/common/ui-kit';

interface AutomationSettings {
  companyId: number;
  holidayRemindersEnabled: boolean;
  holidayDaysBefore: number;
  birthdayRemindersEnabled: boolean;
  birthdayDaysBefore: number;
  attendanceAlertsEnabled: boolean;
  documentExpiryEnabled: boolean;
  documentExpiryDaysBefore: number;
  leaveStatusEmailEnabled: boolean;
  noticeEmailEnabled: boolean;
}

interface RunSummary {
  holidayNotifications: number;
  birthdayNotifications: number;
  attendanceNotifications: number;
  documentExpiryNotifications: number;
  pendingApprovalNotifications: number;
  emailsSent: number;
  skippedDuplicates: number;
}

export function NotificationAutomationCard({ flash }: { flash: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<AutomationSettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [lastSummary, setLastSummary] = useState<RunSummary | null>(null);

  useEffect(() => {
    apiFetch('/api/notifications/automation')
      .then(r => (r.ok ? (r.json() as Promise<{ settings?: AutomationSettings }>) : null))
      .then(d => {
        if (d?.settings) setSettings(d.settings);
      })
      .catch(() => {});
  }, []);

  if (!settings) return null;

  async function save(next: AutomationSettings) {
    setSaving(true);
    try {
      const res = await apiFetch('/api/notifications/automation', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
      const data = (await res.json().catch(() => ({}))) as { settings?: AutomationSettings; error?: string };
      if (res.ok && data.settings) {
        setSettings(data.settings);
        flash('Notification automation settings saved.');
      } else {
        flash(data.error || 'Failed to save notification settings.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function runNow() {
    setRunning(true);
    try {
      const res = await apiFetch('/api/notifications/automation', {
        method: 'POST',
        body: JSON.stringify({ companyId: settings?.companyId }),
      });
      const data = (await res.json().catch(() => ({}))) as { summary?: RunSummary; error?: string };
      if (res.ok && data.summary) {
        setLastSummary(data.summary);
        const total =
          data.summary.holidayNotifications +
          data.summary.birthdayNotifications +
          data.summary.attendanceNotifications +
          data.summary.documentExpiryNotifications +
          data.summary.pendingApprovalNotifications;
        flash(`Automated check complete: ${total} new notification(s), ${data.summary.emailsSent} email(s) sent.`);
      } else {
        flash(data.error || 'Failed to run automated notifications.');
      }
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="panel" style={{ marginBottom: 16, padding: '14px 16px', background: '#ffffff' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              width: 34,
              height: 34,
              borderRadius: 10,
              background: '#eff6ff',
              color: '#1d4ed8',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="bell" size={16} />
          </span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a' }}>
              Automated Company Notifications &amp; Reminders
            </div>
            <div style={{ fontSize: 12, color: '#64748b' }}>
              Holidays, employee birthdays, attendance alerts, document expiry, and email delivery rules
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            className="secondary-btn"
            onClick={runNow}
            disabled={running}
            style={{ padding: '7px 12px', fontSize: 12.5 }}
          >
            <Icon name="mail" size={14} /> {running ? 'Running…' : 'Send Reminders Now'}
          </button>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => setOpen(v => !v)}
            style={{ padding: '7px 12px', fontSize: 12.5 }}
          >
            {open ? 'Hide Settings' : 'Configure'}
          </button>
        </div>
      </div>

      {lastSummary && (
        <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <StatusBadge status={`Holidays: ${lastSummary.holidayNotifications}`} tone="brand" />
          <StatusBadge status={`Birthdays: ${lastSummary.birthdayNotifications}`} tone="brand" />
          <StatusBadge status={`Attendance: ${lastSummary.attendanceNotifications}`} tone="warn" />
          <StatusBadge status={`Doc/Probation: ${lastSummary.documentExpiryNotifications}`} tone="warn" />
          <StatusBadge status={`Emails Sent: ${lastSummary.emailsSent}`} tone="good" />
          <StatusBadge status={`Deduped: ${lastSummary.skippedDuplicates}`} tone="muted" />
        </div>
      )}

      {open && (
        <div
          style={{
            marginTop: 14,
            paddingTop: 14,
            borderTop: '1px solid #e2e8f0',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
            gap: 12,
          }}
        >
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, border: '1px solid #e2e8f0', borderRadius: 10 }}>
            <span style={{ fontSize: 13 }}>
              <strong>Upcoming Holidays</strong>
              <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>
                Notify 1 day before the holiday
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.holidayRemindersEnabled}
              onChange={e => setSettings({ ...settings, holidayRemindersEnabled: e.target.checked })}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, border: '1px solid #e2e8f0', borderRadius: 10 }}>
            <span style={{ fontSize: 13 }}>
              <strong>Employee Birthdays</strong>
              <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>
                Notify 1 day before (company-wide greeting)
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.birthdayRemindersEnabled}
              onChange={e => setSettings({ ...settings, birthdayRemindersEnabled: e.target.checked })}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, border: '1px solid #e2e8f0', borderRadius: 10 }}>
            <span style={{ fontSize: 13 }}>
              <strong>Attendance &amp; Missed Punches</strong>
              <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>
                Alert on missed out or late ≥30m
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.attendanceAlertsEnabled}
              onChange={e => setSettings({ ...settings, attendanceAlertsEnabled: e.target.checked })}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, border: '1px solid #e2e8f0', borderRadius: 10 }}>
            <span style={{ fontSize: 13 }}>
              <strong>Document &amp; Probation Expiry</strong>
              <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>
                Alert {settings.documentExpiryDaysBefore} day(s) ahead
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.documentExpiryEnabled}
              onChange={e => setSettings({ ...settings, documentExpiryEnabled: e.target.checked })}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, border: '1px solid #e2e8f0', borderRadius: 10 }}>
            <span style={{ fontSize: 13 }}>
              <strong>Leave Approval/Rejection Emails</strong>
              <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>
                Email employee on decision
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.leaveStatusEmailEnabled}
              onChange={e => setSettings({ ...settings, leaveStatusEmailEnabled: e.target.checked })}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, border: '1px solid #e2e8f0', borderRadius: 10 }}>
            <span style={{ fontSize: 13 }}>
              <strong>Appreciation &amp; Warning Emails</strong>
              <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>
                Email employee when notice issued
              </span>
            </span>
            <input
              type="checkbox"
              checked={settings.noticeEmailEnabled}
              onChange={e => setSettings({ ...settings, noticeEmailEnabled: e.target.checked })}
            />
          </label>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Holiday lead days:
                <input
                  type="number"
                  min={0}
                  max={30}
                  className="input"
                  style={{ width: 64, padding: '4px 8px' }}
                  value={settings.holidayDaysBefore}
                  onChange={e => setSettings({ ...settings, holidayDaysBefore: Number(e.target.value) })}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Birthday lead days:
                <input
                  type="number"
                  min={0}
                  max={14}
                  className="input"
                  style={{ width: 64, padding: '4px 8px' }}
                  value={settings.birthdayDaysBefore}
                  onChange={e => setSettings({ ...settings, birthdayDaysBefore: Number(e.target.value) })}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                Expiry lead days:
                <input
                  type="number"
                  min={1}
                  max={90}
                  className="input"
                  style={{ width: 64, padding: '4px 8px' }}
                  value={settings.documentExpiryDaysBefore}
                  onChange={e => setSettings({ ...settings, documentExpiryDaysBefore: Number(e.target.value) })}
                />
              </label>
            </div>
            <button
              type="button"
              className="primary-btn"
              disabled={saving}
              onClick={() => save(settings)}
              style={{ padding: '8px 16px', fontSize: 13 }}
            >
              {saving ? 'Saving…' : 'Save Automation Settings'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
