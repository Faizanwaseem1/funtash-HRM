import { FEATURES } from '@/app/lib/features';

export type PersonalLeave = {
  id: number;
  leaveType: string;
  startsOn: string;
  endsOn: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  appliedAt: string;
  isHalfDay?: boolean;
  halfDaySession?: string | null;
  totalDays?: number | null;
  paidDays?: number;
  unpaidDays?: number;
  isPaid?: boolean | null;
};

export type CalendarDay = {
  dayNumber: number;
  dateStr: string;
  dayName: string;
  checkIn?: string;
  checkOut?: string;
  status: 'Present' | 'Late' | 'Half-Day' | 'Incomplete' | 'Leave' | 'Absent' | 'Holiday' | 'Weekend' | 'Upcoming' | 'Future';
  lateMinutes?: number;
  overtime?: string;
  isHoliday?: boolean;
  holidayName?: string;
  isWeekend?: boolean;
};

export type PersonalPayslip = {
  id: number;
  month: string;
  basicSalary: number;
  accommodation: number;
  medicalAllowance: number;
  bonus: number;
  bonusReason?: string | null;
  compensation: number;
  compensationReason: string | null;
  configuredAllowances: number;
  configuredDeductions: number;
  taxDeduction: number;
  adjustmentReason: string | null;
  overtimeHours: string;
  overtimePay: number;
  providentFund: number;
  lateDeductions: number;
  absenceDeduction: number;
  halfDayDeduction: number;
  unpaidLeaveDeduction: number;
  notJoinedDeduction: number;
  leaveDeduction: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  attendanceDeduction: number;
  loanDeduction: number;
  loanDetails: { reason: string; amount: number; total: number; remaining: number }[];
  attendanceSummary: string;
  attendanceDetails: { date: string; status: string; deductionAmount: number; deductionReason: string }[];
  attendanceSnapshotAvailable: boolean;
  designation: string;
  joinedAt: string;
  grossSalary: number;
  netSalary: number;
  paymentDate: string;
  status: 'Processed' | 'Processing' | 'Draft';
  companyName?: string;
  companyLogoUrl?: string | null;
  companyAddress?: string;
  companyWebsite?: string;
};

export const employeeNav = [
  { key: 'Overview', label: 'Overview', icon: '⌂' },
  { key: 'Attendance', label: 'Attendance', icon: '◷' },
  { key: 'Leaves', label: 'Leave & Quota', icon: '◇' },
  { key: 'Payroll', label: 'Salary & Slips', icon: '▣' },
  { key: 'Performance', label: 'Performance', icon: '★' },
  { key: 'Documents', label: 'My Documents', icon: '🗂' },
  { key: 'Loans', label: 'My Loans', icon: '💳' },
  { key: 'Assets', label: 'My Assets', icon: '⧉' },
  { key: 'Meetings', label: 'Video Meetings', icon: '📹' },
  { key: 'Notices', label: 'Announcements', icon: '◫' },
].filter(n => n.key !== 'Meetings' || FEATURES.videoMeetings);

export const monthsList = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
