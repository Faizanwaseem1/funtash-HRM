import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';

const FILE = 'app/components/employees/Employees.tsx';
if (!existsSync(FILE + '.bak')) copyFileSync(FILE, FILE + '.bak');

let s = readFileSync(FILE, 'utf8');
const nl = s.includes('\r\n') ? '\r\n' : '\n';
s = s.replace(/\r\n/g, '\n');

const oldLine = '{(e as any).biometric_code || e.employee_code || e.id}';
const newLine = '{(e as any).biometric_code || (e as any).employee_code || e.id}';

if (!s.includes(oldLine)) { console.error('ABORT: line not found'); process.exit(2); }
s = s.replace(oldLine, newLine);

writeFileSync(FILE, s.replace(/\n/g, nl), 'utf8');
console.log('OK: fixed line 1143');