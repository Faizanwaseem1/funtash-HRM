'use client';

import { FormEvent, useEffect, useState } from 'react';
import { Metric, PageHeader } from '@/app/components/common/UI';

import { Payslip } from './Payslip';
import { getCompanyBadge } from '@/app/components/common/CompanyBadge';
import { withDevice } from '@/app/components/common/DeviceFilter';
import { EmployeeAvatar } from '@/app/components/common/PhotoPicker';
import { EmployeeLoans } from '@/app/components/employees/EmployeeLoans';
import { Icon, StatusBadge, Tabs, compareStaffId, useConfirm } from '@/app/components/common/ui-kit';
import { SalaryReport } from './SalaryReport';
import { SalaryDetails } from './SalaryDetails';

import {
  ACTION_LABELS,
  formatAuditValue,
  getAmountInWords,
  initialsOf,
  type HistoryEntry,
  type PayrollItem,
  type SalaryEntry,
} from './payrollTypes';

export type { PayrollItem };

export function Payroll({
  flash,
  selectedCompany,
  deviceId = '',
  isBasicPayroll = false,
}: {
  flash: (s: string) => void;
  selectedCompany?: string;
  /** Top-bar device filter ('' = all devices). Only narrows the register shown; Process / Reopen ignore it. */
  deviceId?: string;
  isBasicPayroll?: boolean;
}) {
  const [payroll, setPayroll] = useState<PayrollItem[]>([]);
  const [pageTab, setPageTab] = useState<'register' | 'report' | 'loans'>('register');
  const [loading, setLoading] = useState(true);
  const [graceMinutes, setGraceMinutes] = useState<number>(15);
  const [month, setMonth] = useState<string>(() => {
    const now = new Date();
    const year = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    return `${year}-${m}`;
  });

  // ✅ FIX 1: Dynamic company filter init — no hardcoded company names
  const [companyFilter, setCompanyFilter] = useState<string>(() => {
    if (selectedCompany && selectedCompany !== 'All Companies') return selectedCompany;
    return 'All companies';
  });
  const [companyOptions, setCompanyOptions] = useState<{ id: number; name: string }[]>([]);

  useEffect(() => {
    fetch('/api/companies', { cache: 'no-store' })
      .then(res => res.json() as Promise<{ companies?: { id: number; name: string }[] }>)
      .then(data => {
        if (Array.isArray(data.companies) && data.companies.length > 0) {
          setCompanyOptions(data.companies.map(c => ({ id: Number(c.id), name: c.name })));
        }
      })
      .catch(() => {});
  }, []);

  // ✅ FIX 2: Dynamic company filter sync — no hardcoded company names
  useEffect(() => {
    if (selectedCompany && selectedCompany !== 'All Companies') {
      setCompanyFilter(selectedCompany);
    } else {
      setCompanyFilter('All companies');
    }
  }, [selectedCompany]);

  const [showBonusModal, setShowBonusModal] = useState(false);
  const [selectedSlip, setSelectedSlip] = useState<PayrollItem | null>(null);
  // Loans window for one employee (add / change / pause loans; installments come off net pay).
  const [loanEmp, setLoanEmp] = useState<PayrollItem | null>(null);
  const [pendingLoans, setPendingLoans] = useState<{ id: number; employeeId: number; employeeName: string; employeeCode: string; amount: number; installment: number; reason: string; startMonth: string }[]>([]);
  const [allCompanyLoans, setAllCompanyLoans] = useState<{ id: number; employeeId: number; employeeName: string; employeeCode: string; kind: string; repayable: boolean; amount: number; repaid: number; remaining: number; installment: number; reason: string; startMonth: string; notes: string; status: string }[]>([]);
  const [loanFilter, setLoanFilter] = useState<'all' | 'pending' | 'approved' | 'closed' | 'rejected'>('all');
  const loadPendingLoans = async () => {
    if (isBasicPayroll) return;
    try {
      const res = await fetch('/api/employees/loans?all=1', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { pending?: any[]; loans?: any[] };
      setPendingLoans(Array.isArray(data.pending) ? data.pending : []);
      setAllCompanyLoans(Array.isArray(data.loans) ? data.loans : []);
    } catch { /* ignore */ }
  };
  useEffect(() => { void loadPendingLoans(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [isBasicPayroll]);
  const [confirm, confirmNode] = useConfirm();
  const [compEmp, setCompEmp] = useState<PayrollItem | null>(null);
  const [compAmount, setCompAmount] = useState('');
  const [compReason, setCompReason] = useState('');
  const [breakdownEmp, setBreakdownEmp] = useState<PayrollItem | null>(null);

  // Basic Salary Edit State
  const [showSalaryModal, setShowSalaryModal] = useState(false);
  const [salaryEmp, setSalaryEmp] = useState<PayrollItem | null>(null);
  const [newBasicSalary, setNewBasicSalary] = useState<number | ''>('');

  // Bonus Form State
  const [bonusEmpId, setBonusEmpId] = useState<number | ''>('');
  const [bonusAmount, setBonusAmount] = useState<number | ''>('');
  const [bonusReason, setBonusReason] = useState('Performance Bonus');

  // Deduction Waiver / Override State
  const [showWaiveModal, setShowWaiveModal] = useState(false);
  const [waiveEmp, setWaiveEmp] = useState<PayrollItem | null>(null);
  const [customDeduction, setCustomDeduction] = useState<number | ''>(0);
  const [waiveReason, setWaiveReason] = useState('Approved by Management');
  const [waiveNote, setWaiveNote] = useState('');

  // One-month vs ongoing salary change
  const [salaryScope, setSalaryScope] = useState<'month' | 'ongoing'>('ongoing');
  const [newPf, setNewPf] = useState<number | ''>('');
  const [newAccommodation, setNewAccommodation] = useState<number | ''>('');
  const [salaryReason, setSalaryReason] = useState('');
  const [effectiveMonth, setEffectiveMonth] = useState('');

  // History / audit modal
  const [historyEmp, setHistoryEmp] = useState<PayrollItem | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [salaryHistory, setSalaryHistory] = useState<SalaryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [loadError, setLoadError] = useState('');
  const [working, setWorking] = useState(false);
  const [detailEmployeeId, setDetailEmployeeId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'processed' | 'missing'>('all');

  const fetchPayroll = async (targetMonth = '', _targetGrace = graceMinutes) => {
    setLoading(true);
    const activeMonth = targetMonth || month;
    try {
      const url = withDevice(`/api/payroll?month=${activeMonth}`, deviceId);
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { payroll?: PayrollItem[]; month?: string; graceMinutes?: number; error?: string };
      if (!res.ok) throw new Error(data.error || `Payroll could not be loaded (HTTP ${res.status}).`);
      setLoadError('');
      setPayroll(data.payroll || []);
      if (data.month) setMonth(data.month);
      if (data.graceMinutes !== undefined) setGraceMinutes(data.graceMinutes);
      if (data.payroll?.length && (bonusEmpId === '' || !data.payroll.some(p => p.employeeId === bonusEmpId))) {
        setBonusEmpId(data.payroll[0].employeeId);
      }
    } catch (e) {
      setPayroll([]);
      setLoadError((e as Error).message || 'Payroll could not be loaded.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPayroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  useEffect(() => {
    const onMain = () => {
      setDetailEmployeeId(null);
      setPageTab('register');
    };
    window.addEventListener('hrm:payroll-main', onMain);
    return () => window.removeEventListener('hrm:payroll-main', onMain);
  }, []);

  const handlePrevMonth = () => {
    if (!month) return;
    const [y, m] = month.split('-').map(Number);
    const prevDate = new Date(y, m - 2, 1);
    const newMonth = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    setMonth(newMonth);
    fetchPayroll(newMonth, graceMinutes);
  };

  const handleNextMonth = () => {
    if (!month) return;
    const [y, m] = month.split('-').map(Number);
    const nextDate = new Date(y, m, 1);
    const newMonth = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, '0')}`;
    setMonth(newMonth);
    fetchPayroll(newMonth, graceMinutes);
  };

  // Every change goes to the server, which recalculates and records who/when/why.
  const postAction = async (body: Record<string, unknown>) => {
    const res = await fetch('/api/payroll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    if (!res.ok) throw new Error(data.error || `Request failed (HTTP ${res.status})`);
    return data;
  };

  const currentGrace = () => {
    return graceMinutes;
  };

  const draftCount = payroll.filter(p => p.status !== 'processed').length;
  const processedCount = payroll.filter(p => p.status === 'processed').length;

  const handleProcessPayroll = async () => {
    if (!draftCount) {
      flash(`${month} is already fully processed.`);
      return;
    }
    const scopeLabel = companyFilter === 'All companies' ? 'ALL companies' : companyFilter;
    const message = deviceId
      ? `The device filter does NOT apply here: this locks every draft employee of ${scopeLabel}, not only the ones shown. Later attendance changes will not alter them unless you reopen the month.`
      : `This locks the amounts for every draft employee of ${scopeLabel}. Later attendance changes will not alter them unless you reopen the month.`;
    if (!(await confirm({ title: `Process payroll for ${month}?`, message, confirmLabel: 'Process payroll' }))) return;
    setWorking(true);
    try {
      const data = await postAction({ action: 'process', month, grace: currentGrace(), company: companyFilter });
      const skipped = (data.skipped || []) as { name: string }[];
      flash(
        `Payroll for ${month} processed for ${data.processed} employee(s).` +
          (skipped.length ? ` Skipped ${skipped.length} without a salary: ${skipped.map(s => s.name).join(', ')}.` : '')
      );
      await fetchPayroll(month, graceMinutes);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const handleReopen = async () => {
    const reason = window.prompt(`Reopen ${month} for corrections?\n\nProcessed amounts become editable again. Please enter a reason:`);
    if (!reason || !reason.trim()) return;
    setWorking(true);
    try {
      const data = await postAction({ action: 'reopen', month, reason: reason.trim(), company: companyFilter });
      flash(`${month} reopened for ${data.reopened} employee(s). Remember to process it again.`);
      await fetchPayroll(month, graceMinutes);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const handleExport = () => {
    const params = new URLSearchParams({ month, company: companyFilter });
    if (deviceId) params.set('deviceId', deviceId);
    window.location.href = `/api/payroll/export?${params.toString()}`;
  };

  const openHistory = async (p: PayrollItem) => {
    setHistoryEmp(p);
    setHistory([]);
    setSalaryHistory([]);
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/payroll/history?employeeId=${p.employeeId}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { history?: HistoryEntry[]; salaries?: SalaryEntry[]; error?: string };
      if (!res.ok) throw new Error(data.error || 'History could not be loaded');
      setHistory(data.history || []);
      setSalaryHistory(data.salaries || []);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setHistoryLoading(false);
    }
  };

  const openSalaryModal = (p: PayrollItem) => {
    setSalaryEmp(p);
    setSalaryScope(p.salaryMissing ? 'ongoing' : 'ongoing');
    setNewBasicSalary(p.salaryMissing ? '' : p.baseBasicSalary ?? p.basicSalary);
    setNewPf(p.salaryMissing ? '' : p.providentFund);
    setNewAccommodation(p.salaryMissing ? '' : p.accommodation);
    setSalaryReason('');
    setEffectiveMonth(month);
    setShowSalaryModal(true);
  };

  const handleAssignBonus = async (e: FormEvent) => {
    e.preventDefault();
    if (bonusEmpId === '' || bonusAmount === '' || Number(bonusAmount) < 0) {
      flash('Please enter a valid bonus amount (0 removes the bonus).');
      return;
    }
    if (!bonusReason.trim()) {
      flash('Please enter a reason for the bonus.');
      return;
    }
    setWorking(true);
    try {
      await postAction({ action: 'bonus', month, employeeId: bonusEmpId, amount: Number(bonusAmount), reason: bonusReason.trim() });
      const emp = payroll.find(p => p.employeeId === bonusEmpId);
      flash(
        Number(bonusAmount) > 0
          ? `Bonus of ₨ ${Number(bonusAmount).toLocaleString()} saved for ${emp?.employeeName ?? 'employee'} (${month} only).`
          : `Bonus removed for ${emp?.employeeName ?? 'employee'}.`
      );
      setShowBonusModal(false);
      setBonusAmount('');
      await fetchPayroll(month, graceMinutes);
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const openCompensation = (p: PayrollItem) => {
    setCompEmp(p);
    setCompAmount(p.compensation ? String(p.compensation) : '');
    setCompReason(p.compensationReason || '');
  };

  const saveCompensation = async () => {
    if (!compEmp) return;
    const amount = Number(compAmount || 0);
    if (!Number.isFinite(amount) || amount < 0) { flash('Enter an amount of 0 or more (0 removes the compensation).'); return; }
    if (amount > 0 && !compReason.trim()) { flash('Please enter a reason for the compensation.'); return; }
    setWorking(true);
    try {
      await postAction({ action: 'compensation', month, employeeId: compEmp.employeeId, amount, reason: compReason.trim() || 'Removed' });
      flash(amount > 0 ? `Compensation of ₨ ${amount.toLocaleString()} saved for ${compEmp.employeeName} (${month} only).` : `Compensation removed for ${compEmp.employeeName}.`);
      setCompEmp(null);
      await fetchPayroll(month, graceMinutes);
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const handleUpdateBasicSalary = async (e: FormEvent) => {
    e.preventDefault();
    if (!salaryEmp || newBasicSalary === '' || Number(newBasicSalary) <= 0) {
      flash('Please enter a valid basic salary amount.');
      return;
    }
    if (!salaryReason.trim()) {
      flash('Please enter a reason for this change.');
      return;
    }
    setWorking(true);
    try {
      if (salaryScope === 'ongoing') {
        const data = await postAction({
          action: 'base_salary',
          employeeId: salaryEmp.employeeId,
          basicSalary: Number(newBasicSalary),
          providentFund: newPf === '' ? 0 : Number(newPf),
          accommodation: newAccommodation === '' ? 0 : Number(newAccommodation),
          effectiveMonth: effectiveMonth || month,
          reason: salaryReason.trim(),
        });
        flash(
          data.message +
            (data.processedMonthsUnchanged ? ` ${data.processedMonthsUnchanged} already-processed month(s) were not changed.` : '')
        );
      } else {
        await postAction({
          action: 'basic_month',
          month,
          employeeId: salaryEmp.employeeId,
          amount: Number(newBasicSalary),
          reason: salaryReason.trim(),
        });
        flash(`Basic salary for ${salaryEmp.employeeName} set to ₨ ${Number(newBasicSalary).toLocaleString()} for ${month} only.`);
      }
      setShowSalaryModal(false);
      setSalaryEmp(null);
      setNewBasicSalary('');
      await fetchPayroll(month, graceMinutes);
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const removeMonthBasic = async () => {
    if (!salaryEmp) return;
    const reason = salaryReason.trim() || 'Back to ongoing salary';
    setWorking(true);
    try {
      await postAction({ action: 'basic_month', month, employeeId: salaryEmp.employeeId, amount: null, reason });
      flash(`${salaryEmp.employeeName} now uses the ongoing salary for ${month}.`);
      setShowSalaryModal(false);
      setSalaryEmp(null);
      await fetchPayroll(month, graceMinutes);
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setWorking(false);
    }
  };

  // Waive Off or Adjust Deductions (this month only)
  const handleApplyDeductionOverride = async (e: FormEvent) => {
    e.preventDefault();
    if (!waiveEmp) return;
    const adjustedDeduction = customDeduction === '' ? 0 : Math.max(0, Number(customDeduction));
    const reason = [waiveReason, waiveNote.trim()].filter(Boolean).join(' — ');
    setWorking(true);
    try {
      await postAction({ action: 'deduction', month, employeeId: waiveEmp.employeeId, amount: adjustedDeduction, reason });
      flash(
        adjustedDeduction === 0
          ? `Deductions waived for ${waiveEmp.employeeName} (${month}).`
          : `Deduction for ${waiveEmp.employeeName} adjusted to ₨ ${adjustedDeduction.toLocaleString()} (${month}).`
      );
      setShowWaiveModal(false);
      setWaiveEmp(null);
      setWaiveNote('');
      await fetchPayroll(month, graceMinutes);
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const removeDeductionOverride = async () => {
    if (!waiveEmp) return;
    setWorking(true);
    try {
      await postAction({ action: 'deduction', month, employeeId: waiveEmp.employeeId, amount: null, reason: 'Back to calculated deduction' });
      flash(`${waiveEmp.employeeName} is back to the calculated deduction.`);
      setShowWaiveModal(false);
      setWaiveEmp(null);
      await fetchPayroll(month, graceMinutes);
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setWorking(false);
    }
  };

  const filteredPayroll = payroll
    .filter(p => {
      if (companyFilter !== 'All companies' && p.company !== companyFilter) return false;
      if (statusFilter === 'draft' && p.status === 'processed') return false;
      if (statusFilter === 'processed' && p.status !== 'processed') return false;
      if (statusFilter === 'missing' && !p.salaryMissing) return false;
      const q = searchQuery.trim().toLowerCase();
      if (q) {
        const hay = `${p.employeeName} ${p.employeeCode} ${p.department || ''} ${p.designation || ''} ${p.company || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => compareStaffId(a.employeeCode || '', b.employeeCode || ''));

  const detailItem = detailEmployeeId ? payroll.find(p => p.employeeId === detailEmployeeId) || null : null;

  const totalBasic = filteredPayroll.reduce((sum, item) => sum + item.basicSalary, 0);
  const totalDeductions = filteredPayroll.reduce(
    (sum, item) => sum + item.attendanceDeduction + item.providentFund + (item.configuredDeductions || 0) + (item.taxDeduction || 0) + (item.loanDeduction || 0),
    0
  );
  const totalBonuses = filteredPayroll.reduce((sum, item) => sum + (item.bonus || 0) + (item.compensation || 0) + (item.supportAmount || 0), 0);
  const totalNet = filteredPayroll.reduce((sum, item) => sum + item.netSalary, 0);
  const pageTabs = isBasicPayroll ? null : (
    <div style={{ marginBottom: 14 }}>
      <Tabs
        tabs={[
          { key: 'register' as const, label: 'Monthly payroll' },
          { key: 'report' as const, label: 'Salary report' },
          { key: 'loans' as const, label: 'Loan requests', badge: pendingLoans.length || '' },
        ]}
        value={pageTab}
        onChange={t => { setDetailEmployeeId(null); setPageTab(t); }}
      />
    </div>
  );

  if (!isBasicPayroll && pageTab === 'report') {
    return (
      <>
        <PageHeader eyebrow="COMPENSATION & BENEFITS" title="Payroll" desc="Salary given by month, quarter or year — company totals and per employee." />
        {pageTabs}
        <SalaryReport
          companies={companyOptions}
          defaultCompany={companyFilter !== 'All companies' ? companyFilter : undefined}
          flash={flash}
        />
      </>
    );
  }

  if (!isBasicPayroll && pageTab === 'loans') {
    const filteredLoans = allCompanyLoans.filter(l => {
      if (loanFilter === 'pending') return l.status === 'pending';
      if (loanFilter === 'approved') return l.status === 'active' || l.status === 'paused';
      if (loanFilter === 'closed') return l.status === 'closed';
      if (loanFilter === 'rejected') return l.status === 'rejected' || l.status === 'cancelled';
      return true;
    });
    const totalGiven = allCompanyLoans.filter(l => l.status === 'active' || l.status === 'paused' || l.status === 'closed').reduce((s, l) => s + l.amount, 0);
    const totalRepaid = allCompanyLoans.filter(l => l.repayable).reduce((s, l) => s + l.repaid, 0);
    const totalOutstanding = allCompanyLoans.filter(l => l.repayable && (l.status === 'active' || l.status === 'paused')).reduce((s, l) => s + l.remaining, 0);
    const statusLabel = (st: string) => {
      if (st === 'pending') return { label: 'Pending Review', bg: '#fef3c7', color: '#92400e', border: '#fde68a' };
      if (st === 'active') return { label: 'Approved · Deducting', bg: '#dcfce7', color: '#166534', border: '#bbf7d0' };
      if (st === 'paused') return { label: 'Approved · Paused', bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
      if (st === 'closed') return { label: 'Repaid', bg: '#dbeafe', color: '#1e40af', border: '#bfdbfe' };
      if (st === 'rejected') return { label: 'Rejected', bg: '#fee2e2', color: '#b91c1c', border: '#fecaca' };
      return { label: st, bg: '#f1f5f9', color: '#64748b', border: '#cbd5e1' };
    };
    return (
      <>
        <PageHeader eyebrow="COMPENSATION & BENEFITS" title="Payroll" desc="Review employee loan requests, approved loans, repayments, and balances." />
        {pageTabs}
        <div className="kpi-grid" style={{ marginBottom: 16 }}>
          <Metric icon={<Icon name="alert" size={18} />} title="Pending Requests" value={String(pendingLoans.length)} trend="Awaiting HR decision" tone="amber" />
          <Metric icon={<Icon name="card" size={18} />} title="Total Approved / Given" value={`₨ ${totalGiven.toLocaleString()}`} trend="All approved loans & support" tone="blue" />
          <Metric icon={<Icon name="check" size={18} />} title="Total Repaid" value={`₨ ${totalRepaid.toLocaleString()}`} trend="Deducted via payroll" tone="green" />
          <Metric icon={<Icon name="star" size={18} />} title="Outstanding Balance" value={`₨ ${totalOutstanding.toLocaleString()}`} trend="Remaining to recover" tone="purple" />
        </div>
        <section className="panel table-panel" style={{ padding: 18 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
            {([
              ['all', `All (${allCompanyLoans.length})`],
              ['pending', `Pending (${pendingLoans.length})`],
              ['approved', 'Approved / Active'],
              ['closed', 'Repaid'],
              ['rejected', 'Rejected / Cancelled'],
            ] as const).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                className={loanFilter === k ? 'primary-btn btn-sm' : 'secondary-btn btn-sm'}
                onClick={() => setLoanFilter(k)}
              >
                {lbl}
              </button>
            ))}
          </div>
          {filteredLoans.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 36, color: '#64748b', fontSize: 13 }}>
              No loans match this filter.
            </div>
          ) : (
            <div className="responsive-table">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Amount</th>
                    <th>Installment</th>
                    <th>Start Month</th>
                    <th>Repaid / Remaining</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLoans.map(req => {
                    const matched = payroll.find(p => p.employeeId === req.employeeId);
                    const st = statusLabel(req.status);
                    return (
                      <tr key={req.id}>
                        <td>
                          <strong>{req.employeeName}</strong>
                          <div style={{ fontSize: 11, color: '#64748b' }}>{req.employeeCode || '—'} · {req.reason}</div>
                          {req.notes && <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>{req.notes}</div>}
                        </td>
                        <td><strong>Rs {req.amount.toLocaleString()}</strong></td>
                        <td>{req.repayable ? `Rs ${req.installment.toLocaleString()}/mo` : 'One-time support'}</td>
                        <td>{req.startMonth}</td>
                        <td>
                          {req.repayable ? (
                            <div style={{ fontSize: 12 }}>
                              <span style={{ color: '#15803d', fontWeight: 600 }}>Rs {req.repaid.toLocaleString()}</span>
                              {' / '}
                              <span style={{ color: req.remaining > 0 ? '#b91c1c' : '#64748b', fontWeight: 600 }}>Rs {req.remaining.toLocaleString()} left</span>
                            </div>
                          ) : '—'}
                        </td>
                        <td>
                          <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                            {st.label}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className={req.status === 'pending' ? 'primary-btn btn-sm' : 'secondary-btn btn-sm'}
                            onClick={() => setLoanEmp(matched || ({
                              employeeId: req.employeeId,
                              employeeName: req.employeeName,
                              employeeCode: req.employeeCode,
                              status: 'draft',
                            } as PayrollItem))}
                          >
                            {req.status === 'pending' ? 'Review & Decide' : 'Details / Manage'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        {loanEmp && (
          <div className="modal-backdrop" onMouseDown={e => { if (e.currentTarget === e.target) { setLoanEmp(null); fetchPayroll(month); void loadPendingLoans(); } }}>
            <div className="modal" style={{ maxWidth: 680 }}>
              <div className="modal-header">
                <div>
                  <p className="eyebrow">LOANS &amp; SUPPORT</p>
                  <h2 style={{ fontSize: 17 }}>{loanEmp.employeeName}{loanEmp.employeeCode ? ` · ${loanEmp.employeeCode}` : ''}</h2>
                  <p style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                    Review loan request, adjust approved amount or installment, or reject.
                  </p>
                </div>
                <button type="button" className="modal-close-btn" onClick={() => { setLoanEmp(null); fetchPayroll(month); void loadPendingLoans(); }}>×</button>
              </div>
              <div className="modal-body">
                <EmployeeLoans employeeId={loanEmp.employeeId} editable />
              </div>
              <div className="modal-footer">
                <button type="button" className="primary-btn" onClick={() => { setLoanEmp(null); fetchPayroll(month); void loadPendingLoans(); }}>Done</button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {detailItem ? (
        <SalaryDetails
          key={`${detailItem.employeeId}-${detailItem.bonus}-${detailItem.bonusReason || ''}`}
          item={detailItem}
          month={month}
          graceMinutes={graceMinutes}
          onBack={() => setDetailEmployeeId(null)}
          onRefresh={() => fetchPayroll(month, graceMinutes)}
          onOpenSalaryModal={() => openSalaryModal(detailItem)}
          onOpenLoans={isBasicPayroll ? undefined : () => setLoanEmp(detailItem)}
          onOpenCompensation={() => openCompensation(detailItem)}
          onOpenBreakdown={() => setBreakdownEmp(detailItem)}
          onOpenWaiveModal={() => {
            setWaiveEmp(detailItem);
            setCustomDeduction(detailItem.attendanceDeduction);
            setWaiveNote('');
            setShowWaiveModal(true);
          }}
          onOpenPayslip={() => setSelectedSlip(detailItem)}
          flash={flash}
        />
      ) : (
        <>
      <PageHeader
        eyebrow="COMPENSATION & BENEFITS"
        title="Payroll"
        desc="Monthly compensation register, attendance deductions, and performance incentives."
      >
        {!isBasicPayroll && (
          <button type="button" className="secondary-btn" onClick={handleExport} disabled={loading || !payroll.length}>
            <Icon name="download" />Export (CSV)
          </button>
        )}
        <button
          type="button"
          className="secondary-btn"
          onClick={() => {
            const first = payroll.find(p => p.status !== 'processed');
            if (first) setBonusEmpId(first.employeeId);
            setBonusAmount('');
            setShowBonusModal(true);
          }}
          disabled={!draftCount}
          title={draftCount ? '' : 'This month is processed. Reopen it to make changes.'}
        >
          <Icon name="plus" />Assign bonus
        </button>
        {processedCount > 0 && (
          <button type="button" className="secondary-btn" onClick={handleReopen} disabled={working}>
            Reopen month
          </button>
        )}
        <button
          type="button"
          className="primary-btn"
          onClick={handleProcessPayroll}
          disabled={loading || working || !payroll.length || !draftCount}
        >
          {draftCount ? 'Process payroll' : 'Processed'}
        </button>
      </PageHeader>
      {pageTabs}

      {/* Summary KPIs */}
      <div className="kpi-grid" style={{ marginBottom: 16 }}>
        <Metric
          icon={<Icon name="card" size={18} />}
          title="Total Basic"
          value={`₨ ${totalBasic.toLocaleString()}`}
          trend={`${filteredPayroll.length} employee${filteredPayroll.length === 1 ? '' : 's'} shown`}
          tone="blue"
        />
        <Metric
          icon={<Icon name="alert" size={18} />}
          title="Total Deductions"
          value={`₨ ${totalDeductions.toLocaleString()}`}
          trend={isBasicPayroll ? 'Basic payroll deductions' : 'Attendance, PF, tax & loans'}
          tone="amber"
        />
        <Metric
          icon={<Icon name="star" size={18} />}
          title="Bonuses & Incentives"
          value={`₨ ${totalBonuses.toLocaleString()}`}
          trend="Bonuses, compensation & support"
          tone="green"
        />
        <Metric
          icon={<Icon name="check" size={18} />}
          title="Total Net Payable"
          value={`₨ ${totalNet.toLocaleString()}`}
          trend={processedCount > 0 && draftCount === 0 ? 'Month processed' : `${draftCount} draft · ${processedCount} processed`}
          tone="purple"
        />
      </div>

      {!isBasicPayroll && pendingLoans.length > 0 && (
        <section className="panel" style={{ padding: '14px 18px', marginBottom: 16, borderLeft: '4px solid #f59e0b', background: '#fffbeb' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <div>
              <strong style={{ fontSize: 13.5, color: '#92400e' }}>Pending Employee Loan Requests ({pendingLoans.length})</strong>
              <div style={{ fontSize: 12, color: '#78350f' }}>Review requested amount, adjust installment, or approve/reject.</div>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {pendingLoans.map(req => {
              const matched = payroll.find(p => p.employeeId === req.employeeId);
              return (
                <div key={req.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#fff', border: '1px solid #fde68a', borderRadius: 10, padding: '10px 14px', flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: 13, color: '#0f172a' }}>{req.employeeName}</strong>
                    {req.employeeCode && <span style={{ marginLeft: 6, fontSize: 11.5, color: '#64748b' }}>{req.employeeCode}</span>}
                    <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                      Requested <b>Rs {req.amount.toLocaleString()}</b> ({req.reason}) · Rs {req.installment.toLocaleString()}/mo from {req.startMonth}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="primary-btn btn-sm"
                    onClick={() => setLoanEmp(matched || ({
                      employeeId: req.employeeId,
                      employeeName: req.employeeName,
                      employeeCode: req.employeeCode,
                      status: 'draft',
                    } as PayrollItem))}
                  >
                    Review &amp; Decide
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Control & Filter Bar */}
      <div
        className="panel"
        style={{
          padding: '12px 16px',
          marginBottom: '16px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
              Period
            </span>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                borderRadius: '8px',
                padding: '2px 6px',
                height: 36,
                boxSizing: 'border-box',
              }}
            >
              <button
                type="button"
                onClick={handlePrevMonth}
                title="Previous Month"
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  padding: '2px 6px',
                  fontSize: '14px',
                  fontWeight: 700,
                  color: '#475569',
                }}
              >
                ‹
              </button>
              <input
                type="month"
                value={month}
                onChange={e => {
                  setMonth(e.target.value);
                  fetchPayroll(e.target.value, graceMinutes);
                }}
                style={{
                  border: 'none',
                  background: 'transparent',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#0f172a',
                  outline: 'none',
                  cursor: 'pointer',
                }}
              />
              <button
                type="button"
                onClick={handleNextMonth}
                title="Next Month"
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  padding: '2px 6px',
                  fontSize: '14px',
                  fontWeight: 700,
                  color: '#475569',
                }}
              >
                ›
              </button>
            </div>
          </div>

          <select
            aria-label="Filter by company"
            value={companyFilter}
            onChange={e => setCompanyFilter(e.target.value as any)}
            style={{
              height: 36,
              fontSize: '12.5px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#0f172a',
              fontWeight: 600,
            }}
          >
            <option value="All companies">All companies</option>
            {companyOptions.map(company => {
              const badge = getCompanyBadge(company.name);
              return (
                <option key={company.id} value={company.name}>
                  {badge.icon} {company.name}
                </option>
              );
            })}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as any)}
            style={{
              height: 36,
              fontSize: '12.5px',
              padding: '0 10px',
              borderRadius: '8px',
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              color: '#0f172a',
              fontWeight: 600,
            }}
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="processed">Processed</option>
            <option value="missing">Missing salary</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 220px', maxWidth: 320 }}>
          <input
            type="search"
            placeholder="Search employee, ID, department…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              height: 36,
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              padding: '0 10px',
              fontSize: 12.5,
              background: '#fff',
            }}
          />
          {(searchQuery || statusFilter !== 'all') && (
            <button type="button" className="secondary-btn btn-sm" onClick={() => { setSearchQuery(''); setStatusFilter('all'); }}>
              Clear
            </button>
          )}
        </div>
      </div>

      {deviceId && (
        <div className="device-alert" style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', marginBottom: 16 }}>
          <strong>Device filter on</strong>
          <span>
            Showing only employees of the selected device. &quot;Process Payroll&quot; and &quot;Reopen Month&quot; still cover the whole
            {companyFilter === 'All companies' ? ' list of companies' : ` company (${companyFilter})`}.
          </span>
        </div>
      )}

      {loadError && (
        <div className="device-alert error" style={{ marginBottom: 16 }}>
          <strong>Payroll could not be loaded</strong>
          <span>{loadError}</span>
          <button type="button" onClick={() => fetchPayroll(month, graceMinutes)}>Retry</button>
        </div>
      )}

      {payroll.some(p => p.salaryMissing) && (
        <div className="device-alert error" style={{ marginBottom: 16 }}>
          <strong>{payroll.filter(p => p.salaryMissing).length} employee(s) have no salary set</strong>
          <span>Click the edit icon next to their basic salary to set it. They are skipped when processing.</span>
        </div>
      )}

      <section className="panel table-panel">
        <div className="panel-header">
          <div>
            <h2>Payroll Register ({month})</h2>
            <small style={{ fontSize: 11, color: '#64748b' }}>
              {processedCount > 0 && draftCount === 0
                ? 'Processed — amounts are locked. Use "Reopen Month" to correct them.'
                : processedCount > 0
                  ? `${processedCount} processed (locked), ${draftCount} draft`
                  : 'Draft — amounts update live from attendance until you click Process Payroll.'}
            </small>
          </div>
          <span style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>
            {filteredPayroll.length} Employee{filteredPayroll.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Basic Salary</th>
                <th>Compensation</th>
                <th>Bonus</th>
                <th>Deductions</th>
                <th>Net Payable</th>
                <th style={{ width: isBasicPayroll ? 96 : 58, textAlign: 'center' }}>{isBasicPayroll ? 'Payslip' : 'View'}</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    Loading payroll register…
                  </td>
                </tr>
              ) : filteredPayroll.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#64748b' }}>
                    No employees match the current filters.
                  </td>
                </tr>
              ) : filteredPayroll.map(p => {
                  // ✅ FIX 3: Use shared getCompanyBadge — supports any number of companies
                  const badge = getCompanyBadge(p.company);
                  const totalEmployeeDeductions = p.attendanceDeduction + p.providentFund + (p.configuredDeductions || 0) + (p.taxDeduction || 0) + (p.loanDeduction || 0);
                  return (
                    <tr key={p.employeeId} className={isBasicPayroll ? undefined : 'clickable-row'} title={isBasicPayroll ? undefined : 'Click to view salary details'}
                      onClick={ev => {
                        if (isBasicPayroll) return;
                        // Clicks on the row's own buttons and fields do their own thing.
                        if ((ev.target as HTMLElement).closest('button, a, input, select, label, .ui-menu')) return;
                        setDetailEmployeeId(p.employeeId);
                      }}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <EmployeeAvatar photoUrl={p.photoUrl} initials={initialsOf(p.employeeName)} tone="blue" size={34} />
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '13px', color: '#0f172a' }}>{p.employeeName}</strong>
                            {p.company && (
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                  border: `1px solid ${badge.borderColor}`,
                                  background: badge.background,
                                  color: badge.color,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {badge.icon} {p.company}
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                            <span style={{ fontSize: '11px', color: '#64748b' }}>
                              {p.employeeCode || 'No ID'}
                            </span>
                            <StatusBadge
                              status={p.status === 'processed' ? 'processed' : 'draft'}
                              label={p.status === 'processed' ? 'Processed' : 'Draft'}
                            />
                            {p.supportAmount ? (
                              <span className="ui-badge good" title={(p.supportDetails || []).map(s => `${s.reason}: Rs ${s.amount.toLocaleString()}`).join(', ') || 'Support'}>
                                +₨ {p.supportAmount.toLocaleString()} support
                              </span>
                            ) : null}
                            {p.loanDeduction ? (
                              <span className="ui-badge brand" title="Loan installment this month">
                                Loan ₨ {p.loanDeduction.toLocaleString()}
                              </span>
                            ) : null}
                          </div>
                          {!isBasicPayroll && p.changedSinceProcessed && (
                            <small style={{ display: 'block', fontSize: 10, color: '#b45309', marginTop: 2 }}>
                              Attendance changed after processing (would now be ₨ {(p.liveNetSalary ?? 0).toLocaleString()})
                            </small>
                          )}
                        </div>
                        </div>
                      </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <div>
                        {p.salaryMissing ? (
                          <strong style={{ fontSize: '12px', color: '#dc2626' }}>Salary not set</strong>
                        ) : (
                          <strong style={{ fontSize: '13px', color: '#1e293b' }}>
                            ₨ {p.basicSalary.toLocaleString()}
                          </strong>
                        )}
                        <small style={{ display: 'block', fontSize: '10px', color: '#64748b' }}>
                          PF: -₨ {p.providentFund.toLocaleString()}
                          {p.basicOverride != null && p.status !== 'processed' ? ' · this month only' : ''}
                        </small>
                      </div>
                      <button
                        type="button"
                        title={p.status === 'processed' ? 'Processed — reopen the month to edit' : 'Edit salary'}
                        disabled={p.status === 'processed'}
                        onClick={() => openSalaryModal(p)}
                        style={{
                          background: '#eff6ff',
                          color: '#1d4ed8',
                          border: '1px solid #bfdbfe',
                          borderRadius: '6px',
                          padding: '3px 6px',
                          fontSize: '11px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          lineHeight: 1,
                        }}
                        aria-label="Edit basic salary"
                      >
                        <Icon name="edit" size={12} />
                      </button>
                    </div>
                  </td>
                  <td>
                    {p.compensation ? (
                      <button
                        type="button"
                        title={p.compensationReason || 'Compensation'}
                        disabled={p.status === 'processed'}
                        onClick={() => openCompensation(p)}
                        style={{ background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                      >
                        + ₨ {p.compensation.toLocaleString()}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={p.status === 'processed'}
                        onClick={() => openCompensation(p)}
                        style={{ background: '#fff', color: '#64748b', border: '1px dashed #cbd5e1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', cursor: 'pointer' }}
                      >
                        Add
                      </button>
                    )}
                  </td>
                  <td>
                    {p.bonus > 0 ? (
                      <span
                        title={p.bonusReason || ''}
                        onClick={() => {
                          if (p.status === 'processed') return;
                          setBonusEmpId(p.employeeId);
                          setBonusAmount(p.bonus);
                          setBonusReason(p.bonusReason || 'Performance Bonus');
                          setShowBonusModal(true);
                        }}
                        role="button"
                        tabIndex={0}
                        style={{
                          background: '#f0fdf4',
                          color: '#166534',
                          border: '1px solid #bbf7d0',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                        }}
                      >
                        + ₨ {p.bonus.toLocaleString()}
                      </span>
                    ) : p.status === 'processed' ? (
                      <span style={{ fontSize: 11, color: '#94a3b8' }}>—</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setBonusEmpId(p.employeeId);
                          setBonusAmount('');
                          setShowBonusModal(true);
                        }}
                        style={{
                          background: 'none',
                          border: '1px dashed #cbd5e1',
                          color: '#64748b',
                          padding: '2px 8px',
                          borderRadius: '4px',
                          fontSize: '11px',
                          cursor: 'pointer',
                        }}
                      >
                        Add bonus
                      </button>
                    )}
                  </td>

                  {/* Deductions with Instant Waive / Override Action */}
                  <td>
                    {totalEmployeeDeductions > 0 ? (
                      <div>
                        <span
                          style={{
                            background: '#fef2f2',
                            color: '#dc2626',
                            border: '1px solid #fecaca',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                          }}
                        >
                          - ₨ {totalEmployeeDeductions.toLocaleString()}
                        </span>
                        {!isBasicPayroll && (
                        <div style={{ display: 'flex', gap: '4px', alignItems: 'center', marginTop: '3px' }}>
                          <small style={{ fontSize: '10px', color: '#991b1b' }}>
                            {[
                              (p.absentDays || 0) + (p.incompleteDays || 0) ? `Absent ${(p.absentDays || 0) + (p.incompleteDays || 0)}d` : '',
                              p.totalHalfDays ? `Half ${p.totalHalfDays}d` : '',
                              p.totalLateDays ? `Late ${p.totalLateDays}d` : '',
                              p.unpaidLeaveDays ? `Unpaid leave ${p.unpaidLeaveDays}d` : '',
                              p.notJoinedDays ? `Not joined ${p.notJoinedDays}d` : '',
                              p.providentFund ? `PF Rs ${p.providentFund.toLocaleString()}` : '',
                              p.configuredDeductions ? `Other Rs ${p.configuredDeductions.toLocaleString()}` : '',
                              p.taxDeduction ? `Tax Rs ${p.taxDeduction.toLocaleString()}` : '',
                              p.loanDeduction ? `Loan Rs ${p.loanDeduction.toLocaleString()}` : '',
                            ].filter(Boolean).join(' · ')}{' '}
                            <button type="button" onClick={() => setBreakdownEmp(p)}
                              style={{ background: 'none', border: 0, color: '#382665', textDecoration: 'underline', cursor: 'pointer', fontSize: '10px', padding: 0 }}>
                              details
                            </button>
                          </small>
                          {p.attendanceDeduction > 0 && <button
                            type="button"
                            disabled={p.status === 'processed'}
                            onClick={() => {
                              setWaiveEmp(p);
                              setCustomDeduction(p.attendanceDeduction);
                              setWaiveNote('');
                              setShowWaiveModal(true);
                            }}
                            style={{
                              background: '#f0fdf4',
                              color: '#166534',
                              border: '1px solid #bbf7d0',
                              borderRadius: '3px',
                              padding: '1px 5px',
                              fontSize: '10px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                            title="Click to waive off / adjust this deduction"
                          >
                            Waive off
                          </button>}
                        </div>
                        )}
                      </div>
                    ) : p.isWaived ? (
                      <div>
                        <span
                          style={{
                            background: '#f0fdf4',
                            color: '#166534',
                            border: '1px solid #bbf7d0',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            fontSize: '11px',
                            fontWeight: 700,
                            display: 'inline-block',
                          }}
                        >
                          Waived by admin (₨ 0)
                        </span>
                        <button
                          type="button"
                          disabled={p.status === 'processed'}
                          onClick={() => {
                            setWaiveEmp(p);
                            setCustomDeduction(0);
                            setWaiveNote('');
                            setShowWaiveModal(true);
                          }}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#2563eb',
                            fontSize: '10px',
                            cursor: 'pointer',
                            display: 'block',
                            marginTop: '2px',
                          }}
                        >
                          Edit Waiver
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: '11px', color: '#16a34a', fontWeight: 600 }}>
                        ₨ 0
                      </span>
                    )}
                  </td>

                  <td>
                    <strong style={{ fontSize: '14px', color: '#0f172a', fontWeight: 800 }}>
                      ₨ {p.netSalary.toLocaleString()}
                    </strong>
                  </td>

                  <td style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                    {isBasicPayroll ? (
                      <button
                        type="button"
                        className="secondary-btn btn-sm"
                        disabled={p.salaryMissing}
                        onClick={() => setSelectedSlip(p)}
                        title={p.salaryMissing ? 'Set salary first to view payslip' : 'View payslip'}
                        aria-label={`View payslip for ${p.employeeName}`}
                        style={{
                          padding: '5px 10px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11.5,
                        }}
                      >
                        <Icon name="file" size={14} /> Payslip
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="secondary-btn btn-sm"
                        onClick={() => setDetailEmployeeId(p.employeeId)}
                        title="View salary details"
                        aria-label={`View salary details for ${p.employeeName}`}
                        style={{
                          padding: '6px 9px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Icon name="eye" size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}

      {confirmNode}

      {/* Modal: Loans for one employee */}
      {loanEmp && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.currentTarget === e.target) { setLoanEmp(null); fetchPayroll(month); void loadPendingLoans(); } }}>
          <div className="modal" style={{ maxWidth: 760, width: '100%', maxHeight: '92vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">LOANS &amp; SUPPORT</p>
                <h2 style={{ fontSize: 17 }}>{loanEmp.employeeName}{loanEmp.employeeCode ? ` · ${loanEmp.employeeCode}` : ''}</h2>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
                  Support that is not repaid is added to its month&apos;s salary. Loan installments are taken from net pay while &quot;Deduct from salary&quot; is on, until repaid
                  {loanEmp.status === 'processed' ? `. ${month} is already processed, so changes apply from next month (or reopen ${month}).` : '.'}
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => { setLoanEmp(null); fetchPayroll(month); void loadPendingLoans(); }}>×</button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto' }}>
              <EmployeeLoans employeeId={loanEmp.employeeId} editable />
            </div>
            <div className="modal-footer">
              <span style={{ marginRight: 'auto', fontSize: 12, color: '#64748b' }}>Saved immediately. Payroll refreshes when you close.</span>
              <button type="button" className="primary-btn" onClick={() => { setLoanEmp(null); fetchPayroll(month); void loadPendingLoans(); }}>Done</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Salary (this month only vs ongoing) */}
      {showSalaryModal && salaryEmp && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setShowSalaryModal(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">EDIT SALARY</p>
                <h2>{salaryEmp.employeeName}</h2>
                <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>
                  {salaryEmp.employeeCode || 'No Employee ID'}
                </p>
              </div>
              <div style={{ marginLeft: 'auto', marginRight: 12 }}>
                <EmployeeAvatar photoUrl={(salaryEmp as any).photoUrl} initials={initialsOf(salaryEmp.employeeName)} tone="blue" size={64} />
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setShowSalaryModal(false)}>
                ×
              </button>
            </div>

            <form onSubmit={handleUpdateBasicSalary}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'grid', gap: 8, fontSize: 12, color: '#334155' }}>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                    <input type="radio" checked={salaryScope === 'ongoing'} onChange={() => setSalaryScope('ongoing')} />
                    <span>
                      <b>Change ongoing salary</b> — applies from the chosen month onward (raise, new joiner, correction).
                      Months already processed are not changed.
                    </span>
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: salaryEmp.salaryMissing ? 'not-allowed' : 'pointer', opacity: salaryEmp.salaryMissing ? 0.5 : 1 }}>
                    <input
                      type="radio"
                      disabled={salaryEmp.salaryMissing}
                      checked={salaryScope === 'month'}
                      onChange={() => setSalaryScope('month')}
                    />
                    <span>
                      <b>This month only ({month})</b> — one-time adjustment. Next month goes back to the ongoing salary.
                    </span>
                  </label>
                </div>

                <label className="field wide">
                  <span>Basic Salary (PKR)</span>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 95000"
                    value={newBasicSalary}
                    onChange={e => setNewBasicSalary(e.target.value === '' ? '' : Number(e.target.value))}
                    required
                    autoFocus
                  />
                  <small style={{ color: '#64748b', fontSize: '11px' }}>
                    Ongoing salary: {salaryEmp.baseBasicSalary != null ? `₨ ${salaryEmp.baseBasicSalary.toLocaleString()}` : 'not set'}
                    {salaryEmp.basicOverride != null ? ` · This month: ₨ ${salaryEmp.basicOverride.toLocaleString()}` : ''}
                  </small>
                </label>

                {salaryScope === 'ongoing' && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                      <label className="field">
                        <span>Provident Fund (PKR)</span>
                        <input type="number" min="0" value={newPf} placeholder="0"
                          onChange={e => setNewPf(e.target.value === '' ? '' : Number(e.target.value))} />
                      </label>
                      <label className="field">
                        <span>Accommodation (PKR)</span>
                        <input type="number" min="0" value={newAccommodation} placeholder="0"
                          onChange={e => setNewAccommodation(e.target.value === '' ? '' : Number(e.target.value))} />
                      </label>
                    </div>
                    <label className="field wide">
                      <span>Effective from</span>
                      <input type="month" value={effectiveMonth} onChange={e => setEffectiveMonth(e.target.value)} required />
                    </label>
                  </>
                )}

                <label className="field wide">
                  <span>Reason (required)</span>
                  <input
                    type="text"
                    value={salaryReason}
                    onChange={e => setSalaryReason(e.target.value)}
                    placeholder={salaryScope === 'ongoing' ? 'e.g. Annual increment 2026' : 'e.g. Joined mid-month, pro-rated'}
                    required
                  />
                </label>
              </div>

              <div className="modal-footer">
                {salaryScope === 'month' && salaryEmp.basicOverride != null && (
                  <button type="button" className="secondary-btn" onClick={removeMonthBasic} disabled={working} style={{ marginRight: 'auto' }}>
                    Use ongoing salary
                  </button>
                )}
                <button type="button" className="secondary-btn" onClick={() => setShowSalaryModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="primary-btn" disabled={working}>
                  {working ? 'Saving…' : salaryScope === 'ongoing' ? 'Save Ongoing Salary' : `Save for ${month}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Assign Bonus */}
      {showBonusModal && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setShowBonusModal(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '440px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">COMPENSATION</p>
                <h2>Assign Performance Bonus</h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowBonusModal(false)}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleAssignBonus}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <label className="field wide">
                  <span>Employee</span>
                  <select
                    value={bonusEmpId}
                    onChange={e => setBonusEmpId(Number(e.target.value))}
                    required
                  >
                    {payroll.filter(p => p.status !== 'processed').map(p => {
                      const badge = getCompanyBadge(p.company);
                      return (
                        <option key={p.employeeId} value={p.employeeId}>
                          {p.employeeName} ({p.employeeCode ? `${p.employeeCode} · ` : ''}{badge.icon} {p.company || 'Unassigned'})
                        </option>
                      );
                    })}
                  </select>
                </label>

                <label className="field wide">
                  <span>Bonus Amount (PKR) — {month} only, 0 removes it</span>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 15000"
                    value={bonusAmount}
                    onChange={e => setBonusAmount(e.target.value === '' ? '' : Number(e.target.value))}
                    required
                  />
                </label>

                <label className="field wide">
                  <span>Reason (required)</span>
                  <input
                    type="text"
                    value={bonusReason}
                    onChange={e => setBonusReason(e.target.value)}
                    placeholder="e.g. Q3 Performance Incentive"
                    required
                  />
                </label>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setShowBonusModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="primary-btn" disabled={working}>
                  {working ? 'Saving…' : 'Save Bonus'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Waive Off / Adjust Deduction */}
      {showWaiveModal && waiveEmp && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) {
              setShowWaiveModal(false);
              setWaiveEmp(null);
            }
          }}
        >
          <div className="modal" style={{ maxWidth: '460px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">ADMINISTRATIVE OVERRIDE</p>
                <h2>Waive / Adjust Deductions</h2>
                <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>
                  {waiveEmp.employeeName} {waiveEmp.employeeCode ? `(${waiveEmp.employeeCode})` : ''}
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => {
                  setShowWaiveModal(false);
                  setWaiveEmp(null);
                }}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleApplyDeductionOverride}>
              <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ padding: '12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span style={{ fontSize: '12px', color: '#991b1b' }}>Calculated Deduction:</span>
                    <strong style={{ fontSize: '13px', color: '#dc2626' }}>
                      ₨ {(waiveEmp.calculatedDeduction ?? waiveEmp.attendanceDeduction).toLocaleString()}
                    </strong>
                  </div>
                  <div style={{ fontSize: '11px', color: '#991b1b' }}>
                    {waiveEmp.leaveDeduction > 0 && <span>• Excess Leaves (LOP): ₨ {waiveEmp.leaveDeduction.toLocaleString()} </span>}
                    {waiveEmp.lateDeduction > 0 && <span>• Late Arrivals: ₨ {waiveEmp.lateDeduction.toLocaleString()}</span>}
                  </div>
                </div>

                <label className="field wide">
                  <span>Adjusted Deduction Amount (PKR)</span>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="number"
                      min="0"
                      value={customDeduction}
                      onChange={e => setCustomDeduction(e.target.value === '' ? '' : Number(e.target.value))}
                      style={{ flex: 1 }}
                      placeholder="0"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setCustomDeduction(0)}
                      style={{
                        background: '#f0fdf4',
                        color: '#166534',
                        border: '1px solid #bbf7d0',
                        padding: '0 12px',
                        borderRadius: '6px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Set ₨ 0 (100% Free)
                    </button>
                  </div>
                  <small style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
                    Enter 0 to completely forgive/waive off all attendance deductions.
                  </small>
                </label>

                <label className="field wide">
                  <span>Reason for Waiver / Override</span>
                  <select
                    value={waiveReason}
                    onChange={e => setWaiveReason(e.target.value)}
                  >
                    <option value="Approved by Management">Approved by Management (Excused)</option>
                    <option value="Special Approval by CEO">Special Approval by CEO / Director</option>
                    <option value="Medical / Emergency Grace">Medical / Emergency Grace</option>
                    <option value="Biometric Device Hardware Glitch">Biometric Device Hardware Glitch</option>
                    <option value="Other">Other (explain below)</option>
                  </select>
                </label>

                <label className="field wide">
                  <span>Note {waiveReason === 'Other' ? '(required)' : '(optional)'}</span>
                  <input
                    type="text"
                    value={waiveNote}
                    onChange={e => setWaiveNote(e.target.value)}
                    placeholder="e.g. Approved by CEO on WhatsApp, 3 Oct"
                    required={waiveReason === 'Other'}
                  />
                  <small style={{ fontSize: '11px', color: '#64748b' }}>Applies to {month} only and is recorded in History.</small>
                </label>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => {
                    setShowWaiveModal(false);
                    setWaiveEmp(null);
                  }}
                >
                  Cancel
                </button>
                {waiveEmp.deductionOverride != null && (
                  <button type="button" className="secondary-btn" onClick={removeDeductionOverride} disabled={working} style={{ marginRight: 'auto' }}>
                    Use calculated deduction
                  </button>
                )}
                <button type="submit" className="primary-btn" disabled={working}>
                  {working ? 'Saving…' : 'Save & Apply Override'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Payroll history (audit) */}
      {historyEmp && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setHistoryEmp(null);
          }}
        >
          <div className="modal" style={{ maxWidth: '720px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">AUDIT TRAIL</p>
                <h2>Payroll History</h2>
                <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>
                  {historyEmp.employeeName} {historyEmp.employeeCode ? `(${historyEmp.employeeCode})` : ''}
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setHistoryEmp(null)}>×</button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 16 }}>
              {historyLoading && <p style={{ fontSize: 12, color: '#64748b' }}>Loading…</p>}
              {!historyLoading && (
                <>
                  <div>
                    <h3 style={{ fontSize: 12, margin: '0 0 6px', color: '#334155' }}>Ongoing salary</h3>
                    {salaryHistory.length === 0 ? (
                      <p style={{ fontSize: 12, color: '#94a3b8', margin: 0 }}>No ongoing salary set yet.</p>
                    ) : (
                      <div className="responsive-table">
                        <table>
                          <thead>
                            <tr><th>From</th><th>Basic</th><th>PF</th><th>Accommodation</th><th>Reason</th><th>By</th></tr>
                          </thead>
                          <tbody>
                            {salaryHistory.map((r, i) => (
                              <tr key={i}>
                                <td>{r.effectiveMonth === '2000-01' ? 'Initial' : r.effectiveMonth}</td>
                                <td>₨ {Number(r.basicSalary).toLocaleString()}</td>
                                <td>₨ {Number(r.providentFund).toLocaleString()}</td>
                                <td>₨ {Number(r.accommodation).toLocaleString()}</td>
                                <td style={{ fontSize: 11 }}>{r.reason || '—'}</td>
                                <td style={{ fontSize: 11 }}>{r.changedBy || 'system'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  <div>
                    <h3 style={{ fontSize: 12, margin: '0 0 6px', color: '#334155' }}>All changes</h3>
                    {history.length === 0 ? (
                      <p style={{ fontSize: 12, color: '#94a3b8', margin: 0 }}>No changes recorded yet.</p>
                    ) : (
                      <div className="responsive-table" style={{ maxHeight: 320, overflowY: 'auto' }}>
                        <table>
                          <thead>
                            <tr><th>When</th><th>Month</th><th>Change</th><th>Before</th><th>After</th><th>Reason</th><th>By</th></tr>
                          </thead>
                          <tbody>
                            {history.map(h => (
                              <tr key={h.id}>
                                <td style={{ fontSize: 11, whiteSpace: 'nowrap' }}>
                                  {new Date(h.createdAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' })}
                                </td>
                                <td style={{ fontSize: 11 }}>{h.month}</td>
                                <td style={{ fontSize: 11, fontWeight: 600 }}>{ACTION_LABELS[h.action] || h.action}</td>
                                <td style={{ fontSize: 11 }}>{formatAuditValue(h.oldValue)}</td>
                                <td style={{ fontSize: 11 }}>{formatAuditValue(h.newValue)}</td>
                                <td style={{ fontSize: 11 }}>{h.reason || '—'}</td>
                                <td style={{ fontSize: 11 }}>{h.changedBy || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setHistoryEmp(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: View Individual Payslip (Clean Dynamic Company Template) */}
      {compEmp && (
        <div className="modal-backdrop" style={{ zIndex: 9998 }} onMouseDown={e => { if (e.currentTarget === e.target) setCompEmp(null); }}>
          <div className="modal" style={{ width: 'min(460px, 100%)' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">COMPENSATION · {month}</p>
                <h2 style={{ fontSize: 16 }}>{compEmp.employeeName}</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
                  Extra pay for this month only, e.g. extra hours or weekend work. Overtime is not paid automatically. 0 removes it.
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setCompEmp(null)}>×</button>
            </div>
            <div className="modal-body" style={{ display: 'grid', gap: 10 }}>
              <label className="field">
                <span>Amount (Rs)</span>
                <input type="number" min={0} value={compAmount} onChange={e => setCompAmount(e.target.value)} placeholder="e.g. 5000" />
              </label>
              <label className="field">
                <span>Reason (shown on the payslip)</span>
                <input value={compReason} onChange={e => setCompReason(e.target.value)} placeholder="e.g. 12 extra hours during release week" maxLength={200} />
              </label>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setCompEmp(null)}>Cancel</button>
              <button type="button" className="primary-btn" disabled={working} onClick={saveCompensation}>
                {working ? 'Saving…' : 'Save compensation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {breakdownEmp && (
        <div className="modal-backdrop" style={{ zIndex: 9998 }} onMouseDown={e => { if (e.currentTarget === e.target) setBreakdownEmp(null); }}>
          <div className="modal" style={{ width: 'min(620px, 100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">DEDUCTION DETAILS · {month}</p>
                <h2 style={{ fontSize: 16 }}>{breakdownEmp.employeeName}</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
                  Daily rate ₨ {breakdownEmp.dailyRate.toLocaleString()} (basic ÷ {breakdownEmp.divisorDays ?? breakdownEmp.calendarDays ?? '—'} days) · shift {breakdownEmp.shiftStart ?? '09:00'}–{breakdownEmp.shiftEnd ?? '18:00'} · late grace {breakdownEmp.graceMinutes ?? 15} min · half day after {breakdownEmp.halfDayTime ?? '13:00'}{breakdownEmp.halfDayGraceMinutes ? ` + ${breakdownEmp.halfDayGraceMinutes} min grace` : ''}
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setBreakdownEmp(null)}>×</button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
                {[
                  ['Present', breakdownEmp.presentDays], ['Late', breakdownEmp.totalLateDays], ['Half days', breakdownEmp.totalHalfDays],
                  ['Absent / incomplete', (breakdownEmp.absentDays || 0) + (breakdownEmp.incompleteDays || 0)],
                  ['Leave', breakdownEmp.leaveDays], ['HR corrected', breakdownEmp.correctedDays], ['Not joined', breakdownEmp.notJoinedDays], ['Paid days', breakdownEmp.paidDays],
                ].map(([l, v]) => (
                  <div key={String(l)} style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 8px', background: '#f8fafc' }}>
                    <div style={{ fontSize: 10.5, color: '#64748b', fontWeight: 700 }}>{l}</div>
                    <div style={{ fontSize: 17, fontWeight: 800 }}>{v ?? 0}</div>
                  </div>
                ))}
              </div>
              {(breakdownEmp.deductedDays || []).length === 0 ? (
                <p style={{ fontSize: 13, color: '#15803d', margin: 0 }}>No deducted days this month.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9' }}>
                      <th style={{ textAlign: 'left', padding: '6px 8px' }}>Date</th>
                      <th style={{ textAlign: 'left', padding: '6px 8px' }}>Reason</th>
                      <th style={{ textAlign: 'right', padding: '6px 8px' }}>Deducted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(breakdownEmp.deductedDays || []).map(d => (
                      <tr key={d.date + d.kind} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{d.date} <span style={{ color: '#94a3b8' }}>{d.dayName}</span></td>
                        <td style={{ padding: '6px 8px', color: d.kind === 'absent' ? '#b91c1c' : d.kind === 'half_day' ? '#c2410c' : '#92400e' }}>{d.label}</td>
                        <td style={{ padding: '6px 8px', textAlign: 'right', fontWeight: 700 }}>₨ {d.amount.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {(breakdownEmp.componentBreakdown || []).length > 0 && <div style={{ marginTop: 14 }}>
                <strong style={{ fontSize: 12 }}>Configured salary components</strong>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 5 }}>
                  <tbody>{breakdownEmp.componentBreakdown!.map((item, i) => <tr key={`${item.name}-${i}`} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '5px 8px' }}>{item.name} <span style={{ color: '#64748b' }}>({item.kind})</span></td>
                    <td style={{ textAlign: 'right', padding: '5px 8px' }}>{item.kind === 'allowance' ? '+' : '−'} ₨ {item.amount.toLocaleString()}</td>
                  </tr>)}</tbody>
                </table>
              </div>}
              <p style={{ fontSize: 11.5, color: '#64748b', margin: '10px 0 0' }}>
                A wrong day? Fix it in Attendance → Employee Inspector → click the day → “Correct this day”. Payroll updates immediately.
              </p>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setBreakdownEmp(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {selectedSlip && (
        <Payslip
          slip={selectedSlip as any}
          month={month}
          onClose={() => setSelectedSlip(null)}
          onWaive={() => {
            setWaiveEmp(selectedSlip);
            setCustomDeduction(0);
            setShowWaiveModal(true);
          }}
        />
      )}

    </>
  );
}

