import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword, checkPasswordStrength } from '@/app/lib/auth/password';
import {
  buildCsrfCookie,
  buildLogoutCookies,
  buildSessionCookie,
  CSRF_COOKIE,
  parseCookies,
  SESSION_COOKIE,
} from '@/app/lib/auth/session';
import { verifyCsrf } from '@/app/lib/auth/csrf';

describe('auth password utilities', () => {
  it('hashes and verifies matching passwords and rejects wrong passwords', async () => {
    const hash = await hashPassword('StrongPass123');
    expect(hash.startsWith('pbkdf2$100000$')).toBe(true);
    expect(await verifyPassword('StrongPass123', hash)).toBe(true);
    expect(await verifyPassword('WrongPass123', hash)).toBe(false);
    expect(await verifyPassword('StrongPass123', 'invalid-format')).toBe(false);
  });

  it('enforces password strength rules', () => {
    expect(checkPasswordStrength('short1A').ok).toBe(false);
    expect(checkPasswordStrength('alllowercase12').ok).toBe(false);
    expect(checkPasswordStrength('ALLUPPERCASE12').ok).toBe(false);
    expect(checkPasswordStrength('NoDigitsHereAtAll').ok).toBe(false);
    expect(checkPasswordStrength('ValidPass123').ok).toBe(true);
  });
});

describe('session & remember-me cookies', () => {
  const localReq = new Request('http://localhost:3000/api/auth/login');
  const httpsReq = new Request('https://hrm.example.com/api/auth/login');

  it('sets Max-Age for persistent Remember Me sessions and omits it for session-only cookies', () => {
    const persistent = buildSessionCookie('tok123', 604800, localReq);
    expect(persistent).toContain(`${SESSION_COOKIE}=tok123`);
    expect(persistent).toContain('HttpOnly');
    expect(persistent).toContain('Max-Age=604800');
    expect(persistent).not.toContain('Secure');

    const ephemeral = buildSessionCookie('tok123', null, httpsReq);
    expect(ephemeral).toContain('Secure');
    expect(ephemeral).not.toContain('Max-Age=');

    const csrfEphemeral = buildCsrfCookie('csrf123', null, httpsReq);
    expect(csrfEphemeral).toContain(`${CSRF_COOKIE}=csrf123`);
    expect(csrfEphemeral).not.toContain('HttpOnly');
    expect(csrfEphemeral).not.toContain('Max-Age=');
  });

  it('builds logout cookies with Max-Age=0 and parses cookie headers', () => {
    const cookies = buildLogoutCookies(localReq);
    expect(cookies).toHaveLength(2);
    expect(cookies[0]).toContain(`${SESSION_COOKIE}=`);
    expect(cookies[0]).toContain('Max-Age=0');
    expect(cookies[1]).toContain(`${CSRF_COOKIE}=`);
    expect(cookies[1]).toContain('Max-Age=0');

    const parsed = parseCookies(new Request('http://localhost:3000', { headers: { cookie: 'a=1; b=two=3' } }));
    expect(parsed).toEqual({ a: '1', b: 'two=3' });
  });
});

describe('CSRF verification', () => {
  it('allows safe methods without CSRF header and validates mutations', () => {
    const getReq = new Request('http://localhost:3000/api/companies', { method: 'GET' });
    expect(verifyCsrf(getReq, 'secret')).toBe(true);

    const badPost = new Request('http://localhost:3000/api/companies', {
      method: 'POST',
      headers: { cookie: `${CSRF_COOKIE}=secret` },
    });
    expect(verifyCsrf(badPost, 'secret')).toBe(false);

    const goodPost = new Request('http://localhost:3000/api/companies', {
      method: 'POST',
      headers: {
        cookie: `${CSRF_COOKIE}=secret`,
        'x-csrf-token': 'secret',
      },
    });
    expect(verifyCsrf(goodPost, 'secret')).toBe(true);
  });
});
