'use strict';
/**
 * HRM Biometric Connector (office agent)
 *
 * Runs on one office PC that is on the same network as the biometric devices.
 * Devices are NOT configured here — they are added, edited and removed on the
 * HRM "Biometric Devices" page. This program asks the HRM server every few
 * seconds which devices exist, syncs them, and reports back.
 *
 *   node index.cjs                                 start the connector
 *   node index.cjs --test 192.168.18.254 [port] [commKey]
 *                                                  check one device directly from this PC
 */
const fs = require('node:fs');
const path = require('node:path');
const ZKLib = require('node-zklib');

const dir = __dirname;
const configFile = process.env.HRM_CONFIG || 'config.prod.json';
const STATE_FILE = path.join(dir, 'agent-state.json');

// ------------------------------------------------------------------ config
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}
function loadConfig() {
  const file = path.join(dir, configFile);
  if (!fs.existsSync(file)) throw new Error('Config file not found: ' + file);
  const raw = readJson(file);
  const server = raw.server || {};
  let baseUrl = String(server.baseUrl || server.url || '').trim();
  baseUrl = baseUrl.replace(/\/api\/biometric\/punch\/?$/, '').replace(/\/+$/, '');
  if (!/^https?:\/\//.test(baseUrl)) throw new Error('server.baseUrl is missing in ' + configFile + ' (e.g. "https://sites-project.fataldestiny03.workers.dev").');
  if (!server.apiSecret) throw new Error('server.apiSecret is missing in ' + configFile + '.');
  return {
    baseUrl,
    apiSecret: String(server.apiSecret),
    sitesAccessToken: String(server.sitesAccessToken || ''),
    pollMs: Math.max(3, Number(raw.pollSeconds || 5)) * 1000,
    concurrency: Math.min(40, Math.max(1, Number(raw.concurrency || 20))),
  };
}

// ------------------------------------------------------------------ state
function saveState(state) {
  const tmp = STATE_FILE + '.tmp';
  const text = JSON.stringify(state, null, 2);
  fs.writeFileSync(tmp, text);
  try { fs.renameSync(tmp, STATE_FILE); }
  catch { fs.writeFileSync(STATE_FILE, text); try { fs.unlinkSync(tmp); } catch {} }
}
function loadState() {
  let state = { version: 3, devices: {} };
  if (fs.existsSync(STATE_FILE)) {
    try { state = readJson(STATE_FILE); }
    catch (error) {
      throw new Error('agent-state.json is unreadable (' + error.message + '). NOT starting, to avoid re-importing old punches. Restore a backup of agent-state.json.');
    }
    state.devices = state.devices || {};
    return state;
  }
  // First start: carry over checkpoints from older connector versions (files are only read, never changed).
  const legacy = path.join(dir, 'state.json');
  if (fs.existsSync(legacy)) {
    try {
      const old = readJson(legacy);
      if (old.lastSyncedAt) {
        state.devices['1'] = { lastSyncedAt: old.lastSyncedAt, syncedByUser: old.syncedByUser || {} };
        console.log('Imported device #1 checkpoint from state.json (' + old.lastSyncedAt + ')');
      }
    } catch {
      console.warn('Could not read old state.json — device #1 history will not be re-imported unless its "Import from" date is set.');
    }
  }
  for (const name of fs.readdirSync(dir)) {
    if (!/^state\.device\d+\.json$/.test(name)) continue;
    try {
      const old = readJson(path.join(dir, name));
      if (old.deviceId && old.lastSyncedAt && !state.devices[String(old.deviceId)]) {
        state.devices[String(old.deviceId)] = { lastSyncedAt: old.lastSyncedAt, syncedByUser: old.syncedByUser || {} };
        console.log('Imported device #' + old.deviceId + ' checkpoint from ' + name + ' (' + old.lastSyncedAt + ')');
      }
    } catch {}
  }
  saveState(state);
  return state;
}

// ------------------------------------------------------------------ HRM server
let config;
function headers() {
  const h = { 'content-type': 'application/json', authorization: 'Bearer ' + config.apiSecret };
  if (config.sitesAccessToken) h['OAI-Sites-Authorization'] = 'Bearer ' + config.sitesAccessToken;
  return h;
}
async function api(method, route, body) {
  const response = await fetch(config.baseUrl + route, {
    method, headers: headers(), body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) {
    throw Object.assign(new Error((data && data.error) || ('HRM returned HTTP ' + response.status)), { status: response.status, code: data && data.code });
  }
  return data;
}
async function report(body) {
  try { await api('POST', '/api/biometric/agent/report', body); }
  catch (error) { console.warn('  could not report device #' + body.deviceId + ': ' + error.message); }
}

// ------------------------------------------------------------------ devices
// node-zklib throws plain objects like { err, ip, command } instead of Error, which printed as [object Object].
function errorText(error) {
  if (!error) return 'unknown error';
  if (typeof error === 'string') return error;
  if (error.err) return (error.command ? error.command + ': ' : '') + errorText(error.err);
  if (error.message) return String(error.message) + (error.code ? ' (' + error.code + ')' : '');
  if (error.code) return String(error.code);
  try { return JSON.stringify(error); } catch { return String(error); }
}
function friendlyDeviceError(error, d) {
  const message = errorText(error);
  if (/timeout|timed out|ETIMEDOUT/i.test(message)) {
    return 'No answer from ' + d.host + ':' + d.port + '. The device is switched off, on a different network than this PC, or the IP address is wrong.';
  }
  if (/EHOSTUNREACH|ENETUNREACH|unreachable/i.test(message)) {
    return 'This PC cannot reach ' + d.host + '. Connect the device and this PC to the same router/switch.';
  }
  if (/ECONNREFUSED/i.test(message)) return d.host + ' answered but refused port ' + d.port + '. Check the port on the device (normally 4370).';
  return 'Could not talk to the device at ' + d.host + ':' + d.port + ' (' + message.slice(0, 120) + '). Check the communication key.';
}
function zk(d) {
  return new ZKLib(d.host, Number(d.port || 4370), Number(d.timeoutMs || 10000), 4000, Number(d.commKey || 0), 'tcp');
}
async function testDevice(d) {
  const client = zk(d);
  try {
    await client.createSocket();
    let info = {};
    try { info = (await client.getInfo()) || {}; } catch {}
    return { reachable: true, info };
  } catch (error) {
    return { reachable: false, error: friendlyDeviceError(error, d) };
  } finally {
    await client.disconnect().catch(function () {});
  }
}
async function readDevice(d) {
  const client = zk(d);
  try {
    await client.createSocket();
    let info = {};
    try { info = (await client.getInfo()) || {}; } catch {}
    const users = (await client.getUsers())?.data || [];
    const attendances = (await client.getAttendances())?.data || [];
    return { ok: true, info, users, attendances };
  } catch (error) {
    return { ok: false, error: friendlyDeviceError(error, d) };
  } finally {
    await client.disconnect().catch(function () {});
  }
}
function logsOf(rows, names, d) {
  return rows.map(function (row) {
    const userId = String(row.deviceUserId ?? row.userId ?? row.userSn ?? '').trim();
    const time = new Date(row.recordTime ?? row.attTime);
    if (!userId || Number.isNaN(time.getTime())) return null;
    const code = d.codePrefix + userId;
    const name = String(names.get(userId) || '').trim();
    return {
      device: d, userId, code, time,
      employeeName: name || ('Biometric User ' + code),
      eventId: userId + ':' + time.toISOString(), // unchanged format: dedup is per device on the server
    };
  }).filter(Boolean);
}
async function pushUsers(d, users) {
  if (!users.length) return;
  try {
    await api('POST', '/api/biometric/employees', {
      companyName: d.companyName,
      users: users.map(function (u) {
        const code = d.codePrefix + String(u.userId);
        return { biometricCode: code, name: String(u.name || '').trim() || ('Employee ' + code) };
      }),
    });
  } catch (error) {
    console.warn('  employee list for "' + d.name + '" not pushed: ' + error.message);
  }
}
async function sendPunch(log) {
  const d = log.device;
  return api('POST', '/api/biometric/punch', {
    deviceId: d.id,
    deviceEventId: log.eventId,
    biometricCode: log.code,
    employeeName: log.employeeName,
    timestamp: log.time.toISOString(),
  });
}

// ------------------------------------------------------------------ one sync round for several devices
async function syncDevices(state, devices, jobs) {
  const reads = [];
  for (const d of devices) {
    const key = String(d.id);
    let checkpoint = state.devices[key];
    if (!checkpoint) {
      if (!d.importFrom) {
        await report({ deviceId: d.id, kind: 'sync', reachable: false, errorCode: 'NO_START_DATE',
          error: 'Set "Import attendance from" for this device on the Biometric Devices page.', ...jobs.get(d.id) });
        continue;
      }
      checkpoint = state.devices[key] = { lastSyncedAt: new Date(d.importFrom).toISOString(), syncedByUser: {} };
      saveState(state);
      console.log('  "' + d.name + '": first sync, importing punches after ' + checkpoint.lastSyncedAt);
    }
    const result = await readDevice(d);
    if (!result.ok) {
      console.warn('  "' + d.name + '": ' + result.error);
      await report({ deviceId: d.id, kind: 'sync', reachable: false, error: result.error, ...jobs.get(d.id) });
      continue;
    }
    await pushUsers(d, result.users);
    const names = new Map(result.users.map(function (u) { return [String(u.userId), u.name]; }));
    const logs = logsOf(result.attendances, names, d);
    const floor = Date.parse(checkpoint.lastSyncedAt);
    const pending = logs.filter(function (log) {
      const userFloor = checkpoint.syncedByUser[log.userId] ? Date.parse(checkpoint.syncedByUser[log.userId]) : floor;
      return log.time.getTime() > userFloor;
    });
    reads.push({ d, info: result.info, users: result.users.length, logs: logs.length, pending, sent: 0, imported: 0, duplicates: 0, error: null });
  }
  if (!reads.length) return;

  // Merge all devices and send each employee's punches in time order,
  // so a check-in on one device and a check-out on another are classified correctly.
  const byDevice = new Map(reads.map(function (r) { return [r.d.id, r]; }));
  const all = reads.flatMap(function (r) { return r.pending; }).sort(function (a, b) { return a.time - b.time; });
  const groups = new Map();
  for (const log of all) {
    if (!groups.has(log.code)) groups.set(log.code, []);
    groups.get(log.code).push(log);
  }
  const queue = Array.from(groups.values());
  let sinceSave = 0;
  async function worker() {
    while (queue.length) {
      const employeeLogs = queue.shift();
      for (const log of employeeLogs) {
        const r = byDevice.get(log.device.id);
        if (r.error) break; // keep this employee's remaining punches for the next round, in order
        try {
          const result = await sendPunch(log);
          if (result && result.duplicate) r.duplicates += 1; else r.imported += 1;
          r.sent += 1;
          state.devices[String(log.device.id)].syncedByUser[log.userId] = log.time.toISOString();
          if (++sinceSave >= 25) { sinceSave = 0; saveState(state); }
        } catch (error) {
          r.error = error.code === 'UNKNOWN_DEVICE' || error.code === 'DEVICE_DISABLED'
            ? 'HRM rejected punches: ' + error.message
            : 'Could not upload punches to HRM: ' + error.message;
          break;
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(config.concurrency, queue.length) }, worker));

  for (const r of reads) {
    const checkpoint = state.devices[String(r.d.id)];
    if (!r.error && r.pending.length) {
      checkpoint.lastSyncedAt = r.pending.reduce(function (max, l) { return l.time > max ? l.time : max; }, r.pending[0].time).toISOString();
      checkpoint.syncedByUser = {};
    }
    console.log('  "' + r.d.name + '": ' + r.imported + ' new, ' + r.duplicates + ' duplicate(s)' + (r.error ? ' — ' + r.error : ''));
    await report({
      deviceId: r.d.id, kind: 'sync', reachable: true,
      error: r.error, errorCode: r.error ? 'UPLOAD_FAILED' : null,
      serialNumber: r.info.serialNumber || r.info.serial || null,
      usersOnDevice: r.users, logsOnDevice: r.logs, imported: r.imported, duplicates: r.duplicates,
      ...jobs.get(r.d.id),
    });
  }
  saveState(state);
}

// ------------------------------------------------------------------ main loop
async function main() {
  const testIndex = process.argv.indexOf('--test');
  if (testIndex !== -1) return cliTest(process.argv[testIndex + 1], process.argv[testIndex + 2], process.argv[testIndex + 3]);

  config = loadConfig();
  const state = loadState();
  console.log('HRM biometric connector started. Server: ' + config.baseUrl);
  console.log('Devices are managed on the HRM "Biometric Devices" page. Keep this window open.');

  const lastSyncAt = new Map();
  const handledTest = new Map();
  const handledSync = new Map();
  let lastHeartbeat = 0;
  let lastListError = '';
  let knownIds = '';

  while (true) {
    const started = Date.now();
    try {
      const heartbeat = started - lastHeartbeat >= 60000;
      const list = await api('GET', '/api/biometric/agent/devices' + (heartbeat ? '?heartbeat=1' : ''));
      if (heartbeat) lastHeartbeat = started;
      if (lastListError) { console.log('Connected to HRM again.'); lastListError = ''; }
      const devices = (list.devices || []).map(function (d) { return { ...d, codePrefix: String(d.codePrefix || '') }; });
      const ids = devices.map(function (d) { return '#' + d.id + ' ' + d.name + ' (' + d.host + ')'; }).join(', ');
      if (ids !== knownIds) { knownIds = ids; console.log('Active devices: ' + (ids || 'none — add one on the Biometric Devices page')); }

      const jobs = new Map();
      const dueSync = [];
      const dueTest = [];
      for (const d of devices) {
        const syncRequested = d.syncRequestedAt && d.syncRequestedAt !== handledSync.get(d.id);
        const testRequested = d.testRequestedAt && d.testRequestedAt !== handledTest.get(d.id);
        const scheduled = started - (lastSyncAt.get(d.id) || 0) >= d.syncIntervalSeconds * 1000;
        const job = {};
        if (syncRequested) job.handledSyncRequestAt = d.syncRequestedAt;
        if (testRequested) job.handledTestRequestAt = d.testRequestedAt;
        jobs.set(d.id, job);
        if (syncRequested || scheduled) dueSync.push(d);
        else if (testRequested) dueTest.push(d);
      }

      for (const d of dueTest) {
        console.log(new Date().toLocaleTimeString() + ' testing "' + d.name + '" (' + d.host + ':' + d.port + ')');
        const result = await testDevice(d);
        console.log('  ' + (result.reachable ? 'reachable' : result.error));
        await report({ deviceId: d.id, kind: 'test', reachable: result.reachable, error: result.error || null,
          serialNumber: result.info?.serialNumber || result.info?.serial || null,
          usersOnDevice: result.info?.userCounts ?? null, logsOnDevice: result.info?.logCounts ?? null, ...jobs.get(d.id) });
        handledTest.set(d.id, d.testRequestedAt);
      }

      if (dueSync.length) {
        console.log(new Date().toLocaleTimeString() + ' syncing ' + dueSync.map(function (d) { return '"' + d.name + '"'; }).join(', '));
        await syncDevices(state, dueSync, jobs);
        for (const d of dueSync) {
          lastSyncAt.set(d.id, Date.now());
          if (d.syncRequestedAt) handledSync.set(d.id, d.syncRequestedAt);
          if (d.testRequestedAt) handledTest.set(d.id, d.testRequestedAt);
        }
      }
    } catch (error) {
      const message = error.status === 401
        ? 'HRM rejected the connector secret. Check server.apiSecret in ' + configFile + '.'
        : error.status === 404
          ? 'The HRM server does not have the connector API yet. Deploy the latest HRM version.'
          : 'Cannot reach HRM (' + error.message + '). Retrying…';
      if (message !== lastListError) { console.error(message); lastListError = message; }
    }
    const wait = Math.max(1000, config.pollMs - (Date.now() - started));
    await new Promise(function (resolve) { setTimeout(resolve, wait); });
  }
}

async function cliTest(host, port, commKey) {
  if (!host) {
    console.log('Usage: node index.cjs --test <device IP> [port] [communication key]');
    process.exitCode = 1;
    return;
  }
  const d = { host, port: Number(port || 4370), commKey: Number(commKey || 0), timeoutMs: 10000, codePrefix: '' };
  const r = await readDevice(d);
  if (!r.ok) { console.log('NOT CONNECTED: ' + r.error); process.exitCode = 1; return; }
  console.log('CONNECTED to ' + host + ':' + d.port);
  console.log('Serial number: ' + (r.info.serialNumber || r.info.serial || 'unknown'));
  console.log('Users on device: ' + r.users.length);
  console.log('Attendance records on device: ' + r.attendances.length);
  r.users.slice(0, 50).forEach(function (u) { console.log('  ID ' + u.userId + ': ' + (u.name || '(no name)')); });
}

main().catch(function (error) {
  console.error(error.message || error);
  process.exitCode = 1;
});
