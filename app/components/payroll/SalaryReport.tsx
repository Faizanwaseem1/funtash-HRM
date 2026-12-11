'use client';

/**
 * Payroll → "Salary report" tab.
 * Salary actually given (PROCESSED months only) for one company over any period, grouped by month / quarter / year,
 * as company totals or per employee. Downloads as Excel (exceljs) or PDF (jspdf), chosen by the admin.
 * Data: /api/payroll/report.
 */
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Icon, Tabs, compareStaffId } from '@/app/components/common/ui-kit';

type Rec = {
  employeeId: number; month: string; staffId: string; name: string; designation: string; department: string;
  basic: number; accommodation: number; allowances: number; bonus: number; compensation: number; overtime: number;
  support: number; gross: number; providentFund: number; otherDeductions: number; tax: number; attendance: number; loan: number; net: number;
};
type Sums = Omit<Rec, 'employeeId' | 'month' | 'staffId' | 'name' | 'designation' | 'department'>;
type GroupBy = 'month' | 'quarter' | 'year';
type Preset = 'this-month' | 'last-month' | 'this-quarter' | 'last-quarter' | 'this-year' | 'last-year' | 'custom';

const COLS: { key: keyof Sums; label: string; minus?: boolean; strong?: boolean }[] = [
  { key: 'basic', label: 'Basic' },
  { key: 'accommodation', label: 'Accommodation' },
  { key: 'allowances', label: 'Allowances' },
  { key: 'bonus', label: 'Bonus' },
  { key: 'compensation', label: 'Compensation' },
  { key: 'overtime', label: 'Overtime' },
  { key: 'support', label: 'Support' },
  { key: 'gross', label: 'Gross', strong: true },
  { key: 'providentFund', label: 'Provident fund', minus: true },
  { key: 'otherDeductions', label: 'Other deductions', minus: true },
  { key: 'tax', label: 'Tax', minus: true },
  { key: 'attendance', label: 'Attendance deduction', minus: true },
  { key: 'loan', label: 'Loan recovered', minus: true },
  { key: 'net', label: 'Net paid', strong: true },
];
const zero = (): Sums => Object.fromEntries(COLS.map(c => [c.key, 0])) as Sums;
const add = (a: Sums, r: Sums) => { for (const c of COLS) a[c.key] = Math.round((a[c.key] + r[c.key]) * 100) / 100; return a; };
const rs = (n: number) => (Number(n) || 0).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/* ---------------- periods (Pakistan time) ---------------- */
const pkMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
const shift = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const quarterStart = (m: string) => { const [y, mo] = m.split('-').map(Number); return `${y}-${String(Math.floor((mo - 1) / 3) * 3 + 1).padStart(2, '0')}`; };
function presetRange(p: Exclude<Preset, 'custom'>) {
  const t = pkMonth();
  const y = t.slice(0, 4);
  if (p === 'this-month') return { from: t, to: t };
  if (p === 'last-month') return { from: shift(t, -1), to: shift(t, -1) };
  if (p === 'this-quarter') return { from: quarterStart(t), to: shift(quarterStart(t), 2) };
  if (p === 'last-quarter') { const s = shift(quarterStart(t), -3); return { from: s, to: shift(s, 2) }; }
  if (p === 'this-year') return { from: `${y}-01`, to: `${y}-12` };
  return { from: `${Number(y) - 1}-01`, to: `${Number(y) - 1}-12` };
}
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const groupKey = (m: string, g: GroupBy) => (g === 'month' ? m : g === 'year' ? m.slice(0, 4) : `${m.slice(0, 4)}-Q${Math.floor((Number(m.slice(5, 7)) - 1) / 3) + 1}`);
const groupLabel = (k: string, g: GroupBy) => (g === 'month' ? monthLabel(k) : g === 'year' ? k : `${k.slice(5)} ${k.slice(0, 4)}`);
const rangeText = (a: string, b: string) => (a === b ? monthLabel(a) : `${monthLabel(a)} – ${monthLabel(b)}`);

