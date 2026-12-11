import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

const DEST = join(
  process.cwd(),
  '.wrangler/state/v3/d1/miniflare-D1DatabaseObject/faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite',
);

const db = new DatabaseSync(DEST, { readOnly: true });
const q = (sql) => db.prepare(sql).get();
console.log({
  users: q('SELECT COUNT(*) AS n FROM users').n,
  employees: q('SELECT COUNT(*) AS n FROM employees').n,
  companies: q('SELECT COUNT(*) AS n FROM companies').n,
  attendance: q('SELECT COUNT(*) AS n FROM attendance').n,
  salary_records: q('SELECT COUNT(*) AS n FROM salary_records').n,
  migrations: q('SELECT COUNT(*) AS n FROM d1_migrations').n,
  last_migrations: db
    .prepare('SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 5')
    .all()
    .map((r) => r.name),
  super_admins: db
    .prepare(
      `SELECT id, email, role, is_active, company_id FROM users WHERE role = 'super_admin' ORDER BY id`,
    )
    .all(),
});
db.close();
