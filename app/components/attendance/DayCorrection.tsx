'use client';

/**
 * "Correct this day" panel (Employee Inspector → click a day).
 * HR can mark the day present (paid in full) or set the check-in / check-out times, with a reason.
 * Saved on the server (/api/attendance/corrections); payroll, reports and exports use it immediately.
 */
import { useEffect, useState, type CSSProperties } from 'react';

export type DayCorrectionInfo = {
  kind: 'present' | 'times';
  checkIn: string | null;
  checkOut: string | null;
  reason: string;
  by: string | null;
  at: number | null;
};

const toHHMM = (label?: string) => {
  // "09:13 AM" → "09:13", "06:02 PM" → "18:02"
  if (!label) return '';
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)?$/i.exec(label.trim());
  if (!m) return '';
  let h = Number(m[1]);
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2]}`;
};

/** Time picker with plain dropdowns (Hour / Minute / AM-PM). Value is 'HH:MM' (24h) or '' when not set.
 *  Replaces <input type="time">, which silently stays EMPTY when AM/PM is not chosen. */
function TimeSelect({ value, onChange, quick }: { value: string; onChange: (v: string) => void; quick: { label: string; value: string }[] }) {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  const h24 = m ? Number(m[1]) : null;
  const min = m ? m[2] : '';
  const ap = h24 == null ? '' : h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 == null ? '' : String(h24 % 12 === 0 ? 12 : h24 % 12);
  const build = (h: string, mi: string, a: string) => {
    if (!h) return onChange('');
    let hh = Number(h) % 12;
    if ((a || 'AM') === 'PM') hh += 12;
    onChange(`${String(hh).padStart(2, '0')}:${mi || '00'}`);
  };
  const sel: CSSProperties = { height: 36, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 8px', fontSize: 13, background: '#fff' };
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      <select style={sel} value={h12} onChange={e => build(e.target.value, min, ap)} aria-label="Hour">
        <option value="">Hour</option>
        {Array.from({ length: 12 }, (_, i) => String(i + 1)).map(h => <option key={h} value={h}>{h}</option>)}
      </select>
      <span>:</span>
      <select style={sel} value={min} onChange={e => build(h12 || '12', e.target.value, ap)} aria-label="Minute">
        <option value="">Min</option>
        {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0')).map(x => <option key={x} value={x}>{x}</option>)}
      </select>
      <select style={sel} value={ap} onChange={e => build(h12 || '12', min, e.target.value)} aria-label="AM or PM">
        <option value="">AM/PM</option>
        <option value="AM">AM</option>
        <option value="PM">PM</option>
      </select>
      {quick.map(q => (
        <button key={q.value} type="button" className="secondary-btn" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => onChange(q.value)}>
          {q.label}
        </button>
      ))}
      {value && (
        <button type="button" className="secondary-btn" style={{ fontSize: 11.5, padding: '4px 8px', color: '#b91c1c' }} onClick={() => onChange('')}>
          Clear
        </button>
      )}
    </div>
  );
}

const to12 = (hhmm: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return '';
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
};

export function DayCorrection({
  employeeId,
  employeeName,
  date,
  status,
  machineIn,
  machineOut,
  correction,
  flash,
  onSaved,
}: {
  employeeId: number;
  employeeName: string;
  date: string;
  status: string;
  machineIn?: string;
  machineOut?: string;
  correction: DayCorrectionInfo | null;
  flash: (s: string) => void;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'present' | 'times'>(correction?.kind || 'present');
  const [checkIn, setCheckIn] = useState(correction?.checkIn || toHHMM(machineIn));
  const [checkOut, setCheckOut] = useState(correction?.checkOut || toHHMM(machineOut));
  const [reason, setReason] = useState(correction?.reason || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [fields, setFields] = useState<Record<string, string>>({});

  // Reset only when the DAY or its saved correction really changes. The Employee Inspector refreshes
  // every minute with fresh objects; depending on the object itself would close the form while HR types.
  const correctionKey = correction
    ? `${correction.kind}|${correction.checkIn ?? ''}|${correction.checkOut ?? ''}|${correction.reason}|${correction.at ?? ''}`
    : '';
  useEffect(() => {
    setOpen(false);
    setKind(correction?.kind || 'present');
    setCheckIn(correction?.checkIn || toHHMM(machineIn));
    setCheckOut(correction?.checkOut || toHHMM(machineOut));
    setReason(correction?.reason || '');
    setError('');
    setFields({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId, date, correctionKey]);

  // New machine punches arriving while the form is closed: keep the suggested times current.
  useEffect(() => {
    if (open || correction) return;
    setCheckIn(toHHMM(machineIn));
    setCheckOut(toHHMM(machineOut));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [machineIn, machineOut]);

  if (status === 'Upcoming') return null;

  const save = async () => {
    setError('');
    setFields({});
    if (kind === 'times') {
      // Make sure the day will really be complete after this correction.
      const finalIn = checkIn || toHHMM(machineIn);
      const finalOut = checkOut || toHHMM(machineOut);
      const f: Record<string, string> = {};
      if (!finalIn) f.checkIn = 'There is no check-in on the machine. Choose the check-in time.';
      if (!finalOut) f.checkOut = 'There is no check-out on the machine. Choose the check-out time (hour, minute and AM/PM).';
      if (finalIn && finalOut && finalOut <= finalIn) f.checkOut = `Check-out (${to12(finalOut)}) must be after check-in (${to12(finalIn)}). Check AM/PM.`;
      if (Object.keys(f).length) {
        setFields(f);
        setError('Please complete the highlighted times.');
        return;
      }
    }
    setBusy('save');
    try {
      const res = await fetch('/api/attendance/corrections', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          employeeId, date, kind,
          // Keep the machine's time for the side HR did not change, so both are always saved.
          checkIn: kind === 'times' ? checkIn || toHHMM(machineIn) || null : null,
          checkOut: kind === 'times' ? checkOut || toHHMM(machineOut) || null : null,
          reason,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string; fields?: Record<string, string> };
      if (!res.ok) {
        if (data.fields) setFields(data.fields);
        throw new Error(res.status === 401 ? 'Your session has expired. Please log in again.' : data.error || `HTTP ${res.status}`);
      }
      flash(data.message || 'Attendance corrected.');
      setOpen(false);
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!window.confirm(`Remove the HR correction for ${date}? The machine's punches will apply again.`)) return;
    setBusy('remove');
    setError('');
    try {
      const res = await fetch(`/api/attendance/corrections?employeeId=${employeeId}&date=${date}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      flash(data.message || 'Correction removed.');
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const box: CSSProperties = {
    marginTop: 12, border: '1px solid #c7d2fe', background: '#f8faff', borderRadius: 12, padding: '12px 14px', width: '100%',
  };

  return (
    <div style={box}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13 }}>
          {correction ? (
            <>
              <b style={{ color: '#4338ca' }}>✎ Corrected by HR</b>{' '}
              <span style={{ color: '#334155' }}>
                {correction.kind === 'present'
                  ? '— marked present (paid in full)'
                  : `— times set${correction.checkIn ? `: in ${correction.checkIn}` : ''}${correction.checkOut ? `, out ${correction.checkOut}` : ''}`}
              </span>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                Reason: {correction.reason}{correction.by ? ` · by ${correction.by}` : ''}
                {correction.at ? ` · ${new Date(correction.at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' })}` : ''}
              </div>
            </>
          ) : (
            <span style={{ color: '#334155' }}>
              <b>HR correction</b> — forgot to punch, official duty, wrong machine time? Correct {employeeName.split(' ')[0]}&apos;s {date}.
            </span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {correction && (
            <button type="button" className="secondary-btn" style={{ fontSize: 12, padding: '5px 10px', color: '#b91c1c' }} disabled={busy !== ''} onClick={remove}>
              {busy === 'remove' ? 'Removing…' : 'Remove correction'}
            </button>
          )}
          <button type="button" className="primary-btn" style={{ fontSize: 12, padding: '5px 12px' }} disabled={busy !== ''} onClick={() => setOpen(v => !v)}>
            {open ? 'Cancel' : correction ? 'Change correction' : '✎ Correct this day'}
          </button>
        </div>
      </div>

      {open && (
        <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {([
              ['present', '✓ Mark present', 'Paid in full, no late / half-day / absent charge'],
              ['times', '🕘 Set check-in / check-out', 'Use these times instead of the machine; judged normally'],
            ] as const).map(([k, title, hint]) => (
              <label key={k} style={{
                flex: '1 1 220px', display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 10, cursor: 'pointer',
                border: `1px solid ${kind === k ? '#4f46e5' : '#e2e8f0'}`, background: kind === k ? '#eef2ff' : '#fff',
              }}>
                <input type="radio" name="corr-kind" checked={kind === k} onChange={() => setKind(k)} style={{ marginTop: 3 }} />
                <span>
                  <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{title}</span>
                  <span style={{ display: 'block', fontSize: 11.5, color: '#64748b' }}>{hint}</span>
                </span>
              </label>
            ))}
          </div>

          {kind === 'times' && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div className={`field ${fields.checkIn ? 'has-error' : ''}`} style={{ flex: '1 1 300px' }}>
                <span>Check-in {machineIn ? `(machine: ${machineIn})` : '(machine: none)'}</span>
                <TimeSelect value={checkIn} onChange={setCheckIn} quick={[{ label: '9:00 AM', value: '09:00' }]} />
                {fields.checkIn && <small style={{ color: '#b91c1c' }}>{fields.checkIn}</small>}
              </div>
              <div className={`field ${fields.checkOut ? 'has-error' : ''}`} style={{ flex: '1 1 300px' }}>
                <span>Check-out {machineOut ? `(machine: ${machineOut})` : '(machine: none)'}</span>
                <TimeSelect value={checkOut} onChange={setCheckOut} quick={[{ label: '6:00 PM', value: '18:00' }]} />
                {fields.checkOut && <small style={{ color: '#b91c1c' }}>{fields.checkOut}</small>}
              </div>
            </div>
          )}

          <label className={`field ${fields.reason ? 'has-error' : ''}`}>
            <span>Reason (required, kept in the history)</span>
            <input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Forgot to punch out — confirmed by team lead" maxLength={300} />
            {fields.reason && <small>{fields.reason}</small>}
          </label>

          {error && (
            <p style={{ margin: 0, fontSize: 12, color: '#b91c1c', background: '#fff1f0', border: '1px solid #f4ceca', borderRadius: 8, padding: '8px 10px' }}>
              {error}
            </p>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="primary-btn" disabled={busy !== ''} onClick={save}>
              {busy === 'save' ? 'Saving…' : 'Save correction'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
