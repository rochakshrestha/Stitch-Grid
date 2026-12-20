import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { ChartDoc, GaugeSpec, PaletteColor } from '@stitchgrid/core';

export const charts = sqliteTable('charts', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  craft: text('craft').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  palette: text('palette', { mode: 'json' }).$type<PaletteColor[]>().notNull(),
  cells: text('cells', { mode: 'json' }).$type<number[][]>().notNull(),
  gauge: text('gauge', { mode: 'json' }).$type<GaugeSpec | null>(),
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

export const projects = sqliteTable('projects', {
  id: text('id').primaryKey(),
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
