// Turns a `wrangler d1 export` file into one that imports cleanly into a NEW, EMPTY D1 database.
//   node scripts/prepare-d1-import.mjs hrm-full-backup.sql hrm-clean-import.sql
// 1. Loads the export into a temporary local SQLite (foreign keys off).
// 2. Deletes orphan rows (rows pointing to a parent that no longer exists) and prints what was removed.
// 3. Writes: tables (parents first) -> data -> indexes/triggers/views.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync } from 'node:fs';

const [, , input = 'hrm-full-backup.sql', output = 'hrm-clean-import.sql'] = process.argv;
const sql = readFileSync(input, 'utf8').replace(/^﻿/, '');

// Split into statements: a statement ends with ";" at end of line, followed by a new statement keyword.
const parts = sql.split(/;\s*\r?\n(?=\s*(?:CREATE|INSERT|PRAGMA|DELETE|UPDATE|BEGIN|COMMIT|ANALYZE|DROP|ALTER)\b)/i)
  .map(s => s.trim().replace(/;\s*$/, ''))
  .filter(Boolean);

const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = OFF');
let pending = parts.filter(s => !/^PRAGMA/i.test(s));
for (let pass = 0; pass < 5 && pending.length; pass++) {
  const failed = [];
  for (const s of pending) {
    try { db.exec(s); } catch (e) { failed.push(s); if (pass === 4) console.warn('Skipped:', String(e.message), '\n  ', s.slice(0, 120)); }
  }
  pending = failed;
}

// Remove orphan rows until none remain.
let removed = 0;
for (let i = 0; i < 10; i++) {
  const bad = db.prepare('PRAGMA foreign_key_check').all();
  if (!bad.length) break;
  for (const b of bad) {
    db.prepare(`DELETE FROM "${b.table}" WHERE rowid = ?`).run(b.rowid);
    removed++;
    console.log(`Removed orphan row from ${b.table} (rowid ${b.rowid}, missing parent in ${b.parent})`);
  }
}

const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all();
// Parents before children.
const deps = new Map(tables.map(t => [t.name, db.prepare(`PRAGMA foreign_key_list("${t.name}")`).all().map(f => f.table).filter(p => p !== t.name)]));
const ordered = [];
const visit = (n, seen = new Set()) => {
  if (ordered.includes(n) || seen.has(n) || !deps.has(n)) return;
  seen.add(n);
  for (const p of deps.get(n)) visit(p, seen);
  ordered.push(n);
};
tables.forEach(t => visit(t.name));

const q = v => v === null ? 'NULL'
  : typeof v === 'number' || typeof v === 'bigint' ? String(v)
  : v instanceof Uint8Array ? `X'${Buffer.from(v).toString('hex')}'`
  : `'${String(v).replace(/'/g, "''")}'`;

const out = ['PRAGMA defer_foreign_keys = TRUE;'];
for (const name of ordered) out.push(tables.find(t => t.name === name).sql.replace(/^CREATE TABLE\s+(?!IF NOT EXISTS)/i, 'CREATE TABLE IF NOT EXISTS ') + ';');
let rows = 0;
for (const name of ordered) {
  const cols = db.prepare(`PRAGMA table_info("${name}")`).all().map(c => c.name);
  const colList = cols.map(c => `"${c}"`).join(',');
  for (const r of db.prepare(`SELECT * FROM "${name}"`).all()) {
    out.push(`INSERT INTO "${name}" (${colList}) VALUES(${cols.map(c => q(r[c])).join(',')});`);
    rows++;
  }
}
for (const o of db.prepare("SELECT sql FROM sqlite_master WHERE type IN ('index','trigger','view') AND sql IS NOT NULL").all()) out.push(o.sql + ';');
writeFileSync(output, out.join('\n') + '\n');
console.log(`\nDone: ${ordered.length} tables, ${rows} rows, ${removed} orphan row(s) removed -> ${output}`);
