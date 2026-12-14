'use client';

import { useState, type CSSProperties } from 'react';
import { RATING_LABELS } from '@/app/lib/employees/inactivation';

export function RatingStars({
  value,
  onChange,
  size = 18,
  showLabel = true,
}: {
  value: number | null;
  onChange?: (n: number | null) => void;
  size?: number;
  showLabel?: boolean;
}) {
  const [hover, setHover] = useState(0);
  const current = value ?? 0;
  const shown = onChange ? (hover || current) : current;

  return (
    <div
      style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
      onMouseLeave={() => onChange && setHover(0)}
    >
      {[1, 2, 3, 4, 5].map(n =>
        onChange ? (
          <button
            key={n}
            type="button"
            aria-label={`${n} – ${RATING_LABELS[n]}`}
            onMouseEnter={() => setHover(n)}
            onClick={() => onChange(current === n ? null : n)}
            style={{
              border: 0,
              background: 'none',
              cursor: 'pointer',
              fontSize: size,
              lineHeight: 1,
              padding: 1,
              color: n <= shown ? '#f59e0b' : '#cbd5e1',
            }}
          >
            ★
          </button>
        ) : (
          <span
            key={n}
            style={{
              fontSize: size,
              lineHeight: 1,
              color: n <= shown ? '#f59e0b' : '#e2e8f0',
            }}
          >
            ★
          </span>
        ),
      )}
      {showLabel && (
        <span style={{ marginLeft: 4, fontSize: 12, fontWeight: 600, color: shown ? '#0f172a' : '#94a3b8' }}>
          {shown ? `${shown}/5 · ${RATING_LABELS[shown]}` : 'Not rated'}
        </span>
      )}
    </div>
  );
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const pct = Math.min(100, Math.max(0, Math.round(value || 0)));
  const barColor = color || (pct >= 80 ? '#16a34a' : pct >= 50 ? '#2563eb' : '#d97706');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 110 }}>
      <div style={{ flex: 1, height: 7, borderRadius: 999, background: '#e2e8f0', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: barColor, borderRadius: 999 }} />
      </div>
      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#334155', minWidth: 34, textAlign: 'right' }}>{pct}%</span>
    </div>
  );
}

export const fmtDate = (v: string | number | null | undefined) => {
  if (!v) return '—';
  const d = typeof v === 'number' ? new Date(v) : new Date(`${v}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: typeof v === 'number' ? 'Asia/Karachi' : 'UTC',
  });
};

export const pmsLabelStyle: CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  color: '#475569',
  marginBottom: 5,
  textTransform: 'uppercase',
  letterSpacing: '.03em',
};

export const pmsInputStyle: CSSProperties = {
  width: '100%',
  height: 38,
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  padding: '0 10px',
  fontSize: 13,
  background: '#fff',
  boxSizing: 'border-box',
};

export const pmsTextareaStyle: CSSProperties = {
  ...pmsInputStyle,
  height: 'auto',
  padding: '9px 10px',
  resize: 'vertical',
  fontFamily: 'inherit',
};
