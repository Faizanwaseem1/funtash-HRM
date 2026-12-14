export const initialsOf = (name: string) =>
  (name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

export type PayrollItem = {
  employeeId: number;
  employeeName: string;
  photoUrl?: string;
  employeeCode: string;
  company?: string;
  basicSalary: number;
  providentFund: number;
  accommodation: number;
  bonus: number;
  leaveDeduction: number;
  lateDeduction: number;
  attendanceDeduction: number;
  totalLateDays?: number;
  freeLateDaysUsed?: number;
  billableLateDays?: number;
  totalHalfDays?: number;
  halfDayAbsents?: number;
  overtimeHours: string;
  netSalary: number;
  /** Loan installments taken this month (see app/lib/payroll/loans.ts). */
  loanDeduction?: number;
  loanDetails?: { loanId: number; reason: string; kind?: string; amount: number; total: number; remaining: number }[];
  /** Non-repayable support (e.g. Welcome bonus) added to this month's salary. */
  supportAmount?: number;
  supportDetails?: { id: number; reason: string; amount: number }[];
  status: string;
  quotaUsed?: number;
  unapprovedDaysCount?: number;
  dailyRate: number;
  isWaived?: boolean;
  waiverReason?: string;
  id?: number | null;
  overtimeCompensation?: number;
  salaryMissing?: boolean;
  baseBasicSalary?: number | null;
  basicOverride?: number | null;
  deductionOverride?: number | null;
  calculatedDeduction?: number;
  adjustmentReason?: string | null;
  bonusReason?: string | null;
  changedSinceProcessed?: boolean;
  liveNetSalary?: number | null;
  processedAt?: number | null;
  employeeStatus?: string;
  designation?: string;
  department?: string;
  workingEmail?: string;
  joinedAt?: string | null;
  cnic?: string;
  compensation?: number;
  compensationReason?: string | null;
  halfDayDeduction?: number;
  absentDeduction?: number;
  notJoinedDeduction?: number;
  calendarDays?: number;
  workingDays?: number;
  presentDays?: number;
  totalLateMinutes?: number;
  absentDays?: number;
  incompleteDays?: number;
  leaveDays?: number;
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
  configuredAllowances?: number;
  configuredDeductions?: number;
  taxDeduction?: number;
  overtimePay?: number;
  paidLeaveDays?: number;
  unpaidLeaveDays?: number;
  unpaidLeaveDeduction?: number;
  componentBreakdown?: { name: string; kind: string; amount: number; taxable?: boolean }[];
  deductedDays?: { date: string; dayName: string; kind: string; label: string; amount: number }[];
  attendanceDetails?: { date: string; status: string; deductionAmount: number; deductionReason: string }[];
  snapshotMissing?: boolean;
  configuredAllowanceLines?: { id: number; name: string; amount: number; isTaxable: boolean }[];
  configuredDeductionLines?: { id: number; name: string; amount: number; isTaxable: boolean }[];
};

export type HistoryEntry = {
  id: number;
  month: string;
  action: string;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  changedBy: string | null;
  createdAt: number;
};

export type SalaryEntry = {
  basicSalary: number;
  providentFund: number;
  accommodation: number;
  effectiveMonth: string;
  reason: string | null;
  changedBy: string | null;
  createdAt: number;
};

export const ACTION_LABELS: Record<string, string> = {
  salary_set: 'Base Salary Set',
  bonus_updated: 'Bonus Updated',
  basic_override: 'Month Basic Salary Overridden',
  deduction_override: 'Deduction Overridden',
  compensation_updated: 'Compensation / Arrears Updated',
  processed: 'Month Processed & Locked',
  reopened: 'Month Reopened',
};

export function formatAuditValue(v: string | null) {
  if (!v) return '—';
  try {
    const o = JSON.parse(v);
    if (o && typeof o === 'object') {
      return Object.entries(o)
        .filter(([, val]) => val !== null && val !== undefined && val !== '')
        .map(([k, val]) => `${k}: ${typeof val === 'number' ? val.toLocaleString() : val}`)
        .join(', ');
    }
  } catch {
    // plain value
  }
  const n = Number(v);
  return Number.isFinite(n) ? `Rs ${n.toLocaleString()}` : v;
}

export function getAmountInWords(amount: number): string {
  if (!amount || amount <= 0) return 'Pakistani Rupee Zero Only';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const convertThreeDigits = (n: number): string => {
    if (n === 0) return '';
    if (n < 20) return ones[n] + ' ';
    if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 ? '-' + ones[n % 10] : '') + ' ';
    return ones[Math.floor(n / 100)] + ' Hundred ' + (n % 100 ? convertThreeDigits(n % 100) : '');
  };

  const crore = Math.floor(amount / 10000000);
  const lakh = Math.floor((amount % 10000000) / 100000);
  const thousand = Math.floor((amount % 100000) / 1000);
  const remainder = Math.floor(amount % 1000);

  let str = '';
  if (crore > 0) str += convertThreeDigits(crore) + 'Crore ';
  if (lakh > 0) str += convertThreeDigits(lakh) + 'Lakh ';
  if (thousand > 0) str += convertThreeDigits(thousand) + 'Thousand ';
  if (remainder > 0) str += convertThreeDigits(remainder);

  return `Pakistani Rupee ${str.trim()} Only`;
}
