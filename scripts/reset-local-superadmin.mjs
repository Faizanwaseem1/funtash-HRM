/**
 * LOCAL ONLY: reset password for the first active super_admin in every local
 * Miniflare D1 sqlite that already has a users table (vinext and wrangler may
 * use different object filenames for the same logical DB).
 */
import { join } from 'node:path';
import { readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { webcrypto } from 'node:crypto';

const ITERATIONS = 100_000;
const KEY_LEN = 32;
const SALT_LEN = 16;
const PASSWORD = 'LocalDevAdmin1';
const DIR = join(process.cwd(), '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');

function toBase64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

async function hashPassword(password) {
  const salt = webcrypto.getRandomValues(new Uint8Array(SALT_LEN));
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await webcrypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    key,
    KEY_LEN * 8,
  );
  return `pbkdf2$${ITERATIONS}$${toBase64(salt)}$${toBase64(new Uint8Array(bits))}`;
}

const hash = await hashPassword(PASSWORD);
const now = Date.now();
const results = [];

for (const name of readdirSync(DIR).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite')) {
  const path = join(DIR, name);
  const db = new DatabaseSync(path);
  let admin;
  try {
    admin = db
      .prepare(
        `SELECT id, email FROM users WHERE role = 'super_admin' AND is_active = 1 ORDER BY id LIMIT 1`,
      )
      .get();
  } catch {
    db.close();
    continue;
  }
  if (!admin) {
    db.close();
    continue;
  }
  db.prepare(
    `UPDATE users SET password_hash = ?, must_change_password = 0, failed_login_count = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
  ).run(hash, now, admin.id);
  try {
    db.prepare(`UPDATE eod_report_settings SET enabled = 0`).run();
  } catch {
    /* ignore */
  }
  try {
    db.prepare(
      `UPDATE company_email_settings SET smtp_pass_enc = NULL, smtp_verified_at = NULL, smtp_last_error = 'disabled for local dev'`,
    ).run();
  } catch {
    /* ignore */
  }
  db.close();
  results.push({ file: name, email: admin.email, id: admin.id });
}

if (!results.length) throw new Error('No local D1 with super_admin found');
console.log(JSON.stringify({ password: PASSWORD, updated: results }, null, 2));
