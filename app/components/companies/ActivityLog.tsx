'use client';

/**
 * Activity log (super admin only): every add / edit / delete made by company admins and role users
 * (HR, Registrar…), written on the server by app/lib/auth/access.ts. Filter by date, person, page or text;
 * download as Excel.
 */
import { Fragment, useCallback, useEffect, useState } from 'react';
import { Metric, PageHeader } from '@/app/components/common/UI';
import { Icon } from '@/app/components/common/ui-kit';

type Entry = {
  id: number; userId: number; userName: string; userEmail: string; loginRole: string; accessRole: string; company: string;
  page: string; method: string; path: string; action: string; details: string; ip: string; at: number;
};

const PAGES = ['Overview', 'Employees', 'Attendance', 'Payroll', 'Leave', 'Announcements', 'Companies', 'Designations', 'Holidays', 'Biometric Devices', 'Other'];
const pkDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d);
const fmt = (ms: number) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const tone = (m: string) => (m === 'DELETE' ? { bg: '#fef2f2', fg: '#b91c1c' } : m === 'POST' ? { bg: '#f0fdf4', fg: '#166534' } : { bg: '#f3f1f8', fg: '#382665' });

function getInitials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'US';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function pretty(details: string) {
  try {
    const d = JSON.parse(details) as { query?: Record<string, unknown>; data?: unknown };
    return JSON.stringify({ ...(d.query ? { query: d.query } : {}), ...(d.data !== undefined ? { data: d.data } : {}) }, null, 2);
  } catch {
    return details;
  }
}

