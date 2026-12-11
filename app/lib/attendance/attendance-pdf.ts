/**
 * Attendance PDF for a date range (Attendance → Employee Inspector → "Download PDF").
 * Real text PDF (sharp, searchable, small), upright A4. One employee per section; each employee starts on a new page.
 * Input = the `employees` array returned by /api/attendance/daily.
 */

export type PdfDay = {
  date: string;
  dayName: string;
  status: string;
  checkIn: number | null;
  checkOut: number | null;
  workedMinutes: number;
  lateMinutes: number;
  remarks: string;
  correction?: { kind: string } | null;
};

export type PdfEmployee = {
  code: string;
  name: string;
  /** '' / undefined when the employee has no profile photo. */
  photoUrl?: string;
  company: string;
  designation: string;
  rules?: { graceMinutes: number; shiftStart: string; shiftEnd: string; halfDayTime: string };
  days: PdfDay[];
  summary: {
    workingDays: number; present: number; onTime: number; late: number; halfDays: number; incomplete: number;
    absent: number; leave: number; holidays: number; weekends: number; totalWorkedMinutes: number; totalLateMinutes: number;
  };
};

const PURPLE: [number, number, number] = [56, 38, 101]; // #382665
const RED: [number, number, number] = [228, 31, 40];    // #E41F28
const INK: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [100, 116, 139];
const LINE: [number, number, number] = [226, 232, 240];

const STATUS_COLOR: Record<string, [number, number, number]> = {
  Present: [21, 128, 61],
  Late: [180, 83, 9],
  'Half-Day': [180, 83, 9],
  Incomplete: [185, 28, 28],
  Absent: [185, 28, 28],
  Leave: [3, 105, 161],
  Holiday: [3, 105, 161],
  Weekend: [100, 116, 139],
  Upcoming: [148, 163, 184],
  'Not joined': [148, 163, 184],
};

const time = (ms: number | null) =>
  ms ? new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' }) : '-';
const hm = (m: number) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '-');
const pretty = (d: string) =>
  new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** Standard PDF fonts only know basic Latin; replace typographic characters. */
const ascii = (s: string) => String(s ?? '').replace(/[–—]/g, '-').replace(/[·•]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E]/g, '');

