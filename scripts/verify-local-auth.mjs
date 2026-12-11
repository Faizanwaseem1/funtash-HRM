const base = 'http://localhost:3000';

const loginRes = await fetch(`${base}/api/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    email: 'superadmin@funtashtech.com',
    password: 'LocalDevAdmin1',
  }),
});
const loginBody = await loginRes.text();
const setCookie = loginRes.headers.getSetCookie?.() || [];
console.log('LOGIN', loginRes.status, loginBody.slice(0, 200));
console.log('Set-Cookie count', setCookie.length, setCookie);

const cookie = setCookie
  .map((c) => c.split(';')[0])
  .filter(Boolean)
  .join('; ');
console.log('Cookie header:', cookie);

for (const path of ['/api/companies', '/api/employees', '/api/auth/me']) {
  const res = await fetch(`${base}${path}`, {
    headers: { cookie, 'x-csrf-token': cookie.match(/hrm_csrf=([^;]+)/)?.[1] || '' },
  });
  const text = await res.text();
  console.log(path, '=>', res.status, text.slice(0, 220).replace(/\s+/g, ' '));
}
