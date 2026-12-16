'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { PageHeader } from '@/app/components/common/UI';
import { Icon, RowMenu, StatusBadge, Tabs, useConfirm } from '@/app/components/common/ui-kit';
import { useCompanies } from '@/app/hooks/useCompanies';
import { ITEM_CONDITIONS } from '@/app/lib/inventory/constants';
import { ReturnInventoryModal } from './ReturnInventoryModal';

type Item = {
  id: number;
  companyId: number;
  company: string;
  categoryId: number | null;
  category: string | null;
  assetCode: string;
  name: string;
  brand: string | null;
  model: string | null;
  serialNo: string | null;
  purchaseDate: string | null;
  purchaseCost: number | null;
  warrantyExpiry: string | null;
  validityExpiry: string | null;
  condition: string;
  status: string;
  notes: string | null;
  holderEmployeeId: number | null;
  holderEmployeeCode?: string | null;
  holderName: string | null;
  employeeCode?: string | null;
  employeeName?: string | null;
  allocatedTo?: string | null;
  allocatedAt: number | null;
  openAllocationId: number | null;
  expiryBadge: 'expired' | 'expiring' | null;
};

type Category = { id: number; companyId: number; company: string; name: string; codePrefix: string; active: boolean; itemCount: number };
type EmpLite = { id: number; name: string; company: string; status: string };
type HistoryRow = {
  id: number; itemId?: number; assetCode?: string; itemName?: string;
  employeeId: number; employeeCode?: string | null; employeeName: string; allocatedTo?: string | null; company?: string;
  allocatedAt: number; returnedAt: number | null;
  conditionAtIssue?: string | null; conditionAtReturn?: string | null;
  returnReason?: string | null; notes?: string | null; expectedReturnDate?: string | null;
};

const allocatedLabel = (row: {
  allocatedTo?: string | null;
  employeeCode?: string | null;
  holderEmployeeCode?: string | null;
  employeeName?: string | null;
  holderName?: string | null;
}) => {
  if (row.allocatedTo) return row.allocatedTo;
  const code = String(row.employeeCode || row.holderEmployeeCode || '').trim();
  const name = String(row.employeeName || row.holderName || '').trim();
  if (code && name) return `${code} · ${name}`;
  return code || name || '—';
};

type Tab = 'Items' | 'Allocated' | 'History' | 'Categories';

const todayPk = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
const fmt = (ms: number | null | undefined) =>
  ms == null ? '—' : new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(ms));

const STATUS_TONE: Record<string, 'good' | 'bad' | 'warn' | 'muted' | 'brand'> = {
  available: 'good', allocated: 'brand', under_repair: 'warn', retired: 'muted', lost: 'bad',
};

