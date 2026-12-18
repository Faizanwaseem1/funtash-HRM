'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

type CompanySettings = {
  companyId: number;
  companyName: string;
  enabled: boolean;
  sendTime: string;
  sendTime2: string | null;
  attendanceReportEnabled: boolean;
  morningReportTime: string;
  eveningReportTime: string;
  timezone: string;
  recipients: string[];
  sendOnNonWorkingDays: boolean;
  updatedBy: string | null;
  updatedAt: number | null;
  weekendDays: number[];
  sender?: { ready: boolean; mode: 'own' | 'platform' | 'none'; label: string };
};

type LogEntry = {
  id: number;
  reportDate: string;
  kind: string;
  status: string;
  provider: string | null;
  recipients: string[];
  accepted: number;
  failed: number;
  results: { to: string; ok: boolean; error?: string }[];
  message: string | null;
  attempt: number;
  triggeredBy: string | null;
  createdAt: number;
};

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIMEZONES = ['Asia/Karachi', 'Asia/Dubai', 'Asia/Riyadh', 'Europe/London', 'America/New_York', 'UTC'];
const SCHEDULER_OK_MS = 15 * 60 * 1000;

const STATUS_STYLE: Record<string, { bg: string; fg: string; label: string }> = {
  sent: { bg: '#dcfce7', fg: '#15803d', label: 'Delivered' },
  partial: { bg: '#fef3c7', fg: '#b45309', label: 'Partly delivered' },
  failed: { bg: '#fee2e2', fg: '#b91c1c', label: 'Failed' },
  not_configured: { bg: '#fee2e2', fg: '#b91c1c', label: 'Email not set up' },
  skipped: { bg: '#f1f5f9', fg: '#475569', label: 'Skipped' },
};
const KIND_LABEL: Record<string, string> = {
  scheduled: 'Automatic · 1st', retry: 'Retry · 1st', scheduled_2: 'Automatic · 2nd', retry_2: 'Retry · 2nd', manual: 'Sent now', test: 'Test',
  morning_scheduled: 'Morning · Auto', morning_retry: 'Morning · Retry', morning_manual: 'Morning · Manual', morning_test: 'Morning · Test',
  evening_scheduled: 'Evening · Auto', evening_retry: 'Evening · Retry', evening_manual: 'Evening · Manual', evening_test: 'Evening · Test',
};

