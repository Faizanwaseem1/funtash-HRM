'use client';

import { companyLogoSrc, getCompanyDetails } from '@/app/types/hrm';

export function brandShortName(company?: string | null) {
  const first = String(company || '').trim().split(/\s+/)[0] || '';
  return first || 'Funtash';
}

/** Logo for a company: its uploaded logo, else the Funtash logo when no company is known, else an initials badge. */
export function brandLogo(company?: string | null, logoUrl?: string | null) {
  if (logoUrl) return logoUrl;
  if (!company) return '/funtash-logo.png';
  return companyLogoSrc(getCompanyDetails(company));
}

/** Sidebar brand: logo tile + "<Company> HRM". */
export function BrandMark({ company, logoUrl }: { company?: string | null; logoUrl?: string | null }) {
  return (
    <div className="brand" style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
      <div
        style={{
          width: '36px', height: '36px', borderRadius: '9px', background: '#ffffff', overflow: 'hidden',
          display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 12px rgba(0, 0, 0, 0.25)', flexShrink: 0,
        }}
      >
        <img src={brandLogo(company, logoUrl)} alt={`${brandShortName(company)} logo`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      </div>
      <span style={{ fontSize: '19px', fontWeight: 800, letterSpacing: '-0.02em', color: '#ffffff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {brandShortName(company)} <span style={{ color: '#38bdf8' }}>HRM</span>
      </span>
    </div>
  );
}
