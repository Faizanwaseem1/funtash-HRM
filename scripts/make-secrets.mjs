// Builds secrets.json for `wrangler secret bulk` from .dev.vars + .env.local + the connector config.
//   node scripts/make-secrets.mjs
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const out = {};
for (const file of ['.env.local', '.dev.vars']) {
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || m[1].startsWith('NEXT_PUBLIC_')) continue; // public build-time values are not secrets
    out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// The office connector must keep working: use its secret.
const cfg = 'connector/config.prod.json';
if (existsSync(cfg)) {
  const secret = JSON.parse(readFileSync(cfg, 'utf8').replace(/^﻿/, '')).server?.apiSecret;
  if (secret) out.BIOMETRIC_DEVICE_KEY = out.BIOMETRIC_DEVICE_SECRET = secret;
}
// Daily email scheduler secret (the same value must be set on the scheduler worker).
if (!out.EOD_CRON_SECRET) out.EOD_CRON_SECRET = randomBytes(24).toString('hex');

writeFileSync('secrets.json', JSON.stringify(out, null, 2));
console.log('secrets.json written with:', Object.keys(out).join(', '));
console.log('\nEOD_CRON_SECRET (paste this when the scheduler asks):', out.EOD_CRON_SECRET);