/** Every 15 minutes, labelled "7:00 PM". The scheduler checks every 5 minutes. */
const TIME_OPTIONS = Array.from({ length: 96 }, (_, i) => {
  const h = Math.floor(i / 4), m = (i % 4) * 15;
  return { value: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`, label: `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` };
});
const timeLabel = (v: string | null) => {
  if (!v) return '';
  const [h, m] = v.split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

function ago(ms: number | null, now: number) {
  if (!ms) return 'never';
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
}

async function readJson(res: Response) {
  try {
    return (await res.json()) as Record<string, any>;
  } catch {
    return {} as Record<string, any>;
  }
}

export function EodReports({ flash }: { flash: (s: string) => void }) {
  const [companies, setCompanies] = useState<CompanySettings[]>([]);
  const [provider, setProvider] = useState<string | null>(null);
  const [lastTick, setLastTick] = useState<number | null>(null);
  const [serverTime, setServerTime] = useState(Date.now());
  const [myEmail, setMyEmail] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<CompanySettings | null>(null);
  const [recipientsText, setRecipientsText] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [log, setLog] = useState<LogEntry[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | 'delivered' | 'problems'>('all');
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null);
  const [previewDate, setPreviewDate] = useState('');
  const [openLogId, setOpenLogId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/reports/eod/settings', { cache: 'no-store' });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || `Could not load report settings (HTTP ${res.status}).`);
      const list = (data.companies || []) as CompanySettings[];
      setCompanies(list);
      setProvider(data.emailProvider ?? null);
      setLastTick(data.schedulerLastTick ?? null);
      setServerTime(data.serverTime ?? Date.now());
      setMyEmail(data.myEmail || '');
      setSelected(cur => (cur && list.some(c => c.companyId === cur) ? cur : list[0]?.companyId ?? null));
      setLoadError('');
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  const loadLog = useCallback(async (companyId: number) => {
    const res = await fetch(`/api/reports/eod/log?companyId=${companyId}`, { cache: 'no-store' });
    const data = await readJson(res);
    setLog(res.ok ? (data.log as LogEntry[]) || [] : []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const current = useMemo(() => companies.find(c => c.companyId === selected) || null, [companies, selected]);

  useEffect(() => {
    if (!current) return;
    setDraft({ ...current });
    setRecipientsText(current.recipients.join('\n'));
    setFieldErrors({});
    setPreviewDate('');
    loadLog(current.companyId);
  }, [current, loadLog]);

  const schedulerOk = lastTick != null && serverTime - lastTick < SCHEDULER_OK_MS;
  const emailReady = current?.sender ? current.sender.ready : Boolean(provider);

  const save = async () => {
    if (!draft) return;
    setBusy('save');
    setFieldErrors({});
    try {
      const res = await fetch('/api/reports/eod/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          companyId: draft.companyId,
          enabled: draft.enabled,
          sendTime: draft.sendTime,
          sendTime2: draft.sendTime2 || '',
          attendanceReportEnabled: draft.attendanceReportEnabled,
          morningReportTime: draft.morningReportTime,
          eveningReportTime: draft.eveningReportTime,
          timezone: draft.timezone,
          recipients: recipientsText.split(/[\s,;]+/).filter(Boolean),
          sendOnNonWorkingDays: draft.sendOnNonWorkingDays,
        }),
      });
      const data = await readJson(res);
      if (!res.ok) {
        if (data.fields) setFieldErrors(data.fields);
        throw new Error(data.error || 'Settings could not be saved.');
      }
      flash(`Daily report settings saved for ${draft.companyName}.`);
      await load();
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const openPreview = async (reportType?: 'morning' | 'evening') => {
    if (!draft) return;
    setBusy(reportType ? `preview_${reportType}` : 'preview');
    try {
      const q = new URLSearchParams({ companyId: String(draft.companyId) });
      if (previewDate) q.set('date', previewDate);
      if (reportType) q.set('reportType', reportType);
      const res = await fetch(`/api/reports/eod/preview?${q.toString()}`, { cache: 'no-store' });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || 'Preview failed.');
      setPreview({ subject: data.subject, html: data.html });
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const send = async (mode: 'now' | 'test', reportType?: 'morning' | 'evening') => {
    if (!draft) return;
    const labelTarget = reportType ? `${reportType} attendance report` : "today's EOD report";
    if (mode === 'now' && !window.confirm(`Send ${labelTarget} for ${draft.companyName} to ${draft.recipients.length} saved recipient(s) now?`)) return;
    const busyKey = reportType ? `${mode}_${reportType}` : mode;
    setBusy(busyKey);
    try {
      const res = await fetch('/api/reports/eod/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          companyId: draft.companyId,
          mode,
          date: previewDate || undefined,
          reportType,
          to: mode === 'test' ? myEmail || undefined : undefined,
        }),
      });
      const data = await readJson(res);
      if (data.error) throw new Error(data.error);
      const label = STATUS_STYLE[data.status]?.label || data.status;
      flash(`${label}: ${data.message}`);
      await loadLog(draft.companyId);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const retry = async (entry: LogEntry) => {
    setBusy('retry' + entry.id);
    try {
      const res = await fetch('/api/reports/eod/retry', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ logId: entry.id }),
      });
      const data = await readJson(res);
      if (data.error) throw new Error(data.error);
      flash(`${STATUS_STYLE[data.status]?.label || data.status}: ${data.message}`);
      if (selected) await loadLog(selected);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const changed =
    draft &&
    current &&
    (draft.enabled !== current.enabled ||
      draft.sendTime !== current.sendTime ||
      (draft.sendTime2 || '') !== (current.sendTime2 || '') ||
      draft.attendanceReportEnabled !== current.attendanceReportEnabled ||
      draft.morningReportTime !== current.morningReportTime ||
      draft.eveningReportTime !== current.eveningReportTime ||
      draft.timezone !== current.timezone ||
      draft.sendOnNonWorkingDays !== current.sendOnNonWorkingDays ||
      recipientsText.split(/[\s,;]+/).filter(Boolean).join(',') !== current.recipients.join(','));

  const pill = (status: string) => {
    const s = STATUS_STYLE[status] || { bg: '#f1f5f9', fg: '#475569', label: status };
    return (
      <span style={{ background: s.bg, color: s.fg, padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap' }}>
        {s.label}
      </span>
    );
  };

  const card = { border: '1px solid #e2e8f0', borderRadius: 12, padding: 18, background: '#fff' } as const;
  const h4 = { margin: '0 0 4px', fontSize: 15, fontWeight: 700, color: '#0f172a' } as const;
  const hint = { margin: '0 0 14px', fontSize: 12.5, color: '#64748b' } as const;
  const lbl = { display: 'block', fontSize: 12.5, fontWeight: 700, color: '#334155', marginBottom: 6 } as const;
  const ctl = { width: '100%', height: 40, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 14, background: '#fff' } as const;
  const timeSelect = (value: string, onChange: (v: string) => void, allowNone: boolean) => (
    <select style={ctl} value={value} onChange={e => onChange(e.target.value)}>
      {allowNone && <option value="">No second email</option>}
      {value && !TIME_OPTIONS.some(o => o.value === value) && <option value={value}>{timeLabel(value)}</option>}
      {TIME_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
  const on = Boolean(current?.enabled || current?.attendanceReportEnabled);
  const activeTimes = [
    ...(current?.enabled ? [current.sendTime, current.sendTime2] : []),
    ...(current?.attendanceReportEnabled ? [current.morningReportTime, current.eveningReportTime] : []),
  ].filter(Boolean) as string[];
  const times = Array.from(new Set(activeTimes)).map(t => timeLabel(t)).join(' and ');

  return (
    <section className="panel" style={{ marginTop: 28, padding: '22px 24px', borderRadius: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: '#0f172a' }}>Daily attendance email</h3>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>Who was present, late and absent, emailed automatically.</p>
        </div>
        {companies.length > 1 && (
          <select value={selected ?? ''} onChange={e => setSelected(Number(e.target.value))}
            style={{ fontSize: 14, height: 40, padding: '0 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontWeight: 700 }}>
            {companies.map(c => <option key={c.companyId} value={c.companyId}>{c.companyName}</option>)}
          </select>
        )}
      </div>

      {loadError && (
        <div className="device-alert error" style={{ marginTop: 14 }}>
          <strong>Daily report settings unavailable</strong>
          <span>{loadError}</span>
          <button type="button" onClick={load}>Retry</button>
        </div>
      )}

      {/* One clear status line */}
      {current && !loadError && (
        <div style={{
          marginTop: 16, padding: '14px 16px', borderRadius: 12, fontSize: 14, lineHeight: 1.5,
          background: on && schedulerOk && emailReady ? '#ecfdf5' : '#fef2f2',
          border: `1px solid ${on && schedulerOk && emailReady ? '#a7f3d0' : '#fecaca'}`,
          color: on && schedulerOk && emailReady ? '#065f46' : '#991b1b',
        }}>
          {!on ? (
            <><b>Automatic emails are OFF for {current.companyName}.</b> Tick “Send automatically” below and press Save.</>
          ) : !emailReady ? (
            <><b>No email account connected.</b> Set one up under Outgoing email above.</>
          ) : !schedulerOk ? (
            <><b>The scheduler is not running</b> (last check {ago(lastTick, serverTime)}). Emails will not go out until it runs again.</>
          ) : (
            <><b>ON</b> · sends every {current.sendOnNonWorkingDays ? 'day' : 'working day'} at <b>{times}</b> ({current.timezone}) to <b>{current.recipients.length}</b> recipient{current.recipients.length === 1 ? '' : 's'}, from {current.sender?.label || provider}.</>
          )}
        </div>
      )}

      {draft && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, marginTop: 16 }}>
          {/* 1. Schedule */}
          <div style={card}>
            <h4 style={h4}>1. When to send</h4>
            <p style={hint}>Pick one or two times a day, e.g. 11:00 AM (who arrived) and 7:00 PM (full day).</p>

            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, fontWeight: 700, marginBottom: 14, cursor: 'pointer',
              padding: '10px 12px', borderRadius: 8, background: draft.enabled ? '#ecfdf5' : '#f8fafc', border: `1px solid ${draft.enabled ? '#a7f3d0' : '#e2e8f0'}` }}>
              <input type="checkbox" style={{ width: 18, height: 18 }} checked={draft.enabled} onChange={e => setDraft({ ...draft, enabled: e.target.checked })} />
              Send automatically
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <span style={lbl}>First email</span>
                {timeSelect(draft.sendTime, v => setDraft({ ...draft, sendTime: v }), false)}
                {fieldErrors.sendTime && <small style={{ color: '#b91c1c' }}>{fieldErrors.sendTime}</small>}
              </div>
              <div>
                <span style={lbl}>Second email (optional)</span>
                {timeSelect(draft.sendTime2 || '', v => setDraft({ ...draft, sendTime2: v || null }), true)}
                {fieldErrors.sendTime2 && <small style={{ color: '#b91c1c' }}>{fieldErrors.sendTime2}</small>}
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <span style={lbl}>Time zone</span>
              <select style={ctl} value={draft.timezone} onChange={e => setDraft({ ...draft, timezone: e.target.value })}>
                {Array.from(new Set([draft.timezone, ...TIMEZONES])).map(tz => <option key={tz} value={tz}>{tz}</option>)}
              </select>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13.5, marginTop: 14, cursor: 'pointer', color: '#334155' }}>
              <input type="checkbox" checked={draft.sendOnNonWorkingDays} onChange={e => setDraft({ ...draft, sendOnNonWorkingDays: e.target.checked })} />
              Also send on weekends ({draft.weekendDays.map(d => DAY_NAMES[d]).join(' & ') || 'none'}) and holidays
            </label>
          </div>

          {/* 2. Recipients */}
          <div style={card}>
            <h4 style={h4}>2. Who receives it</h4>
            <p style={hint}>One email address per line (up to 25).</p>
            <textarea rows={7} value={recipientsText} onChange={e => setRecipientsText(e.target.value)}
              placeholder={'hr@company.com\nceo@company.com'}
              style={{ width: '100%', fontFamily: 'inherit', fontSize: 14, lineHeight: 1.6, borderRadius: 8, border: `1px solid ${fieldErrors.recipients ? '#fca5a5' : '#cbd5e1'}`, padding: '8px 10px' }} />
            {fieldErrors.recipients && <small style={{ color: '#b91c1c' }}>{fieldErrors.recipients}</small>}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 10, flexWrap: 'wrap' }}>
              <small style={{ color: '#94a3b8', fontSize: 11.5 }}>
                {current?.updatedAt ? `Saved ${ago(current.updatedAt, serverTime)} by ${current.updatedBy || 'unknown'}` : ''}
              </small>
              <button type="button" className="primary-btn" style={{ height: 40, padding: '0 22px', fontSize: 14 }} onClick={save} disabled={busy === 'save' || !changed}>
                {busy === 'save' ? 'Saving…' : changed ? 'Save changes' : 'Saved'}
              </button>
            </div>
          </div>

          {/* 3. Manual */}
          <div style={card}>
            <h4 style={h4}>3. See it or send it now</h4>
            <p style={hint}>Optional. Leave the date empty for today.</p>
            <span style={lbl}>Report date</span>
            <input type="date" style={ctl} value={previewDate} onChange={e => setPreviewDate(e.target.value)} />
            <button type="button" className="secondary-btn" style={{ width: '100%', height: 40, marginTop: 12 }} onClick={() => openPreview()} disabled={busy === 'preview'}>
              {busy === 'preview' ? 'Building…' : 'Preview email'}
            </button>
            <button type="button" className="primary-btn" style={{ width: '100%', height: 40, marginTop: 10 }} onClick={() => send('now')}
              disabled={busy === 'now' || !emailReady || !current?.recipients.length || Boolean(changed)}
              title={changed ? 'Save your changes first' : ''}>
              {busy === 'now' ? 'Sending…' : `Send now to ${current?.recipients.length ?? 0} recipient${current?.recipients.length === 1 ? '' : 's'}`}
            </button>
            {changed && <small style={{ display: 'block', marginTop: 6, color: '#b45309' }}>Save your changes first.</small>}
          </div>
        </div>
      )}

      {/* Automated Daily Attendance Reports (Morning & Evening) */}
      {draft && (
        <div style={{ ...card, marginTop: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
            <div>
              <h4 style={h4}>Automated Daily Attendance Reports (Morning &amp; Evening)</h4>
              <p style={{ ...hint, margin: 0 }}>
                Sends department, status (Present, Late, Absent, On Leave), check-in/out, late minutes, and evening hours worked to the HR recipients above.
              </p>
            </div>
            <label style={{
              display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700, cursor: 'pointer',
              padding: '8px 12px', borderRadius: 8,
              background: draft.attendanceReportEnabled ? '#ecfdf5' : '#f8fafc',
              border: `1px solid ${draft.attendanceReportEnabled ? '#a7f3d0' : '#e2e8f0'}`,
            }}>
              <input type="checkbox" style={{ width: 17, height: 17 }} checked={draft.attendanceReportEnabled}
                onChange={e => setDraft({ ...draft, attendanceReportEnabled: e.target.checked })} />
              Enable Morning &amp; Evening Reports
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, alignItems: 'end' }}>
            <div>
              <span style={lbl}>Morning report time (Present / Late / Absent)</span>
              {timeSelect(draft.morningReportTime, v => setDraft({ ...draft, morningReportTime: v }), false)}
              {fieldErrors.morningReportTime && <small style={{ color: '#b91c1c' }}>{fieldErrors.morningReportTime}</small>}
            </div>
            <div>
              <span style={lbl}>Evening report time (Check-out &amp; Hours)</span>
              {timeSelect(draft.eveningReportTime, v => setDraft({ ...draft, eveningReportTime: v }), false)}
              {fieldErrors.eveningReportTime && <small style={{ color: '#b91c1c' }}>{fieldErrors.eveningReportTime}</small>}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="secondary-btn" style={{ height: 40, padding: '0 14px' }}
                onClick={() => openPreview('morning')} disabled={busy === 'preview_morning'}>
                {busy === 'preview_morning' ? 'Building…' : 'Preview Morning'}
              </button>
              <button type="button" className="secondary-btn" style={{ height: 40, padding: '0 14px' }}
                onClick={() => openPreview('evening')} disabled={busy === 'preview_evening'}>
                {busy === 'preview_evening' ? 'Building…' : 'Preview Evening'}
              </button>
              <button type="button" className="primary-btn" style={{ height: 40, padding: '0 16px' }}
                onClick={() => send('test', 'evening')} disabled={busy === 'test_evening' || !emailReady}
                title={myEmail ? `Send a test attendance report to ${myEmail}` : 'Send a test attendance report'}>
                {busy === 'test_evening' ? 'Sending Test…' : 'Send Test Now'}
              </button>
            </div>
          </div>
          {myEmail && (
            <small style={{ display: 'block', marginTop: 8, color: '#64748b' }}>
              <b>Send Test Now</b> emails a test Evening Attendance Report to <b>{myEmail}</b> without waiting for the schedule.
            </small>
          )}
        </div>
      )}

      {draft && (
        <div style={{ marginTop: 20 }}>
          {(() => {
            const counts = {
              ok: log.filter(l => l.status === 'sent').length,
              partial: log.filter(l => l.status === 'partial').length,
              bad: log.filter(l => l.status === 'failed' || l.status === 'not_configured').length,
              skipped: log.filter(l => l.status === 'skipped').length,
            };
            const shown = log.filter(l =>
              logFilter === 'all' ? true
                : logFilter === 'problems' ? ['failed', 'not_configured', 'partial'].includes(l.status)
                  : l.status === 'sent');
            const fmtWhen = (ms: number) => new Date(ms).toLocaleString('en-GB', {
              timeZone: draft.timezone, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
            });
            const fmtDay = (ymd: string) => {
              const [y, m, d] = ymd.split('-').map(Number);
              return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
            };
            const KIND_STYLE: Record<string, { bg: string; fg: string; icon: string }> = {
              scheduled: { bg: '#ede9fe', fg: '#5b21b6', icon: '⏰' },
              retry: { bg: '#fef3c7', fg: '#92400e', icon: '↻' },
              scheduled_2: { bg: '#ede9fe', fg: '#5b21b6', icon: '⏰' },
              retry_2: { bg: '#fef3c7', fg: '#92400e', icon: '↻' },
              manual: { bg: '#dbeafe', fg: '#1e40af', icon: '✉' },
              test: { bg: '#f1f5f9', fg: '#334155', icon: '🧪' },
              morning_scheduled: { bg: '#ede9fe', fg: '#5b21b6', icon: '🌅' },
              morning_retry: { bg: '#fef3c7', fg: '#92400e', icon: '↻' },
              morning_manual: { bg: '#dbeafe', fg: '#1e40af', icon: '✉' },
              morning_test: { bg: '#f1f5f9', fg: '#334155', icon: '🧪' },
              evening_scheduled: { bg: '#ede9fe', fg: '#5b21b6', icon: '🌆' },
              evening_retry: { bg: '#fef3c7', fg: '#92400e', icon: '↻' },
              evening_manual: { bg: '#dbeafe', fg: '#1e40af', icon: '✉' },
              evening_test: { bg: '#f1f5f9', fg: '#334155', icon: '🧪' },
            };
            return (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <h4 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: '#0f172a' }}>📬 Send log</h4>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                    {([['all', `All (${log.length})`], ['delivered', `Delivered (${counts.ok})`], ['problems', `Problems (${counts.bad + counts.partial})`]] as const).map(([k, label]) => (
                      <button key={k} type="button" onClick={() => setLogFilter(k)}
                        style={{
                          padding: '5px 12px', borderRadius: 999, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                          border: `1px solid ${logFilter === k ? '#2563eb' : '#e2e8f0'}`,
                          background: logFilter === k ? '#2563eb' : '#fff', color: logFilter === k ? '#fff' : '#334155',
                        }}>
                        {label}
                      </button>
                    ))}
                    <button type="button" className="secondary-btn" style={{ padding: '5px 12px', fontSize: 12 }} onClick={() => loadLog(draft.companyId)}>↻ Refresh</button>
                  </div>
                </div>

                {log.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, marginTop: 10 }}>
                    {[
                      ['Delivered', counts.ok, '#15803d', '#f0fdf4'],
                      ['Partly delivered', counts.partial, '#b45309', '#fffbeb'],
                      ['Failed', counts.bad, '#b91c1c', '#fef2f2'],
                      ['Skipped', counts.skipped, '#475569', '#f8fafc'],
                    ].map(([label, n, fg, bg]) => (
                      <div key={String(label)} style={{ background: String(bg), border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 12px' }}>
                        <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>{label}</div>
                        <div style={{ fontSize: 20, fontWeight: 800, color: String(fg) }}>{n}</div>
                      </div>
                    ))}
                  </div>
                )}

                {log.length === 0 ? (
                  <div style={{ marginTop: 10, padding: '18px 14px', border: '1px dashed #cbd5e1', borderRadius: 10, textAlign: 'center', color: '#64748b', fontSize: 13 }}>
                    Nothing sent yet. Use <b>Send now</b> or wait for the automatic send.
                  </div>
                ) : shown.length === 0 ? (
                  <div style={{ marginTop: 10, padding: 14, color: '#64748b', fontSize: 13 }}>Nothing in this view.</div>
                ) : (
                  <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                    {shown.map(l => {
                      const st = STATUS_STYLE[l.status] || { bg: '#f1f5f9', fg: '#475569', label: l.status };
                      const kind = KIND_STYLE[l.kind] || KIND_STYLE.test;
                      const total = l.recipients.length;
                      const pct = total ? Math.round((l.accepted / total) * 100) : 0;
                      const open = openLogId === l.id;
                      const canRetry = ['failed', 'partial', 'not_configured'].includes(l.status) && l.kind !== 'test';
                      return (
                        <div key={l.id} style={{
                          display: 'flex', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden',
                          boxShadow: '0 1px 2px rgba(15,23,42,0.04)',
                        }}>
                          <div style={{ width: 5, background: st.fg, flexShrink: 0 }} />
                          <div style={{ flex: 1, padding: '10px 14px', minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span style={{ background: st.bg, color: st.fg, fontWeight: 800, fontSize: 12, padding: '3px 10px', borderRadius: 999 }}>
                                {l.status === 'sent' ? '✓' : l.status === 'skipped' ? '–' : '!'} {st.label}
                              </span>
                              <span style={{ background: kind.bg, color: kind.fg, fontWeight: 700, fontSize: 11.5, padding: '3px 9px', borderRadius: 6 }}>
                                {kind.icon} {KIND_LABEL[l.kind] || l.kind}{l.attempt > 1 ? ` · attempt ${l.attempt}` : ''}
                              </span>
                              <span style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Report for {fmtDay(l.reportDate)}</span>
                              <span style={{ marginLeft: 'auto', textAlign: 'right', fontSize: 12, color: '#475569', whiteSpace: 'nowrap' }}>
                                <b>{fmtWhen(l.createdAt)}</b>
                                <span style={{ color: '#94a3b8' }}> · {ago(l.createdAt, serverTime)}</span>
                              </span>
                            </div>

                            {l.status !== 'skipped' && total > 0 && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
                                <div style={{ flex: 1, maxWidth: 220, height: 6, borderRadius: 999, background: '#f1f5f9', overflow: 'hidden' }}>
                                  <div style={{ width: `${pct}%`, height: '100%', background: l.failed ? '#f59e0b' : '#22c55e' }} />
                                </div>
                                <span style={{ fontSize: 12, color: '#334155', fontWeight: 600 }}>
                                  {l.accepted} of {total} recipient{total === 1 ? '' : 's'} delivered
                                  {l.failed ? <span style={{ color: '#b91c1c' }}> · {l.failed} failed</span> : null}
                                </span>
                              </div>
                            )}

                            {l.message && (
                              <div style={{ fontSize: 12.5, color: l.status === 'sent' ? '#475569' : st.fg, marginTop: 6, lineHeight: 1.5 }}>
                                {l.message}
                              </div>
                            )}

                            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 6, flexWrap: 'wrap' }}>
                              {total > 0 && (
                                <button type="button" className="link-button" style={{ fontSize: 12 }} onClick={() => setOpenLogId(open ? null : l.id)}>
                                  {open ? '▾ Hide recipients' : `▸ Show recipients (${total})`}
                                </button>
                              )}
                              {l.triggeredBy && <span style={{ color: '#94a3b8', fontSize: 11.5 }}>by {l.triggeredBy}</span>}
                              {canRetry && (
                                <button type="button" className="secondary-btn"
                                  style={{ marginLeft: 'auto', padding: '4px 14px', fontSize: 12, fontWeight: 700, color: '#b45309', borderColor: '#fde68a' }}
                                  disabled={busy === 'retry' + l.id} onClick={() => retry(l)}>
                                  {busy === 'retry' + l.id ? 'Retrying…' : '↻ Retry'}
                                </button>
                              )}
                            </div>

                            {open && (
                              <div style={{ marginTop: 8, border: '1px solid #f1f5f9', borderRadius: 8, overflow: 'hidden' }}>
                                {l.recipients.map((to, i) => {
                                  const r = l.results.find(x => x.to === to);
                                  const ok = r ? r.ok : l.status === 'sent';
                                  return (
                                    <div key={to} style={{
                                      display: 'flex', gap: 8, alignItems: 'flex-start', padding: '6px 10px', fontSize: 12.5,
                                      background: i % 2 ? '#f8fafc' : '#fff',
                                    }}>
                                      <span style={{ color: ok ? '#15803d' : '#b91c1c', fontWeight: 800, width: 14 }}>{ok ? '✓' : '✗'}</span>
                                      <span style={{ color: '#0f172a', fontWeight: 600 }}>{to}</span>
                                      {!ok && r?.error && <span style={{ color: '#b91c1c' }}>— {r.error}</span>}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            );
          })()}
          <p style={{ fontSize: 11, color: '#94a3b8', margin: '8px 0 0' }}>
            Failed automatic sends are retried up to 3 times, 15 minutes apart. "Delivered" means the email provider accepted the message.
          </p>
        </div>
      )}

      {preview && (
        <div className="modal-backdrop" style={{ zIndex: 9999 }} onMouseDown={e => { if (e.currentTarget === e.target) setPreview(null); }}>
          <div className="modal" style={{ maxWidth: 820, width: '100%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">EMAIL PREVIEW</p>
                <h2 style={{ fontSize: 15 }}>{preview.subject}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setPreview(null)}>×</button>
            </div>
            <iframe title="Report preview" srcDoc={preview.html} sandbox=""
              style={{ border: 0, width: '100%', flex: 1, minHeight: '60vh', background: '#f8fafc' }} />
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setPreview(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
