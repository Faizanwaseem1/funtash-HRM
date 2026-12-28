'use client';

import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { PageHeader, Summary } from '@/app/components/common/UI';
import { useCompanies } from '@/app/hooks/useCompanies';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { Icon, useConfirm } from '@/app/components/common/ui-kit';

/*  types */

type DeviceReport = {
  at?: number;
  kind?: 'sync' | 'test';
  ok?: boolean;
  reachable?: boolean;
  error?: string | null;
  usersOnDevice?: number | null;
  logsOnDevice?: number | null;
  imported?: number | null;
  duplicates?: number | null;
};

type Device = {
  id: number;
  companyId: number;
  companyName: string;
  name: string;
  brand: string;
  model: string;
  adapterType?: string;
  host: string;
  port: number;
  location: string;
  status: string;
  isEnabled: boolean;
  serialNumber: string;
  hasCommKey: boolean;
  codePrefix: string;
  importFrom: number | null;
  syncIntervalSeconds: number;
  lastCommunicationAt: number | null;
  lastSyncedAt: number | null;
  lastErrorCode: string | null;
  syncRequestedAt: number | null;
  testRequestedAt: number | null;
  lastReport: DeviceReport | null;
  punchCount: number;
  lastPunchAt: number | null;
};

type Draft = {
  id?: number;
  name: string;
  companyId: string;
  location: string;
  host: string;
  port: string;
  commKey: string;
  importFrom: string;
  separateStaff: boolean;
  codePrefix: string;
  syncIntervalSeconds: string;
  model: string;
  adapterType: 'zkteco' | 'hfsecurity';
};

/* helpers */

const AGENT_ONLINE_MS = 150_000;

function todayPk() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
}

function dateInputPk(ms: number | null) {
  return ms ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date(ms)) : '';
}

function formatPk(ms: number | null) {
  return ms
    ? new Date(ms).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' })
    : 'Never';
}

function ago(ms: number | null, now: number) {
  if (!ms) return 'never';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

async function readJson<T>(res: Response): Promise<T & { error?: string; fields?: Record<string, string> }> {
  try {
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T & { error?: string; fields?: Record<string, string> };
  } catch {
    return { error: `Server returned an invalid response (HTTP ${res.status}).` } as T & { error?: string };
  }
}

const emptyDraft = (companyId = ''): Draft => ({
  name: '',
  companyId,
  location: '',
  host: '',
  port: '4370',
  commKey: '0',
  importFrom: todayPk(),
  separateStaff: true,
  codePrefix: '',
  syncIntervalSeconds: '60',
  model: 'ZKTeco',
  adapterType: 'zkteco',
});

function draftFrom(d: Device): Draft {
  const adapterType = d.adapterType === 'hfsecurity' ? 'hfsecurity' : 'zkteco';
  return {
    id: d.id,
    name: d.name,
    companyId: String(d.companyId),
    location: d.location === 'Not specified' ? '' : d.location,
    host: d.host,
    port: String(d.port || (adapterType === 'hfsecurity' ? 8090 : 4370)),
    commKey: '',
    importFrom: dateInputPk(d.importFrom),
    separateStaff: Boolean(d.codePrefix),
    codePrefix: d.codePrefix,
    syncIntervalSeconds: String(d.syncIntervalSeconds || 60),
    model: d.model || (adapterType === 'hfsecurity' ? 'HF-FP07' : 'ZKTeco'),
    adapterType,
  };
}

type Status = { label: string; tone: 'online' | 'offline' | 'pending' | 'muted'; hint?: string };

function deviceStatus(d: Device, agentOnline: boolean): Status {
  if (!d.isEnabled) return { label: 'Disconnected', tone: 'muted', hint: 'Not syncing. History is kept.' };
  if (d.adapterType === 'hfsecurity') {
    if (d.status === 'online') return { label: 'Online (HTTP Push)', tone: 'online' };
    return {
      label: 'Waiting for device push',
      tone: 'pending',
      hint: 'Copy the Push URLs below into the machine’s Communication Settings and tap Save.',
    };
  }
  const busy = d.testRequestedAt != null || d.syncRequestedAt != null;
  if (busy && !agentOnline) {
    return { label: 'Waiting for connector', tone: 'pending', hint: 'Start the office connector so it can reach this device.' };
  }
  if (busy) return { label: d.syncRequestedAt ? 'Syncing…' : 'Checking…', tone: 'pending' };
  if (d.status === 'online') return { label: 'Online', tone: 'online' };
  if (d.status === 'offline') return { label: "Can't reach device", tone: 'offline', hint: d.lastReport?.error || undefined };
  return { label: 'Not checked yet', tone: 'pending' };
}

function pushUrlsFor(deviceId: number) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return {
    recordUrl: `${origin}/api/biometric/hfsecurity?deviceId=${deviceId}&type=record`,
    heartbeatUrl: `${origin}/api/biometric/hfsecurity?deviceId=${deviceId}&type=heartbeat`,
  };
}

