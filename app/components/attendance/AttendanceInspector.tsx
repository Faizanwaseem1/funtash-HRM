'use client';
import { EmployeeAvatar } from '@/app/components/common/PhotoPicker';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DayCorrection, type DayCorrectionInfo } from './DayCorrection';
import { EmployeeApi } from '@/app/types/hrm';
import { withDevice } from '@/app/components/common/DeviceFilter';
import { Icon } from '@/app/components/common/ui-kit';
import { downloadAttendancePdf, type PdfEmployee } from '@/app/lib/attendance/attendance-pdf';

/**
 * Employee Inspector (Attendance page → "Employee Inspector" tab). Kept simple on purpose:
 *  1. Pick an employee and a date range (quick buttons or From / To).
 *  2. "Download PDF" → attendance report for that range (this employee or all employees in the list).
 *  3. One table, one row per day. "Fix" opens the day's punches and the HR correction form under the row.
 * Data: /api/attendance/daily (biometric punches + HR corrections + leave + holidays + company rules, same as payroll).
 * Refreshes by itself every minute while the range includes today.
 */

type ServerDay = {
  date: string;
  dayName: string;
  dayType: 'working' | 'weekend' | 'holiday';
  holidayName: string | null;
  status: 'Present' | 'Late' | 'Half-Day' | 'Incomplete' | 'Leave' | 'Absent' | 'Holiday' | 'Weekend' | 'Upcoming' | 'Not joined';
  checkIn: number | null;
  checkOut: number | null;
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  punchCount: number;
  punches?: { at: number; type: 'IN' | 'OUT'; repeat: boolean; device: string | null }[];
  device: string | null;
  remarks: string;
  correction?: DayCorrectionInfo | null;
};

type ServerEmployee = Omit<PdfEmployee, 'days'> & { id: number; days: ServerDay[] };

type Emp = { id: number; code: string; staffId: string; name: string; company: string ; photoUrl?: string };

type Preset = 'this-month' | 'last-month' | 'last-7' | 'today' | 'custom';

const MAX_DAYS = 400;
const REFRESH_MS = 60_000;

