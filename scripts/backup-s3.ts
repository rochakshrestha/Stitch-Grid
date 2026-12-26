#!/usr/bin/env bun
import { Database } from 'bun:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadS3BackupConfig, runS3Backup } from '../apps/api/src/backup.ts';

const defaultDb = resolve(import.meta.dir, '../data/stitchgrid.sqlite');
const dbPath = process.env.STITCHGRID_DB || defaultDb;

if (!existsSync(dbPath)) {
  console.error(`Database file not found: ${dbPath}`);
  process.exit(1);
}

const config = loadS3BackupConfig();
if (!config.enabled) {
  console.error('S3 backup is not configured. Set S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY.');
  process.exit(1);
}

const sqlite = new Database(dbPath);
try {
  const result = await runS3Backup(sqlite, config);
  console.log(`Uploaded SQLite backup to s3://${config.bucket}/${result.key} (${result.bytes} bytes).`);
} finally {
  sqlite.close();
}
