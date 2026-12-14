export type NationalIdCountryCode = 'PK' | 'AE' | 'SA' | 'IN' | 'US' | 'GB' | 'OTHER';

export interface NationalIdConfig {
  code: NationalIdCountryCode;
  country: string;
  label: string;
  placeholder: string;
  maxLength: number;
  numericOnly: boolean;
  hint: string;
  format: (raw: string) => string;
  validate: (value: string) => string | null; // returns error message or null if valid
}

function onlyDigits(raw: string, max: number): string {
  return raw.replace(/\D/g, '').slice(0, max);
}

function formatGrouped(digits: string, groups: number[]): string {
  const parts: string[] = [];
  let idx = 0;
  for (const size of groups) {
    if (idx >= digits.length) break;
    parts.push(digits.slice(idx, idx + size));
    idx += size;
  }
  return parts.join('-');
}

export const NATIONAL_ID_CONFIGS: NationalIdConfig[] = [
  {
    code: 'PK',
    country: 'Pakistan (CNIC)',
    label: 'CNIC / NADRA Number',
    placeholder: '37405-0000000-0',
    maxLength: 15,
    numericOnly: true,
    hint: '13 digits (XXXXX-XXXXXXX-X)',
    format: raw => formatGrouped(onlyDigits(raw, 13), [5, 7, 1]),
    validate: val => {
      const digits = onlyDigits(val, 20);
      return digits.length === 13 ? null : 'CNIC / NADRA Number must be 13 digits.';
    },
  },
  {
    code: 'AE',
    country: 'UAE (Emirates ID)',
    label: 'Emirates ID',
    placeholder: '784-1990-1234567-1',
    maxLength: 18,
    numericOnly: true,
    hint: '15 digits (784-XXXX-XXXXXXX-X)',
    format: raw => formatGrouped(onlyDigits(raw, 15), [3, 4, 7, 1]),
    validate: val => {
      const digits = onlyDigits(val, 20);
      return digits.length === 15 ? null : 'Emirates ID must be 15 digits.';
    },
  },
  {
    code: 'SA',
    country: 'Saudi Arabia (National ID / Iqama)',
    label: 'National ID / Iqama',
    placeholder: '1023456789',
    maxLength: 10,
    numericOnly: true,
    hint: '10 digits',
    format: raw => onlyDigits(raw, 10),
    validate: val => {
      const digits = onlyDigits(val, 20);
      return digits.length === 10 ? null : 'Saudi National ID / Iqama must be 10 digits.';
    },
  },
  {
    code: 'IN',
    country: 'India (Aadhaar)',
    label: 'Aadhaar Number',
    placeholder: '1234-5678-9012',
    maxLength: 14,
    numericOnly: true,
    hint: '12 digits (XXXX-XXXX-XXXX)',
    format: raw => formatGrouped(onlyDigits(raw, 12), [4, 4, 4]),
    validate: val => {
      const digits = onlyDigits(val, 20);
      return digits.length === 12 ? null : 'Aadhaar Number must be 12 digits.';
    },
  },
  {
    code: 'US',
    country: 'United States (SSN)',
    label: 'SSN / National ID',
    placeholder: '123-45-6789',
    maxLength: 11,
    numericOnly: true,
    hint: '9 digits (XXX-XX-XXXX)',
    format: raw => formatGrouped(onlyDigits(raw, 9), [3, 2, 4]),
    validate: val => {
      const digits = onlyDigits(val, 20);
      return digits.length === 9 ? null : 'SSN must be 9 digits.';
    },
  },
  {
    code: 'GB',
    country: 'United Kingdom (NIN)',
    label: 'National Insurance No.',
    placeholder: 'QQ123456C',
    maxLength: 9,
    numericOnly: false,
    hint: '9 characters (e.g. QQ123456C)',
    format: raw => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9),
    validate: val => {
      const cleaned = val.toUpperCase().replace(/[^A-Z0-9]/g, '');
      return /^[A-Z]{2}\d{6}[A-Z]$/.test(cleaned) ? null : 'UK National Insurance No. must match AA123456A.';
    },
  },
  {
    code: 'OTHER',
    country: 'Other / International',
    label: 'National ID / Passport',
    placeholder: 'ID or Passport Number',
    maxLength: 25,
    numericOnly: false,
    hint: '4–25 letters, digits, or dashes',
    format: raw => raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 25),
    validate: val => {
      const cleaned = val.trim();
      return cleaned.length >= 4 && cleaned.length <= 25 ? null : 'National ID / Passport must be 4–25 characters.';
    },
  },
];

export function getNationalIdConfig(code?: string | null): NationalIdConfig {
  const found = NATIONAL_ID_CONFIGS.find(c => c.code === String(code || '').toUpperCase());
  return found ?? NATIONAL_ID_CONFIGS[0];
}

export function detectNationalIdCountry(value?: string | null, nationality?: string | null): NationalIdCountryCode {
  const nat = String(nationality || '').trim().toLowerCase();
  if (nat.includes('uae') || nat.includes('emirate')) return 'AE';
  if (nat.includes('saudi')) return 'SA';
  if (nat.includes('india')) return 'IN';
  if (nat.includes('usa') || nat.includes('american') || nat.includes('united states')) return 'US';
  if (nat.includes('uk') || nat.includes('british') || nat.includes('united kingdom')) return 'GB';

  const val = String(value || '').trim();
  if (!val) return 'PK';
  const digits = val.replace(/\D/g, '');
  if (/^\d{5}-\d{7}-\d$/.test(val) || digits.length === 13) return 'PK';
  if (/^\d{3}-\d{4}-\d{7}-\d$/.test(val) || digits.length === 15) return 'AE';
  if (/^\d{10}$/.test(val)) return 'SA';
  if (/^\d{4}-\d{4}-\d{4}$/.test(val) || digits.length === 12) return 'IN';
  if (/^\d{3}-\d{2}-\d{4}$/.test(val) || digits.length === 9) return 'US';
  if (/^[A-Z]{2}\d{6}[A-Z]$/i.test(val)) return 'GB';
  return 'OTHER';
}
