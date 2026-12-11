/**
 * Styled Excel attendance sheets (exceljs). Used by the "Employee attendance" download window.
 * Pure functions: pass in the ExcelJS module, a workbook and the reports from /api/attendance/daily.
 */
export type Day = {
  date: string;
  dayName: string;
  dayType: 'working' | 'weekend' | 'holiday';
  holidayName: string | null;
  leaveType: string | null;
  status: string;
  checkIn: number | null;
  checkOut: number | null;
  workedMinutes: number;
  lateMinutes: number;
  overtimeMinutes: number;
  punchCount: number;
  device: string | null;
  remarks: string;
};
export type Summary = {
  workingDays: number; present: number; onTime: number; late: number; halfDays: number; incomplete: number;
  absent: number; leave: number; holidays: number; weekends: number;
  totalWorkedMinutes: number; totalLateMinutes: number; totalOvertimeMinutes: number;
};
export type EmpReport = { id: number; code: string; name: string; company: string; designation: string; days: Day[]; summary: Summary };

const BRAND = 'FF382665';
const BRAND_LIGHT = 'FFEDE9F6';
const BORDER = 'FFE2E8F0';

const STATUS_STYLE: Record<string, { fill: string; font: string }> = {
  Present: { fill: 'FFDCFCE7', font: 'FF166534' },
  Late: { fill: 'FFFEF3C7', font: 'FF92400E' },
  'Half-Day': { fill: 'FFFFEDD5', font: 'FF9A3412' },
  Incomplete: { fill: 'FFFCE7F3', font: 'FF9D174D' },
  Absent: { fill: 'FFFEE2E2', font: 'FF991B1B' },
  Leave: { fill: 'FFDBEAFE', font: 'FF1E40AF' },
  Holiday: { fill: 'FFEDE9FE', font: 'FF5B21B6' },
  Weekend: { fill: 'FFF1F5F9', font: 'FF64748B' },
  Upcoming: { fill: 'FFF8FAFC', font: 'FF94A3B8' },
  'Not joined': { fill: 'FFF8FAFC', font: 'FF94A3B8' },
};

export const karachiToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const fmtTime = (ms: number | null) =>
  ms ? new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' }) : '';
const fmtHours = (min: number) => (min ? `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, '0')}m` : '');
export const fmtDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
export const safeFile = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, '_').slice(0, 60) || 'Employee';

const thin = { style: 'thin', color: { argb: BORDER } } as const;
const box = { top: thin, left: thin, bottom: thin, right: thin };

export type SheetContext = { from: string; to: string; companyLabel: string };

export function addEmployeeSheet(wb: any, r: EmpReport, sheetName: string, ctx: SheetContext) {
const { from, to } = ctx;
  const ws = wb.addWorksheet(sheetName, {
    properties: { defaultRowHeight: 18 },
    views: [{ state: 'frozen', ySplit: 8, showGridLines: false }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '8:8',
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: `&L${r.name} (${r.code})&RPage &P of &N` },
  });
  ws.columns = [
    { width: 14 }, { width: 7 }, { width: 13 }, { width: 12 }, { width: 12 }, { width: 11 },
    { width: 10 }, { width: 11 }, { width: 9 }, { width: 14 }, { width: 46 },
  ];
  const lastCol = 'K';

  // Title
  ws.mergeCells(`A1:${lastCol}1`);
  const title = ws.getCell('A1');
  title.value = `Attendance Report — ${r.company || 'Company'}`;
  title.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 30;

  ws.mergeCells(`A2:${lastCol}2`);
  const who = ws.getCell('A2');
  who.value = `${r.name}   ·   Code: ${r.code}${r.designation ? `   ·   ${r.designation}` : ''}`;
  who.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FF1E293B' } };
  who.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND_LIGHT } };
  who.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(2).height = 22;

  ws.mergeCells(`A3:${lastCol}3`);
  const period = ws.getCell('A3');
  period.value = `Period: ${fmtDate(from)} to ${fmtDate(to)}   ·   Office hours 9:00 AM – 6:00 PM (Pakistan time)   ·   Generated ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi' })}`;
  period.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  period.alignment = { indent: 1 };

  // Summary boxes (rows 5–6)
  const s = r.summary;
  const metrics: [string, string | number, string][] = [
    ['Working days', s.workingDays, 'FF334155'],
    ['Present', s.present, 'FF166534'],
    ['On time', s.onTime, 'FF166534'],
    ['Late', s.late, 'FF92400E'],
    ['Half days', s.halfDays, 'FF9A3412'],
    ['Incomplete', s.incomplete, 'FF9D174D'],
    ['Absent', s.absent, 'FF991B1B'],
    ['Leave', s.leave, 'FF1E40AF'],
    ['Hours worked', fmtHours(s.totalWorkedMinutes) || '0h', 'FF334155'],
    ['Late (total)', fmtHours(s.totalLateMinutes) || '0h', 'FF92400E'],
    ['Overtime', fmtHours(s.totalOvertimeMinutes) || '0h', 'FF5B21B6'],
  ];
  metrics.forEach(([label, value, color], i) => {
    const l = ws.getCell(5, i + 1);
    l.value = label;
    l.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF64748B' } };
    l.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
    l.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    l.border = box;
    const v = ws.getCell(6, i + 1);
    v.value = value;
    v.font = { name: 'Calibri', size: 14, bold: true, color: { argb: color } };
    v.alignment = { horizontal: 'center', vertical: 'middle' };
    v.border = box;
  });
  ws.getRow(5).height = 20;
  ws.getRow(6).height = 26;

  // Table header (row 8)
  const headers = ['Date', 'Day', 'Status', 'Check-in', 'Check-out', 'Worked', 'Late (min)', 'Overtime', 'Punches', 'Device', 'Remarks'];
  const hr = ws.getRow(8);
  headers.forEach((h, i) => {
    const c = hr.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
    c.alignment = { horizontal: i >= 10 ? 'left' : 'center', vertical: 'middle' };
    c.border = box;
  });
  hr.height = 22;
  ws.autoFilter = { from: 'A8', to: `${lastCol}8` };

  // Rows
  r.days.forEach((d, idx) => {
    const row = ws.getRow(9 + idx);
    const values = [
      fmtDate(d.date), d.dayName, d.status, fmtTime(d.checkIn), fmtTime(d.checkOut), fmtHours(d.workedMinutes),
      d.lateMinutes || '', fmtHours(d.overtimeMinutes), d.punchCount || '', d.device || '',
      d.remarks || (d.status === 'Weekend' ? 'Weekly off' : ''),
    ];
    const offDay = d.dayType !== 'working' && !d.punchCount;
    const zebra = idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC';
    values.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 11, color: { argb: offDay ? 'FF94A3B8' : 'FF1E293B' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: offDay ? 'FFF1F5F9' : zebra } };
      c.alignment = { horizontal: i >= 9 ? 'left' : 'center', vertical: 'middle', wrapText: i === 10 };
      c.border = box;
    });
    const st = STATUS_STYLE[d.status];
    if (st) {
      const c = row.getCell(3);
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.fill } };
      c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: st.font } };
    }
    if (d.lateMinutes) row.getCell(7).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFB45309' } };
    if (d.status === 'Incomplete' || (!d.checkOut && d.checkIn && d.remarks.includes('No check-out'))) {
      row.getCell(d.checkIn ? 5 : 4).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE4E6' } };
    }
  });

  // Legend under the table
  const legendRow = 9 + r.days.length + 1;
  ws.mergeCells(`A${legendRow}:${lastCol}${legendRow}`);
  const legend = ws.getCell(`A${legendRow}`);
  legend.value = 'Late = check-in after 9:00 AM + grace period (Shift settings) · Half-Day = check-in after the company half-day time · Incomplete = missing check-in or check-out (counted as absent unless HR corrects it) · '
    + 'Worked = check-out − check-in − 1h break · Overtime = time after 6:00 PM · Repeat scans within 5 minutes are ignored.';
  legend.font = { name: 'Calibri', size: 9, italic: true, color: { argb: 'FF64748B' } };
  legend.alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(legendRow).height = 30;
  return ws;
}

