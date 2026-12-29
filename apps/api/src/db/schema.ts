import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type {
  ChartDoc,
  ChartLayer,
  ChartProgress,
  GarmentLayoutState,
  GaugeSpec,
  KnitSampleMetrics,
  KnitShaderParams,
  PaletteColor,
  PatternSettings,
} from '@stitchgrid/core';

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

export const passwordResets = sqliteTable('password_resets', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: text('created_at').notNull(),
  expiresAt: text('expires_at').notNull(),
  usedAt: text('used_at'),
});

export type PasswordResetRow = typeof passwordResets.$inferSelect;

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
  actor: text('actor'),
  source: text('source'),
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

export const garmentLayouts = sqliteTable('garment_layouts', {
  chartId: text('chart_id')
    .primaryKey()
    .references(() => charts.id, { onDelete: 'cascade' }),
  state: text('state', { mode: 'json' }).$type<GarmentLayoutState>().notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type GarmentLayoutRow = typeof garmentLayouts.$inferSelect;

export const garments = sqliteTable('garments', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').references(() => users.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  state: text('state', { mode: 'json' }).$type<GarmentLayoutState>().notNull(),
  version: integer('version').notNull().default(1),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type GarmentRow = typeof garments.$inferSelect;

export const gaugePresets = sqliteTable('gauge_presets', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  swatchWidthCm: integer('swatch_width_cm', { mode: 'number' }).notNull(),
  swatchHeightCm: integer('swatch_height_cm', { mode: 'number' }).notNull(),
  stitches: integer('stitches').notNull(),
  rows: integer('rows').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type GaugePresetRow = typeof gaugePresets.$inferSelect;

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

export const knitCalibrationSamples = sqliteTable('knit_calibration_samples', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  thumbnailDataUrl: text('thumbnail_data_url').notNull(),
  metrics: text('metrics', { mode: 'json' }).$type<KnitSampleMetrics>().notNull(),
  derivedParams: text('derived_params', { mode: 'json' }).$type<KnitShaderParams>().notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
});

export const knitCalibrationProfiles = sqliteTable('knit_calibration_profiles', {
  id: text('id').primaryKey(),
  mode: text('mode').notNull().default('default'),
  params: text('params', { mode: 'json' }).$type<KnitShaderParams>().notNull(),
  updatedAt: text('updated_at').notNull(),
});

export type KnitCalibrationSampleRow = typeof knitCalibrationSamples.$inferSelect;
export type KnitCalibrationProfileRow = typeof knitCalibrationProfiles.$inferSelect;
