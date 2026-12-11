/**
 * One-time data migration: copies all rows from the local SQLite D1 database
 * into the configured MySQL database (Hostinger or local MySQL).
 *
 * Usage:
 *   1. Set DATABASE_URL (or DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME) in .env
 *   2. Push the MySQL schema first:  npm run db:push
 *   3. Run this script:              npm run db:import-sqlite
 *      (Pass --replace to overwrite existing rows instead of skipping duplicates.)
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

// Load .env.local then .env without overriding already-set process.env
if (fs.existsSync('.env.local')) dotenv.config({ path: '.env.local' });
if (fs.existsSync('.env')) dotenv.config({ path: '.env', override: true });

const DEFAULT_SQLITE = path.join(
  process.cwd(),
  '.wrangler/state/v3/d1/miniflare-D1DatabaseObject/93f7accafae156f3c3f400e8c765c1cc91e7424a7c96335b064fb44c5da401ff.sqlite',
);

const sqlitePath = process.env.SQLITE_PATH || DEFAULT_SQLITE;
const replaceMode = process.argv.includes('--replace');

if (!fs.existsSync(sqlitePath)) {
  console.error(`SQLite database not found at: ${sqlitePath}`);
  process.exit(1);
}

function createMysqlConnection() {
  if (process.env.DATABASE_URL) {
    return mysql.createConnection({ uri: process.env.DATABASE_URL, multipleStatements: false });
  }
  return mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'hrm_db',
  });
}

const SKIP_TABLES = new Set(['sqlite_sequence', 'd1_migrations', '_cf_KV']);

async function main() {
  const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
  let conn;
  try {
    conn = await createMysqlConnection();
  } catch (err) {
    console.error('Could not connect to MySQL:', err instanceof Error ? err.message : err);
    console.error('Make sure DATABASE_URL or DB_HOST/DB_USER/DB_PASSWORD/DB_NAME are set in .env');
    sqlite.close();
    process.exit(1);
  }

  try {
    // Discover all MySQL tables and their columns in the target database
    const [colRows] = await conn.query(
      `SELECT table_name, column_name
         FROM information_schema.columns
        WHERE table_schema = DATABASE()`,
    );
    const mysqlColsByTable = new Map();
    for (const r of colRows) {
      const t = String(r.table_name ?? r.TABLE_NAME);
      const c = String(r.column_name ?? r.COLUMN_NAME);
      if (!mysqlColsByTable.has(t)) mysqlColsByTable.set(t, new Set());
      mysqlColsByTable.get(t).add(c);
    }

    if (mysqlColsByTable.size === 0) {
      console.error('No tables found in the target MySQL database. Run "npm run db:push" first.');
      process.exit(1);
    }

    const sqliteTables = sqlite
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`)
      .all()
      .map((r) => String(r.name))
      .filter((name) => !SKIP_TABLES.has(name) && !name.startsWith('sqlite_'));

    await conn.query('SET FOREIGN_KEY_CHECKS = 0');

    let totalCopied = 0;
    const summary = [];

    for (const table of sqliteTables) {
      const targetCols = mysqlColsByTable.get(table);
      if (!targetCols) {
        summary.push({ table, status: 'skipped (not in MySQL schema)', rows: 0 });
        continue;
      }

      const rows = sqlite.prepare(`SELECT * FROM "${table.replace(/"/g, '')}"`).all();
      if (rows.length === 0) {
        summary.push({ table, status: 'empty', rows: 0 });
        continue;
      }

      // Only copy columns that exist in both SQLite rows and MySQL table
      const cols = Object.keys(rows[0]).filter((c) => targetCols.has(c));
      if (cols.length === 0) {
        summary.push({ table, status: 'skipped (no matching columns)', rows: 0 });
        continue;
      }

      const colList = cols.map((c) => `\`${c}\``).join(', ');
      const rowPlaceholder = `(${cols.map(() => '?').join(', ')})`;
      const verb = replaceMode ? 'REPLACE INTO' : 'INSERT IGNORE INTO';

      const hasLargeOrBinary = rows.some((r) =>
        cols.some((c) => {
          const v = r[c];
          return v instanceof Uint8Array || Buffer.isBuffer(v) || (typeof v === 'string' && v.length > 10_000);
        }),
      );
      const BATCH = hasLargeOrBinary ? 1 : 100;
      let inserted = 0;
      for (let i = 0; i < rows.length; i += BATCH) {
        const slice = rows.slice(i, i + BATCH);
        const placeholders = slice.map(() => rowPlaceholder).join(', ');
        const values = [];
        for (const row of slice) {
          for (const c of cols) {
            const v = row[c];
            values.push(v === undefined ? null : v);
          }
        }
        const sql = `${verb} \`${table}\` (${colList}) VALUES ${placeholders}`;
        const [res] = hasLargeOrBinary
          ? await conn.execute(sql, values)
          : await conn.query(sql, values);
        inserted += Number(res.affectedRows ?? 0);
      }

      totalCopied += inserted;
      summary.push({ table, status: 'copied', sourceRows: rows.length, affectedRows: inserted });
    }

    await conn.query('SET FOREIGN_KEY_CHECKS = 1');

    console.table(summary);
    console.log(`Done. Total rows inserted/updated: ${totalCopied}`);
  } finally {
    await conn?.end().catch(() => {});
    sqlite.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