export function ActivityLog({ flash }: { flash: (s: string) => void }) {
  const [from, setFrom] = useState(() => pkDate(new Date(Date.now() - 6 * 86400000)));
  const [to, setTo] = useState(() => pkDate());
  const [userId, setUserId] = useState('');
  const [page, setPage] = useState('');
  const [q, setQ] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [people, setPeople] = useState<{ id: number; name: string }[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);

  const query = useCallback((offset: number, limit = 100) => {
    const p = new URLSearchParams({ from, to, limit: String(limit), offset: String(offset) });
    if (userId) p.set('userId', userId);
    if (page) p.set('page', page);
    if (q.trim()) p.set('q', q.trim());
    return `/api/activity?${p}`;
  }, [from, to, userId, page, q]);

  const load = useCallback(async (append = false) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(query(append ? entries.length : 0), { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { entries?: Entry[]; more?: boolean; people?: { id: number; name: string }[]; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setEntries(prev => (append ? [...prev, ...(data.entries || [])] : data.entries || []));
      setMore(Boolean(data.more));
      setPeople(data.people || []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [query, entries.length]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(false); }, [from, to, userId, page]);

  const download = async () => {
    try {
      const res = await fetch(query(0, 500), { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { entries?: Entry[]; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const rows = data.entries || [];
      if (!rows.length) return flash('Nothing to download for these filters.');
      const mod: any = await import('exceljs');
      const ExcelJS = mod.default ?? mod;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Activity', { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.columns = [
        { header: 'When', key: 'at', width: 20 }, { header: 'Person', key: 'name', width: 22 }, { header: 'Email', key: 'email', width: 26 },
        { header: 'Role', key: 'role', width: 16 }, { header: 'Company', key: 'company', width: 20 }, { header: 'Page', key: 'page', width: 16 },
        { header: 'Action', key: 'action', width: 34 }, { header: 'Details', key: 'details', width: 80 },
      ];
      ws.getRow(1).eachCell((c: any) => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF382665' } }; });
      rows.forEach(r => ws.addRow({
        at: fmt(r.at), name: r.userName, email: r.userEmail, role: r.accessRole || r.loginRole, company: r.company, page: r.page,
        action: r.action, details: pretty(r.details).replace(/\s+/g, ' '),
      }));
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `Activity_Log_${from}_to_${to}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      flash(`Downloaded ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}${rows.length === 500 ? ' (first 500 — narrow the dates for more)' : ''}.`);
    } catch (e) {
      flash('Download failed: ' + (e as Error).message);
    }
  };

  const input = { height: 36, borderRadius: 8, border: '1px solid #dfe5ec', padding: '0 10px', fontSize: 12.5, background: '#fff', color: '#1e293b' };
  const label = { display: 'block', fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' as const, letterSpacing: '0.04em', marginBottom: 4 };

  const addCount = entries.filter(e => e.method === 'POST').length;
  const deleteCount = entries.filter(e => e.method === 'DELETE').length;
  const changeCount = entries.length - addCount - deleteCount;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader eyebrow="SUPER ADMIN · SECURITY" title="Activity Log" desc="Every add, change and delete made by company admins and role users (HR, Registrar…).">
        <button type="button" className="secondary-btn" onClick={download} disabled={loading} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="download" size={14} /> Download Excel
        </button>
      </PageHeader>

      <section className="metrics" aria-label="Activity summary">
        <Metric icon={<Icon name="history" size={18} />} title="Loaded Events" value={String(entries.length)} trend={`${from} → ${to}`} tone="blue" />
        <Metric icon={<Icon name="plus" size={18} />} title="Additions" value={String(addCount)} trend="POST requests" tone="green" />
        <Metric icon={<Icon name="edit" size={18} />} title="Updates" value={String(changeCount)} trend="PUT / PATCH requests" tone="violet" />
        <Metric icon={<Icon name="trash" size={18} />} title="Deletions" value={String(deleteCount)} trend="DELETE requests" tone="amber" warning={deleteCount > 0} />
      </section>

      <section className="panel" style={{ overflow: 'hidden' }}>
        <div className="table-toolbar" style={{ flexWrap: 'wrap', gap: 12, alignItems: 'flex-end', background: '#f8fafc' }}>
          <div><span style={label}>From</span><input type="date" style={input} value={from} max={to} onChange={e => setFrom(e.target.value)} /></div>
          <div><span style={label}>To</span><input type="date" style={input} value={to} min={from} onChange={e => setTo(e.target.value)} /></div>
          <div>
            <span style={label}>Person</span>
            <select style={{ ...input, minWidth: 170 }} value={userId} onChange={e => setUserId(e.target.value)}>
              <option value="">Everyone</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <span style={label}>Page</span>
            <select style={input} value={page} onChange={e => setPage(e.target.value)}>
              <option value="">All pages</option>
              {PAGES.map(p => <option key={p}>{p}</option>)}
            </select>
          </div>
          <div style={{ flex: '1 1 220px', minWidth: 180 }}>
            <span style={label}>Search</span>
            <div className="inline-search" style={{ width: '100%', background: '#fff' }}>
              <Icon name="search" size={14} />
              <input placeholder="Name, action or value…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') load(false); }} />
            </div>
          </div>
          <button type="button" className="primary-btn" style={{ height: 36, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => load(false)} disabled={loading}>
            <Icon name="search" size={14} /> Search
          </button>
        </div>

        {error && <div className="device-alert error" style={{ margin: 12 }}><strong>{error}</strong></div>}
        <div className="responsive-table">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Person</th>
                <th>Page</th>
                <th>Action</th>
                <th style={{ textAlign: 'right', width: 90 }}>Details</th>
              </tr>
            </thead>
            <tbody>
              {!entries.length && (
                <tr><td colSpan={5} style={{ textAlign: 'center', padding: 36, color: '#64748b', fontSize: 13 }}>{loading ? 'Loading activity…' : 'No activity in this period.'}</td></tr>
              )}
              {entries.map(e => {
                const t = tone(e.method);
                return (
                  <Fragment key={e.id}>
                    <tr className="clickable-row" onClick={() => setOpen(open === e.id ? null : e.id)}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12, color: '#334155' }}>{fmt(e.at)}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 170 }}>
                          <span style={{ width: 30, height: 30, borderRadius: 8, background: 'linear-gradient(135deg, #eef2ff, #dbeafe)', color: '#1e3a8a', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 10.5, flexShrink: 0, border: '1px solid #e2e8f0' }}>
                            {getInitials(e.userName)}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ display: 'block', fontSize: 12.5, color: '#0f172a' }}>{e.userName}</strong>
                            <small style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 1 }}>{[e.accessRole || e.loginRole, e.company].filter(Boolean).join(' · ')}</small>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 999, background: '#f8fafc', border: '1px solid #e2e8f0', color: '#334155', fontSize: 11, fontWeight: 600 }}>
                          {e.page}
                        </span>
                      </td>
                      <td>
                        <span style={{ fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 6, background: t.bg, color: t.fg, marginRight: 8 }}>
                          {e.method === 'POST' ? 'ADD' : e.method === 'DELETE' ? 'DELETE' : 'CHANGE'}
                        </span>
                        <span style={{ fontSize: 12.5, color: '#1e293b' }}>{e.action}</span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <span style={{ fontSize: 12, color: '#382665', fontWeight: 600 }}>
                          {open === e.id ? 'Hide' : 'Details'}
                        </span>
                      </td>
                    </tr>
                    {open === e.id && (
                      <tr>
                        <td colSpan={5} style={{ background: '#faf9fd', padding: '12px 16px' }}>
                          <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 6 }}>{e.method} {e.path}{e.ip ? ` · IP ${e.ip}` : ''} · {e.userEmail}</div>
                          <pre style={{ margin: 0, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 320, overflow: 'auto', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 12 }}>
                            {pretty(e.details) || '—'}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {more && (
          <div style={{ padding: 14, textAlign: 'center', borderTop: '1px solid #e2e8f0' }}>
            <button type="button" className="secondary-btn" onClick={() => load(true)} disabled={loading}>{loading ? 'Loading…' : 'Load more'}</button>
          </div>
        )}
      </section>
    </div>
  );
}
