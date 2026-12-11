'use client';

import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/app/lib/leave/csrf-client';
import { DEFAULT_PAYROLL_POLICY, type PayrollPolicy } from '@/app/lib/payroll/policy';

type Option = {
  id: number;
  designationId: number | null;
  name: string;
  kind: 'allowance' | 'deduction' | 'tax';
  amountType: 'fixed' | 'percent';
  value: number;
  isTaxable: boolean;
  isActive: boolean;
};
type Designation = { id: number; name: string };
type Audit = { action: string; reason: string; changedBy: string | null; createdAt: number };
type Draft = Omit<Option, 'id' | 'designationId'> & { id: number | null; designationId: number | '' };
const blankOption: Draft = { id: null, designationId: '', name: '', kind: 'allowance', amountType: 'fixed', value: 0, isTaxable: false, isActive: true };

/* Last saved settings per company, kept in this browser so the form opens instantly with the real values. */
type Cached = { policy: PayrollPolicy; options: Option[]; designations: Designation[]; audit: Audit[] };
const cacheKey = (companyId: number) => `hrm_payroll_settings_${companyId}`;
const readCache = (companyId: number): Cached | null => {
  try { const raw = localStorage.getItem(cacheKey(companyId)); return raw ? (JSON.parse(raw) as Cached) : null; } catch { return null; }
};
const writeCache = (companyId: number, c: Cached) => {
  try { localStorage.setItem(cacheKey(companyId), JSON.stringify(c)); } catch { /* ignore */ }
};

