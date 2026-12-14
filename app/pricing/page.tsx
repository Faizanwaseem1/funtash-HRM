'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

type PublicPlan = {
  id: number;
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  quarterlyPrice: number;
  annualPrice: number;
  extraEmployeePrice: number;
  currency: string;
  maxEmployees: number;
  maxBranches: number;
  maxAdmins: number;
  features: string[];
  highlights: string[];
  isPopular: boolean;
  ctaLabel: string;
};

type PublicModule = { key: string; label: string; group: string };
type BrandInfo = { name: string; logoUrl: string | null; email: string | null; phone: string | null };

const CURRENCIES = [
  { code: 'USD', label: 'USD · US dollar', rateFromUsd: 1 },
  { code: 'PKR', label: 'PKR · Pakistani rupee', rateFromUsd: 278.5 },
  { code: 'GBP', label: 'GBP · British pound', rateFromUsd: 0.79 },
  { code: 'EUR', label: 'EUR · Euro', rateFromUsd: 0.92 },
  { code: 'AED', label: 'AED · UAE dirham', rateFromUsd: 3.67 },
  { code: 'SAR', label: 'SAR · Saudi riyal', rateFromUsd: 3.75 },
  { code: 'CAD', label: 'CAD · Canadian dollar', rateFromUsd: 1.39 },
  { code: 'AUD', label: 'AUD · Australian dollar', rateFromUsd: 1.54 },
] as const;

function convertAmount(amount: number, fromCode: string, toCode: string): number {
  if (fromCode === toCode) return amount;
  const fromRate = CURRENCIES.find(c => c.code === fromCode)?.rateFromUsd ?? 1;
  const toRate = CURRENCIES.find(c => c.code === toCode)?.rateFromUsd ?? 1;
  const inUsd = amount / fromRate;
  return inUsd * toRate;
}

