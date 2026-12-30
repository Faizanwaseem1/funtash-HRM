'use client';

import { useEffect, useMemo, useState } from 'react';
import { EmployeeApi, Modal, PunchApi, PunchStats } from '@/app/types/hrm';
import { Action, Activity, Legend, Metric, PageHeader } from '@/app/components/common/UI';
import { ComposeMessageModal } from '@/app/components/modals/ComposeMessageModal';
import { withDevice } from '@/app/components/common/DeviceFilter';
import { Icon } from '@/app/components/common/ui-kit';

type HolidayApi = { id: number; name: string; startsOn: string; endsOn: string; isPaid: number | boolean };
type LeaveApi = { id: number; employeeName?: string; companyName?: string; leaveTypeName?: string; startsOn: string; endsOn: string; status: string };
type UpcomingEvent = { key: string; date: string; title: string; sub: string; tag?: string };

const TZ = 'Asia/Karachi';
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const fmtDay = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDate();
const fmtMon = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase();

/** Next occurrence (today or later) of a YYYY-MM-DD birthday. Feb 29 → Feb 28 in non-leap years. */
const nextBirthday = (dob: string, today: string): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob || '');
  if (!m) return null;
  const year = Number(today.slice(0, 4));
  const build = (y: number) => {
    let day = m[3];
    if (m[2] === '02' && day === '29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) day = '28';
    return `${y}-${m[2]}-${day}`;
  };
  const thisYear = build(year);
  return thisYear >= today ? thisYear : build(year + 1);
};

