'use client';

import { useState, type CSSProperties } from 'react';
import { ITEM_CONDITIONS, RETURN_REASONS, karachiToday } from '@/app/lib/inventory/constants';

export type ReturnTarget = {
  allocationId: number;
  assetCode: string;
  name: string;
  condition?: string;
  holderName?: string | null;
};

/** Shared return / mark-lost popup (Inventory page + employee Assets). */
export function ReturnInventoryModal({
  item,
  busy = false,
  onClose,
  onSave,
}: {
  item: ReturnTarget;
  busy?: boolean;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [returnReason, setReason] = useState('not needed');
  const [returnReasonDetail, setDetail] = useState('');
  const [conditionAtReturn, setCondition] = useState(item.condition || 'good');
  const [returnedAt, setReturnedAt] = useState(karachiToday());
  const [notes, setNotes] = useState('');

  return (
    <div className="modal-backdrop" style={{ zIndex: 10000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">RETURN</p>
            <h2 style={{ fontSize: 17 }}>{item.assetCode} · {item.name}</h2>
            {item.holderName && (
              <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>Held by {item.holderName}</p>
            )}
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={field}><span style={label}>Return date</span>
            <input type="date" value={returnedAt} onChange={e => setReturnedAt(e.target.value)} style={input} />
          </label>
          <label style={field}><span style={label}>Condition</span>
            <select value={conditionAtReturn} onChange={e => setCondition(e.target.value)} style={input}>
              {ITEM_CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label style={field}><span style={label}>Reason *</span>
            <select value={returnReason} onChange={e => setReason(e.target.value)} style={input}>
              {RETURN_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          {returnReason === 'other' && (
            <label style={field}><span style={label}>Describe *</span>
              <input value={returnReasonDetail} onChange={e => setDetail(e.target.value)} style={input} />
            </label>
          )}
          <label style={field}><span style={label}>Notes</span>
            <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} style={{ ...input, height: 'auto' }} />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button
            type="button"
            className="primary-btn"
            disabled={busy || (returnReason === 'other' && !returnReasonDetail.trim())}
            onClick={() => onSave({
              returnReason, returnReasonDetail, conditionAtReturn, returnedAt, notes,
              markLost: returnReason === 'lost',
            })}
          >
            {busy ? 'Saving…' : returnReason === 'lost' ? 'Mark lost' : 'Return'}
          </button>
        </div>
      </div>
    </div>
  );
}

const field: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 };
const label: CSSProperties = { fontSize: 12, fontWeight: 600, color: '#475569' };
const input: CSSProperties = { height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 };
