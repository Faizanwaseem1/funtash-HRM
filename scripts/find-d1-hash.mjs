import { createHash, createHmac } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DIR = join(process.cwd(), '.wrangler/state/v3/d1/miniflare-D1DatabaseObject');
const files = readdirSync(DIR).filter((f) => f.endsWith('.sqlite') && f !== 'metadata.sqlite');
for (const f of files) {
  const db = new DatabaseSync(join(DIR, f), { readOnly: true });
  let users = 'n/a';
  try {
    users = String(db.prepare('SELECT COUNT(*) AS n FROM users').get().n);
  } catch (e) {
    users = e.message.split('\n')[0];
  }
  db.close();
  console.log(f, 'users=', users);
}

const target = '93f7accafae156f3c3f400e8c765c1cc91e7424a7c96335b064fb44c5da401ff';
const ids = [
  '00000000-0000-4000-8000-000000000000',
  '4397ef7c-6d5b-45c9-b0dd-258993bdf819',
  '047bf6ff-84d5-4350-b61e-ea0f0527ff55',
  'hrm-db',
  'DB',
  'site-creator-d1',
];
const key = 'miniflare-D1DatabaseObject';
for (const id of ids) {
  const variants = {
    sha256: createHash('sha256').update(id).digest('hex'),
    hmac: createHmac('sha256', key).update(id).digest('hex'),
    sha_key_nl: createHash('sha256').update(key + '\n' + id).digest('hex'),
    sha_concat: createHash('sha256').update(key).update(id).digest('hex'),
  };
  for (const [k, v] of Object.entries(variants)) {
    if (v === target) console.log('MATCH', k, id);
  }
}
