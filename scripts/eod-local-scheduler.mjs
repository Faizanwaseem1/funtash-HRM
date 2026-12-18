import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';

// Load .env then .env.local (matching Next.js env precedence without mutating production config).
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env.local'), override: true });

const CRON_SECRET = String(process.env.EOD_CRON_SECRET || '').trim();
if (!CRON_SECRET) {
  console.error('[eod-local-scheduler] Missing EOD_CRON_SECRET in .env / .env.local. Refusing to start.');
  process.exit(1);
}

const TARGET_URL = String(process.env.EOD_SCHEDULER_URL || 'http://127.0.0.1:3000/api/reports/eod/cron').trim();
const INTERVAL_MS = Math.max(60_000, Number(process.env.EOD_INTERVAL_MS || 5 * 60 * 1000));
const RUN_ONCE = process.argv.includes('--once');
const LOCK_FILE = path.join(os.tmpdir(), 'hrm-eod-local-scheduler.pid');

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function acquireLock() {
  if (fs.existsSync(LOCK_FILE)) {
    const existingPid = Number(fs.readFileSync(LOCK_FILE, 'utf8').trim());
    if (existingPid !== process.pid && isProcessAlive(existingPid)) {
      console.error(`[eod-local-scheduler] Already running (PID ${existingPid}). Stop it first or remove ${LOCK_FILE}.`);
      process.exit(1);
    }
  }
  fs.writeFileSync(LOCK_FILE, String(process.pid), 'utf8');
}

function releaseLock() {
  try {
    if (fs.existsSync(LOCK_FILE)) {
      const pid = Number(fs.readFileSync(LOCK_FILE, 'utf8').trim());
      if (pid === process.pid) fs.unlinkSync(LOCK_FILE);
    }
  } catch {
    // Ignore cleanup errors on exit.
  }
}

let inFlight = false;

async function runTick() {
  if (inFlight) {
    console.warn('[eod-local-scheduler] Previous tick still running; skipping overlap.');
    return false;
  }
  inFlight = true;
  const startedAt = new Date().toISOString();
  try {
    const res = await fetch(TARGET_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CRON_SECRET}`,
      },
      signal: AbortSignal.timeout(30_000),
    });
    const text = await res.text();
    if (!res.ok) {
      console.error(`[eod-local-scheduler] ${startedAt} HTTP ${res.status}: ${text.slice(0, 300)}`);
      return false;
    }
    console.log(`[eod-local-scheduler] ${startedAt} OK: ${text.slice(0, 300)}`);
    return true;
  } catch (err) {
    console.error(`[eod-local-scheduler] ${startedAt} Request failed (${err?.message || err}). Is Next.js running on ${TARGET_URL}?`);
    return false;
  } finally {
    inFlight = false;
  }
}

acquireLock();
process.on('SIGINT', () => { releaseLock(); process.exit(0); });
process.on('SIGTERM', () => { releaseLock(); process.exit(0); });
process.on('exit', releaseLock);

if (RUN_ONCE) {
  const ok = await runTick();
  releaseLock();
  process.exit(ok ? 0 : 1);
} else {
  console.log(`[eod-local-scheduler] Started (PID ${process.pid}). Calling ${TARGET_URL} every ${Math.round(INTERVAL_MS / 1000)}s.`);
  await runTick();
  setInterval(() => { void runTick(); }, INTERVAL_MS);
}
