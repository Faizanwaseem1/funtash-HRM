'use client';

/**
 * Payslip preview + print. Shows ONLY real data from the payroll engine (no placeholder bank account,
 * CNIC, role or "30 paid" text). The same HTML is used for the on-screen preview and the printed PDF.
 */
import { companyLogoSrc, getCompanyDetails } from '@/app/types/hrm';

export type PayslipData = {
  employeeId: number;
  employeeName: string;
  /** Admin-set Employee ID. */
  employeeCode: string;
  company?: string;
  /** From the Companies page, sent by the server with the payslip. */
  companyLogoUrl?: string | null;
  companyAddress?: string;
  companyWebsite?: string;
  designation?: string;
  department?: string;
  joinedAt?: string | null;
  cnic?: string;
  status: string;
  processedAt?: number | null;
  basicSalary: number;
  accommodation: number;
  bonus: number;
  bonusReason?: string | null;
  compensation?: number;
  compensationReason?: string | null;
  overtimeHours?: string;
  configuredAllowances?: number;
  configuredDeductions?: number;
  taxDeduction?: number;
  overtimePay?: number;
  componentBreakdown?: { name: string; kind: string; amount: number; taxable?: boolean }[];
  providentFund: number;
  lateDeduction: number;
  halfDayDeduction?: number;
  absentDeduction?: number;
  notJoinedDeduction?: number;
  calculatedDeduction?: number;
  attendanceDeduction: number;
  deductionOverride?: number | null;
  adjustmentReason?: string | null;
  /** Loan installments taken this month. */
  loanDeduction?: number;
  loanDetails?: { loanId: number; reason: string; kind?: string; amount: number; total: number; remaining: number }[];
  /** Non-repayable support (e.g. Welcome bonus) added to this month's salary. */
  supportAmount?: number;
  supportDetails?: { id: number; reason: string; amount: number }[];
  netSalary: number;
  dailyRate: number;
  calendarDays?: number;
  workingDays?: number;
  presentDays?: number;
  totalLateDays?: number;
  totalLateMinutes?: number;
  totalHalfDays?: number;
  absentDays?: number;
  incompleteDays?: number;
  leaveDays?: number;
  paidLeaveDays?: number;
  unpaidLeaveDays?: number;
  holidayDays?: number;
  weekendDays?: number;
  notJoinedDays?: number;
  correctedDays?: number;
  paidDays?: number;
  graceMinutes?: number;
  halfDayTime?: string;
  halfDayGraceMinutes?: number;
  shiftStart?: string;
  shiftEnd?: string;
  divisorDays?: number;
  rounding?: 'nearest_rupee' | 'two_decimals';
  deductedDays?: { date: string; dayName: string; kind: string; label: string; amount: number }[];
};

const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rs = (n: number) => `Rs ${(Number(n) || 0).toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

function amountInWords(amount: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen',
    'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (n: number) => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? '-' + ones[n % 10] : ''}`);
  const three = (n: number) => `${n >= 100 ? ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 ? ' ' : '') : ''}${n % 100 ? two(n % 100) : ''}`;
  let n = Math.round(Math.abs(amount));
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (n) parts.push(three(n));
  return parts.join(' ');
}

