import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { ChartDoc, ChartLayer, ChartProgress, GaugeSpec, PaletteColor, PatternSettings } from '@stitchgrid/core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name'),
  passwordHash: text('password_hash').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type UserRow = typeof users.$inferSelect;

export const sessions = sqliteTable('sessions', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
});

export type SessionRow = typeof sessions.$inferSelect;

export const apiKeys = sqliteTable('api_keys', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  keyHash: text('key_hash').notNull().unique(),
  keyPrefix: text('key_prefix').notNull(),
  createdAt: text('created_at').notNull(),
  lastUsedAt: text('last_used_at'),
});

export type ApiKeyRow = typeof apiKeys.$inferSelect;

export const charts = sqliteTable('charts', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  craft: text('craft').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  palette: text('palette', { mode: 'json' }).$type<PaletteColor[]>().notNull(),
  cells: text('cells', { mode: 'json' }).$type<number[][]>().notNull(),
  layers: text('layers', { mode: 'json' }).$type<ChartLayer[] | null>(),
  activeLayerId: text('active_layer_id'),
  gauge: text('gauge', { mode: 'json' }).$type<GaugeSpec | null>(),
  pattern: text('pattern', { mode: 'json' }).$type<PatternSettings | null>(),
  version: integer('version').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const chartVersions = sqliteTable('chart_versions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  chartId: text('chart_id')
    .notNull()
    .references(() => charts.id, { onDelete: 'cascade' }),
  version: integer('version').notNull(),
  note: text('note'),
  snapshot: text('snapshot', { mode: 'json' }).$type<ChartDoc>().notNull(),
  createdAt: text('created_at').notNull(),
});

export type ChartRow = typeof charts.$inferSelect;
export type ChartVersionRow = typeof chartVersions.$inferSelect;

export const chartProgress = sqliteTable('chart_progress', {
  chartId: text('chart_id')
    .primaryKey()
    .references(() => charts.id, { onDelete: 'cascade' }),
  state: text('state', { mode: 'json' }).$type<ChartProgress>().notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type ChartProgressRow = typeof chartProgress.$inferSelect;

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  craft: text('craft').notNull(),
  sourceWidth: integer('source_width'),
  sourceHeight: integer('source_height'),
  gauge: text('gauge', { mode: 'json' }).$type<GaugeSpec | null>(),
  version: integer('version').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const projectParts = sqliteTable('project_parts', {
  chartId: text('chart_id')
    .primaryKey()
    .references(() => charts.id, { onDelete: 'cascade' }),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  x: integer('x').notNull().default(0),
  y: integer('y').notNull().default(0),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  createdAt: text('created_at').notNull(),
});

export type ProjectRow = typeof projects.$inferSelect;
export type ProjectPartRow = typeof projectParts.$inferSelect;

export const plugins = sqliteTable('plugins', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  endpointUrl: text('endpoint_url').notNull(),
  method: text('method').notNull().default('POST'),
  headers: text('headers', { mode: 'json' }).$type<PluginHeader[] | null>(),
  inputSchema: text('input_schema', { mode: 'json' }).$type<JsonSchema | null>(),
  enabled: integer('enabled').notNull().default(1),
  timeoutMs: integer('timeout_ms').notNull().default(10000),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type PluginRow = typeof plugins.$inferSelect;

/** A registered plugin's static headers, e.g. auth for the plugin owner's service. */
export interface PluginHeader {
  name: string;
  value: string;
}

/** The plugin's input schema (a JSON Schema object). */
export type JsonSchema = Record<string, unknown>;

export const plugins_owner_name = uniqueIndex('idx_plugins_owner_name').on(plugins.ownerId, plugins.name);
