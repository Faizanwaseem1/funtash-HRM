'use client';

import { useEffect, useRef, useState } from 'react';
import { PunchApi, PunchStats } from '@/app/types/hrm';
import { PageHeader, Summary } from '@/app/components/common/UI';
import { Tabs } from '@/app/components/common/ui-kit';
import { AttendanceInspector } from './AttendanceInspector';
import { CompanyAttendanceGrid } from './CompanyAttendanceGrid';
import { EmployeeAttendanceExport } from './EmployeeAttendanceExport';
import { toneForPerson } from '@/app/types/hrm';
import { CompanyBadge } from '@/app/components/common/CompanyBadge';
import { assignPunchTypes } from '@/app/lib/attendance/punch-types';
import { withDevice } from '@/app/components/common/DeviceFilter';

// The Biometric Devices page lives in its own file; re-exported so app/page.tsx keeps working.
export { BiometricDevices } from './BiometricDevices';

type Punch = {
  id: number;
  name: string;
  /** Admin-set Employee ID ('' when not set). Machine codes are never shown. */
  code: string;
  initials: string;
  photoUrl: string;
  tone: string;
  mode: 'IN' | 'OUT';
  time: string;
  device: string;
  status: string;
  company: string;
};

/* Recompute IN/OUT with the shared office-hours rule (app/lib/attendance/punch-types.ts):
   morning punch = IN, evening punch = OUT, repeat scan within 5 minutes keeps the previous type. */
function recomputePunchTypes<T extends { punched_at: number; employee_code?: string | null; biometric_code?: string | null; punch_type: string }>(rows: T[]): T[] {
  return assignPunchTypes(rows, r => r.employee_code || r.biometric_code || 'unknown')
    .sort((a, b) => b.punched_at - a.punched_at);
}