function fmtCurrency(amount: number, code: string): string {
  const decimals = code === 'PKR' ? 0 : 2;
  return `${code} ${amount.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export default function PricingPage() {
  const [brand, setBrand] = useState<BrandInfo>({ name: 'HRM Platform', logoUrl: null, email: null, phone: null });
  const [plans, setPlans] = useState<PublicPlan[]>([]);
  const [modules, setModules] = useState<PublicModule[]>([]);
  const [billing, setBilling] = useState<'monthly' | 'yearly'>('yearly');
  const [currency, setCurrency] = useState('USD');
  const [loading, setLoading] = useState(true);
  const [selectedPlan, setSelectedPlan] = useState<PublicPlan | null>(null);

  useEffect(() => {
    fetch('/api/public/plans', { cache: 'no-store' })
      .then(r => r.json() as Promise<{ brand?: BrandInfo; plans?: PublicPlan[]; modules?: PublicModule[] }>)
      .then(d => {
        if (d.brand) setBrand(d.brand);
        setPlans(d.plans || []);
        setModules(d.modules || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const monthlyDisplay = (p: PublicPlan) => {
    const raw = billing === 'yearly' ? (p.annualPrice > 0 ? p.annualPrice / 12 : p.monthlyPrice) : p.monthlyPrice;
    return convertAmount(raw, p.currency || 'USD', currency);
  };

  const yearlyTotalDisplay = (p: PublicPlan) => {
    const raw = p.annualPrice > 0 ? p.annualPrice : p.monthlyPrice * 10;
    return convertAmount(raw, p.currency || 'USD', currency);
  };

  const extraEmpDisplay = (p: PublicPlan) => convertAmount(p.extraEmployeePrice || 0, p.currency || 'USD', currency);

  return (
    <div
      style={{
        minHeight: '100vh',
        background: 'radial-gradient(circle at top right, #2e1237 0%, #170a23 48%, #100718 100%)',
        color: '#f8fafc',
      }}
    >
      <header
        style={{
          maxWidth: 1180,
          margin: '0 auto',
          padding: '18px 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {brand.logoUrl ? (
            <img src={brand.logoUrl} alt={brand.name} style={{ width: 34, height: 34, borderRadius: 8, objectFit: 'cover' }} />
          ) : (
            <div style={{ width: 34, height: 34, borderRadius: 8, background: '#d91b42', display: 'grid', placeItems: 'center', fontWeight: 800 }}>
              {brand.name.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div>
            <strong style={{ fontSize: 15, display: 'block', color: '#fff' }}>{brand.name} HRM</strong>
            <span style={{ fontSize: 11.5, color: '#cbd5e1' }}>Attendance, Payroll & Multi-Company HR</span>
          </div>
        </div>
        <Link
          href="/"
          style={{
            background: 'rgba(255,255,255,0.1)',
            border: '1px solid rgba(255,255,255,0.2)',
            color: '#fff',
            padding: '8px 16px',
            borderRadius: 999,
            fontSize: 13,
            fontWeight: 600,
            textDecoration: 'none',
          }}
        >
          Sign In →
        </Link>
      </header>

      <main style={{ maxWidth: 1180, margin: '0 auto', padding: '12px 24px 64px' }}>
        {/* Billing Period & Currency Bar (matches screenshot) */}
        <div
          style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 14,
            padding: '16px 20px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 16,
            marginBottom: 22,
          }}
        >
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f1f5f9', marginBottom: 8 }}>Billing period</div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setBilling('monthly')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 16px',
                  borderRadius: 999,
                  border: `1px solid ${billing === 'monthly' ? '#e11d48' : 'rgba(255,255,255,0.2)'}`,
                  background: billing === 'monthly' ? 'rgba(225,29,72,0.14)' : 'transparent',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: billing === 'monthly' ? '#fb7185' : 'rgba(255,255,255,0.35)' }} />
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBilling('yearly')}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 16px',
                  borderRadius: 999,
                  border: `1px solid ${billing === 'yearly' ? '#e11d48' : 'rgba(255,255,255,0.2)'}`,
                  background: billing === 'yearly' ? 'rgba(225,29,72,0.14)' : 'transparent',
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: billing === 'yearly' ? '#fb7185' : 'rgba(255,255,255,0.35)' }} />
                Yearly
                <span style={{ fontSize: 11, background: '#fff', color: '#881337', padding: '2px 8px', borderRadius: 999, fontWeight: 700 }}>
                  2 months free
                </span>
              </button>
            </div>
          </div>

          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: '#f1f5f9', marginBottom: 8 }}>Currency</div>
            <select
              value={currency}
              onChange={e => setCurrency(e.target.value)}
              style={{
                background: '#1e102e',
                color: '#fff',
                border: '1px solid rgba(255,255,255,0.25)',
                borderRadius: 10,
                padding: '9px 14px',
                fontSize: 13,
                minWidth: 210,
                outline: 0,
              }}
            >
              {CURRENCIES.map(c => (
                <option key={c.code} value={c.code}>{c.label}</option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#cbd5e1' }}>Loading plans…</div>
        ) : !plans.length ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#cbd5e1' }}>No active subscription plans available.</div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 18 }}>
            {plans.map(p => {
              const bullets = p.highlights.length
                ? p.highlights
                : modules.filter(m => p.features.includes(m.key)).map(m => m.label);

              return (
                <div
                  key={p.id}
                  style={{
                    background: p.isPopular
                      ? 'linear-gradient(180deg, rgba(225,29,72,0.16) 0%, rgba(255,255,255,0.03) 42%)'
                      : 'rgba(255,255,255,0.03)',
                    border: p.isPopular ? '1.5px solid #e11d48' : '1px solid rgba(255,255,255,0.14)',
                    borderRadius: 16,
                    padding: 24,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 16,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                      <h2 style={{ margin: 0, fontSize: 20, color: '#fff' }}>{p.name}</h2>
                      {p.isPopular && (
                        <span style={{ background: '#fff', color: '#881337', fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 999 }}>
                          Most popular
                        </span>
                      )}
                    </div>
                    <p style={{ margin: 0, fontSize: 13, color: '#cbd5e1', minHeight: 36 }}>{p.description}</p>
                  </div>

                  <div>
                    <div style={{ fontSize: 30, fontWeight: 800, color: '#fff' }}>
                      {fmtCurrency(monthlyDisplay(p), currency)}
                      <span style={{ fontSize: 13.5, fontWeight: 500, color: '#cbd5e1', marginLeft: 4 }}>/month</span>
                    </div>
                    {billing === 'yearly' && (
                      <div style={{ fontSize: 12.5, color: '#cbd5e1', marginTop: 4 }}>
                        {fmtCurrency(yearlyTotalDisplay(p), currency)} billed yearly
                      </div>
                    )}
                  </div>

                  <div style={{ paddingTop: 14, paddingBottom: 14, borderTop: '1px solid rgba(255,255,255,0.12)', borderBottom: '1px solid rgba(255,255,255,0.12)', fontSize: 12.5 }}>
                    <strong style={{ display: 'block', color: '#fff', marginBottom: 3 }}>
                      {p.maxEmployees > 0 ? `Up to ${p.maxEmployees} employees` : 'Unlimited employees'}
                    </strong>
                    {p.extraEmployeePrice > 0 && (
                      <div style={{ color: '#cbd5e1' }}>
                        +{fmtCurrency(extraEmpDisplay(p), currency)} per extra employee
                      </div>
                    )}
                    {p.code === 'enterprise' && p.maxEmployees > 0 && (
                      <div style={{ color: '#cbd5e1', marginTop: 2 }}>Custom quote above {p.maxEmployees} employees</div>
                    )}
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 9, flex: 1 }}>
                    {bullets.map((b, i) => (
                      <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: 13, color: '#e2e8f0', lineHeight: 1.45 }}>
                        <span style={{ color: '#fb7185', fontWeight: 700, flexShrink: 0 }}>✓</span>
                        <span>{b}</span>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedPlan(p)}
                    style={{
                      width: '100%',
                      padding: '12px 18px',
                      borderRadius: 999,
                      border: 0,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      marginTop: 6,
                      background: p.isPopular ? '#e11d48' : '#ffffff',
                      color: p.isPopular ? '#ffffff' : '#0f172a',
                    }}
                  >
                    {p.ctaLabel || 'Get started'}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {selectedPlan && (
        <div className="modal-backdrop" onClick={() => setSelectedPlan(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 480, color: '#0f172a' }}>
            <div className="modal-header">
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: '#e11d48', textTransform: 'uppercase' }}>Subscribe</p>
                <h2>{selectedPlan.name} Plan</h2>
              </div>
              <button type="button" className="modal-close-btn" onClick={() => setSelectedPlan(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 13.5, color: '#334155' }}>
              <p style={{ margin: 0 }}>
                You selected <strong>{selectedPlan.name}</strong> ({fmtCurrency(monthlyDisplay(selectedPlan), currency)}/month, {billing}).
              </p>
              <p style={{ margin: 0 }}>
                Contact our sales & onboarding team to provision your company workspace and login credentials:
              </p>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 12, display: 'grid', gap: 6 }}>
                {brand.email && <div><strong>Email:</strong> {brand.email}</div>}
                {brand.phone && <div><strong>Phone / WhatsApp:</strong> {brand.phone}</div>}
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="secondary-btn" onClick={() => setSelectedPlan(null)}>Close</button>
              {brand.email && (
                <a
                  href={`mailto:${encodeURIComponent(brand.email)}?subject=${encodeURIComponent(`Subscription Request: ${selectedPlan.name} (${billing} - ${currency})`)}`}
                  className="primary-btn"
                  style={{ textDecoration: 'none' }}
                >
                  Request via Email
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
