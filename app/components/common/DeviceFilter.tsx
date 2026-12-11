'use client';

/**
 * Biometric device filter — one dropdown in the top bar, shared by every admin page.
 *
 *  - useDeviceFilter(): holds the selected device id, remembered in localStorage so it
 *    survives page switches and browser refresh. '' = All devices.
 *  - <DeviceFilter />: the dropdown. Lists only devices the signed-in admin may see
 *    (the server already limits company admins to their own company) and, when a company
 *    is selected in the app, only that company's devices.
 *  - deviceQuery(id): '&deviceId=3' (or '') to append to API URLs.
 */
import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'hrm_device_filter';

export type DeviceOption = {
  id: number;
  name: string;
  companyName: string;
  codePrefix: string;
  isEnabled: boolean;
};

function readStored(): string {
  try {
    const v = localStorage.getItem(STORAGE_KEY) || '';
    return /^\d+$/.test(v) ? v : '';
  } catch {
    return '';
  }
}

function writeStored(v: string) {
  try {
    if (v) localStorage.setItem(STORAGE_KEY, v);
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // private window / storage blocked: the filter still works until refresh
  }
}

/** Selected device id ('' = All devices), persisted across navigation and refresh. */
export function useDeviceFilter() {
  const [deviceId, setDeviceIdState] = useState<string>('');

  useEffect(() => {
    setDeviceIdState(readStored());
  }, []);

  const setDeviceId = useCallback((v: string) => {
    const clean = /^\d+$/.test(v) ? v : '';
    writeStored(clean);
    setDeviceIdState(clean);
  }, []);

  return { deviceId, setDeviceId };
}

/** Query-string piece for API calls: deviceQuery('3') === 'deviceId=3', deviceQuery('') === ''. */
export function deviceQuery(deviceId?: string): string {
  return deviceId && /^\d+$/.test(deviceId) ? `deviceId=${deviceId}` : '';
}

/** Adds ?deviceId=X (or &deviceId=X) to a URL when a device is selected. */
export function withDevice(url: string, deviceId?: string): string {
  const q = deviceQuery(deviceId);
  if (!q) return url;
  return url + (url.includes('?') ? '&' : '?') + q;
}

export function DeviceFilter({
  deviceId,
  onChange,
  selectedCompany,
  disabled = false,
  disabledReason = 'Not used on this page',
}: {
  deviceId: string;
  onChange: (id: string) => void;
  selectedCompany?: string;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const [devices, setDevices] = useState<DeviceOption[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/biometric/devices', { cache: 'no-store' })
      .then(res => (res.ok ? (res.json() as Promise<{ devices?: DeviceOption[] }>) : { devices: [] }))
      .then(data => {
        if (active) setDevices(Array.isArray(data.devices) ? data.devices : []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const companyFilterOn = Boolean(selectedCompany && selectedCompany !== 'All Companies');
  const visible = devices.filter(d => !companyFilterOn || d.companyName === selectedCompany);

  // A saved device that is no longer visible (deleted, other company) falls back to "All devices".
  useEffect(() => {
    if (!loaded || !deviceId) return;
    if (!visible.some(d => String(d.id) === deviceId)) onChange('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, deviceId, selectedCompany, devices]);

  // Nothing to choose from: hide the dropdown completely.
  if (loaded && visible.length === 0) return null;

  const active = Boolean(deviceId) && !disabled;

  return (
    <label
      title={disabled ? disabledReason : 'Show only data from one biometric device'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 36,
        padding: '0 10px',
        borderRadius: 8,
        border: `1px solid ${active ? '#2563eb' : '#dfe5ec'}`,
        background: active ? '#eff6ff' : '#ffffff',
        opacity: disabled ? 0.5 : 1,
        flexShrink: 0,
      }}
    >
      <span aria-hidden="true" style={{ fontSize: 13, color: active ? '#1d4ed8' : '#64748b' }}>⌁</span>
      <select
        aria-label="Biometric device filter"
        value={disabled ? '' : deviceId}
        disabled={disabled || !loaded}
        onChange={e => onChange(e.target.value)}
        style={{
          border: 0,
          background: 'transparent',
          outline: 'none',
          fontSize: 12.5,
          fontWeight: 600,
          color: active ? '#1d4ed8' : '#0f172a',
          cursor: disabled ? 'not-allowed' : 'pointer',
          maxWidth: 200,
        }}
      >
        <option value="">All devices</option>
        {visible.map(d => (
          <option key={d.id} value={String(d.id)}>
            {d.name}
            {d.codePrefix ? ` (${d.codePrefix})` : ''}
            {!companyFilterOn && d.companyName ? ` · ${d.companyName}` : ''}
            {d.isEnabled ? '' : ' · disconnected'}
          </option>
        ))}
      </select>
    </label>
  );
}