export function LivePunchFeed({
  flash,
  selectedCompany,
  deviceId = '',
}: {
  flash: (s: string) => void;
  selectedCompany?: string;
  /** Top-bar device filter ('' = all devices). Filtered on the server. */
  deviceId?: string;
}) {
  const [punches, setPunches] = useState<Punch[]>([]);
  const [stats, setStats] = useState<PunchStats>({
    recognized: 0,
    unmatched: 0,
    firstPunch: null,
    lastPunch: null,
  });
  const [online, setOnline] = useState(false);
  const [deviceInfo, setDeviceInfo] = useState<{
    label: string;
    detail: string;
    statusText: string;
    isOnline: boolean;
  }>({
    label: 'Biometric recognition',
    detail: 'Checking configured biometric machines…',
    statusText: 'Checking connection',
    isOnline: false,
  });
  const [loading, setLoading] = useState(true);
  const [feedError, setFeedError] = useState('');
  const [truncated, setTruncated] = useState(false);

  // Date range for the feed (default: today, Pakistan time).
  const pkToday = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const shiftDay = (date: string, n: number) => {
    const d = new Date(date + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const [range, setRange] = useState(() => ({ from: pkToday(), to: pkToday() }));
  const [draft, setDraft] = useState(range);
  const [rangeError, setRangeError] = useState('');
  const isTodayOnly = range.from === range.to && range.to === pkToday();
  const includesToday = range.to >= pkToday();
  const setQuick = (from: string, to: string) => {
    setRange({ from, to });
    setDraft({ from, to });
    setRangeError('');
  };
  const applyDraft = () => {
    if (!draft.from || !draft.to) return setRangeError('Choose both dates.');
    if (draft.from > draft.to) return setRangeError('The From date must be on or before the To date.');
    setRangeError('');
    setRange(draft);
  };
  const rangeText = range.from === range.to
    ? (isTodayOnly ? 'today' : range.from)
    : `${range.from} to ${range.to}`;

  // Machine code (biometric_code) → admin Employee ID (staff_id). Machine codes themselves are never shown.
  const staffIds = useRef<Map<string, string>>(new Map());
  const loadStaffIds = async () => {
    try {
      const r = await fetch('/api/employees', { cache: 'no-store' });
      if (!r.ok) return;
      const d = (await r.json()) as { employees?: { biometric_code?: string | null; staffId?: string }[] };
      staffIds.current = new Map((d.employees || []).filter(e => e.biometric_code).map(e => [String(e.biometric_code), e.staffId || '']));
    } catch { /* keep previous */ }
  };

  const load = async (showMessage = false) => {
    try {
      if (!staffIds.current.size) await loadStaffIds();
      const q = new URLSearchParams({ from: range.from, to: range.to });
      const [response, devRes] = await Promise.all([
        fetch(withDevice(`/api/biometric/punch?${q.toString()}`, deviceId), { cache: 'no-store' }),
        fetch('/api/biometric/devices', { cache: 'no-store' }).catch(() => null),
      ]);
      const data = (await response.json().catch(() => ({}))) as { punches: PunchApi[]; stats: PunchStats; truncated?: boolean; error?: string };
      if (!response.ok) {
        throw new Error(response.status === 401 ? 'Your session has expired. Please log in again.' : data.error || `HTTP ${response.status}`);
      }

      if (devRes && devRes.ok) {
        const devData = (await devRes.json().catch(() => ({}))) as {
          devices?: {
            id: number;
            name: string;
            companyName?: string;
            brand?: string;
            model?: string;
            ipAddress?: string;
            port?: number;
            status?: string;
            isEnabled?: boolean;
          }[];
          agent?: { lastSeenAt: number | null; serverTime: number };
        };
        const allDevs = devData.devices || [];
        const agentAlive = Boolean(
          devData.agent?.lastSeenAt && (devData.agent.serverTime - devData.agent.lastSeenAt) < 180_000,
        );
        const scoped = allDevs.filter(d => {
          if (deviceId) return String(d.id) === String(deviceId);
          if (selectedCompany && selectedCompany !== 'All Companies') {
            return (d.companyName || '') === selectedCompany;
          }
          return true;
        });

        if (scoped.length === 0) {
          setDeviceInfo({
            label: 'Biometric recognition',
            detail: 'No biometric machine is configured for this selection. Add one on the Biometric Devices page.',
            statusText: 'No machine added',
            isOnline: false,
          });
          setOnline(false);
        } else if (deviceId || scoped.length === 1) {
          const d = scoped[0];
          const devOnline = agentAlive && Boolean(d.isEnabled) && d.status === 'online';
          const statusText = !d.isEnabled
            ? 'Disabled'
            : !agentAlive
              ? 'Waiting for connector'
              : d.status === 'online'
                ? 'Machine connected'
                : d.status === 'connecting'
                  ? 'Connecting…'
                  : 'Machine offline';
          const modelLabel = [d.brand, d.model].filter(Boolean).join(' ') || 'Biometric device';
          setDeviceInfo({
            label: d.name,
            detail: `${modelLabel} · ${d.ipAddress || 'No IP'}${d.port ? `:${d.port}` : ''}`,
            statusText,
            isOnline: devOnline,
          });
          setOnline(devOnline);
        } else {
          const enabled = scoped.filter(d => d.isEnabled);
          const connectedCount = agentAlive ? enabled.filter(d => d.status === 'online').length : 0;
          const names = enabled.slice(0, 3).map(d => d.name).join(', ') + (enabled.length > 3 ? ` +${enabled.length - 3} more` : '');
          const statusText = !agentAlive
            ? 'Waiting for connector'
            : connectedCount > 0
              ? `${connectedCount}/${enabled.length} connected`
              : 'Machines offline';
          setDeviceInfo({
            label: 'Biometric recognition',
            detail: enabled.length
              ? `Syncing from ${enabled.length} machine${enabled.length === 1 ? '' : 's'}: ${names}`
              : 'All configured machines are currently disabled.',
            statusText,
            isOnline: connectedCount > 0,
          });
          setOnline(connectedCount > 0);
        }
      }
      setTruncated(Boolean(data.truncated));
      setFeedError('');
      const filteredPunches = data.punches.filter(p => {
        if (!selectedCompany || selectedCompany === 'All Companies') return true;
        return (p.company_name || '') === selectedCompany;
      });
      const normalizedPunches = recomputePunchTypes(filteredPunches);
      setPunches(
        normalizedPunches.map((p) => {
          const name = p.full_name || 'Unknown fingerprint';
          const code = p.full_name ? (staffIds.current.get(String(p.biometric_code)) || '') : '';
          return {
            id: p.id,
            name,
            code,
            initials: name
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map(v => v[0])
              .join('')
              .toUpperCase(),
            photoUrl: p.photo_url || '',
            tone: toneForPerson(code || name),
            mode: p.punch_type,
            time: (isTodayOnly ? '' : new Date(p.punched_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Karachi' }) + ' · ') +
              new Date(p.punched_at).toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                timeZone: 'Asia/Karachi',
              }),
            device: p.device_name,
            status: p.full_name ? 'Fingerprint matched' : 'Needs HR review',
            company: p.company_name || '',
          };
        })
      );
      setStats(data.stats);
      if (showMessage) flash('Latest machine attendance loaded');
    } catch (e) {
      setOnline(false);
      setFeedError((e as Error).message || 'Machine feed could not be refreshed');
      if (showMessage) flash('Machine feed could not be refreshed: ' + ((e as Error).message || 'unknown error'));
    } finally {
      setLoading(false);
    }
  };

  /* "Refresh live attendance": ask the office connector to read the machine(s) right now,
     wait until it reports back (max ~25 s), then reload. The 10-second auto refresh stays as is. */
  const [syncing, setSyncing] = useState(false);
  const refreshNow = async () => {
    setSyncing(true);
    setLoading(true);
    try {
      const res = await fetch('/api/biometric/devices', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { devices?: { id: number; isEnabled: boolean; syncRequestedAt: number | null }[] };
      const targets = (data.devices || []).filter(d => d.isEnabled && (!deviceId || String(d.id) === String(deviceId)));
      if (res.ok && targets.length) {
        await Promise.all(targets.map(d => fetch(`/api/biometric/devices/${d.id}/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'sync' }),
        })));
        const ids = new Set(targets.map(d => d.id));
        const until = Date.now() + 25000;
        while (Date.now() < until) {
          await new Promise(r => setTimeout(r, 1500));
          load(); // show punches as soon as they arrive
          const check = await fetch('/api/biometric/devices', { cache: 'no-store' }).then(r => r.json()).catch(() => ({})) as typeof data;
          const pending = (check.devices || []).some(d => ids.has(d.id) && d.syncRequestedAt != null);
          if (!pending) break;
        }
      }
    } catch {
      // fall back to a normal reload
    }
    await load(true);
    setSyncing(false);
  };

  // Reload when the company, device filter or dates change. Live-refresh only while the range includes today.
  useEffect(() => {
    setLoading(true);
    loadStaffIds().then(() => load());
    if (!includesToday) return;
    const timer = window.setInterval(() => load(), 10000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCompany, deviceId, range.from, range.to]);

  const latest = punches[0];
  const formatStatTime = (value: number | null) =>
    value
      ? new Date(value).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Karachi',
        })
      : '—';

  const chip = (active: boolean) => ({
    padding: '6px 11px', borderRadius: 6, fontSize: 12, fontWeight: 600, cursor: 'pointer',
    border: `1px solid ${active ? '#382665' : '#cbd5e1'}`, background: active ? '#382665' : '#fff', color: active ? '#fff' : '#334155',
  });
  const today = pkToday();

  return (
    <>
    <section className="panel" style={{ padding: '12px 16px', marginBottom: 14, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={chip(isTodayOnly)} onClick={() => setQuick(today, today)}>Today</button>
        <button type="button" style={chip(range.from === shiftDay(today, -1) && range.to === shiftDay(today, -1))}
          onClick={() => setQuick(shiftDay(today, -1), shiftDay(today, -1))}>Yesterday</button>
        <button type="button" style={chip(range.from === shiftDay(today, -2) && range.to === today)}
          onClick={() => setQuick(shiftDay(today, -2), today)}>Last 3 days</button>
        <button type="button" style={chip(range.from === shiftDay(today, -6) && range.to === today)}
          onClick={() => setQuick(shiftDay(today, -6), today)}>Last 7 days</button>
        <button type="button" style={chip(range.from === today.slice(0, 7) + '-01' && range.to === today)}
          onClick={() => setQuick(today.slice(0, 7) + '-01', today)}>This month</button>
      </div>
      <label className="field" style={{ margin: 0 }}>
        <span>From</span>
        <input type="date" value={draft.from} max={draft.to || undefined} onChange={e => { setRangeError(''); setDraft(d => ({ ...d, from: e.target.value })); }} />
      </label>
      <label className="field" style={{ margin: 0 }}>
        <span>To</span>
        <input type="date" value={draft.to} min={draft.from || undefined} max={today} onChange={e => { setRangeError(''); setDraft(d => ({ ...d, to: e.target.value })); }} />
      </label>
      <button type="button" className="primary-btn" onClick={applyDraft}>Show punches</button>
      <span style={{ fontSize: 12, color: '#64748b' }}>
        Showing punches for <b>{rangeText}</b>{includesToday ? ' · updates every 10 seconds' : ''}
        {truncated ? ' · only the newest 1,000 are listed, use Export report for everything' : ''}
      </span>
      {rangeError && <span style={{ fontSize: 12, color: '#b91c1c', width: '100%' }}>{rangeError}</span>}
      {feedError && <span style={{ fontSize: 12, color: '#b91c1c', width: '100%' }}>Could not load punches: {feedError}</span>}
    </section>
    <div className="biometric-layout">
      <section className="panel scanner-panel">
        <div className="panel-header">
          <div>
            <h2>{deviceInfo.label}</h2>
          </div>
          <span className={'status-pill ' + (online ? 'online' : 'offline')}>
            {deviceInfo.statusText}
          </span>
        </div>
        <div className={loading ? 'fingerprint scanning' : 'fingerprint'}>
          <span>◎</span>
          <i />
          <i />
          <i />
        </div>
        {latest ? (
          <div className="recognized-card">
            <div className={'activity-avatar ' + latest.tone} style={{ overflow: 'hidden', padding: 0 }}>
              {latest.photoUrl ? <img src={latest.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : latest.initials}
            </div>
            <div>
              <small>LAST PERSON RECOGNIZED</small>
              <strong>{latest.name}</strong>
              <span>
                {latest.code ? latest.code + ' · ' : ''}{latest.mode === 'IN' ? 'Check-in' : 'Check-out'}
              </span>
            </div>
            <b>{latest.time}</b>
          </div>
        ) : (
          <div className="scan-message">
            <strong>{loading ? 'Loading machine records…' : 'Waiting for attendance'}</strong>
            <p>New fingerprint records will appear automatically.</p>
          </div>
        )}
        <button
          type="button"
          className="primary-btn scan-button"
          onClick={refreshNow}
          disabled={syncing}
        >
          {syncing ? 'Reading machine…' : 'Refresh live attendance'}
        </button>
        <p className="machine-note">
          {deviceInfo.detail}
        </p>
      </section>
      <section className="panel punch-feed">
        <div className="panel-header">
          <div>
            <h2>Live punch feed</h2>
            <p>Newest machine records appear automatically</p>
          </div>
          <span className="ui-badge good">Live</span>
        </div>
        <div className="punch-list">
          {punches.length ? (
            punches.map(p => (
              <div className="punch-row" key={p.id}>
                <span className={'activity-avatar ' + p.tone} style={{ overflow: 'hidden', padding: 0 }}>
                  {p.photoUrl ? <img src={p.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : p.initials}
                </span>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <strong>{p.name}</strong>
                    {p.company && <CompanyBadge name={p.company} fontSize="9px"  />}
                  </div>
                  {p.code && <small>ID: {p.code}</small>}
                </div>
                <span className={'punch-mode ' + p.mode.toLowerCase()}>{p.mode}</span>
                <div className="punch-time">
                  <strong>{p.time}</strong>
                  <small>{p.status}</small>
                </div>
              </div>
            ))
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: '40px 20px',
                color: '#64748b',
              }}
            >
              <div
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '50%',
                  background: '#f1f5f9',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '20px',
                  marginBottom: '12px',
                }}
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
              </div>
              <strong style={{ fontSize: '13.5px', color: '#334155' }}>
                {isTodayOnly ? 'No attendance synced today' : `No punches for ${rangeText}`}
              </strong>
              <p style={{ margin: '6px 0 0', fontSize: '12px', maxWidth: '260px', lineHeight: 1.5 }}>
                {includesToday
                  ? 'Once someone checks in on the biometric device, it will appear here automatically. No refresh needed.'
                  : 'Pick other dates above, or check the Biometric Devices page if a machine was offline.'}
              </p>
            </div>
          )}
        </div>
      </section>
      <section className="biometric-stats">
        <Summary label={isTodayOnly ? 'People recognized today' : 'People recognized'} value={String(stats.recognized)} />
        <Summary label="First punch" value={formatStatTime(stats.firstPunch)} />
        <Summary
          label="Last machine sync"
          value={formatStatTime(stats.lastPunch)}
          good={online}
        />
        <Summary label="Unmatched scans" value={String(stats.unmatched)} />
      </section>
    </div>
    </>
  );
}

export function Attendance({
  flash,
  selectedCompany,
  deviceId = '',
  hasBiometric = true,
}: {
  flash: (s: string) => void;
  selectedCompany?: string;
  /** Top-bar device filter ('' = all devices). Filtered on the server. */
  deviceId?: string;
  hasBiometric?: boolean;
}) {
  const [tab, setTab] = useState<'Live punches' | 'Inspector' | 'Company'>(hasBiometric ? 'Live punches' : 'Inspector');
  const [selectedInspectorCode] = useState<string>('');

  useEffect(() => {
    if (!hasBiometric && tab === 'Live punches') setTab('Inspector');
  }, [hasBiometric, tab]);

  // ---------------------------------------------------------------- Export report (choose dates)
  const karachiToday = () =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [exportOpen, setExportOpen] = useState(false);
  const [empExportOpen, setEmpExportOpen] = useState(false);
  const [exportFrom, setExportFrom] = useState(() => `${karachiToday().slice(0, 4)}-01-01`);
  const [exportTo, setExportTo] = useState(() => karachiToday());
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const openExport = () => {
    setExportError('');
    setExportTo(karachiToday());
    setExportOpen(true);
  };

  const quickRange = (kind: 'year' | 'month' | 'today') => {
    const today = karachiToday();
    setExportError('');
    setExportTo(today);
    setExportFrom(kind === 'year' ? `${today.slice(0, 4)}-01-01` : kind === 'month' ? `${today.slice(0, 7)}-01` : today);
  };

  const esc = (v: unknown) =>
    String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const handleExportReport = async () => {
    setExportError('');
    if (!exportFrom || !exportTo) { setExportError('Choose both dates.'); return; }
    if (exportFrom > exportTo) { setExportError('The From date must be on or before the To date.'); return; }
    setExporting(true);
    try {
      const q = new URLSearchParams({ from: exportFrom, to: exportTo });
      if (selectedCompany && selectedCompany !== 'All Companies') q.set('company', selectedCompany);
      if (deviceId) q.set('deviceId', deviceId);
      const res = await fetch(`/api/biometric/punch/export?${q.toString()}`, { cache: 'no-store', credentials: 'same-origin' });
      const data = (await res.json().catch(() => ({}))) as { punches?: any[]; truncated?: boolean; error?: string };
      if (!res.ok) {
        setExportError(
          res.status === 401 ? 'Your session has expired. Please log out and log in again.'
            : res.status === 403 ? 'Only HR administrators can export attendance.'
              : data.error || `Export failed (HTTP ${res.status}).`,
        );
        return;
      }
      const rows = data.punches || [];
      const idMap = new Map<string, string>();
      try {
        const er = await fetch('/api/employees', { cache: 'no-store' });
        const ed = (await er.json()) as { employees?: { biometric_code?: string | null; staffId?: string }[] };
        (ed.employees || []).forEach(e => { if (e.biometric_code) idMap.set(String(e.biometric_code), e.staffId || ''); });
      } catch { /* IDs left blank */ }
      if (rows.length === 0) {
        setExportError(`No punches found between ${exportFrom} and ${exportTo}.`);
        return;
      }

      const headers = ['Employee ID', 'Full Name', 'Company', 'Punch Type', 'Date', 'Time', 'Device', 'Recognition Status'];

      const rowsHtml = rows
        .map((p, i) => {
          const bg = i % 2 === 0 ? '#F3F1F8' : '#FFFFFF';
          const typeColor = p.punch_type === 'IN' ? '#15803D' : '#B91C1C';
          const when = new Date(p.punched_at);
          const date = when.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' });
          const time = when.toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour12: true });
          const cell = 'border:1px solid #E5E7EB;padding:6px 10px;';
          return `<tr style="background:${bg}">
            <td style="${cell}">${esc(p.full_name ? idMap.get(String(p.biometric_code)) || '' : '')}</td>
            <td style="${cell}">${esc(p.full_name || 'Unmatched scan')}</td>
            <td style="${cell}">${esc(p.company_name || '')}</td>
            <td style="${cell}color:${typeColor};font-weight:bold;">${esc(p.punch_type)}</td>
            <td style="${cell}mso-number-format:'\\@';">${esc(date)}</td>
            <td style="${cell}">${esc(time)}</td>
            <td style="${cell}">${esc(p.device_name || '')}</td>
            <td style="${cell}">${p.full_name ? 'Recognized' : 'Needs HR review'}</td>
          </tr>`;
        })
        .join('');

      const headerHtml = headers
        .map(h => `<th style="background:#382665;color:#FFFFFF;font-weight:bold;padding:8px 10px;border:1px solid #382665;text-align:left;">${h}</th>`)
        .join('');

      const title = `Attendance report: ${esc(selectedCompany || 'All Companies')}, ${esc(exportFrom)} to ${esc(exportTo)} (${rows.length} punches)`;

      const html = `
        <html xmlns:x="urn:schemas-microsoft-com:office:excel">
        <head>
          <!--[if gte mso 9]>
          <xml>
            <x:ExcelWorkbook>
              <x:ExcelWorksheets>
                <x:ExcelWorksheet>
                  <x:Name>Attendance</x:Name>
                  <x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions>
                </x:ExcelWorksheet>
              </x:ExcelWorksheets>
            </x:ExcelWorkbook>
          </xml>
          <![endif]-->
          <meta charset="UTF-8">
        </head>
        <body>
          <table style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:12px;">
            <thead>
              <tr><td colspan="${headers.length}" style="font-size:14px;font-weight:bold;padding:6px 2px;">${title}</td></tr>
              <tr>${headerHtml}</tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </body>
        </html>`;

      const blob = new Blob(['\ufeff' + html], { type: 'application/vnd.ms-excel' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const companyLabel = (selectedCompany || 'All_Companies').replace(/\s+/g, '_');
      link.href = url;
      link.download = `Attendance_Report_${companyLabel}_${exportFrom}_to_${exportTo}.xls`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setExportOpen(false);
      flash(
        `Exported ${rows.length} punch record${rows.length === 1 ? '' : 's'} (${exportFrom} to ${exportTo}).` +
          (data.truncated ? ' The range was very large, so only the first 100,000 were included. Choose a shorter range.' : ''),
      );
    } catch {
      setExportError('Could not export. Check your internet connection and try again.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="TIME & ATTENDANCE"
        title="Attendance"
        desc={
          hasBiometric
            ? 'Fingerprint and Face ID recognition automatically records check-in, check-out and working time.'
            : `Manual check-in / check-out${selectedCompany && selectedCompany !== 'All Companies' ? ` for ${selectedCompany}` : ''}. Use Fix in Employee Inspector to mark present or set check-in / check-out times.`
        }
      >
        {hasBiometric && (
          <button
            type="button"
            className="secondary-btn"
            onClick={openExport}
          >
            Export report
          </button>
        )}
        <button
          type="button"
          className="primary-btn"
          onClick={() => setEmpExportOpen(true)}
          style={hasBiometric ? { marginLeft: 8 } : undefined}
        >
          Employee attendance
        </button>
      </PageHeader>
      {empExportOpen && (
        <EmployeeAttendanceExport flash={flash} selectedCompany={selectedCompany} deviceId={deviceId} onClose={() => setEmpExportOpen(false)} />
      )}
      {exportOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Export attendance report"
          onClick={e => { if (e.target === e.currentTarget && !exporting) setExportOpen(false); }}>
          <div className="modal" style={{ width: 'min(460px, 100%)' }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#64748b', letterSpacing: '.06em' }}>EXPORT REPORT</p>
                <h2>Which dates do you want?</h2>
                <p style={{ margin: '5px 0 0', fontSize: 12, color: '#64748b' }}>
                  Company: <b>{selectedCompany || 'All Companies'}</b>{deviceId ? <> · <b>one device only</b> (top-bar filter)</> : null}. Both dates are included.
                </p>
              </div>
              <button type="button" className="modal-close-btn" aria-label="Close" disabled={exporting} onClick={() => setExportOpen(false)}>×</button>
            </div>
            <div className="modal-body">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                <button type="button" className="secondary-btn" disabled={exporting} onClick={() => quickRange('year')}>This year</button>
                <button type="button" className="secondary-btn" disabled={exporting} onClick={() => quickRange('month')}>This month</button>
                <button type="button" className="secondary-btn" disabled={exporting} onClick={() => quickRange('today')}>Today</button>
              </div>
              <div className="form-grid">
                <label className="field">
                  <span>From</span>
                  <input type="date" value={exportFrom} max={exportTo || undefined} disabled={exporting}
                    onChange={e => { setExportError(''); setExportFrom(e.target.value); }} />
                </label>
                <label className="field">
                  <span>To</span>
                  <input type="date" value={exportTo} min={exportFrom || undefined} max={karachiToday()} disabled={exporting}
                    onChange={e => { setExportError(''); setExportTo(e.target.value); }} />
                </label>
              </div>
              {exportError && (
                <p style={{ margin: '14px 0 0', fontSize: 12, color: '#b91c1c', background: '#fff1f0', border: '1px solid #f4ceca', borderRadius: 8, padding: '9px 12px' }}>
                  {exportError}
                </p>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" disabled={exporting} onClick={() => setExportOpen(false)}>Cancel</button>
              <button type="button" className="primary-btn" disabled={exporting} onClick={handleExportReport}>
                {exporting ? 'Preparing file…' : 'Download Excel'}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="panel" style={{ overflow: 'hidden', marginBottom: 16 }}>
        <Tabs
          tabs={[
            ...(hasBiometric ? [{ key: 'Live punches' as const, label: 'Live biometric feed' }] : []),
            { key: 'Inspector' as const, label: 'Employee Inspector' },
            { key: 'Company' as const, label: 'Company Attendance' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>
      {tab === 'Company' ? (
        <CompanyAttendanceGrid flash={flash} selectedCompany={selectedCompany} deviceId={deviceId} />
      ) : tab === 'Inspector' || !hasBiometric ? (
        <AttendanceInspector preselectedCode={selectedInspectorCode} flash={flash} selectedCompany={selectedCompany} deviceId={deviceId} />
      ) : (
        <LivePunchFeed flash={flash} selectedCompany={selectedCompany} deviceId={deviceId} />
      )}
    </>
  );
}