/** Loads an employee photo URL as a JPEG data URL for jsPDF ('' if unavailable). */
async function photoData(url?: string): Promise<string> {
  if (!url) return '';
  try {
    const blob = await fetch(url, { credentials: 'same-origin' }).then(r => (r.ok ? r.blob() : null));
    if (!blob) return '';
    return await new Promise<string>(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

export async function downloadAttendancePdf(opts: {
  employees: PdfEmployee[];
  from: string;
  to: string;
  title?: string;
  fileName: string;
}) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 12;
  const generated = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
  const period = opts.from === opts.to ? pretty(opts.from) : `${pretty(opts.from)} to ${pretty(opts.to)}`;
  const photos = new Map<PdfEmployee, string>();
  await Promise.all(opts.employees.map(async e => { const d = await photoData(e.photoUrl); if (d) photos.set(e, d); }));

  // Table columns (mm)
  const cols = [
    { key: 'date', label: 'Date', w: 24 },
    { key: 'day', label: 'Day', w: 11 },
    { key: 'in', label: 'Check-in', w: 20 },
    { key: 'out', label: 'Check-out', w: 20 },
    { key: 'worked', label: 'Worked', w: 17 },
    { key: 'status', label: 'Status', w: 27 },
    { key: 'notes', label: 'Notes', w: W - 2 * M - (24 + 11 + 20 + 20 + 17 + 27) },
  ];

  let y = M;

  const tableHeader = () => {
    pdf.setFillColor(241, 245, 249);
    pdf.rect(M, y, W - 2 * M, 7, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(...INK);
    let x = M + 2;
    for (const c of cols) {
      pdf.text(c.label.toUpperCase(), x, y + 4.7);
      x += c.w;
    }
    y += 7;
  };

  const pageTop = (emp: PdfEmployee, continued: boolean) => {
    // Header band
    pdf.setFillColor(...PURPLE);
    pdf.rect(0, 0, W, continued ? 14 : 30, 'F');
    pdf.setFillColor(...RED);
    pdf.rect(0, continued ? 14 : 30, W, 1.2, 'F');
    pdf.setTextColor(255, 255, 255);
    if (continued) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.text(ascii(`${emp.name} (${emp.code})`), M, 9);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.text(ascii(`${opts.title || 'Attendance Report'} - ${period} (continued)`), W - M, 9, { align: 'right' });
      y = 21;
      return;
    }
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.text(ascii((emp.company || '').toUpperCase()), M, 9);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(16);
    pdf.text(ascii(opts.title || 'Attendance Report'), M, 18);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(ascii(period), M, 24.5);
    // Profile photo (top right) — text moves left of it.
    const photo = photos.get(emp);
    let RX = W - M;
    if (photo) {
      const sz = 22;
      try {
        pdf.setFillColor(255, 255, 255);
        pdf.rect(W - M - sz - 0.8, 3.2, sz + 1.6, sz + 1.6, 'F');
        pdf.addImage(photo, W - M - sz, 4, sz, sz);
        RX = W - M - sz - 4;
      } catch { /* unreadable image: skip it */ }
    }
    pdf.setTextColor(255, 255, 255);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12);
    pdf.text(ascii(emp.name), RX, 13, { align: 'right' });
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.text(ascii([emp.code, emp.designation].filter(Boolean).join(' - ')), RX, 19, { align: 'right' });
    if (emp.rules) {
      pdf.text(ascii(`Shift ${emp.rules.shiftStart}-${emp.rules.shiftEnd} - grace ${emp.rules.graceMinutes} min`), RX, 24.5, { align: 'right' });
    }
    y = 37;

    // Summary boxes
    const s = emp.summary;
    const boxes: [string, string, [number, number, number]][] = [
      ['Working days', String(s.workingDays), INK],
      ['Present', String(s.present - s.halfDays / 2), [21, 128, 61]], // half day counts as 1/2 (half-day pay)
      ['Late', `${s.late} (${s.totalLateMinutes}m)`, [180, 83, 9]],
      ['Half-days', String(s.halfDays), [180, 83, 9]],
      ['Absent', String(s.absent + s.incomplete), [185, 28, 28]],
      ['Leave', String(s.leave), [3, 105, 161]],
      ['Worked', hm(s.totalWorkedMinutes), INK],
    ];
    const bw = (W - 2 * M - (boxes.length - 1) * 2) / boxes.length;
    boxes.forEach(([label, value, color], i) => {
      const bx = M + i * (bw + 2);
      pdf.setDrawColor(...LINE);
      pdf.setFillColor(255, 255, 255);
      pdf.roundedRect(bx, y, bw, 14, 1.5, 1.5, 'FD');
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.8);
      pdf.setTextColor(...MUTED);
      pdf.text(label.toUpperCase(), bx + 2, y + 4.5);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10.5);
      pdf.setTextColor(...color);
      pdf.text(value, bx + 2, y + 11);
    });
    y += 19;
    if (s.incomplete) {
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...MUTED);
      pdf.text(`Absent includes ${s.incomplete} day(s) with a missing check-in or check-out that HR has not corrected.`, M, y);
      y += 4;
    }
  };

  opts.employees.forEach((emp, ei) => {
    if (ei > 0) pdf.addPage();
    pageTop(emp, false);
    tableHeader();

    emp.days.forEach((d, i) => {
      const notes = ascii([d.correction ? 'HR corrected' : '', d.remarks].filter(Boolean).join(' - '));
      pdf.setFontSize(7.5);
      const noteLines = pdf.splitTextToSize(notes, cols[6].w - 3).slice(0, 2) as string[];
      const rowH = Math.max(6.2, 3 + noteLines.length * 3.3);

      if (y + rowH > H - 14) {
        pdf.addPage();
        pageTop(emp, true);
        tableHeader();
      }
      if (i % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(M, y, W - 2 * M, rowH, 'F');
      }
      const weekendish = d.status === 'Weekend' || d.status === 'Holiday' || d.status === 'Upcoming';
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(...(weekendish ? MUTED : INK));
      const cells = [pretty(d.date), d.dayName, time(d.checkIn), time(d.checkOut), hm(d.workedMinutes)];
      let x = M + 2;
      cells.forEach((v, ci) => {
        pdf.text(ascii(v), x, y + 4.2);
        x += cols[ci].w;
      });
      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(...(STATUS_COLOR[d.status] || INK));
      pdf.text(ascii(d.status + (d.lateMinutes ? ` (${d.lateMinutes}m)` : '')), x, y + 4.2);
      x += cols[5].w;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...MUTED);
      noteLines.forEach((line, li) => pdf.text(line, x, y + 4.2 + li * 3.3));
      pdf.setDrawColor(...LINE);
      pdf.line(M, y + rowH, W - M, y + rowH);
      y += rowH;
    });
  });

  // Footer on every page
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(...MUTED);
    pdf.text(ascii(`Generated ${generated} by HRM from biometric punches, HR corrections, leave and holidays.`), M, H - 7);
    pdf.text(`Page ${p} of ${pages}`, W - M, H - 7, { align: 'right' });
  }

  pdf.save(opts.fileName.toLowerCase().endsWith('.pdf') ? opts.fileName : `${opts.fileName}.pdf`);
}

/* ------------------------------------------------------------------ company grid (all employees x days) */

