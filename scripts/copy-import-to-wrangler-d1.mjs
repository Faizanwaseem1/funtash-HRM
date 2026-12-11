import { copyFileSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DIR = join(process.cwd(), '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
const SRC = join(DIR, 'db8055e0e0307d5a016bec4dc338d69875eb0fb7e614a8b125b08fb082095d98.sqlite');
const DEST = join(DIR, 'faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite');

if (!existsSync(SRC)) throw new Error('source import DB missing: ' + SRC);

 // Replace wrangler’s empty local D1 object with the imported dump.
if (existsSync(DEST)) unlinkSync(DEST);
copyFileSync(SRC, DEST);

const db = new DatabaseSync(DEST, { readOnly: true });
const counts = {
  users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
  employees: db.prepare('SELECT COUNT(*) AS n FROM employees').get().n,
  companies: db.prepare('SELECT COUNT(*) AS n FROM companies').get().n,
  attendance: db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n,
  salary_records: db.prepare('SELECT COUNT(*) AS n FROM salary_records').get().n,
  migrations: db.prepare('SELECT COUNT(*) AS n FROM d1_migrations').get().n,
};
db.close();
console.log('Copied import ->', DEST);
console.log(counts);
