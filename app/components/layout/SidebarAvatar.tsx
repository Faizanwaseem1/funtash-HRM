'use client';

export const initialsOf = (s: string) =>
  (s || '?').split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';

/** Round avatar: the company's logo if it has one, else the person's initials. */
export function SidebarAvatar({ name, logoUrl, size }: { name: string; logoUrl?: string | null; size: number }) {
  const base = {
    width: size,
    height: size,
    borderRadius: '50%',
    flexShrink: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    boxSizing: 'border-box' as const,
  };
  if (logoUrl) {
    return (
      <div style={{ ...base, background: '#fff', overflow: 'hidden', border: '2px solid #38bdf8', boxShadow: '0 2px 8px rgba(56,189,248,.35)' }}>
        <img src={logoUrl} alt="" style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center', borderRadius: '50%' }} />
      </div>
    );
  }
  return (
    <div style={{ ...base, background: 'linear-gradient(135deg,#2563eb,#38bdf8)', color: '#fff', fontWeight: 800, fontSize: size * 0.36, boxShadow: '0 2px 8px rgba(37,99,235,.35)' }}>
      {initialsOf(name)}
    </div>
  );
}
