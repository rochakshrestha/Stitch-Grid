import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import * as schema from './schema.ts';

const CREATE_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets(user_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_expires ON password_resets(expires_at);
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  key_prefix TEXT NOT NULL,
  scopes TEXT,
  chart_ids TEXT,
  client_id TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  last_used_ip TEXT,
  last_used_user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);
CREATE TABLE IF NOT EXISTS api_key_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  api_key_id TEXT NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER,
  ip TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_key_activities_key ON api_key_activities(api_key_id, id);
CREATE TABLE IF NOT EXISTS connected_clients (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  client_name TEXT,
  client_version TEXT,
  scopes TEXT,
  chart_ids TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_connected_clients_user ON connected_clients(user_id);
CREATE TABLE IF NOT EXISTS device_codes (
  id TEXT PRIMARY KEY,
  device_code_hash TEXT NOT NULL UNIQUE,
  user_code TEXT NOT NULL UNIQUE,
  client_name TEXT,
  client_version TEXT,
  scopes TEXT,
  chart_ids TEXT,
  interval_seconds INTEGER NOT NULL DEFAULT 5,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  approved_at TEXT,
  denied_at TEXT,
  consumed_at TEXT,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS device_refresh_tokens (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES connected_clients(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  rotated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_device_refresh_client ON device_refresh_tokens(client_id);
CREATE TABLE IF NOT EXISTS chart_drafts (
  id TEXT PRIMARY KEY,
  chart_id TEXT NOT NULL REFERENCES charts(id) ON DELETE CASCADE,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  base_version INTEGER NOT NULL,
  base_snapshot TEXT NOT NULL,
  doc TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  actor TEXT,
  source TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  merged_at TEXT,
  merged_version INTEGER
);
CREATE INDEX IF NOT EXISTS idx_chart_drafts_chart ON chart_drafts(chart_id, status);
CREATE INDEX IF NOT EXISTS idx_chart_drafts_owner ON chart_drafts(owner_id);
CREATE TABLE IF NOT EXISTS charts (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  craft TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  palette TEXT NOT NULL,
  cells TEXT NOT NULL,
  layers TEXT,
  layer_groups TEXT,
  active_layer_id TEXT,
  gauge TEXT,
  pattern TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chart_versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chart_id TEXT NOT NULL REFERENCES charts(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  note TEXT,
  actor TEXT,
  source TEXT,
  snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chart_versions_chart ON chart_versions(chart_id, version);
CREATE TABLE IF NOT EXISTS chart_progress (
  chart_id TEXT PRIMARY KEY REFERENCES charts(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS garment_layouts (
  chart_id TEXT PRIMARY KEY REFERENCES charts(id) ON DELETE CASCADE,
  state TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS garments (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  state TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_garments_owner ON garments(owner_id);
CREATE TABLE IF NOT EXISTS gauge_presets (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  swatch_width_cm REAL NOT NULL,
  swatch_height_cm REAL NOT NULL,
  stitches INTEGER NOT NULL,
  rows INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_gauge_presets_owner ON gauge_presets(owner_id);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  craft TEXT NOT NULL,
  source_width INTEGER,
  source_height INTEGER,
  gauge TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS project_parts (
  chart_id TEXT PRIMARY KEY REFERENCES charts(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  x INTEGER NOT NULL DEFAULT 0,
  y INTEGER NOT NULL DEFAULT 0,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_parts_project ON project_parts(project_id, sort_order);
CREATE TABLE IF NOT EXISTS project_garments (
  garment_id TEXT PRIMARY KEY REFERENCES garments(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_project_garments_project ON project_garments(project_id, sort_order);
CREATE TABLE IF NOT EXISTS knit_calibration_samples (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  thumbnail_data_url TEXT NOT NULL,
  metrics TEXT NOT NULL,
  derived_params TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS knit_calibration_profiles (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'default',
  params TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
`;

function ensureColumn(sqlite: Database, table: string, column: string, definition: string) {
  const columns = sqlite.query(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((c) => c.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function createDb(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const sqlite = new Database(path, { create: true });
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
  sqlite.exec(CREATE_SQL);
  // Lightweight forward-compatible migrations for existing local databases.
  ensureColumn(sqlite, 'charts', 'gauge', 'TEXT');
  ensureColumn(sqlite, 'charts', 'pattern', 'TEXT');
  ensureColumn(sqlite, 'charts', 'layers', 'TEXT');
  ensureColumn(sqlite, 'charts', 'layer_groups', 'TEXT');
  ensureColumn(sqlite, 'charts', 'active_layer_id', 'TEXT');
  ensureColumn(sqlite, 'chart_versions', 'actor', 'TEXT');
  ensureColumn(sqlite, 'chart_versions', 'source', 'TEXT');
  ensureColumn(sqlite, 'garments', 'version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn(sqlite, 'projects', 'gauge', 'TEXT');
  ensureColumn(sqlite, 'charts', 'owner_id', 'TEXT REFERENCES users(id) ON DELETE CASCADE');
  ensureColumn(sqlite, 'projects', 'owner_id', 'TEXT REFERENCES users(id) ON DELETE CASCADE');
  ensureColumn(sqlite, 'api_keys', 'scopes', 'TEXT');
  ensureColumn(sqlite, 'api_keys', 'chart_ids', 'TEXT');
  ensureColumn(sqlite, 'api_keys', 'client_id', 'TEXT');
  ensureColumn(sqlite, 'api_keys', 'expires_at', 'TEXT');
  ensureColumn(sqlite, 'api_keys', 'last_used_ip', 'TEXT');
  ensureColumn(sqlite, 'api_keys', 'last_used_user_agent', 'TEXT');
  ensureColumn(sqlite, 'charts', 'deleted_at', 'TEXT');
  ensureColumn(sqlite, 'projects', 'deleted_at', 'TEXT');
  ensureColumn(sqlite, 'device_refresh_tokens', 'rotated_at', 'TEXT');
  ensureColumn(sqlite, 'knit_calibration_samples', 'owner_id', 'TEXT REFERENCES users(id) ON DELETE CASCADE');
  ensureColumn(sqlite, 'knit_calibration_profiles', 'owner_id', 'TEXT REFERENCES users(id) ON DELETE CASCADE');
  sqlite.exec('CREATE INDEX IF NOT EXISTS idx_charts_owner ON charts(owner_id); CREATE INDEX IF NOT EXISTS idx_projects_owner ON projects(owner_id);');
  const nowIso = new Date().toISOString();
  sqlite.query('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
  sqlite.query('DELETE FROM password_resets WHERE expires_at <= ? OR used_at IS NOT NULL').run(nowIso);
  const db = drizzle(sqlite, { schema });
  return { db, sqlite };
}

export type AppDb = ReturnType<typeof createDb>['db'];
