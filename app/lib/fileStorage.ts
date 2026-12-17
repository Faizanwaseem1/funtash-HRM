import type { DbClient } from '@/db';
// app/lib/fileStorage.ts
import { getRuntimeEnv } from '@/app/lib/runtime';
import { PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import b2Client from './b2-client';

/**
 * Employee document storage.
 *  1. Backblaze B2 — used when B2_* settings are configured.
 *  2. Otherwise the HRM database itself (D1), split into 512 KB chunks. Works with no extra setup.
 * Files larger than MAX_FILE_BYTES are refused with a clear error (never saved as a fake entry).
 */
export const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const CHUNK = 256 * 1024;
const D1_PREFIX = 'd1:';

const BUCKET = process.env.B2_BUCKET_NAME || '';
const db = () => (getRuntimeEnv() as unknown as { DB: DbClient }).DB;

function isB2Configured(): boolean {
  return Boolean(process.env.B2_KEY_ID && process.env.B2_APPLICATION_KEY && process.env.B2_ENDPOINT && process.env.B2_BUCKET_NAME);
}

let tablesReady = false;
async function ensureTables() {
  if (tablesReady) return;
  await db().batch([
    db().prepare(
      'CREATE TABLE IF NOT EXISTS stored_files (' +
        '`key` VARCHAR(255) PRIMARY KEY, file_name VARCHAR(255) NOT NULL, mime VARCHAR(191) NOT NULL, size INT NOT NULL, ' +
        'chunks INT NOT NULL, created_at BIGINT NOT NULL)',
    ),
    db().prepare(
      'CREATE TABLE IF NOT EXISTS stored_file_chunks (' +
        '`key` VARCHAR(255) NOT NULL, idx INT NOT NULL, data LONGBLOB NOT NULL, PRIMARY KEY (`key`, idx))',
    ),
  ]);
  tablesReady = true;
}

export class FileTooLargeError extends Error {
  constructor(name: string, size: number) {
    super(`"${name}" is ${(size / 1024 / 1024).toFixed(1)} MB. The maximum is ${MAX_FILE_BYTES / 1024 / 1024} MB. Please compress it and upload again.`);
    this.name = 'FileTooLargeError';
  }
}

/** Save an uploaded file. Returns the storage key. Throws FileTooLargeError / Error on failure. */
export async function saveFile(file: File | undefined, prefix: string): Promise<string> {
  if (!file || !file.size) return '';
  if (file.size > MAX_FILE_BYTES) throw new FileTooLargeError(file.name, file.size);

  const cleanName = (file.name || 'file').replace(/[^\w.\-]/g, '_').slice(-100);
  const safeName = `${prefix}-${Date.now()}-${cleanName}`.slice(0, 240);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = (file.type || 'application/octet-stream').slice(0, 190);

  if (isB2Configured()) {
    try {
      await b2Client.send(new PutObjectCommand({ Bucket: BUCKET, Key: safeName, Body: bytes, ContentType: mime }));
      return safeName;
    } catch (err) {
      console.warn('[B2 upload failed, saving in database instead]', err);
    }
  }

  await ensureTables();
  const key = D1_PREFIX + safeName;
  const parts = Math.max(1, Math.ceil(bytes.length / CHUNK));
  const stmts = [
    db().prepare('INSERT INTO stored_files (`key`, file_name, mime, size, chunks, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(key, (file.name || 'file').slice(0, 250), mime, bytes.length, parts, Date.now()),
  ];
  for (let i = 0; i < parts; i++) {
    stmts.push(db().prepare('INSERT INTO stored_file_chunks (`key`, idx, data) VALUES (?, ?, ?)')
      .bind(key, i, Buffer.from(bytes.subarray(i * CHUNK, (i + 1) * CHUNK))));
  }
  await db().batch(stmts); // one transaction: all chunks or nothing
  return key;
}

const disposition = (download: boolean, name: string) =>
  `${download ? 'attachment' : 'inline'}; filename="${name.replace(/["\\\r\n]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

/** Fetch a stored file. Returns a Response, or null if not found. */
export async function fetchFileResponse(key: string, download: boolean): Promise<Response | null> {
  // Old inline base64 entries
  if (key.startsWith('data:')) {
    const [header, b64] = key.split(',');
    const mime = header.match(/data:([^;]+)/)?.[1] || 'application/octet-stream';
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const headers = new Headers({ 'Content-Type': mime });
    if (download) headers.set('Content-Disposition', disposition(true, 'document'));
    return new Response(bytes, { headers });
  }

  // Database-stored files
  if (key.startsWith(D1_PREFIX)) {
    try {
      await ensureTables();
      const meta = await db().prepare('SELECT file_name, mime, chunks FROM stored_files WHERE `key` = ?').bind(key)
        .first<{ file_name: string; mime: string; chunks: number }>();
      if (!meta) return null;
      const rows = await db().prepare('SELECT data FROM stored_file_chunks WHERE `key` = ? ORDER BY idx').bind(key)
        .all<{ data: ArrayBuffer | Uint8Array | number[] }>();
      const parts = (rows.results ?? []).map(r =>
        r.data instanceof Uint8Array ? r.data : r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : Uint8Array.from(r.data as number[]),
      );
      const total = parts.reduce((n, p) => n + p.length, 0);
      const out = new Uint8Array(total);
      let off = 0;
      for (const p of parts) { out.set(p, off); off += p.length; }
      return new Response(out, {
        headers: { 'Content-Type': meta.mime, 'Content-Disposition': disposition(download, meta.file_name) },
      });
    } catch (err) {
      console.error('[DB file fetch failed]', err);
      return null;
    }
  }

  // Placeholders from the old code ("[too-large] …" or a bare file name) were never stored.
  if (key.startsWith('[') || !isB2Configured()) return null;

  try {
    const out = await b2Client.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    if (!out.Body) return null;
    const headers = new Headers();
    if (out.ContentType) headers.set('Content-Type', out.ContentType);
    if (download) headers.set('Content-Disposition', disposition(true, key.split('/').pop() || 'document'));
    return new Response(out.Body as any, { headers });
  } catch (err: any) {
    if (err?.name !== 'NoSuchKey' && err?.$metadata?.httpStatusCode !== 404) console.error('[B2 fetch failed]', err);
    return null;
  }
}
