'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnnouncementItem,
  DesignationItem,
  managementNav,
  Modal,
  primaryNav,
  seedEmployees,
  registerCompanies,
} from '@/app/types/hrm';
import { NavButton, NotificationItem, NotificationPanel } from '@/app/components/common/UI';
import { BrandMark } from '@/app/components/common/BrandMark';
import { Overview } from '@/app/components/overview/Overview';
import { Employees } from '@/app/components/employees/Employees';
import { Attendance, BiometricDevices } from '@/app/components/attendance/Attendance';
import { Payroll } from '@/app/components/payroll/Payroll';
import { Leave } from '@/app/components/leave/Leave';
import { Performance } from '@/app/components/performance/Performance';
import { Announcements } from '@/app/components/announcements/Announcements';
import { Companies } from '@/app/components/companies/Companies';
import { Designations } from '@/app/components/designations/Designations';
import { Holidays } from '@/app/components/holidays/Holidays';
import { ModalDialog } from '@/app/components/modals/ModalDialog';
import { Login, UserSession } from '@/app/components/auth/Login';
import { EmployeePortal } from '@/app/components/employee/EmployeePortal';
import { VideoMeetings } from '@/app/components/meetings/VideoMeetings';
import { FEATURES } from '@/app/lib/features';
import { UsersAccess } from '@/app/components/companies/UsersAccess';
import { ActivityLog } from '@/app/components/companies/ActivityLog';
import { SuperAdminOverview } from '@/app/components/super-admin/SuperAdminOverview';
import { PlansManager } from '@/app/components/super-admin/PlansManager';
import { SubscriptionsBilling } from '@/app/components/super-admin/SubscriptionsBilling';
import { Inventory } from '@/app/components/inventory/Inventory';
import { DeviceFilter, useDeviceFilter } from '@/app/components/common/DeviceFilter';
import { sessionFromAuth, roleLabel, type AuthPayload } from '@/app/lib/auth/session-client';
import { SidebarAvatar } from '@/app/components/layout/SidebarAvatar';
import { AdminProfileModal } from '@/app/components/layout/AdminProfileModal';
import { SupportModal } from '@/app/components/layout/SupportModal';

// Pages where the top-bar device filter is active. Other pages (no device data) show it greyed out.
const DEVICE_FILTER_PAGES = ['Overview', 'Employees', 'Attendance', 'Payroll', 'Biometric Devices'];

type CompanyLite = { id?: number; name: string; logoUrl?: string | null; isPrimary?: boolean; address?: string | null };

