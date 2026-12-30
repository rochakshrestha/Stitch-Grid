import type { Database } from 'bun:sqlite';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface S3BackupConfig {
  enabled: boolean;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint: string;
  region: string;
  prefix: string;
  intervalHours: number;
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmac(key: Uint8Array | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function normalizePrefix(raw: string | undefined): string {
  const cleaned = (raw ?? 'stitchgrid-backups/')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
  if (!cleaned) return '';
  if (cleaned.split('/').some((seg) => seg === '..')) {
    throw new Error('S3_PREFIX must not contain ".." path segments.');
  }
  return cleaned.endsWith('/') ? cleaned : `${cleaned}/`;
}

function validateEndpoint(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('S3_ENDPOINT must be a valid http(s) URL.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('S3_ENDPOINT must use https:// or http://.');
  }
  return raw.replace(/\/+$/, '');
}

export function loadS3BackupConfig(env: NodeJS.ProcessEnv = process.env): S3BackupConfig {
  const bucket = (env.S3_BUCKET ?? '').trim();
  const accessKeyId = (env.S3_ACCESS_KEY_ID ?? '').trim();
  const secretAccessKey = (env.S3_SECRET_ACCESS_KEY ?? '').trim();
  const customEndpoint = (env.S3_ENDPOINT ?? '').trim();
  const region = (env.S3_REGION ?? '').trim() || (customEndpoint ? 'auto' : 'us-east-1');
  const rawHours = (env.S3_BACKUP_INTERVAL_HOURS ?? '').trim();
  const parsedHours = rawHours === '' ? 24 : Number.parseFloat(rawHours);
  const intervalHours = Number.isFinite(parsedHours) && parsedHours >= 0 ? parsedHours : 24;

  const enabled = Boolean(bucket && accessKeyId && secretAccessKey);
  if (!enabled) {
    return {
      enabled: false,
      bucket,
      accessKeyId,
      secretAccessKey,
      endpoint: '',
      region,
      prefix: 'stitchgrid-backups/',
      intervalHours,
    };
  }

  const rawEndpoint = customEndpoint || `https://s3.${region}.amazonaws.com`;
  const endpoint = customEndpoint ? validateEndpoint(rawEndpoint) : rawEndpoint;
  const prefix = normalizePrefix(env.S3_PREFIX);

  return {
    enabled: true,
    bucket,
    accessKeyId,
    secretAccessKey,
    endpoint,
    region,
    prefix,
    intervalHours,
  };
}

export interface SignedS3Request {
  url: string;
  headers: Record<string, string>;
  objectKey: string;
}

export function signS3PutRequest(
  config: S3BackupConfig,
  objectKey: string,
  payload: Uint8Array,
  now: Date = new Date(),
  contentType = 'application/vnd.sqlite3',
): SignedS3Request {
  if (!config.enabled) throw new Error('S3 backup is not configured.');
  if (objectKey.split('/').some((seg) => seg === '..')) {
    throw new Error('Object key must not contain ".." path segments.');
  }

  const baseUrl = new URL(config.endpoint);
  const basePath = baseUrl.pathname.replace(/\/+$/, '');
  const fullPath = `${basePath}/${config.bucket}/${objectKey}`
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/');
  const normalizedPath = fullPath.startsWith('/') ? fullPath : `/${fullPath}`;
  const url = `${baseUrl.protocol}//${baseUrl.host}${normalizedPath}`;

  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(payload);
  const host = baseUrl.host;

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    'PUT',
    normalizedPath,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmac(`AWS4${config.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, config.region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    url,
    objectKey,
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
  };
}

export function createSqliteSnapshot(sqlite: Database): { path: string; bytes: Buffer; cleanup: () => void } {
  // Private 0700 directory prevents other local users from reading the snapshot while it is written.
  const dir = mkdtempSync(join(tmpdir(), 'stitchgrid-backup-'));
  try {
    chmodSync(dir, 0o700);
  } catch {
    /* ignore on filesystems without POSIX modes */
  }
  const snapshotPath = join(dir, `snapshot-${randomUUID()}.sqlite`);
  const cleanup = () => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore if already removed */
    }
  };
  try {
    const escaped = snapshotPath.replace(/'/g, "''");
    sqlite.exec(`VACUUM INTO '${escaped}'`);
    try {
      chmodSync(snapshotPath, 0o600);
    } catch {
      /* ignore on filesystems without POSIX modes */
    }
    const bytes = readFileSync(snapshotPath);
    return { path: snapshotPath, bytes, cleanup };
  } catch (err) {
    cleanup();
    throw err;
  }
}

export async function runS3Backup(sqlite: Database, config: S3BackupConfig = loadS3BackupConfig()): Promise<{ key: string; bytes: number }> {
  if (!config.enabled) {
    throw new Error('S3 backup is not configured. Set S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.');
  }
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const objectKey = `${config.prefix}stitchgrid-${stamp}.sqlite`;
  const snapshot = createSqliteSnapshot(sqlite);
  try {
    const signed = signS3PutRequest(config, objectKey, snapshot.bytes, now);
    const res = await fetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: new Uint8Array(snapshot.bytes),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      throw new Error(`S3 backup upload failed with HTTP ${res.status}.`);
    }
    return { key: objectKey, bytes: snapshot.bytes.byteLength };
  } finally {
    snapshot.cleanup();
  }
}