/* ---------------------------------------------------------------- dates (Pakistan time) */
const pkToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (date: string, n: number) => {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const monthStart = (d: string) => d.slice(0, 7) + '-01';
const monthEnd = (d: string) => {
  const x = new Date(monthStart(d) + 'T00:00:00Z');
  x.setUTCMonth(x.getUTCMonth() + 1);
  x.setUTCDate(0);
  return x.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000) + 1;
function presetRange(p: Exclude<Preset, 'custom'>) {
  const t = pkToday();
  if (p === 'today') return { from: t, to: t };
  if (p === 'last-7') return { from: addDays(t, -6), to: t };
  if (p === 'last-month') {
    const prev = addDays(monthStart(t), -1);
    return { from: monthStart(prev), to: monthEnd(prev) };
  }
  return { from: monthStart(t), to: t < monthEnd(t) ? t : monthEnd(t) }; // this month, up to today
}
const pretty = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const rangeText = (a: string, b: string) => (a === b ? pretty(a) : `${pretty(a)} – ${pretty(b)}`);
const fmtTime = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' }) : undefined;
const fmtHm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

const STATUS_STYLE: Record<string, { bg: string; fg: string }> = {
  Present: { bg: '#f0fdf4', fg: '#166534' },
  Late: { bg: '#fffbeb', fg: '#b45309' },
  'Half-Day': { bg: '#fffbeb', fg: '#b45309' },
  Incomplete: { bg: '#fef2f2', fg: '#b91c1c' },
  Absent: { bg: '#fef2f2', fg: '#b91c1c' },
  Leave: { bg: '#f3f1f8', fg: '#382665' },
  Holiday: { bg: '#f3f1f8', fg: '#382665' },
  Weekend: { bg: '#f8fafc', fg: '#94a3b8' },
  Upcoming: { bg: '#f8fafc', fg: '#94a3b8' },
  'Not joined': { bg: '#f8fafc', fg: '#94a3b8' },
};
const NEEDS_ATTENTION = new Set(['Incomplete', 'Absent', 'Late', 'Half-Day']);

export function AttendanceInspector({
  preselectedCode,
  flash,
  selectedCompany,
  deviceId = '',
}: {
  preselectedCode?: string;
  flash: (s: string) => void;
  selectedCompany?: string;
  /** Top-bar device filter ('' = all devices). */
  deviceId?: string;
}) {
  /* ---------------------------------------------------------------- employees */
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [selectedCode, setSelectedCode] = useState(preselectedCode || '');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(withDevice('/api/employees', deviceId), { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { employees: (EmployeeApi & { company?: string })[] };
        if (!active || !Array.isArray(data.employees)) return;
        const list: Emp[] = data.employees
          .filter(e => String(e.status || 'active').toLowerCase() === 'active')
          .filter(e => !selectedCompany || selectedCompany === 'All Companies' || (e.company_name || e.company || '') === selectedCompany)
          .map(e => ({ id: e.id, code: e.employee_code, staffId: String((e as { staffId?: string }).staffId || ''), name: e.full_name || 'Employee', company: e.company_name || e.company || '', photoUrl: (e as { photoUrl?: string }).photoUrl || '' }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setEmployees(list);
        setSelectedCode(prev => {
          if (preselectedCode && list.some(e => e.code === preselectedCode)) return preselectedCode;
          if (prev && list.some(e => e.code === prev)) return prev;
          return list[0]?.code ?? '';
        });
      } catch {
        /* keep previous list */
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedCompany, preselectedCode, deviceId]);

  const emp = employees.find(e => e.code === selectedCode) || null;

  /* ---------------------------------------------------------------- range */
  const [preset, setPreset] = useState<Preset>('this-month');
  const [range, setRange] = useState(() => presetRange('this-month'));
  const [draftFrom, setDraftFrom] = useState(range.from);
  const [draftTo, setDraftTo] = useState(range.to);
  const [rangeError, setRangeError] = useState('');

  const usePreset = (p: Exclude<Preset, 'custom'>) => {
    const r = presetRange(p);
    setPreset(p);
    setRange(r);
    setDraftFrom(r.from);
    setDraftTo(r.to);
    setRangeError('');
    setOpenDate(null);
  };
  const applyDates = () => {
    if (!draftFrom || !draftTo) return setRangeError('Choose both dates.');
    if (draftFrom > draftTo) return setRangeError('The From date must be on or before the To date.');
    if (daysBetween(draftFrom, draftTo) > MAX_DAYS) return setRangeError(`Please choose at most ${MAX_DAYS} days.`);
    setRangeError('');
    setPreset('custom');
    setRange({ from: draftFrom, to: draftTo });
    setOpenDate(null);
  };

  /* ---------------------------------------------------------------- attendance */
  const [report, setReport] = useState<ServerEmployee | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const seq = useRef(0);

  const fetchDaily = useCallback(
    async (ids: number[], from: string, to: string): Promise<ServerEmployee[]> => {
      const q = new URLSearchParams({ employeeIds: ids.join(','), from, to });
      if (deviceId) q.set('deviceId', deviceId);
      const res = await fetch(`/api/attendance/daily?${q.toString()}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { employees?: ServerEmployee[]; error?: string };
      if (!res.ok) throw new Error(res.status === 401 ? 'Your session has expired. Please log in again.' : data.error || `HTTP ${res.status}`);
      return data.employees || [];
    },
    [deviceId],
  );

  const load = useCallback(
    async (silent: boolean) => {
      if (!emp) {
        setReport(null);
        return;
      }
      const my = ++seq.current;
      if (!silent) setLoading(true);
      try {
        const [r] = await fetchDaily([emp.id], range.from, range.to);
        if (my !== seq.current) return;
        setReport(r ?? null);
        setError('');
        setUpdatedAt(Date.now());
      } catch (e) {
        if (my !== seq.current) return;
        if (!silent) setReport(null);
        setError((e as Error).message);
      } finally {
        if (my === seq.current && !silent) setLoading(false);
      }
    },
    [emp, range.from, range.to, fetchDaily],
  );

  useEffect(() => {
    load(false);
  }, [load, reloadKey]);

  useEffect(() => {
    const live = range.to >= pkToday();
    const timer = live ? window.setInterval(() => document.visibilityState === 'visible' && load(true), REFRESH_MS) : undefined;
    const onVisible = () => document.visibilityState === 'visible' && load(true);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, range.to]);

  /* ---------------------------------------------------------------- table */
  const [openDate, setOpenDate] = useState<string | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [hideOff, setHideOff] = useState(false);

  const rows = useMemo(() => {
    const days = report?.days ?? [];
    return days
      .filter(d => !onlyProblems || NEEDS_ATTENTION.has(d.status))
      .filter(d => !hideOff || !['Weekend', 'Holiday', 'Upcoming', 'Not joined'].includes(d.status));
  }, [report, onlyProblems, hideOff]);

  const s = report?.summary;
  const problems = (report?.days ?? []).filter(d => d.status === 'Incomplete' || d.status === 'Absent').length;

  /* ---------------------------------------------------------------- PDF */
  const [pdfScope, setPdfScope] = useState<'one' | 'all'>('one');
  const [pdfBusy, setPdfBusy] = useState('');

  const downloadPdf = async () => {
    const targets = pdfScope === 'one' ? (emp ? [emp] : []) : employees;
    if (!targets.length) return flash('Choose an employee first.');
    setPdfBusy('Preparing…');
    try {
      const all: ServerEmployee[] = [];
      const chunk = 25;
      for (let i = 0; i < targets.length; i += chunk) {
        setPdfBusy(targets.length > chunk ? `Loading ${Math.min(i + chunk, targets.length)} of ${targets.length}…` : 'Preparing…');
        all.push(...(await fetchDaily(targets.slice(i, i + chunk).map(t => t.id), range.from, range.to)));
      }
      if (!all.length) throw new Error('No attendance found for this range.');
      const who = pdfScope === 'one' ? `${targets[0].staffId ? targets[0].staffId + '_' : ''}${targets[0].name.replace(/\s+/g, '_')}` : (selectedCompany && selectedCompany !== 'All Companies' ? selectedCompany : 'All_Employees').replace(/\s+/g, '_');
      await downloadAttendancePdf({
        employees: all,
        from: range.from,
        to: range.to,
        title: 'Attendance Report',
        fileName: `Attendance_${who}_${range.from}_to_${range.to}`,
      });
      flash(`Attendance PDF downloaded (${all.length} employee${all.length === 1 ? '' : 's'}, ${rangeText(range.from, range.to)}).`);
    } catch (e) {
      flash('Could not create the PDF: ' + (e as Error).message);
    } finally {
      setPdfBusy('');
    }
  };

  /* ---------------------------------------------------------------- UI */
  const today = pkToday();
  const chip = (active: boolean) => ({
    padding: '7px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: 'pointer',
    border: `1px solid ${active ? '#382665' : '#cbd5e1'}`, background: active ? '#382665' : '#fff', color: active ? '#fff' : '#334155',
  });
  const box = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '14px 16px' };
  const label = { display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' as const, letterSpacing: '.04em', marginBottom: 5 };
  const input = { height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 13, background: '#fff' };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
      {/* 1. Controls */}
      <section style={{ ...box, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: '2 1 260px' }}>
            <span style={label}>Employee</span>
            <select style={{ ...input, width: '100%' }} value={selectedCode} onChange={e => { setSelectedCode(e.target.value); setOpenDate(null); }}>
              {employees.length === 0 && <option value="">No active employees</option>}
              {employees.map(e => (
                <option key={e.code} value={e.code}>{e.name}{e.staffId ? ` — ${e.staffId}` : ''}{e.company ? ` (${e.company})` : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <span style={label}>From</span>
            <input type="date" style={input} value={draftFrom} max={draftTo || undefined} onChange={e => { setDraftFrom(e.target.value); setRangeError(''); }} />
          </div>
          <div>
            <span style={label}>To</span>
            <input type="date" style={input} value={draftTo} min={draftFrom || undefined} onChange={e => { setDraftTo(e.target.value); setRangeError(''); }} />
          </div>
          <button type="button" className="primary-btn" style={{ height: 38 }} onClick={applyDates}>Apply</button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" style={chip(preset === 'this-month')} onClick={() => usePreset('this-month')}>This month</button>
            <button type="button" style={chip(preset === 'last-month')} onClick={() => usePreset('last-month')}>Last month</button>
            <button type="button" style={chip(preset === 'last-7')} onClick={() => usePreset('last-7')}>Last 7 days</button>
            <button type="button" style={chip(preset === 'today')} onClick={() => usePreset('today')}>Today</button>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select style={{ ...input, height: 36 }} value={pdfScope} onChange={e => setPdfScope(e.target.value as 'one' | 'all')} aria-label="Who to include in the PDF">
              <option value="one">This employee</option>
              <option value="all">All {employees.length} employees</option>
            </select>
            <button type="button" className="primary-btn" style={{ height: 36 }} onClick={downloadPdf} disabled={Boolean(pdfBusy)}>
              {pdfBusy || <><Icon name="download" /> Download PDF</>}
            </button>
          </div>
        </div>

        {rangeError && <p style={{ margin: 0, fontSize: 12.5, color: '#b91c1c' }}>{rangeError}</p>}
        <p style={{ margin: 0, fontSize: 12.5, color: '#64748b' }}>
          Showing <b style={{ color: '#0f172a' }}>{rangeText(range.from, range.to)}</b>
          {updatedAt && ` · updated ${new Date(updatedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Karachi' })}`}
          {range.to >= today && ' · refreshes every minute'}
          {' · '}
          <button type="button" onClick={() => load(false)} disabled={loading}
            style={{ border: 0, background: 'none', color: '#382665', fontWeight: 700, cursor: 'pointer', padding: 0, fontSize: 12.5 }}>
            {loading ? 'Loading…' : 'Refresh now'}
          </button>
        </p>
        {error && <p style={{ margin: 0, fontSize: 12.5, color: '#b91c1c' }}>Could not load attendance: {error}</p>}
      </section>

      {/* 2. Summary, one line */}
      {s && (
        <section style={{ ...box, display: 'flex', gap: 22, flexWrap: 'wrap', alignItems: 'center', padding: '12px 16px' }}>
          {[
            ['Working days', s.workingDays, '#0f172a'],
            ['Present', s.present, '#166534'],
            ['Late', `${s.late}${s.totalLateMinutes ? ` (${s.totalLateMinutes} min)` : ''}`, '#b45309'],
            ['Half-days', s.halfDays, '#b45309'],
            ['Absent', s.absent + s.incomplete, '#b91c1c'],
            ['Leave', s.leave, '#382665'],
            ['Hours worked', fmtHm(s.totalWorkedMinutes), '#0f172a'],
          ].map(([l, v, c]) => (
            <div key={String(l)}>
              <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600 }}>{l}</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: String(c) }}>{v}</div>
            </div>
          ))}
          {problems > 0 && (
            <button type="button" onClick={() => { setOnlyProblems(true); setHideOff(false); }}
              style={{ marginLeft: 'auto', border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', borderRadius: 8, padding: '7px 12px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Icon name="alert" /> {problems} day{problems === 1 ? '' : 's'} need attention
            </button>
          )}
        </section>
      )}

      {/* 3. Day-by-day table */}
      <section style={{ ...box, padding: 0, overflow: 'hidden' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #e2e8f0', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
            {emp && <EmployeeAvatar photoUrl={emp.photoUrl} initials={emp.name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()} size={34} />}
            <strong style={{ fontSize: 14, color: '#0f172a' }}>{emp ? emp.name : 'Attendance'}</strong>
          </span>
          <div style={{ display: 'flex', gap: 14, fontSize: 12.5, color: '#334155' }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={onlyProblems} onChange={e => setOnlyProblems(e.target.checked)} /> Only days that need attention
            </label>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={hideOff} onChange={e => setHideOff(e.target.checked)} /> Hide weekends &amp; holidays
            </label>
          </div>
        </div>

        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Check-in</th>
                <th>Check-out</th>
                <th>Worked</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }} />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    {loading ? 'Loading attendance…' : !emp ? 'Choose an employee.' : onlyProblems ? 'No problem days in this range.' : 'No days to show.'}
                  </td>
                </tr>
              )}
              {rows.map(d => {
                const open = openDate === d.date;
                const st = STATUS_STYLE[d.status] || STATUS_STYLE.Weekend;
                const off = ['Weekend', 'Holiday', 'Upcoming', 'Not joined'].includes(d.status);
                const canFix = !off || d.punchCount > 0;
                return (
                  <Fragment key={d.date}>
                    <tr style={{ background: open ? '#f8f7fc' : undefined, opacity: off && !d.punchCount ? 0.6 : 1 }}>
                      <td>
                        <strong>{pretty(d.date)}</strong>
                        <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>{d.dayName}{d.date === today ? ' · Today' : ''}</span>
                      </td>
                      <td style={{ fontWeight: 600 }}>{fmtTime(d.checkIn) || <span style={{ color: '#cbd5e1' }}>—</span>}</td>
                      <td style={{ fontWeight: 600 }}>{fmtTime(d.checkOut) || <span style={{ color: '#cbd5e1' }}>—</span>}</td>
                      <td>{d.workedMinutes ? fmtHm(d.workedMinutes) : <span style={{ color: '#cbd5e1' }}>—</span>}</td>
                      <td>
                        <span style={{ display: 'inline-block', fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 6, background: st.bg, color: st.fg }}>
                          {d.status}{d.lateMinutes ? ` · ${d.lateMinutes} min` : ''}
                        </span>
                        {(d.correction || (!off && d.remarks)) && (
                          <span style={{ display: 'block', fontSize: 11.5, color: d.correction ? '#382665' : '#64748b', marginTop: 3 }}>
                            {d.correction ? 'Corrected by HR' : d.remarks.split(' · ')[0]}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {canFix && (
                          <button type="button" className={open ? 'primary-btn' : 'secondary-btn'} style={{ fontSize: 12, padding: '5px 12px' }}
                            onClick={() => setOpenDate(open ? null : d.date)}>
                            {open ? 'Close' : d.status === 'Incomplete' || d.status === 'Absent' ? 'Fix' : 'Details'}
                          </button>
                        )}
                      </td>
                    </tr>
                    {open && (
                      <tr>
                        <td colSpan={6} style={{ background: '#f8f7fc', padding: '12px 16px' }}>
                          <div style={{ fontSize: 13, color: '#334155', display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                            <b>Machine punches:</b>
                            {(d.punches ?? []).length === 0 ? (
                              <span style={{ color: '#94a3b8' }}>none</span>
                            ) : (
                              (d.punches ?? []).map((p, i) => (
                                <span key={i} title={p.device || ''} style={{
                                  padding: '2px 8px', borderRadius: 6, fontSize: 12, border: '1px solid #e2e8f0',
                                  background: p.repeat ? '#f1f5f9' : p.type === 'IN' ? '#f0fdf4' : '#fef2f2',
                                  color: p.repeat ? '#94a3b8' : p.type === 'IN' ? '#166534' : '#b91c1c',
                                }}>
                                  {p.type} {fmtTime(p.at)}{p.repeat ? ' (repeat)' : ''}
                                </span>
                              ))
                            )}
                            {d.device && <span style={{ color: '#64748b' }}>· {d.device}</span>}
                          </div>
                          {d.remarks && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 6 }}>{d.remarks}</div>}
                          {emp && (
                            <DayCorrection
                              employeeId={emp.id}
                              employeeName={emp.name}
                              date={d.date}
                              status={d.status}
                              machineIn={fmtTime(d.checkIn)}
                              machineOut={fmtTime(d.checkOut)}
                              correction={d.correction ?? null}
                              flash={flash}
                              onSaved={() => setReloadKey(k => k + 1)}
                            />
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
