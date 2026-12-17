'use client';

import { FormEvent, useEffect, useMemo, useState } from 'react';
import { AnnouncementCategory, AnnouncementItem } from '@/app/types/hrm';
import { announcementShareText, getWhatsAppMode, openWhatsApp } from '@/app/lib/announcements/share';

type CompanyOption = { id: number; name: string };
type EmployeeOption = { id: number; name: string; code: string; hasEmail: boolean };
type EmailResult = { recipients: number; sent: number; failed: number; skipped: number; firstError: string | null } | null;

const inputStyle = { border: '1px solid #cbd5e1', borderRadius: 8, padding: '10px 12px', fontSize: 12.5, outline: 0, fontFamily: 'inherit' } as const;

export function AnnouncementForm({
  onAdd,
  close,
  flash,
}: {
  onAdd: (a: AnnouncementItem) => void;
  close: () => void;
  flash: (s: string) => void;
}) {
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [category, setCategory] = useState<AnnouncementCategory>('General');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [companyChoice, setCompanyChoice] = useState<string>(''); // company id, or 'all'
  const [who, setWho] = useState<'company' | 'department' | 'branch' | 'employees'>('company');
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const [selectedDept, setSelectedDept] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');
  const [loadingEmployees, setLoadingEmployees] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const [empSearch, setEmpSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [showInPortal, setShowInPortal] = useState(true);
  const [sendEmail, setSendEmail] = useState(true);
  const [isPinned, setIsPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [emailProgress, setEmailProgress] = useState<{ total: number; sent: number; failed: number; skipped: number; processed: number } | null>(null);
  const [error, setError] = useState('');
  const [published, setPublished] = useState<{ item: any; email: EmailResult } | null>(null);

  // Companies this admin may publish to (super admin: all; company admin: own).
  useEffect(() => {
    fetch('/api/companies', { cache: 'no-store' })
      .then(r => r.json() as Promise<{ companies?: { id: number; name: string; isActive?: boolean }[] }>)
      .then(d => {
        const list = (d.companies || []).filter(c => c.isActive !== false).map(c => ({ id: Number(c.id), name: c.name }));
        setCompanies(list);
        if (list.length) setCompanyChoice(String(list[0].id));
      })
      .catch(() => setError('Companies could not be loaded.'));
  }, []);

  const allCompanies = companyChoice === 'all';
  const companyId = allCompanies ? null : Number(companyChoice) || null;
  const companyName = allCompanies ? 'All companies' : companies.find(c => c.id === companyId)?.name || '';

  // Employees, departments, and branches of the chosen company.
  useEffect(() => {
    setPicked([]);
    setEmployees([]);
    setDepartments([]);
    setBranches([]);
    setSelectedDept('');
    setSelectedBranch('');
    if (who === 'company' || !companyId) return;
    setLoadingEmployees(true);
    fetch(`/api/announcements?view=recipients&companyId=${companyId}`, { cache: 'no-store' })
      .then(r => r.json() as Promise<{ employees?: EmployeeOption[]; departments?: string[]; branches?: string[]; error?: string }>)
      .then(d => {
        if (d.error) setError(d.error);
        setEmployees(d.employees || []);
        const depts = d.departments || [];
        const brs = d.branches || [];
        setDepartments(depts);
        setBranches(brs);
        if (depts.length) setSelectedDept(depts[0]);
        if (brs.length) setSelectedBranch(brs[0]);
      })
      .catch(() => setError('Recipient options could not be loaded.'))
      .finally(() => setLoadingEmployees(false));
  }, [who, companyId]);

  useEffect(() => {
    if (allCompanies && who !== 'company') setWho('company');
  }, [allCompanies, who]);

  const shownEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return q ? employees.filter(e => `${e.name} ${e.code}`.toLowerCase().includes(q)) : employees;
  }, [employees, empSearch]);

  const togglePick = (id: number) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setError('');
    if (!title.trim() || !body.trim()) return setError('Please write a title and a message.');
    if (!companyChoice) return setError('Please choose a company.');
    if (who === 'department' && !selectedDept) return setError('Please select a department.');
    if (who === 'branch' && !selectedBranch) return setError('Please select a branch.');
    if (who === 'employees' && !picked.length) return setError('Please select at least one employee.');
    if (category === 'Office Closure' && !startDate) return setError('Please enter the closure start date.');
    if (!showInPortal && !sendEmail) return setError('Choose at least one delivery option (Show in the HRM or Email it now).');

    setSaving(true);
    setEmailProgress(null);
    try {
      const res = await fetch('/api/announcements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          category,
          targetType: allCompanies ? 'all_companies' : who,
          companyId,
          department: who === 'department' ? selectedDept : undefined,
          branch: who === 'branch' ? selectedBranch : undefined,
          employeeIds: who === 'employees' ? picked : [],
          isOfficeClosure: category === 'Office Closure',
          startDate: category === 'Office Closure' ? startDate : null,
          endDate: category === 'Office Closure' ? endDate || startDate : null,
          isPinned,
          showInPortal,
          sendEmail,
          deferEmail: sendEmail,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as any;
      if (!res.ok) throw new Error(data.error || 'Could not publish.');

      let latestAnn = data.announcement;
      let finalEmail = data.email || null;

      if (data.emailPending) {
        const total = Number(data.emailTotal || 0);
        setEmailProgress({ total, sent: 0, failed: 0, skipped: 0, processed: 0 });
        let offset = 0;
        const limit = 5;
        let done = false;
        while (!done) {
          const bRes = await fetch('/api/announcements', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'send_email_batch', id: latestAnn.dbId, offset, limit }),
          });
          const bData = (await bRes.json().catch(() => ({}))) as any;
          if (!bRes.ok) throw new Error(bData.error || 'Email delivery failed.');
          if (bData.announcement) latestAnn = bData.announcement;
          finalEmail = bData.email;
          const em = bData.email || {};
          setEmailProgress({
            total: Number(em.totalWithEmail ?? total),
            sent: Number(em.sent ?? 0),
            failed: Number(em.failed ?? 0),
            skipped: Number(em.skipped ?? 0),
            processed: Number(em.processed ?? 0),
          });
          offset = Number(em.processed ?? offset + limit);
          done = Boolean(em.done) || Number(em.totalWithEmail ?? 0) === 0;
        }
      }

      onAdd(latestAnn);
      setPublished({ item: latestAnn, email: finalEmail });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
      setEmailProgress(null);
    }
  };

  if (emailProgress) {
    const total = Math.max(1, emailProgress.total);
    const pct = Math.min(100, Math.round((emailProgress.processed / total) * 100));
    const left = Math.max(0, emailProgress.total - emailProgress.processed);
    const r = 34;
    const circ = 2 * Math.PI * r;
    const dashOffset = circ - (pct / 100) * circ;
    return (
      <div style={{ padding: '28px 16px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center' }}>
        <div style={{ position: 'relative', width: 88, height: 88 }}>
          <svg width="88" height="88" viewBox="0 0 88 88" style={{ transform: 'rotate(-90deg)' }}>
            <circle cx="44" cy="44" r={r} fill="none" stroke="#e2e8f0" strokeWidth="7" />
            <circle
              cx="44"
              cy="44"
              r={r}
              fill="none"
              stroke="#382665"
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 0.25s ease' }}
            />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontSize: 15, fontWeight: 800, color: '#382665' }}>
            {pct}%
          </div>
        </div>
        <div>
          <strong style={{ fontSize: 15, color: '#0f172a', display: 'block' }}>Announcement published — sending emails…</strong>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: '#475569' }}>
            <b>{emailProgress.sent}</b> sent · <b>{left}</b> left{emailProgress.failed > 0 ? ` · ${emailProgress.failed} failed` : ''} (of {emailProgress.total})
          </p>
        </div>
      </div>
    );
  }

  /* ---------------- after publishing: email result + WhatsApp share ---------------- */
  if (published) {
    const em = published.email;
    const share = (mode: 'app' | 'web') => {
      openWhatsApp(announcementShareText(published.item), mode);
      fetch('/api/announcements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: published.item.dbId, action: 'whatsapp_shared' }),
      }).catch(() => {});
      flash('WhatsApp is opening. Pick the group or chat and press send.');
    };
    return (
      <div className="form-grid">
        <div className="notice-box wide">
          <strong>✓ Published: {published.item.title}</strong>
          <p style={{ margin: '4px 0 0' }}>
            Visible now in the HRM for: {published.item.audience} · {published.item.company}.
          </p>
        </div>
        <div className="wide" style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
          {em == null ? (
            <span>✉ Email was not sent. You can send it later with the Email button on the notice.</span>
          ) : em.recipients === 0 ? (
            <span>✉ Nobody to email: no active employees in this audience.</span>
          ) : (
            <span style={{ color: em.failed ? '#b45309' : '#15803d' }}>
              ✉ Email: {em.sent} sent{em.failed ? `, ${em.failed} failed` : ''}{em.skipped ? `, ${em.skipped} without an email address` : ''}.
              {em.firstError ? <div style={{ color: '#64748b' }}>First error: {em.firstError}</div> : null}
            </span>
          )}
        </div>
        <div className="wide" style={{ borderTop: '1px solid #f1f5f9', paddingTop: 10 }}>
          <strong style={{ fontSize: 12.5 }}>Share on WhatsApp (optional)</strong>
          <p style={{ margin: '4px 0 8px', fontSize: 12, color: '#64748b' }}>
            Opens WhatsApp with the message already typed. Choose the group or chat, then press send.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={getWhatsAppMode() === 'app' ? 'primary-btn' : 'secondary-btn'} onClick={() => share('app')}>
              💻 WhatsApp app on this PC
            </button>
            <button type="button" className={getWhatsAppMode() === 'web' ? 'primary-btn' : 'secondary-btn'} onClick={() => share('web')}>
              🌐 WhatsApp Web
            </button>
          </div>
        </div>
        <div className="modal-footer wide" style={{ padding: '12px 0 0', marginTop: 10 }}>
          <button type="button" className="primary-btn" onClick={close}>Done</button>
        </div>
      </div>
    );
  }

  /* ---------------- the form ---------------- */
  return (
    <>
      <div className="form-step-banner">
        <div className="form-step-icon">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11l18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Publish announcement</div>
          <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>
            Target specific companies or employees and optionally send via email.
          </div>
        </div>
      </div>
      <form className="form-grid" onSubmit={submit}>
      <label className="field">
        <span>Category *</span>
        <select value={category} onChange={e => setCategory(e.target.value as AnnouncementCategory)}>
          <option value="General">General Notice</option>
          <option value="Office Closure">Office Closure / Holidays</option>
          <option value="Policy">Policy Update</option>
          <option value="Birthday">Birthday</option>
          <option value="Salary Increment">Salary Increment</option>
          <option value="Other">Other</option>
        </select>
      </label>

      <label className="field">
        <span>Company *</span>
        <select value={companyChoice} onChange={e => setCompanyChoice(e.target.value)} disabled={!companies.length}>
          {!companies.length && <option value="">Loading…</option>}
          {companies.length > 1 && <option value="all">All companies</option>}
          {companies.map(c => (
            <option key={c.id} value={String(c.id)}>{c.name}</option>
          ))}
        </select>
      </label>

      <div className="field wide">
        <span>Send to *</span>
        <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
          {[
            { id: 'company' as const, label: allCompanies ? 'All active employees (all companies)' : `All active employees (${companyName || 'company'})`, disabled: false },
            { id: 'department' as const, label: 'By department', disabled: allCompanies },
            { id: 'branch' as const, label: 'By branch', disabled: allCompanies },
            { id: 'employees' as const, label: 'Selected employees', disabled: allCompanies },
          ].map(opt => {
            const active = who === opt.id;
            return (
              <label
                key={opt.id}
                className="check-row"
                style={{
                  cursor: opt.disabled ? 'not-allowed' : 'pointer',
                  opacity: opt.disabled ? 0.45 : 1,
                  padding: '7px 12px',
                  borderRadius: 8,
                  border: `1px solid ${active ? '#2563eb' : '#cbd5e1'}`,
                  background: active ? '#eff6ff' : '#fff',
                  color: active ? '#1d4ed8' : '#334155',
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  transition: 'all 0.15s ease',
                }}
              >
                <input
                  type="radio"
                  name="who"
                  disabled={opt.disabled}
                  checked={active}
                  onChange={() => setWho(opt.id)}
                />
                <span style={{ fontSize: 'inherit', fontWeight: 'inherit', color: 'inherit' }}>{opt.label}</span>
              </label>
            );
          })}
        </div>
      </div>

      {who === 'department' && !allCompanies && (
        <label className="field wide">
          <span>Target department *</span>
          {loadingEmployees ? (
            <div style={{ fontSize: 12.5, color: '#64748b', padding: '8px 0' }}>Loading departments…</div>
          ) : !departments.length ? (
            <div style={{ fontSize: 12.5, color: '#b45309', padding: '8px 0' }}>No departments found for active employees in this company.</div>
          ) : (
            <select style={inputStyle} value={selectedDept} onChange={e => setSelectedDept(e.target.value)}>
              {departments.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          )}
        </label>
      )}

      {who === 'branch' && !allCompanies && (
        <label className="field wide">
          <span>Target branch *</span>
          {loadingEmployees ? (
            <div style={{ fontSize: 12.5, color: '#64748b', padding: '8px 0' }}>Loading branches…</div>
          ) : !branches.length ? (
            <div style={{ fontSize: 12.5, color: '#b45309', padding: '8px 0' }}>No branches found for active employees in this company.</div>
          ) : (
            <select style={inputStyle} value={selectedBranch} onChange={e => setSelectedBranch(e.target.value)}>
              {branches.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          )}
        </label>
      )}

      {who === 'employees' && !allCompanies && (
        <div className="field wide">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span>Employees ({picked.length} selected)</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="secondary-btn" style={{ fontSize: 11, padding: '3px 8px' }} onClick={() => setPicked(shownEmployees.map(e => e.id))}>
                Select shown
              </button>
              <button type="button" className="secondary-btn" style={{ fontSize: 11, padding: '3px 8px' }} onClick={() => setPicked([])}>
                Clear
              </button>
            </div>
          </div>
          <input placeholder="Search name or code…" value={empSearch} onChange={e => setEmpSearch(e.target.value)} style={{ ...inputStyle, marginTop: 6 }} />
          <div style={{ maxHeight: 190, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 7, marginTop: 6, padding: 4 }}>
            {loadingEmployees ? (
              <p style={{ fontSize: 12, margin: 8 }}>Loading…</p>
            ) : shownEmployees.length === 0 ? (
              <p style={{ fontSize: 12, margin: 8, color: '#64748b' }}>No active employees found.</p>
            ) : (
              shownEmployees.map(e => (
                <label key={e.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', fontSize: 12.5, cursor: 'pointer' }}>
                  <input type="checkbox" checked={picked.includes(e.id)} onChange={() => togglePick(e.id)} />
                  <span>{e.name}</span>
                  <span style={{ color: '#94a3b8' }}>{e.code}</span>
                  {!e.hasEmail && <span style={{ marginLeft: 'auto', fontSize: 10.5, color: '#b45309' }}>no email</span>}
                </label>
              ))
            )}
          </div>
        </div>
      )}

      <label className="field wide">
        <span>Title *</span>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Office closed on Friday for Eid" maxLength={200} required />
      </label>

      <label className="field wide">
        <span>Message *</span>
        <textarea rows={5} value={body} onChange={e => setBody(e.target.value)} placeholder="Write the full announcement…" style={inputStyle} maxLength={5000} required />
      </label>

      {category === 'Office Closure' && (
        <>
          <label className="field">
            <span>Closure start date *</span>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} />
          </label>
          <label className="field">
            <span>Closure end date</span>
            <input type="date" value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} />
          </label>
          <p className="wide" style={{ margin: 0, fontSize: 11.5, color: '#92400e' }}>
            This notice only informs people. To make these days paid in attendance and payroll, also add them on the Holidays page.
          </p>
        </>
      )}

      <div className="field wide">
        <span>Delivery</span>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6, fontSize: 12.5 }}>
          <label className="check-row" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={showInPortal} onChange={e => setShowInPortal(e.target.checked)} />
            <strong>🖥 Show in the HRM (admin page and each employee&apos;s portal)</strong>
          </label>
          <label className="check-row" style={{ cursor: 'pointer' }}>
            <input type="checkbox" checked={sendEmail} onChange={e => setSendEmail(e.target.checked)} />
            <strong>✉ Email it now (from the company's own sender)</strong>
          </label>
          <span style={{ fontSize: 11.5, color: '#64748b' }}>📲 WhatsApp: after publishing you'll get a button that opens WhatsApp with the message ready; you pick the group or chat.</span>
        </div>
      </div>

      <label className="check-row wide">
        <input type="checkbox" checked={isPinned} onChange={e => setIsPinned(e.target.checked)} />
        <strong>Pin to top</strong>
      </label>

      {error && (
        <p className="wide" style={{ margin: 0, color: '#b91c1c', fontSize: 12.5 }}>
          {error}
        </p>
      )}

      <div className="modal-footer wide" style={{ padding: '12px 0 0', marginTop: 10 }}>
        <button type="button" className="secondary-btn" onClick={close} disabled={saving}>
          Cancel
        </button>
        <button type="submit" className="primary-btn" disabled={saving || !companies.length}>
          {saving ? (sendEmail ? 'Publishing & emailing…' : 'Publishing…') : 'Publish'}
        </button>
      </div>
    </form>
    </>
  );
}
