'use client';

import { useMemo } from 'react';

/**
 * Dynamic company badge system.
 * - Every company name gets a unique color from a 12-color palette.
 * - Colors are assigned on first encounter and never reused within a session.
 * - Any new company automatically gets the next available color + a name-based icon.
 */

type Badge = {
  background: string;
  color: string;
  borderColor: string;
  icon: string;
};

const PALETTE: Badge[] = [
  { background: '#eff6ff', color: '#1d4ed8', borderColor: '#bfdbfe', icon: '🏢' }, // 0 blue
  { background: '#faf5ff', color: '#7e22ce', borderColor: '#e9d5ff', icon: '🍇' }, // 1 purple
  { background: '#fff7ed', color: '#c2410c', borderColor: '#fed7aa', icon: '🏗️' }, // 2 orange
  { background: '#ecfdf5', color: '#047857', borderColor: '#a7f3d0', icon: '🌿' }, // 3 green
  { background: '#fef2f2', color: '#b91c1c', borderColor: '#fecaca', icon: '🔴' }, // 4 red
  { background: '#f0f9ff', color: '#0369a1', borderColor: '#bae6fd', icon: '💧' }, // 5 sky
  { background: '#fefce8', color: '#a16207', borderColor: '#fef08a', icon: '⭐' }, // 6 yellow
  { background: '#fdf4ff', color: '#a21caf', borderColor: '#f5d0fe', icon: '🌸' }, // 7 fuchsia
  { background: '#f0fdfa', color: '#0f766e', borderColor: '#99f6e4', icon: '🌊' }, // 8 teal
  { background: '#f5f3ff', color: '#6d28d9', borderColor: '#ddd6fe', icon: '💎' }, // 9 violet
  { background: '#fff1f2', color: '#be123c', borderColor: '#fecdd3', icon: '🌹' }, // 10 rose
  { background: '#f7fee7', color: '#4d7c0f', borderColor: '#d9f99d', icon: '🍃' }, // 11 lime
];

const NEUTRAL: Badge = {
  background: '#f1f5f9',
  color: '#475569',
  borderColor: '#e2e8f0',
  icon: '🏢',
};

function iconFor(name: string, fallback: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('grape'))    return '🍇';
  if (lower.includes('funtash'))  return '🏢';
  if (lower.includes('rmaac'))    return '🏗️';
  if (lower.includes('tech'))     return '💻';
  if (lower.includes('lab'))      return '🧪';
  if (lower.includes('solution')) return '⚙️';
  if (lower.includes('consult'))  return '📊';
  if (lower.includes('media'))    return '🎬';
  if (lower.includes('group'))    return '🏛️';
  if (lower.includes('system'))   return '🖥️';
  if (lower.includes('software')) return '💾';
  return fallback;
}

const companyColorMap = new Map<string, number>();
const takenColors = new Set<number>();

/* Pre-seed known companies so they always keep the same color */
(function seedKnown() {
  companyColorMap.set('Funtash Technologies', 0);
  takenColors.add(0);
  companyColorMap.set('Grape Technologies', 1);
  takenColors.add(1);
  companyColorMap.set('RMAAC', 2);
  takenColors.add(2);
})();

function assignColor(name: string): number {
  const key = name.trim();
  if (companyColorMap.has(key)) return companyColorMap.get(key)!;

  let idx = 0;
  while (takenColors.has(idx) && idx < PALETTE.length) idx++;
  if (idx >= PALETTE.length) idx = idx % PALETTE.length;

  companyColorMap.set(key, idx);
  takenColors.add(idx);
  return idx;
}

/**
 * The single function every page should call to get a company badge.
 */
export function getCompanyBadge(name?: string | null): Badge {
  const clean = (name || '').trim();
  if (!clean || clean === 'Unknown' || clean === 'Not configured') {
    return NEUTRAL;
  }

  const lower = clean.toLowerCase();

  /* Case-insensitive match against already-assigned names */
  for (const [key, idx] of companyColorMap.entries()) {
    if (key.toLowerCase() === lower) {
      const c = PALETTE[idx];
      return { ...c, icon: iconFor(key, c.icon) };
    }
  }

  /* Keyword aliases — new spellings of known companies inherit their color */
  if (lower.includes('funtash')) {
    companyColorMap.set(clean, 0);
    takenColors.add(0);
    return { ...PALETTE[0], icon: '🏢' };
  }
  if (lower.includes('grape')) {
    companyColorMap.set(clean, 1);
    takenColors.add(1);
    return { ...PALETTE[1], icon: '🍇' };
  }
  if (lower.includes('rmaac')) {
    companyColorMap.set(clean, 2);
    takenColors.add(2);
    return { ...PALETTE[2], icon: '🏗️' };
  }

  /* Brand-new company — assign the next free color */
  const idx = assignColor(clean);
  const c = PALETTE[idx];
  return { ...c, icon: iconFor(clean, c.icon) };
}

/**
 * React component wrapper — for places that prefer JSX.
 */
export function CompanyBadge({
  name,
  fontSize = '9.5px',
}: {
  name?: string | null;
  fontSize?: string;
}) {
  const badge = useMemo(() => getCompanyBadge(name), [name]);
  const label = (name || 'Unknown').trim();

  return (
    <span
      style={{
        fontSize,
        fontWeight: 700,
        padding: '1px 6px',
        borderRadius: '4px',
        border: `1px solid ${badge.borderColor}`,
        background: badge.background,
        color: badge.color,
        whiteSpace: 'nowrap',
        display: 'inline-flex',
        alignItems: 'center',
        gap: '3px',
      }}
    >
      {badge.icon} {label}
    </span>
  );
}