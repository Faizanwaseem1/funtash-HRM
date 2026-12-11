'use client';

import { useState } from 'react';
import { INACTIVE_REASONS, RATING_LABELS, type Inactivation } from '@/app/lib/employees/inactivation';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());

/**
 * Asked whenever an employee (or several) is marked inactive.
 * Reason, performance rating and performance notes are required; they are saved in the status history.
 */
export function InactivationModal({
  names,
  busy = false,
  onCancel,
  onConfirm,
}: {
  names: string[];
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (info: Inactivation) => void;
}) {
  const [reason, setReason] = useState('');
  const [lastWorkingDay, setLastWorkingDay] = useState(today());
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  // "Other" asks for the reason in its own small dialog.
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState('');
  const [otherDraft, setOtherDraft] = useState('');

  const submit = () => {
    if (!reason) return setError('Choose the reason.');
    if (reason === 'Other' && !otherText.trim()) { setOtherDraft(''); setOtherOpen(true); return; }
    if (!rating) return setError('Give a performance rating.');
    if (!notes.trim()) return setError('Write a few words about the employee\'s performance.');
    onConfirm({ reason: reason === 'Other' ? `Other: ${otherText.trim()}` : reason, lastWorkingDay, rating, notes: notes.trim() });
  };

  const shown = hover || rating;
  const title = names.length === 1 ? names[0] : `${names.length} employees`;

  return (
    <div className="modal-backdrop" style={{ zIndex: 10000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onCancel(); }}>
      <div className="modal" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">MARK INACTIVE</p>
            <h2 style={{ fontSize: 17 }}>{title}</h2>
            {names.length > 1 && (
              <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>
                The same reason and notes are saved for each selected employee.
              </p>
            )}
          </div>
          <button type="button" className="modal-close-btn" onClick={onCancel} disabled={busy}>×</button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <span style={label}>Reason *</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {INACTIVE_REASONS.map(r => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setReason(r);
                    setError('');
                    if (r === 'Other') { setOtherDraft(otherText); setOtherOpen(true); }
                  }}
                  style={{
                    ...chip,
                    background: reason === r ? '#382665' : '#fff',
                    color: reason === r ? '#fff' : '#334155',
                    borderColor: reason === r ? '#382665' : '#cbd5e1',
                  }}
                >
                  {r === 'Other' && reason === 'Other' && otherText ? `Other: ${otherText.length > 28 ? otherText.slice(0, 28) + '…' : otherText}` : r}
                </button>
              ))}
            </div>
            {reason === 'Other' && otherText && (
              <button type="button" onClick={() => { setOtherDraft(otherText); setOtherOpen(true); }}
                style={{ marginTop: 6, border: 0, background: 'none', color: '#2563eb', cursor: 'pointer', fontSize: 12, padding: 0 }}>
                Edit reason
              </button>
            )}
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 220 }}>
            <span style={label}>Last working day</span>
            <input type="date" value={lastWorkingDay} max={today()} onChange={e => setLastWorkingDay(e.target.value)} style={input} />
          </label>

          <div>
            <span style={label}>Performance rating *</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }} onMouseLeave={() => setHover(0)}>
              {[1, 2, 3, 4, 5].map(n => (
                <button
                  key={n}
                  type="button"
                  aria-label={`${n} – ${RATING_LABELS[n]}`}
                  onMouseEnter={() => setHover(n)}
                  onClick={() => { setRating(n); setError(''); }}
                  style={{ border: 0, background: 'none', cursor: 'pointer', fontSize: 26, lineHeight: 1, padding: 2, color: n <= shown ? '#f59e0b' : '#e2e8f0' }}
                >
                  ★
                </button>
              ))}
              <span style={{ marginLeft: 8, fontSize: 13, fontWeight: 600, color: shown ? '#0f172a' : '#94a3b8' }}>
                {shown ? RATING_LABELS[shown] : 'Not rated'}
              </span>
            </div>
          </div>

          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={label}>Performance details *</span>
            <textarea
              rows={4}
              value={notes}
              maxLength={2000}
              onChange={e => { setNotes(e.target.value); setError(''); }}
              placeholder="Work quality, attendance, attitude, achievements, any issues…"
              style={{ ...input, height: 'auto', padding: '10px 12px', resize: 'vertical', fontFamily: 'inherit' }}
            />
          </label>

          <div style={{ fontSize: 12, color: '#64748b', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '9px 12px' }}>
            Their records stay in the system. They are left out of attendance and the daily report, and their portal login is turned off.
          </div>

          {error && <div style={{ color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" onClick={submit} disabled={busy} style={{ background: '#dc2626', borderColor: '#dc2626' }}>
            {busy ? 'Saving…' : 'Mark inactive'}
          </button>
        </div>
      </div>
        {otherOpen && (
          <div className="modal-backdrop" style={{ zIndex: 10001 }} onMouseDown={e => { if (e.currentTarget === e.target) setOtherOpen(false); }}>
            <div className="modal" style={{ maxWidth: 440 }}>
              <div className="modal-header">
                <div>
                  <p className="eyebrow">OTHER REASON</p>
                  <h2 style={{ fontSize: 16 }}>Why is the employee being marked inactive?</h2>
                </div>
                <button type="button" className="modal-close-btn" onClick={() => setOtherOpen(false)}>×</button>
              </div>
              <div className="modal-body">
                <textarea
                  autoFocus
                  rows={3}
                  maxLength={190}
                  value={otherDraft}
                  onChange={e => setOtherDraft(e.target.value)}
                  placeholder="e.g. Moved abroad, long medical leave, transferred to partner company…"
                  style={{ ...input, height: 'auto', padding: '10px 12px', resize: 'vertical', fontFamily: 'inherit' }}
                />
              </div>
              <div className="modal-footer">
                <button type="button" className="secondary-btn" onClick={() => { setOtherOpen(false); if (!otherText) setReason(''); }}>Cancel</button>
                <button type="button" className="primary-btn" disabled={!otherDraft.trim()}
                  onClick={() => { setOtherText(otherDraft.trim()); setOtherOpen(false); setError(''); }}>
                  Save reason
                </button>
              </div>
            </div>
          </div>
        )}

    </div>
  );
}

const label: React.CSSProperties = { display: 'block', fontSize: 11.5, fontWeight: 700, color: '#475569', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '.03em' };
const chip: React.CSSProperties = { padding: '6px 12px', borderRadius: 999, border: '1px solid #cbd5e1', fontSize: 12.5, fontWeight: 600, cursor: 'pointer' };
const input: React.CSSProperties = { height: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 13, background: '#fff', boxSizing: 'border-box', width: '100%' };
