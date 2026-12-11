'use client';

import { useState } from 'react';
import type { DesignationItem } from '@/app/types/hrm';
import { DepartmentSelect } from './DepartmentSelect';

/**
 * "＋ New designation" button for the employee forms. Opens a small inline form,
 * saves the designation for the selected company, then hands it back so it can be selected.
 */
export function QuickAddDesignation({
  companyName,
  department,
  onCreated,
}: {
  companyName: string;
  department: string;
  onCreated: (d: DesignationItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [dept, setDept] = useState(department);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    if (!name.trim()) return setError('Enter the designation name.');
    if (!dept.trim()) return setError('Choose or type a department.');
    setBusy(true);
    setError('');
    try {
      const companies = (await fetch('/api/companies', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}))) as {
        companies?: { id: number; name: string }[];
      };
      const company = (companies.companies || []).find(c => c.name === companyName);
      if (!company) throw new Error('Select the company first.');
      const res = await fetch('/api/designations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), department: dept.trim(), companyId: company.id, category: 'Technical', status: 'Active' }),
      });
      const data = (await res.json().catch(() => ({}))) as { designation?: DesignationItem; error?: string };
      if (!res.ok || !data.designation) throw new Error(data.error || 'Could not create the designation.');
      onCreated(data.designation);
      setName('');
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const btn: React.CSSProperties = {
    border: '1px solid #bfdbfe', background: '#eff6ff', color: '#1d4ed8', borderRadius: 6,
    padding: '6px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
  };

  if (!open) {
    return (
      <button type="button" style={btn} onClick={() => { setDept(department); setOpen(true); }}>
        ＋ New designation
      </button>
    );
  }
  return (
    <div style={{ gridColumn: '1 / -1', border: '1px solid #c7d2fe', background: '#f8faff', borderRadius: 8, padding: 12, display: 'grid', gap: 8 }}>
      <strong style={{ fontSize: 13 }}>New designation for {companyName || '—'}</strong>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <input autoFocus placeholder="Designation name, e.g. Accountant" value={name} onChange={e => setName(e.target.value)} />
        <DepartmentSelect value={dept} onChange={setDept} />
      </div>
      {error && <small style={{ color: '#dc2626' }}>{error}</small>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button type="button" className="secondary-btn" onClick={() => { setOpen(false); setError(''); }}>Cancel</button>
        <button type="button" className="primary-btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Create & select'}</button>
      </div>
    </div>
  );
}
