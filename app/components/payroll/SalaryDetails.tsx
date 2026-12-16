'use client';

import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { EmployeeAvatar } from '@/app/components/common/PhotoPicker';
import { Icon, StatusBadge } from '@/app/components/common/ui-kit';
import { getCompanyBadge } from '@/app/components/common/CompanyBadge';
import { downloadHtmlAsPdf } from '@/app/lib/htmlToPdf';
import { payslipHtml, type PayslipData } from './Payslip';
import {
  ACTION_LABELS,
  formatAuditValue,
  getAmountInWords,
  initialsOf,
  type HistoryEntry,
  type PayrollItem,
  type SalaryEntry,
} from './payrollTypes';

const pkr = (n: number | null | undefined) =>
  `PKR ${(Number(n) || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const num = (n: number | null | undefined) =>
  (Number(n) || 0).toLocaleString('en-PK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function monthLabel(month: string) {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function SalaryDetails({
  item,
  month,
  graceMinutes,
  onBack,
  onRefresh,
  onOpenSalaryModal,
  onOpenLoans,
  onOpenCompensation,
  onOpenBreakdown,
  onOpenWaiveModal,
  onOpenPayslip,
  flash,
}: {
  item: PayrollItem;
  month: string;
  graceMinutes: number;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenSalaryModal: () => void;
  onOpenLoans?: () => void;
  onOpenCompensation: () => void;
  onOpenBreakdown: () => void;
  onOpenWaiveModal: () => void;
  onOpenPayslip: () => void;
  flash: (s: string) => void;
}) {
  const [bonusInput, setBonusInput] = useState(item.bonus ? String(item.bonus) : '');
  const [bonusReasonInput, setBonusReasonInput] = useState(item.bonusReason || 'Performance Bonus');
  const [busy, setBusy] = useState('');
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [salaries, setSalaries] = useState<SalaryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch(`/api/payroll/history?employeeId=${item.employeeId}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { history?: HistoryEntry[]; salaries?: SalaryEntry[] };
      if (res.ok) {
        setHistory(data.history || []);
        setSalaries(data.salaries || []);
      }
    } catch { /* ignore */ } finally {
      setHistoryLoading(false);
    }
  }, [item.employeeId]);

  useEffect(() => {
    let active = true;
    fetch(`/api/payroll/history?employeeId=${item.employeeId}`, { cache: 'no-store' })
      .then(async res => {
        const data = (await res.json().catch(() => ({}))) as { history?: HistoryEntry[]; salaries?: SalaryEntry[] };
        if (active && res.ok) {
          setHistory(data.history || []);
          setSalaries(data.salaries || []);
        }
      })
      .catch(() => {})
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [item.employeeId]);

  const isProcessed = item.status === 'processed';
  const comp = Number(item.compensation || 0);
  const configuredAllowances = Number(item.configuredAllowances || 0);
  const overtimePay = Number(item.overtimePay || 0);
  const support = Number(item.supportAmount || 0);
  const totalEarning = item.basicSalary + item.accommodation + configuredAllowances + item.bonus + comp + overtimePay + support;

  const configuredDeductions = Number(item.configuredDeductions || 0);
  const taxDeduction = Number(item.taxDeduction || 0);
  const loanDeduction = Number(item.loanDeduction || 0);
  const totalDeductions = item.attendanceDeduction + item.providentFund + configuredDeductions + taxDeduction + loanDeduction;

  const unpaidLeaveAmount = (item.deductedDays || [])
    .filter(d => d.kind === 'unpaid_leave')
    .reduce((sum, d) => sum + d.amount, 0);
  const calculatedAttendanceDed = item.calculatedDeduction ??
    (item.lateDeduction + (item.halfDayDeduction || 0) + (item.absentDeduction || 0) + unpaidLeaveAmount + (item.notJoinedDeduction || 0));

  const divisor = item.divisorDays || item.calendarDays || 30;
  const dailyRate = item.dailyRate || (item.basicSalary > 0 ? item.basicSalary / divisor : 0);
  const perMinuteRate = dailyRate / 480;
  const absentCount = Number(item.absentDays || 0) + Number(item.incompleteDays || 0);

  const callAction = async (key: string, body: Record<string, unknown>, okMessage: string) => {
    setBusy(key);
    try {
      const res = await fetch('/api/payroll', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
      flash(okMessage);
      await Promise.all([onRefresh(), loadHistory()]);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const handleSaveBonus = () => {
    const amount = Number(bonusInput === '' ? 0 : bonusInput);
    if (!Number.isFinite(amount) || amount < 0) {
      flash('Enter a valid bonus amount (0 or more).');
      return;
    }
    const reason = bonusReasonInput.trim() || (amount === 0 ? 'Bonus removed' : 'Performance Bonus');
    callAction(
      'bonus',
      { action: 'bonus', month, employeeId: item.employeeId, amount, reason },
      amount > 0 ? `Bonus updated to ${pkr(amount)} for ${item.employeeName}.` : `Bonus removed for ${item.employeeName}.`,
    );
  };

  const handleWaiveAll = () => {
    callAction(
      'waive',
      { action: 'deduction', month, employeeId: item.employeeId, amount: 0, reason: 'Waived by Management' },
      `Attendance deductions waived for ${item.employeeName}.`,
    );
  };

  const handleResetDeduction = () => {
    callAction(
      'reset-ded',
      { action: 'deduction', month, employeeId: item.employeeId, amount: null, reason: 'Restored to calculated deduction' },
      `Restored calculated deduction for ${item.employeeName}.`,
    );
  };

  const handleToggleProcess = () => {
    if (isProcessed) {
      const reason = window.prompt(`Reopen ${monthLabel(month)} for ${item.employeeName}?\n\nEnter a reason:`);
      if (!reason || !reason.trim()) return;
      callAction(
        'reopen',
        { action: 'reopen', month, reason: reason.trim(), employeeIds: [item.employeeId] },
        `${item.employeeName}'s ${month} record reopened as Draft.`,
      );
      return;
    }
    if (item.salaryMissing) {
      flash('Set a basic salary before processing this employee.');
      return;
    }
    callAction(
      'process',
      { action: 'process', month, grace: graceMinutes, employeeIds: [item.employeeId] },
      `Processed ${item.employeeName}'s salary for ${month}.`,
    );
  };

  const handlePrint = () => {
    if (item.salaryMissing) { flash('Set a basic salary first to print.'); return; }
    const w = window.open('', '_blank', 'width=900,height=900');
    if (!w) {
      flash('Allow pop-ups to print the payslip.');
      return;
    }
    w.document.open();
    w.document.write(payslipHtml(item as unknown as PayslipData, month, true));
    w.document.close();
    let printed = false;
    const go = () => {
      if (printed) return;
      printed = true;
      try { w.focus(); w.print(); } catch { /* window closed */ }
    };
    w.onload = go;
    setTimeout(go, 2500);
  };

  const handleDownloadPdf = async () => {
    if (item.salaryMissing) { flash('Set a basic salary first to download PDF.'); return; }
    setBusy('pdf');
    try {
      const safeName = (item.employeeName || 'employee').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      await downloadHtmlAsPdf({
        html: payslipHtml(item as unknown as PayslipData, month, false),
        selector: '.page',
        renderWidth: 820,
        fileName: `salary-details-${safeName}-${month}.pdf`,
      });
      flash('Payslip PDF downloaded.');
    } catch (e) {
      flash((e as Error).message || 'Could not generate PDF.');
    } finally {
      setBusy('');
    }
  };

  const companyBadge = getCompanyBadge(item.company);
  const deductionBadge = isProcessed
    ? { status: 'processed', label: 'Processed' }
    : item.isWaived
      ? { status: 'approved', label: 'Waived' }
      : item.deductionOverride != null
        ? { status: 'pending', label: 'Adjusted' }
        : item.attendanceDeduction > 0
          ? { status: 'pending', label: 'Calculated' }
          : { status: 'active', label: 'None' };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Top-left Back link */}
      <div>
        <button
          type="button"
          className="link-button"
          onClick={onBack}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, padding: 0 }}
        >
          ← Back to Payroll
        </button>
      </div>

      {/* Top Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{
            width: 38, height: 38, borderRadius: 10, background: '#eff6ff', border: '1px solid #bfdbfe',
            color: '#2563eb', display: 'grid', placeItems: 'center',
          }}>
            <Icon name="card" size={18} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>Salary Details</h1>
            <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748b' }}>{monthLabel(month)}</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="secondary-btn" onClick={handlePrint} disabled={item.salaryMissing}>
            <Icon name="file" /> Print
          </button>
          <button type="button" className="primary-btn" onClick={handleDownloadPdf} disabled={busy === 'pdf' || item.salaryMissing}>
            <Icon name="download" /> {busy === 'pdf' ? 'Generating…' : 'Download PDF'}
          </button>
        </div>
      </div>

      {/* Employee Banner + 5 Stat Cards */}
      <div className="panel" style={{ padding: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <EmployeeAvatar photoUrl={item.photoUrl} initials={initialsOf(item.employeeName)} tone="blue" size={44} />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 16, color: '#0f172a' }}>{item.employeeName}</strong>
                {item.employeeCode && <span className="soft-tag">{item.employeeCode}</span>}
                {item.company && (
                  <span style={{
                    fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 5,
                    border: `1px solid ${companyBadge.borderColor}`, background: companyBadge.background, color: companyBadge.color,
                  }}>
                    {companyBadge.icon} {item.company}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                {[item.designation || 'N/A', item.department || 'N/A', item.workingEmail].filter(Boolean).join(' · ')}
              </div>
            </div>
          </div>

          <StatusBadge status={isProcessed ? 'processed' : 'draft'} label={isProcessed ? 'Processed (Locked)' : 'Draft'} />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
          <SummaryBox label="Total Salary (Basic)" value={item.salaryMissing ? 'Not set' : pkr(item.basicSalary)} />
          <SummaryBox label="Bonus & Compensation" value={pkr(item.bonus + comp)} />
          <SummaryBox label="Total Earning" value={pkr(totalEarning)} tone="#15803d" />
          <SummaryBox label="Total Deductions" value={pkr(totalDeductions)} tone="#dc2626" />
          <SummaryBox label="Net Salary" value={pkr(item.netSalary)} tone="#0f172a" highlight />
        </div>
      </div>

      {/* Two Action Cards: Bonus / Incentive & Deductions */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        {/* Left: Bonus / Appraisal */}
        <div className="panel" style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={cardHeading}>Bonus &amp; Incentive</h3>
            <StatusBadge
              status={item.bonus > 0 ? 'approved' : 'muted'}
              label={item.bonus > 0 ? 'SET' : 'NOT SET'}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'center' }}>
            <input
              type="number"
              min={0}
              placeholder="Bonus amount (PKR)"
              value={bonusInput}
              disabled={isProcessed || busy !== ''}
              onChange={e => setBonusInput(e.target.value)}
              style={inputCtl}
            />
            <input
              type="text"
              placeholder="Reason"
              value={bonusReasonInput}
              disabled={isProcessed || busy !== ''}
              onChange={e => setBonusReasonInput(e.target.value)}
              style={inputCtl}
            />
            <button
              type="button"
              className="primary-btn"
              style={{ height: 36, padding: '0 16px' }}
              disabled={isProcessed || busy !== ''}
              onClick={handleSaveBonus}
            >
              {busy === 'bonus' ? 'Saving…' : 'Save'}
            </button>
          </div>

          <div style={{ fontSize: 12.5, color: '#475569', marginTop: 10 }}>
            Amount: <b>{pkr(item.bonus)}</b>
            {item.bonusReason ? <> · <span style={{ color: '#64748b' }}>{item.bonusReason}</span></> : null}
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="secondary-btn btn-sm"
              disabled={isProcessed || busy !== ''}
              onClick={onOpenCompensation}
            >
              {comp > 0 ? `Compensation: ${pkr(comp)}` : '+ Add Compensation'}
            </button>
            {item.bonus > 0 && !isProcessed && (
              <button
                type="button"
                className="danger-btn outline btn-sm"
                disabled={busy !== ''}
                onClick={() => callAction('bonus-clear', { action: 'bonus', month, employeeId: item.employeeId, amount: 0, reason: 'Bonus cleared' }, `Bonus cleared for ${item.employeeName}.`)}
              >
                Clear Bonus
              </button>
            )}
          </div>
        </div>

        {/* Right: Deductions */}
        <div className="panel" style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={cardHeading}>Deductions</h3>
            <StatusBadge status={deductionBadge.status} label={deductionBadge.label.toUpperCase()} />
          </div>

          <div style={{ fontSize: 13, color: '#1e293b', fontWeight: 600 }}>
            Calculated attendance deduction: <span style={{ color: '#dc2626' }}>{pkr(calculatedAttendanceDed)}</span>
          </div>
          <p style={{ margin: '4px 0 12px', fontSize: 12, color: '#64748b' }}>
            {item.isWaived
              ? `Waived by admin (${item.adjustmentReason || 'Excused'}). Applied attendance deduction is PKR 0.00.`
              : item.deductionOverride != null
                ? `Adjusted to ${pkr(item.attendanceDeduction)} (${item.adjustmentReason || 'Admin override'}).`
                : 'Waiving sets attendance deductions to PKR 0.00; adjusting lets you set a custom amount.'}
          </p>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!isProcessed && item.attendanceDeduction > 0 && (
              <button
                type="button"
                className="primary-btn btn-sm"
                style={{ background: '#16a34a', borderColor: '#16a34a' }}
                disabled={busy !== ''}
                onClick={handleWaiveAll}
              >
                {busy === 'waive' ? 'Waiving…' : 'Waive (PKR 0)'}
              </button>
            )}
            {!isProcessed && (
              <button
                type="button"
                className="secondary-btn btn-sm"
                disabled={busy !== ''}
                onClick={onOpenWaiveModal}
              >
                Adjust / Override
              </button>
            )}
            {!isProcessed && item.deductionOverride != null && (
              <button
                type="button"
                className="danger-btn outline btn-sm"
                disabled={busy !== ''}
                onClick={handleResetDeduction}
              >
                Reset to Calculated
              </button>
            )}
            <button type="button" className="secondary-btn btn-sm" onClick={onOpenBreakdown}>
              Day-by-day Breakdown
            </button>
          </div>
        </div>
      </div>

      {/* Status & Quick Actions Bar */}
      <div className="panel" style={{ padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: 13.5, color: '#0f172a' }}>Payroll Status</strong>
          <StatusBadge status={isProcessed ? 'processed' : 'draft'} label={isProcessed ? 'PROCESSED' : 'DRAFT'} />
          {item.processedAt && (
            <span style={{ fontSize: 12, color: '#64748b' }}>
              Locked {new Date(item.processedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' })}
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="secondary-btn" disabled={isProcessed} onClick={onOpenSalaryModal}>
            <Icon name="edit" /> Edit Salary
          </button>
          {onOpenLoans && (
            <button type="button" className="secondary-btn" onClick={onOpenLoans}>
              <Icon name="card" /> Loans &amp; Support
            </button>
          )}
          <button type="button" className="secondary-btn" disabled={item.salaryMissing} onClick={onOpenPayslip}>
            <Icon name="eye" /> Payslip View
          </button>
          <button
            type="button"
            className={isProcessed ? 'secondary-btn' : 'primary-btn'}
            disabled={busy !== '' || (!isProcessed && item.salaryMissing)}
            onClick={handleToggleProcess}
          >
            {busy === 'process' || busy === 'reopen'
              ? 'Working…'
              : isProcessed
                ? 'Reopen Employee'
                : 'Process Salary'}
          </button>
        </div>
      </div>

      {/* Complete Salary Breakdown */}
      <div className="panel" style={{ padding: 18 }}>
        <h3 style={{ ...cardHeading, marginBottom: 14 }}>Complete Salary Breakdown</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0 28px' }}>
          <div>
            <BreakdownRow label="Email" value={item.workingEmail || 'N/A'} />
            <BreakdownRow label="Department" value={item.department || 'N/A'} />
            <BreakdownRow label="Leave Records" value={`${item.leaveDays ?? 0} day(s)`} />
            <BreakdownRow label="Per-Minute Salary" value={perMinuteRate.toFixed(4)} />
            <BreakdownRow label="Absent / Incomplete Deduction" value={num(item.absentDeduction)} />
            <BreakdownRow label="Unpaid Leave Days" value={String(item.unpaidLeaveDays ?? 0)} />
            <BreakdownRow label="Late Minutes Deduction" value={num(item.lateDeduction)} />
            <BreakdownRow label="Tax Deduction" value={num(taxDeduction)} />
            <BreakdownRow label="Loan Installment" value={num(loanDeduction)} />
            <BreakdownRow label="Configured Allowances" value={num(configuredAllowances)} />
            <BreakdownRow label="Basic Salary" value={num(item.basicSalary)} bold />
            <BreakdownRow label="Bonus" value={num(item.bonus)} />
            <BreakdownRow label="Net Salary" value={num(item.netSalary)} bold />
          </div>

          <div>
            <BreakdownRow label="Employee ID" value={item.employeeCode || 'N/A'} />
            <BreakdownRow label="Company" value={item.company || 'N/A'} />
            <BreakdownRow label="Paid Leave Days" value={String(item.paidLeaveDays ?? 0)} />
            <BreakdownRow label="Daily Divisor" value={`${divisor} days`} />
            <BreakdownRow label="No. of Half Days" value={String(item.totalHalfDays ?? 0)} />
            <BreakdownRow label="Unpaid Leave Deduction" value={num(unpaidLeaveAmount)} />
            <BreakdownRow label="Provident Fund" value={num(item.providentFund)} />
            <BreakdownRow label="Configured Deductions" value={num(configuredDeductions)} />
            <BreakdownRow label="Support (Non-Repayable)" value={num(support)} />
            <BreakdownRow label="Accommodation" value={num(item.accommodation)} />
            <BreakdownRow label="Total Earning" value={num(totalEarning)} bold />
            <BreakdownRow label="Compensation / Arrears" value={num(comp)} />
            <BreakdownRow label="Not-Joined Deduction" value={num(item.notJoinedDeduction)} />
          </div>

          <div>
            <BreakdownRow label="Designation" value={item.designation || 'N/A'} />
            <BreakdownRow
              label="Attendance Records"
              value={`Present ${item.presentDays ?? 0} · Late ${item.totalLateDays ?? 0} · Absent ${absentCount}`}
            />
            <BreakdownRow label="Per-Day Salary" value={num(dailyRate)} />
            <BreakdownRow label="Absents / Incomplete" value={String(absentCount)} />
            <BreakdownRow label="Half-Day Deduction" value={num(item.halfDayDeduction)} />
            <BreakdownRow label="Late Minutes" value={String(item.totalLateMinutes ?? 0)} />
            <BreakdownRow label="Overtime Hours" value={item.overtimeHours || '0h 00m'} />
            <BreakdownRow label="Overtime Pay" value={num(overtimePay)} />
            <BreakdownRow label="Waiver / Adjustment Note" value={item.adjustmentReason || '—'} />
            <BreakdownRow label="Deduction Before Override" value={num(calculatedAttendanceDed)} />
            <BreakdownRow label="Applied Attendance Deduction" value={num(item.attendanceDeduction)} />
            <BreakdownRow label="Total Deductions" value={num(totalDeductions)} bold />
            <BreakdownRow label="Amount in Words" value={`${getAmountInWords(item.netSalary)}`} />
          </div>
        </div>

        {(item.deductedDays?.length || 0) > 0 && (
          <div style={{ marginTop: 18 }}>
            <h4 style={{ margin: '0 0 8px', fontSize: 13, color: '#334155' }}>Deducted Days ({item.deductedDays!.length})</h4>
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Day</th>
                    <th>Reason</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {item.deductedDays!.map(d => (
                    <tr key={d.date + d.kind}>
                      <td>{d.date}</td>
                      <td style={{ color: '#64748b' }}>{d.dayName}</td>
                      <td>{d.label}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{pkr(d.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Audit / Approval History */}
      <div className="panel" style={{ padding: 18 }}>
        <h3 style={{ ...cardHeading, marginBottom: 10 }}>Approval &amp; Change History</h3>
        {historyLoading ? (
          <p style={{ margin: 0, fontSize: 12.5, color: '#64748b' }}>Loading history…</p>
        ) : history.length === 0 && salaries.length === 0 ? (
          <p style={{ margin: 0, fontSize: 12.5, color: '#64748b' }}>No actions recorded yet.</p>
        ) : (
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Month</th>
                  <th>Action</th>
                  <th>Before</th>
                  <th>After</th>
                  <th>Reason</th>
                  <th>By</th>
                </tr>
              </thead>
              <tbody>
                {history.map(h => (
                  <tr key={h.id}>
                    <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                      {new Date(h.createdAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' })}
                    </td>
                    <td style={{ fontSize: 12 }}>{h.month}</td>
                    <td style={{ fontSize: 12, fontWeight: 600 }}>{ACTION_LABELS[h.action] || h.action}</td>
                    <td style={{ fontSize: 12 }}>{formatAuditValue(h.oldValue)}</td>
                    <td style={{ fontSize: 12 }}>{formatAuditValue(h.newValue)}</td>
                    <td style={{ fontSize: 12 }}>{h.reason || '—'}</td>
                    <td style={{ fontSize: 12 }}>{h.changedBy || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryBox({ label, value, tone = '#0f172a', highlight = false }: { label: string; value: string; tone?: string; highlight?: boolean }) {
  return (
    <div style={{
      background: highlight ? '#f8fafc' : '#f9fafb',
      border: `1px solid ${highlight ? '#cbd5e1' : '#e2e8f0'}`,
      borderRadius: 10,
      padding: '10px 14px',
    }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '.04em' }}>{label}</div>
      <div style={{ fontSize: 16, fontWeight: 800, color: tone, marginTop: 4 }}>{value}</div>
    </div>
  );
}

function BreakdownRow({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12,
      padding: '7px 0', borderBottom: '1px solid #f1f5f9', fontSize: 12.5,
    }}>
      <span style={{ color: '#64748b' }}>{label}</span>
      <strong style={{ color: '#0f172a', fontWeight: bold ? 800 : 600, textAlign: 'right' }}>{value}</strong>
    </div>
  );
}

const cardHeading: CSSProperties = { margin: 0, fontSize: 15, fontWeight: 700, color: '#0f172a' };
const inputCtl: CSSProperties = {
  height: 36, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px',
  fontSize: 13, background: '#fff', width: '100%', boxSizing: 'border-box',
};
