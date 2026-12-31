'use client';

import { BrandMark } from '@/app/components/common/BrandMark';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { UserSession } from '@/app/components/auth/Login';
import { NotificationItem, NotificationPanel } from '@/app/components/common/UI';
import { companyLogoSrc, getCompanyDetails, registerCompanies } from '@/app/types/hrm';
import { downloadHtmlAsPdf } from '@/app/lib/htmlToPdf';
import { FEATURES } from '@/app/lib/features';
import { VideoMeetings } from '@/app/components/meetings/VideoMeetings';
import { DOC_KINDS, MAX_DOC_LABEL, tooLargeFiles, type EmployeeDoc } from '@/app/lib/employees/document-kinds';
import { Icon, StatusBadge } from '@/app/components/common/ui-kit';
import { EmployeeLoans } from '@/app/components/employees/EmployeeLoans';
import { EmployeeAssets } from '@/app/components/inventory/EmployeeAssets';
import { EmployeePerformanceView } from './EmployeePerformanceView';
import { GEO_MESSAGES, MAX_CHECKIN_ACCURACY_METERS } from '@/app/lib/attendance/geolocation';

import { getAmountInWords } from '@/app/components/payroll/payrollTypes';
import {
  employeeNav,
  monthsList,
  type CalendarDay,
  type PersonalLeave,
  type PersonalPayslip,
} from './portalTypes';

