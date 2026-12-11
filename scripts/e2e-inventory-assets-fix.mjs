/**
 * Local HTTP E2E: allocate 2 → Assets tab API shows them → Inventory Allocated has Employee ID · Name
 * → return 1 → Assets drops to 1, History shows both.
 */
const base = process.env.BASE_URL || 'http://localhost:3000';

function cookieHeader(res) {
  const set = res.headers.getSetCookie?.() || [];
  return set.map((c) => c.split(';')[0]).filter(Boolean).join('; ');
}

async function api(path, { method = 'GET', cookie = '', body } = {}) {
  const headers = { cookie };
  const csrf = cookie.match(/hrm_csrf=([^;]+)/)?.[1];
  if (csrf) headers['x-csrf-token'] = csrf;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text, cookie: cookie || cookieHeader(res) };
}

function fail(msg, extra) {
  console.error('FAIL:', msg, extra ? JSON.stringify(extra, null, 2) : '');
  process.exit(1);
}

const login = await api('/api/auth/login', {
  method: 'POST',
  body: { email: 'superadmin@funtashtech.com', password: 'LocalDevAdmin1' },
});
if (login.status !== 200) fail('login', { status: login.status, body: login.text.slice(0, 300) });
const cookie = cookieHeader(
  // re-login to capture Set-Cookie from Response — fetch above already consumed; redo
  await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'superadmin@funtashtech.com', password: 'LocalDevAdmin1' }),
  }),
);
if (!cookie) fail('no session cookie');

const empRes = await api('/api/employees', { cookie });
const employees = empRes.json?.employees || [];
const emp = employees.find((e) => String(e.status || 'active').toLowerCase() !== 'inactive'
  && Number(e.id || e.dbId) > 0
  && Number(e.company_id || e.companyId) > 0);
if (!emp) fail('no active employee');
const employeeId = Number(emp.id || emp.dbId);
const companyId = Number(emp.company_id || emp.companyId);
const staffId = String(emp.staffId || emp.staff_id || '');
const empName = String(emp.name || emp.full_name || '');
console.log('EMP', { employeeId, companyId, staffId, empName });

const stockRes = await api(`/api/inventory/stock?companyId=${companyId}`, { cookie });
if (stockRes.status !== 200) fail('stock', stockRes);
const products = stockRes.json?.products || [];
let itemIds = [];
for (const p of products) {
  for (const u of p.units || []) {
    if (itemIds.length < 2) itemIds.push(Number(u.id));
  }
  if (itemIds.length >= 2) break;
}
if (itemIds.length < 2) {
  const itemsRes = await api(`/api/inventory/items?companyId=${companyId}&status=available`, { cookie });
  const avail = (itemsRes.json?.items || []).filter((i) => i.status === 'available');
  itemIds = avail.slice(0, 2).map((i) => i.id);
}
if (itemIds.length < 2) fail('need 2 available items', { itemIds, stockKeys: Object.keys(stockRes.json || {}) });
console.log('ITEMS', itemIds);

const beforeAssets = await api(`/api/inventory/my?employeeId=${employeeId}`, { cookie });
if (beforeAssets.status !== 200) fail('assets before', beforeAssets);
const beforeCount = (beforeAssets.json?.assets || []).length;
console.log('ASSETS_BEFORE', beforeCount, beforeAssets.json?.assets?.slice?.(0, 2));

const alloc = await api('/api/inventory/allocations/bulk', {
  method: 'POST',
  cookie,
  body: {
    employeeId,
    lines: [{ itemIds }],
    conditionAtIssue: 'good',
    notes: 'e2e-assets-fix',
  },
});
if (alloc.status !== 200) fail('bulk allocate', { status: alloc.status, body: alloc.json || alloc.text });
console.log('ALLOCATED', alloc.json);

const afterAssets = await api(`/api/inventory/my?employeeId=${employeeId}`, { cookie });
if (afterAssets.status !== 200) fail('assets after allocate', afterAssets);
const assets = afterAssets.json?.assets || [];
const got = assets.filter((a) => itemIds.includes(a.id));
console.log('ASSETS_AFTER', assets.length, 'matched', got.map((a) => ({ code: a.assetCode, name: a.name, alloc: a.allocationId })));
if (got.length !== 2) fail('Assets tab missing newly allocated items', { got, itemIds, assets });

const allocatedTab = await api(`/api/inventory/items?tab=allocated&companyId=${companyId}`, { cookie });
const allocatedItems = (allocatedTab.json?.items || []).filter((i) => itemIds.includes(i.id));
console.log('ALLOCATED_TAB', allocatedItems.map((i) => ({
  code: i.assetCode,
  allocatedTo: i.allocatedTo,
  employeeCode: i.employeeCode || i.holderEmployeeCode,
  employeeName: i.employeeName || i.holderName,
})));
for (const i of allocatedItems) {
  const code = i.employeeCode || i.holderEmployeeCode || '';
  const name = i.employeeName || i.holderName || '';
  const label = i.allocatedTo || `${code} · ${name}`;
  if (staffId && !String(code).includes(staffId) && !label.includes(staffId)) {
    fail('Allocated tab missing Employee ID (staff_id)', { staffId, i });
  }
  if (empName && !String(name).includes(empName.split(' ')[0]) && !label.includes(empName.split(' ')[0])) {
    fail('Allocated tab missing employee name', { empName, i });
  }
  if (/ZK-|biometric/i.test(String(code))) fail('showing biometric/employee_code instead of staff_id', { code });
}

const returnTarget = got[0];
const ret = await api(`/api/inventory/allocations/${returnTarget.allocationId}/return`, {
  method: 'POST',
  cookie,
  body: { conditionAtReturn: 'good', returnReason: 'not needed', notes: 'e2e return' },
});
if (ret.status !== 200) fail('return', ret);
console.log('RETURNED', returnTarget.assetCode);

const afterReturn = await api(`/api/inventory/my?employeeId=${employeeId}`, { cookie });
const still = (afterReturn.json?.assets || []).filter((a) => itemIds.includes(a.id));
console.log('ASSETS_AFTER_RETURN', still.map((a) => a.assetCode));
if (still.length !== 1) fail('expected exactly 1 remaining asset after return', { still });
if (still.some((a) => a.id === returnTarget.id)) fail('returned item still in Assets');

const hist = await api(`/api/inventory/allocations?itemId=${returnTarget.id}`, { cookie });
const rows = hist.json?.allocations || [];
console.log('HISTORY', rows.map((r) => ({
  allocatedTo: r.allocatedTo,
  employeeCode: r.employeeCode,
  employeeName: r.employeeName,
  returnedAt: r.returnedAt,
})));
if (!rows.length) fail('history empty for returned item');
if (!rows.some((r) => r.returnedAt != null)) fail('history missing returned row');
if (!rows.some((r) => r.employeeCode || r.allocatedTo)) fail('history missing employee code');

console.log('PASS');
