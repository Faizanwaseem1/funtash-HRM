'use client';

export function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(/(?:^|;\s*)hrm_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}) {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    const token = readCsrfCookie();
    if (token) headers.set('x-csrf-token', token);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}