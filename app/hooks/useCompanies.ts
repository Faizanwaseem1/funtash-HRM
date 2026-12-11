'use client';

import { useEffect, useState } from 'react';
import { registerCompanies } from '@/app/types/hrm';

export type CompanyOption = { id: number; name: string };


export function useCompanies() {
  const [companies, setCompanies] = useState<CompanyOption[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/companies', { cache: 'no-store' })
      .then(res => res.json() as Promise<{ companies?: CompanyOption[] }>)
      .then(data => {
        if (active && Array.isArray(data.companies)) {
          registerCompanies(data.companies as any);
          setCompanies(data.companies);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const companyNames = companies.map(c => c.name);

  return { companies, companyNames, loading };
}