export function Inventory({ flash, selectedCompany }: { flash: (s: string) => void; selectedCompany: string }) {
  const { companies } = useCompanies();
  const [tab, setTab] = useState<Tab>('Items');
  const [items, setItems] = useState<Item[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [employees, setEmployees] = useState<EmpLite[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [expiryFilter, setExpiryFilter] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');

  const [itemModal, setItemModal] = useState<'add' | Item | null>(null);
  const [detail, setDetail] = useState<{ item: Item; history: HistoryRow[] } | null>(null);
  const [allocateFor, setAllocateFor] = useState<Item | null>(null);
  const [returnFor, setReturnFor] = useState<Item | null>(null);
  const [catModal, setCatModal] = useState<'add' | Category | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmNode] = useConfirm();

  const companyIdForFilter = useMemo(() => {
    if (companyFilter) return Number(companyFilter);
    if (selectedCompany && selectedCompany !== 'All Companies') {
      return companies.find(c => c.name === selectedCompany)?.id ?? null;
    }
    return null;
  }, [companyFilter, selectedCompany, companies]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (companyIdForFilter) params.set('companyId', String(companyIdForFilter));
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (expiryFilter) params.set('expiry', expiryFilter);
      if (q.trim()) params.set('q', q.trim());
      if (tab === 'Allocated') params.set('tab', 'allocated');

      const [itemsRes, catRes, histRes, empRes] = await Promise.all([
        fetch(`/api/inventory/items?${params}`, { cache: 'no-store' }),
        fetch('/api/inventory/categories', { cache: 'no-store' }),
        tab === 'History'
          ? fetch(`/api/inventory/allocations?closed=1${companyIdForFilter ? `&companyId=${companyIdForFilter}` : ''}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ''}`, { cache: 'no-store' })
          : Promise.resolve(null),
        fetch('/api/employees', { cache: 'no-store' }),
      ]);
      const itemsData = (await itemsRes.json()) as { items?: Item[]; error?: string };
      const catData = (await catRes.json()) as { categories?: Category[] };
      if (!itemsRes.ok) flash(itemsData.error || 'Could not load inventory.');
      setItems(itemsData.items || []);
      setCategories(catData.categories || []);
      if (histRes) {
        const h = (await histRes.json()) as { allocations?: HistoryRow[] };
        setHistory(h.allocations || []);
      }
      if (empRes.ok) {
        const e = (await empRes.json()) as { employees?: any[] };
        setEmployees((e.employees || []).map((x: any) => ({
          id: Number(x.id ?? x.dbId),
          name: String(x.name || x.full_name || ''),
          company: String(x.company || x.company_name || ''),
          status: String(x.status || 'active'),
        })).filter((x: EmpLite) => x.id > 0));
      }
    } catch {
      flash('Could not load inventory.');
    } finally {
      setLoading(false);
    }
  }, [companyIdForFilter, categoryFilter, statusFilter, expiryFilter, q, tab, flash]);

  useEffect(() => { load(); }, [load]);

  // Refresh when Employees page allocates/returns without a full reload.
  useEffect(() => {
    const onChanged = () => { void load(); };
    window.addEventListener('hrm:inventory-changed', onChanged);
    return () => window.removeEventListener('hrm:inventory-changed', onChanged);
  }, [load]);

  const catsForCompany = (companyId: number) =>
    categories.filter(c => c.companyId === companyId && c.active);

  const exportExcel = async () => {
    const mod: any = await import('exceljs');
    const ExcelJS = mod.default ?? mod;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(tab === 'History' ? 'History' : 'Inventory');
    if (tab === 'History') {
      ws.columns = [
        { header: 'Asset code', key: 'code', width: 14 },
        { header: 'Item', key: 'item', width: 28 },
        { header: 'Employee ID', key: 'empCode', width: 16 },
        { header: 'Employee name', key: 'empName', width: 22 },
        { header: 'Allocated to', key: 'emp', width: 28 },
        { header: 'Company', key: 'co', width: 18 },
        { header: 'Allocated', key: 'alloc', width: 14 },
        { header: 'Returned', key: 'ret', width: 14 },
        { header: 'Reason', key: 'reason', width: 16 },
      ];
      for (const h of history) {
        ws.addRow({
          code: h.assetCode, item: h.itemName,
          empCode: h.employeeCode || '', empName: h.employeeName || '',
          emp: allocatedLabel(h), co: h.company,
          alloc: fmt(h.allocatedAt), ret: fmt(h.returnedAt), reason: h.returnReason || '',
        });
      }
    } else {
      ws.columns = [
        { header: 'Asset code', key: 'code', width: 14 },
        { header: 'Name', key: 'name', width: 28 },
        { header: 'Category', key: 'cat', width: 16 },
        { header: 'Company', key: 'co', width: 18 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Condition', key: 'cond', width: 10 },
        { header: 'Employee ID', key: 'empCode', width: 16 },
        { header: 'Employee name', key: 'empName', width: 22 },
        { header: 'Allocated to', key: 'holder', width: 28 },
        { header: 'Warranty', key: 'w', width: 12 },
        { header: 'Validity', key: 'v', width: 12 },
        { header: 'Expiry badge', key: 'badge', width: 12 },
      ];
      for (const i of items) {
        ws.addRow({
          code: i.assetCode, name: i.name, cat: i.category || '', co: i.company,
          status: i.status, cond: i.condition,
          empCode: i.holderEmployeeCode || i.employeeCode || '',
          empName: i.holderName || i.employeeName || '',
          holder: allocatedLabel(i),
          w: i.warrantyExpiry || '', v: i.validityExpiry || '', badge: i.expiryBadge || '',
        });
      }
    }
    ws.getRow(1).font = { bold: true };
    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `inventory-${tab.toLowerCase()}-${todayPk()}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const openDetail = async (item: Item) => {
    const res = await fetch(`/api/inventory/items/${item.id}`, { cache: 'no-store' });
    const data = (await res.json()) as { item?: Item; history?: HistoryRow[]; error?: string };
    if (!res.ok) { flash(data.error || 'Could not load item.'); return; }
    setDetail({ item: data.item!, history: data.history || [] });
  };

  const deleteItem = async (item: Item) => {
    if (!(await confirm({
      title: `Delete "${item.name}"?`,
      message: `Asset ${item.assetCode} will be removed from inventory (or retired if it has allocation history).`,
      confirmLabel: 'Delete',
      danger: true,
    }))) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(`/api/inventory/items/${item.id}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as { error?: string; retired?: boolean; deleted?: boolean };
      if (!res.ok) {
        flash(data.error || 'Could not delete item.');
        return;
      }
      flash(data.retired ? `Item "${item.name}" retired (allocation history preserved).` : `Item "${item.name}" deleted.`);
      window.dispatchEvent(new Event('hrm:inventory-changed'));
      await load();
    } catch {
      flash('Could not reach the server. Item was not deleted.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Assets"
        title="Inventory"
        desc="Company assets — one row per physical item. Allocate and return directly."
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="secondary-btn" onClick={exportExcel} disabled={loading}>
            <Icon name="download" /> Excel
          </button>
          {tab !== 'History' && tab !== 'Categories' && (
            <button type="button" className="primary-btn" onClick={() => setItemModal('add')}>
              <Icon name="plus" /> Add item
            </button>
          )}
          {tab === 'Categories' && (
            <button type="button" className="primary-btn" onClick={() => setCatModal('add')}>
              <Icon name="plus" /> Add category
            </button>
          )}
        </div>
      </PageHeader>

      <section className="summary-strip" style={{ marginBottom: 16 }}>
        <div>
          <p>Total Assets</p>
          <strong>{items.length}</strong>
          <small>{categories.length} categories configured</small>
        </div>
        <div>
          <p>Available</p>
          <strong className="positive">{items.filter(i => i.status === 'available').length}</strong>
          <small>Ready to allocate</small>
        </div>
        <div>
          <p>Allocated</p>
          <strong style={{ color: '#2563eb' }}>{items.filter(i => i.status === 'allocated').length}</strong>
          <small>Currently assigned to staff</small>
        </div>
        <div>
          <p>Expiring / Repair</p>
          <strong className="negative">
            {items.filter(i => i.expiryBadge === 'expired' || i.expiryBadge === 'expiring' || i.status === 'under_repair' || i.status === 'lost').length}
          </strong>
          <small>Needs attention or renewal</small>
        </div>
      </section>

      <Tabs
        tabs={[
          { key: 'Items', label: 'Items' },
          { key: 'Allocated', label: 'Allocated' },
          { key: 'History', label: 'History' },
          { key: 'Categories', label: 'Categories' },
        ]}
        value={tab}
        onChange={setTab}
      />

      <section className="panel table-panel">
        {(tab === 'Items' || tab === 'Allocated') && (
          <div className="table-toolbar" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div className="inline-search" style={{ flex: '1 1 240px', minWidth: 220 }}>
              <Icon name="search" size={14} />
              <input
                placeholder="Search code, name, serial, Employee ID or name…"
                value={q}
                onChange={e => setQ(e.target.value)}
              />
            </div>
            {companies.length > 1 && (
              <select value={companyFilter} onChange={e => setCompanyFilter(e.target.value)}>
                <option value="">All companies</option>
                {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            <select value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
              <option value="">All categories</option>
              {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            {tab === 'Items' && (
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
                <option value="">All statuses</option>
                {['available', 'allocated', 'under_repair', 'retired', 'lost'].map(s => (
                  <option key={s} value={s}>{s.replace('_', ' ')}</option>
                ))}
              </select>
            )}
            <select value={expiryFilter} onChange={e => setExpiryFilter(e.target.value)}>
              <option value="">Any expiry</option>
              <option value="expired">Expired</option>
              <option value="expiring">Expiring in 30 days</option>
            </select>
          </div>
        )}
        {loading ? (
          <p style={{ padding: 20, color: '#64748b' }}>Loading…</p>
        ) : tab === 'Categories' ? (
          <CategoriesTable categories={categories} onEdit={setCatModal} onDeleted={load} flash={flash} />
        ) : tab === 'History' ? (
          <HistoryTable rows={history} />
        ) : items.length === 0 ? (
          <p style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No inventory items match these filters.</p>
        ) : (
          <div className="responsive-table">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Item</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>{tab === 'Allocated' ? 'Allocated to' : 'Holder'}</th>
                  <th>Expiry</th>
                  <th style={{ textAlign: 'right', width: 72 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map(item => {
                  const actionItems = [
                    ...(item.status === 'available'
                      ? [{ label: 'Allocate', icon: 'plus' as const, onClick: () => setAllocateFor(item) }]
                      : []),
                    ...(item.status === 'allocated' && item.openAllocationId
                      ? [{ label: 'Return / Relocate', icon: 'check' as const, onClick: () => setReturnFor(item) }]
                      : []),
                    { label: 'Edit', icon: 'edit' as const, onClick: () => setItemModal(item) },
                    {
                      label: 'Delete',
                      icon: 'trash' as const,
                      danger: true,
                      disabled: item.status === 'allocated' || busy,
                      onClick: () => deleteItem(item),
                    },
                  ];
                  return (
                    <tr key={item.id}>
                      <td>
                        <button
                          type="button"
                          onClick={() => openDetail(item)}
                          style={{
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            borderRadius: 6,
                            padding: '4px 9px',
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: '#1e293b',
                            cursor: 'pointer',
                            fontFamily: 'monospace',
                          }}
                        >
                          {item.assetCode}
                        </button>
                      </td>
                      <td>
                        <strong style={{ fontSize: 13, color: '#0f172a' }}>{item.name}</strong>
                        {(item.brand || item.model) && (
                          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{[item.brand, item.model].filter(Boolean).join(' · ')}</div>
                        )}
                      </td>
                      <td>
                        <span style={{ fontSize: 12, color: '#334155', background: '#f1f5f9', padding: '3px 9px', borderRadius: 999, fontWeight: 500 }}>
                          {item.category || '—'}
                        </span>
                      </td>
                      <td>
                        <StatusBadge status={item.status} tone={STATUS_TONE[item.status] || 'muted'} label={item.status.replace('_', ' ')} />
                      </td>
                      <td style={{ fontSize: 12.5, color: '#334155' }}>
                        {item.status === 'allocated' ? allocatedLabel(item) : (item.holderName || '—')}
                      </td>
                      <td>
                        {item.expiryBadge === 'expired' && <StatusBadge status="expired" tone="bad" label="Expired" />}
                        {item.expiryBadge === 'expiring' && <StatusBadge status="expiring" tone="warn" label="Expiring soon" />}
                        {!item.expiryBadge && '—'}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <RowMenu label={`Actions for ${item.assetCode}`} items={actionItems} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {itemModal && (
        <ItemFormModal
          initial={itemModal === 'add' ? null : itemModal}
          companies={companies}
          categories={categories}
          busy={busy}
          onClose={() => setItemModal(null)}
          onSave={async body => {
            setBusy(true);
            try {
              const res = await fetch(itemModal === 'add' ? '/api/inventory/items' : `/api/inventory/items/${(itemModal as Item).id}`, {
                method: itemModal === 'add' ? 'POST' : 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
              });
              const data = (await res.json().catch(() => ({}))) as { error?: string };
              if (!res.ok) { flash(data.error || 'Save failed.'); return; }
              flash(itemModal === 'add' ? 'Item added.' : 'Item updated.');
              setItemModal(null);
              load();
            } finally { setBusy(false); }
          }}
        />
      )}

      {allocateFor && (
        <AllocateModal
          item={allocateFor}
          employees={employees.filter(e =>
            e.company === allocateFor.company && String(e.status).toLowerCase() !== 'inactive')}
          busy={busy}
          onClose={() => setAllocateFor(null)}
          onSave={async body => {
            setBusy(true);
            try {
              const res = await fetch('/api/inventory/allocations', {
                method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ itemId: allocateFor.id, ...body }),
              });
              const data = (await res.json().catch(() => ({}))) as { error?: string; emailWarning?: string | null };
              if (!res.ok) { flash(data.error || 'Allocate failed.'); return; }
              flash(data.emailWarning || 'Allocated.');
              setAllocateFor(null);
              window.dispatchEvent(new Event('hrm:inventory-changed'));
              load();
            } finally { setBusy(false); }
          }}
        />
      )}

      {returnFor && returnFor.openAllocationId && (
        <ReturnInventoryModal
          item={{
            allocationId: returnFor.openAllocationId,
            assetCode: returnFor.assetCode,
            name: returnFor.name,
            condition: returnFor.condition,
            holderName: allocatedLabel(returnFor),
          }}
          busy={busy}
          onClose={() => setReturnFor(null)}
          onSave={async body => {
            setBusy(true);
            try {
              const res = await fetch(`/api/inventory/allocations/${returnFor.openAllocationId}/return`, {
                method: 'POST', headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
              });
              const data = (await res.json().catch(() => ({}))) as { error?: string; emailWarning?: string | null };
              if (!res.ok) { flash(data.error || 'Return failed.'); return; }
              flash(data.emailWarning || 'Returned.');
              setReturnFor(null);
              window.dispatchEvent(new Event('hrm:inventory-changed'));
              load();
            } finally { setBusy(false); }
          }}
        />
      )}

      {catModal && (
        <CategoryModal
          initial={catModal === 'add' ? null : catModal}
          companies={companies}
          busy={busy}
          onClose={() => setCatModal(null)}
          onSave={async body => {
            setBusy(true);
            try {
              const res = await fetch('/api/inventory/categories', {
                method: catModal === 'add' ? 'POST' : 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(catModal === 'add' ? body : { id: (catModal as Category).id, ...body }),
              });
              const data = (await res.json().catch(() => ({}))) as { error?: string };
              if (!res.ok) { flash(data.error || 'Save failed.'); return; }
              flash(catModal === 'add' ? 'Category added.' : 'Category updated.');
              setCatModal(null);
              load();
            } finally { setBusy(false); }
          }}
        />
      )}

      {detail && (
        <div className="modal-backdrop" style={{ zIndex: 9000 }} onMouseDown={e => { if (e.currentTarget === e.target) setDetail(null); }}>
          <div className="modal" style={{ maxWidth: 640 }}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">ASSET</p>
                <h2 style={{ fontSize: 17 }}>{detail.item.assetCode} · {detail.item.name}</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setDetail(null)}>×</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
                <div><span style={muted}>Company</span><div>{detail.item.company}</div></div>
                <div><span style={muted}>Category</span><div>{detail.item.category || '—'}</div></div>
                <div><span style={muted}>Status</span><div style={{ textTransform: 'capitalize' }}>{detail.item.status.replace('_', ' ')}</div></div>
                <div><span style={muted}>Condition</span><div style={{ textTransform: 'capitalize' }}>{detail.item.condition}</div></div>
                <div><span style={muted}>Serial</span><div>{detail.item.serialNo || '—'}</div></div>
                <div><span style={muted}>Warranty / validity</span>
                  <div>{detail.item.warrantyExpiry || '—'} / {detail.item.validityExpiry || '—'}</div>
                </div>
                <div style={{ gridColumn: '1 / -1' }}>
                  <span style={muted}>Current holder</span>
                  <div>
                    {detail.item.status === 'allocated'
                      ? `${allocatedLabel(detail.item)} · allocated ${fmt(detail.item.allocatedAt)}`
                      : '—'}
                  </div>
                </div>
              </div>
              <h4 style={{ margin: '8px 0 0', fontSize: 13 }}>Allocation history</h4>
              {!detail.history.length ? (
                <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>No allocations yet.</p>
              ) : (
                <div className="responsive-table">
                  <table>
                    <thead><tr><th>Employee ID · Name</th><th>Out</th><th>In</th><th>Reason</th></tr></thead>
                    <tbody>
                      {detail.history.map(h => (
                        <tr key={h.id}>
                          <td>{allocatedLabel(h)}</td>
                          <td>{fmt(h.allocatedAt)}</td>
                          <td>{fmt(h.returnedAt)}</td>
                          <td>{h.returnReason || (h.returnedAt ? '—' : 'Open')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setDetail(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
      {confirmNode}
    </div>
  );
}

function HistoryTable({ rows }: { rows: HistoryRow[] }) {
  if (!rows.length) return <p style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No allocation history yet.</p>;
  return (
    <div className="responsive-table">
      <table>
        <thead>
          <tr><th>Code</th><th>Item</th><th>Allocated to</th><th>Allocated</th><th>Returned</th><th>Reason</th></tr>
        </thead>
        <tbody>
          {rows.map(h => (
            <tr key={h.id}>
              <td>{h.assetCode}</td>
              <td>{h.itemName}</td>
              <td>{allocatedLabel(h)}</td>
              <td>{fmt(h.allocatedAt)}</td>
              <td>{fmt(h.returnedAt)}</td>
              <td style={{ textTransform: 'capitalize' }}>{h.returnReason || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {confirmNode}
    </div>
  );
}

function CategoriesTable({
  categories, onEdit, onDeleted, flash,
}: {
  categories: Category[];
  onEdit: (c: Category) => void;
  onDeleted: () => void;
  flash: (s: string) => void;
}) {
  if (!categories.length) return <p style={{ padding: 24, textAlign: 'center', color: '#64748b' }}>No categories yet.</p>;
  return (
    <div className="responsive-table">
      <table>
        <thead><tr><th>Name</th><th>Prefix</th><th>Company</th><th>Items</th><th>Active</th><th></th></tr></thead>
        <tbody>
          {categories.map(c => (
            <tr key={c.id}>
              <td>{c.name}</td>
              <td>{c.codePrefix}</td>
              <td>{c.company}</td>
              <td>{c.itemCount}</td>
              <td>{c.active ? 'Yes' : 'No'}</td>
              <td>
                <button type="button" className="link-btn" onClick={() => onEdit(c)}>Edit</button>
                <button type="button" className="link-btn" style={{ color: '#b91c1c' }} onClick={async () => {
                  const res = await fetch(`/api/inventory/categories?id=${c.id}`, { method: 'DELETE' });
                  const data = (await res.json().catch(() => ({}))) as { error?: string };
                  if (!res.ok) { flash(data.error || 'Delete failed.'); return; }
                  flash('Category deleted.');
                  onDeleted();
                }}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {confirmNode}
    </div>
  );
}

function ItemFormModal({
  initial, companies, categories, busy, onClose, onSave,
}: {
  initial: Item | null;
  companies: { id: number; name: string }[];
  categories: Category[];
  busy: boolean;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [companyId, setCompanyId] = useState(initial?.companyId || companies[0]?.id || 0);
  const [form, setForm] = useState({
    name: initial?.name || '',
    assetCode: initial?.assetCode || '',
    categoryId: initial?.categoryId ? String(initial.categoryId) : '',
    brand: initial?.brand || '',
    model: initial?.model || '',
    serialNo: initial?.serialNo || '',
    purchaseDate: initial?.purchaseDate || '',
    purchaseCost: initial?.purchaseCost != null ? String(initial.purchaseCost) : '',
    warrantyExpiry: initial?.warrantyExpiry || '',
    validityExpiry: initial?.validityExpiry || '',
    condition: initial?.condition || 'new',
    status: initial?.status && initial.status !== 'allocated' ? initial.status : 'available',
    notes: initial?.notes || '',
  });
  const set = (k: string, v: string) => setForm(f => ({ ...f, [k]: v }));
  const cats = categories.filter(c => c.companyId === companyId && c.active);

  return (
    <div className="modal-backdrop" style={{ zIndex: 9000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <div><p className="eyebrow">INVENTORY</p><h2 style={{ fontSize: 17 }}>{initial ? 'Edit item' : 'Add item'}</h2></div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>
        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {!initial && companies.length > 1 && (
            <label style={field}><span style={label}>Company *</span>
              <select value={companyId} onChange={e => { setCompanyId(Number(e.target.value)); set('categoryId', ''); }} style={input}>
                {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <label style={{ ...field, gridColumn: companies.length > 1 && !initial ? undefined : '1 / -1' }}>
            <span style={label}>Name *</span>
            <input value={form.name} onChange={e => set('name', e.target.value)} style={input} />
          </label>
          <label style={field}><span style={label}>Asset code {initial ? '*' : '(auto if blank)'}</span>
            <input value={form.assetCode} onChange={e => set('assetCode', e.target.value)} style={input} placeholder="e.g. HW-0001" />
          </label>
          <label style={field}><span style={label}>Category</span>
            <select value={form.categoryId} onChange={e => set('categoryId', e.target.value)} style={input}>
              <option value="">—</option>
              {cats.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label style={field}><span style={label}>Brand</span><input value={form.brand} onChange={e => set('brand', e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Model</span><input value={form.model} onChange={e => set('model', e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Serial no.</span><input value={form.serialNo} onChange={e => set('serialNo', e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Purchase date</span><input type="date" value={form.purchaseDate} onChange={e => set('purchaseDate', e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Purchase cost</span><input type="number" value={form.purchaseCost} onChange={e => set('purchaseCost', e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Warranty expiry</span><input type="date" value={form.warrantyExpiry} onChange={e => set('warrantyExpiry', e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Validity expiry</span><input type="date" value={form.validityExpiry} onChange={e => set('validityExpiry', e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Condition</span>
            <select value={form.condition} onChange={e => set('condition', e.target.value)} style={input}>
              {ITEM_CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          {(!initial || initial.status !== 'allocated') && (
            <label style={field}><span style={label}>Status</span>
              <select value={form.status} onChange={e => set('status', e.target.value)} style={input}>
                {['available', 'under_repair', 'retired', 'lost'].map(s => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
              </select>
            </label>
          )}
          <label style={{ ...field, gridColumn: '1 / -1' }}><span style={label}>Notes</span>
            <textarea rows={2} value={form.notes} onChange={e => set('notes', e.target.value)} style={{ ...input, height: 'auto' }} />
          </label>
        </div>
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" disabled={busy || !form.name.trim()} onClick={() => onSave({
            companyId, name: form.name, assetCode: form.assetCode || undefined,
            categoryId: form.categoryId ? Number(form.categoryId) : null,
            brand: form.brand, model: form.model, serialNo: form.serialNo,
            purchaseDate: form.purchaseDate, purchaseCost: form.purchaseCost,
            warrantyExpiry: form.warrantyExpiry, validityExpiry: form.validityExpiry,
            condition: form.condition, status: form.status, notes: form.notes,
          })}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
      {confirmNode}
    </div>
  );
}

function AllocateModal({
  item, employees, busy, onClose, onSave,
}: {
  item: Item; employees: EmpLite[]; busy: boolean;
  onClose: () => void; onSave: (b: Record<string, unknown>) => Promise<void>;
}) {
  const [employeeId, setEmployeeId] = useState(employees[0]?.id ? String(employees[0].id) : '');
  const [conditionAtIssue, setCondition] = useState(item.condition || 'good');
  const [allocatedAt, setAllocatedAt] = useState(todayPk());
  const [expectedReturnDate, setExpected] = useState('');
  const [notes, setNotes] = useState('');

  return (
    <div className="modal-backdrop" style={{ zIndex: 9000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <div><p className="eyebrow">ALLOCATE</p><h2 style={{ fontSize: 17 }}>{item.assetCode} · {item.name}</h2></div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={field}><span style={label}>Employee *</span>
            <select value={employeeId} onChange={e => setEmployeeId(e.target.value)} style={input}>
              <option value="">Select…</option>
              {employees.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
          {!employees.length && <p style={{ margin: 0, color: '#b91c1c', fontSize: 12 }}>No active employees in this company.</p>}
          <label style={field}><span style={label}>Date</span><input type="date" value={allocatedAt} onChange={e => setAllocatedAt(e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Condition at issue</span>
            <select value={conditionAtIssue} onChange={e => setCondition(e.target.value)} style={input}>
              {ITEM_CONDITIONS.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label style={field}><span style={label}>Expected return</span><input type="date" value={expectedReturnDate} onChange={e => setExpected(e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Notes</span><textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} style={{ ...input, height: 'auto' }} /></label>
        </div>
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" disabled={busy || !employeeId}
            onClick={() => onSave({ employeeId: Number(employeeId), conditionAtIssue, allocatedAt, expectedReturnDate, notes })}>
            {busy ? 'Saving…' : 'Allocate'}
          </button>
        </div>
      </div>
      {confirmNode}
    </div>
  );
}

function CategoryModal({
  initial, companies, busy, onClose, onSave,
}: {
  initial: Category | null;
  companies: { id: number; name: string }[];
  busy: boolean;
  onClose: () => void;
  onSave: (b: Record<string, unknown>) => Promise<void>;
}) {
  const [companyId, setCompanyId] = useState(initial?.companyId || companies[0]?.id || 0);
  const [name, setName] = useState(initial?.name || '');
  const [codePrefix, setPrefix] = useState(initial?.codePrefix || '');
  const [active, setActive] = useState(initial?.active ?? true);

  return (
    <div className="modal-backdrop" style={{ zIndex: 9000 }} onMouseDown={e => { if (e.currentTarget === e.target && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 440 }}>
        <div className="modal-header">
          <div><p className="eyebrow">CATEGORY</p><h2 style={{ fontSize: 17 }}>{initial ? 'Edit category' : 'Add category'}</h2></div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={busy}>×</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {!initial && companies.length > 1 && (
            <label style={field}><span style={label}>Company *</span>
              <select value={companyId} onChange={e => setCompanyId(Number(e.target.value))} style={input}>
                {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
          )}
          <label style={field}><span style={label}>Name *</span><input value={name} onChange={e => setName(e.target.value)} style={input} /></label>
          <label style={field}><span style={label}>Code prefix</span><input value={codePrefix} onChange={e => setPrefix(e.target.value.toUpperCase())} style={input} placeholder="e.g. HW" maxLength={8} /></label>
          {initial && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active
            </label>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="secondary-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="primary-btn" disabled={busy || !name.trim()}
            onClick={() => onSave({ companyId, name, codePrefix, active })}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
      {confirmNode}
    </div>
  );
}

const filterInput: CSSProperties = { height: 36, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, minWidth: 140 };
const field: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6 };
const label: CSSProperties = { fontSize: 12, fontWeight: 600, color: '#475569' };
const input: CSSProperties = { height: 38, padding: '0 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 };
const muted: CSSProperties = { fontSize: 11, color: '#94a3b8', display: 'block' };
