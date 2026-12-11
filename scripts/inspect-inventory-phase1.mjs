import { DatabaseSync } from 'node:sqlite';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
const files = readdirSync(DIR).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');

function pick() {
  // Prefer the vinext D1 that has inventory tables + users
  for (const prefer of [
    '93f7accafae156f3c3f400e8c765c1cc91e7424a7c96335b064fb44c5da401ff.sqlite',
    'faaf2b0445ab934c3aac48ddf0cdfade8f9bac050be98993748742cdd2cb05fb.sqlite',
  ]) {
    if (files.includes(prefer)) return prefer;
  }
  return files[0];
}

const file = pick();
const db = new DatabaseSync(join(DIR, file), { readOnly: true });
console.log('DB_FILE', file);
console.log('\n=== ALL TABLES ===');
const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all();
for (const t of tables) console.log(t.name);

const invTables = tables.map((t) => t.name).filter((n) => /invent|asset|alloc/i.test(n));
console.log('\n=== INVENTORY-RELATED TABLES ===');
console.log(invTables.length ? invTables.join(', ') : '(none)');

for (const name of invTables) {
  console.log(`\n=== SCHEMA ${name} ===`);
  console.log(db.prepare(`PRAGMA table_info(${name})`).all());
  console.log(`\n=== COUNT ${name} ===`);
  console.log(db.prepare(`SELECT COUNT(*) AS n FROM ${name}`).get());
  console.log(`\n=== SAMPLE ${name} (up to 20) ===`);
  try {
    console.log(db.prepare(`SELECT * FROM ${name} LIMIT 20`).all());
  } catch (e) {
    console.log(e.message);
  }
}

// Heuristic: any column that looks like expiry
for (const name of invTables) {
  const cols = db.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name);
  const expiryCols = cols.filter((c) => /expir|valid|warranty|end_date|ends/i.test(c));
  if (!expiryCols.length) continue;
  console.log(`\n=== EXPIRY COLUMNS in ${name}: ${expiryCols.join(', ')} ===`);
  for (const col of expiryCols) {
    console.log(
      db
        .prepare(
          `SELECT id, ${col} AS expiry_val, date('now') AS utc_today, date('now','localtime') AS local_today,
                  CASE WHEN ${col} IS NULL OR ${col} = '' THEN 'NO_DATE'
                       WHEN date(${col}) < date('now') THEN 'BEFORE_UTC_TODAY'
                       WHEN date(${col}) < date('now','localtime') THEN 'BEFORE_LOCAL_TODAY'
                       ELSE 'OK' END AS flag
           FROM ${name} LIMIT 50`,
        )
        .all(),
    );
  }
}

db.close();
