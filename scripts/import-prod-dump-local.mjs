/**
 * Import prod-dump.sql into local Miniflare D1 files used by wrangler + vinext.
 * Wrangler executes dump statements one-by-one (defer_foreign_keys useless),
 * so this loads with foreign_keys=OFF, then copies into every local D1 object file.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const DUMP = join(ROOT, 'prod-dump.sql');
const DB_ID = '00000000-0000-4000-8000-000000000000';
const DIR = join(ROOT, '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
const PRIMARY = join(DIR, createHash('sha256').update(DB_ID).digest('hex') + '.sqlite');

if (!existsSync(DUMP)) throw new Error('prod-dump.sql missing in project root');

mkdirSync(DIR, { recursive: true });
for (const name of readdirSync(DIR)) {
  if (name.endsWith('.sqlite-wal') || name.endsWith('.sqlite-shm')) {
    rmSync(join(DIR, name), { force: true });
  }
}

if (existsSync(PRIMARY)) rmSync(PRIMARY);
console.log('Importing into', PRIMARY);
const sql = readFileSync(DUMP, 'utf8');
const db = new DatabaseSync(PRIMARY);
db.exec('PRAGMA foreign_keys = OFF;');
db.exec('BEGIN;');
try {
  db.exec(sql);
  db.exec('COMMIT;');
} catch (e) {
  try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
  db.close();
  throw e;
}
try {
  db.exec(`CREATE TABLE IF NOT EXISTS _cf_METADATA (key INTEGER PRIMARY KEY, value BLOB);`);
} catch { /* ignore */ }
const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
const employees = db.prepare('SELECT COUNT(*) AS n FROM employees').get().n;
db.close();
console.log({ users, employees });

// Wrangler CLI and vinext/miniflare can use different DO object filenames for the
// same logical database_id. Mirror the import into every non-metadata sqlite here.
const known = [
  'faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite',
  '93f7accafae156f3c3f400e8c765c1cc91e7424a7c96335b064fb44c5da401ff.sqlite',
];
for (const name of readdirSync(DIR).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite')) {
  if (!known.includes(name)) known.push(name);
}
for (const name of known) {
  const dest = join(DIR, name);
  if (dest === PRIMARY) continue;
  copyFileSync(PRIMARY, dest);
  console.log('mirrored ->', name);
}
console.log('Import OK');