type Line = { label: string; sub?: string; count?: number; sums: Sums };

export function SalaryReport({
  companies,
  defaultCompany,
  flash,
}: {
  companies: { id: number; name: string }[];
  defaultCompany?: string;
  flash: (s: string) => void;
}) {
  const [companyId, setCompanyId] = useState<number | ''>('');
  const [preset, setPreset] = useState<Preset>('this-year');
  const [range, setRange] = useState(() => presetRange('this-year'));
  const [draft, setDraft] = useState(range);
  const [groupBy, setGroupBy] = useState<GroupBy>('month');
  const [view, setView] = useState<'company' | 'employee'>('company');
  const [records, setRecords] = useState<Rec[]>([]);
  const [companyName, setCompanyName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openEmp, setOpenEmp] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState<'excel' | 'pdf'>('excel');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (companyId !== '' || !companies.length) return;
    const match = companies.find(c => c.name === defaultCompany);
    setCompanyId((match ?? companies[0]).id);
  }, [companies, defaultCompany, companyId]);

  const load = useCallback(async () => {
    if (companyId === '') return;
    setLoading(true);
    setError('');
    try {
      const q = new URLSearchParams({ from: range.from, to: range.to, companyId: String(companyId) });
      const res = await fetch(`/api/payroll/report?${q}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { records?: Rec[]; company?: { name: string }; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setRecords(data.records || []);
      setCompanyName(data.company?.name || '');
    } catch (e) {
      setRecords([]);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [companyId, range.from, range.to]);

  useEffect(() => { load(); }, [load]);

  const usePreset = (p: Preset) => {
    setPreset(p);
    if (p === 'custom') return;
    const r = presetRange(p);
    setRange(r);
    setDraft(r);
    setGroupBy(p.includes('year') ? 'quarter' : 'month');
  };
  const applyCustom = () => {
    if (!draft.from || !draft.to || draft.from > draft.to) return flash('Choose a From month on or before the To month.');
    setRange(draft);
  };

  /* ---------------- grouping ---------------- */
  const companyLines: Line[] = useMemo(() => {
    const map = new Map<string, { sums: Sums; emps: Set<number> }>();
    for (const r of records) {
      const k = groupKey(r.month, groupBy);
      const g = map.get(k) ?? { sums: zero(), emps: new Set<number>() };
      add(g.sums, r);
      g.emps.add(r.employeeId);
      map.set(k, g);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b))
      .map(([k, g]) => ({ label: groupLabel(k, groupBy), count: g.emps.size, sums: g.sums }));
  }, [records, groupBy]);

  type Emp = { id: number; staffId: string; name: string; designation: string; months: number; sums: Sums; periods: Line[] };
  const employees: Emp[] = useMemo(() => {
    const map = new Map<number, { e: Rec; sums: Sums; months: number; per: Map<string, Sums> }>();
    for (const r of records) {
      const x = map.get(r.employeeId) ?? { e: r, sums: zero(), months: 0, per: new Map<string, Sums>() };
      add(x.sums, r);
      x.months++;
      const k = groupKey(r.month, groupBy);
      x.per.set(k, add(x.per.get(k) ?? zero(), r));
      map.set(r.employeeId, x);
    }
    return Array.from(map.values())
      .map(x => ({
        id: x.e.employeeId, staffId: x.e.staffId, name: x.e.name, designation: x.e.designation, months: x.months, sums: x.sums,
        periods: Array.from(x.per.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([k, s]) => ({ label: groupLabel(k, groupBy), sums: s })),
      }))
      .sort((a, b) => compareStaffId(a.staffId, b.staffId) || a.name.localeCompare(b.name));
  }, [records, groupBy]);

  const shownEmployees = employees.filter(e => !search.trim() || `${e.name} ${e.staffId}`.toLowerCase().includes(search.trim().toLowerCase()));
  const total = useMemo(() => records.reduce((a, r) => add(a, r), zero()), [records]);
  const peopleCount = new Set(records.map(r => r.employeeId)).size;
  const groupWord = groupBy === 'month' ? 'Month' : groupBy === 'quarter' ? 'Quarter' : 'Year';

  /* ---------------- downloads ---------------- */
  const title = `Salary report · ${companyName} · ${rangeText(range.from, range.to)}`;
  const fileBase = `Salary_Report_${companyName.replace(/[^A-Za-z0-9]+/g, '_')}_${range.from}_to_${range.to}`;

  const download = async () => {
    if (!records.length) return flash('No processed payroll in this period.');
    setBusy(true);
    try {
      if (format === 'excel') await downloadExcel();
      else await downloadPdf();
      flash(`${format === 'excel' ? 'Excel' : 'PDF'} downloaded.`);
    } catch (e) {
      flash('Download failed: ' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const downloadExcel = async () => {
    const mod: any = await import('exceljs');
    const ExcelJS = mod.default ?? mod;
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Funtash HRM';
    // Show paisa only when the data has it (two-decimal rounding companies).
    const money = records.some(r => COLS.some(c => r[c.key] % 1 !== 0)) ? '#,##0.00' : '#,##0';
    const sheet = (name: string, first: string[], rows: (string | number)[][], totalRow?: (string | number)[]) => {
      const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 3 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
      ws.addRow([title]).font = { bold: true, size: 13, color: { argb: 'FF382665' } };
      ws.addRow(['Salary given = processed payroll months only. Amounts in Rs.']).font = { italic: true, size: 9, color: { argb: 'FF64748B' } };
      const head = ws.addRow([...first, ...COLS.map(c => c.label)]);
      head.eachCell((c: any) => {
        c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF382665' } };
        c.alignment = { vertical: 'middle', wrapText: true };
      });
      rows.forEach((r, i) => {
        const row = ws.addRow(r);
        if (i % 2 === 0) row.eachCell((c: any) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F1F8' } }; });
      });
      if (totalRow) {
        const t = ws.addRow(totalRow);
        t.font = { bold: true };
        t.eachCell((c: any) => { c.border = { top: { style: 'thin' } }; });
      }
      ws.columns.forEach((col: any, i: number) => {
        col.width = i < first.length ? (i === 0 ? 24 : 14) : 14;
        if (i >= first.length) col.numFmt = money;
      });
    };
    const nums = (s: Sums) => COLS.map(c => s[c.key]);
    sheet(`By ${groupWord.toLowerCase()}`, [groupWord, 'Employees paid'],
      companyLines.map(l => [l.label, l.count ?? 0, ...nums(l.sums)]), ['TOTAL', peopleCount, ...nums(total)]);
    sheet('By employee', ['Employee', 'Employee ID', 'Designation', 'Months paid'],
      employees.map(e => [e.name, e.staffId, e.designation, e.months, ...nums(e.sums)]), ['TOTAL', '', '', '', ...nums(total)]);
    sheet(`Employee by ${groupWord.toLowerCase()}`, ['Employee', 'Employee ID', groupWord],
      employees.flatMap(e => e.periods.map(p => [e.name, e.staffId, p.label, ...nums(p.sums)])), ['TOTAL', '', '', ...nums(total)]);

    const buf = await wb.xlsx.writeBuffer();
    save(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileBase}.xlsx`);
  };

  const downloadPdf = async () => {
    const mod: any = await import('jspdf');
    const JsPDF = mod.jsPDF ?? mod.default;
    const doc = new JsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const W = doc.internal.pageSize.getWidth();
    const H = doc.internal.pageSize.getHeight();
    const M = 24;
    const byEmp = view === 'employee';
    const first = byEmp ? ['Employee', 'ID'] : [groupWord, 'Staff'];
    const firstW = byEmp ? [120, 52] : [80, 40];
    const numW = (W - M * 2 - firstW.reduce((a, b) => a + b, 0)) / COLS.length;
    const widths = [...firstW, ...COLS.map(() => numW)];
    const rows: { cells: string[]; bold?: boolean }[] = byEmp
      ? shownEmployees.map(e => ({ cells: [e.name, e.staffId, ...COLS.map(c => rs(e.sums[c.key]))] }))
      : companyLines.map(l => ({ cells: [l.label, String(l.count ?? 0), ...COLS.map(c => rs(l.sums[c.key]))] }));
    rows.push({ cells: ['TOTAL', byEmp ? '' : String(peopleCount), ...COLS.map(c => rs(total[c.key]))], bold: true });

    let y = M;
    const header = () => {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.setTextColor(56, 38, 101);
      doc.text(title, M, y + 4); y += 14;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(100, 116, 139);
      doc.text(`${byEmp ? 'Per employee' : `By ${groupWord.toLowerCase()}`} · processed payroll only · amounts in Rs`, M, y + 4); y += 12;
      doc.setFillColor(56, 38, 101); doc.rect(M, y, W - M * 2, 26, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(7); doc.setTextColor(255, 255, 255);
      let x = M;
      [...first, ...COLS.map(c => c.label)].forEach((h, i) => {
        const lines = doc.splitTextToSize(h, widths[i] - 6);
        doc.text(lines, i < first.length ? x + 3 : x + widths[i] - 3, y + 10, { align: i < first.length ? 'left' : 'right' });
        x += widths[i];
      });
      y += 26;
    };
    header();
    rows.forEach((r, ri) => {
      if (y + 16 > H - M) { doc.addPage(); y = M; header(); }
      if (r.bold) { doc.setDrawColor(56, 38, 101); doc.line(M, y, W - M, y); }
      else if (ri % 2 === 0) { doc.setFillColor(243, 241, 248); doc.rect(M, y, W - M * 2, 16, 'F'); }
      doc.setFont('helvetica', r.bold ? 'bold' : 'normal'); doc.setFontSize(7.5); doc.setTextColor(15, 23, 42);
      let x = M;
      r.cells.forEach((c, i) => {
        const text = i < first.length ? (doc.splitTextToSize(c, widths[i] - 6)[0] ?? '') : c;
        doc.text(text, i < first.length ? x + 3 : x + widths[i] - 3, y + 11, { align: i < first.length ? 'left' : 'right' });
        x += widths[i];
      });
      y += 16;
    });
    doc.save(`${fileBase}_${byEmp ? 'employees' : groupBy}.pdf`);
  };

  const save = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  /* ---------------- UI ---------------- */
  const input = { height: 36, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 13, background: '#fff' };
  const label = { display: 'block', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' as const, marginBottom: 5 };
  const num = (v: number, c: (typeof COLS)[number]) => (
    <td key={c.key} style={{ textAlign: 'right', whiteSpace: 'nowrap', fontWeight: c.strong ? 700 : 400, color: c.minus && v ? '#b91c1c' : c.key === 'net' ? '#382665' : '#0f172a' }}>
      {v ? (c.minus ? '−' : '') + rs(v) : <span style={{ color: '#cbd5e1' }}>—</span>}
    </td>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="panel" style={{ padding: '14px 16px', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <span style={label}>Company</span>
          <select style={{ ...input, fontWeight: 700, minWidth: 200 }} value={companyId} onChange={e => setCompanyId(Number(e.target.value))}>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <span style={label}>Period</span>
          <select style={input} value={preset} onChange={e => usePreset(e.target.value as Preset)}>
            <option value="this-month">This month</option>
            <option value="last-month">Last month</option>
            <option value="this-quarter">This quarter</option>
            <option value="last-quarter">Last quarter</option>
            <option value="this-year">This year</option>
            <option value="last-year">Last year</option>
            <option value="custom">Custom…</option>
          </select>
        </div>
        {preset === 'custom' && (
          <>
            <div>
              <span style={label}>From</span>
              <input type="month" style={input} value={draft.from} onChange={e => setDraft(d => ({ ...d, from: e.target.value }))} />
            </div>
            <div>
              <span style={label}>To</span>
              <input type="month" style={input} value={draft.to} onChange={e => setDraft(d => ({ ...d, to: e.target.value }))} />
            </div>
            <button type="button" className="primary-btn" style={{ height: 36 }} onClick={applyCustom}>Apply</button>
          </>
        )}
        <div>
          <span style={label}>Group by</span>
          <select style={input} value={groupBy} onChange={e => setGroupBy(e.target.value as GroupBy)}>
            <option value="month">Month</option>
            <option value="quarter">Quarter</option>
            <option value="year">Year</option>
          </select>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <div>
            <span style={label}>File</span>
            <select style={input} value={format} onChange={e => setFormat(e.target.value as 'excel' | 'pdf')}>
              <option value="excel">Excel</option>
              <option value="pdf">PDF</option>
            </select>
          </div>
          <button type="button" className="primary-btn" style={{ height: 36 }} onClick={download} disabled={busy || loading || !records.length}>
            <Icon name="download" /> {busy ? 'Preparing…' : 'Download'}
          </button>
        </div>
      </section>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
        {[
          ['Net salary paid', total.net],
          ['Gross', total.gross],
          ['Support given', total.support],
          ['Loans recovered', total.loan],
        ].map(([l, v]) => (
          <div key={String(l)} className="panel" style={{ padding: '12px 16px', borderLeft: '4px solid #382665' }}>
            <small style={{ color: '#64748b', fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>{l}</small>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', marginTop: 4 }}>Rs {rs(Number(v))}</div>
          </div>
        ))}
      </section>

      <section className="panel table-panel">
        <div className="panel-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2>{companyName || 'Salary report'} · {rangeText(range.from, range.to)}</h2>
            <p>{loading ? 'Loading…' : error || `${peopleCount} employee${peopleCount === 1 ? '' : 's'} paid · processed payroll only`}</p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {view === 'employee' && (
              <input placeholder="Search employee…" value={search} onChange={e => setSearch(e.target.value)} style={{ ...input, width: 180 }} />
            )}
            <Tabs tabs={[{ key: 'company' as const, label: 'Company totals' }, { key: 'employee' as const, label: 'Per employee' }]} value={view} onChange={setView} />
          </div>
        </div>

        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                {view === 'company'
                  ? <><th>{groupWord}</th><th>Employees</th></>
                  : <><th>Employee</th><th>Months</th></>}
                {COLS.map(c => <th key={c.key} style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {!records.length && (
                <tr><td colSpan={COLS.length + 2} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                  {loading ? 'Loading…' : 'No processed payroll in this period.'}
                </td></tr>
              )}
              {view === 'company' && companyLines.map(l => (
                <tr key={l.label}>
                  <td><strong>{l.label}</strong></td>
                  <td>{l.count}</td>
                  {COLS.map(c => num(l.sums[c.key], c))}
                </tr>
              ))}
              {view === 'employee' && shownEmployees.map(e => (
                <Fragment key={e.id}>
                  <tr className="clickable-row" onClick={() => setOpenEmp(openEmp === e.id ? null : e.id)} title="Show periods">
                    <td>
                      <strong>{e.name}</strong>
                      <span style={{ display: 'block', fontSize: 11, color: '#64748b' }}>{[e.staffId, e.designation].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td>{e.months}</td>
                    {COLS.map(c => num(e.sums[c.key], c))}
                  </tr>
                  {openEmp === e.id && e.periods.map(p => (
                    <tr key={p.label} style={{ background: '#faf9fd' }}>
                      <td style={{ paddingLeft: 28, color: '#475569' }}>{p.label}</td>
                      <td />
                      {COLS.map(c => num(p.sums[c.key], c))}
                    </tr>
                  ))}
                </Fragment>
              ))}
              {records.length > 0 && (
                <tr style={{ borderTop: '2px solid #382665', background: '#f3f1f8' }}>
                  <td><strong>TOTAL</strong></td>
                  <td><strong>{view === 'company' ? peopleCount : ''}</strong></td>
                  {COLS.map(c => num(total[c.key], { ...c, strong: true }))}
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