/** Short codes for the grid (standard PDF fonts have no ✓ / ✗). */
export const GRID_CODE: Record<string, { code: string; color: [number, number, number] }> = {
  Present: { code: 'P', color: [21, 128, 61] },
  Late: { code: 'LT', color: [180, 83, 9] },
  'Half-Day': { code: 'HD', color: [37, 99, 235] },
  Leave: { code: 'LV', color: [124, 58, 237] },
  Holiday: { code: 'H', color: [217, 119, 6] },
  Absent: { code: 'A', color: [220, 38, 38] },
  Incomplete: { code: 'M', color: [220, 38, 38] },
  Weekend: { code: 'W', color: [148, 163, 184] },
  Upcoming: { code: '', color: [148, 163, 184] },
  'Not joined': { code: '-', color: [148, 163, 184] },
};

/** Landscape A4: one row per employee, one column per day (31 days per page width; longer ranges continue). */
export async function downloadAttendanceGridPdf(opts: {
  employees: PdfEmployee[];
  from: string;
  to: string;
  company: string;
  fileName: string;
}) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  const M = 8;
  const nameW = 46, statW = 56;
  const dates = opts.employees[0]?.days.map(d => d.date) ?? [];
  const period = opts.from === opts.to ? pretty(opts.from) : `${pretty(opts.from)} to ${pretty(opts.to)}`;
  const generated = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
  const rowH = 6;

  const dayBlocks: string[][] = [];
  for (let i = 0; i < dates.length; i += 31) dayBlocks.push(dates.slice(i, i + 31));
  if (!dayBlocks.length) dayBlocks.push([]);

  let first = true;
  for (const block of dayBlocks) {
    const cellW = Math.min(8, (W - 2 * M - nameW - statW) / Math.max(1, block.length));
    let y = 0;
    const header = () => {
      if (!first) pdf.addPage();
      first = false;
      pdf.setFillColor(...PURPLE);
      pdf.rect(0, 0, W, 18, 'F');
      pdf.setFillColor(...RED);
      pdf.rect(0, 18, W, 1, 'F');
      pdf.setTextColor(255, 255, 255);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(13);
      pdf.text(ascii(`Attendance - ${opts.company}`), M, 9);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8.5);
      pdf.text(ascii(period), M, 14.5);
      pdf.text('P Present  LT Late  HD Half day  LV Leave  H Holiday  A Absent  M Missing punch  W Weekend', W - M, 14.5, { align: 'right' });
      y = 24;
      pdf.setFillColor(241, 245, 249);
      pdf.rect(M, y, W - 2 * M, 7, 'F');
      pdf.setTextColor(...INK);
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.5);
      pdf.text('EMPLOYEE', M + 2, y + 4.7);
      pdf.text('STATS', M + nameW + 1, y + 4.7);
      block.forEach((d, i) => pdf.text(d.slice(8), M + nameW + statW + i * cellW + cellW / 2, y + 4.7, { align: 'center' }));
      y += 7;
    };
    header();

    opts.employees.forEach((emp, ei) => {
      if (y + rowH > H - 10) header();
      if (ei % 2 === 1) {
        pdf.setFillColor(248, 250, 252);
        pdf.rect(M, y, W - 2 * M, rowH, 'F');
      }
      const s = emp.summary;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.5);
      pdf.setTextColor(...INK);
      pdf.text(ascii(emp.name).slice(0, 30), M + 2, y + 4);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(6.8);
      pdf.setTextColor(...MUTED);
      pdf.text(`WD ${s.workingDays}  P ${s.present - s.halfDays / 2}  HD ${s.halfDays}  A ${s.absent + s.incomplete}  LT ${s.late}  LV ${s.leave}`, M + nameW + 1, y + 4);
      const byDate = new Map(emp.days.map(d => [d.date, d]));
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7);
      block.forEach((date, i) => {
        const g = GRID_CODE[byDate.get(date)?.status ?? 'Upcoming'] ?? GRID_CODE.Upcoming;
        if (!g.code) return;
        pdf.setTextColor(...g.color);
        pdf.text(g.code, M + nameW + statW + i * cellW + cellW / 2, y + 4, { align: 'center' });
      });
      pdf.setDrawColor(...LINE);
      pdf.line(M, y + rowH, W - M, y + rowH);
      y += rowH;
    });
  }

  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(...MUTED);
    pdf.text(ascii(`Generated ${generated} by Funtash HRM. WD = working days, P = present (half day = 1/2), HD = half days, A = absent, LT = late, LV = leave.`), M, H - 4);
    pdf.text(`Page ${p} of ${pages}`, W - M, H - 4, { align: 'right' });
  }
  pdf.save(opts.fileName.toLowerCase().endsWith('.pdf') ? opts.fileName : `${opts.fileName}.pdf`);
}
