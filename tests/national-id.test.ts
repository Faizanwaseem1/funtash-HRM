import { describe, expect, it } from 'vitest';
import { detectNationalIdCountry, getNationalIdConfig } from '../app/lib/employees/national-id';

describe('National ID configurability', () => {
  it('formats and validates Pakistani CNIC (13 digits)', () => {
    const pk = getNationalIdConfig('PK');
    expect(pk.format('3740512345671')).toBe('37405-1234567-1');
    expect(pk.validate('37405-1234567-1')).toBeNull();
    expect(pk.validate('12345')).toMatch(/13 digits/i);
  });

  it('formats and validates UAE Emirates ID (15 digits)', () => {
    const ae = getNationalIdConfig('AE');
    expect(ae.format('784199012345671')).toBe('784-1990-1234567-1');
    expect(ae.validate('784-1990-1234567-1')).toBeNull();
    expect(ae.validate('7841990')).toMatch(/15 digits/i);
  });

  it('validates UK NIN and International ID formats', () => {
    const gb = getNationalIdConfig('GB');
    expect(gb.format('qq123456c')).toBe('QQ123456C');
    expect(gb.validate('QQ123456C')).toBeNull();
    expect(gb.validate('12345')).toMatch(/AA123456A/);

    const other = getNationalIdConfig('OTHER');
    expect(other.format('ab-987654!')).toBe('AB-987654');
    expect(other.validate('AB-987654')).toBeNull();
    expect(other.validate('A1')).toMatch(/4–25/);
  });

  it('auto-detects country from nationality or existing ID format', () => {
    expect(detectNationalIdCountry('', 'UAE')).toBe('AE');
    expect(detectNationalIdCountry('784-1990-1234567-1', '')).toBe('AE');
    expect(detectNationalIdCountry('37405-1234567-1', 'Pakistani')).toBe('PK');
    expect(detectNationalIdCountry('QQ123456C', '')).toBe('GB');
  });
});
