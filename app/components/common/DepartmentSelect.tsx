'use client';

import { useEffect, useState } from 'react';

const DEFAULTS = ['Engineering', 'Product', 'Design', 'Human Resource (HR)', 'Sales'];
const NEW = '__new__';

/**
 * Department dropdown built from the departments already used in the database
 * (GET /api/designations) plus "＋ Add new department…", which shows a text box.
 * A new department is saved together with the designation that uses it.
 */
export function DepartmentSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [options, setOptions] = useState<string[]>(DEFAULTS);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    fetch('/api/designations', { cache: 'no-store' })
      .then(r => (r.ok ? (r.json() as Promise<{ designations?: { department?: string }[] }>) : { designations: [] }))
      .then(d => {
        const live = (d.designations || []).map(x => String(x.department || '').trim()).filter(Boolean);
        setOptions(Array.from(new Set([...DEFAULTS, ...live])).sort((a, b) => a.localeCompare(b)));
      })
      .catch(() => {});
  }, []);

  const list = value && !options.includes(value) && !adding ? [...options, value] : options;

  if (adding) {
    return (
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          autoFocus
          placeholder="New department name"
          value={value}
          onChange={e => onChange(e.target.value.replace(/\s+/g, ' ').replace(/^\s/, ''))}
          style={{ flex: 1 }}
        />
        <button type="button" className="secondary-btn" onClick={() => { setAdding(false); onChange(options[0] || ''); }}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <select
      value={value}
      onChange={e => {
        if (e.target.value === NEW) { setAdding(true); onChange(''); }
        else onChange(e.target.value);
      }}
    >
      {list.map(d => <option key={d} value={d}>{d}</option>)}
      <option value={NEW}>＋ Add new department…</option>
    </select>
  );
}