function monthLabel(month: string) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function fmtDate(ymd?: string | null) {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '—';
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function payslipHtml(p: PayslipData, month: string, forPrint: boolean) {
  // The employee's own company (logo/address/website from the Companies page). Falls back to the
  // company list loaded at login, then to an initials badge, never to another company's logo.
  const base = getCompanyDetails(p.company);
  const info = {
    ...base,
    name: p.company || base.name,
    logo: p.companyLogoUrl || base.logo,
    location: p.companyAddress || base.location,
    website: p.companyWebsite || base.website,
  };
  const logo = companyLogoSrc(info, forPrint);
  const comp = Number(p.compensation || 0);
  const configuredAllowances = Number(p.configuredAllowances || 0);
  const overtimePay = Number(p.overtimePay || 0);
  const configuredDeductions = Number(p.configuredDeductions || 0);
  const taxDeduction = Number(p.taxDeduction || 0);
  const support = Number(p.supportAmount || 0);
  const gross = p.basicSalary + p.accommodation + configuredAllowances + p.bonus + comp + overtimePay + support;
  const half = Number(p.halfDayDeduction || 0);
  const absent = Number(p.absentDeduction || 0);
  const unpaidLeave = (p.deductedDays || []).filter(d => d.kind === 'unpaid_leave').reduce((sum, d) => sum + d.amount, 0);
  const notJoined = Number(p.notJoinedDeduction || 0);
  const calculated = p.calculatedDeduction ?? p.lateDeduction + half + absent + unpaidLeave + notJoined;
  const adjustment = p.attendanceDeduction - calculated; // negative = waived / reduced
  const loanDed = Number(p.loanDeduction || 0);
  const totalDed = p.providentFund + configuredDeductions + taxDeduction + p.attendanceDeduction + loanDed;
  const processed = p.status === 'processed';
  const absentCount = Number(p.absentDays || 0) + Number(p.incompleteDays || 0);

  const metaRow = (label: string, value: string) =>
    `<div class="meta"><span>${esc(label)}</span><b>${esc(value || '—')}</b></div>`;
  const line = (label: string, value: number, note?: string, cls = '') =>
    `<tr class="${cls}"><td>${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</td><td class="amt">${rs(value)}</td></tr>`;

  const earnings = [
    line('Basic salary', p.basicSalary),
    p.accommodation ? line('Accommodation', p.accommodation) : '',
    configuredAllowances ? line('Configured allowances', configuredAllowances,
      (p.componentBreakdown || []).filter(c => c.kind === 'allowance').map(c => `${c.name}: ${rs(c.amount)}`).join(' · ')) : '',
    p.bonus ? line('Bonus', p.bonus, p.bonusReason || '') : '',
    comp ? line('Compensation', comp, p.compensationReason || '') : '',
    overtimePay ? line('Configured overtime', overtimePay, p.overtimeHours || '') : '',
    ...(p.supportDetails && p.supportDetails.length
      ? p.supportDetails.map(s => line(`Support (${s.reason})`, s.amount, 'Not repaid'))
      : support ? [line('Support', support, 'Not repaid')] : []),
  ].join('');

  const deductions = [
    p.providentFund ? line('Provident fund', p.providentFund) : '',
    configuredDeductions ? line('Configured deductions', configuredDeductions,
      (p.componentBreakdown || []).filter(c => c.kind === 'deduction').map(c => `${c.name}: ${rs(c.amount)}`).join(' · ')) : '',
    taxDeduction ? line('Tax', taxDeduction, (p.componentBreakdown || []).filter(c => c.kind === 'tax').map(c => `${c.name}: ${rs(c.amount)}`).join(' · ')) : '',
    p.lateDeduction ? line('Late arrivals', p.lateDeduction, `${p.totalLateDays || 0} day(s), ${p.totalLateMinutes || 0} min after ${p.shiftStart || '09:00'} + ${p.graceMinutes ?? 15} min grace`) : '',
    half ? line('Half days', half, `${p.totalHalfDays || 0} day(s) after ${p.halfDayTime || '13:00'}${p.halfDayGraceMinutes ? ` + ${p.halfDayGraceMinutes} min grace` : ''}`) : '',
    absent ? line('Absent / missing punch', absent, `${absentCount} day(s)`) : '',
    unpaidLeave ? line('Unpaid leave', unpaidLeave, `${p.unpaidLeaveDays || 0} day(s)`) : '',
    notJoined ? line('Before joining date', notJoined, `${p.notJoinedDays || 0} day(s)`) : '',
    adjustment !== 0 ? line(adjustment < 0 ? 'Deduction waived by HR' : 'Deduction adjusted by HR', adjustment, p.adjustmentReason || '', adjustment < 0 ? 'good' : '') : '',
    ...(p.loanDetails && p.loanDetails.length
      ? p.loanDetails.filter(l => l.amount > 0).map(l => line(`${l.kind === 'support' ? 'Support' : 'Loan'} installment (${l.reason})`, l.amount, `${l.kind === 'support' ? 'Support' : 'Loan'} ${rs(l.total)} · ${rs(l.remaining)} remaining`))
      : loanDed ? [line('Loan installment', loanDed)] : []),
  ].join('') || `<tr><td colspan="2" class="none">No deductions</td></tr>`;

  const days = (p.deductedDays || []).map(d =>
    `<tr><td>${esc(fmtDate(d.date))} <span class="dn">${esc(d.dayName)}</span></td><td>${esc(d.label)}</td><td class="amt">${rs(d.amount)}</td></tr>`).join('');

  const att = [
    ['Days in month', p.calendarDays], ['Working days', p.workingDays], ['Present', p.presentDays], ['Late', p.totalLateDays],
    ['Half days', p.totalHalfDays], ['Absent / incomplete', absentCount], ['Paid leave', p.paidLeaveDays],
    ['Unpaid leave', p.unpaidLeaveDays], ['Holidays', p.holidayDays], ['Weekends', p.weekendDays], ['Paid days', p.paidDays],
  ].map(([l, v]) => `<div class="att"><span>${esc(l)}</span><b>${v == null ? '—' : esc(Number(v) % 1 ? Number(v).toFixed(1) : v)}</b></div>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>Payslip ${esc(p.employeeCode)} ${esc(month)}</title>
<style>
  *{box-sizing:border-box} body{margin:0;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0a0a0a;background:${forPrint ? '#fff' : '#f1f5f9'}}
  .page{max-width:820px;margin:${forPrint ? '0 auto' : '18px auto'};background:#fff;border-radius:${forPrint ? '0' : '14px'};overflow:hidden;box-shadow:${forPrint ? 'none' : '0 10px 30px rgba(15,23,42,.12)'}}
  .head{display:flex;justify-content:space-between;align-items:center;padding:22px 28px;background:#0a0a0a;color:#fff;border-bottom:4px solid #16a34a}
  .brand{display:flex;gap:12px;align-items:center} .brand img{width:46px;height:46px;border-radius:10px;background:#fff;object-fit:contain;padding:3px}
  .brand b{font-size:17px;display:block} .brand span{font-size:12px;opacity:.8}
  .title{text-align:right} .title b{font-size:22px;display:block;letter-spacing:.3px} .title span{font-size:12px;opacity:.85}
  .status{display:inline-block;margin-top:6px;padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700;background:${processed ? '#16a34a' : 'transparent'};border:1px solid ${processed ? '#16a34a' : '#ffffff'};color:#fff}
  .body{padding:22px 28px}
  .metas{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 18px;margin-bottom:18px}
  .meta span{display:block;font-size:10.5px;color:#6b7280;text-transform:uppercase;letter-spacing:.5px} .meta b{font-size:13.5px;color:#0a0a0a}
  .atts{display:grid;grid-template-columns:repeat(8,1fr);gap:6px;margin-bottom:18px}
  .att{background:#fff;border:1px solid #e5e7eb;border-top:3px solid #16a34a;border-radius:8px;padding:7px 6px;text-align:center}
  .att span{display:block;font-size:9.5px;color:#64748b;line-height:1.2} .att b{font-size:15px}
  .cols{display:grid;grid-template-columns:1fr 1fr;gap:18px}
  h3{margin:0 0 6px;font-size:13px;text-transform:uppercase;letter-spacing:.6px} h3.earn{color:#15803d} h3.ded{color:#0a0a0a}
  table{width:100%;border-collapse:collapse;font-size:13px} td{padding:7px 4px;border-bottom:1px solid #f1f5f9;vertical-align:top}
  td small{display:block;color:#64748b;font-size:11px} td.amt{text-align:right;white-space:nowrap;font-weight:600}
  tr.good td.amt{color:#15803d} td.none{color:#94a3b8;text-align:center}
  tr.total td{border-top:2px solid #0a0a0a;border-bottom:0;font-weight:800}
  .net{margin-top:18px;display:flex;justify-content:space-between;align-items:center;background:#0a0a0a;color:#fff;border-radius:12px;padding:14px 20px;border-left:6px solid #16a34a}
  .net span{font-size:12px;opacity:.85;display:block} .net b{font-size:26px;color:#4ade80} .net i{font-size:11.5px;opacity:.85;display:block;font-style:normal;margin-top:2px}
  .days{margin-top:18px} .days td{font-size:12px} .dn{color:#94a3b8;font-size:11px}
  .foot{padding:12px 28px 18px;font-size:10.5px;color:#94a3b8;border-top:1px solid #f1f5f9}
  @media print{body{background:#fff}.page{box-shadow:none;margin:0;border-radius:0}}
</style></head><body><div class="page">
  <div class="head">
    <div class="brand"><img src="${esc(logo)}" alt=""><div><b>${esc(info.name || p.company || 'Company')}</b><span>${esc(info.location || info.website || '')}</span></div></div>
    <div class="title"><span>PAYSLIP</span><b>${esc(monthLabel(month))}</b><div class="status">${processed ? 'Processed' : 'Draft — not final'}</div></div>
  </div>
  <div class="body">
    <div class="metas">
      ${metaRow('Employee', p.employeeName)}${metaRow('Employee ID', p.employeeCode)}${metaRow('Designation', p.designation || '')}
      ${metaRow('Department', p.department || '')}${metaRow('Joined', fmtDate(p.joinedAt))}${metaRow('CNIC', p.cnic || '')}
    </div>
    <div class="atts">${att}</div>
    <div class="cols">
      <div><h3 class="earn">Earnings</h3><table>${earnings}<tr class="total"><td>Total earnings</td><td class="amt">${rs(gross)}</td></tr></table></div>
      <div><h3 class="ded">Deductions</h3><table>${deductions}<tr class="total"><td>Total deductions</td><td class="amt">${rs(totalDed)}</td></tr></table></div>
    </div>
    <div class="net"><div><span>Net pay</span><i>${esc(amountInWords(p.netSalary))} Rupees only</i></div><b>${rs(p.netSalary)}</b></div>
    ${days ? `<div class="days"><h3 class="ded">Deducted days</h3><table>${days}</table></div>` : ''}
  </div>
  <div class="foot">Daily rate = basic ÷ ${esc(p.calendarDays ?? '')} days = ${rs(p.dailyRate)}. Weekends, holidays and approved leave are paid.
    ${processed && p.processedAt ? `Processed ${esc(new Date(p.processedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi' }))}.` : 'Draft: amounts can still change until payroll is processed.'}
    Generated by the HRM.</div>
</div></body></html>`;
}

export function Payslip({
  slip,
  month,
  onClose,
  onWaive,
}: {
  slip: PayslipData;
  month: string;
  onClose: () => void;
  onWaive?: () => void;
}) {
  const print = () => {
    const w = window.open('', '_blank', 'width=900,height=900');
    if (!w) {
      window.alert('Please allow pop-ups for this site to print the payslip.');
      return;
    }
    w.document.open();
    w.document.write(payslipHtml(slip, month, true));
    w.document.close();
    // Print once, after the page (and the company logo) has loaded; fallback after 3 s.
    let printed = false;
    const go = () => {
      if (printed) return;
      printed = true;
      try { w.focus(); w.print(); } catch { /* window closed */ }
    };
    w.onload = go;
    setTimeout(go, 3000);
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 9999 }} onMouseDown={e => { if (e.currentTarget === e.target) onClose(); }}>
      <div className="modal" style={{ maxWidth: 880, width: '100%', maxHeight: '94vh', display: 'flex', flexDirection: 'column' }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">PAYSLIP — {slip.status === 'processed' ? 'PROCESSED' : 'DRAFT'}</p>
            <h2 style={{ fontSize: 16 }}>{slip.employeeName} · {monthLabel(month)}</h2>
          </div>
          <button type="button" className="modal-close-btn" aria-label="Close" onClick={onClose}>×</button>
        </div>
        <iframe title="Payslip" srcDoc={payslipHtml(slip, month, false)} sandbox="allow-same-origin"
          style={{ border: 0, width: '100%', flex: 1, minHeight: '68vh', background: '#f1f5f9' }} />
        <div className="modal-footer" style={{ justifyContent: 'space-between' }}>
          <div>
            {onWaive && slip.status !== 'processed' && (
              <button type="button" className="secondary-btn" onClick={onWaive}>
                Waive / adjust deductions
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="secondary-btn" onClick={onClose}>Close</button>
            <button type="button" className="primary-btn" onClick={print}>Print / Save as PDF</button>
          </div>
        </div>
      </div>
    </div>
  );
}
