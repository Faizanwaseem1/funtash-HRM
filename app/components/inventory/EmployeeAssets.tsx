'use client';

import { useCallback, useEffect, useState } from 'react';
import { StatusBadge } from '@/app/components/common/ui-kit';
import { ReturnInventoryModal, type ReturnTarget } from './ReturnInventoryModal';

type Asset = {
  id: number;
  allocationId: number;
  assetCode: string;
  name: string;
  brand: string | null;
  model: string | null;
  serialNo: string | null;
  category: string | null;
  condition: string;
  status: string;
  warrantyExpiry: string | null;
  validityExpiry: string | null;
  allocatedAt: number;
  expectedReturnDate: string | null;
  expiryBadge: 'expired' | 'expiring' | null;
};

const fmt = (ms: number) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(ms));

/** Currently held assets — profile (employeeId) or portal (self). */
export function EmployeeAssets({
  employeeId,
  self = false,
  editable = false,
  refreshKey = 0,
  flash,
  onChanged,
}: {
  employeeId?: number;
  self?: boolean;
  /** Admin profile: show Return per item. */
  editable?: boolean;
  refreshKey?: number;
  flash?: (s: string) => void;
  onChanged?: () => void;
}) {
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [error, setError] = useState('');
  const [returning, setReturning] = useState<ReturnTarget | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!self && !(Number.isInteger(employeeId) && Number(employeeId) > 0)) {
      setError('Missing employee.');
      setAssets([]);
      return;
    }
    setAssets(null);
    const url = self ? '/api/inventory/my' : `/api/inventory/my?employeeId=${employeeId}`;
    try {
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as { assets?: Asset[]; error?: string };
      if (!res.ok) { setError(data.error || `Could not load assets (HTTP ${res.status}).`); setAssets([]); return; }
      setError('');
      setAssets(data.assets || []);
    } catch {
      setError('Could not load assets.');
      setAssets([]);
    }
  }, [employeeId, self]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  if (assets === null) return <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>Loading assets…</p>;
  if (error) return <p style={{ margin: 0, fontSize: 13, color: '#b91c1c' }}>{error}</p>;
  if (!assets.length) {
    return <p style={{ margin: 0, fontSize: 13, color: '#64748b' }}>No assets currently allocated.</p>;
  }

  return (
    <>
      <div className="responsive-table">
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Item</th>
              <th>Category</th>
              <th>Condition</th>
              <th>Allocated</th>
              <th>Expiry</th>
              {editable && <th></th>}
            </tr>
          </thead>
          <tbody>
            {assets.map(a => (
              <tr key={a.allocationId}>
                <td><strong>{a.assetCode}</strong></td>
                <td>
                  {a.name}
                  {(a.brand || a.model) && <div style={{ fontSize: 11, color: '#64748b' }}>{[a.brand, a.model].filter(Boolean).join(' · ')}</div>}
                </td>
                <td>{a.category || '—'}</td>
                <td style={{ textTransform: 'capitalize' }}>{a.condition}</td>
                <td>{fmt(a.allocatedAt)}</td>
                <td>
                  {a.expiryBadge === 'expired' && <StatusBadge status="expired" tone="bad" label="Expired" />}
                  {a.expiryBadge === 'expiring' && <StatusBadge status="expiring" tone="warn" label="Expiring in 30 days" />}
                  {!a.expiryBadge && '—'}
                </td>
                {editable && (
                  <td>
                    <button
                      type="button"
                      className="secondary-btn"
                      style={{ padding: '4px 10px' }}
                      onClick={() => setReturning({
                        allocationId: a.allocationId,
                        assetCode: a.assetCode,
                        name: a.name,
                        condition: a.condition,
                      })}
                    >
                      Return
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {returning && (
        <ReturnInventoryModal
          item={returning}
          busy={busy}
          onClose={() => setReturning(null)}
          onSave={async body => {
            setBusy(true);
            try {
              const res = await fetch(`/api/inventory/allocations/${returning.allocationId}/return`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
              });
              const data = (await res.json().catch(() => ({}))) as { error?: string };
              if (!res.ok) {
                flash?.(data.error || 'Return failed.');
                return;
              }
              flash?.('Item returned.');
              setReturning(null);
              await load();
              onChanged?.();
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </>
  );
}
