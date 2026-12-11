'use client';

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ITEM_CONDITIONS, karachiToday } from '@/app/lib/inventory/constants';

type Unit = { id: number; assetCode: string; serialNo: string | null; condition: string; createdAt: number };
type Product = {
  productKey: string;
  name: string;
  categoryId: number | null;
  category: string | null;
  brand: string | null;
  model: string | null;
  available: number;
  total: number;
  units: Unit[];
};

type LineState = {
  selected: boolean;
  qty: string;
  pickSpecific: boolean;
  unitIds: number[];
  serverError?: string;
};

export function AllocateInventoryModal({
  employee,
  onClose,
  onDone,
}: {
  employee: { id: number; name: string; companyId: number; company?: string; status?: string };
  onClose: () => void;
  onDone: (allocated: number, emailWarning?: string | null) => void;
}) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [lines, setLines] = useState<Record<string, LineState>>({});
  const [allocatedAt, setAllocatedAt] = useState(karachiToday());
  const [condition, setCondition] = useState('good');
  const [expectedReturn, setExpected] = useState('');
  const [notes, setNotes] = useState('');

  const inactive = String(employee.status || 'active').toLowerCase() === 'inactive';

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/inventory/stock?companyId=${employee.companyId}`, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { products?: Product[]; error?: string };
      if (!res.ok) { setError(data.error || 'Could not load stock.'); setProducts([]); return; }
      const list = data.products || [];
      setProducts(list);
      setCategories(Array.from(new Set(list.map(p => p.category || 'Uncategorised'))).sort());
      setLines(prev => {
        const next: Record<string, LineState> = {};
        for (const p of list) {
          next[p.productKey] = prev[p.productKey] || {
            selected: false, qty: '1', pickSpecific: false, unitIds: [],
          };
        }
        return next;
      });
    } catch {
      setError('Could not load stock.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [employee.companyId]);

  const filtered = useMemo(() => {
    const qq = q.trim().toLowerCase();
    return products.filter(p => {
      if (category && (p.category || 'Uncategorised') !== category) return false;
      if (!qq) return true;
      const hay = [p.name, p.category, p.brand, p.model, ...p.units.map(u => u.assetCode), ...p.units.map(u => u.serialNo || '')]
        .join(' ').toLowerCase();
      return hay.includes(qq);
    });
  }, [products, q, category]);

  const lineErrors = useMemo(() => {
    const errs: Record<string, string> = {};
    for (const p of products) {
      const line = lines[p.productKey];
      if (!line?.selected) continue;
      if (p.available <= 0) {
        errs[p.productKey] = 'Out of stock';
        continue;
      }
      if (line.pickSpecific) {
        if (!line.unitIds.length) errs[p.productKey] = 'Pick at least one unit.';
        else if (line.unitIds.length > p.available) {
          errs[p.productKey] = `Quantity not available — only ${p.available} in stock`;
        }
        continue;
      }
      const qty = Number(line.qty);
      if (!Number.isInteger(qty) || qty < 1) {
        errs[p.productKey] = 'Enter a whole number ≥ 1';
      } else if (qty > p.available) {
        errs[p.productKey] = `Quantity not available — only ${p.available} in stock`;
      }
    }
    return errs;
  }, [products, lines]);

  const selectedLines = products.filter(p => lines[p.productKey]?.selected);
  const totalQty = selectedLines.reduce((sum, p) => {
    const line = lines[p.productKey];
    if (!line) return sum;
    if (line.pickSpecific) return sum + line.unitIds.length;
    const qty = Number(line.qty);
    return sum + (Number.isInteger(qty) && qty > 0 ? qty : 0);
  }, 0);

  const canConfirm =
    !inactive &&
    !busy &&
    totalQty >= 1 &&
    selectedLines.length > 0 &&
    Object.keys(lineErrors).length === 0 &&
    !selectedLines.some(p => lines[p.productKey]?.serverError);

  const setLine = (key: string, patch: Partial<LineState>) => {
    setLines(prev => ({
      ...prev,
      [key]: { ...(prev[key] || { selected: false, qty: '1', pickSpecific: false, unitIds: [] }), ...patch, serverError: undefined },
    }));
  };

  const confirm = async () => {
    if (!canConfirm) return;
    setBusy(true);
    setError('');
    try {
      const payloadLines = selectedLines.map(p => {
        const line = lines[p.productKey];
        if (line.pickSpecific) {
          return { productKey: p.productKey, itemIds: line.unitIds, qty: line.unitIds.length };
        }
        return { productKey: p.productKey, qty: Number(line.qty) };
      });
      const res = await fetch('/api/inventory/allocations/bulk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          employeeId: employee.id,
          lines: payloadLines,
          allocatedAt,
          conditionAtIssue: condition,
          expectedReturnDate: expectedReturn,
          notes,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string; message?: string; productName?: string; productKey?: string;
        requested?: number; available?: number; allocated?: number; emailWarning?: string | null;
      };
      if (!res.ok) {
        if (res.status === 409 && (data.error === 'Quantity not available' || data.available != null)) {
          const avail = Number(data.available ?? 0);
          const msg = data.message || `Quantity not available — only ${avail} in stock`;
          if (data.productKey && lines[data.productKey]) {
            setLines(prev => ({
              ...prev,
              [data.productKey!]: { ...prev[data.productKey!], serverError: msg },
            }));
          } else if (data.productName) {
            const match = products.find(p => p.name === data.productName && lines[p.productKey]?.selected);
            if (match) {
              setLines(prev => ({
                ...prev,
                [match.productKey]: { ...prev[match.productKey], serverError: msg },
              }));
            } else {
              setError(msg);
            }
          } else {
            setError(msg);
          }
          await load();
          return;
        }
        setError(data.error || data.message || `Allocate failed (HTTP ${res.status}).`);
        return;
      }
      onDone(Number(data.allocated || totalQty), data.emailWarning || null);
    } catch {
      setError('Could not reach the server.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" style={{ zIndex: 10000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 720, width: '100%' }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">ALLOCATE INVENTORY</p>
            <h2 style={{ fontSize: 17 }}>{employee.name}</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>
              {employee.company || 'Company'} · only available stock is listed
            </p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '70vh' }}>
          {inactive && (
            <div style={{ color: '#b91c1c', fontSize: 13, fontWeight: 600 }}>
              This employee is inactive — inventory cannot be allocated.
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              placeholder="Search name, code, serial…"
              value={q}
              onChange={e => setQ(e.target.value)}
              style={{ ...input, flex: 1, minWidth: 180 }}
              disabled={inactive}
            />
            <select value={category} onChange={e => setCategory(e.target.value)} style={input} disabled={inactive}>
              <option value="">All categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div style={{ overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 10, minHeight: 180 }}>
            {loading ? (
              <p style={{ padding: 16, color: '#64748b', fontSize: 13 }}>Loading stock…</p>
            ) : !filtered.length ? (
              <p style={{ padding: 16, color: '#64748b', fontSize: 13 }}>No products match.</p>
            ) : (
              filtered.map(p => {
                const line = lines[p.productKey] || { selected: false, qty: '1', pickSpecific: false, unitIds: [] };
                const out = p.available <= 0;
                const err = line.serverError || lineErrors[p.productKey];
                return (
                  <div
                    key={p.productKey}
                    style={{
                      padding: '12px 14px',
                      borderBottom: '1px solid #f1f5f9',
                      opacity: out ? 0.55 : 1,
                      background: line.selected ? '#f8fafc' : '#fff',
                    }}
                  >
                    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                      <input
                        type="checkbox"
                        checked={line.selected && !out}
                        disabled={out || inactive}
                        onChange={e => setLine(p.productKey, { selected: e.target.checked })}
                        style={{ marginTop: 3 }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                          <div>
                            <strong style={{ fontSize: 13.5 }}>{p.name}</strong>
                            <div style={{ fontSize: 12, color: '#64748b' }}>
                              {[p.category || 'Uncategorised', [p.brand, p.model].filter(Boolean).join(' · ') || null]
                                .filter(Boolean).join(' · ')}
                            </div>
                          </div>
                          {out ? (
                            <span style={badgeOut}>Out of stock</span>
                          ) : (
                            <span style={badgeOk}>Available: {p.available}</span>
                          )}
                        </div>

                        {line.selected && !out && (
                          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                            {!line.pickSpecific && (
                              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                                Qty
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={line.qty}
                                  onChange={e => setLine(p.productKey, { qty: e.target.value })}
                                  style={{ ...input, width: 80, height: 34 }}
                                />
                              </label>
                            )}
                            <button
                              type="button"
                              className="link-btn"
                              style={{ alignSelf: 'flex-start', fontSize: 12 }}
                              onClick={() => setLine(p.productKey, {
                                pickSpecific: !line.pickSpecific,
                                unitIds: [],
                                qty: line.qty || '1',
                              })}
                            >
                              {line.pickSpecific ? 'Hide unit picker (auto-pick)' : 'Choose specific units'}
                            </button>
                            {line.pickSpecific && (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 140, overflowY: 'auto', padding: 8, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8 }}>
                                {p.units.map(u => {
                                  const on = line.unitIds.includes(u.id);
                                  return (
                                    <label key={u.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                                      <input
                                        type="checkbox"
                                        checked={on}
                                        onChange={() => {
                                          const unitIds = on
                                            ? line.unitIds.filter(id => id !== u.id)
                                            : [...line.unitIds, u.id];
                                          setLine(p.productKey, { unitIds, qty: String(unitIds.length || 1) });
                                        }}
                                      />
                                      <span><strong>{u.assetCode}</strong>{u.serialNo ? ` · ${u.serialNo}` : ''}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                            {err && (
                              <div style={{ color: '#b91c1c', fontSize: 12, fontWeight: 600 }}>{err}</div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <label style={field}><span style={label}>Allocation date</span>
              <input type="date" value={allocatedAt} onChange={e => setAllocatedAt(e.target.value)} style={input} disabled={inactive} />
            </label>
            <label style={field}><span style={label}>Condition at issue</span>
              <select value={condition} onChange={e => setCondition(e.target.value)} style={input} disabled={inactive}>
                {ITEM_CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label style={field}><span style={label}>Expected return (optional)</span>
              <input type="date" value={expectedReturn} onChange={e => setExpected(e.target.value)} style={input} disabled={inactive} />
            </label>
            <label style={field}><span style={label}>Notes</span>
              <input value={notes} onChange={e => setNotes(e.target.value)} style={input} disabled={inactive} />
            </label>
          </div>

          <div style={{ fontSize: 13, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px' }}>
            Allocating <strong>{totalQty}</strong> item{totalQty === 1 ? '' : 's'} to <strong>{employee.name}</strong>
          </div>

          {error && <div style={{ color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}
        </div>

        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" onClick={() => { void confirm(); }} disabled={!canConfirm}>
            {busy ? 'Allocating…' : 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}

const field: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 };
const label: CSSProperties = { fontSize: 12, fontWeight: 600, color: '#475569' };
const input: CSSProperties = { height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 };
const badgeOk: CSSProperties = { fontSize: 11, fontWeight: 700, color: '#166534', background: '#dcfce7', borderRadius: 999, padding: '3px 9px', whiteSpace: 'nowrap' };
const badgeOut: CSSProperties = { fontSize: 11, fontWeight: 700, color: '#991b1b', background: '#fee2e2', borderRadius: 999, padding: '3px 9px', whiteSpace: 'nowrap' };