export function EmployeePortal({
  session,
  flash,
  onLogout,
  onOpenAdmin,
  adminRoleName,
}: {
  session: UserSession;
  flash: (s: string) => void;
  onLogout: () => void;
  /** Set when this employee has an admin-panel role (Users & Access → Roles). */
  onOpenAdmin?: () => void;
  adminRoleName?: string;
}) {
  const [active, setActive] = useState('Overview');
  const [mobileOpen, setMobileOpen] = useState(false);

  const planCode = session.subscription?.planCode?.toLowerCase() ?? null;
  const allowedPages = session.subscription?.allowedPages ?? null;
  const hasPage = (page: string) => Boolean(allowedPages && allowedPages.includes(page));
  const isStarter = planCode === 'starter';
  const hasAttendance = hasPage('Attendance');
  const hasLeaves = hasPage('Leave');
  const hasPayroll = hasPage('Payroll');
  const hasPerformance = hasPage('Performance');
  const hasDocuments = Boolean(planCode && !isStarter);
  const hasLoans = Boolean(planCode && !isStarter);
  const hasAssets = hasPage('Inventory');
  const hasAnnouncements = hasPage('Announcements');

  const visibleNav = useMemo(() => {
    return employeeNav.filter(item => {
      if (item.key === 'Attendance') return hasAttendance;
      if (item.key === 'Leaves') return hasLeaves;
      if (item.key === 'Payroll') return hasPayroll;
      if (item.key === 'Performance') return hasPerformance;
      if (item.key === 'Documents') return hasDocuments;
      if (item.key === 'Loans') return hasLoans;
      if (item.key === 'Assets') return hasAssets;
      if (item.key === 'Notices') return hasAnnouncements;
      return true;
    });
  }, [hasAttendance, hasLeaves, hasPayroll, hasPerformance, hasDocuments, hasLoans, hasAssets, hasAnnouncements]);

  // Check URL params for direct meeting / My Assets links on client mount
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const id = setTimeout(() => {
      if (FEATURES.videoMeetings && params.get('meeting')) {
        setActive('Meetings');
      }
      const tab = String(params.get('tab') || '');
      if (tab.toLowerCase() === 'assets' && hasAssets) setActive('Assets');
    }, 0);
    return () => clearTimeout(id);
  }, [hasAssets]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  // Change password (forced on first sign-in with a temporary password).
  const [pwOpen, setPwOpen] = useState(false);
  const [pwDone, setPwDone] = useState(false);
  const mustChange = Boolean(session.mustChangePassword) && !pwDone;
  const [pwForm, setPwForm] = useState({ current: '', next: '', confirm: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwShow, setPwShow] = useState<{ current: boolean; next: boolean; confirm: boolean }>({ current: false, next: false, confirm: false });
  const [pwError, setPwError] = useState('');
  const submitPassword = async (e: FormEvent) => {
    e.preventDefault();
    setPwError('');
    if (pwForm.next !== pwForm.confirm) { setPwError('The new passwords do not match.'); return; }
    setPwBusy(true);
    try {
      const res = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: pwForm.current, newPassword: pwForm.next }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) { setPwError(data.error || `Could not change password (HTTP ${res.status}).`); return; }
      setPwDone(true);
      setPwOpen(false);
      setPwForm({ current: '', next: '', confirm: '' });
      setPwShow({ current: false, next: false, confirm: false });
      try {
        const saved = JSON.parse(localStorage.getItem('hrm_session') || 'null');
        if (saved) localStorage.setItem('hrm_session', JSON.stringify({ ...saved, mustChangePassword: false }));
      } catch { /* ignore */ }
      try { window.dispatchEvent(new Event('hrm:refresh-session')); } catch { /* ignore */ }
      flash('Password changed.');
    } catch {
      setPwError('Could not reach the server. Try again.');
    } finally {
      setPwBusy(false);
    }
  };
  const [selectedSlip, setSelectedSlip] = useState<PersonalPayslip | null>(null);
  // Own company logo (sidebar brand) and own profile photo.
  const [companyLogo, setCompanyLogo] = useState<string | null>(null);
  const [myPhoto, setMyPhoto] = useState('');
  useEffect(() => {
    fetch('/api/companies', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ companies?: { name: string; logoUrl?: string | null }[] }>) : { companies: [] }))
      .then(d => {
        const list = d.companies || [];
        registerCompanies(list);
        setCompanyLogo(list.find(c => c.name === session.company)?.logoUrl || list[0]?.logoUrl || null);
      })
      .catch(() => {});
    fetch('/api/employees', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ employees?: { photoUrl?: string }[] }>) : { employees: [] }))
      .then(d => setMyPhoto(d.employees?.[0]?.photoUrl || ''))
      .catch(() => {});
  }, [session.company]);

  const [hasUnreadNotice, setHasUnreadNotice] = useState(true);

  // Own documents that HR has made visible.
  const [myDocs, setMyDocs] = useState<EmployeeDoc[] | null>(null);
  const [docBusyKind, setDocBusyKind] = useState('');
  const [docError, setDocError] = useState('');
  const docInputs = useRef<Record<string, HTMLInputElement | null>>({});
  useEffect(() => {
    if (active !== 'Documents' || !hasDocuments) return;
    fetch('/api/employees/files', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ documents?: EmployeeDoc[] }>) : { documents: [] }))
      .then(d => setMyDocs(d.documents || []))
      .catch(() => setMyDocs([]));
  }, [active, hasDocuments]);
  const uploadMyDoc = async (kind: string, files: FileList | null) => {
    if (!files?.length) return;
    const big = tooLargeFiles(Array.from(files));
    if (big.length) {
      setDocError(`Not uploaded: ${big.join(', ')} exceeds ${MAX_DOC_LABEL}.`);
      return;
    }
    setDocBusyKind(kind);
    setDocError('');
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      Array.from(files).forEach(f => fd.append('file', f));
      const res = await fetch('/api/employees/files', { method: 'POST', body: fd });
      const data = (await res.json().catch(() => ({}))) as { documents?: EmployeeDoc[]; error?: string };
      if (!res.ok) {
        setDocError(data.error || 'Could not upload document.');
        return;
      }
      setMyDocs(data.documents || []);
      flash('Document uploaded for HR verification.');
    } catch {
      setDocError('Could not reach the server.');
    } finally {
      setDocBusyKind('');
    }
  };
    // ⭐ Real payslips from the DB
  const [realPayslips, setRealPayslips] = useState<PersonalPayslip[]>([]);
  const [loadingPayslips, setLoadingPayslips] = useState(false);
  const [payslipPending, setPayslipPending] = useState(false);

  // ⭐ Real attendance rows from the DB
  const [realAttendanceRows, setRealAttendanceRows] = useState<{
    date: string;
    dayType: 'working' | 'weekend' | 'holiday';
    holidayName: string | null;
    status: CalendarDay['status'];
    checkIn: number | null;
    checkOut: number | null;
    lateMinutes: number;
    overtimeMinutes: number;
    punchCount: number;
    remarks: string;
  }[]>([]);
  const [, setLoadingAttendance] = useState(false);

  // Month & Year state for Attendance Calendar
  // Default to the current month (Pakistan time).
  const nowPk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const thisYear = Number(nowPk.slice(0, 4));
  const thisMonth = Number(nowPk.slice(5, 7)) - 1;
  const yearOptions = [thisYear - 2, thisYear - 1, thisYear];
  const [calYear, setCalYear] = useState<number>(thisYear);
  const [calMonth, setCalMonth] = useState<number>(thisMonth); // 0-indexed

  // Month & Year state for Payroll: current month by default (shown as a live draft until HR processes it).
  const [payMonthIndex, setPayMonthIndex] = useState<number>(thisMonth);
  const [payYear, setPayYear] = useState<number>(thisYear);

  // Own employee record (Employee ID, CNIC, phone, joining date…) and company's next holiday.
  type MyProfile = {
    id: number; name: string; staffId: string; cnic: string; phone: string; joinedAt: string;
    designation: string; department: string; company: string; email: string; emergency: string;
  };
  const [me, setMe] = useState<MyProfile | null>(null);
  const [nextHoliday, setNextHoliday] = useState<{ name: string; startsOn: string; endsOn: string } | null>(null);
  useEffect(() => {
    fetch('/api/me/profile', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ employee?: MyProfile; nextHoliday?: { name: string; startsOn: string; endsOn: string } | null }>) : null))
      .then(d => {
        if (!d) return;
        if (d.employee) setMe(d.employee);
        setNextHoliday(d.nextHoliday ?? null);
      })
      .catch(() => {});
  }, [session.id]);
  const myCode = me?.staffId || '';
  const fmtLongDate = (ymd?: string) => {
    if (!ymd || !/^\d{4}-\d{2}-\d{2}/.test(ymd)) return '—';
    const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  };

  // Overview: this month + this week (Mon–Sun) of real attendance, always for "today", independent of the calendar tab.
  const [selfPunchRev, setSelfPunchRev] = useState(0);
  const [ovRows, setOvRows] = useState<typeof realAttendanceRows>([]);
  useEffect(() => {
    const todayUtc = new Date(nowPk + 'T00:00:00Z');
    const monday = new Date(todayUtc);
    monday.setUTCDate(todayUtc.getUTCDate() - ((todayUtc.getUTCDay() + 6) % 7));
    const monthStart = nowPk.slice(0, 8) + '01';
    const from = monday.toISOString().slice(0, 10) < monthStart ? monday.toISOString().slice(0, 10) : monthStart;
    let alive = true;
    const load = () => fetch(`/api/attendance/daily?from=${from}&to=${nowPk}`, { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ employees?: { days: typeof realAttendanceRows }[] }>) : null))
      .then(d => { if (alive && d) setOvRows(d.employees?.[0]?.days || []); })
      .catch(() => {});
    load();
    const t = window.setInterval(load, 60000);
    return () => { alive = false; window.clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nowPk, selfPunchRev]);

  // Starter plan: manual self check-in / check-out state & server-synced PKT clock
  const [selfPunch, setSelfPunch] = useState<{
    today: string;
    shiftLabel: string;
    status: 'not_checked_in' | 'checked_in' | 'checked_out';
    checkInLabel: string;
    checkOutLabel: string;
    remarks: string;
  } | null>(null);
  const [selfRemarks, setSelfRemarks] = useState('');
  const [selfBusy, setSelfBusy] = useState<'' | 'check_in' | 'check_out'>('');
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [clockNow, setClockNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isStarter) return;
    let alive = true;
    fetch('/api/attendance/self-punch', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{
        serverNowMs?: number;
        today?: string;
        shiftLabel?: string;
        status?: 'not_checked_in' | 'checked_in' | 'checked_out';
        checkInLabel?: string;
        checkOutLabel?: string;
        remarks?: string;
      }>) : null))
      .then(d => {
        if (!alive || !d) return;
        if (typeof d.serverNowMs === 'number') {
          setServerOffsetMs(d.serverNowMs - Date.now());
        }
        setSelfPunch({
          today: d.today || nowPk,
          shiftLabel: d.shiftLabel || '09:00 AM – 06:00 PM',
          status: d.status || 'not_checked_in',
          checkInLabel: d.checkInLabel || '',
          checkOutLabel: d.checkOutLabel || '',
          remarks: d.remarks || '',
        });
      })
      .catch(() => {});
    const tick = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => {
      alive = false;
      window.clearInterval(tick);
    };
  }, [isStarter, nowPk, selfPunchRev]);

  const [selfGeoError, setSelfGeoError] = useState('');

  const handleSelfPunch = async (action: 'check_in' | 'check_out') => {
    if (!isStarter || selfBusy) return;
    setSelfGeoError('');
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setSelfGeoError(GEO_MESSAGES.unavailable);
      flash(GEO_MESSAGES.unavailable);
      return;
    }
    setSelfBusy(action);
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 0,
        });
      }).catch((err: GeolocationPositionError | unknown) => {
        const code = typeof err === 'object' && err !== null && 'code' in err ? (err as GeolocationPositionError).code : 0;
        const msg = code === 1 ? GEO_MESSAGES.denied : GEO_MESSAGES.unavailable;
        throw new Error(msg);
      });

      const { latitude, longitude, accuracy } = pos.coords;
      if (!Number.isFinite(accuracy) || accuracy > MAX_CHECKIN_ACCURACY_METERS) {
        setSelfGeoError(GEO_MESSAGES.accuracyTooLow);
        flash(GEO_MESSAGES.accuracyTooLow);
        return;
      }

      const res = await apiFetch('/api/attendance/self-punch', {
        method: 'POST',
        body: JSON.stringify({
          action,
          remarks: selfRemarks.trim(),
          latitude,
          longitude,
          accuracy,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        serverNowMs?: number;
        today?: string;
        status?: 'not_checked_in' | 'checked_in' | 'checked_out';
        checkInLabel?: string;
        checkOutLabel?: string;
        remarks?: string;
      };
      if (!res.ok) {
        const errMsg = data.error || 'Could not record attendance.';
        setSelfGeoError(errMsg);
        flash(errMsg);
        return;
      }
      if (typeof data.serverNowMs === 'number') {
        setServerOffsetMs(data.serverNowMs - Date.now());
      }
      setSelfPunch(prev => ({
        today: data.today || prev?.today || nowPk,
        shiftLabel: prev?.shiftLabel || '09:00 AM – 06:00 PM',
        status: data.status || (action === 'check_in' ? 'checked_in' : 'checked_out'),
        checkInLabel: data.checkInLabel ?? prev?.checkInLabel ?? '',
        checkOutLabel: data.checkOutLabel ?? prev?.checkOutLabel ?? '',
        remarks: data.remarks ?? prev?.remarks ?? '',
      }));
      setSelfRemarks('');
      setSelfPunchRev(r => r + 1);
      flash(data.message || (action === 'check_in' ? 'Checked in.' : 'Checked out.'));
    } catch (err) {
      const msg = err instanceof Error && err.message ? err.message : GEO_MESSAGES.unavailable;
      setSelfGeoError(msg);
      flash(msg);
    } finally {
      setSelfBusy('');
    }
  };

  // Leave Form State
  const todayIso = new Date().toISOString().slice(0, 10);
  const [startsOn, setStartsOn] = useState(todayIso);
  const [endsOn, setEndsOn] = useState(todayIso);
  const [reason, setReason] = useState('');

  // Real Database Leaves for current logged-in employee
  const [leaves, setLeaves] = useState<PersonalLeave[]>([]);

  type LeaveTypeLite = { id: number; code: string; name: string; isPaid: boolean; annualQuota: number };
  type BalanceLite = { id: number | null; employeeId?: number; leaveTypeId: number; typeName: string | null; typeCode: string | null; isPaid: boolean | null; entitled: number; used: number; pending: number; remaining: number };

  const [leaveTypes, setLeaveTypes] = useState<LeaveTypeLite[]>([]);
  const [balances, setBalances] = useState<BalanceLite[]>([]);
  const [leaveTypeId, setLeaveTypeId] = useState<number | ''>('');
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfDaySession, setHalfDaySession] = useState<'AM' | 'PM'>('AM');
  const [submitting, setSubmitting] = useState(false);
  const [leaveLoadError, setLeaveLoadError] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');

  const loadLeaves = () => {
    apiFetch('/api/leaves')
      .then(res => { if (!res.ok) throw new Error(); return res.json() as Promise<{ leaves?: Record<string, unknown>[] }>; })
      .then(data => {
        if (data && Array.isArray(data.leaves)) {
          const mapped = data.leaves.map(l => ({
            id: l.id,
            leaveType: l.leaveTypeName || l.leaveType || 'Leave',
            startsOn: l.startsOn,
            endsOn: l.endsOn,
            reason: l.reason || '',
            status: l.status || 'pending',
            appliedAt: l.startsOn || new Date().toISOString().split('T')[0],
            isHalfDay: !!l.isHalfDay,
            halfDaySession: l.halfDaySession || null,
            totalDays: l.totalDays ?? null,
            paidDays: Number(l.paidDays) || 0,
            unpaidDays: Number(l.unpaidDays) || 0,
            isPaid: l.isPaid ?? null,
          }));
          setLeaves(mapped as unknown as PersonalLeave[]);
        }
      })
      .catch(() => setLeaveLoadError('Could not load your leave requests. Refresh the page and try again.'));
  };

  const loadLeaveTypes = () => {
    apiFetch('/api/leave-types')
      .then(r => { if (!r.ok) throw new Error(); return r.json() as Promise<{ leaveTypes?: Record<string, unknown>[] }>; })
      .then(d => {
        if (d && Array.isArray(d.leaveTypes)) {
          const active = d.leaveTypes.filter(t => t.active !== false && t.active !== 0);
          const mapped = active.map(t => ({
            id: Number(t.id),
            code: String(t.code || ''),
            name: String(t.name || ''),
            isPaid: !!t.isPaid,
            annualQuota: Number(t.annualQuota) || 0,
          }));
          setLeaveTypes(mapped);
          if (mapped.length) {
            setLeaveTypeId(prev => (prev === '' ? mapped[0].id : prev));
          }
        }
      })
      .catch(() => setLeaveLoadError('Could not load leave types. Please contact your administrator.'));
  };

  const loadBalances = () => {
    apiFetch('/api/leave-balances')
      .then(r => { if (!r.ok) throw new Error(); return r.json() as Promise<{ balances?: BalanceLite[] }>; })
      .then(d => {
        if (d && Array.isArray(d.balances)) setBalances(d.balances);
      })
      .catch(() => setLeaveLoadError('Could not load your leave balances. Refresh the page and try again.'));
  };

  // Announcements & Holidays State
  type AnnouncementRow = { id?: number | string; dbId?: number; title: string; body?: string; publishedAt?: string; publishedBy?: string; audience?: string; isPinned?: boolean; author?: string; category?: string };
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);

  // Only real announcements meant for this employee (their company, or addressed to them).
  const loadAnnouncements = () => {
    fetch('/api/announcements', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ announcements?: AnnouncementRow[] }>) : { announcements: [] }))
      .then(d => {
        setAnnouncements(Array.isArray(d?.announcements) ? d.announcements : []);
      })
      .catch(() => {});
  };
  useEffect(() => {
    loadLeaves();
    loadLeaveTypes();
    loadBalances();
    if (hasAnnouncements) loadAnnouncements();
  }, [session.code, session.id, session.name, hasAnnouncements]);

  const [clearedNotifications, setClearedNotifications] = useState<Set<string | number>>(new Set());
  type PortalNotif = {
    id: number;
    kind: string;
    title: string;
    body: string;
    actionPath: string | null;
    scheduledFor: number;
  };
  const [dbNotifications, setDbNotifications] = useState<PortalNotif[]>([]);
  const [personalNotices, setPersonalNotices] = useState<Array<{
    id: number;
    noticeType: 'appreciation' | 'warning';
    subject: string;
    message: string;
    issuedByName: string;
    createdAt: number;
  }>>([]);

  const loadDbNotifications = () => {
    apiFetch('/api/notifications')
      .then(r => (r.ok ? (r.json() as Promise<{ notifications?: PortalNotif[] }>) : { notifications: [] }))
      .then(d => setDbNotifications(Array.isArray(d?.notifications) ? d.notifications : []))
      .catch(() => {});
    apiFetch('/api/employees/notices')
      .then(r => (r.ok ? (r.json() as Promise<{ notices?: typeof personalNotices }>) : { notices: [] }))
      .then(d => setPersonalNotices(Array.isArray(d?.notices) ? d.notices : []))
      .catch(() => {});
  };
  useEffect(() => {
    loadDbNotifications();
    const t = window.setInterval(loadDbNotifications, 60_000);
    return () => window.clearInterval(t);
  }, [session.code, session.id]);

  const markNotificationsRead = async (ids: number[]) => {
    if (!ids.length) return;
    setDbNotifications(prev => prev.filter(n => !ids.includes(n.id)));
    try {
      await apiFetch('/api/notifications', {
        method: 'POST',
        body: JSON.stringify({ ids }),
      });
    } catch { /* ignore */ }
  };

  const empNotifications: NotificationItem[] = useMemo(() => {
    const list: NotificationItem[] = [];

    leaves.forEach(l => {
      if (l.status === 'approved') {
        const id = `emp-leave-app-${l.id}`;
        if (!clearedNotifications.has(id)) {
          list.push({
            id,
            icon: '✓',
            color: 'green',
            title: 'Leave Request Approved',
            desc: `Your ${l.leaveType || 'Leave'} for ${l.startsOn}${l.endsOn && l.endsOn !== l.startsOn ? ' — ' + l.endsOn : ''} was approved by HR Administration.`,
            meta: 'Approved',
            onClick: () => setActive('Leaves'),
          });
        }
      } else if (l.status === 'rejected') {
        const id = `emp-leave-rej-${l.id}`;
        if (!clearedNotifications.has(id)) {
          list.push({
            id,
            icon: '✕',
            color: 'red',
            title: 'Leave Request Rejected',
            desc: `Your ${l.leaveType || 'Leave'} for ${l.startsOn} was not approved.`,
            meta: 'Rejected',
            onClick: () => setActive('Leaves'),
          });
        }
      }
    });

    if (hasAnnouncements) {
      announcements.slice(0, 3).forEach(a => {
        const id = `emp-ann-${a.id || a.dbId}`;
        if (!clearedNotifications.has(id)) {
          list.push({
            id,
            icon: '◫',
            color: 'blue',
            title: a.title,
            desc: a.body ? a.body.slice(0, 65) + '...' : 'Company Notice',
            meta: a.publishedAt || 'Recent',
            onClick: () => setActive('Notices'),
          });
        }
      });
    }

    dbNotifications.forEach(n => {
      const inventory = n.kind === 'inventory_allocated' || n.kind === 'inventory_returned';
      const isAppreciation = n.kind === 'appreciation_notice';
      const isWarning = n.kind === 'warning_notice' || n.kind === 'attendance_irregularity' || n.kind === 'document_expiry';
      const isNotice = isAppreciation || n.kind === 'warning_notice';
      list.push({
        id: `db-notif-${n.id}`,
        icon: inventory ? (n.kind === 'inventory_returned' ? '↩' : '⧉') : isAppreciation ? '★' : isWarning ? '⚠' : '•',
        color: inventory ? (n.kind === 'inventory_returned' ? 'amber' : 'violet') : isAppreciation ? 'green' : isWarning ? 'red' : 'blue',
        title: n.title,
        desc: n.body,
        meta: new Date(n.scheduledFor).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
        onClick: () => {
          void markNotificationsRead([n.id]);
          if (hasAssets && (inventory || (n.actionPath && /assets/i.test(n.actionPath)))) setActive('Assets');
          else if (isNotice && hasAnnouncements) setActive('Notices');
        },
      });
    });

    return list;
  }, [leaves, announcements, clearedNotifications, dbNotifications, hasAnnouncements, hasAssets]);
  // ⭐ Real payslips fetched from the payroll API
  const payslipsList: PersonalPayslip[] = realPayslips;

  useEffect(() => {
    const empId = session.id;
    if (!empId) return;
    let active = true;
    const monthStr = `${payYear}-${String(payMonthIndex + 1).padStart(2, '0')}`;
    const timer = setTimeout(() => { if (active) setLoadingPayslips(true); }, 0);
    // Own payslip only: the server takes the employee from the login session.
    fetch(`/api/payroll/my?month=${monthStr}`, { cache: 'no-store' })
      .then(res => res.json() as Promise<{ payslip?: Record<string, unknown>; pending?: boolean; draft?: boolean; error?: string }>)
      .then(data => {
        if (!active) return;
        const mine = data.payslip;
        setPayslipPending(Boolean(data.pending));
        if (!mine) {
          setRealPayslips([]);
          return;
        }
        const basic = Number(mine.basicSalary) || 0;
        const accommodation = Number(mine.accommodation) || 0;
        const bonus = Number(mine.bonus) || 0;
        const compensation = Number(mine.compensation) || 0;
        const configuredAllowances = Number(mine.configuredAllowances) || 0;
        const configuredDeductions = Number(mine.configuredDeductions) || 0;
        const taxDeduction = Number(mine.taxDeduction) || 0;
        const overtimePay = Number(mine.overtimePay) || 0;
        const pf = Number(mine.providentFund) || 0;
        const attendanceDeduction = Number(mine.attendanceDeduction) || 0;
        const loanDeduction = Number(mine.loanDeduction) || 0;
        const gross = basic + accommodation + bonus + configuredAllowances + compensation + overtimePay;
        const net = Number(mine.netSalary);
        type SnapshotDay = { kind?: string; amount?: number; date?: string; label?: string };
        type AttendanceSnapshot = {
          deductedDays?: SnapshotDay[];
          counts?: { presentDays?: number; paidLeaveDays?: number; unpaidLeaveDays?: number; absentDays?: number; totalHalfDays?: number; totalLateDays?: number };
        };
        let attendanceSnapshot: AttendanceSnapshot | null = null;
        try { attendanceSnapshot = JSON.parse(String(mine.attendanceBreakdown || '')) as AttendanceSnapshot; } catch {}
        const dayBreakdown = Array.isArray(attendanceSnapshot?.deductedDays) ? attendanceSnapshot.deductedDays : [];
        const amountFor = (kind: string) => dayBreakdown
          .filter(day => day.kind === kind)
          .reduce((sum, day) => sum + Number(day.amount || 0), 0);
        const attendanceCounts = attendanceSnapshot?.counts;
        const attendanceSummary = attendanceCounts
          ? `${attendanceCounts.presentDays ?? 0} present · ${attendanceCounts.paidLeaveDays ?? 0} paid leave · ${attendanceCounts.unpaidLeaveDays ?? 0} unpaid leave · ${attendanceCounts.absentDays ?? 0} absent · ${attendanceCounts.totalHalfDays ?? 0} half-day · ${attendanceCounts.totalLateDays ?? 0} late`
          : 'Attendance details unavailable for this older processed month.';
        const [yy, mm] = monthStr.split('-');
        const monthName = `${monthsList[Number(mm) - 1]} ${yy}`;
        setRealPayslips([
          {
            id: Number(mine.id) || 1,
            month: monthName,
            basicSalary: basic,
            accommodation,
            medicalAllowance: 0,
            bonus,
            bonusReason: (mine.bonusReason as string) || null,
            compensation,
            compensationReason: (mine.compensationReason as string) || null,
            configuredAllowances,
            configuredDeductions,
            taxDeduction,
            adjustmentReason: (mine.adjustmentReason as string) || null,
            overtimeHours: String(mine.overtimeHours || '0h 00m'),
            overtimePay,
            providentFund: pf,
            lateDeductions: Number(mine.lateDeduction) || 0,
            absenceDeduction: amountFor('absent'),
            halfDayDeduction: amountFor('half_day'),
            unpaidLeaveDeduction: amountFor('unpaid_leave'),
            notJoinedDeduction: amountFor('not_joined'),
            leaveDeduction: Number(mine.leaveDeduction) || 0,
            attendanceDeduction,
            loanDeduction,
            loanDetails: Array.isArray(mine.loanDetails) ? mine.loanDetails : [],
            paidLeaveDays: Number(attendanceCounts?.paidLeaveDays ?? 0),
            unpaidLeaveDays: Number(attendanceCounts?.unpaidLeaveDays ?? 0),
            attendanceSummary,
            attendanceDetails: dayBreakdown.map(day => ({
              date: String(day.date || ''), status: String(day.kind || ''),
              deductionAmount: Number(day.amount || 0), deductionReason: String(day.label || ''),
            })),
            attendanceSnapshotAvailable: dayBreakdown.length > 0,
            designation: String(mine.employeeDesignation || session.designation || ''),
            joinedAt: String(mine.joinedAt || ''),
            grossSalary: gross,
            netSalary: Number.isFinite(net) ? net : gross - pf - configuredDeductions - taxDeduction - attendanceDeduction - loanDeduction,
            paymentDate: `${mm}/${yy}`,
            status: data.draft ? 'Draft' : 'Processed',
            companyName: String(mine.company || ''),
            companyLogoUrl: (mine.companyLogoUrl as string) || null,
            companyAddress: String(mine.companyAddress || ''),
            companyWebsite: mine.companyWebsite && mine.companyWebsite !== 'Not configured' ? String(mine.companyWebsite) : '',
          },
        ]);
      })
      .catch(() => {
        if (active) setRealPayslips([]);
      })
      .finally(() => {
        if (active) setLoadingPayslips(false);
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [session.id, session.designation, payMonthIndex, payYear]);

  // Use the same punch-based daily records used by payroll and the admin attendance inspector.
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => { if (active) setLoadingAttendance(true); }, 0);
    const mm = String(calMonth + 1).padStart(2, '0');
    const lastDay = new Date(calYear, calMonth + 1, 0).getDate();
    fetch(`/api/attendance/daily?from=${calYear}-${mm}-01&to=${calYear}-${mm}-${String(lastDay).padStart(2, '0')}`, { cache: 'no-store' })
      .then(async res => {
        const data = await res.json().catch(() => ({})) as { employees?: { days: typeof realAttendanceRows }[]; error?: string };
        if (!res.ok) throw new Error(data.error || `Attendance could not be loaded (${res.status}).`);
        return data;
      })
      .then(data => {
        if (active) setRealAttendanceRows(data.employees?.[0]?.days || []);
      })
      .catch(() => {
        if (active) setRealAttendanceRows([]);
      })
      .finally(() => {
        if (active) setLoadingAttendance(false);
      });
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [calMonth, calYear, selfPunchRev]);

  // ⭐ Compute calendar from real attendance rows only
  const calendarData: (CalendarDay | null)[] = useMemo(() => {
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const firstDayIndex = new Date(calYear, calMonth, 1).getDay();

    const result: (CalendarDay | null)[] = [];

    for (let i = 0; i < firstDayIndex; i++) {
      result.push(null);
    }

    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const attendanceByDate = new Map(realAttendanceRows.map(row => [row.date, row]));
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

    for (let day = 1; day <= daysInMonth; day++) {
      const dateObj = new Date(calYear, calMonth, day);
      const dayOfWeek = dateObj.getDay();
      const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const dayName = dayNames[dayOfWeek];

      const record = attendanceByDate.get(dateStr);
      const isWeekend = record?.dayType === 'weekend';
      const isHoliday = record?.dayType === 'holiday';
      const holidayName = record?.holidayName || undefined;
      const formatTime = (ms: number | null) => ms
        ? new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' })
        : undefined;
      const checkIn = formatTime(record?.checkIn ?? null);
      const checkOut = formatTime(record?.checkOut ?? null);
      let overtime: string | undefined;
      if ((record?.overtimeMinutes ?? 0) > 0) {
        const h = Math.floor((record?.overtimeMinutes ?? 0) / 60);
        const m = (record?.overtimeMinutes ?? 0) % 60;
        overtime = `${h}h ${String(m).padStart(2, '0')}m`;
      }
      const status = record?.status || (dateStr > today ? 'Future' : 'Upcoming');

      result.push({
        dayNumber: day,
        dateStr,
        dayName,
        checkIn,
        checkOut,
        status,
        lateMinutes: record?.lateMinutes || undefined,
        overtime,
        isHoliday,
        holidayName,
        isWeekend,
      });
    }

    return result;
  }, [calYear, calMonth, realAttendanceRows]);

  // Compute Calendar Month Stats
  const calStats = useMemo(() => {
    let workingDays = 0;
    let presentCount = 0;
    let lateCount = 0;
    let absentCount = 0;
    let holidaysCount = 0;
    let leaveCount = 0;

    calendarData.forEach(d => {
      if (!d) return;
      if (d.isWeekend) return;
      if (d.status === 'Holiday') { holidaysCount++; return; }
      if (d.status === 'Future' || d.status === 'Upcoming') return;
      workingDays++;

      if (d.status === 'Present') presentCount++;
      else if (d.status === 'Late') {
        presentCount++;
        lateCount++;
      } else if (d.status === 'Half-Day') presentCount += 0.5;
      else if (d.status === 'Leave') leaveCount++;
      else if (d.status === 'Absent') absentCount++;
    });

    return { workingDays, presentCount, lateCount, absentCount, leaveCount, holidaysCount };
  }, [calendarData]);

  // ---------------- Overview numbers (real punches only) ----------------
  const ov = useMemo(() => {
    const fmtT = (ms: number | null) => (ms
      ? new Date(ms).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' })
      : '');
    const monthPrefix = nowPk.slice(0, 8);
    const monthRows = ovRows.filter(r => r.date.startsWith(monthPrefix) && r.date <= nowPk);
    const today = ovRows.find(r => r.date === nowPk) || null;

    let present = 0, late = 0, half = 0, absent = 0, leave = 0, otMin = 0;
    monthRows.forEach(r => {
      otMin += Number(r.overtimeMinutes || 0);
      if (r.status === 'Present') present++;
      else if (r.status === 'Late') { present++; late++; }
      else if (r.status === 'Half-Day') { present += 0.5; half++; }
      else if (r.status === 'Leave') leave++;
      else if ((r.status === 'Absent' || r.status === 'Incomplete') && r.date < nowPk) absent++;
    });
    const onTime = Math.max(0, present - late - half * 0.5);
    const counted = onTime + late + half + absent;
    const pct = (n: number) => (counted ? Math.round((n / counted) * 100) : 0);

    // This week, Monday to Friday.
    const todayUtc = new Date(nowPk + 'T00:00:00Z');
    const monday = new Date(todayUtc);
    monday.setUTCDate(todayUtc.getUTCDate() - ((todayUtc.getUTCDay() + 6) % 7));
    const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((day, i) => {
      const d = new Date(monday);
      d.setUTCDate(monday.getUTCDate() + i);
      const date = d.toISOString().slice(0, 10);
      const r = ovRows.find(x => x.date === date);
      const hours = r?.checkIn && r?.checkOut ? Math.max(0, (r.checkOut - r.checkIn) / 3600000) : 0;
      return { day, date, hours: Math.round(hours * 10) / 10, ot: Math.round((Number(r?.overtimeMinutes || 0) / 60) * 10) / 10 };
    });
    const weekTotal = Math.round(week.reduce((s, w) => s + w.hours, 0) * 10) / 10;

    // Shift progress for today (09:00–18:00).
    const nowMin = (() => {
      const t = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
      const [h, m] = t.split(':').map(Number);
      return h * 60 + m;
    })();
    const progress = Math.min(100, Math.max(0, Math.round(((nowMin - 540) / 540) * 100)));

    return {
      todayIn: fmtT(today?.checkIn ?? null),
      todayOut: fmtT(today?.checkOut ?? null),
      todayLate: Number(today?.lateMinutes || 0),
      todayStatus: today?.status || '',
      present, late, half, absent, leave,
      overtime: `${Math.floor(otMin / 60)}h ${String(otMin % 60).padStart(2, '0')}m`,
      onTime, onTimePct: pct(onTime), latePct: pct(late), halfPct: pct(half), absentPct: pct(absent), counted,
      week, weekTotal, progress,
    };
  }, [ovRows, nowPk]);
  const dayWord = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} ${n === 1 ? 'Day' : 'Days'}`;

  // Use the same persisted balance totals shown by the API and admin tracker.
  const approvedDays = useMemo(() => balances
    .filter(b => b.isPaid)
    .reduce((sum, b) => sum + (Number(b.used) || 0), 0), [balances]);
  const totalPaidQuota = useMemo(() => balances
    .filter(b => b.isPaid)
    .reduce((sum, b) => sum + (Number(b.entitled) || 0), 0), [balances]);
  const remainingQuota = useMemo(() => balances
    .filter(b => b.isPaid)
    .reduce((sum, b) => sum + (Number(b.remaining) || 0), 0), [balances]);
  const paidBalances = useMemo(() => balances.filter(b => b.isPaid), [balances]);

  const formatQuota = (val: number) => (Number.isInteger(val) ? val.toString() : val.toFixed(1));

  const handleApplyLeave = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    if (!leaveTypeId) {
      flash('Please choose a leave type.');
      return;
    }

    const calculatedEndsOn = isHalfDay ? startsOn : endsOn;
    const requestKey = idempotencyKey || crypto.randomUUID();
    setIdempotencyKey(requestKey);

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({
          leaveTypeId,
          startsOn,
          endsOn: calculatedEndsOn,
          isHalfDay,
          halfDaySession: isHalfDay ? halfDaySession : null,
          reason,
          idempotencyKey: requestKey,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        id?: number;
        error?: string;
        status?: string;
  paidDays?: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
        unpaidDays?: number;
      };

      if (!res.ok || !data.success) {
        flash(data.error || 'Leave request failed.');
        return;
      }
      flash(`${data.status === 'approved' ? 'Leave recorded' : 'Leave request submitted'}: ${data.paidDays ?? 0} paid day(s), ${data.unpaidDays ?? 0} unpaid day(s).`);
      setIdempotencyKey('');
      setReason('');
      setLeaveLoadError('');
      loadLeaves();
      loadBalances();
    } catch {
      flash('Network error submitting leave request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelLeave = async (id: number) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/leaves/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      });
      const data = (await res.json().catch(() => ({}))) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) { flash(data.error || 'Cancel failed.'); return; }
      flash('Leave request cancelled.');
      loadLeaves();
      loadBalances();
    } catch {
      flash('Network error cancelling leave.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrevCalMonth = () => {
    if (calMonth === 0) {
      setCalMonth(11);
      setCalYear(y => y - 1);
    } else {
      setCalMonth(m => m - 1);
    }
  };

  const handleNextCalMonth = () => {
    if (calMonth === 11) {
      setCalMonth(0);
      setCalYear(y => y + 1);
    } else {
      setCalMonth(m => m + 1);
    }
  };

  const initials = session.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(v => v[0])
    .join('')
    .toUpperCase();

  return (
    <main className="app-shell">
      <style>{`
        .emp-nav-item {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 10px 16px;
          border-radius: 8px;
          color: #94a3b8;
          font-size: 13.5px;
          font-weight: 500;
          background: transparent;
          border: none;
          cursor: pointer;
          transition: all 0.2s ease;
          margin-bottom: 4px;
          text-align: left;
        }
        .emp-nav-item:hover {
          background: #1e293b;
          color: #ffffff;
          transform: translateX(2px);
        }
        .emp-nav-item.active {
          background: #2563eb;
          color: #ffffff;
          font-weight: 600;
        }

        .emp-profile-trigger {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 6px 12px;
          border-radius: 8px;
          cursor: pointer;
          transition: background 0.2s ease;
          user-select: none;
        }
        .emp-profile-trigger:hover {
          background: #f1f5f9;
        }

        .emp-metric-card {
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 10px;
          padding: 16px 18px;
          transition: transform 0.2s ease, box-shadow 0.2s ease;
        }
        .emp-metric-card:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 16px rgba(0, 0, 0, 0.04);
        }

        /* Calendar Styles */
        .calendar-grid {
          display: grid;
          grid-template-columns: repeat(7, 1fr);
          gap: 8px;
        }

        .cal-header-day {
          text-align: center;
          font-size: 12px;
          font-weight: 600;
          color: #64748b;
          padding: 8px 0;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }

        .cal-cell {
          min-height: 84px;
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          padding: 8px;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          transition: all 0.2s ease;
        }
        .cal-cell:hover {
          border-color: #cbd5e1;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.03);
        }
        .cal-cell.empty {
          background: transparent;
          border: 1px dashed #f1f5f9;
        }
        .cal-cell.weekend {
          background: #f8fafc;
          border-color: #f1f5f9;
        }
        .cal-cell.holiday {
          background: #f0f9ff;
          border-color: #bae6fd;
        }

        .cal-date-num {
          font-size: 13px;
          font-weight: 600;
          color: #0f172a;
        }

        .cal-status-tag {
          display: inline-block;
          font-size: 10.5px;
          font-weight: 600;
          padding: 2px 6px;
          border-radius: 4px;
          width: fit-content;
        }
        .tag-present { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
        .tag-late { background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; }
        .tag-absent { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
        .tag-holiday { background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; }
        .tag-weekend { background: #f1f5f9; color: #64748b; }
        .tag-leave { background: #eff6ff; color: #1d4ed8; border: 1px solid #bfdbfe; }
        .tag-half-day, .tag-incomplete { background: #fffbeb; color: #b45309; border: 1px solid #fde68a; }
        .tag-upcoming, .tag-future { background: #f8fafc; color: #94a3b8; }

        .cal-nav-btn {
          padding: 6px 12px;
          background: #ffffff;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          color: #0f172a;
          font-weight: 600;
          font-size: 13px;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .cal-nav-btn:hover {
          background: #f8fafc;
          border-color: #94a3b8;
        }

        .action-row-btn {
          padding: 5px 12px;
          font-size: 12px;
          font-weight: 500;
          border-radius: 6px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
          color: #0f172a;
          cursor: pointer;
          transition: all 0.2s ease;
        }
        .action-row-btn:hover {
          background: #f1f5f9;
          border-color: #94a3b8;
        }

        @keyframes pulseDot {
          0%, 100% { opacity: 1; transform: scale(1); }
          50% { opacity: 0.4; transform: scale(0.85); }
        }
      `}</style>

      {mobileOpen && (
        <button
          type="button"
          className="mobile-overlay"
          aria-label="Close menu"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}
        style={{
          display: 'flex',
          flexDirection: 'column',
          height: '100vh',
          maxHeight: '100vh',
          boxSizing: 'border-box',
          overflow: 'hidden',
          paddingBottom: '16px',
        }}
      >
        <BrandMark company={session.company} logoUrl={companyLogo} />

        <nav
          aria-label="Employee navigation"
          className="sidebar-nav"
          style={{
            flex: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            paddingRight: '2px',
            minHeight: 0,
            boxSizing: 'border-box',
          }}
        >
          <p className="nav-label">Workspace</p>
          {visibleNav.map(item => (
            <button
              key={item.key}
              type="button"
              className={`emp-nav-item ${active === item.key ? 'active' : ''}`}
              onClick={() => {
                setActive(item.key);
                if (item.key === 'Notices') setHasUnreadNotice(false);
                setMobileOpen(false);
              }}
              style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '14px', width: '16px' }}>{item.icon}</span>
                <span>{item.label}</span>
              </div>

              {/* Red Notification Badge for Company Notices */}
              {item.key === 'Notices' && hasUnreadNotice && (
                <span
                  style={{
                    background: '#ef4444',
                    color: '#ffffff',
                    fontSize: '10px',
                    fontWeight: 700,
                    padding: '1px 6px',
                    borderRadius: '10px',
                    boxShadow: '0 0 8px rgba(239, 68, 68, 0.7)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    lineHeight: '1.4',
                  }}
                >
                  <span style={{ width: '4px', height: '4px', borderRadius: '50%', background: '#ffffff', animation: 'pulseDot 1.2s infinite' }} />
                  NEW
                </span>
              )}
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Area */}
      <section className="main-area">
        <header className="topbar">
          <button
            type="button"
            className="mobile-menu"
            aria-label="Open menu"
            onClick={() => setMobileOpen(true)}
          >
            ☰
          </button>

          <label className="search">
            <span>⌕</span>
            <input aria-label="Search" placeholder="Search records, attendance, leaves..." />
            <kbd>⌘ K</kbd>
          </label>

          {/* Top Actions: Notification Button & Profile Menu */}
          <div className="top-actions" style={{ position: 'relative' }}>
            <button
              type="button"
              className={`icon-button notification-button ${notificationsOpen ? 'is-active' : ''}`}
              aria-label={`Notifications, ${empNotifications.length} unread`}
              aria-expanded={notificationsOpen}
              aria-controls="notifications-panel"
              onClick={() => setNotificationsOpen(!notificationsOpen)}
            >
              <span className="bell-icon" aria-hidden="true">
                🔔
              </span>
              {empNotifications.length > 0 && (
                <span className="notification-count" aria-label={`${empNotifications.length} unread notifications`}>
                  {empNotifications.length}
                </span>
              )}
            </button>

            {onOpenAdmin && (
              <button type="button" className="primary-btn" onClick={onOpenAdmin} title={adminRoleName ? `Your role: ${adminRoleName}` : undefined}
                style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
                Admin panel{adminRoleName ? ` · ${adminRoleName}` : ''}
              </button>
            )}

            <div
              className="emp-profile-trigger"
              onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
            >
              <span className="avatar" style={{ overflow: 'hidden', padding: 0 }}>
                {myPhoto ? <img src={myPhoto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : initials}
              </span>
              <div>
                <strong style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a', display: 'block' }}>
                  {session.name}
                </strong>
                <small style={{ fontSize: '11px', color: '#64748b' }}>
                  {myCode || me?.designation || session.designation || ''}
                </small>
              </div>
              <span style={{ fontSize: '11px', color: '#94a3b8', marginLeft: '2px' }}>⌄</span>
            </div>

            {/* Dropdown Menu */}
            {profileDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 0,
                  marginTop: '8px',
                  width: '170px',
                  background: '#ffffff',
                  borderRadius: '8px',
                  boxShadow: '0 10px 25px rgba(0, 0, 0, 0.1)',
                  border: '1px solid #e2e8f0',
                  padding: '6px',
                  zIndex: 50,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setProfileDropdownOpen(false);
                    setProfileModalOpen(true);
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: 'none',
                    background: 'transparent',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: '#1e293b',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  My Profile
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setProfileDropdownOpen(false);
                    setPwError('');
                    setPwOpen(true);
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: 'none',
                    background: 'transparent',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: '#1e293b',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  Change Password
                </button>

                <div style={{ height: '1px', background: '#f1f5f9', margin: '2px 0' }} />

                <button
                  type="button"
                  onClick={() => {
                    setProfileDropdownOpen(false);
                    onLogout();
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    border: 'none',
                    background: 'transparent',
                    borderRadius: '6px',
                    fontSize: '13px',
                    fontWeight: 500,
                    color: '#dc2626',
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#fef2f2')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                >
                  Logout
                </button>
              </div>
            )}
          </div>
          {notificationsOpen && (
            <NotificationPanel
              items={empNotifications}
              onClose={() => setNotificationsOpen(false)}
              onClearAll={() => {
                setClearedNotifications(new Set(empNotifications.map(n => n.id)));
                const ids = dbNotifications.map(n => n.id);
                setDbNotifications([]);
                if (ids.length) {
                  void apiFetch('/api/notifications', {
                    method: 'POST',
                    body: JSON.stringify({ ids }),
                  }).catch(() => {});
                }
              }}
            />
          )}
        </header>

        <div className="content">
          {/* TAB 1: OVERVIEW WITH UNIQUE VISUAL ANALYTICS */}
          {active === 'Overview' && (
            <>
              {isStarter && (() => {
                const syncedMs = clockNow + serverOffsetMs;
                const pktTime = new Intl.DateTimeFormat('en-US', {
                  timeZone: 'Asia/Karachi',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                  hour12: true,
                }).format(new Date(syncedMs)).toLowerCase();
                const pktLongDate = new Intl.DateTimeFormat('en-GB', {
                  timeZone: 'Asia/Karachi',
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                }).format(new Date(syncedMs));
                const todayIsoPkt = selfPunch?.today || nowPk;
                const punchStatus = selfPunch?.status || 'not_checked_in';
                const canCheckIn = punchStatus === 'not_checked_in' && !selfBusy;
                const canCheckOut = punchStatus === 'checked_in' && !selfBusy;
                const statusBadge =
                  punchStatus === 'checked_out'
                    ? { label: `Checked out · ${selfPunch?.checkOutLabel || ''}`, bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' }
                    : punchStatus === 'checked_in'
                      ? { label: `Checked in · ${selfPunch?.checkInLabel || ''}`, bg: '#ecfdf5', fg: '#15803d', bd: '#bbf7d0' }
                      : { label: 'Not checked in', bg: '#f1f5f9', fg: '#334155', bd: '#e2e8f0' };

                return (
                  <section
                    className="panel"
                    style={{
                      padding: '22px 24px',
                      marginBottom: '22px',
                      borderRadius: '16px',
                      border: '1px solid #e2e8f0',
                      background: '#ffffff',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
                      <div>
                        <span style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '.06em', color: '#64748b', textTransform: 'uppercase', display: 'block', marginBottom: '4px' }}>
                          TODAY&apos;S ATTENDANCE
                        </span>
                        <div style={{ fontSize: '28px', fontWeight: 700, color: '#0f172a', letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', lineHeight: 1.15 }}>
                          {pktTime}
                        </div>
                        <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '4px' }}>
                          {pktLongDate} · {todayIsoPkt} · server time (PKT)
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '6px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            padding: '5px 12px',
                            borderRadius: '999px',
                            fontSize: '12px',
                            fontWeight: 700,
                            background: statusBadge.bg,
                            color: statusBadge.fg,
                            border: `1px solid ${statusBadge.bd}`,
                          }}
                        >
                          {statusBadge.label}
                        </span>
                        <span style={{ fontSize: '12px', color: '#475569' }}>
                          Shift: <strong style={{ color: '#0f172a' }}>{selfPunch?.shiftLabel || '09:00 AM – 06:00 PM'}</strong>
                        </span>
                      </div>
                    </div>

                    <div style={{ marginBottom: '14px' }}>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '6px' }}>
                        Remarks (optional)
                      </label>
                      <textarea
                        rows={2}
                        value={selfRemarks}
                        onChange={e => setSelfRemarks(e.target.value)}
                        disabled={punchStatus === 'checked_out' || Boolean(selfBusy)}
                        placeholder={
                          punchStatus === 'checked_out'
                            ? (selfPunch?.remarks || 'Today’s manual attendance is complete.')
                            : 'e.g. Working from the field station today'
                        }
                        style={{
                          width: '100%',
                          borderRadius: '10px',
                          border: '1px solid #cbd5e1',
                          padding: '10px 12px',
                          fontSize: '13px',
                          color: '#0f172a',
                          resize: 'vertical',
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
                      <button
                        type="button"
                        disabled={!canCheckIn}
                        onClick={() => handleSelfPunch('check_in')}
                        style={{
                          height: '44px',
                          borderRadius: '10px',
                          border: 0,
                          fontSize: '14px',
                          fontWeight: 700,
                          cursor: canCheckIn ? 'pointer' : 'not-allowed',
                          background: canCheckIn ? '#16a34a' : '#86efac',
                          color: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          opacity: canCheckIn ? 1 : 0.72,
                          transition: 'background-color .15s ease, opacity .15s ease',
                        }}
                      >
                        {selfBusy === 'check_in' ? 'Checking In…' : punchStatus !== 'not_checked_in' ? `✓ Checked In (${selfPunch?.checkInLabel})` : '✓ Check In'}
                      </button>

                      <button
                        type="button"
                        disabled={!canCheckOut}
                        onClick={() => handleSelfPunch('check_out')}
                        style={{
                          height: '44px',
                          borderRadius: '10px',
                          border: 0,
                          fontSize: '14px',
                          fontWeight: 700,
                          cursor: canCheckOut ? 'pointer' : 'not-allowed',
                          background: canCheckOut ? '#dc2626' : '#e5989b',
                          color: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          opacity: canCheckOut ? 1 : 0.8,
                          transition: 'background-color .15s ease, opacity .15s ease',
                        }}
                      >
                        {selfBusy === 'check_out' ? 'Checking Out…' : punchStatus === 'checked_out' ? `Checked Out (${selfPunch?.checkOutLabel})` : 'Check Out'}
                      </button>
                    </div>
                    {selfGeoError && (
                      <div
                        role="alert"
                        style={{
                          marginTop: '12px',
                          padding: '10px 12px',
                          borderRadius: '8px',
                          background: '#fef2f2',
                          border: '1px solid #fecaca',
                          color: '#b91c1c',
                          fontSize: '12.5px',
                          fontWeight: 500,
                        }}
                      >
                        {selfGeoError}
                      </div>
                    )}
                    <p style={{ margin: '10px 0 0', fontSize: '11.5px', color: '#64748b' }}>
                      Location is read only at the moment of check-in or check-out, never in the background.
                    </p>
                  </section>
                );
              })()}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '10px' }}>
                <div>
                  <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>
                    Welcome, {session.name}
                  </h1>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {FEATURES.videoMeetings && (
                  <button
                    type="button"
                    className="primary-btn"
                    style={{ background: 'linear-gradient(135deg, #2563eb, #1d4ed8)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                    onClick={() => setActive('Meetings')}
                  >
                    📹 Video Meetings
                  </button>
                  )}
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => setActive('Leaves')}
                  >
                    ＋ Request Leave
                  </button>
                </div>
              </div>


              {/* Metric Cards (real attendance) */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
                <div className="emp-metric-card">
                  <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b', display: 'block', marginBottom: '6px' }}>
                    Today&apos;s Check-In
                  </span>
                  <strong style={{ fontSize: '20px', fontWeight: 600, color: '#0f172a', display: 'block', marginBottom: '4px' }}>
                    {ov.todayIn || '—'}
                  </strong>
                  <span style={{ fontSize: '11.5px', fontWeight: 500, color: !ov.todayIn ? '#64748b' : ov.todayLate > 0 ? '#dc2626' : '#16a34a' }}>
                    {!ov.todayIn
                      ? (ov.todayStatus === 'Holiday' || ov.todayStatus === 'Weekend' ? `${ov.todayStatus} today` : ov.todayStatus === 'Leave' ? 'On leave today' : 'No punch yet today')
                      : ov.todayLate > 0 ? `Late by ${ov.todayLate} min` : '✓ On time'}
                  </span>
                </div>

                <div className="emp-metric-card">
                  <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b', display: 'block', marginBottom: '6px' }}>
                    This Month&apos;s Attendance
                  </span>
                  <strong style={{ fontSize: '20px', fontWeight: 600, color: '#0f172a', display: 'block', marginBottom: '4px' }}>
                    {dayWord(ov.present)}
                  </strong>
                  <span style={{ fontSize: '11.5px', color: '#2563eb', fontWeight: 500 }}>
                    {ov.late} late · {ov.absent} absent
                  </span>
                </div>

                <div className="emp-metric-card">
                  <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b', display: 'block', marginBottom: '6px' }}>
                    Paid Leave Balance
                  </span>
                  <strong style={{ fontSize: '20px', fontWeight: 600, color: '#0f172a', display: 'block', marginBottom: '4px' }}>
                    {formatQuota(remainingQuota)} / {formatQuota(totalPaidQuota)} Days
                  </strong>
                  <span style={{ fontSize: '11.5px', color: '#7c3aed', fontWeight: 500 }}>
                    {formatQuota(approvedDays)} {approvedDays === 1 ? 'Day' : 'Days'} Used
                  </span>
                </div>

                <div className="emp-metric-card">
                  <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b', display: 'block', marginBottom: '6px' }}>
                    Overtime This Month
                  </span>
                  <strong style={{ fontSize: '20px', fontWeight: 600, color: '#0f172a', display: 'block', marginBottom: '4px' }}>
                    {ov.overtime}
                  </strong>
                  <span style={{ fontSize: '11.5px', color: '#d97706', fontWeight: 500 }}>
                    {isStarter ? 'From manual attendance' : 'From fingerprint punches'}
                  </span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px', marginBottom: '20px' }}>
                {/* This week's worked hours */}
                <section className="panel" style={{ padding: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: 10 }}>
                    <div>
                      <h2 style={{ fontSize: '15px', fontWeight: 600, color: '#0f172a', margin: 0 }}>This Week&apos;s Hours</h2>
                      <span style={{ fontSize: '12px', color: '#64748b' }}>Check-in to check-out, Monday to Friday</span>
                    </div>
                    <span style={{ fontSize: '12px', fontWeight: 600, color: '#2563eb', background: '#eff6ff', padding: '4px 10px', borderRadius: '6px', border: '1px solid #bfdbfe', whiteSpace: 'nowrap' }}>
                      {ov.weekTotal} hrs total
                    </span>
                  </div>
                  <div style={{ width: '100%', height: '170px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', padding: '10px 10px 0', borderBottom: '1px solid #e2e8f0', boxSizing: 'border-box' }}>
                    {ov.week.map(bar => {
                      const h = Math.min(bar.hours, 12);
                      const total = (h / 12) * 100;
                      const ot = Math.min(bar.ot, h);
                      return (
                        <div key={bar.day} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '48px', height: '100%', justifyContent: 'flex-end' }}>
                          <span style={{ fontSize: '11px', fontWeight: 600, color: bar.hours ? '#0f172a' : '#94a3b8', marginBottom: '4px' }}>
                            {bar.hours ? `${bar.hours}h` : bar.date > nowPk ? '' : '—'}
                          </span>
                          <div style={{ width: '32px', height: `${total}%`, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', borderRadius: '6px 6px 0 0', overflow: 'hidden' }}>
                            {ot > 0 && <div style={{ height: `${(ot / h) * 100}%`, background: '#38bdf8' }} title={`Overtime: +${bar.ot}h`} />}
                            <div style={{ flex: 1, background: '#2563eb' }} />
                          </div>
                          <span style={{ fontSize: '11.5px', color: bar.date === nowPk ? '#2563eb' : '#64748b', fontWeight: bar.date === nowPk ? 700 : 500, marginTop: '8px' }}>
                            {bar.day}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '20px', marginTop: '12px', fontSize: '11.5px', color: '#64748b' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#2563eb' }} />
                      <span>Worked hours</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#38bdf8' }} />
                      <span>Overtime</span>
                    </div>
                  </div>
                </section>

                {/* This month's punctuality */}
                <section className="panel" style={{ padding: '20px' }}>
                  <div style={{ marginBottom: '14px' }}>
                    <h2 style={{ fontSize: '15px', fontWeight: 600, color: '#0f172a', margin: 0 }}>Punctuality This Month</h2>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>Working days so far</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                    <div style={{ position: 'relative', width: '110px', height: '110px', flexShrink: 0 }}>
                      <svg width="110" height="110" viewBox="0 0 36 36">
                        <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="#e2e8f0" strokeWidth="3.5" />
                        {ov.counted > 0 && (
                          <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none"
                            stroke={ov.onTimePct >= 80 ? '#16a34a' : ov.onTimePct >= 50 ? '#d97706' : '#dc2626'}
                            strokeWidth="3.5" strokeDasharray={`${ov.onTimePct}, 100`} strokeLinecap="round" />
                        )}
                      </svg>
                      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                        <strong style={{ fontSize: '19px', fontWeight: 700, color: '#0f172a' }}>{ov.counted ? `${ov.onTimePct}%` : '—'}</strong>
                        <span style={{ fontSize: '9.5px', color: '#16a34a', fontWeight: 600 }}>On time</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%' }}>
                      {[
                        ['✓ On time', ov.onTime, ov.onTimePct, '#16a34a'],
                        ['⚠️ Late', ov.late, ov.latePct, '#dc2626'],
                        ['◐ Half day', ov.half, ov.halfPct, '#d97706'],
                        ['✕ Absent', ov.absent, ov.absentPct, '#0f172a'],
                      ].map(([label, n, p, color]) => (
                        <div key={String(label)} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', gap: 8 }}>
                          <span style={{ color: '#475569' }}>{label}</span>
                          <strong style={{ color: String(color) }}>{dayWord(Number(n))} ({p}%)</strong>
                        </div>
                      ))}
                      {ov.leave > 0 && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px' }}>
                          <span style={{ color: '#475569' }}>🌴 Leave</span>
                          <strong style={{ color: '#7c3aed' }}>{dayWord(ov.leave)}</strong>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px' }}>
                {/* Today's shift */}
                <section className="panel" style={{ padding: '18px 20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', gap: 8 }}>
                    <h2 style={{ fontSize: '14px', fontWeight: 600, color: '#0f172a', margin: 0 }}>Today&apos;s Shift</h2>
                    {(() => {
                      const [txt, c, bg, bd] = ov.todayOut
                        ? ['Checked out', '#475569', '#f1f5f9', '#e2e8f0']
                        : ov.todayIn
                          ? ['Checked in', '#16a34a', '#f0fdf4', '#bbf7d0']
                          : ['Not checked in', '#64748b', '#f8fafc', '#e2e8f0'];
                      return (
                        <span style={{ fontSize: '11.5px', color: c, fontWeight: 600, background: bg, padding: '2px 8px', borderRadius: '4px', border: `1px solid ${bd}` }}>
                          {txt}
                        </span>
                      );
                    })()}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '10px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#2563eb' }} />
                      <span style={{ fontSize: '11px', color: '#475569', fontWeight: 600, marginTop: '4px' }}>09:00 AM</span>
                      <small style={{ fontSize: '10px', color: '#94a3b8' }}>Shift start</small>
                    </div>
                    <div style={{ flex: 1, height: '4px', background: '#e2e8f0', borderRadius: '2px', overflow: 'hidden' }}>
                      <div style={{ width: `${ov.todayIn ? (ov.todayOut ? 100 : ov.progress) : 0}%`, height: '100%', background: '#16a34a' }} />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: ov.todayIn ? (ov.todayLate > 0 ? '#dc2626' : '#16a34a') : '#cbd5e1' }} />
                      <span style={{ fontSize: '11px', color: ov.todayIn ? (ov.todayLate > 0 ? '#dc2626' : '#16a34a') : '#94a3b8', fontWeight: 700, marginTop: '4px' }}>{ov.todayIn || '—'}</span>
                      <small style={{ fontSize: '10px', color: '#94a3b8' }}>Check-in</small>
                    </div>
                    <div style={{ flex: 1, height: '4px', background: '#e2e8f0', borderRadius: '2px' }} />
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                      <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: ov.todayOut ? '#475569' : '#cbd5e1' }} />
                      <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 600, marginTop: '4px' }}>{ov.todayOut || '06:00 PM'}</span>
                      <small style={{ fontSize: '10px', color: '#94a3b8' }}>{ov.todayOut ? 'Checked out' : 'Shift end'}</small>
                    </div>
                  </div>
                </section>

                {/* Next holiday (from the Holidays page) */}
                <section className="panel" style={{ padding: '18px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <span style={{ fontSize: '11px', fontWeight: 600, color: '#0284c7', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                      Next Holiday
                    </span>
                    <strong style={{ fontSize: '15px', color: '#0f172a', display: 'block', marginTop: '2px' }}>
                      {nextHoliday?.name || 'No upcoming holiday added'}
                    </strong>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>
                      {nextHoliday
                        ? fmtLongDate(nextHoliday.startsOn) + (nextHoliday.endsOn && nextHoliday.endsOn !== nextHoliday.startsOn ? ` to ${fmtLongDate(nextHoliday.endsOn)}` : '')
                        : 'HR adds holidays on the Holidays page'}
                    </span>
                  </div>
                  {nextHoliday && (
                    <div style={{ width: '46px', height: '46px', flexShrink: 0, borderRadius: '10px', background: '#f0f9ff', border: '1px solid #bae6fd', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                      <span style={{ fontSize: '10px', color: '#0369a1', fontWeight: 700, textTransform: 'uppercase' }}>
                        {new Date(nextHoliday.startsOn + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}
                      </span>
                      <strong style={{ fontSize: '16px', color: '#0284c7', lineHeight: 1 }}>{Number(nextHoliday.startsOn.slice(8, 10))}</strong>
                    </div>
                  )}
                </section>
              </div>
            </>
          )}

          {/* TAB 2: ATTENDANCE WITH MONTHLY CALENDAR VIEW */}
          {active === 'Attendance' && (
            <>
              {/* Header with Month/Year Navigation */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>
                    Monthly Attendance Calendar
                  </h1>
                  <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                    View past month/year logs, punctuality, overtime, and off-days.
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <button type="button" className="cal-nav-btn" onClick={handlePrevCalMonth}>
                    ‹ Prev Month
                  </button>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <select
                      value={calMonth}
                      onChange={e => setCalMonth(Number(e.target.value))}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        fontSize: '13px',
                        fontWeight: 600,
                        color: '#0f172a',
                        cursor: 'pointer',
                      }}
                    >
                      {monthsList.map((m, idx) => (
                        <option key={m} value={idx}>{m}</option>
                      ))}
                    </select>

                    <select
                      value={calYear}
                      onChange={e => setCalYear(Number(e.target.value))}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '6px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        fontSize: '13px',
                        fontWeight: 600,
                        color: '#0f172a',
                        cursor: 'pointer',
                      }}
                    >
                      {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
                    </select>
                  </div>

                  <button type="button" className="cal-nav-btn" onClick={handleNextCalMonth}>
                    Next Month ›
                  </button>
                </div>
              </div>

              {/* Month Summary Bar */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '12px', marginBottom: '18px' }}>
                <div style={{ padding: '12px 14px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Working Days</span>
                  <strong style={{ fontSize: '16px', color: '#0f172a' }}>{calStats.workingDays} Days</strong>
                </div>

                <div style={{ padding: '12px 14px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#166534', display: 'block' }}>Present</span>
                  <strong style={{ fontSize: '16px', color: '#166534' }}>{calStats.presentCount} Days</strong>
                </div>

                <div style={{ padding: '12px 14px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#b45309', display: 'block' }}>Late Arrivals</span>
                  <strong style={{ fontSize: '16px', color: '#b45309' }}>{calStats.lateCount} Days</strong>
                </div>

                <div style={{ padding: '12px 14px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#dc2626', display: 'block' }}>Leaves / Absent</span>
                  <strong style={{ fontSize: '16px', color: '#dc2626' }}>{calStats.absentCount + calStats.leaveCount} Days</strong>
                </div>

                <div style={{ padding: '12px 14px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#0369a1', display: 'block' }}>Holidays</span>
                  <strong style={{ fontSize: '16px', color: '#0369a1' }}>{calStats.holidaysCount} Days</strong>
                </div>
              </div>

              {/* Detailed Punch Logs Table */}
              <section className="panel table-panel">
                <div className="panel-header">
                  <div>
                    <h2>Punches Register: {monthsList[calMonth]} {calYear}</h2>
                  </div>
                </div>

                <div className="responsive-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Day</th>
                        <th>Check-In</th>
                        <th>Check-Out</th>
                        <th>Overtime</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {calendarData
                        .filter((d): d is CalendarDay => d !== null && d.status !== 'Weekend' && d.status !== 'Future' && d.status !== 'Upcoming')
                        .map(p => (
                          <tr key={p.dateStr}>
                            <td><strong>{p.dateStr}</strong></td>
                            <td>{p.dayName}</td>
                            <td>{p.checkIn || '—'}</td>
                            <td>{p.checkOut || '—'}</td>
                            <td>
                              <span style={{ color: '#2563eb', fontWeight: 500 }}>{p.overtime || '—'}</span>
                            </td>
                            <td>
                              <span className={`cal-status-tag tag-${p.status.toLowerCase()}`}>
                                {p.status} {p.lateMinutes ? `(${p.lateMinutes}m)` : ''}
                              </span>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {/* TAB 3: LEAVES */}
          {active === 'Leaves' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>
                  Leave Applications & Quota
                </h1>
              </div>

              {/* Balance cards */}
              {paidBalances.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(paidBalances.length, 4)}, minmax(0, 1fr))`, gap: '12px', marginBottom: '20px' }}>
                  {paidBalances.map(b => (
                    <div key={b.leaveTypeId} style={{ padding: '14px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <strong style={{ fontSize: '13px', color: '#0f172a' }}>{b.typeName || b.typeCode || 'Leave'}</strong>
                        <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '4px', background: b.isPaid ? '#f0fdf4' : '#fef2f2', color: b.isPaid ? '#166534' : '#dc2626', border: `1px solid ${b.isPaid ? '#bbf7d0' : '#fecaca'}` }}>
                          {b.isPaid ? 'PAID' : 'UNPAID'}
                        </span>
                      </div>
                      <div style={{ fontSize: '22px', fontWeight: 700, color: b.remaining > 0 ? '#16a34a' : '#dc2626' }}>
                        {formatQuota(Number(b.remaining) || 0)}
                        <span style={{ fontSize: '12px', fontWeight: 500, color: '#64748b', marginLeft: '4px' }}>left</span>
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
                        Entitled {formatQuota(Number(b.entitled) || 0)} · Used {formatQuota(Number(b.used) || 0)} · Pending {formatQuota(Number(b.pending) || 0)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
                {/* Left: Apply form */}
                <section className="panel form-panel">
                  <div className="panel-header">
                    <div><h2>Submit Application</h2></div>
                  </div>
                  <form onSubmit={handleApplyLeave} style={{ padding: '16px' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <label className="field wide">
                        <span>Leave Type</span>
                        <select
                          value={leaveTypeId}
                          onChange={e => { setLeaveTypeId(Number(e.target.value)); setIdempotencyKey(''); }}
                          disabled={!leaveTypes.length}
                        >
                          {!leaveTypes.length && <option value="">No leave types configured</option>}
                          {leaveTypes.map(t => (
                            <option key={t.id} value={t.id}>
                              {t.name} {t.isPaid ? '(Paid)' : '(Unpaid)'}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: '#0f172a' }}>
                        <input
                          type="checkbox"
                          checked={isHalfDay}
                          onChange={e => { setIsHalfDay(e.target.checked); setIdempotencyKey(''); }}
                        />
                        Half day (0.5)
                      </label>

                      {isHalfDay && (
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                            <input type="radio" name="hds" checked={halfDaySession === 'AM'} onChange={() => { setHalfDaySession('AM'); setIdempotencyKey(''); }} /> AM
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px' }}>
                            <input type="radio" name="hds" checked={halfDaySession === 'PM'} onChange={() => { setHalfDaySession('PM'); setIdempotencyKey(''); }} /> PM
                          </label>
                        </div>
                      )}

                      <div style={{ display: 'grid', gridTemplateColumns: isHalfDay ? '1fr' : '1fr 1fr', gap: '10px' }}>
                        <label className="field">
                          <span>{isHalfDay ? 'Date' : 'From Date'}</span>
                          <input required type="date" min={todayIso} value={startsOn} onChange={e => { setStartsOn(e.target.value); setIdempotencyKey(''); }} />
                        </label>
                        {!isHalfDay && (
                          <label className="field">
                            <span>To Date</span>
                            <input required type="date" min={todayIso} value={endsOn} onChange={e => { setEndsOn(e.target.value); setIdempotencyKey(''); }} />
                          </label>
                        )}
                      </div>

                      <label className="field wide">
                        <span>Reason</span>
                        <textarea required rows={3} value={reason} onChange={e => { setReason(e.target.value); setIdempotencyKey(''); }} placeholder="State reason…" />
                      </label>

                      {leaveLoadError && <div role="alert" style={{ padding: '10px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '6px', fontSize: '12px', color: '#991b1b' }}>{leaveLoadError}</div>}

                      <button type="submit" className="primary-btn" style={{ padding: '10px 14px' }} disabled={submitting}>
                        {submitting ? 'Submitting…' : 'Submit Request →'}
                      </button>
                    </div>
                  </form>
                </section>

                {/* Right: My requests */}
                <section className="panel">
                  <div className="panel-header">
                    <div><h2>My Requests</h2></div>
                  </div>
                  <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '560px', overflowY: 'auto' }}>
                    {leaves.length === 0 && (
                      <div style={{ fontSize: '12px', color: '#64748b', textAlign: 'center', padding: '20px' }}>
                        No leave requests yet.
                      </div>
                    )}
                    {leaves.map(l => (
                      <div key={l.id} style={{ padding: '10px 12px', background: '#ffffff', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong style={{ fontSize: '12.5px', color: '#0f172a' }}>{l.leaveType}</strong>
                          <span style={{
                            padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 600,
                            background: l.status === 'approved' ? '#f0fdf4' : l.status === 'pending' ? '#fffbeb' : l.status === 'cancelled' ? '#f1f5f9' : '#fef2f2',
                            color: l.status === 'approved' ? '#166534' : l.status === 'pending' ? '#b45309' : l.status === 'cancelled' ? '#475569' : '#dc2626',
                            border: `1px solid ${l.status === 'approved' ? '#bbf7d0' : l.status === 'pending' ? '#fde68a' : l.status === 'cancelled' ? '#cbd5e1' : '#fecaca'}`,
                          }}>
                            {l.status}
                          </span>
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>
                          {l.startsOn}{l.endsOn && l.endsOn !== l.startsOn ? ' → ' + l.endsOn : ''}
                          {(l as PersonalLeave & { isHalfDay?: boolean; halfDaySession?: string }).isHalfDay ? ` · ${(l as PersonalLeave & { halfDaySession?: string }).halfDaySession || 'Half'}` : ''}
                          {l.reason ? ' · ' + l.reason : ''}
                        </div>
                        <div style={{ fontSize: '11px', color: '#475569', marginTop: '4px' }}>
                          {formatQuota(Number(l.paidDays) || 0)} paid · {formatQuota(Number(l.unpaidDays) || 0)} unpaid day(s)
                        </div>
                        {l.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => handleCancelLeave(l.id)}
                            disabled={submitting}
                            className="secondary-btn"
                            style={{ marginTop: '8px', padding: '4px 10px', fontSize: '11px', color: '#dc2626' }}
                          >
                            Cancel Request
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          {/* TAB 4: PAYROLL & COMPENSATION (ENHANCED VIEW) */}
          {active === 'Payroll' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                <div>
                  <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>
                    Payroll & Compensation
                  </h1>
                  <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                    View monthly salary breakdown, allowances, deductions, and download payslips.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '6px' }}>
                  <select
                    value={payMonthIndex}
                    onChange={e => setPayMonthIndex(Number(e.target.value))}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: '#0f172a',
                      cursor: 'pointer',
                    }}
                  >
                    {monthsList.map((m, idx) => (
                      <option key={m} value={idx}>{m}</option>
                    ))}
                  </select>

                  <select
                    value={payYear}
                    onChange={e => setPayYear(Number(e.target.value))}
                    style={{
                      padding: '6px 10px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                      background: '#ffffff',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: '#0f172a',
                      cursor: 'pointer',
                    }}
                  >
                    {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
                  </select>
                </div>
              </div>

              {/* Top 5 Compensation Overview Cards */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '12px', marginBottom: '20px' }}>
                <div style={{ padding: '14px 16px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Basic Pay</span>
                  <strong style={{ fontSize: '17px', color: '#0f172a' }}>₨ 85,000</strong>
                  <span style={{ fontSize: '10.5px', color: '#64748b', display: 'block', marginTop: '2px' }}>Base contract rate</span>
                </div>

                <div style={{ padding: '14px 16px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Allowances</span>
                  <strong style={{ fontSize: '17px', color: '#0f172a' }}>+ ₨ 8,000</strong>
                  <span style={{ fontSize: '10.5px', color: '#64748b', display: 'block', marginTop: '2px' }}>Accomm + Medical</span>
                </div>

                <div style={{ padding: '14px 16px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Bonus & OT</span>
                  <strong style={{ fontSize: '17px', color: '#0f172a' }}>+ ₨ 19,500</strong>
                  <span style={{ fontSize: '10.5px', color: '#64748b', display: 'block', marginTop: '2px' }}>Bonus + 14.5h OT</span>
                </div>

                <div style={{ padding: '14px 16px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Deductions</span>
                  <strong style={{ fontSize: '17px', color: '#0f172a' }}>- ₨ 2,075</strong>
                  <span style={{ fontSize: '10.5px', color: '#64748b', display: 'block', marginTop: '2px' }}>PF + Late Penalties</span>
                </div>

                <div style={{ padding: '14px 16px', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block', marginBottom: '4px' }}>Net Take-Home</span>
                  <strong style={{ fontSize: '18px', color: '#0f172a' }}>₨ 110,425</strong>
                  <span style={{ fontSize: '10.5px', color: '#16a34a', fontWeight: 600, display: 'block', marginTop: '2px' }}>Paid via Bank</span>
                </div>
              </div>

              {/* Salary Statement Register */}
              <section className="panel table-panel">
                <div className="panel-header">
                  <div>
                    <h2>Salary Slips Register</h2>
                  </div>
                </div>

                <div className="responsive-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Salary Month</th>
                        <th>Gross Pay</th>
                        <th>Bonus & OT</th>
                        <th>Deductions</th>
                        <th>Net Payable</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {loadingPayslips && (
  <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>Loading payslips…</td></tr>
)}
{!loadingPayslips && payslipsList.length === 0 && (
  <tr><td colSpan={7} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>{payslipPending ? 'Payroll for this month is being prepared. Your payslip appears once HR processes it.' : 'No payslip for this month.'}</td></tr>
)}
                      {payslipsList.map(slip => (
                        <tr key={slip.id}>
                          <td><strong>{slip.month}</strong></td>
                          <td>₨ {slip.grossSalary.toLocaleString()}</td>
                          <td>₨ {(slip.configuredAllowances + slip.bonus + slip.compensation + slip.overtimePay).toLocaleString()}</td>
                          <td>- ₨ {(slip.providentFund + slip.configuredDeductions + slip.taxDeduction + slip.attendanceDeduction + (slip.loanDeduction || 0)).toLocaleString()}</td>
                          <td><strong>₨ {slip.netSalary.toLocaleString()}</strong></td>
                          <td>
                            {slip.status === 'Draft' ? (
                              <StatusBadge status="draft" label="Draft" title="Live estimate. Amounts can change until HR processes payroll." />
                            ) : (
                              <StatusBadge status="paid" label={slip.status} />
                            )}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="secondary-btn btn-sm"
                              onClick={() => setSelectedSlip(slip)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            >
                              <Icon name="eye" size={13} />
                              View Payslip
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {/* TAB: MY DOCUMENTS (upload optional docs & track HR verification) */}
          {active === 'Documents' && hasDocuments && (
            <>
              <div style={{ marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, flexWrap: 'wrap' }}>
                <div>
                  <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>My Documents</h1>
                  <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                    All documents are optional (max {MAX_DOC_LABEL} per file). HR reviews uploaded documents; rejected documents can be re-uploaded until verified.
                  </p>
                </div>
              </div>
              {docError && (
                <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 12.5 }}>
                  {docError}
                </div>
              )}
              <section className="panel table-panel">
                <div className="responsive-table">
                  <table>
                    <thead>
                      <tr><th>Document</th><th>Status</th><th>File</th><th>Uploaded</th><th>Action</th></tr>
                    </thead>
                    <tbody>
                      {myDocs === null ? (
                        <tr><td colSpan={5} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>Loading…</td></tr>
                      ) : DOC_KINDS.map(slot => {
                        const files = (myDocs || []).filter(d => d.kind === slot.kind);
                        const singleDoc = !slot.multi ? files[0] : undefined;
                        const canUpload = slot.multi || !singleDoc || singleDoc.verificationStatus !== 'verified';
                        const isUploading = docBusyKind === slot.kind;
                        const statusPill = (st: EmployeeDoc['verificationStatus']) => {
                          const cfg = st === 'verified'
                            ? { bg: '#dcfce7', color: '#166534', border: '#bbf7d0', label: 'Verified' }
                            : st === 'rejected'
                              ? { bg: '#fee2e2', color: '#b91c1c', border: '#fecaca', label: 'Rejected' }
                              : { bg: '#fef3c7', color: '#92400e', border: '#fde68a', label: 'Pending Review' };
                          return (
                            <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: cfg.bg, color: cfg.color, border: `1px solid ${cfg.border}` }}>
                              {cfg.label}
                            </span>
                          );
                        };
                        return (
                          <tr key={slot.kind}>
                            <td>
                              <strong>{slot.label}</strong>
                              <span style={{ marginLeft: 6, fontSize: 10.5, color: '#64748b', background: '#f1f5f9', padding: '1px 6px', borderRadius: 4 }}>
                                {slot.multi ? 'Optional · Multiple' : 'Optional'}
                              </span>
                            </td>
                            <td>
                              {files.length === 0 ? (
                                <span style={{ fontSize: 11.5, color: '#94a3b8' }}>Not uploaded</span>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                                  {files.map(d => (
                                    <div key={d.id}>
                                      {statusPill(d.verificationStatus)}
                                      {d.verificationStatus === 'rejected' && d.rejectionReason && (
                                        <div style={{ fontSize: 11, color: '#b91c1c', marginTop: 3 }}>
                                          {d.rejectionReason}
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td>
                              {files.length === 0 ? '—' : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                  {files.map(d => (
                                    <span key={d.id} style={{ fontSize: 12.5, color: '#334155' }}>{d.fileName}</span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td>
                              {files.length === 0 ? '—' : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                  {files.map(d => (
                                    <span key={d.id} style={{ fontSize: 12, color: '#64748b' }}>
                                      {d.uploadedAt ? new Date(d.uploadedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }) : '—'}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                                {files.map(d => {
                                  const url = `/api/employees/documents?key=${encodeURIComponent(d.fileKey)}`;
                                  return (
                                    <div key={d.id} style={{ display: 'inline-flex', gap: 5 }}>
                                      <button type="button" className="secondary-btn btn-sm" onClick={() => window.open(url, '_blank')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                        <Icon name="eye" size={13} />View
                                      </button>
                                      <button type="button" className="secondary-btn btn-sm" aria-label={`Download ${d.fileName}`} onClick={() => window.open(url + '&download=1', '_blank')}>
                                        <Icon name="download" size={13} />
                                      </button>
                                    </div>
                                  );
                                })}
                                {canUpload && (
                                  <>
                                    <input
                                      ref={el => { docInputs.current[slot.kind] = el; }}
                                      type="file"
                                      multiple={slot.multi}
                                      style={{ display: 'none' }}
                                      onChange={e => {
                                        void uploadMyDoc(slot.kind, e.target.files);
                                        e.target.value = '';
                                      }}
                                    />
                                    <button
                                      type="button"
                                      className={singleDoc?.verificationStatus === 'rejected' ? 'primary-btn btn-sm' : 'secondary-btn btn-sm'}
                                      disabled={isUploading}
                                      onClick={() => docInputs.current[slot.kind]?.click()}
                                    >
                                      {isUploading ? 'Uploading…' : singleDoc?.verificationStatus === 'rejected' ? 'Re-upload' : singleDoc ? 'Replace' : slot.multi ? 'Add file' : 'Upload'}
                                    </button>
                                  </>
                                )}
                              </div>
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

          {/* TAB: PERFORMANCE */}
          {active === 'Performance' && hasPerformance && (
            <EmployeePerformanceView flash={flash} />
          )}

          {/* TAB: MY LOANS (read-only) */}
          {active === 'Loans' && hasLoans && (
            <>
              <div style={{ marginBottom: '20px' }}>
                <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>My Loans</h1>
                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>Loans from HR and the installments taken from your salary.</p>
              </div>
              <section className="panel" style={{ padding: 18 }}>
                <EmployeeLoans self />
              </section>
            </>
          )}

          {/* TAB: MY ASSETS (read-only) */}
          {active === 'Assets' && hasAssets && (
            <>
              <div style={{ marginBottom: '20px' }}>
                <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>My Assets</h1>
                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>Company items currently allocated to you.</p>
              </div>
              <section className="panel" style={{ padding: 18 }}>
                <EmployeeAssets self />
              </section>
            </>
          )}

          {/* TAB: VIDEO MEETINGS */}
          {FEATURES.videoMeetings && active === 'Meetings' && (
            <VideoMeetings session={session} flash={flash} />
          )}

          {/* TAB 5: ANNOUNCEMENTS & PERSONAL NOTICES */}
          {active === 'Notices' && hasAnnouncements && (
            <>
              <div style={{ marginBottom: '20px' }}>
                <h1 style={{ fontSize: '21px', fontWeight: 600, color: '#0f172a', margin: 0 }}>
                  Notices &amp; Announcements
                </h1>
                <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                  Your appreciation &amp; warning notices, company circulars, and office policies.
                </p>
              </div>

              {personalNotices.length > 0 && (
                <section className="panel" style={{ marginBottom: '18px' }}>
                  <div className="panel-header">
                    <div>
                      <h2>My Appreciation &amp; Warning Notices ({personalNotices.length})</h2>
                    </div>
                  </div>
                  <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {personalNotices.map(n => {
                      const isApp = n.noticeType === 'appreciation';
                      return (
                        <div
                          key={n.id}
                          style={{
                            padding: '14px',
                            background: isApp ? '#f0fdf4' : '#fef2f2',
                            borderRadius: '10px',
                            border: `1px solid ${isApp ? '#bbf7d0' : '#fecaca'}`,
                            borderLeft: `4px solid ${isApp ? '#059669' : '#dc2626'}`,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                            <strong style={{ fontSize: '14px', color: '#0f172a' }}>{n.subject}</strong>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: '999px',
                                background: isApp ? '#dcfce7' : '#fee2e2',
                                color: isApp ? '#166534' : '#991b1b',
                              }}
                            >
                              {isApp ? 'Appreciation Notice' : 'Warning Notice'}
                            </span>
                          </div>
                          <p style={{ margin: '0 0 8px', fontSize: '13px', color: '#334155', whiteSpace: 'pre-wrap' }}>
                            {n.message}
                          </p>
                          <div style={{ fontSize: '11.5px', color: '#64748b', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                            <span>Issued by {n.issuedByName}</span>
                            <span>
                              {new Date(n.createdAt).toLocaleString('en-GB', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h2>Company Announcements ({announcements.length})</h2>
                  </div>
                </div>

                <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {announcements.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                      No announcements posted at this time.
                    </div>
                  ) : (
                    announcements.map(a => (
                      <div
                        key={a.id || a.dbId}
                        style={{
                          padding: '14px',
                          background: '#f8fafc',
                          borderRadius: '8px',
                          border: a.isPinned ? '1px solid #bfdbfe' : '1px solid #e2e8f0',
                          boxShadow: a.isPinned ? '0 1px 3px rgba(37, 99, 235, 0.08)' : 'none',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '6px', gap: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            {a.isPinned && (
                              <span style={{ fontSize: '10.5px', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>
                                📌 Pinned
                              </span>
                            )}
                            <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>
                              {a.title}
                            </strong>
                          </div>
                          <span
                            style={{
                              fontSize: '10.5px',
                              fontWeight: 600,
                              padding: '2px 6px',
                              borderRadius: '4px',
                              whiteSpace: 'nowrap',
                              background:
                                a.category === 'Office Closure'
                                  ? '#eff6ff'
                                  : a.category === 'Policy'
                                    ? '#f0fdf4'
                                    : a.category === 'Birthday'
                                      ? '#faf5ff'
                                      : a.category === 'Salary Increment'
                                        ? '#fefce8'
                                        : '#f1f5f9',
                              color:
                                a.category === 'Office Closure'
                                  ? '#1d4ed8'
                                  : a.category === 'Policy'
                                    ? '#166534'
                                    : a.category === 'Birthday'
                                      ? '#7e22ce'
                                      : a.category === 'Salary Increment'
                                        ? '#a16207'
                                        : '#475569',
                              border: '1px solid currentColor',
                            }}
                          >
                            {a.category || 'General'}
                          </span>
                        </div>
                        <p style={{ fontSize: '12px', color: '#475569', margin: '0 0 10px', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
                          {a.body}
                        </p>
                        <div style={{ fontSize: '11px', color: '#94a3b8', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '4px' }}>
                          <span>Published by {a.publishedBy || 'HR Administration'} • {a.publishedAt || 'Recent'}</span>
                          <span>{a.audience || 'All Companies'}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          )}
        </div>
      </section>

      {/* Modal: Change Password (cannot be closed on first sign-in) */}
      {(pwOpen || mustChange) && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 10050 }}
          onMouseDown={e => { if (e.currentTarget === e.target && !mustChange) setPwOpen(false); }}
        >
          <form className="modal" style={{ maxWidth: '440px', width: '100%' }} onSubmit={submitPassword}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">{mustChange ? 'WELCOME' : 'SECURITY'}</p>
                <h2>{mustChange ? 'Choose your own password' : 'Change password'}</h2>
                {mustChange && (
                  <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748b' }}>
                    You signed in with a temporary password. Set your own password to continue.
                  </p>
                )}
              </div>
              {!mustChange && (
                <button type="button" className="modal-close-btn" onClick={() => setPwOpen(false)}>×</button>
              )}
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {([
                ['current', mustChange ? 'Temporary password (from your email)' : 'Current password', 'current-password'],
                ['next', 'New password', 'new-password'],
                ['confirm', 'Repeat new password', 'new-password'],
              ] as const).map(([key, label, ac]) => (
                <label key={key} className="field">
                  <span>{label}</span>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={pwShow[key] ? 'text' : 'password'}
                      required
                      autoComplete={ac}
                      value={pwForm[key]}
                      onChange={e => setPwForm(f => ({ ...f, [key]: e.target.value }))}
                      style={{ width: '100%', paddingRight: 40, boxSizing: 'border-box' }}
                    />
                    <button
                      type="button"
                      aria-label={pwShow[key] ? 'Hide password' : 'Show password'}
                      title={pwShow[key] ? 'Hide password' : 'Show password'}
                      onClick={e => { e.preventDefault(); setPwShow(v => ({ ...v, [key]: !v[key] })); }}
                      style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', border: 'none', background: 'transparent', color: '#64748b', cursor: 'pointer', padding: 4, display: 'flex' }}
                    >
                      {pwShow[key] ? (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" /><line x1="2" y1="2" x2="22" y2="22" /></svg>
                      ) : (
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>
                      )}
                    </button>
                  </div>
                </label>
              ))}
              <small style={{ color: '#64748b' }}>At least 10 characters with an upper case letter, a lower case letter and a number.</small>
              {pwError && <p style={{ margin: 0, color: '#b91c1c', fontSize: '12.5px' }}>{pwError}</p>}
            </div>
            <div className="modal-footer">
              {mustChange
                ? <button type="button" className="secondary-btn" onClick={onLogout}>Log out</button>
                : <button type="button" className="secondary-btn" onClick={() => setPwOpen(false)}>Cancel</button>}
              <button type="submit" className="primary-btn" disabled={pwBusy}>{pwBusy ? 'Saving…' : 'Save password'}</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: My Profile Dialog */}
      {profileModalOpen && (
        <div
          className="modal-backdrop"
          onMouseDown={e => {
            if (e.currentTarget === e.target) setProfileModalOpen(false);
          }}
        >
          <div className="modal" style={{ maxWidth: '500px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">PROFILE</p>
                <h2>{session.name}</h2>
                <p style={{ margin: '2px 0 0', fontSize: '11.5px', color: '#64748b' }}>
                  {myCode ? `${myCode} · ` : ''}{me?.designation || session.designation || 'Staff'}
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setProfileModalOpen(false)}
              >
                ×
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Department</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{session.department || 'Engineering'}</span>
                </div>

                <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Email</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{session.email}</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>CNIC</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{me?.cnic || '—'}</span>
                </div>

                <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Phone</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{me?.phone || '—'}</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Joining Date</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#0f172a' }}>{me?.joinedAt ? fmtLongDate(me.joinedAt).replace(/^\w+, /, '') : '—'}</span>
                </div>

                <div style={{ padding: '10px 12px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', display: 'block' }}>Shift</span>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#2563eb' }}>09:00 AM — 06:00 PM</span>
                </div>
              </div>

              <div style={{ padding: '10px 12px', background: '#eff6ff', borderRadius: '6px', border: '1px solid #bfdbfe' }}>
                <span style={{ fontSize: '11px', color: '#1d4ed8', fontWeight: 600, display: 'block' }}>Emergency Contact</span>
                <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0f172a' }}>{me?.emergency || 'Not added yet. Ask HR to update it.'}</span>
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setProfileModalOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Official Company Payslip Template (Clean Corporate Design) */}
      {selectedSlip && (() => {
        // The employee's own company from the Companies page (logo, address, website), sent with the payslip.
        const compBase = getCompanyDetails(selectedSlip.companyName || session.company);
        const compInfo = {
          ...compBase,
          name: selectedSlip.companyName || compBase.name,
          logo: selectedSlip.companyLogoUrl || compBase.logo,
          location: selectedSlip.companyAddress || compBase.location,
          website: selectedSlip.companyWebsite || compBase.website,
        };
        const basic = selectedSlip.basicSalary || 0;
        const accommodation = selectedSlip.accommodation || 0;
        const bonus = selectedSlip.bonus || 0;
        const compensation = selectedSlip.compensation || 0;
        const configuredAllowances = selectedSlip.configuredAllowances || 0;
        const configuredDeductions = selectedSlip.configuredDeductions || 0;
        const taxDeduction = selectedSlip.taxDeduction || 0;
        const overtimePay = selectedSlip.overtimePay || 0;
        const gross = basic + accommodation + configuredAllowances + bonus + compensation + overtimePay;

        const pf = selectedSlip.providentFund || 0;
        const late = selectedSlip.lateDeductions || 0;
        const absence = selectedSlip.absenceDeduction || 0;
        const halfDay = selectedSlip.halfDayDeduction || 0;
        const unpaidLeave = selectedSlip.unpaidLeaveDeduction || 0;
        const notJoined = selectedSlip.notJoinedDeduction || 0;
        const loanDed = selectedSlip.loanDeduction || 0;
        const loanLines = (selectedSlip.loanDetails || []).filter(l => Number(l.amount) > 0);
        const totalDed = pf + configuredDeductions + taxDeduction + selectedSlip.attendanceDeduction + loanDed;
        const attendanceAdjustment = selectedSlip.attendanceDeduction - late - absence - halfDay - unpaidLeave - notJoined;
        const net = selectedSlip.netSalary;
        const designation = selectedSlip.designation || '—';
        const joined = selectedSlip.joinedAt ? new Date(`${selectedSlip.joinedAt}T12:00:00+05:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi' }) : '—';
        const htmlEscape = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        const attendanceRowsHtml = selectedSlip.attendanceDetails.map(d => `<tr><td>${htmlEscape(d.date)}</td><td>${htmlEscape(d.status)}</td><td>${htmlEscape(d.deductionReason)}</td><td>Rs ${Number(d.deductionAmount).toLocaleString()}</td></tr>`).join('');

        const words = getAmountInWords(net);

        const initials = session.name
          ? session.name
              .trim()
              .split(/\s+/)
              .map(n => n[0])
              .slice(0, 2)
              .join('')
              .toUpperCase()
          : 'EM';

        const barcodeSvg = `
          <svg width="100%" height="34" viewBox="0 0 170 34" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="0" y="0" width="3" height="34" fill="white" />
            <rect x="5" y="0" width="1.5" height="34" fill="white" />
            <rect x="9" y="0" width="4" height="34" fill="white" />
            <rect x="15" y="0" width="2" height="34" fill="white" />
            <rect x="19" y="0" width="1.5" height="34" fill="white" />
            <rect x="23" y="0" width="3" height="34" fill="white" />
            <rect x="28" y="0" width="5" height="34" fill="white" />
            <rect x="35" y="0" width="2" height="34" fill="white" />
            <rect x="39" y="0" width="1.5" height="34" fill="white" />
            <rect x="43" y="0" width="3.5" height="34" fill="white" />
            <rect x="49" y="0" width="2" height="34" fill="white" />
            <rect x="53" y="0" width="4.5" height="34" fill="white" />
            <rect x="60" y="0" width="1.5" height="34" fill="white" />
            <rect x="63" y="0" width="3" height="34" fill="white" />
            <rect x="68" y="0" width="2" height="34" fill="white" />
            <rect x="72" y="0" width="5" height="34" fill="white" />
            <rect x="79" y="0" width="1.5" height="34" fill="white" />
            <rect x="83" y="0" width="3" height="34" fill="white" />
            <rect x="88" y="0" width="4" height="34" fill="white" />
            <rect x="94" y="0" width="2" height="34" fill="white" />
            <rect x="98" y="0" width="1.5" height="34" fill="white" />
            <rect x="102" y="0" width="3" height="34" fill="white" />
            <rect x="107" y="0" width="4" height="34" fill="white" />
            <rect x="113" y="0" width="2" height="34" fill="white" />
            <rect x="117" y="0" width="1.5" height="34" fill="white" />
            <rect x="121" y="0" width="5" height="34" fill="white" />
            <rect x="128" y="0" width="2" height="34" fill="white" />
            <rect x="132" y="0" width="3" height="34" fill="white" />
            <rect x="137" y="0" width="1.5" height="34" fill="white" />
            <rect x="140" y="0" width="4" height="34" fill="white" />
            <rect x="146" y="0" width="2" height="34" fill="white" />
            <rect x="150" y="0" width="3" height="34" fill="white" />
            <rect x="155" y="0" width="1.5" height="34" fill="white" />
            <rect x="158" y="0" width="4" height="34" fill="white" />
            <rect x="165" y="0" width="3" height="34" fill="white" />
          </svg>
        `;


        // mode 'download' = real PDF file (upright A4, no print dialog). mode 'print' = browser print, also upright A4.
        const handleDownloadPDF = (mode: 'download' | 'print' = 'download') => {
          const logoSrc = companyLogoSrc(compInfo, true);

          const printHtml = `
            <!DOCTYPE html>
            <html>
              <head>
                <meta charset="utf-8">
                <title>Payslip_${myCode || 'me'}_${selectedSlip.month.replace(/\s+/g, '_')}</title>
                <link rel="preconnect" href="https://fonts.googleapis.com">
                <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
                <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,600;0,700;1,600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
                <style>
                  @page {
                    size: A4 portrait;
                    margin: 8mm !important;
                  }
                  * {
                    box-sizing: border-box;
                    margin: 0;
                    padding: 0;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                  }
                  body {
                    background: #f9fafb;
                    font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
                    color: #0a0a0a;
                    padding: 16px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    min-height: 100vh;
                  }
                  .luxury-card {
                    width: 960px;
                    max-width: 100%;
                    background: #ffffff;
                    border-radius: 18px;
                    overflow: hidden;
                    box-shadow: 0 20px 45px rgba(0, 0, 0, 0.08);
                    display: flex;
                    border: 1px solid #e5e7eb;
                  }
                  .card-left {
                    flex: 1;
                    min-width: 0;
                    background: #ffffff;
                    padding: 38px 40px 28px 40px;
                    display: flex;
                    flex-direction: column;
                  }
                  .card-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                  }
                  .brand-logo-img {
                    height: 40px;
                    max-width: 170px;
                    object-fit: contain;
                  }
                  .header-period {
                    text-align: right;
                  }
                  .period-subtitle {
                    font-size: 11px;
                    color: #6b7280;
                    display: block;
                    letter-spacing: 0.02em;
                    margin-bottom: 2px;
                  }
                  .period-title {
                    font-family: 'Playfair Display', Georgia, serif;
                    font-size: 28px;
                    font-weight: 700;
                    color: #0a0a0a;
                    letter-spacing: -0.01em;
                  }
                  .divider-main {
                    border: 0;
                    border-top: 1px solid #e5e7eb;
                    margin: 22px 0 20px;
                  }
                  .divider-sub {
                    border: 0;
                    border-top: 1px solid #e5e7eb;
                    margin: 16px 0;
                  }
                  .meta-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 12px 30px;
                  }
                  .meta-item {
                    display: flex;
                    flex-direction: column;
                  }
                  .meta-lbl {
                    font-size: 10.5px;
                    color: #6b7280;
                    margin-bottom: 3px;
                  }
                  .meta-val {
                    font-size: 13.5px;
                    font-weight: 700;
                    color: #0a0a0a;
                  }
                  .financials-grid {
                    display: grid;
                    grid-template-columns: 1.05fr 1fr;
                    gap: 36px;
                    margin-top: 4px;
                  }
                  .fin-heading {
                    font-family: 'Playfair Display', Georgia, serif;
                    font-size: 16px;
                    font-weight: 700;
                    margin-bottom: 15px;
                  }
                  .fin-heading.earnings {
                    color: #15803d;
                  }
                  .fin-heading.deductions {
                    color: #0a0a0a;
                  }
                  .fin-row {
                    display: flex;
                    align-items: baseline;
                    font-size: 12.5px;
                    margin-bottom: 9px;
                    color: #374151;
                  }
                  .fin-name {
                    white-space: nowrap;
                  }
                  .fin-dots {
                    flex: 1;
                    border-bottom: 1px dotted #cbd5e1;
                    margin: 0 8px;
                    height: 1px;
                  }
                  .fin-amount {
                    white-space: nowrap;
                    font-weight: 700;
                    color: #0a0a0a;
                    font-size: 13px;
                  }
                  .fin-total-line {
                    margin: 14px 0 10px;
                  }
                  .earnings-line {
                    border-top: 2px solid #16a34a;
                  }
                  .deductions-line {
                    border-top: 2px solid #0a0a0a;
                  }
                  .total-row {
                    margin-top: 8px;
                    font-size: 13px;
                    font-weight: 800;
                    color: #0a0a0a;
                  }
                  .total-row .fin-name {
                    font-weight: 800;
                    color: #0a0a0a;
                  }
                  .total-row .fin-amount {
                    font-size: 14px;
                    font-weight: 800;
                  }
                  .left-footer {
                    margin-top: auto;
                    padding-top: 28px;
                    font-size: 10px;
                    color: #6b7280;
                    border-top: 1px solid #e5e7eb;
                  }
                  .card-right {
                    width: 255px;
                    flex-shrink: 0;
                    background: #0a0a0a;
                    color: #ffffff;
                    padding: 38px 28px 28px 28px;
                    display: flex;
                    flex-direction: column;
                    justify-content: space-between;
                    border-left: 1px solid #000000;
                  }
                  .avatar-circle {
                    width: 48px;
                    height: 48px;
                    border-radius: 50%;
                    background: #111111;
                    border: 1px solid #1f2937;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 14px;
                    font-weight: 700;
                    color: #d1d5db;
                    margin-bottom: 16px;
                  }
                  .sidebar-emp-name {
                    font-size: 17px;
                    font-weight: 700;
                    color: #ffffff;
                    margin-bottom: 4px;
                    line-height: 1.25;
                  }
                  .sidebar-emp-role {
                    font-size: 11px;
                    color: #9ca3af;
                    margin-bottom: 14px;
                  }
                  .paid-badge {
                    display: inline-block;
                    background: #16a34a;
                    color: #ffffff;
                    padding: 4px 10px;
                    border-radius: 6px;
                    font-size: 11px;
                    font-weight: 700;
                    letter-spacing: 0.02em;
                  }
                  .sidebar-bottom {
                    margin-top: 36px;
                  }
                  .net-lbl {
                    font-size: 11px;
                    color: #9ca3af;
                    display: block;
                    margin-bottom: 4px;
                  }
                  .net-amount {
                    font-family: 'Playfair Display', Georgia, serif;
                    font-size: 32px;
                    font-weight: 700;
                    color: #ffffff;
                    line-height: 1.1;
                    margin-bottom: 8px;
                    letter-spacing: -0.01em;
                  }
                  .words-txt {
                    font-size: 10.5px;
                    color: #6b7280;
                    line-height: 1.4;
                    margin-bottom: 26px;
                  }
                  .barcode-container {
                    padding-top: 6px;
                  }
                  .barcode-lbl {
                    font-size: 9px;
                    font-weight: 600;
                    color: #6b7280;
                    letter-spacing: 0.16em;
                    text-transform: uppercase;
                    margin-top: 8px;
                    text-align: center;
                  }
                  @media print {
                    body {
                      background: transparent !important;
                      padding: 0 !important;
                      min-height: auto !important;
                    }
                    body {
                      display: block !important;
                    }
                    /* Same design, scaled to fit an upright A4 page (never rotated by the printer). */
                    .luxury-card {
                      width: 960px !important;
                      zoom: 0.74;
                      margin: 0 auto;
                      border-radius: 14px !important;
                      box-shadow: none !important;
                    }
                  }
                </style>
              </head>
              <body>
                <div class="luxury-card">
                  <div class="card-left">
                    <div class="card-header">
                      <div>
                        <img src="${logoSrc}" alt="${htmlEscape(compInfo.name)}" class="brand-logo-img" />
                      </div>
                      <div class="header-period">
                        <span class="period-subtitle">Payslip</span>
                        <h1 class="period-title">${htmlEscape(selectedSlip.month)}</h1>
                      </div>
                    </div>
                    <div class="divider-main"></div>
                    <div class="meta-grid">
                      <div class="meta-item">
                        <span class="meta-lbl">Employee</span>
                        <strong class="meta-val">${htmlEscape(session.name)}</strong>
                      </div>
                      <div class="meta-item">
                        <span class="meta-lbl">Role</span>
                        <strong class="meta-val">${htmlEscape(designation)}</strong>
                      </div>
                      <div class="meta-item">
                        <span class="meta-lbl">Employee ID</span>
                        <strong class="meta-val">${htmlEscape(myCode || '—')}</strong>
                      </div>
                      <div class="meta-item">
                        <span class="meta-lbl">Joined</span>
                        <strong class="meta-val">${htmlEscape(joined)}</strong>
                      </div>
                      <div class="meta-item">
                        <span class="meta-lbl">Pay period</span>
                        <strong class="meta-val">${selectedSlip.month}</strong>
                      </div>
                      <div class="meta-item">
                        <span class="meta-lbl">Attendance</span>
                        <strong class="meta-val">${htmlEscape(selectedSlip.attendanceSummary)}</strong>
                      </div>
                    </div>
                    <div class="divider-main"></div>
                    <div class="financials-grid">
                      <div>
                        <h3 class="fin-heading earnings">Earnings</h3>
                        <div class="fin-row"><span class="fin-name">Basic</span><span class="fin-dots"></span><span class="fin-amount">Rs ${basic.toLocaleString()}</span></div>
                        <div class="fin-row"><span class="fin-name">House rent allowance</span><span class="fin-dots"></span><span class="fin-amount">Rs ${accommodation.toLocaleString()}</span></div>
                        ${configuredAllowances ? `<div class="fin-row"><span class="fin-name">Configured allowances</span><span class="fin-dots"></span><span class="fin-amount">Rs ${configuredAllowances.toLocaleString()}</span></div>` : ''}
                        ${bonus ? `<div class="fin-row"><span class="fin-name">Bonus</span><span class="fin-dots"></span><span class="fin-amount">Rs ${bonus.toLocaleString()}</span></div>` : ''}
                        ${bonus ? `<div style="font-size:10px;color:#64748b;margin:0 0 8px">${htmlEscape(selectedSlip.bonusReason || '')}</div>` : ''}
                        ${compensation ? `<div class="fin-row"><span class="fin-name">Manual compensation</span><span class="fin-dots"></span><span class="fin-amount">Rs ${compensation.toLocaleString()}</span></div>` : ''}
                        <div style="font-size:10px;color:#64748b;margin:0 0 8px">${htmlEscape(selectedSlip.compensationReason || '')}</div>
                        ${overtimePay ? `<div class="fin-row"><span class="fin-name">Configured overtime (${htmlEscape(selectedSlip.overtimeHours)})</span><span class="fin-dots"></span><span class="fin-amount">Rs ${overtimePay.toLocaleString()}</span></div>` : ''}
                        <div class="fin-total-line earnings-line"></div>
                        <div class="fin-row total-row"><span class="fin-name">Total</span><span class="fin-amount">Rs ${gross.toLocaleString()}</span></div>
                      </div>
                      <div>
                        <h3 class="fin-heading deductions">Deductions</h3>
                        <div class="fin-row"><span class="fin-name">EPF contribution</span><span class="fin-dots"></span><span class="fin-amount">Rs ${pf.toLocaleString()}</span></div>
                        ${configuredDeductions ? `<div class="fin-row"><span class="fin-name">Configured deductions</span><span class="fin-dots"></span><span class="fin-amount">Rs ${configuredDeductions.toLocaleString()}</span></div>` : ''}
                        ${taxDeduction ? `<div class="fin-row"><span class="fin-name">Tax</span><span class="fin-dots"></span><span class="fin-amount">Rs ${taxDeduction.toLocaleString()}</span></div>` : ''}
                        <div class="fin-row"><span class="fin-name">Absence</span><span class="fin-dots"></span><span class="fin-amount">Rs ${absence.toLocaleString()}</span></div>
                        <div class="fin-row"><span class="fin-name">Half-days</span><span class="fin-dots"></span><span class="fin-amount">Rs ${halfDay.toLocaleString()}</span></div>
                        <div class="fin-row"><span class="fin-name">Late deductions</span><span class="fin-dots"></span><span class="fin-amount">Rs ${late.toLocaleString()}</span></div>
                        ${unpaidLeave ? `<div class="fin-row"><span class="fin-name">Unpaid leave (${selectedSlip.unpaidLeaveDays} days)</span><span class="fin-dots"></span><span class="fin-amount">Rs ${unpaidLeave.toLocaleString()}</span></div>` : ''}
                        ${notJoined ? `<div class="fin-row"><span class="fin-name">Before joining date</span><span class="fin-dots"></span><span class="fin-amount">Rs ${notJoined.toLocaleString()}</span></div>` : ''}
                        ${selectedSlip.attendanceSnapshotAvailable && attendanceAdjustment !== 0 ? `<div class="fin-row"><span class="fin-name">Attendance adjustment</span><span class="fin-dots"></span><span class="fin-amount">Rs ${attendanceAdjustment.toLocaleString()}</span></div>` : ''}
                        ${selectedSlip.adjustmentReason ? `<div style="font-size:10px;color:#64748b;margin:0 0 8px">Adjustment reason: ${htmlEscape(selectedSlip.adjustmentReason)}</div>` : ''}
                        ${loanLines.length ? loanLines.map(l => `<div class="fin-row"><span class="fin-name">Loan installment (${htmlEscape(l.reason)})</span><span class="fin-dots"></span><span class="fin-amount">Rs ${Number(l.amount).toLocaleString()}</span></div><div style="font-size:10px;color:#64748b;margin:-4px 0 8px">Rs ${Number(l.remaining).toLocaleString()} remaining of Rs ${Number(l.total).toLocaleString()}</div>`).join('') : loanDed ? `<div class="fin-row"><span class="fin-name">Loan installment</span><span class="fin-dots"></span><span class="fin-amount">Rs ${loanDed.toLocaleString()}</span></div>` : ''}
                        <div class="fin-total-line deductions-line"></div>
                        <div class="fin-row total-row"><span class="fin-name">Total</span><span class="fin-amount">Rs ${totalDed.toLocaleString()}</span></div>
                      </div>
                    </div>
                    <h3 style="font-size:13px;margin:14px 0 6px">Attendance day-by-day details</h3>
                    ${selectedSlip.attendanceSnapshotAvailable
                      ? `<table style="width:100%;border-collapse:collapse;font-size:9px"><thead><tr><th style="text-align:left">Date</th><th>Status</th><th style="text-align:left">Reason</th><th>Deduction</th></tr></thead><tbody>${attendanceRowsHtml}</tbody></table>`
                      : '<p>Attendance details were not saved with this older processed payslip.</p>'}
                    <div class="left-footer">
                      Generated automatically by Funtash HRM for ${compInfo.name}. No signature required.
                    </div>
                  </div>
                  <div class="card-right">
                    <div>
                      <div class="avatar-circle" style="overflow:hidden">${myPhoto ? `<img src="${window.location.origin + myPhoto}" alt="" style="width:100%;height:100%;object-fit:cover">` : initials}</div>
                      <h2 class="sidebar-emp-name">${htmlEscape(session.name)}</h2>
                      <p class="sidebar-emp-role">${htmlEscape(designation)}</p>
                      <div class="paid-badge"${selectedSlip.status === 'Draft' ? ' style="background:#0a0a0a"' : ''}>${selectedSlip.status === 'Draft' ? 'Draft: not final' : 'Processed'}</div>
                    </div>
                    <div class="sidebar-bottom">
                      <span class="net-lbl">Net pay</span>
                      <div class="net-amount">Rs ${net.toLocaleString()}</div>
                      <p class="words-txt">${words}</p>
                      <div class="barcode-container">
                        ${barcodeSvg}
                        <div class="barcode-lbl">${htmlEscape(myCode || session.name)} · ${htmlEscape(selectedSlip.month.toUpperCase())}</div>
                      </div>
                    </div>
                  </div>
                </div>
              </body>
            </html>
          `;

          const fileName = `Payslip_${myCode || session.name.replace(/\s+/g, '_')}_${selectedSlip.month.replace(/\s+/g, '_')}`;

          const printNow = () => {
          // 1. Try hidden iframe printing (Zero popup blocker, seamless native print)
          try {
            let printFrame = document.getElementById('hrm-payslip-emp-print-frame') as HTMLIFrameElement;
            if (printFrame && printFrame.parentNode) {
              printFrame.parentNode.removeChild(printFrame);
            }
            printFrame = document.createElement('iframe');
            printFrame.id = 'hrm-payslip-emp-print-frame';
            printFrame.style.position = 'fixed';
            printFrame.style.right = '0';
            printFrame.style.bottom = '0';
            printFrame.style.width = '0';
            printFrame.style.height = '0';
            printFrame.style.border = '0';
            document.body.appendChild(printFrame);

            const frameDoc = printFrame.contentWindow?.document || printFrame.contentDocument;
            if (frameDoc) {
              frameDoc.open();
              frameDoc.write(printHtml);
              frameDoc.close();
              setTimeout(() => {
                try {
                  printFrame.contentWindow?.focus();
                  printFrame.contentWindow?.print();
                } catch (e) {
                  console.warn('Iframe print error:', e);
                }
              }, 350);
              return;
            }
          } catch (iframeErr) {
            console.warn('Iframe print error, falling back to popup window:', iframeErr);
          }

          // 2. Fallback to popup window
          try {
            const printWindow = window.open('', '_blank', 'width=1050,height=800');
            if (printWindow) {
              printWindow.document.open();
              printWindow.document.write(printHtml);
              printWindow.document.close();
              setTimeout(() => {
                try {
                  printWindow.focus();
                  printWindow.print();
                } catch { /* ignore */ }
              }, 400);
            } else {
              flash('Please allow popups to print/download the salary slip.');
            }
          } catch {
            flash('Failed to trigger print dialog. Please try again.');
          }
          };

          if (mode === 'print') {
            printNow();
            return;
          }

          flash('Preparing your payslip PDF…');
          downloadHtmlAsPdf({ html: printHtml, selector: '.luxury-card', renderWidth: 1000, fileName })
            .then(() => flash('Payslip downloaded as PDF.'))
            .catch(err => {
              console.warn('Direct PDF download failed, falling back to print:', err);
              flash('Could not create the PDF directly. Opening Print instead: choose "Save as PDF".');
              printNow();
            });
        };

        const logoSrc = companyLogoSrc(compInfo);

        return (
          <div
            className="modal-backdrop"
            style={{ padding: '20px', overflowY: 'auto' }}
            onMouseDown={e => {
              if (e.currentTarget === e.target) setSelectedSlip(null);
            }}
          >
            <div style={{ maxWidth: '940px', width: '100%', margin: 'auto' }}>
              <div
                style={{
                  background: '#ffffff',
                  borderRadius: '16px',
                  overflow: 'hidden',
                  boxShadow: '0 25px 60px rgba(0, 0, 0, 0.25)',
                  display: 'flex',
                  border: '1px solid #e5e7eb',
                }}
              >
                {/* Left Card (Invoice & Details) */}
                <div
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: '#ffffff',
                    padding: '32px 34px 24px 34px',
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <img
                        src={logoSrc}
                        alt={compInfo.name}
                        style={{ height: '38px', maxWidth: '160px', objectFit: 'contain' }}
                      />
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{ fontSize: '11px', color: '#6b7280', display: 'block', marginBottom: '2px' }}>
                        Payslip
                      </span>
                      <h1
                        style={{
                          fontFamily: 'Georgia, serif',
                          fontSize: '26px',
                          fontWeight: 700,
                          color: '#0a0a0a',
                          margin: 0,
                          letterSpacing: '-0.01em',
                        }}
                      >
                        {selectedSlip.month}
                      </h1>
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid #e5e7eb', margin: '20px 0 16px' }} />

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 24px' }}>
                    <div>
                      <span style={{ fontSize: '10.5px', color: '#6b7280', display: 'block', marginBottom: '2px' }}>Employee</span>
                      <strong style={{ fontSize: '13.5px', fontWeight: 700, color: '#0a0a0a' }}>{session.name}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: '10.5px', color: '#6b7280', display: 'block', marginBottom: '2px' }}>Role</span>
                      <strong style={{ fontSize: '13.5px', fontWeight: 700, color: '#0a0a0a' }}>{designation || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: '10.5px', color: '#6b7280', display: 'block', marginBottom: '2px' }}>Employee ID</span>
                      <strong style={{ fontSize: '13px', fontWeight: 700, color: '#0a0a0a' }}>{myCode || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: '10.5px', color: '#6b7280', display: 'block', marginBottom: '2px' }}>Joined</span>
                      <strong style={{ fontSize: '13px', fontWeight: 700, color: '#0a0a0a' }}>{joined || '—'}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: '10.5px', color: '#6b7280', display: 'block', marginBottom: '2px' }}>Pay period</span>
                      <strong style={{ fontSize: '13px', fontWeight: 700, color: '#0a0a0a' }}>{selectedSlip.month}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: '10.5px', color: '#6b7280', display: 'block', marginBottom: '2px' }}>Attendance</span>
                      <strong style={{ fontSize: '13px', fontWeight: 700, color: '#0a0a0a' }}>{selectedSlip.attendanceSummary}</strong>
                    </div>
                  </div>

                  <div style={{ borderTop: '1px solid #e5e7eb', margin: '18px 0 20px' }} />

                  <div style={{ display: 'grid', gridTemplateColumns: '1.05fr 1fr', gap: '30px' }}>
                    <div>
                      <h3 style={{ fontFamily: 'Georgia, serif', fontSize: '15px', fontWeight: 700, color: '#15803d', margin: '0 0 12px' }}>Earnings</h3>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>Basic</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {basic.toLocaleString()}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>House rent allowance</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {accommodation.toLocaleString()}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>Manual compensation</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {bonus.toLocaleString()}</span>
                      </div>
                      {selectedSlip.compensationReason && <div style={{ fontSize: '10px', color: '#64748b', marginBottom: '8px' }}>{selectedSlip.compensationReason}</div>}
                      <div style={{ borderTop: '2px solid #0a0a0a', margin: '12px 0 8px' }} />
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: '#0a0a0a' }}>
                        <span>Total</span><span>Rs {gross.toLocaleString()}</span>
                      </div>
                    </div>

                    <div>
                      <h3 style={{ fontFamily: 'Georgia, serif', fontSize: '15px', fontWeight: 700, color: '#0a0a0a', margin: '0 0 12px' }}>Deductions</h3>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>EPF contribution</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {pf.toLocaleString()}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>Late deductions</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {late.toLocaleString()}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>Absence</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {absence.toLocaleString()}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>Half-days</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {halfDay.toLocaleString()}</span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>Unpaid leave</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {unpaidLeave.toLocaleString()}</span>
                      </div>
                        {selectedSlip.attendanceSnapshotAvailable && attendanceAdjustment !== 0 && <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', marginBottom: '8px', color: '#374151' }}>
                        <span>Attendance adjustment</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                        <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {attendanceAdjustment.toLocaleString()}</span>
                      </div>}
                      {selectedSlip.adjustmentReason && <div style={{ fontSize: '10px', color: '#64748b', marginBottom: '8px' }}>Adjustment reason: {selectedSlip.adjustmentReason}</div>}
                      {loanDed > 0 && (loanLines.length ? loanLines : [{ reason: '', amount: loanDed, total: 0, remaining: 0 }]).map((l, i) => (
                        <div key={i} style={{ marginBottom: '8px' }}>
                          <div style={{ display: 'flex', alignItems: 'baseline', fontSize: '12px', color: '#374151' }}>
                            <span>Loan installment{l.reason ? ` (${l.reason})` : ''}</span><span style={{ flex: 1, borderBottom: '1px dotted #cbd5e1', margin: '0 8px', height: '1px' }} />
                            <span style={{ fontWeight: 700, color: '#0a0a0a' }}>Rs {Number(l.amount).toLocaleString()}</span>
                          </div>
                          {l.total > 0 && <div style={{ fontSize: '10px', color: '#64748b' }}>Rs {Number(l.remaining).toLocaleString()} remaining of Rs {Number(l.total).toLocaleString()}</div>}
                        </div>
                      ))}
                      <div style={{ borderTop: '2px solid #0a0a0a', margin: '12px 0 8px' }} />
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', fontWeight: 800, color: '#0a0a0a' }}>
                        <span>Total</span><span>Rs {totalDed.toLocaleString()}</span>
                      </div>
                    </div>
                  </div>

                  <div style={{ marginTop: '18px' }}>
                    <h3 style={{ fontSize: '13px', margin: '0 0 8px', color: '#0a0a0a' }}>Attendance day-by-day details</h3>
                    {selectedSlip.attendanceSnapshotAvailable ? (
                      <div style={{ maxHeight: '180px', overflowY: 'auto' }}>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10px' }}>
                          <thead><tr><th style={{ textAlign: 'left' }}>Date</th><th>Status</th><th style={{ textAlign: 'left' }}>Reason</th><th>Deduction</th></tr></thead>
                          <tbody>{selectedSlip.attendanceDetails.map((day, index) => (
                            <tr key={`${day.date}-${index}`} style={{ borderTop: '1px solid #e2e8f0' }}>
                              <td style={{ padding: '4px' }}>{day.date}</td>
                              <td style={{ padding: '4px' }}>{day.status}</td>
                              <td style={{ padding: '4px' }}>{day.deductionReason}</td>
                              <td style={{ padding: '4px', textAlign: 'right' }}>Rs {Number(day.deductionAmount).toLocaleString()}</td>
                            </tr>
                          ))}</tbody>
                        </table>
                      </div>
                    ) : <p style={{ fontSize: '11px', color: '#64748b' }}>Attendance details were not saved with this older processed payslip.</p>}
                  </div>

                  <div style={{ marginTop: 'auto', paddingTop: '24px', fontSize: '10px', color: '#6b7280', borderTop: '1px solid #e5e7eb' }}>
                    Generated automatically by Funtash HRM for {compInfo.name}. No signature required.
                  </div>
                </div>

                {/* Right Deep Navy Sidebar */}
                <div
                  style={{
                    width: '255px',
                    flexShrink: 0,
                    background: '#0a0a0a',
                    color: '#ffffff',
                    padding: '32px 24px 24px 24px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    borderLeft: '1px solid #000000',
                  }}
                >
                  <div>
                    <div
                      style={{
                        width: '46px',
                        height: '46px',
                        borderRadius: '50%',
                        background: '#111111',
                        border: '1px solid #1f2937',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '13.5px',
                        fontWeight: 700,
                        color: '#d1d5db',
                        marginBottom: '14px',
                      }}
                    >
                      {initials}
                    </div>
                    <h2 style={{ fontSize: '16.5px', fontWeight: 700, color: '#ffffff', margin: '0 0 4px', lineHeight: 1.25 }}>
                      {session.name}
                    </h2>
                    <p style={{ fontSize: '11px', color: '#9ca3af', margin: '0 0 12px' }}>
                      {designation || '—'}
                    </p>
                    <span
                      style={{
                        display: 'inline-block',
                        background: selectedSlip.status === 'Draft' ? '#0a0a0a' : '#16a34a',
                        color: '#ffffff',
                        padding: '4px 10px',
                        borderRadius: '6px',
                        fontSize: '10.5px',
                        fontWeight: 700,
                        letterSpacing: '0.02em',
                      }}
                    >
                      {selectedSlip.status === 'Draft' ? 'Draft: not final' : 'Processed'}
                    </span>
                  </div>

                  <div style={{ marginTop: '30px' }}>
                    <span style={{ fontSize: '11px', color: '#9ca3af', display: 'block', marginBottom: '3px' }}>Net pay</span>
                    <div
                      style={{
                        fontFamily: 'Georgia, serif',
                        fontSize: '29px',
                        fontWeight: 700,
                        color: '#ffffff',
                        lineHeight: 1.1,
                        marginBottom: '8px',
                        letterSpacing: '-0.01em',
                      }}
                    >
                      Rs {net.toLocaleString()}
                    </div>
                    <p style={{ fontSize: '10px', color: '#6b7280', lineHeight: 1.35, margin: '0 0 22px' }}>{words}</p>
                    <div>
                      <div dangerouslySetInnerHTML={{ __html: barcodeSvg }} />
                      <div
                        style={{
                          fontSize: '8.5px',
                          fontWeight: 600,
                          color: '#6b7280',
                          letterSpacing: '0.16em',
                          textTransform: 'uppercase',
                          marginTop: '6px',
                          textAlign: 'center',
                        }}
                      >
                        {myCode || session.name} · {selectedSlip.month.toUpperCase()}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Toolbar */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '8px',
                  marginTop: '14px',
                  background: 'rgba(15, 23, 42, 0.75)',
                  backdropFilter: 'blur(8px)',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                }}
              >
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ background: '#334155', color: '#ffffff', border: '0', padding: '7px 14px' }}
                  onClick={() => setSelectedSlip(null)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  style={{
                    background: '#16a34a',
                    color: '#ffffff',
                    border: '0',
                    padding: '7px 18px',
                    fontWeight: 700,
                    boxShadow: '0 4px 14px rgba(22, 163, 74, 0.3)',
                  }}
                  onClick={() => handleDownloadPDF('download')}
                >
                  Download PDF
                </button>
                <button
                  type="button"
                  className="secondary-btn"
                  style={{ padding: '7px 14px' }}
                  onClick={() => handleDownloadPDF('print')}
                >
                  Print
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
}


