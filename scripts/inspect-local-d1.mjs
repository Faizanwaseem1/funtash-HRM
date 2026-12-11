import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dir = '.wrangler/state/v3/d1/miniflare-D1DatabaseObject';
for (const name of readdirSync(dir).filter((f) => f.endsWith('.sqlite'))) {
  const path = join(dir, name);
  console.log('\n====', name, '====');
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`).all();
    console.log('tables:', tables.map((r) => r.name).join(', ') || '(none)');
    try {
      const cols = db.prepare(`PRAGMA table_info(employees)`).all();
      console.log('employees cols:', cols.map((c) => c.name).join(', ') || '(no table)');
    } catch (e) {
      console.log('employees:', e.message);
    }
    try {
      const mig = db.prepare(`SELECT id, name FROM d1_migrations ORDER BY id`).all();
      console.log('migrations applied:', mig.length, mig.slice(-6).map((m) => m.name).join(', '));
    } catch (e) {
      console.log('d1_migrations:', e.message);
    }
    db.close();
  } catch (e) {
    console.log('open error:', e.message);
  }
}
