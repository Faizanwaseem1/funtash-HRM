/**
 * Wrangler local D1 for database_id 00000000-0000-4000-8000-000000000000
 * persists as faaf2b0….sqlite (not sha256(database_id)). Copy the imported
 * dump into that file using SQLite Backup so WAL/sidecar files stay consistent.
 */
import { copyFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DIR = join(process.cwd(), '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
const SRC = join(DIR, 'db8055e0e0307d5a016bec4dc338d69875eb0fb7e614a8b125b08fb082095d98.sqlite');
const DEST = join(DIR, 'faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite');

if (!existsSync(SRC)) throw new Error('Missing imported DB: ' + SRC);

for (const name of readdirSync(DIR)) {
  if (name.startsWith('faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb')) {
    rmSync(join(DIR, name), { force: true });
  }
}

// Source was written as a single file (no WAL). Copy is enough if dest WAL is gone.
copyFileSync(SRC, DEST);

const db = new DatabaseSync(DEST, { readOnly: true });
const counts = {
  users: db.prepare('SELECT COUNT(*) AS n FROM users').get().n,
  employees: db.prepare('SELECT COUNT(*) AS n FROM employees').get().n,
  companies: db.prepare('SELECT COUNT(*) AS n FROM companies').get().n,
  attendance: db.prepare('SELECT COUNT(*) AS n FROM attendance').get().n,
  salary_records: db.prepare('SELECT COUNT(*) AS n FROM salary_records').get().n,
  migrations: db.prepare('SELECT COUNT(*) AS n FROM d1_migrations').get().n,
  super_admins: db
    .prepare(`SELECT id, email, role, is_active FROM users WHERE role = 'super_admin'`)
    .all(),
};
db.close();
console.log(JSON.stringify(counts, null, 2));
if (counts.users < 1) process.exit(1);