export default function Home() {
  const [session, setSession] = useState<UserSession | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [active, setActive] = useState('Overview');
  // Keep the open page across reloads/saves (stored in the URL hash, e.g. #Employees).
  useEffect(() => {
    try {
      const saved = decodeURIComponent(window.location.hash.slice(1));
      if (saved) setActive(saved);
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try {
      const hash = '#' + encodeURIComponent(active);
      if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
    } catch { /* ignore */ }
  }, [active]);
  const [modal, setModal] = useState<Modal>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [adminProfileDropdownOpen, setAdminProfileDropdownOpen] = useState(false);
  const [adminProfileModalOpen, setAdminProfileModalOpen] = useState(false);
  const [adminProfileTab, setAdminProfileTab] = useState<'profile' | 'settings'>('profile');
  const [supportModalOpen, setSupportModalOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [employees, setEmployees] = useState(seedEmployees);
  const [designations, setDesignations] = useState<DesignationItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);

  const [selectedCompany, setSelectedCompany] = useState<string>('All Companies');
  const { deviceId, setDeviceId } = useDeviceFilter();

  const isSuper = session
    ? session.accessRole ? session.accessRole === 'super_admin' : session.company === 'All Companies'
    : false;

  const [superMode, setSuperModeState] = useState<'portal' | 'hr'>(() => {
    try { return localStorage.getItem('hrm_super_mode') === 'hr' ? 'hr' : 'portal'; } catch { return 'portal'; }
  });
  const setSuperMode = (m: 'portal' | 'hr') => {
    setSuperModeState(m);
    try { localStorage.setItem('hrm_super_mode', m); } catch { /* ignore */ }
    setActive(m === 'portal' ? 'Platform Overview' : 'Overview');
  };
  const SUPER_PORTAL_PAGES = ['Platform Overview', 'Companies & Billing', 'Subscription Plans', 'Users & Access', 'Activity Log'];
  useEffect(() => {
    if (isSuper && superMode === 'portal' && !SUPER_PORTAL_PAGES.includes(active)) {
      setActive('Platform Overview');
    }
  }, [isSuper, superMode, active]);

  // Re-sync plan permissions & subscription status when tab regains focus so Super Admin plan edits reflect immediately.
  useEffect(() => {
    if (!session || isSuper) return;
    const syncAccess = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      fetch('/api/auth/me', { cache: 'no-store' })
        .then(r => (r.ok ? (r.json() as Promise<AuthPayload>) : null))
        .then(d => {
          if (d?.user) setSession(sessionFromAuth(d));
        })
        .catch(() => {});
    };
    window.addEventListener('focus', syncAccess);
    document.addEventListener('visibilitychange', syncAccess);
    return () => {
      window.removeEventListener('focus', syncAccess);
      document.removeEventListener('visibilitychange', syncAccess);
    };
  }, [session?.userId, isSuper]);

  // Employee logins with a role (Users & Access → Roles) can switch between their portal and the admin panel.
  const [panelMode, setPanelModeState] = useState<'portal' | 'admin'>(() => {
    try { return localStorage.getItem('hrm_panel') === 'admin' ? 'admin' : 'portal'; } catch { return 'portal'; }
  });
  const setPanelMode = (m: 'portal' | 'admin') => {
    setPanelModeState(m);
    try { localStorage.setItem('hrm_panel', m); } catch { /* ignore */ }
    setActive('Overview');
  };
  // Pages are confirmed by the server (/api/auth/me) before any admin menu item or page is shown.
  const [accessReady, setAccessReady] = useState(false);
  const roleUser = session?.role === 'employee' && (session.pages?.length ?? 0) > 0;
  const inAdminPanel = Boolean(session && (session.role === 'admin' || (roleUser && panelMode === 'admin')));
  const canManageLogins = isSuper || (accessReady && session?.role === 'admin' && session?.subscription?.planCode === 'business');
  const allowCustomRoles = isSuper || (accessReady && Boolean(session?.subscription?.allowedPages?.includes('Users & Access')));
  // Which pages this login may open (super admin: all). Undefined = not loaded yet (server still enforces).
  const pageAllowed = (item: string) => {
    if (isSuper) return true;
    if (!accessReady) return false;
    if (item === 'Users & Access' && canManageLogins) return true;
    if (item === 'Video Meetings') return session?.role === 'admin' && !roleUser; // never for role users
    return session?.pages ? session.pages.includes(item) : false;
  };
  const inAdminPanelRef = useRef(inAdminPanel);
  inAdminPanelRef.current = inAdminPanel;

  // Load company names + logos once logged in (company admins only get their own company).
  const [companyList, setCompanyList] = useState<CompanyLite[]>([]);
  useEffect(() => {
    if (!session) return;
    fetch('/api/companies', { cache: 'no-store' })
      .then(res => (res.ok ? (res.json() as Promise<{ companies?: any[] }>) : { companies: [] }))
      .then(data => {
        if (Array.isArray(data.companies)) {
          registerCompanies(data.companies);
          setCompanyList(data.companies);
        }
      })
      .catch(() => {});
  }, [session?.email, session?.company]);

  // Starter-plan admin banner: check whether office attendance location is configured.
  const [officeLocationMissing, setOfficeLocationMissing] = useState(false);
  useEffect(() => {
    const checkOfficeLocation = () => {
      if (
        !inAdminPanel ||
        !session ||
        session.subscription?.planCode !== 'starter' ||
        session.role !== 'admin'
      ) {
        setOfficeLocationMissing(false);
        return;
      }
      fetch('/api/companies/office-location', { cache: 'no-store' })
        .then(res => (res.ok ? (res.json() as Promise<{ location?: unknown | null }>) : null))
        .then(data => {
          if (data) setOfficeLocationMissing(!data.location);
        })
        .catch(() => {});
    };
    checkOfficeLocation();
    window.addEventListener('hrm-office-location-updated', checkOfficeLocation);
    return () => window.removeEventListener('hrm-office-location-updated', checkOfficeLocation);
  }, [inAdminPanel, session?.email, session?.company, session?.role, session?.subscription?.planCode, active]);

  // The signed-in admin's own company record (null for super admins).
  const myCompany = useMemo(
    () => (isSuper ? undefined : companyList.find(c => c.name === session?.company)),
    [companyList, session?.company, isSuper],
  );

  // Sidebar brand: the selected company, else the user's own company, else the primary company.
  const brandCompany = useMemo(() => {
    const byName = (n?: string) => companyList.find(c => c.name === n);
    return (selectedCompany && selectedCompany !== 'All Companies' ? byName(selectedCompany) : undefined)
      || byName(session?.company)
      || companyList.find(c => c.isPrimary)
      || companyList[0];
  }, [companyList, selectedCompany, session?.company]);

  useEffect(() => {
    fetch('/api/designations', { cache: 'no-store' })
      .then(res => res.json() as Promise<{ designations?: DesignationItem[] }>)
      .then(data => {
        if (Array.isArray(data.designations)) setDesignations(data.designations);
      })
      .catch(() => {});
  }, []);

  // Company admins are locked to their own company; super admins see all companies.
  useEffect(() => {
    if (!session) return;
    const own = session.company && !['All Companies', 'Unassigned'].includes(session.company) ? session.company : '';
    setSelectedCompany(!isSuper && own ? own : 'All Companies');
  }, [session?.company, isSuper]);

  const [liveLeaves, setLiveLeaves] = useState<any[]>([]);
  const [livePopupAlert, setLivePopupAlert] = useState<{ id: number; employeeName: string; startsOn: string; endsOn: string; reason: string } | null>(null);
  const prevPendingLeaveIdsRef = useRef<Set<number>>(new Set());
  const initialLeaveFetchDoneRef = useRef(false);
  const [clearedNotifications, setClearedNotifications] = useState<Set<string | number>>(new Set());

  // Real-time polling for live leave requests
  const fetchLiveLeaves = async () => {
    try {
      const res = await fetch('/api/leaves', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { leaves?: any[] };
      if (data && Array.isArray(data.leaves)) {
        setLiveLeaves(data.leaves);

        const currentPending = data.leaves.filter((l: any) => l.status === 'pending');
        const currentPendingIds = new Set(currentPending.map((l: any) => l.id));

        if (initialLeaveFetchDoneRef.current) {
          const newLeaves = currentPending.filter((l: any) => !prevPendingLeaveIdsRef.current.has(l.id));
          if (newLeaves.length > 0) {
            const newest = newLeaves[0];
            setLivePopupAlert({
              id: newest.id,
              employeeName: newest.employeeName || `Staff #${newest.employeeId}`,
              startsOn: newest.startsOn,
              endsOn: newest.endsOn,
              reason: newest.reason || 'Pending approval',
            });
            setTimeout(() => {
              setLivePopupAlert(null);
            }, 9000);
          }
        } else {
          initialLeaveFetchDoneRef.current = true;
        }

        prevPendingLeaveIdsRef.current = currentPendingIds;
      }
    } catch {
      // ignore
    }
  };

  const [dbNotifications, setDbNotifications] = useState<{ id: number; kind: string; title: string; body: string; actionPath: string | null; scheduledFor: number }[]>([]);
  const loadDbNotifications = useCallback(() => {
    fetch('/api/notifications', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ notifications?: any[] }>) : { notifications: [] }))
      .then(d => setDbNotifications(Array.isArray(d?.notifications) ? d.notifications : []))
      .catch(() => {});
  }, []);
  const markNotificationsRead = async (ids: number[]) => {
    if (!ids.length) return;
    setDbNotifications(prev => prev.filter(n => !ids.includes(n.id)));
    await fetch('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    }).catch(() => {});
  };

  useEffect(() => {
    if (!session?.userId) return;
    fetchLiveLeaves();
    loadDbNotifications();
    const interval = setInterval(() => {
      fetchLiveLeaves();
      loadDbNotifications();
    }, 60000);
    return () => clearInterval(interval);
  }, [session?.userId, loadDbNotifications]);

  const pendingLeaves = useMemo(
    () => liveLeaves.filter((l: any) => l.status === 'pending'),
    [liveLeaves]
  );

  const liveNotifications: NotificationItem[] = useMemo(() => {
    const list: NotificationItem[] = [];

    pendingLeaves.forEach((l: any) => {
      const id = `leave-${l.id}`;
      if (!clearedNotifications.has(id)) {
        list.push({
          id,
          icon: '◇',
          color: 'red',
          title: `Leave Request: ${l.employeeName || 'Staff #' + l.employeeId}`,
          desc: `${l.leaveType || 'Paid Leave'} (${l.startsOn}${l.endsOn && l.endsOn !== l.startsOn ? ' — ' + l.endsOn : ''}) • ${l.reason || 'Pending Admin review'}`,
          meta: 'Pending',
          onClick: () => setActive('Leave'),
        });
      }
    });

    announcements.slice(0, 3).forEach((a: any) => {
      const id = `ann-${a.id || a.dbId}`;
      if (!clearedNotifications.has(id)) {
        list.push({
          id,
          icon: '◫',
          color: 'blue',
          title: a.title,
          desc: a.body ? a.body.slice(0, 65) + '...' : 'Company Announcement',
          meta: a.publishedAt || 'Recent',
          onClick: () => setActive('Announcements'),
        });
      }
    });

    dbNotifications.forEach(n => {
      const id = `db-notif-${n.id}`;
      if (!clearedNotifications.has(id)) {
        list.push({
          id,
          icon: n.kind === 'document_uploaded' ? '🗂' : '•',
          color: n.kind === 'document_uploaded' ? 'violet' : 'blue',
          title: n.title,
          desc: n.body,
          meta: new Date(n.scheduledFor).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          onClick: () => {
            void markNotificationsRead([n.id]);
            if (n.kind === 'loan_requested' || (n.actionPath && /Payroll/i.test(n.actionPath))) setActive('Payroll');
            else if (n.kind === 'document_uploaded' || (n.actionPath && /Employees/i.test(n.actionPath))) setActive('Employees');
          },
        });
      }
    });

    return list;
  }, [pendingLeaves, announcements, clearedNotifications, dbNotifications]);

  // Restore persistent session on initial mount
  useEffect(() => {
    try {
      const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
      const meetingParam = FEATURES.videoMeetings ? params?.get('meeting') : null;

      const saved = localStorage.getItem('hrm_session');
      if (saved) {
        const parsed = JSON.parse(saved);
        setSession(parsed);
        if (meetingParam) {
          setActive('Video Meetings');
        }
      } else if (meetingParam) {
        const guestSession: UserSession = {
          role: 'employee',
          id: 999,
          name: 'Guest Participant',
          code: 'GUEST',
          email: 'guest@funtashtech.com',
          designation: 'Meeting Participant',
          department: 'Connected Call',
          company: 'Funtash Technologies',
        };
        setSession(guestSession);
        try {
          localStorage.setItem('hrm_session', JSON.stringify(guestSession));
        } catch {}
      }
    } catch {
      // ignore
    } finally {
      setCheckingAuth(false);
    }
  }, []);

  // Fetch announcements (only real ones, scoped to the logged-in user's company) once logged in
  useEffect(() => {
    if (!session) {
      setAnnouncements([]);
      return;
    }
    fetch('/api/announcements', { cache: 'no-store' })
      .then(res => (res.ok ? (res.json() as Promise<{ announcements?: any[] }>) : { announcements: [] }))
      .then(data => {
        setAnnouncements(Array.isArray(data?.announcements) ? data.announcements : []);
      })
      .catch(() => {});
  }, [session?.email]);

  // Session watchdog:
  //  - any /api call answering 401 logs out immediately
  //  - every 5 minutes, on tab focus and after editing your own login: reload name/company/role from the server
  const sessionKey = session?.email ?? '';
  useEffect(() => {
    if (!sessionKey) return;
    let done = false;
    const expire = () => {
      if (done) return;
      done = true;
      try { localStorage.removeItem('hrm_session'); } catch { /* ignore */ }
      setSession(null);
      setAccessReady(false);
      setActive('Overview');
      setToast('Your session has expired. Please log in again.');
      window.setTimeout(() => setToast(''), 4000);
    };

    const original = window.fetch;
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      // Tell the server this call comes from the admin panel (role users get their pages' rights only then).
      if (inAdminPanelRef.current && url.includes('/api/')) {
        const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
        headers.set('x-hrm-mode', 'admin');
        init = { ...init, headers };
      }
      const res = await original(input, init);
      if (res.status === 401 && url.includes('/api/') && !url.includes('/api/auth/login')) expire();
      return res;
    };

    const check = () => {
      original('/api/auth/me', { cache: 'no-store', credentials: 'same-origin' })
        .then(async r => {
          if (r.status === 401) return expire();
          if (!r.ok) return setAccessReady(true); // server busy: fall back to the last known pages
          setAccessReady(true);
          const data = (await r.json()) as AuthPayload;
          if (!data?.user) return;
          const next = sessionFromAuth(data);
          setSession(prev => {
            if (prev && JSON.stringify(prev) === JSON.stringify(next)) return prev;
            try { localStorage.setItem('hrm_session', JSON.stringify(next)); } catch { /* ignore */ }
            return next;
          });
        })
        .catch(() => setAccessReady(true)); // offline: last known pages, try again later
    };
    check();
    const timer = window.setInterval(check, 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('hrm:refresh-session', check);
    return () => {
      window.fetch = original;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('hrm:refresh-session', check);
    };
  }, [sessionKey]);

  // If the open page is not allowed (role changed, old link), go to the first allowed one.
  useEffect(() => {
    if (!session || !inAdminPanel || pageAllowed(active)) return;
    const first = [...primaryNav, ...managementNav].map(([n]) => n).find(pageAllowed);
    if (first) setActive(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.pages?.join(','), inAdminPanel, active, isSuper, accessReady]);

  const handleLogin = (user: UserSession) => {
    try {
      localStorage.setItem('hrm_session', JSON.stringify(user));
    } catch {
      // ignore
    }
    setSession(user);
    setAccessReady(Array.isArray(user.pages) || user.accessRole === 'super_admin');
    flash(`Signed in successfully as ${user.name}`);
  };

  const handleLogout = () => {
    try {
      localStorage.removeItem('hrm_session');
    } catch {
      // ignore
    }
    setSession(null);
    setAccessReady(false);
    setActive('Overview');
    setAdminProfileDropdownOpen(false);
    try { localStorage.removeItem('hrm_panel'); } catch { /* ignore */ }
    setPanelModeState('portal');
  };

  const navigate = (item: string) => {
    setActive(item);
    setMobileOpen(false);
    setNotificationsOpen(false);
    if (item === 'Payroll') {
      window.dispatchEvent(new Event('hrm:payroll-main'));
    }
  };

  const flash = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2800);
  }, []);

  // If loading session, render minimal clean loading container
  if (checkingAuth) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#090d16',
          color: '#38bdf8',
          fontSize: '14px',
          fontWeight: 700,
        }}
      >
        Loading HRM…
      </div>
    );
  }

  // If unauthenticated, render the Login Screen
  if (!session) {
    return <Login onLogin={handleLogin} />;
  }

  // Block expired / suspended companies (for both admins and employees) while preserving all DB records.
  if (!isSuper && session?.subscription?.isBlocked) {
    return (
      <main style={{ minHeight: '100vh', background: '#f8fafc', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="panel" style={{ maxWidth: 520, width: '100%', padding: 32, textAlign: 'center' }}>
          <h2 style={{ margin: '0 0 8px', color: '#b91c1c' }}>Subscription Access Paused</h2>
          <p style={{ margin: '0 0 10px', color: '#475569', fontSize: 13.5, lineHeight: 1.55 }}>
            {session.subscription.blockReason || 'Your company subscription is inactive. Please contact your Super Admin.'}
          </p>
          <p style={{ margin: '0 0 18px', color: '#64748b', fontSize: 12 }}>
            All your company and employee data is safely preserved and will be restored immediately upon renewal.
          </p>
          <button type="button" className="secondary-btn" onClick={handleLogout}>Sign Out</button>
        </div>
      </main>
    );
  }

  // If logged in as an Employee, render dedicated Employee Self-Service Portal
  if (session.role === 'employee' && !inAdminPanel) {
    return (
      <main style={{ minHeight: '100vh', background: '#f8fafc' }}>
        <EmployeePortal session={session} flash={flash} onLogout={handleLogout}
          onOpenAdmin={roleUser ? () => setPanelMode('admin') : undefined} adminRoleName={session.accessRoleName || undefined} />
        {toast && (
          <div className="toast" role="status">
            <span>✓</span>
            {toast}
          </div>
        )}
      </main>
    );
  }

  // Everything shown about the signed-in admin comes from their login (Users & Access).
  const companyLabel = isSuper ? 'All companies' : session.company || 'Unassigned';
  const designationLabel = session.designation || roleLabel(session.accessRole);
  const accessLabel = isSuper
    ? 'Super admin: all companies, full access including logins, roles and the activity log'
    : `${session.accessRoleName || 'Company admin'}: ${companyLabel} only — ${(session.pages ?? []).join(', ') || 'no pages'}`;
  const card = { padding: '10px 12px', background: '#f8fafc', borderRadius: '6px', border: '1px solid #e2e8f0' } as const;
  const cardLabel = { fontSize: '11px', color: '#64748b', display: 'block' } as const;
  const cardValue = { fontSize: '13px', fontWeight: 600, color: '#0f172a', display: 'block', wordBreak: 'break-word' as const };

  // If logged in as Admin, render full Admin Control Room Dashboard
  return (
    <main className="app-shell">
      {mobileOpen && (
        <button
          type="button"
          className="mobile-overlay"
          aria-label="Close menu"
          onClick={() => setMobileOpen(false)}
        />
      )}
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
        <BrandMark company={brandCompany?.name} logoUrl={brandCompany?.logoUrl} />

        <nav
          aria-label="Primary navigation"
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
          {isSuper && superMode === 'portal' ? (
            <>
              <p className="nav-label">Super Admin Portal</p>
              {[
                ['Platform Overview', '◈'],
                ['Companies & Billing', '◫'],
                ['Subscription Plans', '✦'],
                ['Users & Access', '⛨'],
                ['Activity Log', '◷'],
              ].map(([item, icon]) => (
                <NavButton
                  key={item}
                  item={item}
                  icon={icon}
                  active={active}
                  onClick={navigate}
                />
              ))}
              <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid rgba(255,255,255,0.1)' }}>
                <button
                  type="button"
                  onClick={() => setSuperMode('hr')}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 8,
                    border: '1px solid rgba(255,255,255,0.2)',
                    background: 'rgba(255,255,255,0.06)',
                    color: '#e2e8f0',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  Open HR Operations →
                </button>
              </div>
            </>
          ) : (
            <>
              {isSuper && (
                <div style={{ marginBottom: 12 }}>
                  <button
                    type="button"
                    onClick={() => setSuperMode('portal')}
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(96,165,250,0.4)',
                      background: 'rgba(37,99,235,0.2)',
                      color: '#dbeafe',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    ← Back to Super Admin Portal
                  </button>
                </div>
              )}
              <p className="nav-label">Workspace</p>
              {[...primaryNav.slice(0, 5), ...(FEATURES.videoMeetings ? [['Video Meetings', '📹']] : []), ...primaryNav.slice(5)].filter(([item]) => pageAllowed(item)).map(([item, icon]) => (
                <NavButton
                  key={item}
                  item={item}
                  icon={icon}
                  active={active}
                  onClick={navigate}
                  badge={item === 'Leave' && pendingLeaves.length > 0 ? String(pendingLeaves.length) : undefined}
                />
              ))}
              {[...managementNav, ['Activity Log', '◷']].some(([item]) => pageAllowed(item)) && <p className="nav-label second">Management</p>}
              {[...managementNav, ['Activity Log', '◷']].filter(([item]) => pageAllowed(item)).map(([item, icon]) => (
                <NavButton
                  key={item}
                  item={item}
                  icon={icon}
                  active={active}
                  onClick={navigate}
                />
              ))}
            </>
          )}
        </nav>
      </aside>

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
            <input aria-label="Global search" placeholder="Search employees, records, actions..." />
            <kbd>⌘ K</kbd>
          </label>

          {(isSuper || pageAllowed('Biometric Devices')) && (
            <DeviceFilter
              deviceId={deviceId}
              onChange={setDeviceId}
              selectedCompany={selectedCompany}
              disabled={!DEVICE_FILTER_PAGES.includes(active)}
            />
          )}

          <div className="top-actions" style={{ position: 'relative' }}>
            {!isSuper && (
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => setSupportModalOpen(true)}
                title="Contact Support"
                style={{ marginRight: 6 }}
              >
                ? Support
              </button>
            )}
            <button
              type="button"
              className={`icon-button notification-button ${notificationsOpen ? 'is-active' : ''}`}
              aria-label={`Notifications, ${liveNotifications.length} unread`}
              aria-expanded={notificationsOpen}
              aria-controls="notifications-panel"
              onClick={() => setNotificationsOpen(!notificationsOpen)}
            >
              <span className="bell-icon" aria-hidden="true">
                🔔
              </span>
              {liveNotifications.length > 0 && (
                <span className="notification-count" aria-label={`${liveNotifications.length} unread notifications`}>
                  {liveNotifications.length}
                </span>
              )}
            </button>

            {/* Signed-in admin (from Users & Access) */}
            <div
              className="profile"
              style={{ cursor: 'pointer', userSelect: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
              onClick={() => setAdminProfileDropdownOpen(!adminProfileDropdownOpen)}
              title={`${session.name} · ${session.email}`}
            >
              <SidebarAvatar name={session.name} logoUrl={myCompany?.logoUrl} size={36} />
              <div>
                <strong style={{ display: 'block', fontSize: '13.5px', color: '#0f172a' }}>{session.name}</strong>
                <small style={{ fontSize: '11px', color: '#64748b', display: 'block', marginTop: '1px' }}>
                  {designationLabel} · {companyLabel}
                </small>
              </div>
              <span style={{ fontSize: '11px', color: '#94a3b8', marginLeft: '2px' }}>⌄</span>
            </div>

            {/* Dropdown Menu */}
            {adminProfileDropdownOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 0,
                  marginTop: '8px',
                  width: '180px',
                  background: '#ffffff',
                  borderRadius: '8px',
                  boxShadow: '0 10px 25px rgba(0, 0, 0, 0.12)',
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
                    setAdminProfileDropdownOpen(false);
                    setAdminProfileTab('profile');
                    setAdminProfileModalOpen(true);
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
                    setAdminProfileDropdownOpen(false);
                    setAdminProfileTab('settings');
                    setAdminProfileModalOpen(true);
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
                  Account Settings
                </button>

                {roleUser && (
                  <button
                    type="button"
                    onClick={() => { setAdminProfileDropdownOpen(false); setPanelMode('portal'); }}
                    style={{ width: '100%', padding: '8px 12px', border: 'none', background: 'transparent', borderRadius: '6px', fontSize: '13px', fontWeight: 500, color: '#382665', cursor: 'pointer', textAlign: 'left' }}
                    onMouseEnter={e => (e.currentTarget.style.background = '#f3f1f8')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    Back to my portal
                  </button>
                )}

                <div style={{ height: '1px', background: '#f1f5f9', margin: '2px 0' }} />

                <button
                  type="button"
                  onClick={handleLogout}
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
              items={liveNotifications}
              onClose={() => setNotificationsOpen(false)}
              onClearAll={() => setClearedNotifications(new Set(liveNotifications.map(n => n.id)))}
            />
          )}
        </header>

        <div className="content">
          {inAdminPanel && !session?.subscription?.isBlocked && officeLocationMissing && (
            <div
              role="alert"
              style={{
                marginBottom: 16,
                padding: '12px 16px',
                borderRadius: 10,
                background: '#fffbeb',
                border: '1px solid #f59e0b',
                color: '#92400e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                Office attendance location is not set. Starter-plan employees cannot check in or out until you set the office location.
              </div>
              <button
                type="button"
                className="primary-btn"
                style={{ whiteSpace: 'nowrap' }}
                onClick={() => setActive('Companies')}
              >
                Set Office Location
              </button>
            </div>
          )}
          {!isSuper && session?.subscription?.isBlocked ? (
            <div className="panel" style={{ maxWidth: 560, margin: '48px auto', padding: 32, textAlign: 'center' }}>
              <h2 style={{ margin: '0 0 8px', color: '#b91c1c' }}>Subscription Access Paused</h2>
              <p style={{ margin: '0 0 16px', color: '#475569', fontSize: 13.5 }}>
                {session.subscription.blockReason || 'Your company subscription is inactive. Please contact your Super Admin.'}
              </p>
              <button type="button" className="secondary-btn" onClick={handleLogout}>Sign Out</button>
            </div>
          ) : inAdminPanel && !pageAllowed(active) ? (
            accessReady ? (
              <div className="panel" style={{ maxWidth: 520, margin: '48px auto', padding: 32, textAlign: 'center' }}>
                <h2 style={{ margin: '0 0 8px', color: '#0f172a' }}>Module Not Included in Your Plan</h2>
                <p style={{ margin: '0 0 18px', color: '#475569', fontSize: 13.5 }}>
                  <strong>{active}</strong> is not included in your <strong>{session?.subscription?.planName || 'current'}</strong> subscription plan.
                  Please contact your Super Admin to upgrade.
                </p>
                {session?.pages && session.pages.length > 0 && (
                  <button type="button" className="primary-btn" onClick={() => setActive(session.pages![0])}>
                    Go to {session.pages[0]}
                  </button>
                )}
              </div>
            ) : (
              <div style={{ padding: 60, textAlign: 'center', color: '#64748b', fontSize: 14 }}>Checking your access…</div>
            )
          ) : <>
          {active === 'Platform Overview' && isSuper && <SuperAdminOverview onNavigate={navigate} />}
          {active === 'Companies & Billing' && isSuper && (
            <SubscriptionsBilling flash={flash} onNewCompany={() => setModal('company')} />
          )}
          {active === 'Subscription Plans' && isSuper && <PlansManager flash={flash} />}
          {active === 'Overview' && (
            <Overview
              setActive={navigate}
              openModal={setModal}
              flash={flash}
              selectedCompany={selectedCompany}
              deviceId={deviceId}
              hasBiometric={isSuper || pageAllowed('Biometric Devices')}
              isSuper={isSuper}
              hasAnnouncements={isSuper || pageAllowed('Announcements')}
            />
          )}
          {active === 'Employees' && (
            <Employees
              employees={employees}
              setEmployees={setEmployees}
              openModal={setModal}
              flash={flash}
              selectedCompany={selectedCompany}
              deviceId={deviceId}
              hasInventory={isSuper || pageAllowed('Inventory')}
              hasPerformance={isSuper || pageAllowed('Performance')}
              hasDocuments={isSuper || session?.subscription?.planCode !== 'starter'}
            />
          )}
          {active === 'Attendance' && (
            <Attendance
              flash={flash}
              selectedCompany={selectedCompany}
              deviceId={deviceId}
              hasBiometric={isSuper || pageAllowed('Biometric Devices')}
            />
          )}
          {active === 'Biometric Devices' && <BiometricDevices flash={flash} deviceId={deviceId} />}
          {active === 'Payroll' && (
            <Payroll
              flash={flash}
              selectedCompany={selectedCompany}
              deviceId={deviceId}
              isBasicPayroll={!isSuper && session?.subscription?.planCode === 'starter'}
            />
          )}
          {active === 'Leave' && <Leave flash={flash} selectedCompany={selectedCompany} />}
          {active === 'Performance' && <Performance flash={flash} selectedCompany={selectedCompany} />}
          {FEATURES.videoMeetings && active === 'Video Meetings' && <VideoMeetings session={session} flash={flash} />}
          {active === 'Announcements' && (
            <Announcements
              announcements={announcements}
              setAnnouncements={setAnnouncements}
              openModal={setModal}
              flash={flash}
              selectedCompany={selectedCompany}
            />
          )}
          {active === 'Companies' && (
            <Companies
              openModal={setModal}
              flash={flash}
              isSuper={isSuper}
              isEnterprise={!isSuper && session?.subscription?.planCode === 'enterprise'}
              hasReports={isSuper || pageAllowed('Reports')}
              isStarter={!isSuper && session?.subscription?.planCode === 'starter'}
            />
          )}
          {active === 'Designations' && (
            <Designations
              designations={designations}
              setDesignations={setDesignations}
              employees={employees}
              openModal={setModal}
              flash={flash}
            />
          )}
          {active === 'Holidays' && <Holidays flash={flash} />}
          {active === 'Inventory' && <Inventory flash={flash} selectedCompany={selectedCompany} />}
          {active === 'Users & Access' && pageAllowed('Users & Access') && <UsersAccess flash={flash} allowCustomRoles={allowCustomRoles} />}
          {active === 'Activity Log' && pageAllowed('Activity Log') && <ActivityLog flash={flash} />}
          </>}
        </div>
      </section>

      <AdminProfileModal
        open={adminProfileModalOpen}
        onClose={() => setAdminProfileModalOpen(false)}
        name={session.name}
        email={session.email}
        logoUrl={myCompany?.logoUrl}
        isSuper={isSuper}
        accessRoleName={session.accessRoleName}
        designationLabel={designationLabel}
        companyLabel={companyLabel}
        companyAddress={myCompany?.address}
        accessLabel={accessLabel}
        cardStyle={card}
        cardLabelStyle={cardLabel}
        cardValueStyle={cardValue}
        initialTab={adminProfileTab}
        flash={flash}
        onNavigateUsersAccess={() => navigate('Users & Access')}
      />

      <SupportModal
        open={supportModalOpen}
        onClose={() => setSupportModalOpen(false)}
        flash={flash}
        planCode={session?.subscription?.planCode}
        planName={session?.subscription?.planName}
      />

      {modal && (
        <ModalDialog
          type={modal}
          close={() => setModal(null)}
          employees={employees}
          setEmployees={setEmployees}
          designations={designations}
          setDesignations={setDesignations}
          announcements={announcements}
          setAnnouncements={setAnnouncements}
          flash={flash}
          hasDocuments={isSuper || session?.subscription?.planCode !== 'starter'}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          <span>✓</span>
          {toast}
        </div>
      )}

      {livePopupAlert && (
        <div
          style={{
            position: 'fixed',
            top: '24px',
            right: '24px',
            background: '#0f172a',
            color: '#ffffff',
            padding: '14px 18px',
            borderRadius: '10px',
            boxShadow: '0 12px 35px rgba(0,0,0,0.35)',
            border: '1px solid #38bdf8',
            zIndex: 9999,
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            animation: 'fadeIn 0.25s ease-out',
            maxWidth: '420px',
          }}
        >
          <span style={{ fontSize: '22px' }}>🔔</span>
          <div style={{ flex: 1 }}>
            <strong style={{ fontSize: '13.5px', color: '#38bdf8', display: 'block', marginBottom: '2px' }}>
              New Leave Request!
            </strong>
            <p style={{ margin: 0, fontSize: '12px', color: '#cbd5e1', lineHeight: 1.4 }}>
              <strong>{livePopupAlert.employeeName}</strong> applied for {livePopupAlert.startsOn}
              {livePopupAlert.endsOn && livePopupAlert.endsOn !== livePopupAlert.startsOn ? ` — ${livePopupAlert.endsOn}` : ''}.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setActive('Leave');
              setLivePopupAlert(null);
            }}
            style={{
              background: '#2563eb',
              color: '#ffffff',
              border: 'none',
              padding: '6px 12px',
              borderRadius: '6px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Review ›
          </button>
          <button
            type="button"
            onClick={() => setLivePopupAlert(null)}
            style={{
              background: 'transparent',
              color: '#94a3b8',
              border: 'none',
              fontSize: '16px',
              cursor: 'pointer',
              padding: '2px 4px',
            }}
          >
            ✕
          </button>
        </div>
      )}
    </main>
  );
}
