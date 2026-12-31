'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnnouncementCategory, AnnouncementItem, Modal } from '@/app/types/hrm';
import { PageHeader } from '@/app/components/common/UI';
import { useCompanies } from '@/app/hooks/useCompanies';
import { Icon, RowMenu, Tabs, useConfirm } from '@/app/components/common/ui-kit';
import { NotificationAutomationCard } from './NotificationAutomationCard';
import { announcementShareText, getWhatsAppMode, openWhatsApp, type WhatsAppMode } from '@/app/lib/announcements/share';

/** Extra fields the server sends with each announcement. */
export type AnnouncementRow = AnnouncementItem & {
  dbId?: number;
  companyId?: number | null;
  targetType?: 'all_companies' | 'company' | 'employees';
  targetEmployeeIds?: number[];
  emailSent?: number;
  emailFailed?: number;
  emailSentAt?: number | null;
  whatsappSharedAt?: number | null;
  canManage?: boolean;
};

type Delivery = { channel: string; recipient: string; status: string; error: string | null; at: string; employee: string; code: string };

const fmtShort = (ms?: number | null) =>
  ms ? new Date(ms).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Karachi' }) : '';

async function readJson(res: Response) {
  return (await res.json().catch(() => ({}))) as any;
}

export function Announcements({
  announcements,
  setAnnouncements,
  openModal,
  flash,
  selectedCompany,
}: {
  announcements: AnnouncementItem[];
  setAnnouncements: (a: AnnouncementItem[]) => void;
  openModal: (m: Modal) => void;
  flash: (s: string) => void;
  selectedCompany?: string;
}) {
  const { companyNames } = useCompanies();
  const items = announcements as AnnouncementRow[];
  const [filter, setFilter] = useState<string>('All');
  const [search, setSearch] = useState<string>('');
  const [companyFilter, setCompanyFilter] = useState<string>(() =>
    selectedCompany && selectedCompany !== 'All Companies' ? selectedCompany : 'All companies',
  );
  const [isAdmin, setIsAdmin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [confirm, confirmNode] = useConfirm();
  const [waMenuId, setWaMenuId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<AnnouncementRow | null>(null);
  const [logFor, setLogFor] = useState<AnnouncementRow | null>(null);
  const [logRows, setLogRows] = useState<Delivery[]>([]);
  const [logLoading, setLogLoading] = useState(false);

  useEffect(() => {
    setCompanyFilter(selectedCompany && selectedCompany !== 'All Companies' ? selectedCompany : 'All companies');
  }, [selectedCompany]);

  // Keep the latest callbacks in refs so reloading never loops on re-render.
  const setRef = useRef(setAnnouncements);
  const flashRef = useRef(flash);
  setRef.current = setAnnouncements;
  flashRef.current = flash;

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/announcements', { cache: 'no-store' });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || 'Announcements could not be loaded.');
      setRef.current(Array.isArray(data.announcements) ? data.announcements : []);
      setIsAdmin(Boolean(data.me?.isAdmin));
    } catch (e) {
      flashRef.current((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const replaceOne = (updated: AnnouncementRow) => {
    setAnnouncements(items.map(a => (a.dbId === updated.dbId ? updated : a)));
  };

  const setBusyFor = (key: string, on: boolean) =>
    setBusy(prev => {
      const next = { ...prev };
      if (on) next[key] = true;
      else delete next[key];
      return next;
    });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(a => {
      const matchesCategory =
        filter === 'All'
          ? true
          : filter === 'Office Closures'
            ? a.isOfficeClosure || a.category === 'Office Closure'
            : filter === 'Policy Updates'
              ? a.category === 'Policy'
              : filter === 'Celebrations'
                ? a.category === 'Birthday' || a.category === 'Salary Increment'
                : a.category === 'Other' || a.category === 'General';
      const matchesCompany = companyFilter === 'All companies' ? true : a.company === companyFilter || a.company === 'All companies';
      const matchesSearch = !q
        ? true
        : [a.title, a.body, a.publishedBy, a.audience, a.company].some(v => String(v || '').toLowerCase().includes(q));
      return matchesCategory && matchesCompany && matchesSearch;
    });
  }, [items, filter, companyFilter, search]);

  const handleTogglePin = async (a: AnnouncementRow) => {
    const res = await fetch('/api/announcements', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.dbId, isPinned: !a.isPinned }),
    });
    const data = await readJson(res);
    if (!res.ok) return flash(data.error || 'Could not change the pin.');
    flash(!a.isPinned ? 'Announcement pinned to top.' : 'Announcement unpinned.');
    await reload();
  };

  const handleDelete = async (a: AnnouncementRow) => {
    if (!(await confirm({ title: `Delete "${a.title}"?`, message: 'Employees will no longer see it.', confirmLabel: 'Delete', danger: true }))) return;
    const res = await fetch(`/api/announcements?id=${encodeURIComponent(String(a.dbId))}`, { method: 'DELETE' });
    const data = await readJson(res);
    if (!res.ok) return flash(data.error || 'Could not delete.');
    setAnnouncements(items.filter(x => x.dbId !== a.dbId));
    flash(`Announcement "${a.title}" deleted.`);
  };

  const handleCopyText = (a: AnnouncementRow) => {
    const text = announcementShareText(a);
    navigator.clipboard?.writeText(text).then(
      () => flash('Notice text copied.'),
      () => flash('Could not copy automatically. Select the text and copy it.'),
    );
  };

  const handleEmail = async (a: AnnouncementRow) => {
    const already = a.emailSentAt
      ? `This notice was already emailed on ${fmtShort(a.emailSentAt)} (${a.emailSent || 0} sent). Send it again to everyone?`
      : `Send this notice by email to: ${a.audience} (${a.company})?`;
    if (!(await confirm({ title: a.emailSentAt ? 'Email again?' : 'Send by email?', message: already, confirmLabel: 'Send email' }))) return;
    const key = `${a.dbId}-email`;
    setBusyFor(key, true);
    try {
      const res = await fetch('/api/announcements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: a.dbId, action: 'send_email' }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || 'Email could not be sent.');
      const e = data.email || {};
      flash(
        e.recipients === 0
          ? 'Nobody to email: no active employees in this audience.'
          : `Email: ${e.sent} sent, ${e.failed} failed, ${e.skipped} without an email address.${e.firstError ? ' First error: ' + e.firstError : ''}`,
      );
      if (data.announcement) replaceOne(data.announcement);
    } catch (err) {
      flash((err as Error).message);
    } finally {
      setBusyFor(key, false);
    }
  };

  const handleWhatsApp = (a: AnnouncementRow, mode: WhatsAppMode) => {
    setWaMenuId(null);
    openWhatsApp(announcementShareText(a), mode); // must run inside the click
    flash(mode === 'app' ? 'WhatsApp is opening. Pick the group or chat and press send.' : 'WhatsApp Web opened in a new tab. Pick the group or chat and press send.');
    fetch('/api/announcements', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.dbId, action: 'whatsapp_shared' }),
    })
      .then(readJson)
      .then(data => data?.announcement && replaceOne(data.announcement))
      .catch(() => {});
  };

  const openLog = async (a: AnnouncementRow) => {
    setLogFor(a);
    setLogRows([]);
    setLogLoading(true);
    try {
      const res = await fetch(`/api/announcements?view=deliveries&id=${a.dbId}`, { cache: 'no-store' });
      const data = await readJson(res);
      if (!res.ok) throw new Error(data.error || 'Delivery log could not be loaded.');
      setLogRows(data.deliveries || []);
    } catch (e) {
      flash((e as Error).message);
    } finally {
      setLogLoading(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    const res = await fetch('/api/announcements', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: editingItem.dbId,
        action: 'edit',
        title: editingItem.title,
        body: editingItem.body,
        category: editingItem.category,
        isPinned: Boolean(editingItem.isPinned),
      }),
    });
    const data = await readJson(res);
    if (!res.ok) return flash(data.error || 'Could not save.');
    if (data.announcement) replaceOne(data.announcement);
    flash('Announcement updated. Emails already sent are not changed.');
    setEditingItem(null);
  };

  const getCategoryTheme = (category: string, isClosure: boolean) => {
    if (isClosure || category === 'Office Closure') return { bg: '#fef3c7', color: '#92400e', border: '#fde68a', icon: 'calendar', label: 'Office Closure' };
    if (category === 'Policy') return { bg: '#eff6ff', color: '#1e40af', border: '#bfdbfe', icon: 'file', label: 'Policy' };
    if (category === 'Birthday') return { bg: '#fdf2f8', color: '#9d174d', border: '#fbcfe8', icon: 'user', label: 'Birthday' };
    if (category === 'Salary Increment') return { bg: '#f5f3ff', color: '#5b21b6', border: '#ddd6fe', icon: 'card', label: 'Salary Increment' };
    return { bg: '#f1f5f9', color: '#334155', border: '#e2e8f0', icon: 'bell', label: category || 'General' };
  };

  const menuBtn: React.CSSProperties = {
    display: 'flex', alignItems: 'center', gap: '6px', width: '100%', padding: '6px 10px', border: 'none', background: 'none',
    textAlign: 'left', fontSize: '11.5px', color: '#1e293b', borderRadius: '4px', cursor: 'pointer',
  };
  const chip = (border: string, bg: string, color: string): React.CSSProperties => ({
    border: `1px solid ${border}`, background: bg, color, padding: '4px 10px', fontSize: '11px', fontWeight: 600, borderRadius: '5px',
    cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px',
  });

  const tabs = [
    { id: 'All', label: 'All Notices', count: items.length },
    { id: 'Office Closures', label: 'Office Closures', count: items.filter(a => a.isOfficeClosure || a.category === 'Office Closure').length },
    { id: 'Policy Updates', label: 'Policies', count: items.filter(a => a.category === 'Policy').length },
    { id: 'Celebrations', label: 'Celebrations & Reviews', count: items.filter(a => a.category === 'Birthday' || a.category === 'Salary Increment').length },
    { id: 'Others', label: 'Others', count: items.filter(a => a.category === 'Other' || a.category === 'General').length },
  ];

  return (
    <>
      <PageHeader eyebrow="COMMUNICATIONS" title="Announcements" desc="Publish notices to a company or selected employees, email them, and share them on WhatsApp.">
        <button type="button" className="secondary-btn" onClick={reload} disabled={loading} style={{ padding: '9px 14px' }}>
          <Icon name="refresh" /> {loading ? 'Loading…' : 'Refresh'}
        </button>
        {isAdmin && (
          <button
            type="button"
            className="primary-btn"
            onClick={() => openModal('announcement')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '9px 16px' }}
          >
            <Icon name="plus" /> New Announcement
          </button>
        )}
      </PageHeader>

      {/* Automated Notifications & Reminders */}
      {isAdmin && <NotificationAutomationCard flash={flash} />}

      {/* Filter & search */}
      <div
        className="panel"
        style={{ padding: '10px 14px', marginBottom: '16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', background: '#ffffff' }}
      >
        <Tabs tabs={tabs.map(t => ({ key: t.id, label: t.label, badge: t.count }))} value={filter} onChange={setFilter} />

        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginLeft: 'auto' }}>
          <div className="inline-search" style={{ height: '34px', minWidth: '220px' }}>
            <Icon name="search" />
            <input placeholder="Search announcements..." value={search} onChange={e => setSearch(e.target.value)} style={{ fontSize: '11.5px' }} />
            {search && (
              <button type="button" onClick={() => setSearch('')} style={{ border: 'none', background: 'none', color: '#94a3b8', cursor: 'pointer', padding: '0 4px', fontSize: '12px' }}>
                ✕
              </button>
            )}
          </div>
          <select
            value={companyFilter}
            onChange={e => setCompanyFilter(e.target.value)}
            style={{ height: '34px', fontSize: '11.5px', padding: '0 24px 0 10px', borderRadius: '6px', border: '1px solid #dfe5ec', background: '#fff', color: '#334155', fontWeight: 500, cursor: 'pointer' }}
          >
            <option>All companies</option>
            {companyNames.map(name => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Feed */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {filtered.map(a => {
          const isClosure = a.isOfficeClosure || a.category === 'Office Closure';
          const theme = getCategoryTheme(a.category, isClosure);
          const emailBusy = Boolean(busy[`${a.dbId}-email`]);

          return (
            <article
              key={a.dbId ?? a.id}
              className="panel"
              style={{
                padding: '18px 20px', borderRadius: '8px', border: a.isPinned ? '1px solid #d9d3ea' : '1px solid #e2e8f0',
                borderLeft: a.isPinned ? '4px solid #382665' : isClosure ? '4px solid #f59e0b' : '4px solid #94a3b8', background: '#ffffff',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      padding: '3px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '4px',
                      background: theme.bg, color: theme.color, border: `1px solid ${theme.border}`,
                    }}
                  >
                    <Icon name={theme.icon} size={12} />
                    <span>{theme.label.toUpperCase()}</span>
                  </span>
                  {a.isPinned && (
                    <span style={{ background: '#f3f1f8', color: '#382665', border: '1px solid #d9d3ea', padding: '2px 7px', borderRadius: '4px', fontSize: '10.5px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Icon name="pin" size={11} /> Pinned
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '11px', color: '#64748b', background: '#f8fafc', padding: '3px 8px', borderRadius: '4px', fontWeight: 500 }}>
                    {a.audience} • {a.company}
                  </span>

                  {a.canManage && (
                    <RowMenu
                      items={[
                        { label: a.isPinned ? 'Unpin' : 'Pin to top', icon: 'pin', onClick: () => handleTogglePin(a) },
                        { label: 'Copy text', icon: 'copy', onClick: () => handleCopyText(a) },
                        { label: 'Delivery log', icon: 'history', onClick: () => openLog(a) },
                        { label: 'Edit notice', icon: 'edit', onClick: () => setEditingItem(a) },
                        { label: 'Delete', icon: 'trash', danger: true, onClick: () => handleDelete(a) },
                      ]}
                    />
                  )}
                </div>
              </div>

              <h2 style={{ fontSize: '15.5px', fontWeight: 700, color: '#0f172a', margin: '0 0 6px', lineHeight: 1.3 }}>{a.title}</h2>
              <p style={{ fontSize: '12.5px', color: '#475569', lineHeight: 1.55, margin: 0, whiteSpace: 'pre-line' }}>{a.body}</p>

              {isClosure && a.startDate && (
                <div
                  style={{
                    display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px', fontSize: '11.5px', color: '#854d0e', background: '#fefce8',
                    padding: '6px 10px', borderRadius: '5px', border: '1px solid #fef08a',
                  }}
                >
                  <Icon name="calendar" size={12} /><span>{a.startDate}{a.endDate && a.endDate !== a.startDate ? ` to ${a.endDate}` : ''}</span>
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '12px', paddingTop: '10px', borderTop: '1px solid #f1f5f9', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div style={{ width: '28px', height: '28px', borderRadius: '50%', background: '#0f172a', color: '#ffffff', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: '10px' }}>
                    {String(a.publishedBy || 'HR').split(/[\s@.]+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'HR'}
                  </div>
                  <div>
                    <span style={{ fontSize: '12px', color: '#1e293b', fontWeight: 600 }}>{a.publishedBy}</span>
                    <span style={{ fontSize: '10.5px', color: '#64748b', marginLeft: '6px' }}>{a.publishedAt}</span>
                    <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: 2, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      {a.emailSentAt ? (
                        <button
                          type="button"
                          onClick={() => a.canManage && openLog(a)}
                          style={{ border: 'none', background: 'none', padding: 0, cursor: a.canManage ? 'pointer' : 'default', fontSize: '10.5px', color: a.emailFailed ? '#b45309' : '#15803d' }}
                        >
                          Emailed to {a.emailSent || 0}{a.emailFailed ? ` · ${a.emailFailed} not delivered` : ''} · {fmtShort(a.emailSentAt)}
                        </button>
                      ) : (
                        <span>Not emailed</span>
                      )}
                      {a.whatsappSharedAt ? <span style={{ color: '#15803d' }}>● WhatsApp shared · {fmtShort(a.whatsappSharedAt)}</span> : null}
                    </div>
                  </div>
                </div>

                {a.canManage && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginLeft: 'auto' }}>
                    <div style={{ position: 'relative' }}>
                      <button type="button" onClick={() => setWaMenuId(waMenuId === a.id ? null : a.id)} style={chip('#86efac', '#f0fdf4', '#15803d')}>
                        <Icon name="send" size={12} /> WhatsApp ▾
                      </button>
                      {waMenuId === a.id && (
                        <>
                          <div style={{ position: 'fixed', inset: 0, zIndex: 30 }} onClick={() => setWaMenuId(null)} />
                          <div
                            style={{
                              position: 'absolute', right: 0, bottom: '100%', marginBottom: '4px', background: '#ffffff', border: '1px solid #e2e8f0',
                              borderRadius: '6px', boxShadow: '0 8px 20px rgba(0,0,0,0.1)', zIndex: 40, minWidth: '230px', padding: '4px',
                            }}
                          >
                            <button type="button" style={menuBtn} onClick={() => handleWhatsApp(a, 'app')}>
                              <Icon name="monitor" /> WhatsApp app on this PC{getWhatsAppMode() === 'app' ? ' ✓' : ''}
                            </button>
                            <button type="button" style={menuBtn} onClick={() => handleWhatsApp(a, 'web')}>
                              <Icon name="globe" /> WhatsApp Web{getWhatsAppMode() === 'web' ? ' ✓' : ''}
                            </button>
                            <p style={{ margin: '4px 10px 6px', fontSize: '10.5px', color: '#64748b', lineHeight: 1.4 }}>
                              Opens WhatsApp with the message typed. You choose the group or chat and press send.
                            </p>
                          </div>
                        </>
                      )}
                    </div>
                    <button type="button" onClick={() => handleEmail(a)} disabled={emailBusy} style={{ ...chip('#d9d3ea', '#f3f1f8', '#382665'), opacity: emailBusy ? 0.6 : 1 }}>
                      <Icon name="mail" size={12} /> {emailBusy ? 'Sending…' : a.emailSentAt ? 'Email again' : 'Email'}
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}

        {filtered.length === 0 && (
          <div className="panel" style={{ padding: '40px 20px', textAlign: 'center', color: '#64748b' }}>
            <span style={{ display: 'block', marginBottom: '8px', color: '#94a3b8' }}><Icon name="bell" size={30} /></span>
            <h3 style={{ margin: '0 0 4px', color: '#0f172a', fontSize: '14px' }}>{loading ? 'Loading…' : 'No announcements yet'}</h3>
            <p style={{ margin: '0 0 12px', fontSize: '12px' }}>
              {search ? `No results for "${search}".` : items.length ? 'No notices match these filters.' : 'Click “New Announcement” to publish the first one.'}
            </p>
            {(search || filter !== 'All' || companyFilter !== 'All companies') && (
              <button type="button" className="secondary-btn" onClick={() => { setFilter('All'); setSearch(''); setCompanyFilter('All companies'); }} style={{ fontSize: '11px' }}>
                Reset Filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Delivery log */}
      {logFor && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.currentTarget === e.target) setLogFor(null); }}>
          <div className="modal" style={{ maxWidth: '720px', width: '100%', maxHeight: '88vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">DELIVERY LOG</p>
                <h2 style={{ fontSize: 16 }}>{logFor.title}</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
                  Email results per employee. WhatsApp is shared by hand, so it isn't listed per person
                  {logFor.whatsappSharedAt ? ` (last shared ${fmtShort(logFor.whatsappSharedAt)}).` : '.'}
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setLogFor(null)}>×</button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto' }}>
              {logLoading ? (
                <p style={{ fontSize: 13 }}>Loading…</p>
              ) : logRows.length === 0 ? (
                <p style={{ fontSize: 13, color: '#64748b' }}>No emails sent for this notice yet.</p>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ background: '#f1f5f9' }}>
                      <th style={{ textAlign: 'left', padding: '6px 8px' }}>Employee</th>
                      <th style={{ textAlign: 'left', padding: '6px 8px' }}>Sent to</th>
                      <th style={{ textAlign: 'left', padding: '6px 8px' }}>Status</th>
                      <th style={{ textAlign: 'left', padding: '6px 8px' }}>When</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logRows.map((r, i) => (
                      <tr key={i} style={{ borderBottom: '1px solid #f1f5f9', verticalAlign: 'top' }}>
                        <td style={{ padding: '6px 8px' }}>{r.employee} <span style={{ color: '#94a3b8' }}>{r.code}</span></td>
                        <td style={{ padding: '6px 8px' }}>{r.recipient}</td>
                        <td style={{ padding: '6px 8px', color: r.status === 'sent' ? '#15803d' : r.status === 'skipped' ? '#92400e' : '#b91c1c', fontWeight: 600 }}>
                          {r.status}
                          {r.error && <div style={{ fontWeight: 400, color: '#64748b', fontSize: 11.5 }}>{r.error}</div>}
                        </td>
                        <td style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{r.at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setLogFor(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit */}
      {editingItem && (
        <div className="modal-backdrop" onMouseDown={e => { if (e.currentTarget === e.target) setEditingItem(null); }}>
          <form className="modal" onSubmit={handleSaveEdit} style={{ maxWidth: '600px' }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">COMMUNICATIONS</p>
                <h2>Edit Notice</h2>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
                  Who receives it ({editingItem.audience} · {editingItem.company}) can't be changed after publishing. Emails already sent stay as they were.
                </p>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setEditingItem(null)}>×</button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <label className="field wide">
                  <span>Title *</span>
                  <input required value={editingItem.title} onChange={e => setEditingItem({ ...editingItem, title: e.target.value })} />
                </label>
                <label className="field">
                  <span>Category *</span>
                  <select
                    value={editingItem.category}
                    onChange={e => setEditingItem({ ...editingItem, category: e.target.value as AnnouncementCategory, isOfficeClosure: e.target.value === 'Office Closure' })}
                  >
                    <option value="Office Closure">Office Closure</option>
                    <option value="Policy">Policy Update</option>
                    <option value="Birthday">Birthday</option>
                    <option value="Salary Increment">Salary Increment</option>
                    <option value="General">General</option>
                    <option value="Other">Other</option>
                  </select>
                </label>
                <label className="field wide">
                  <span>Message *</span>
                  <textarea
                    rows={5}
                    required
                    value={editingItem.body}
                    onChange={e => setEditingItem({ ...editingItem, body: e.target.value })}
                    style={{ border: '1px solid #dfe5ec', borderRadius: '7px', padding: '10px', fontSize: '12px', outline: 0, fontFamily: 'inherit' }}
                  />
                </label>
                <div className="wide">
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '12px', color: '#334155' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(editingItem.isPinned)}
                      onChange={e => setEditingItem({ ...editingItem, isPinned: e.target.checked })}
                      style={{ width: '15px', height: '15px', cursor: 'pointer' }}
                    />
                    <strong style={{ color: '#0f172a' }}>Pin notice to top</strong>
                  </label>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setEditingItem(null)}>Cancel</button>
              <button type="submit" className="primary-btn">Save Changes</button>
            </div>
          </form>
        </div>
      )}
      {confirmNode}
    </>
  );
}