export function PayrollSettings({ companyId, companyName, onClose, onSaved }: {
  companyId: number;
  companyName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [cached] = useState(() => readCache(companyId));
  const [policy, setPolicy] = useState<PayrollPolicy>(cached?.policy ?? DEFAULT_PAYROLL_POLICY);
  const [options, setOptions] = useState<Option[]>(cached?.options ?? []);
  const [designations, setDesignations] = useState<Designation[]>(cached?.designations ?? []);
  const [audit, setAudit] = useState<Audit[]>(cached?.audit ?? []);
  // Show the form at once if this browser has the saved values; otherwise wait for the server (no fake defaults).
  const [ready, setReady] = useState(Boolean(cached));
  // Once the admin starts editing, a background refresh must not overwrite what they typed.
  const editing = useRef(false);
  const [draft, setDraft] = useState<Draft>(blankOption);
  const [reason, setReason] = useState('');
  const [policyReason, setPolicyReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setError('');
    const res = await apiFetch(`/api/payroll/settings?companyId=${companyId}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({})) as { policy?: PayrollPolicy; options?: Option[]; designations?: Designation[]; audit?: Audit[]; error?: string };
    if (!res.ok) throw new Error(data.error || 'Could not load payroll settings.');
    const fresh: Cached = {
      policy: data.policy ?? DEFAULT_PAYROLL_POLICY,
      options: data.options ?? [],
      designations: data.designations ?? [],
      audit: data.audit ?? [],
    };
    writeCache(companyId, fresh);
    if (!editing.current) setPolicy(fresh.policy);
    setOptions(fresh.options);
    setDesignations(fresh.designations);
    setAudit(fresh.audit);
    setReady(true);
  };

  useEffect(() => { load().catch(e => setError((e as Error).message)); }, [companyId]);

  const savePolicy = async () => {
    if (!policyReason.trim()) { setError('Enter why these company rules are changing.'); return; }
    setBusy(true); setError('');
    try {
      const res = await apiFetch('/api/payroll/settings', {
        method: 'PUT', body: JSON.stringify({ companyId, policy, reason: policyReason.trim() }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not save company rules.');
      setPolicyReason('');
      editing.current = false;
      await load();
      onSaved();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const saveOption = async () => {
    if (!draft.name.trim() || !reason.trim()) { setError('Enter a component name and a reason.'); return; }
    setBusy(true); setError('');
    try {
      const res = await apiFetch('/api/payroll/settings', {
        method: 'POST', body: JSON.stringify({ ...draft, designationId: draft.designationId || null, companyId, reason: reason.trim() }),
      });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not save salary component.');
      setDraft(blankOption); setReason(''); await load(); onSaved();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const edit = (option: Option) => setDraft({ ...option, designationId: option.designationId ?? '', value: Number(option.value) });
  const deactivate = async (option: Option) => {
    const why = window.prompt(`Why are you deactivating ${option.name}?`);
    if (!why?.trim()) return;
    setBusy(true); setError('');
    try {
      const res = await apiFetch('/api/payroll/settings', { method: 'POST', body: JSON.stringify({ ...option, companyId, reason: why.trim(), isActive: false }) });
      const data = await res.json().catch(() => ({})) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not deactivate component.');
      await load(); onSaved();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const field = { padding: '8px 9px', border: '1px solid #cbd5e1', borderRadius: 6, minWidth: 0 } as const;
  const update = <K extends keyof PayrollPolicy>(key: K, value: PayrollPolicy[K]) => { editing.current = true; setPolicy(p => ({ ...p, [key]: value })); };

  return <div className="modal-backdrop" style={{ zIndex: 10020 }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="modal" style={{ width: 'min(920px, 96vw)', maxHeight: '92vh', overflow: 'auto' }}>
      <div className="modal-header">
        <div><p className="eyebrow">COMPANY PAYROLL RULES</p><h2 style={{ margin: 0 }}>{companyName}</h2></div>
        <button type="button" className="modal-close-btn" onClick={onClose}>×</button>
      </div>
      <div className="modal-body" style={{ display: 'grid', gap: 18 }}>
        {error && <div className="device-alert error"><strong>Error</strong><span>{error}</span></div>}
        {!ready ? (
          !error && <p style={{ margin: 0, padding: '28px 0', textAlign: 'center', color: '#64748b', fontSize: 13 }}>Loading saved payroll rules…</p>
        ) : <>
        <section>
          <h3 style={{ margin: '0 0 10px' }}>Salary calculation and attendance shift</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(175px,1fr))', gap: 10 }}>
            <label className="field"><span>Salary divisor</span><select style={field} value={policy.divisorMode} onChange={e => update('divisorMode', e.target.value as PayrollPolicy['divisorMode'])}><option value="calendar">Calendar days in month</option><option value="fixed">Fixed days</option></select></label>
            {policy.divisorMode === 'fixed' && <label className="field"><span>Fixed divisor days</span><input style={field} type="number" min={1} max={366} value={policy.fixedDivisorDays} onChange={e => update('fixedDivisorDays', Number(e.target.value))} /></label>}
            <label className="field"><span>Shift starts</span><input style={field} type="time" value={policy.shiftStart} onChange={e => update('shiftStart', e.target.value)} /></label>
            <label className="field"><span>Shift ends</span><input style={field} type="time" value={policy.shiftEnd} onChange={e => update('shiftEnd', e.target.value)} /></label>
            <label className="field"><span>Late grace (minutes)</span><input style={field} type="number" min={0} max={240} value={policy.graceMinutes} onChange={e => update('graceMinutes', Number(e.target.value))} /></label>
            <label className="field"><span>Half-day cutoff</span><input style={field} type="time" value={policy.halfDayCutoff} onChange={e => update('halfDayCutoff', e.target.value)} /></label>
            <label className="field"><span>Half-day grace (minutes)</span><input style={field} type="number" min={0} max={240} value={policy.halfDayGraceMinutes} onChange={e => update('halfDayGraceMinutes', Number(e.target.value))} /></label>
            <label className="field"><span>Rounding</span><select style={field} value={policy.rounding} onChange={e => update('rounding', e.target.value as PayrollPolicy['rounding'])}><option value="nearest_rupee">Nearest rupee</option><option value="two_decimals">Two decimal places</option></select></label>
            <label className="field"><span>Overtime pay</span><select style={field} value={policy.overtimeEnabled ? 'on' : 'off'} onChange={e => update('overtimeEnabled', e.target.value === 'on')}><option value="off">Disabled</option><option value="on">Calculate from shift end</option></select></label>
            {policy.overtimeEnabled && <label className="field"><span>Overtime multiplier</span><input style={field} type="number" min={0} max={5} step="0.1" value={policy.overtimeMultiplier} onChange={e => update('overtimeMultiplier', Number(e.target.value))} /></label>}
          </div>
          <p style={{ fontSize: 12, color: '#64748b' }}>A shift end earlier than its start is treated as an overnight shift. Weekends and holidays remain paid. Overtime is off unless enabled here.</p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
            <label className="field" style={{ flex: 1 }}><span>Reason for policy change</span><input style={field} value={policyReason} onChange={e => setPolicyReason(e.target.value)} maxLength={200} placeholder="Required for the audit history" /></label>
            <button type="button" className="primary-btn" disabled={busy} onClick={savePolicy}>{busy ? 'Saving…' : 'Save payroll rules'}</button>
          </div>
        </section>

        <section>
          <h3 style={{ margin: '0 0 10px' }}>Allowances, deductions, and tax</h3>
          <p style={{ fontSize: 12, color: '#64748b' }}>Fixed amounts are rupees; percentages use basic salary, except tax percentages use taxable gross. Designation-specific components apply only to that designation.</p>
          <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead><tr>{['Name', 'Type', 'Scope', 'Value', 'Taxable', 'Actions'].map(v => <th key={v} style={{ textAlign: 'left', padding: 8, borderBottom: '1px solid #e2e8f0' }}>{v}</th>)}</tr></thead>
            <tbody>{options.map(option => <tr key={option.id} style={{ opacity: option.isActive ? 1 : .55 }}>
              <td style={{ padding: 8 }}>{option.name}{!option.isActive && ' (inactive)'}</td><td style={{ padding: 8 }}>{option.kind}</td>
              <td style={{ padding: 8 }}>{designations.find(d => d.id === option.designationId)?.name ?? 'All employees'}</td>
              <td style={{ padding: 8 }}>{option.amountType === 'percent' ? `${option.value}%` : `Rs ${Number(option.value).toLocaleString()}`}</td>
              <td style={{ padding: 8 }}>{option.isTaxable ? 'Yes' : 'No'}</td>
              <td style={{ padding: 8, whiteSpace: 'nowrap' }}><button type="button" className="secondary-btn" onClick={() => edit(option)} disabled={busy}>Edit</button>{option.isActive && <button type="button" className="secondary-btn" onClick={() => deactivate(option)} disabled={busy} style={{ marginLeft: 5 }}>Deactivate</button>}</td>
            </tr>)}</tbody>
          </table></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 8, marginTop: 12 }}>
            <label className="field"><span>Name</span><input style={field} value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} /></label>
            <label className="field"><span>Type</span><select style={field} value={draft.kind} onChange={e => setDraft(d => ({ ...d, kind: e.target.value as Draft['kind'] }))}><option value="allowance">Allowance</option><option value="deduction">Deduction</option><option value="tax">Tax</option></select></label>
            <label className="field"><span>Applies to</span><select style={field} value={draft.designationId} onChange={e => setDraft(d => ({ ...d, designationId: e.target.value ? Number(e.target.value) : '' }))}><option value="">All employees</option>{designations.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
            <label className="field"><span>Amount type</span><select style={field} value={draft.amountType} onChange={e => setDraft(d => ({ ...d, amountType: e.target.value as Draft['amountType'] }))}><option value="fixed">Fixed Rs</option><option value="percent">Percent</option></select></label>
            <label className="field"><span>Amount / percent</span><input style={field} type="number" min={0} max={draft.amountType === 'percent' ? 100 : undefined} value={draft.value} onChange={e => setDraft(d => ({ ...d, value: Number(e.target.value) }))} /></label>
            {draft.kind === 'allowance' && <label className="field" style={{ alignSelf: 'end' }}><span><input type="checkbox" checked={draft.isTaxable} onChange={e => setDraft(d => ({ ...d, isTaxable: e.target.checked }))} /> Taxable allowance</span></label>}
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginTop: 8 }}>
            <label className="field" style={{ flex: 1 }}><span>Reason for component change</span><input style={field} value={reason} onChange={e => setReason(e.target.value)} maxLength={200} /></label>
            <button type="button" className="primary-btn" disabled={busy} onClick={saveOption}>{busy ? 'Saving…' : draft.id ? 'Update component' : 'Add component'}</button>
            {draft.id && <button type="button" className="secondary-btn" onClick={() => setDraft(blankOption)}>Cancel edit</button>}
          </div>
        </section>

        <section>
          <h3 style={{ margin: '0 0 8px' }}>Recent rule changes</h3>
          {audit.length === 0 ? <p style={{ fontSize: 12, color: '#64748b' }}>No payroll rule changes recorded yet.</p> :
            <div style={{ display: 'grid', gap: 6 }}>{audit.slice(0, 8).map((entry, i) => <div key={`${entry.createdAt}-${i}`} style={{ padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 6, fontSize: 12 }}>
              <strong>{entry.action.replaceAll('_', ' ')}</strong> · {entry.changedBy || 'Unknown user'} · {new Date(entry.createdAt).toLocaleString()}
              <div style={{ color: '#64748b', marginTop: 2 }}>{entry.reason}</div>
            </div>)}</div>}
        </section>
        </>}
      </div>
      <div className="modal-footer"><button type="button" className="secondary-btn" onClick={onClose}>Close</button></div>
    </section>
  </div>;
}