export function Overview({
  setActive,
  openModal,
  flash,
  selectedCompany,
  deviceId = '',
  hasBiometric = true,
  isSuper = false,
  hasAnnouncements = true,
}: {
  setActive: (s: string) => void;
  openModal: (m: Modal) => void;
  flash: (s: string) => void;
  selectedCompany?: string;
  /** Top-bar device filter ('' = all devices). Filtered on the server. */
  deviceId?: string;
  hasBiometric?: boolean;
  isSuper?: boolean;
  hasAnnouncements?: boolean;
}) {
  const [composeOpen, setComposeOpen] = useState(false);
  const [employees, setEmployees] = useState<EmployeeApi[]>([]);
  const [punches, setPunches] = useState<PunchApi[]>([]);
  const [stats, setStats] = useState<PunchStats>({
    recognized: 0,
    unmatched: 0,
    firstPunch: null,
    lastPunch: null,
  });
  const [online, setOnline] = useState(false);
  const [holidays, setHolidays] = useState<HolidayApi[]>([]);
  const [leaves, setLeaves] = useState<LeaveApi[]>([]);

  const companyMatch = (name?: string | null) =>
    !selectedCompany || selectedCompany === 'All Companies' || (name || '') === selectedCompany;

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [employeeResponse, punchResponse] = await Promise.all([
          fetch(withDevice('/api/employees', deviceId), { cache: 'no-store' }),
          hasBiometric ? fetch(withDevice('/api/biometric/punch', deviceId), { cache: 'no-store' }) : Promise.resolve(null),
        ]);
        if (!employeeResponse.ok) throw new Error('Live HR data unavailable');
        const employeeData = (await employeeResponse.json()) as { employees: EmployeeApi[] };
        const punchData = punchResponse && punchResponse.ok
          ? ((await punchResponse.json()) as { punches: PunchApi[]; stats: PunchStats })
          : { punches: [], stats: { totalPunches: 0, recognized: 0, unmatched: 0, devices: 0, firstPunch: null, lastPunch: null } };
        if (active) {
          setEmployees(employeeData.employees.filter(e => companyMatch(e.company_name)));
          setPunches(punchData.punches.filter(p => companyMatch(p.company_name)));
          setStats(punchData.stats);
          setOnline(true);
        }
      } catch {
        if (active) setOnline(false);
      }
    };
    load();
    const timer = window.setInterval(load, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedCompany, deviceId, hasBiometric]);

  // Upcoming events: real holidays + approved leave (refreshed every 5 minutes).
  useEffect(() => {
    let active = true;
    const load = async () => {
      const [h, l] = await Promise.all([
        fetch('/api/holidays', { cache: 'no-store' })
          .then(r => (r.ok ? (r.json() as Promise<{ holidays?: HolidayApi[] }>) : { holidays: [] }))
          .catch(() => ({ holidays: [] as HolidayApi[] })),
        fetch('/api/leaves', { cache: 'no-store' })
          .then(r => (r.ok ? (r.json() as Promise<{ leaves?: LeaveApi[] }>) : { leaves: [] }))
          .catch(() => ({ leaves: [] as LeaveApi[] })),
      ]);
      if (!active) return;
      setHolidays(Array.isArray(h.holidays) ? h.holidays : []);
      setLeaves(Array.isArray(l.leaves) ? l.leaves : []);
    };
    load();
    const timer = window.setInterval(load, 5 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const today = todayIso();

  const birthdays = useMemo(() => {
    return employees
      .map(e => {
        const dob = (e as any).dob || (e as any).date_of_birth || '';
        const next = nextBirthday(dob, today);
        return next ? { name: (e as any).name || (e as any).full_name || 'Employee', next, inDays: daysBetween(today, next) } : null;
      })
      .filter((b): b is { name: string; next: string; inDays: number } => !!b && b.inDays <= 30)
      .sort((a, b) => a.inDays - b.inDays);
  }, [employees, today]);

  const birthdaysToday = birthdays.filter(b => b.inDays === 0);
  const birthdaysSoon = birthdays.filter(b => b.inDays > 0);

  const events = useMemo<UpcomingEvent[]>(() => {
    const list: UpcomingEvent[] = [];
    const horizon = addDays(today, 60);

    holidays
      .filter(h => h.endsOn >= today && h.startsOn <= horizon)
      .forEach(h => {
        const ongoing = h.startsOn < today;
        list.push({
          key: 'h-' + h.id,
          date: ongoing ? today : h.startsOn,
          title: h.name,
          sub: ongoing
            ? `Holiday · until ${h.endsOn}`
            : h.endsOn !== h.startsOn ? `Holiday · ${h.startsOn} — ${h.endsOn}` : 'Holiday',
          tag: h.isPaid ? 'PAID' : undefined,
        });
      });

    leaves
      .filter(l => l.status === 'approved' && l.endsOn >= today && l.startsOn <= addDays(today, 7) && companyMatch(l.companyName))
      .forEach(l => {
        const ongoing = l.startsOn < today;
        list.push({
          key: 'l-' + l.id,
          date: ongoing ? today : l.startsOn,
          title: `${l.employeeName || 'Employee'} on leave`,
          sub: `${l.leaveTypeName || 'Leave'} · ${l.startsOn}${l.endsOn !== l.startsOn ? ' — ' + l.endsOn : ''}`,
        });
      });

    birthdaysSoon.forEach((b, i) =>
      list.push({ key: `b-${i}-${b.name}-${b.next}`, date: b.next, title: `${b.name}'s birthday`, sub: `In ${b.inDays} day${b.inDays === 1 ? '' : 's'}` }),
    );

    return list.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
  }, [holidays, leaves, birthdaysSoon, today, selectedCompany]);

  const showTime = (value: number | null) =>
    value
      ? new Date(value).toLocaleTimeString('en-US', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: TZ,
        })
      : '—';

  const employeeCount = employees.length;
  const hasDob = employees.some(e => (e as any).dob || (e as any).date_of_birth);

  return (
    <>
      <PageHeader
        eyebrow="LIVE HR OPERATIONS"
        title="Good morning"
        desc="Unified employee, payroll, and attendance management"
      >
        {isSuper ? (
          <button type="button" className="primary-btn" onClick={() => setComposeOpen(true)}>
            <Icon name="mail" /> Compose Message
          </button>
        ) : hasAnnouncements ? (
          <button type="button" className="primary-btn" onClick={() => openModal('announcement')}>
            <Icon name="mail" /> New Announcement
          </button>
        ) : null}
      </PageHeader>
      <section className="metrics" aria-label="Live HR overview">
        <Metric icon={<Icon name="users" size={18} />} title="Verified employees" value={String(employeeCount)} trend="Synced from uFace800" tone="blue" />
        <Metric icon={<Icon name="check" size={18} />} title={hasBiometric ? 'Punches today' : 'Manual attendance'} value={hasBiometric ? String(stats.recognized) : String(employees.length)} trend={hasBiometric ? 'Live biometric records' : 'Manual check-in/out'} tone="green" />
        <Metric icon={<Icon name="clock" size={18} />} title="First punch" value={showTime(stats.firstPunch)} trend="Asia/Karachi time" tone="amber" />
        <Metric
          icon={<Icon name="device" size={18} />}
          title="Machine status"
          value={online ? 'Online' : 'Checking'}
          trend={stats.lastPunch ? 'Last record ' + showTime(stats.lastPunch) : 'Waiting for attendance'}
          tone="violet"
        />
      </section>
      <section className="dashboard-grid">
        <article className="panel attendance-panel">
          <div className="panel-header">
            <div>
              <h2>Today’s live attendance</h2>
              <p>Real uFace800 fingerprint records</p>
            </div>
            <button type="button" className="text-btn" onClick={() => setActive('Attendance')}>
              View attendance →
            </button>
          </div>
          <div className="attendance-body">
            <div className="donut">
              <div>
                <strong>{stats.recognized}</strong>
                <span>Punches</span>
              </div>
            </div>
            <div className="legend">
              <Legend color="green" label="Recognized" value={String(stats.recognized)} />
              <Legend color="red" label="Unmatched" value={String(stats.unmatched)} />
              <Legend color="blue" label="First punch" value={showTime(stats.firstPunch)} />
              <Legend color="amber" label="Latest punch" value={showTime(stats.lastPunch)} />
            </div>
          </div>
          <div className="schedule-strip">
            <span><Icon name="clock" size={16} /></span>
            <div>
              <small>Standard shift</small>
              <strong>9:00 AM — 6:00 PM</strong>
            </div>
            <div>
              <small>Break (Mon-Thu / Fri)</small>
              <strong>1:15 — 2:15 PM · Fri 12:45 — 2:45 PM</strong>
            </div>
            <div>
              <small>Source</small>
              <strong>ZKTeco uFace800</strong>
            </div>
          </div>
        </article>
        <article className="panel actions-panel">
          <div className="panel-header">
            <div>
              <h2>System status</h2>
              <p>Verified live connections</p>
            </div>
            <span className="count-pill">{online ? 'LIVE' : '—'}</span>
          </div>
          <Action
            icon={<Icon name="check" />}
            color="green"
            title="Fingerprint machine"
            desc={online ? 'Connected and synchronizing' : 'Checking connector status'}
            meta={online ? 'Online' : 'Pending'}
            onClick={() => setActive('Attendance')}
          />
          <Action
            icon={<Icon name="users" />}
            color="violet"
            title="Employee directory"
            desc={employeeCount + ' real machine profiles'}
            meta="View employees"
            onClick={() => setActive('Employees')}
          />
          <Action
            icon={<Icon name="refresh" />}
            color="amber"
            title="Automatic refresh"
            desc="New fingerprints appear within 10 seconds"
            meta="Live feed"
            onClick={() => setActive('Attendance')}
          />
        </article>
        <article className="panel activity-panel">
          <div className="panel-header">
            <div>
              <h2>Recent fingerprint activity</h2>
              <p>Latest real machine events</p>
            </div>
            <span className="live-indicator">● LIVE</span>
          </div>
          {punches.slice(0, 4).map((p, index) => {
            const name = p.full_name || 'Machine ID ' + p.biometric_code;
            const initials = name
              .split(' ')
              .filter(Boolean)
              .slice(0, 2)
              .map(v => v[0])
              .join('')
              .toUpperCase();
            const tones = ['purple', 'blue', 'green', 'orange'];
            return (
              <Activity
                key={p.id}
                initials={initials}
                tone={tones[index % tones.length]}
                text={
                  <>
                    <strong>{name}</strong> recorded {p.punch_type === 'IN' ? 'check-in' : 'check-out'}
                  </>
                }
                time={new Date(p.punched_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', timeZone: TZ })}
                tag={p.punch_type}
              />
            );
          })}
          {!punches.length && <div className="empty-feed">Waiting for real fingerprint activity.</div>}
        </article>
        <article className="panel events-panel">
          <div className="panel-header">
            <div>
              <h2>Upcoming</h2>
              <p>Holidays, approved leave & birthdays</p>
            </div>
            <button type="button" className="text-btn" onClick={() => setActive('Holidays')}>
              View calendar →
            </button>
          </div>
          <div className="birthday-card">
            <div className="birthday-icon"><Icon name="calendar" size={16} /></div>
            <div>
              <small>Birthdays</small>
              {birthdaysToday.length ? (
                <>
                  <strong>{birthdaysToday.map(b => b.name).join(', ')}</strong>
                  <span>Birthday today</span>
                </>
              ) : (
                <>
                  <strong>No birthdays today</strong>
                  <span>{hasDob ? 'Upcoming birthdays are listed below' : 'Add dates of birth in employee profiles'}</span>
                </>
              )}
            </div>
          </div>
          {events.map(ev => (
            <div className="event-row" key={ev.key}>
              <div className="date-box">
                <strong>{fmtDay(ev.date)}</strong>
                <small>{fmtMon(ev.date)}</small>
              </div>
              <div>
                <strong>{ev.title}</strong>
                <span>{ev.sub}</span>
              </div>
              {ev.tag ? <span className="paid-tag">{ev.tag}</span> : <span />}
            </div>
          ))}
          {!events.length && <div className="empty-feed">No upcoming holidays, leave or birthdays.</div>}
        </article>
      </section>
      {isSuper && composeOpen && (
        <ComposeMessageModal recipientFallback={employeeCount} close={() => setComposeOpen(false)} flash={flash} />
      )}
    </>
  );
}