/* ------------------------------------------------------------------ small inputs */

function TextField({
  label, value, onChange, error, placeholder, help, type = 'text', inputMode,
}: {
  label: string; value: string; onChange: (v: string) => void; error?: string; placeholder?: string;
  help?: string; type?: string; inputMode?: 'numeric' | 'decimal';
}) {
  return (
    <label className={`field ${error ? 'has-error' : ''}`}>
      <span>{label}</span>
      <input type={type} value={value} placeholder={placeholder} inputMode={inputMode} autoComplete="off"
        onChange={e => onChange(e.target.value)} />
      {error ? <small>{error}</small> : help ? <small style={{ color: '#8592a4' }}>{help}</small> : null}
    </label>
  );
}

/* ------------------------------------------------------------------ page */

export function BiometricDevices({ flash, deviceId = '' }: { flash: (s: string) => void; deviceId?: string }) {
  const { companies } = useCompanies();
  const [devices, setDevices] = useState<Device[]>([]);
  const [agentLastSeen, setAgentLastSeen] = useState<number | null>(null);
  const [serverOffset, setServerOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [removing, setRemoving] = useState<{ device: Device; punches: number; attendanceRows: number; employeesOnlyHere: number } | null>(null);
  const [alsoEmployees, setAlsoEmployees] = useState(true);
  const [confirmName, setConfirmName] = useState('');
  const [showHelp, setShowHelp] = useState(false);
  const loadingRef = useRef(false);
  const [orphansVersion, setOrphansVersion] = useState(0);
  const [confirm, confirmNode] = useConfirm();

  const load = useCallback(async (quiet = false) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    if (!quiet) setLoading(true);
    try {
      const res = await fetch('/api/biometric/devices', { cache: 'no-store' });
      const data = await readJson<{ devices?: Device[]; agent?: { lastSeenAt: number | null; serverTime: number } }>(res);
      if (!res.ok) {
        throw new Error(
          res.status === 401 ? 'Your session has expired. Please log in again.'
            : res.status === 403 ? 'Only HR administrators can manage biometric devices.'
              : data.error || `Could not load devices (HTTP ${res.status}).`,
        );
      }
      setDevices(data.devices ?? []);
      setAgentLastSeen(data.agent?.lastSeenAt ?? null);
      if (data.agent?.serverTime) setServerOffset(data.agent.serverTime - Date.now());
      setLoadError('');
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Refresh fast while a test/sync is waiting for the connector, slowly otherwise.
  const waiting = devices.some(d => d.isEnabled && (d.testRequestedAt != null || d.syncRequestedAt != null));
  useEffect(() => {
    const timer = window.setInterval(() => load(true), waiting ? 3000 : 30000);
    return () => window.clearInterval(timer);
  }, [load, waiting]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const serverNow = now + serverOffset;
  const agentOnline = agentLastSeen != null && serverNow - agentLastSeen < AGENT_ONLINE_MS;
  // Top-bar device filter: show only the chosen device (the server already limits the list to the admin's company).
  const filteredDevice = deviceId ? devices.find(d => String(d.id) === deviceId) ?? null : null;
  const shown = filteredDevice ? [filteredDevice] : devices;
  const active = shown.filter(d => d.isEnabled);
  const disconnected = shown.filter(d => !d.isEnabled);
  const online = active.filter(d => d.status === 'online').length;
  const totalPunches = shown.reduce((n, d) => n + (d.punchCount || 0), 0);
  // "Sync all devices" is an action, not a view: it always covers every active device, whatever the filter shows.
  const allActive = devices.filter(d => d.isEnabled);
  const lastSync = active.reduce<number | null>((m, d) => (d.lastSyncedAt && (!m || d.lastSyncedAt > m) ? d.lastSyncedAt : m), null);

  /* ---------- actions ---------- */

  const openAdd = () => {
    setDraft(emptyDraft(companies.length === 1 ? String(companies[0].id) : ''));
    setErrors({});
    setFormError('');
    setAdvanced(false);
    setFormOpen(true);
  };

  const openEdit = (d: Device) => {
    setDraft(draftFrom(d));
    setErrors({});
    setFormError('');
    setAdvanced(false);
    setFormOpen(true);
  };

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(c => ({ ...c, [key]: value }));

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy('save');
    setErrors({});
    setFormError('');
    const body = {
      name: draft.name.trim(),
      companyId: Number(draft.companyId) || 0,
      location: draft.location.trim(),
      host: draft.host.trim(),
      port: Number(draft.port) || 0,
      ...(draft.commKey.trim() !== '' ? { commKey: Number(draft.commKey) } : {}),
      importFrom: draft.importFrom || null,
      separateStaff: draft.separateStaff,
      codePrefix: draft.separateStaff ? draft.codePrefix.trim() : '',
      syncIntervalSeconds: Number(draft.syncIntervalSeconds) || 60,
      model: draft.model.trim() || (draft.adapterType === 'hfsecurity' ? 'HF-FP07' : 'ZKTeco'),
      brand: draft.adapterType === 'hfsecurity' ? 'HFSecurity' : 'ZKTeco',
      adapterType: draft.adapterType,
    };
    try {
      const res = await apiFetch(draft.id ? `/api/biometric/devices/${draft.id}` : '/api/biometric/devices', {
        method: draft.id ? 'PATCH' : 'POST',
        body: JSON.stringify(body),
      });
      const data = await readJson<{ device?: Device }>(res);
      if (!res.ok) {
        if (data.fields) setErrors(data.fields);
        throw new Error(data.error || 'The device could not be saved.');
      }
      setFormOpen(false);
      flash(draft.id ? `"${body.name}" updated` : `"${body.name}" added — checking the connection now`);
      await load(true);
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const queue = async (d: Device, action: 'sync' | 'test') => {
    setBusy(action + d.id);
    try {
      const res = await apiFetch(`/api/biometric/devices/${d.id}/request`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const data = await readJson<{ queued?: boolean }>(res);
      if (!res.ok) throw new Error(data.error || 'Request failed');
      flash(
        agentOnline
          ? action === 'sync' ? `Syncing "${d.name}"…` : `Checking "${d.name}"…`
          : 'Request saved. It will run as soon as the office connector is started.',
      );
      await load(true);
    } catch (e) {
      flash((e as Error).message);
      await load(true);
    } finally {
      setBusy('');
    }
  };

  const syncAll = async () => {
    if (!allActive.length) { flash('No active devices to sync.'); return; }
    for (const d of allActive) await queue(d, 'sync');
  };

  const reEnable = async (d: Device) => {
    setBusy('enable' + d.id);
    try {
      const res = await apiFetch(`/api/biometric/devices/${d.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled: true }),
      });
      const data = await readJson<{ device?: Device }>(res);
      if (!res.ok) throw new Error(data.error || 'Could not re-enable the device.');
      flash(`"${d.name}" re-enabled — checking the connection`);
      await load(true);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const startRemove = async (d: Device) => {
    if (!(await confirm({ title: `Remove "${d.name}"?`, message: 'You can choose to keep or delete its attendance history next.', confirmLabel: 'Continue', danger: true }))) return;
    setBusy('remove' + d.id);
    try {
      const res = await apiFetch(`/api/biometric/devices/${d.id}`, { method: 'DELETE' });
      const data = await readJson<{ action?: string; needsChoice?: boolean; punches?: number; attendanceRows?: number; employeesOnlyHere?: number }>(res);
      if (res.status === 404) { flash('This device was already removed.'); await load(true); return; }
      if (res.status === 409 && data.needsChoice) {
        setConfirmName('');
        setAlsoEmployees(true);
        setRemoving({ device: d, punches: data.punches ?? 0, attendanceRows: data.attendanceRows ?? 0, employeesOnlyHere: data.employeesOnlyHere ?? 0 });
        return;
      }
      if (!res.ok) throw new Error(data.error || 'The device could not be removed.');
      flash(`"${d.name}" removed`);
      await load(true);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const finishRemove = async (mode: 'disconnect' | 'wipe') => {
    if (!removing) return;
    const d = removing.device;
    setBusy('remove' + d.id);
    try {
      const extra = mode === 'wipe' && alsoEmployees ? '&deleteEmployees=1' : '';
      const res = await apiFetch(`/api/biometric/devices/${d.id}?mode=${mode}${extra}`, { method: 'DELETE' });
      const data = await readJson<{ action?: string; deletedPunches?: number; deletedAttendance?: number; deletedEmployees?: number }>(res);
      if (res.status === 404) { flash('This device was already removed.'); setRemoving(null); await load(true); return; }
      if (!res.ok) throw new Error(data.error || 'The device could not be removed.');
      flash(
        data.action === 'wiped'
          ? `"${d.name}" deleted: ${data.deletedPunches ?? 0} punches, ${data.deletedAttendance ?? 0} attendance days, ${data.deletedEmployees ?? 0} employees`
          : `"${d.name}" disconnected. Its attendance history is kept.`,
      );
      setRemoving(null);
      await load(true);
      setOrphansVersion(v => v + 1);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  /* ---------- render ---------- */

  const card = (d: Device) => {
    const st = deviceStatus(d, agentOnline);
    const r = d.lastReport;
    const pillClass = st.tone === 'online' ? 'online' : st.tone === 'offline' ? 'offline' : 'pending';
    return (
      <article className={`panel device-card${d.isEnabled ? '' : ' disabled'}`} key={d.id}>
        <div className="device-top">
          <span className="device-icon"><Icon name="device" size={16} /></span>
          <span className={`status-pill ${pillClass}`}>● {st.label}</span>
        </div>
        <h3>{d.name}</h3>
        <p>{[d.companyName, d.location && d.location !== 'Not specified' ? d.location : ''].filter(Boolean).join(' · ')}</p>
        {st.hint && (
          <div className={`connection-result ${st.tone === 'offline' ? 'error' : 'success'}`} style={{ marginTop: 10 }}>
            <span style={{ marginTop: 0 }}>{st.hint}</span>
          </div>
        )}
        <dl>
          <div><dt>IP address</dt><dd>{d.host}:{d.port}</dd></div>
          <div><dt>Users on device</dt><dd>{r?.usersOnDevice ?? '—'}</dd></div>
          <div><dt>Punches in HRM</dt><dd>{d.punchCount.toLocaleString()}</dd></div>
          <div><dt>Last punch</dt><dd>{formatPk(d.lastPunchAt)}</dd></div>
          <div><dt>Last sync</dt><dd>{d.lastSyncedAt ? ago(d.lastSyncedAt, serverNow) : 'Never'}</dd></div>
          {r?.kind === 'sync' && r.ok && (
            <div><dt>Last sync result</dt><dd>{r.imported ?? 0} new</dd></div>
          )}
          {d.codePrefix && <div><dt>Employee codes</dt><dd>{d.codePrefix}…</dd></div>}
        </dl>
        {d.adapterType === 'hfsecurity' && (() => {
          const urls = pushUrlsFor(d.id);
          const copyUrl = (label: string, val: string) => {
            void navigator.clipboard?.writeText(val);
            flash(`${label} copied`);
          };
          return (
            <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'grid', gap: 6 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#334155' }}>Auto-generated Push URLs (paste in device)</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="secondary-btn btn-sm" onClick={() => copyUrl('Upload Records URL', urls.recordUrl)}>
                  Copy Upload URL
                </button>
                <button type="button" className="secondary-btn btn-sm" onClick={() => copyUrl('Heartbeat URL', urls.heartbeatUrl)}>
                  Copy Heartbeat URL
                </button>
              </div>
            </div>
          );
        })()}
        {d.isEnabled ? (
          <div className="device-actions">
            <button type="button" className="secondary-btn" onClick={() => openEdit(d)}>Edit</button>
            {d.adapterType !== 'hfsecurity' && (
              <>
                <button type="button" className="secondary-btn" disabled={busy === 'test' + d.id || d.testRequestedAt != null}
                  onClick={() => queue(d, 'test')}>
                  {d.testRequestedAt != null ? 'Checking…' : 'Test connection'}
                </button>
                <button type="button" className="primary-btn" disabled={busy === 'sync' + d.id || d.syncRequestedAt != null}
                  onClick={() => queue(d, 'sync')}>
                  {d.syncRequestedAt != null ? 'Syncing…' : 'Sync now'}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="device-actions">
            <button type="button" className="primary-btn" disabled={busy === 'enable' + d.id} onClick={() => reEnable(d)}>
              Re-enable device
            </button>
          </div>
        )}
        <div className="device-links">
          <span style={{ fontSize: 10, color: '#8a97a8' }}>#{d.id}{d.serialNumber ? ` · S/N ${d.serialNumber}` : ''}</span>
          <button type="button" className="danger-btn btn-sm" disabled={busy === 'remove' + d.id} onClick={() => startRemove(d)}>
            {d.isEnabled ? 'Remove' : 'Delete'}
          </button>
        </div>
      </article>
    );
  };

  return (
    <>
      <PageHeader
        eyebrow="HARDWARE & TERMINALS"
        title="Biometric Devices"
        desc="Add, test, sync and remove fingerprint / face machines. No technical setup needed after the office connector is running."
      >
        <button type="button" className="secondary-btn" onClick={() => setShowHelp(v => !v)}>
          {showHelp ? 'Hide help' : '? How it works'}
        </button>
        <button type="button" className="secondary-btn" onClick={syncAll} disabled={!allActive.length}>
          <Icon name="refresh" /> Sync all devices
        </button>
        <button type="button" className="primary-btn" onClick={openAdd}><Icon name="plus" /> Add device</button>
      </PageHeader>

      <div className={`device-alert ${agentOnline ? '' : 'error'}`}
        style={agentOnline ? { background: '#eaf8f1', border: '1px solid #bfe6d2', color: '#227a53' } : undefined}>
        <strong>{agentOnline ? '● Office connector online' : '● Office connector offline'}</strong>
        <span>
          {agentOnline
            ? `Last seen ${ago(agentLastSeen, serverNow)}. Devices sync automatically.`
            : agentLastSeen
              ? `Last seen ${ago(agentLastSeen, serverNow)}. On the office PC, double-click "Start Attendance Connector" and keep the window open.`
              : 'Not started yet. On the office PC, double-click "Start Attendance Connector" and keep the window open.'}
        </span>
        <button type="button" onClick={() => load()}>Refresh</button>
      </div>

      {showHelp && (
        <section className="panel" style={{ padding: 18, marginBottom: 16, fontSize: 12, lineHeight: 1.7, color: '#4b5b70' }}>
          <strong style={{ fontSize: 13 }}>How to connect a biometric machine</strong>
          <ol style={{ margin: '8px 0 0 18px', padding: 0 }}>
            <li>On the machine open <b>Menu → Comm → Ethernet</b> and note the <b>IP address</b>.</li>
            <li>Plug the machine into the <b>same router or switch</b> as the office PC that runs the connector.</li>
            <li>Make sure the connector window is open on that PC (status above shows <b>online</b>).</li>
            <li>Click <b>＋ Add device</b>, type a name, choose the company and enter the IP address. Leave port 4370 and key 0 unless the machine was set differently.</li>
            <li>The card shows <b>Online</b> within a few seconds. Attendance then syncs automatically every minute.</li>
          </ol>
          <p style={{ margin: '10px 0 0' }}>
            <b>Remove</b> asks whether to keep the attendance history (recommended) or delete everything recorded by that machine.
          </p>
        </section>
      )}

      <div className="summary-strip">
        <Summary label="Active devices" value={String(active.length)} />
        <Summary label="Online" value={String(online)} good={online > 0} />
        <Summary label="Punches in HRM" value={totalPunches.toLocaleString()} />
        <Summary label="Last sync" value={lastSync ? ago(lastSync, serverNow) : '—'} />
      </div>

      {loadError && (
        <div className="device-alert error">
          <strong>Could not load devices</strong>
          <span>{loadError}</span>
          <button type="button" onClick={() => load()}>Retry</button>
        </div>
      )}

      {!loading && !loadError && !devices.length && (
        <section className="panel device-empty">
          <span><Icon name="device" size={26} /></span>
          <h2>No biometric device added yet</h2>
          <p>Add your fingerprint or face machine by entering its IP address. The office connector does the rest.</p>
          <button type="button" className="primary-btn" onClick={openAdd}><Icon name="plus" /> Add first device</button>
        </section>
      )}

      {filteredDevice && (
        <div className="device-alert" style={{ background: '#f3f1f8', border: '1px solid #d9d3ea', color: '#382665' }}>
          <strong>Showing one device: {filteredDevice.name}</strong>
          <span>
            {devices.length - 1} other device{devices.length - 1 === 1 ? ' is' : 's are'} hidden by the device filter in the top bar.
            &quot;Sync all devices&quot; still syncs every active device.
          </span>
        </div>
      )}

      {active.length > 0 && <div className="device-grid dynamic">{active.map(card)}</div>}

      {disconnected.length > 0 && (
        <>
          <h3 style={{ fontSize: 13, color: '#6b7a8d', margin: '24px 0 10px' }}>Disconnected devices (history kept)</h3>
          <div className="device-grid dynamic">{disconnected.map(card)}</div>
        </>
      )}

      {filteredDevice && <DevicePunchFeed deviceId={String(filteredDevice.id)} deviceName={filteredDevice.name} />}

      <LeftoverEmployees flash={flash} version={orphansVersion} />

      {formOpen && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal device-modal" onSubmit={save}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">BIOMETRIC DEVICE</p>
                <h2>{draft.id ? 'Edit device' : 'Add device'}</h2>
                <p>Find the IP address on the machine under Menu → Comm → Ethernet.</p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setFormOpen(false)}>×</button>
            </div>
            <div className="modal-body">
              <div className="device-form-section">
                <h3>Device</h3>
                <div className="form-grid">
                  <TextField label="Device name" value={draft.name} error={errors.name} placeholder="e.g. Main gate"
                    onChange={v => set('name', v)} />
                  <label className={`field ${errors.companyId ? 'has-error' : ''}`}>
                    <span>Company</span>
                    <select value={draft.companyId} onChange={e => set('companyId', e.target.value)}>
                      <option value="">Choose company…</option>
                      {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    {errors.companyId && <small>{errors.companyId}</small>}
                  </label>
                  <TextField label="Location (optional)" value={draft.location} placeholder="e.g. Ground floor entrance"
                    onChange={v => set('location', v)} />
                  <TextField label="Import attendance from" type="date" value={draft.importFrom} error={errors.importFrom}
                    help="Punches before this date are ignored."
                    onChange={v => set('importFrom', v)} />
                </div>
              </div>

              <div className="device-form-section">
                <h3>Network &amp; Connection Mode</h3>
                <div className="form-grid">
                  <label className="field wide">
                    <span>Machine Type</span>
                    <select
                      value={draft.adapterType}
                      onChange={e => {
                        const next = e.target.value === 'hfsecurity' ? 'hfsecurity' : 'zkteco';
                        setDraft(cur => ({
                          ...cur,
                          adapterType: next,
                          port: next === 'hfsecurity' && cur.port === '4370' ? '8090' : next === 'zkteco' && cur.port === '8090' ? '4370' : cur.port,
                          model: next === 'hfsecurity' && cur.model === 'ZKTeco' ? 'HF-FP07' : next === 'zkteco' && cur.model === 'HF-FP07' ? 'ZKTeco' : cur.model,
                        }));
                      }}
                    >
                      <option value="zkteco">ZKTeco / LAN Pull (Port 4370 · Office Connector)</option>
                      <option value="hfsecurity">HFSecurity / HeyStar / HTTP Push (Auto-generated URLs · No Connector)</option>
                    </select>
                  </label>
                  <TextField label="IP address" value={draft.host} error={errors.host} placeholder="e.g. 192.168.18.72"
                    inputMode="decimal" onChange={v => set('host', v)} />
                  <TextField label="Port" value={draft.port} error={errors.port} inputMode="numeric"
                    help={draft.adapterType === 'hfsecurity' ? 'Normally 8090.' : 'Normally 4370.'}
                    onChange={v => set('port', v.replace(/\D/g, ''))} />
                  {draft.adapterType === 'zkteco' && (
                    <TextField label="Communication key" value={draft.commKey} error={errors.commKey} inputMode="numeric"
                      placeholder={draft.id ? 'Leave empty to keep current' : '0'}
                      help="Normally 0 (Menu → Comm → Comm Key)." onChange={v => set('commKey', v.replace(/\D/g, ''))} />
                  )}
                  {draft.adapterType === 'hfsecurity' && (
                    <div className="field wide" style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, gap: 8 }}>
                      <strong style={{ fontSize: 12, color: '#0f172a' }}>
                        {draft.id ? 'Copy these URLs into your machine (Communication Settings → LAN / Cloud):' : 'After saving, 1-click Copy Push URLs will appear on the device card.'}
                      </strong>
                      {draft.id && (() => {
                        const urls = pushUrlsFor(draft.id);
                        return (
                          <div style={{ display: 'grid', gap: 6, fontSize: 11.5 }}>
                            <div><b>Upload Records URL:</b> <code style={{ wordBreak: 'break-all' }}>{urls.recordUrl}</code></div>
                            <div><b>Heartbeat URL:</b> <code style={{ wordBreak: 'break-all' }}>{urls.heartbeatUrl}</code></div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              </div>

              <div className="device-form-section">
                <h3>Employees on this machine</h3>
                <div style={{ padding: 15, display: 'grid', gap: 10, fontSize: 12, color: '#4b5b70' }}>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <input type="radio" checked={draft.separateStaff} onChange={() => set('separateStaff', true)} />
                    <span><b>Its own staff</b> (recommended) — people on this machine are different from other machines.
                      Their user IDs get a prefix so they never mix with another machine&apos;s IDs.</span>
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                    <input type="radio" checked={!draft.separateStaff} onChange={() => set('separateStaff', false)} />
                    <span><b>Same staff as another machine</b> — the same person has the same user ID on both machines
                      (e.g. two entrances of one office).</span>
                  </label>
                </div>
              </div>

              <button type="button" className="link-button" style={{ fontSize: 11, marginBottom: 10 }}
                onClick={() => setAdvanced(v => !v)}>
                {advanced ? '▾ Hide advanced settings' : '▸ Advanced settings'}
              </button>
              {advanced && (
                <div className="device-form-section">
                  <h3>Advanced</h3>
                  <div className="form-grid">
                    {draft.separateStaff && (
                      <TextField label="Employee code prefix" value={draft.codePrefix} error={errors.codePrefix}
                        placeholder={draft.id ? '' : 'Automatic (e.g. D3-)'}
                        help="Changing this after employees were created makes them appear as new employees."
                        onChange={v => set('codePrefix', v)} />
                    )}
                    <TextField label="Sync every (seconds)" value={draft.syncIntervalSeconds} inputMode="numeric"
                      help="Minimum 30." onChange={v => set('syncIntervalSeconds', v.replace(/\D/g, ''))} />
                    <TextField label="Model (optional)" value={draft.model} onChange={v => set('model', v)} />
                  </div>
                </div>
              )}

              {formError && (
                <div className="connection-result error"><strong>{formError}</strong></div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setFormOpen(false)}>Cancel</button>
              <button type="submit" className="primary-btn" disabled={busy === 'save'}>
                {busy === 'save' ? 'Saving…' : draft.id ? 'Save changes' : 'Add device'}
              </button>
            </div>
          </form>
        </div>
      )}

      {removing && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal" style={{ width: 'min(560px, 100%)' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">REMOVE DEVICE</p>
                <h2>{removing.device.name}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setRemoving(null)}>×</button>
            </div>
            <div className="modal-body" style={{ fontSize: 12, color: '#4b5b70', lineHeight: 1.6 }}>
              <p style={{ marginTop: 0 }}>
                This machine has <b>{removing.punches.toLocaleString()}</b> punches and{' '}
                <b>{removing.attendanceRows.toLocaleString()}</b> attendance days in HRM.
              </p>
              <div className="security-note" style={{ marginBottom: 14 }}>
                <strong>Disconnect (recommended)</strong>
                <span>Stops syncing this machine. All attendance and payroll history stays. You can re-enable it later.</span>
              </div>
              <div className="connection-result error" style={{ marginBottom: 8 }}>
                <strong>Delete everything</strong>
                <span>Permanently deletes this machine, its punches and the attendance days it recorded from HRM. This cannot be undone.
                  Nothing on the physical machine is erased.</span>
              </div>
              {removing.employeesOnlyHere > 0 && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', margin: '6px 0 12px' }}>
                  <input type="checkbox" checked={alsoEmployees} onChange={e => setAlsoEmployees(e.target.checked)} />
                  <span>Also delete the <b>{removing.employeesOnlyHere}</b> employee(s) who only used this machine, with their leaves,
                    payslips, documents and login accounts. Employees who also used another machine, and HR admins, are kept.</span>
                </label>
              )}
              <TextField label='To delete everything, type DELETE' value={confirmName} placeholder="DELETE"
                onChange={setConfirmName} />
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setRemoving(null)}>Cancel</button>
              <button type="button" className="danger-btn"
                disabled={confirmName.trim().toUpperCase() !== 'DELETE' || busy.startsWith('remove')}
                onClick={() => finishRemove('wipe')}>
                Delete everything
              </button>
              <button type="button" className="primary-btn" onClick={() => finishRemove('disconnect')}>
                Disconnect, keep history
              </button>
            </div>
          </div>
        </div>
      )}
      {confirmNode}
    </>
  );
}

/* ------------------------------------------------------------------ leftover employees */

type Orphan = { id: number; employeeCode: string; name: string; biometricCode: string; companyName: string; createdAt: number | null };

/** Employees created from a biometric machine that no longer has any punches in HRM (e.g. a removed device). */
function LeftoverEmployees({ flash, version }: { flash: (s: string) => void; version: number }) {
  const [rows, setRows] = useState<Orphan[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirm, confirmNode] = useConfirm();

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/biometric/orphans', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { employees?: Orphan[] };
      setRows(data.employees ?? []);
      setSelected(new Set());
    } catch {
      // panel simply stays hidden
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  if (!rows.length) return null;

  const allSelected = selected.size === rows.length;
  const toggle = (id: number) =>
    setSelected(cur => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });

  const remove = async () => {
    if (!selected.size) return;
    if (!(await confirm({ title: `Delete ${selected.size} employee(s)?`, message: 'All their HRM records (attendance, leaves, payslips, documents, login) are deleted. This cannot be undone.', confirmLabel: 'Delete', danger: true }))) return;
    setBusy(true);
    try {
      const res = await apiFetch('/api/biometric/orphans', { method: 'POST', body: JSON.stringify({ ids: Array.from(selected) }) });
      const data = await readJson<{ deleted?: number; message?: string }>(res);
      if (!res.ok) throw new Error(data.error || `Delete failed (HTTP ${res.status})`);
      flash(data.message || `${data.deleted ?? 0} employee(s) deleted`);
      await load();
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel" style={{ padding: 18, marginTop: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <strong style={{ fontSize: 13 }}>Leftover employees from removed devices ({rows.length})</strong>
          <p style={{ fontSize: 11, color: '#7b899b', margin: '4px 0 0' }}>
            These employees were created by a biometric machine but have no punches left in HRM — usually because their device was deleted.
            HR admins are never listed here.
          </p>
        </div>
        <button type="button" className="secondary-btn" onClick={() => setOpen(v => !v)}>{open ? 'Hide' : 'Review'}</button>
      </div>
      {open && (
        <>
          <div className="responsive-table" style={{ marginTop: 12, maxHeight: 360, overflowY: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 32 }}>
                    <input type="checkbox" checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map(r => r.id)))} />
                  </th>
                  <th>Name</th>
                  <th>Employee code</th>
                  <th>Machine user ID</th>
                  <th>Company</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} onClick={() => toggle(r.id)} style={{ cursor: 'pointer' }}>
                    <td><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} onClick={e => e.stopPropagation()} /></td>
                    <td><strong>{r.name}</strong></td>
                    <td>{r.employeeCode}</td>
                    <td>{r.biometricCode}</td>
                    <td>{r.companyName}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
            <button type="button" className="danger-btn" disabled={!selected.size || busy} onClick={remove}>
              {busy ? 'Deleting…' : `Delete selected (${selected.size})`}
            </button>
          </div>
        </>
      )}
      {confirmNode}
    </section>
  );
}

/* ------------------------------------------------------------------ punch feed for the filtered device */

type FeedPunch = {
  id: number;
  biometric_code: string;
  punched_at: number;
  punch_type: 'IN' | 'OUT';
  full_name: string | null;
  employee_code: string | null;
};

/** Latest punches from ONE device (shown when a device is chosen in the top-bar filter). Filtered on the server. */
function DevicePunchFeed({ deviceId, deviceName }: { deviceId: string; deviceName: string }) {
  const [rows, setRows] = useState<FeedPunch[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/biometric/punch?deviceId=${encodeURIComponent(deviceId)}`, { cache: 'no-store' });
        const data = await readJson<{ punches?: FeedPunch[] }>(res);
        if (!res.ok) throw new Error(res.status === 401 ? 'Your session has expired. Please log in again.' : data.error || `HTTP ${res.status}`);
        if (active) {
          setRows((data.punches ?? []).slice(0, 25));
          setError('');
        }
      } catch (e) {
        if (active) setError((e as Error).message);
      } finally {
        if (active) setLoaded(true);
      }
    };
    setLoaded(false);
    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [deviceId]);

  return (
    <section className="panel" style={{ padding: 18, marginTop: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <strong style={{ fontSize: 13 }}>Latest punches on {deviceName}</strong>
          <p style={{ fontSize: 11, color: '#7b899b', margin: '4px 0 0' }}>Newest first · refreshes every 15 seconds</p>
        </div>
        <span className="live-indicator">● LIVE</span>
      </div>
      {error ? (
        <div className="connection-result error" style={{ marginTop: 12 }}><span style={{ marginTop: 0 }}>{error}</span></div>
      ) : !loaded ? (
        <p style={{ fontSize: 12, color: '#64748b', margin: '12px 0 0' }}>Loading…</p>
      ) : !rows.length ? (
        <p style={{ fontSize: 12, color: '#64748b', margin: '12px 0 0' }}>No punches from this device yet.</p>
      ) : (
        <div className="responsive-table" style={{ marginTop: 12, maxHeight: 360, overflowY: 'auto' }}>
          <table>
            <thead>
              <tr><th>Employee</th><th>Code</th><th>Type</th><th>Time</th></tr>
            </thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id}>
                  <td><strong>{p.full_name || 'Unmatched scan'}</strong></td>
                  <td>{p.employee_code || p.biometric_code}</td>
                  <td><span className={'punch-mode ' + p.punch_type.toLowerCase()}>{p.punch_type}</span></td>
                  <td>{formatPk(p.punched_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
