'use client';

import { useEffect, useMemo, useState } from 'react';
import { DepartmentSelect } from '@/app/components/common/DepartmentSelect';

export type DesignationCategory = { id: number; companyId: number; company: string; department: string; name: string; inUse: number };

async function fetchCategories(): Promise<DesignationCategory[]> {
  const res = await fetch('/api/designations/categories', { cache: 'no-store' });
  const data = (await res.json().catch(() => ({}))) as { categories?: DesignationCategory[] };
  return data.categories || [];
}

async function addCategory(companyId: number, department: string, name: string) {
  const res = await fetch('/api/designations/categories', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ companyId, department, name }),
  });
  const data = (await res.json().catch(() => ({}))) as { categories?: DesignationCategory[]; error?: string };
  if (!res.ok) throw new Error(data.error || `Could not add category (HTTP ${res.status}).`);
  return data.categories || [];
}

/**
 * Category dropdown for a designation: only the categories of the chosen company + department,
 * with "＋ New" to add one on the spot.
 */
export function CategoryPicker({
  companyId,
  department,
  value,
  onChange,
}: {
  companyId: number;
  department: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [all, setAll] = useState<DesignationCategory[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { fetchCategories().then(setAll).catch(() => {}); }, []);

  const options = useMemo(
    () => all.filter(c => c.companyId === Number(companyId) && c.department === department).map(c => c.name),
    [all, companyId, department],
  );

  // Keep the selection valid for the chosen department.
  useEffect(() => {
    if (!department) return;
    if (value && !options.includes(value) && all.length) onChange(options[0] || '');
    if (!value && options.length) onChange(options[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options.join('|'), department]);

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const list = await addCategory(Number(companyId), department, name.trim());
      setAll(list);
      onChange(name.trim().replace(/\s+/g, ' '));
      setName('');
      setAdding(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!companyId || !department) {
    return <select disabled><option>Choose company and department first</option></select>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {adding ? (
        <div style={{ display: 'flex', gap: 6 }}>
          <input autoFocus value={name} maxLength={60} placeholder={`New category in ${department}`}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') setAdding(false); }}
            style={{ flex: 1 }} />
          <button type="button" className="primary-btn" style={{ padding: '0 12px' }} disabled={busy || !name.trim()} onClick={save}>{busy ? '…' : 'Add'}</button>
          <button type="button" className="secondary-btn" style={{ padding: '0 10px' }} onClick={() => { setAdding(false); setError(''); }}>Cancel</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 6 }}>
          <select value={value} onChange={e => onChange(e.target.value)} style={{ flex: 1 }}>
            {options.length === 0 && <option value="">No categories yet — add one</option>}
            {options.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
          <button type="button" className="secondary-btn" style={{ padding: '0 10px', whiteSpace: 'nowrap' }} onClick={() => setAdding(true)}>New</button>
        </div>
      )}
      {error && <small style={{ color: '#b91c1c', fontSize: 11.5 }}>{error}</small>}
    </div>
  );
}

/** "Manage categories" window on the Designations page. */
export function CategoriesModal({
  companies,
  onClose,
  onChanged,
}: {
  companies: { id: number; name: string }[];
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [list, setList] = useState<DesignationCategory[] | null>(null);
  const [companyId, setCompanyId] = useState<number>(0);
  const [department, setDepartment] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => { fetchCategories().then(setList).catch(() => setList([])); }, []);
  useEffect(() => { if (!companyId && companies.length) setCompanyId(companies[0].id); }, [companies, companyId]);

  const shown = (list || []).filter(c => c.companyId === companyId);
  const byDept = shown.reduce<Record<string, DesignationCategory[]>>((acc, c) => {
    (acc[c.department] ||= []).push(c);
    return acc;
  }, {});

  const add = async () => {
    if (!department.trim()) return setError('Choose the department.');
    if (!name.trim()) return setError('Type the category name.');
    setBusy('add');
    setError('');
    try {
      setList(await addCategory(companyId, department.trim(), name.trim()));
      setName('');
      onChanged?.();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const remove = async (c: DesignationCategory) => {
    if (!window.confirm(`Delete category "${c.name}" from ${c.department}?`)) return;
    setBusy(`del-${c.id}`);
    setError('');
    try {
      const res = await fetch(`/api/designations/categories?id=${c.id}`, { method: 'DELETE' });
      const data = (await res.json().catch(() => ({}))) as { categories?: DesignationCategory[]; error?: string };
      if (!res.ok) { setError(data.error || 'Could not delete.'); return; }
      setList(data.categories || []);
      onChanged?.();
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.currentTarget === e.target) onClose(); }}>
      <div className="modal" style={{ maxWidth: 640 }}>
        <div className="modal-header">
          <div>
            <p className="eyebrow">ORGANIZATION SETUP</p>
            <h2>Designation categories</h2>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#64748b' }}>Each department has its own list of categories.</p>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose}>×</button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-grid">
            {companies.length > 1 && (
              <label className="field">
                <span>Company</span>
                <select value={companyId} onChange={e => setCompanyId(Number(e.target.value))}>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            )}
            <label className="field">
              <span>Department</span>
              <DepartmentSelect value={department} onChange={setDepartment} />
            </label>
            <label className="field">
              <span>New category</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <input value={name} maxLength={60} placeholder="e.g. Senior Staff" onChange={e => setName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} style={{ flex: 1 }} />
                <button type="button" className="primary-btn" disabled={busy === 'add'} onClick={add}>{busy === 'add' ? '…' : 'Add'}</button>
              </div>
            </label>
          </div>
          {error && <div style={{ color: '#b91c1c', fontSize: 12.5, fontWeight: 600 }}>{error}</div>}

          <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10 }}>
            {list === null && <div style={{ color: '#64748b', fontSize: 13 }}>Loading…</div>}
            {list !== null && Object.keys(byDept).length === 0 && (
              <div style={{ textAlign: 'center', padding: 20, border: '1px dashed #cbd5e1', borderRadius: 10, color: '#64748b', fontSize: 13 }}>
                No categories yet for this company.
              </div>
            )}
            {Object.entries(byDept).sort(([a], [b]) => a.localeCompare(b)).map(([dept, cats]) => (
              <div key={dept} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 8 }}>{dept}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {cats.map(c => (
                    <span key={c.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 6px 4px 10px', borderRadius: 999, background: '#f1f5f9', border: '1px solid #e2e8f0', fontSize: 12, fontWeight: 600, color: '#0f172a' }}>
                      {c.name}
                      {c.inUse > 0 && <small style={{ color: '#64748b', fontWeight: 500 }}>{c.inUse}</small>}
                      <button type="button" title={c.inUse ? 'In use by designations' : 'Delete'} disabled={!!busy}
                        onClick={() => remove(c)}
                        style={{ border: 0, background: c.inUse ? 'transparent' : '#fee2e2', color: c.inUse ? '#94a3b8' : '#b91c1c', borderRadius: 999, width: 18, height: 18, lineHeight: '16px', cursor: 'pointer', fontSize: 12, padding: 0 }}>
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="primary-btn" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
