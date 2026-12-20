import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { ChartDoc, PaletteColor } from '@stitchgrid/core';

export const charts = sqliteTable('charts', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  craft: text('craft').notNull(),
  width: integer('width').notNull(),
  height: integer('height').notNull(),
  palette: text('palette', { mode: 'json' }).$type<PaletteColor[]>().notNull(),
  cells: text('cells', { mode: 'json' }).$type<number[][]>().notNull(),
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
