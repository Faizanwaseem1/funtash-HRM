import { CSRF_COOKIE, parseCookies } from './session';

/**
 * Double-submit cookie check. The client sends the CSRF cookie value
 * back in the X-CSRF-Token header. SameSite=Lax already blocks most
 * CSRF, this is defense in depth.
 *
 * Additionally, we compare the header against the session's stored
 * csrfToken, so a cookie injected by an attacker on a subdomain
 * still can't forge a valid header.
 */
export function verifyCsrf(req: Request, sessionCsrfToken: string): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const header = req.headers.get('x-csrf-token');
  if (!header) return false;
  if (header !== sessionCsrfToken) return false;
  const cookies = parseCookies(req);
  if (cookies[CSRF_COOKIE] !== sessionCsrfToken) return false;
  return true;
}