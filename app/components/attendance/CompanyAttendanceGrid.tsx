'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmployeeApi } from '@/app/types/hrm';
import { withDevice } from '@/app/components/common/DeviceFilter';
import { Icon, compareStaffId } from '@/app/components/common/ui-kit';
import { downloadAttendanceGridPdf, type PdfEmployee } from '@/app/lib/attendance/attendance-pdf';

/**
 * Attendance → "Company Attendance" tab: every active employee of the selected company in one grid
 * (rows = employees, columns = days), like a monthly register. Same data as payroll (/api/attendance/daily).
 */

type Emp = { id: number; code: string; name: string; company: string };

/** Employee ID order (GX/0001 first, empty last), then name. */
const byCode = (a: Emp, b: Emp) => compareStaffId(a.code, b.code) || a.name.localeCompare(b.name);
type Report = PdfEmployee & { id: number };

const pkToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthStart = (d: string) => d.slice(0, 7) + '-01';
const monthEnd = (d: string) => {
  const x = new Date(monthStart(d) + 'T00:00:00Z');
  x.setUTCMonth(x.getUTCMonth() + 1);
  x.setUTCDate(0);
  return x.toISOString().slice(0, 10);
};
const addDays = (d: string, n: number) => {
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const pretty = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Cell look per status. */
const CELL: Record<string, { icon: string; color: string; bg?: string; title: string }> = {
  Present: { icon: '✓', color: '#16a34a', title: 'Present' },
  Late: { icon: '◷', color: '#d97706', title: 'Late' },
  'Half-Day': { icon: '◐', color: '#2563eb', title: 'Half day' },
  Leave: { icon: 'L', color: '#382665', bg: '#ede9fe', title: 'Leave' },
  Holiday: { icon: 'H', color: '#d97706', bg: '#fef3c7', title: 'Holiday' },
  Absent: { icon: '✕', color: '#dc2626', title: 'Absent' },
  Incomplete: { icon: '!', color: '#dc2626', bg: '#fee2e2', title: 'Missing check-in / check-out' },
  Weekend: { icon: '·', color: '#cbd5e1', title: 'Weekend' },
  Upcoming: { icon: '', color: '#cbd5e1', title: '' },
  'Not joined': { icon: '–', color: '#cbd5e1', title: 'Not joined yet' },
};
const LEGEND = ['Present', 'Late', 'Half-Day', 'Leave', 'Holiday', 'Absent', 'Incomplete'];

export function CompanyAttendanceGrid({
  flash,
  selectedCompany,
  deviceId = '',
}: {
  flash: (s: string) => void;
  selectedCompany?: string;
  deviceId?: string;
}) {
  const [employees, setEmployees] = useState<Emp[]>([]);
  const [company, setCompany] = useState('');
  const [range, setRange] = useState(() => ({ from: monthStart(pkToday()), to: monthEnd(pkToday()) }));
  const [draft, setDraft] = useState(range);
  const [rows, setRows] = useState<Report[]>([]);
  const [loading, setLoading] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  // Active employees, grouped by company
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(withDevice('/api/employees', deviceId), { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as { employees: (EmployeeApi & { company?: string })[] };
        if (!active) return;
        const list = (data.employees || [])
          .filter(e => String(e.status || 'active').toLowerCase() === 'active')
          .map(e => ({ id: e.id, code: String((e as { staffId?: string; staff_id?: string }).staffId ?? (e as { staff_id?: string }).staff_id ?? ''), name: e.full_name || e.employee_code, company: e.company_name || e.company || 'No company' }))
          .sort(byCode);
        setEmployees(list);
      } catch { /* keep */ }
    })();
    return () => { active = false; };
  }, [deviceId]);

  const companies = useMemo(() => Array.from(new Set(employees.map(e => e.company))).sort(), [employees]);
  useEffect(() => {
    setCompany(prev => {
      if (selectedCompany && selectedCompany !== 'All Companies' && companies.includes(selectedCompany)) return selectedCompany;
      return companies.includes(prev) ? prev : companies[0] || '';
    });
  }, [companies, selectedCompany]);

  const companyEmps = useMemo(() => employees.filter(e => e.company === company), [employees, company]);

  const load = useCallback(async () => {
    if (!companyEmps.length) { setRows([]); return; }
    setError('');
    const out: Report[] = [];
    try {
      for (let i = 0; i < companyEmps.length; i += 25) {
        setLoading(`Loading ${Math.min(i + 25, companyEmps.length)} of ${companyEmps.length}…`);
        const q = new URLSearchParams({ employeeIds: companyEmps.slice(i, i + 25).map(e => e.id).join(','), from: range.from, to: range.to });
        if (deviceId) q.set('deviceId', deviceId);
        const res = await fetch(`/api/attendance/daily?${q.toString()}`, { cache: 'no-store' });
        const data = (await res.json().catch(() => ({}))) as { employees?: Report[]; error?: string };
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        out.push(...(data.employees || []));
      }
      const order = new Map(companyEmps.map((e, i) => [e.id, i]));
      out.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      setRows(out);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading('');
    }
  }, [companyEmps, range.from, range.to, deviceId]);

  useEffect(() => { load(); }, [load]);

  const apply = () => {
    if (!draft.from || !draft.to || draft.from > draft.to) return flash('Choose a valid From and To date.');
    setRange(draft);
  };
  const quick = (from: string, to: string) => { setDraft({ from, to }); setRange({ from, to }); };
  const today = pkToday();
  const prevMonthEnd = addDays(monthStart(today), -1);

  const dates = rows[0]?.days.map(d => d.date) ?? [];
  const shown = rows.filter(r => !search.trim() || r.name.toLowerCase().includes(search.trim().toLowerCase()));

  const downloadPdf = async () => {
    if (!rows.length) return flash('Nothing to download yet.');
    try {
      await downloadAttendanceGridPdf({
        employees: shown, from: range.from, to: range.to, company,
        fileName: `Attendance_${company.replace(/\s+/g, '_')}_${range.from}_to_${range.to}`,
      });
      flash(`PDF downloaded: ${shown.length} employees, ${pretty(range.from)} – ${pretty(range.to)}.`);
    } catch (e) {
      flash('Could not create the PDF: ' + (e as Error).message);
    }
  };

  const input = { height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 13, background: '#fff' };
  const chip = { padding: '7px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 600, cursor: 'pointer', border: '1px solid #cbd5e1', background: '#fff', color: '#334155' };
  // Pinned left columns: fixed width, clipped so text never spills over the day cells.
  const sticky = (left: number, w: number, bg: string, edge = false) => ({
    position: 'sticky' as const, left, width: w, minWidth: w, maxWidth: w, background: bg, zIndex: 2,
    overflow: 'hidden' as const, boxSizing: 'border-box' as const,
    ...(edge ? { boxShadow: 'inset -1px 0 0 #e2e8f0, 4px 0 6px -4px rgba(15,23,42,.12)' } : {}),
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
      {/* Controls */}
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: '14px 16px', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 5 }}>COMPANY</span>
          <select style={{ ...input, fontWeight: 700 }} value={company} onChange={e => setCompany(e.target.value)}>
            {companies.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 5 }}>FROM</span>
          <input type="date" style={input} value={draft.from} onChange={e => setDraft(d => ({ ...d, from: e.target.value }))} />
        </div>
        <div>
          <span style={{ display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 5 }}>TO</span>
          <input type="date" style={input} value={draft.to} onChange={e => setDraft(d => ({ ...d, to: e.target.value }))} />
        </div>
        <button type="button" className="primary-btn" style={{ height: 38 }} onClick={apply}>Apply</button>
        <button type="button" style={chip} onClick={() => quick(monthStart(today), monthEnd(today))}>This month</button>
        <button type="button" style={chip} onClick={() => quick(monthStart(prevMonthEnd), prevMonthEnd)}>Last month</button>
        <input placeholder="Search employee…" style={{ ...input, width: 170 }} value={search} onChange={e => setSearch(e.target.value)} />
        <button type="button" className="primary-btn" style={{ height: 38, marginLeft: 'auto' }} onClick={downloadPdf} disabled={Boolean(loading) || !rows.length}>
          <Icon name="download" /> Download PDF
        </button>
      </section>

      {/* Grid */}
      <section style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', padding: '12px 16px', borderBottom: '1px solid #e2e8f0', fontSize: 12.5, color: '#475569', alignItems: 'center' }}>
          {LEGEND.map(k => (
            <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ color: CELL[k].color, background: CELL[k].bg, fontWeight: 800, borderRadius: 4, padding: CELL[k].bg ? '0 5px' : 0 }}>{CELL[k].icon}</span>
              {CELL[k].title}
            </span>
          ))}
          <span style={{ marginLeft: 'auto', color: '#64748b' }}>
            {loading || error || `${shown.length} employees · ${pretty(range.from)} – ${pretty(range.to)}`}
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f3f1f8' }}>
                <th style={{ ...sticky(0, 190, '#f3f1f8'), textAlign: 'left', padding: '12px 14px', fontSize: 11.5, color: '#382665' }}>EMPLOYEE</th>
                <th style={{ ...sticky(190, 250, '#f3f1f8', true), textAlign: 'left', padding: '12px 8px', fontSize: 11.5, color: '#382665' }}>STATISTICS</th>
                {dates.map(d => (
                  <th key={d} style={{ padding: '12px 4px', minWidth: 34, fontSize: 11.5, color: '#382665', background: d === today ? '#fef3c7' : undefined }}>
                    {d.slice(8)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {!shown.length && (
                <tr><td colSpan={dates.length + 2} style={{ padding: 28, textAlign: 'center', color: '#64748b' }}>{loading || 'No employees.'}</td></tr>
              )}
              {shown.map(r => {
                const s = r.summary;
                const byDate = new Map(r.days.map(d => [d.date, d]));
                return (
                  <tr key={r.id} style={{ borderTop: '1px solid #f1f5f9' }}>
                    <td style={{ ...sticky(0, 190, '#fff'), padding: '10px 14px' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ width: 30, height: 30, borderRadius: '50%', background: '#ede9fe', color: '#5b21b6', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 12, overflow: 'hidden', flexShrink: 0 }}>
                          {r.photoUrl ? <img src={r.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : r.name.charAt(0).toUpperCase()}
                        </span>
                        <b title={r.name} style={{ color: '#0f172a', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</b>
                      </span>
                    </td>
                    <td style={{ ...sticky(190, 250, '#fff', true), padding: '8px 8px', fontSize: 12, color: '#64748b', lineHeight: 1.45 }}>
                      <div title="Work days so far · Present (a half day counts as ½, same as half-day pay) · Half days · Absent (incl. missing punch) · Late · Leave">
                        <div style={{ whiteSpace: 'nowrap' }}>
                          Days {s.workingDays} · Present <b style={{ color: '#16a34a' }}>{s.present - s.halfDays / 2}</b>
                          {s.halfDays ? <> · Half <b style={{ color: '#2563eb' }}>{s.halfDays}</b></> : null}
                        </div>
                        <div style={{ whiteSpace: 'nowrap' }}>
                          Absent <b style={{ color: '#dc2626' }}>{s.absent + s.incomplete}</b> · Late {s.late} · Leave {s.leave}
                        </div>
                      </div>
                    </td>
                    {dates.map(d => {
                      const day = byDate.get(d);
                      const c = CELL[day?.status ?? 'Upcoming'] ?? CELL.Upcoming;
                      const tip = day ? `${pretty(d)}: ${c.title}${day.remarks ? ' — ' + day.remarks : ''}` : '';
                      return (
                        <td key={d} title={tip} style={{ textAlign: 'center', padding: '10px 2px', background: d === today ? '#fffbeb' : undefined }}>
                          <span style={{ color: c.color, background: c.bg, fontWeight: 800, fontSize: c.bg ? 11 : 15, borderRadius: 5, padding: c.bg ? '2px 6px' : 0 }}>{c.icon}</span>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
