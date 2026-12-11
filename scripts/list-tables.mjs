import { DatabaseSync } from 'node:sqlite';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = '.wrangler/state/v3/d1/miniflare-D1DatabaseObject';
// Prefer the fully-migrated local DB (has access_roles from 0028).
let chosen = null;
for (const name of readdirSync(dir).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite')) {
  const path = join(dir, name);
  const db = new DatabaseSync(path, { readOnly: true });
  const has = db.prepare(`SELECT 1 AS ok FROM sqlite_master WHERE type='table' AND name='access_roles'`).get();
  if (has) {
    chosen = { path, name, db };
    break;
  }
  db.close();
}
if (!chosen) {
  console.error('No fully-migrated local D1 found');
  process.exit(1);
}
console.log('Using', chosen.name);
const rows = chosen.db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all();
for (const r of rows) console.log(r.name);
const mig = chosen.db.prepare(`SELECT COUNT(*) AS n FROM d1_migrations`).get();
console.log('\nmigrations applied:', mig.n);
const users = chosen.db.prepare(`SELECT COUNT(*) AS n FROM users`).get();
console.log('users:', users.n);
chosen.db.close();
