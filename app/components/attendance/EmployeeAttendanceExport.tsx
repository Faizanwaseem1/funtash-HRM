'use client';

/**
 * "Employee attendance" download window (Attendance page).
 *  - Pick employees (search, select all), a From/To date range, and the output:
 *      • One Excel file, each employee on their own sheet (+ a Summary sheet first), or
 *      • A separate Excel file for each employee.
 *  - Data comes from /api/attendance/daily (built straight from the biometric punches).
 *  - Real .xlsx files with colours, frozen headers, print setup — made in the browser with exceljs.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  type EmpReport, addEmployeeSheet, addSummarySheet, karachiToday, safeFile, sheetNameFor,
} from '@/app/lib/attendance/attendance-excel';
import { withDevice } from '@/app/components/common/DeviceFilter';
import { Icon } from '@/app/components/common/ui-kit';

type Emp = { id: number; code: string; name: string; company: string };

export function EmployeeAttendanceExport({
  flash,
  selectedCompany,
  deviceId = '',
  onClose,
}: {
  flash: (s: string) => void;
  selectedCompany?: string;
  /** Top-bar device filter ('' = all devices). Filtered on the server. */
  deviceId?: string;
  onClose: () => void;
}) {
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [loadingEmps, setLoadingEmps] = useState(true);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [from, setFrom] = useState(() => `${karachiToday().slice(0, 7)}-01`);
  const [to, setTo] = useState(() => karachiToday());
  const [mode, setMode] = useState<'sheets' | 'files'>('sheets');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(withDevice('/api/employees', deviceId), { cache: 'no-store' });
        const data = (await res.json().catch(() => ({}))) as { employees?: any[]; error?: string };
        if (!res.ok) throw new Error(res.status === 401 ? 'Your session has expired. Please log in again.' : data.error || `HTTP ${res.status}`);
        const list: Emp[] = (data.employees || [])
          .filter(e => String(e.status || 'active').toLowerCase() === 'active') // inactive employees are not offered
          .map(e => ({
            id: Number(e.id),
            code: String(e.employee_code || ''),
            name: String(e.full_name || `Employee ${e.employee_code}`),
            company: String(e.company_name || e.company || ''),
          }))
          .filter(e => !selectedCompany || selectedCompany === 'All Companies' || e.company === selectedCompany)
          .sort((a, b) => a.name.localeCompare(b.name));
        if (active) setEmployees(list);
      } catch (e) {
        if (active) setError('Employees could not be loaded: ' + (e as Error).message);
      } finally {
        if (active) setLoadingEmps(false);
      }
    })();
    return () => { active = false; };
  }, [selectedCompany, deviceId]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? employees.filter(e => `${e.name} ${e.code} ${e.company}`.toLowerCase().includes(q)) : employees;
  }, [employees, search]);

  const allVisiblePicked = visible.length > 0 && visible.every(e => picked.has(e.id));
  const toggle = (id: number) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllVisible = () => setPicked(prev => {
    const next = new Set(prev);
    if (allVisiblePicked) visible.forEach(e => next.delete(e.id)); else visible.forEach(e => next.add(e.id));
    return next;
  });

  const quick = (kind: 'month' | 'lastMonth' | 'year') => {
    const t = karachiToday();
    setError('');
    if (kind === 'month') { setFrom(`${t.slice(0, 7)}-01`); setTo(t); }
    if (kind === 'year') { setFrom(`${t.slice(0, 4)}-01-01`); setTo(t); }
    if (kind === 'lastMonth') {
      const y = Number(t.slice(0, 4)); const m = Number(t.slice(5, 7));
      const ly = m === 1 ? y - 1 : y; const lm = m === 1 ? 12 : m - 1;
      const last = new Date(Date.UTC(ly, lm, 0)).getUTCDate();
      setFrom(`${ly}-${String(lm).padStart(2, '0')}-01`);
      setTo(`${ly}-${String(lm).padStart(2, '0')}-${String(last).padStart(2, '0')}`);
    }
  };

  /* ------------------------------------------------------------------ Excel building */

  const loadExcel = async () => {
    const mod: any = await import('exceljs');
    return (mod.default ?? mod) as any;
  };

  const save = async (wb: any, filename: string) => {
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const download = async () => {
    setError('');
    const ids = employees.filter(e => picked.has(e.id)).map(e => e.id);
    if (!ids.length) { setError('Select at least one employee.'); return; }
    if (!from || !to) { setError('Choose both dates.'); return; }
    if (from > to) { setError('The From date must be on or before the To date.'); return; }

    try {
      // 1) Fetch in batches
      const reports: EmpReport[] = [];
      for (let i = 0; i < ids.length; i += 25) {
        setBusy(`Loading attendance ${Math.min(i + 25, ids.length)} of ${ids.length}…`);
        const q = new URLSearchParams({ employeeIds: ids.slice(i, i + 25).join(','), from, to });
        if (deviceId) q.set('deviceId', deviceId);
        const res = await fetch(`/api/attendance/daily?${q.toString()}`, { cache: 'no-store' });
        const data = (await res.json().catch(() => ({}))) as { employees?: EmpReport[]; error?: string };
        if (!res.ok) throw new Error(res.status === 401 ? 'Your session has expired. Please log in again.' : data.error || `HTTP ${res.status}`);
        reports.push(...(data.employees || []));
      }
      if (!reports.length) throw new Error('No attendance found for the selected employees.');
      reports.sort((a, b) => a.name.localeCompare(b.name));

      setBusy('Preparing Excel…');
      const ExcelJS = await loadExcel();
      const label = selectedCompany && selectedCompany !== 'All Companies' ? safeFile(selectedCompany) : 'All_Companies';
      const ctx = { from, to, companyLabel: selectedCompany && selectedCompany !== 'All Companies' ? selectedCompany : 'All Companies' };

      if (mode === 'sheets') {
        const wb = new ExcelJS.Workbook();
        wb.creator = 'Funtash HRM';
        wb.created = new Date();
        const used = new Set<string>();
        const names = reports.map(r => sheetNameFor(r, used));
        addSummarySheet(wb, reports, names, ctx);
        reports.forEach((r, i) => addEmployeeSheet(wb, r, names[i], ctx));
        await save(wb, `Employee_Attendance_${label}_${from}_to_${to}.xlsx`);
        flash(`Downloaded 1 Excel file with ${reports.length} employee sheet${reports.length === 1 ? '' : 's'}.`);
      } else {
        for (let i = 0; i < reports.length; i++) {
          const r = reports[i];
          setBusy(`Saving file ${i + 1} of ${reports.length}…`);
          const wb = new ExcelJS.Workbook();
          wb.creator = 'Funtash HRM';
          wb.created = new Date();
          addEmployeeSheet(wb, r, sheetNameFor(r, new Set()), ctx);
          await save(wb, `Attendance_${safeFile(r.name)}_${safeFile(r.code)}_${from}_to_${to}.xlsx`);
          await new Promise(res => setTimeout(res, 450)); // let the browser handle each download
        }
        flash(`Downloaded ${reports.length} Excel file${reports.length === 1 ? '' : 's'}. If only one arrived, allow "multiple downloads" in your browser and try again.`);
      }
      onClose();
    } catch (e) {
      setError((e as Error).message || 'Download failed.');
    } finally {
      setBusy('');
    }
  };

  /* ------------------------------------------------------------------ UI */

  const pickedCount = employees.filter(e => picked.has(e.id)).length;
  const disabled = busy !== '';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Download employee attendance"
      onClick={e => { if (e.target === e.currentTarget && !disabled) onClose(); }}>
      <div className="modal" style={{ width: 'min(640px, 100%)' }}>
        <div className="modal-header">
          <div>
            <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#64748b', letterSpacing: '.06em' }}>EMPLOYEE ATTENDANCE</p>
            <h2>Download attendance for selected employees</h2>
            <p style={{ margin: '5px 0 0', fontSize: 12, color: '#64748b' }}>
              Company: <b>{selectedCompany || 'All Companies'}</b>
              {deviceId ? <> · <b>one device only</b> (top-bar filter)</> : null}
            </p>
          </div>
          <button type="button" className="modal-close-btn" aria-label="Close" disabled={disabled} onClick={onClose}>×</button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gap: 16 }}>
          {/* Employees */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8 }}>
              <strong style={{ fontSize: 13 }}>1. Employees <span style={{ color: '#382665' }}>({pickedCount} selected)</span></strong>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="secondary-btn" disabled={disabled || !visible.length} onClick={toggleAllVisible}>
                  {allVisiblePicked ? 'Unselect shown' : 'Select all shown'}
                </button>
                <button type="button" className="secondary-btn" disabled={disabled || !pickedCount} onClick={() => setPicked(new Set())}>Clear</button>
              </div>
            </div>
            <input type="search" placeholder="Search name or code…" value={search} disabled={disabled}
              onChange={e => setSearch(e.target.value)}
              style={{ width: '100%', height: 36, border: '1px solid #dfe5ec', borderRadius: 8, padding: '0 10px', fontSize: 13, marginBottom: 8 }} />
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, maxHeight: 240, overflowY: 'auto' }}>
              {loadingEmps ? (
                <p style={{ padding: 14, fontSize: 13, color: '#64748b', margin: 0 }}>Loading employees…</p>
              ) : !visible.length ? (
                <p style={{ padding: 14, fontSize: 13, color: '#64748b', margin: 0 }}>No employees found.</p>
              ) : visible.map((e, i) => (
                <label key={e.id} style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', cursor: 'pointer',
                  borderTop: i ? '1px solid #f1f5f9' : 0, background: picked.has(e.id) ? '#f3f1f8' : '#fff',
                }}>
                  <input type="checkbox" checked={picked.has(e.id)} disabled={disabled} onChange={() => toggle(e.id)} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#0f172a' }}>{e.name}</span>
                    <span style={{ display: 'block', fontSize: 11, color: '#64748b' }}>{e.code}{e.company ? ` · ${e.company}` : ''}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Dates */}
          <div>
            <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>2. Dates (both included)</strong>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
              <button type="button" className="secondary-btn" disabled={disabled} onClick={() => quick('month')}>This month</button>
              <button type="button" className="secondary-btn" disabled={disabled} onClick={() => quick('lastMonth')}>Last month</button>
              <button type="button" className="secondary-btn" disabled={disabled} onClick={() => quick('year')}>This year</button>
            </div>
            <div className="form-grid">
              <label className="field">
                <span>From</span>
                <input type="date" value={from} max={to || undefined} disabled={disabled} onChange={e => { setError(''); setFrom(e.target.value); }} />
              </label>
              <label className="field">
                <span>To</span>
                <input type="date" value={to} min={from || undefined} max={karachiToday()} disabled={disabled} onChange={e => { setError(''); setTo(e.target.value); }} />
              </label>
            </div>
          </div>

          {/* Output */}
          <div>
            <strong style={{ fontSize: 13, display: 'block', marginBottom: 8 }}>3. How do you want the file?</strong>
            {([
              ['sheets', 'One Excel file', 'Each employee on their own sheet, plus a Summary sheet with everyone.'],
              ['files', 'Separate Excel file for each employee', 'One file per person. Your browser may ask to allow multiple downloads.'],
            ] as const).map(([value, title, hint]) => (
              <label key={value} style={{
                display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', border: '1px solid',
                borderColor: mode === value ? '#382665' : '#e2e8f0', background: mode === value ? '#f3f1f8' : '#fff',
                borderRadius: 10, marginBottom: 8, cursor: 'pointer',
              }}>
                <input type="radio" name="att-export-mode" checked={mode === value} disabled={disabled} onChange={() => setMode(value)} style={{ marginTop: 3 }} />
                <span>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{title}</span>
                  <span style={{ display: 'block', fontSize: 12, color: '#64748b' }}>{hint}</span>
                </span>
              </label>
            ))}
          </div>

          {error && (
            <p style={{ margin: 0, fontSize: 12, color: '#b91c1c', background: '#fff1f0', border: '1px solid #f4ceca', borderRadius: 8, padding: '9px 12px' }}>
              {error}
            </p>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" disabled={disabled} onClick={onClose}>Cancel</button>
          <button type="button" className="primary-btn" disabled={disabled || !pickedCount} onClick={download}>
            {busy || <><Icon name="download" /> Download Excel{pickedCount ? ` (${pickedCount})` : ''}</>}
          </button>
        </div>
      </div>
    </div>
  );
}
