'use client';

import { useEffect, useState } from 'react';
import { LOAN_REASONS, SUPPORT_REASONS } from '@/app/lib/payroll/loans';
import { StatusBadge, useConfirm } from '@/app/components/common/ui-kit';

type Loan = {
  id: number;
  kind: 'loan' | 'support' | string;
  repayable: boolean;
  amount: number;
  reason: string;
  installment: number;
  startMonth: string;
  disbursedOn: string | null;
  notes: string;
  status: 'active' | 'paused' | 'cancelled' | 'closed' | 'scheduled' | 'paid' | string;
  repaid: number;
  remaining: number;
  monthsLeft: number;
  createdAt: number;
  createdBy: string;
  repayments: { month: string; amount: number }[];
};

type Kind = 'loan' | 'support';

const rs = (n: number) => `Rs ${(Number(n) || 0).toLocaleString('en-PK', { maximumFractionDigits: 2 })}`;
const pkMonth = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
const monthLabel = (m: string) => {
  const [y, mo] = m.split('-').map(Number);
  return y && mo ? new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : m;
};
const STATUS: Record<string, { label: string; tone: 'good' | 'bad' | 'warn' | 'muted' | 'brand' }> = {
  active: { label: 'Deducting', tone: 'brand' },
  paused: { label: 'Not deducting', tone: 'warn' },
  pending: { label: 'Pending HR Review', tone: 'warn' },
  rejected: { label: 'Rejected', tone: 'bad' },
  closed: { label: 'Repaid', tone: 'good' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
  scheduled: { label: 'Scheduled', tone: 'brand' },
  paid: { label: 'Paid', tone: 'good' },
};
const emptyForm = () => ({ amount: '', installment: '', reason: '', startMonth: pkMonth(), disbursedOn: '', notes: '', repayable: false, deduct: true });

/**
 * Loans and support for one employee.
 *  - Loan / repayable support: installment deducted in payroll from the start month while "Deduct from salary" is Yes. No interest.
 *  - Non-repayable support (e.g. Welcome bonus): added to that month's salary, never repaid.
 * editable=false: read-only (Profile window, Employee Portal).
 */
export function EmployeeLoans({ employeeId, editable = false, self = false }: { employeeId?: number; editable?: boolean; self?: boolean }) {
  const [loans, setLoans] = useState<Loan[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [adding, setAdding] = useState<Kind | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [editInst, setEditInst] = useState<{ id: number; value: string } | null>(null);
  const [reviewing, setReviewing] = useState<{ id: number; mode: 'approve' | 'reject'; amount: string; installment: string; startMonth: string; deduct: boolean; notes: string } | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [confirm, confirmNode] = useConfirm();

  const url = self ? '/api/employees/loans' : `/api/employees/loans?employeeId=${employeeId}`;
  const load = async () => {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { loans?: Loan[]; error?: string };
      if (!res.ok) { setError(data.error || `Could not load loans (HTTP ${res.status}).`); setLoans([]); return; }
      setLoans(data.loans || []);
    } catch {
      setError('Could not load loans.');
      setLoans([]);
    }
  };
  useEffect(() => { setLoans(null); load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [employeeId, self]);

  const call = async (key: string, init: RequestInit, query = '') => {
    setBusy(key);
    setError('');
    try {
      const res = await fetch('/api/employees/loans' + query, { headers: { 'content-type': 'application/json' }, ...init });
      const data = (await res.json().catch(() => ({}))) as { loans?: Loan[]; error?: string };
      if (!res.ok) { setError(data.error || `Request failed (HTTP ${res.status}).`); return false; }
      if (data.loans) setLoans(data.loans);
      return true;
    } catch {
      setError('Could not reach the server.');
      return false;
    } finally {
      setBusy('');
    }
  };

  const repays = adding === 'loan' || form.repayable;
  const amount = Number(form.amount) || 0;
  const installment = Number(form.installment) || 0;
  const months = repays && amount > 0 && installment > 0 ? Math.ceil(amount / installment) : 0;

  const startAdding = (k: Kind) => {
    setForm(emptyForm());
    setAdding(k);
    setError('');
  };

  const create = async () => {
    if (!adding) return;
    if (!(amount > 0)) return setError('Enter the amount.');
    if (repays && (!(installment > 0) || installment > amount)) return setError('Installment must be above 0 and not more than the amount.');
    if (!form.reason) return setError('Choose a reason.');
    const ok = await call('create', {
      method: 'POST',
      body: JSON.stringify({ employeeId, kind: adding, ...form, repayable: adding === 'loan' ? true : form.repayable, amount, installment: repays ? installment : amount }),
    });
    if (ok) setAdding(null);
  };

  const list = loans || [];
  const deducting = list.filter(l => l.repayable && (l.status === 'active' || l.status === 'paused'));
  const outstanding = deducting.reduce((s, l) => s + l.remaining, 0);
  const monthly = list.filter(l => l.repayable && l.status === 'active').reduce((s, l) => s + Math.min(l.installment, l.remaining), 0);
  const supportGiven = list.filter(l => !l.repayable && l.status !== 'cancelled').reduce((s, l) => s + l.amount, 0);
  const reasons = adding === 'support' ? SUPPORT_REASONS : LOAN_REASONS;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Summary */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
        {[
          ['Outstanding', rs(outstanding), '#b91c1c'],
          ['Monthly deduction', rs(monthly), '#382665'],
          ['Support (not repaid)', rs(supportGiven), '#15803d'],
        ].map(([l, v, c]) => (
          <div key={l} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '.04em' }}>{l}</div>
            <div style={{ fontSize: 17, fontWeight: 800, color: c, marginTop: 2 }}>{loans === null ? '…' : v}</div>
          </div>
        ))}
      </div>

      {error && <div style={{ fontSize: 12.5, color: '#b91c1c', fontWeight: 600 }}>{error}</div>}

      {/* New loan / support (Admin) or Apply for Loan (Employee) */}
      {(editable || self) && !adding && (
        <div style={{ display: 'flex', gap: 8 }}>
          {editable && (
            <>
              <button type="button" className="primary-btn" onClick={() => startAdding('loan')}>New loan</button>
              <button type="button" className="secondary-btn" onClick={() => startAdding('support')}>New support</button>
            </>
          )}
          {self && !editable && (
            <button type="button" className="primary-btn" onClick={() => startAdding('loan')}>Apply for Loan</button>
          )}
        </div>
      )}
      {(editable || self) && adding && (
        <div style={{ border: '1px solid #d9d3ea', background: '#faf9fd', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <strong style={{ fontSize: 13.5, color: '#382665' }}>{self && !editable ? 'Apply for a Loan' : adding === 'loan' ? 'New loan' : 'New support'}</strong>

          {adding === 'support' && (
            <div>
              <span style={labelCss}>Does the employee repay it? *</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {[[false, 'No — added to salary'], [true, 'Yes — deducted monthly']].map(([v, l]) => (
                  <button key={String(v)} type="button" onClick={() => setForm({ ...form, repayable: v as boolean })} style={chipCss(form.repayable === v)}>{l as string}</button>
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Field label="Amount (Rs) *">
              <input type="number" min={1} value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} style={input} placeholder="e.g. 100000" />
            </Field>
            {repays && (
              <Field label="Monthly installment (Rs) *">
                <input type="number" min={1} value={form.installment} onChange={e => setForm({ ...form, installment: e.target.value })} style={input} placeholder="e.g. 10000" />
              </Field>
            )}
            <Field label={repays ? 'Deduct from (payroll month) *' : 'Add to salary of (payroll month) *'}>
              <input type="month" value={form.startMonth} onChange={e => setForm({ ...form, startMonth: e.target.value })} style={input} />
            </Field>
            {repays && editable && (
              <Field label="Paid to employee on">
                <input type="date" value={form.disbursedOn} onChange={e => setForm({ ...form, disbursedOn: e.target.value })} style={input} />
              </Field>
            )}
          </div>

          {repays && editable && (
            <div>
              <span style={labelCss}>Deduct from salary *</span>
              <div style={{ display: 'flex', gap: 6 }}>
                {[[true, 'Yes'], [false, 'No, not for now']].map(([v, l]) => (
                  <button key={String(v)} type="button" onClick={() => setForm({ ...form, deduct: v as boolean })} style={chipCss(form.deduct === v)}>{l as string}</button>
                ))}
              </div>
            </div>
          )}

          <div>
            <span style={labelCss}>Reason *</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {reasons.map(r => (
                <button key={r} type="button" onClick={() => setForm({ ...form, reason: r })} style={chipCss(form.reason === r)}>{r}</button>
              ))}
            </div>
          </div>
          <Field label="Notes">
            <textarea rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })}
              placeholder="Details, approval, agreement…" style={{ ...input, height: 'auto', padding: '8px 10px', fontFamily: 'inherit', resize: 'vertical' }} />
          </Field>
          <div style={{ fontSize: 12.5, color: '#334155' }}>
            {!repays
              ? <>Added to the <b>{monthLabel(form.startMonth)}</b> salary as support. Not repaid.</>
              : months > 0 && (
                <>Repaid in <b>{months} month{months === 1 ? '' : 's'}</b>, no interest — {monthLabel(form.startMonth)} to{' '}
                  <b>{monthLabel(addMonths(form.startMonth, months - 1))}</b>{form.deduct ? '' : ' (once deduction is switched on)'}.</>
              )}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="secondary-btn" onClick={() => setAdding(null)} disabled={busy === 'create'}>Cancel</button>
            <button type="button" className="primary-btn" onClick={create} disabled={busy === 'create'}>{busy === 'create' ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}

      {/* List */}
      {loans !== null && list.length === 0 && !adding && (
        <div style={{ textAlign: 'center', padding: '22px 12px', border: '1px dashed #cbd5e1', borderRadius: 12, color: '#64748b', fontSize: 13 }}>
          No loans or support recorded.
        </div>
      )}
      {list.map(l => {
        const st = STATUS[l.status] || STATUS.active;
        const isSupport = l.kind === 'support';
        const typeLabel = isSupport ? (l.repayable ? 'Support · repayable' : 'Support') : 'Loan';

        if (!l.repayable) {
          const canChange = editable && l.status === 'scheduled';
          return (
            <div key={l.id} style={card}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 15, color: '#0f172a' }}>{rs(l.amount)}</strong>
                    <span className="soft-tag" style={{ fontSize: 11 }}>{typeLabel}</span>
                    <span className="soft-tag" style={{ fontSize: 11 }}>{l.reason}</span>
                    <StatusBadge status={l.status} label={st.label} tone={st.tone} />
                  </div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                    {l.status === 'paid' ? 'Paid with' : 'Added to'} the {monthLabel(l.startMonth)} salary · not repaid
                  </div>
                </div>
              </div>
              {l.notes && <div style={{ fontSize: 12, color: '#475569', marginTop: 8, whiteSpace: 'pre-wrap' }}>{l.notes}</div>}
              {canChange && (
                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
                  <button type="button" className="danger-btn btn-sm" disabled={!!busy}
                    onClick={async () => {
                      if (await confirm({ title: 'Delete this support?', message: `${rs(l.amount)} will not be added to the ${monthLabel(l.startMonth)} salary.`, confirmLabel: 'Delete', danger: true })) {
                        call(`del-${l.id}`, { method: 'DELETE' }, `?id=${l.id}`);
                      }
                    }}>
                    Delete
                  </button>
                </div>
              )}
            </div>
          );
        }

        const pct = l.amount > 0 ? Math.min(100, Math.round((l.repaid / l.amount) * 100)) : 0;
        const isPending = l.status === 'pending';
        const isRejected = l.status === 'rejected';
        const canEdit = editable && !isPending && !isRejected && l.status !== 'closed' && l.status !== 'cancelled';
        return (
          <div key={l.id} style={card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: 15, color: '#0f172a' }}>{rs(l.amount)}</strong>
                  <span className="soft-tag" style={{ fontSize: 11 }}>{typeLabel}</span>
                  <span className="soft-tag" style={{ fontSize: 11 }}>{l.reason}</span>
                  <StatusBadge status={l.status} label={st.label} tone={st.tone} />
                </div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                  {rs(l.installment)}/month from {monthLabel(l.startMonth)}
                  {l.disbursedOn ? ` · paid out ${l.disbursedOn}` : ''}
                  {!isPending && !isRejected && l.remaining > 0 && l.status !== 'cancelled' ? ` · ${l.monthsLeft} month${l.monthsLeft === 1 ? '' : 's'} left` : ''}
                </div>
              </div>
              {!isPending && !isRejected && (
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 11, color: '#64748b' }}>Remaining</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: l.remaining > 0 ? '#b91c1c' : '#15803d' }}>{rs(l.remaining)}</div>
                </div>
              )}
            </div>

            {!isPending && !isRejected && (
              <>
                <div style={{ height: 6, borderRadius: 999, background: '#f1f5f9', marginTop: 10, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? '#16a34a' : '#382665' }} />
                </div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>{rs(l.repaid)} repaid ({pct}%)</div>
              </>
            )}

            {l.notes && <div style={{ fontSize: 12, color: isRejected ? '#b91c1c' : '#475569', marginTop: 8, whiteSpace: 'pre-wrap' }}>{isRejected ? `Reason: ${l.notes}` : l.notes}</div>}

            {editable && isPending && (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="primary-btn btn-sm"
                    disabled={!!busy}
                    onClick={() => setReviewing(
                      reviewing?.id === l.id && reviewing.mode === 'approve'
                        ? null
                        : { id: l.id, mode: 'approve', amount: String(l.amount), installment: String(l.installment), startMonth: l.startMonth, deduct: true, notes: '' },
                    )}
                  >
                    Approve / Set Amount
                  </button>
                  <button
                    type="button"
                    className="danger-btn outline btn-sm"
                    disabled={!!busy}
                    onClick={() => setReviewing(
                      reviewing?.id === l.id && reviewing.mode === 'reject'
                        ? null
                        : { id: l.id, mode: 'reject', amount: String(l.amount), installment: String(l.installment), startMonth: l.startMonth, deduct: true, notes: '' },
                    )}
                  >
                    Reject
                  </button>
                </div>
                {reviewing?.id === l.id && reviewing.mode === 'approve' && (
                  <div style={{ border: '1px solid #bbf7d0', background: '#f0fdf4', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <strong style={{ fontSize: 12.5, color: '#166534' }}>Approve Loan (adjust amount if needed)</strong>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                      <Field label="Approved Amount (Rs)">
                        <input type="number" min={1} value={reviewing.amount} onChange={e => setReviewing({ ...reviewing, amount: e.target.value })} style={input} />
                      </Field>
                      <Field label="Monthly Installment (Rs)">
                        <input type="number" min={1} value={reviewing.installment} onChange={e => setReviewing({ ...reviewing, installment: e.target.value })} style={input} />
                      </Field>
                      <Field label="Start Month">
                        <input type="month" value={reviewing.startMonth} onChange={e => setReviewing({ ...reviewing, startMonth: e.target.value })} style={input} />
                      </Field>
                    </div>
                    <Field label="HR Note (optional)">
                      <input type="text" value={reviewing.notes} onChange={e => setReviewing({ ...reviewing, notes: e.target.value })} placeholder="e.g. Approved for Rs 50,000" style={input} />
                    </Field>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <button type="button" className="secondary-btn btn-sm" onClick={() => setReviewing(null)}>Cancel</button>
                      <button type="button" className="primary-btn btn-sm" disabled={!!busy} onClick={async () => {
                        const ok = await call(`rev-${l.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            id: l.id,
                            action: 'approve',
                            amount: Number(reviewing.amount),
                            installment: Number(reviewing.installment),
                            startMonth: reviewing.startMonth,
                            deduct: reviewing.deduct,
                            notes: reviewing.notes,
                          }),
                        });
                        if (ok) setReviewing(null);
                      }}>
                        {busy === `rev-${l.id}` ? 'Approving…' : 'Confirm Approve'}
                      </button>
                    </div>
                  </div>
                )}
                {reviewing?.id === l.id && reviewing.mode === 'reject' && (
                  <div style={{ border: '1px solid #fecaca', background: '#fef2f2', borderRadius: 10, padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Field label="Rejection Reason">
                      <input type="text" value={reviewing.notes} onChange={e => setReviewing({ ...reviewing, notes: e.target.value })} placeholder="Explain why this request was rejected…" style={input} />
                    </Field>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                      <button type="button" className="secondary-btn btn-sm" onClick={() => setReviewing(null)}>Cancel</button>
                      <button type="button" className="danger-btn btn-sm" disabled={!!busy} onClick={async () => {
                        const ok = await call(`rev-${l.id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ id: l.id, action: 'reject', notes: reviewing.notes }),
                        });
                        if (ok) setReviewing(null);
                      }}>
                        {busy === `rev-${l.id}` ? 'Rejecting…' : 'Confirm Reject'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {self && !editable && isPending && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="secondary-btn btn-sm"
                  disabled={!!busy}
                  onClick={() => call(`can-${l.id}`, { method: 'PATCH', body: JSON.stringify({ id: l.id, status: 'cancelled' }) })}
                >
                  Cancel request
                </button>
              </div>
            )}

            {canEdit && (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 12.5, fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                <input type="checkbox" checked={l.status === 'active'} disabled={!!busy}
                  onChange={e => call(`st-${l.id}`, { method: 'PATCH', body: JSON.stringify({ id: l.id, status: e.target.checked ? 'active' : 'paused' }) })}
                  style={{ width: 16, height: 16 }} />
                Deduct from salary
              </label>
            )}

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10, alignItems: 'center' }}>
              <button type="button" className="secondary-btn btn-sm" onClick={() => setOpen(open === l.id ? null : l.id)}>
                {open === l.id ? 'Hide' : 'Show'} installments ({l.repayments.length})
              </button>
              {canEdit && (editInst?.id === l.id ? (
                <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                  <input type="number" min={1} value={editInst.value} onChange={e => setEditInst({ id: l.id, value: e.target.value })}
                    style={{ ...input, width: 110, height: 30 }} />
                  <button type="button" className="primary-btn btn-sm" disabled={!!busy}
                    onClick={async () => { if (await call(`inst-${l.id}`, { method: 'PATCH', body: JSON.stringify({ id: l.id, installment: Number(editInst.value) }) })) setEditInst(null); }}>
                    Save
                  </button>
                  <button type="button" className="secondary-btn btn-sm" onClick={() => setEditInst(null)}>Cancel</button>
                </span>
              ) : (
                <button type="button" className="secondary-btn btn-sm" onClick={() => setEditInst({ id: l.id, value: String(l.installment) })}>Change installment</button>
              ))}
              {canEdit && l.repayments.length === 0 && (
                <button type="button" className="danger-btn btn-sm" disabled={!!busy}
                  onClick={async () => {
                    if (await confirm({ title: 'Delete this entry?', message: 'Use this only if it was entered by mistake.', confirmLabel: 'Delete', danger: true })) {
                      call(`del-${l.id}`, { method: 'DELETE' }, `?id=${l.id}`);
                    }
                  }}>
                  Delete
                </button>
              )}
              {canEdit && l.repayments.length > 0 && (
                <button type="button" className="danger-btn btn-sm" disabled={!!busy}
                  onClick={async () => {
                    if (await confirm({ title: 'Cancel the rest?', message: `${rs(l.remaining)} will no longer be deducted.`, confirmLabel: 'Cancel it', danger: true })) {
                      call(`st-${l.id}`, { method: 'PATCH', body: JSON.stringify({ id: l.id, status: 'cancelled' }) });
                    }
                  }}>
                  Cancel the rest
                </button>
              )}
            </div>
            {l.status === 'paused' && <div style={{ fontSize: 11.5, color: '#b45309', marginTop: 6 }}>Nothing is deducted until &quot;Deduct from salary&quot; is switched on.</div>}

            {open === l.id && (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, marginTop: 10 }}>
                <tbody>
                  {l.repayments.length === 0 && (
                    <tr><td style={{ padding: 8, color: '#94a3b8', textAlign: 'center' }}>Nothing deducted yet. Installments are saved when payroll is processed.</td></tr>
                  )}
                  {l.repayments.map(r => (
                    <tr key={r.month} style={{ borderTop: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '6px 4px' }}>{monthLabel(r.month)}</td>
                      <td style={{ padding: '6px 4px', textAlign: 'right', fontWeight: 600 }}>{rs(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
      {confirmNode}
    </div>
  );
}

function addMonths(m: string, n: number) {
  const [y, mo] = m.split('-').map(Number);
  if (!y || !mo) return m;
  const d = new Date(Date.UTC(y, mo - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
      <span style={labelCss}>{label}</span>
      {children}
    </label>
  );
}

const labelCss: React.CSSProperties = { display: 'block', fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 2, textTransform: 'uppercase', letterSpacing: '.03em' };
const chipCss = (on: boolean): React.CSSProperties => ({
  padding: '5px 11px', borderRadius: 999, border: `1px solid ${on ? '#382665' : '#cbd5e1'}`, fontSize: 12, fontWeight: 600, cursor: 'pointer',
  background: on ? '#382665' : '#fff', color: on ? '#fff' : '#334155',
});
const input: React.CSSProperties = { height: 36, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 13, background: '#fff', boxSizing: 'border-box', width: '100%' };
const card: React.CSSProperties = { border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 14px', background: '#fff' };