export function addSummarySheet(wb: any, reports: EmpReport[], sheetNames: string[], ctx: SheetContext) {
const { from, to } = ctx;
  const ws = wb.addWorksheet('Summary', {
    views: [{ state: 'frozen', ySplit: 4, showGridLines: false }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4' },
  });
  const headers = ['Employee', 'Code', 'Company', 'Working days', 'Present', 'On time', 'Late', 'Half days', 'Incomplete', 'Absent', 'Leave', 'Hours worked', 'Late (total)', 'Overtime'];
  ws.columns = [{ width: 28 }, { width: 14 }, { width: 22 }, ...headers.slice(3).map(() => ({ width: 12 }))];
  ws.mergeCells('A1:N1');
  const t = ws.getCell('A1');
  t.value = `Attendance Summary — ${ctx.companyLabel}`;
  t.font = { name: 'Calibri', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  t.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
  t.alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 30;
  ws.mergeCells('A2:N2');
  const p = ws.getCell('A2');
  p.value = `Period: ${fmtDate(from)} to ${fmtDate(to)}   ·   ${reports.length} employee(s)   ·   Click a name to open that employee's sheet`;
  p.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
  p.alignment = { indent: 1 };

  const hr = ws.getRow(4);
  headers.forEach((h, i) => {
    const c = hr.getCell(i + 1);
    c.value = h;
    c.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
    c.alignment = { horizontal: i < 3 ? 'left' : 'center', vertical: 'middle', wrapText: true };
    c.border = box;
  });
  hr.height = 30;
  ws.autoFilter = { from: 'A4', to: 'N4' };

  reports.forEach((r, idx) => {
    const s = r.summary;
    const row = ws.getRow(5 + idx);
    const vals = [r.name, r.code, r.company, s.workingDays, s.present, s.onTime, s.late, s.halfDays, s.incomplete, s.absent, s.leave,
      fmtHours(s.totalWorkedMinutes) || '0h', fmtHours(s.totalLateMinutes) || '0h', fmtHours(s.totalOvertimeMinutes) || '0h'];
    vals.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v;
      c.font = { name: 'Calibri', size: 11, color: { argb: 'FF1E293B' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 0 ? 'FFFFFFFF' : 'FFF8FAFC' } };
      c.alignment = { horizontal: i < 3 ? 'left' : 'center', vertical: 'middle' };
      c.border = box;
    });
    const nameCell = row.getCell(1);
    nameCell.value = { text: r.name, hyperlink: `#'${sheetNames[idx].replace(/'/g, "''")}'!A1` };
    nameCell.font = { name: 'Calibri', size: 11, bold: true, underline: true, color: { argb: 'FF2563EB' } };
    if (s.absent) row.getCell(10).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF991B1B' } };
    if (s.late) row.getCell(7).font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF92400E' } };
  });
}

export function sheetNameFor(r: EmpReport, used: Set<string>) {
  const base = `${r.name} ${r.code}`.replace(/[\[\]:*?/\\']/g, '').trim().slice(0, 31) || `Employee ${r.id}`;
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase()) || name.toLowerCase() === 'summary') {
    const suffix = ` (${n++})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

