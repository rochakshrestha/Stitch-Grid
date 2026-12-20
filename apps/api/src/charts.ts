import { desc, eq } from 'drizzle-orm';
import {
  ChartError,
  applyOps,
  computeStats,
  createChartDoc,
  finalizePalette,
  finishedSizeForGrid,
  normalizeGauge,
  parseSymbolRows,
  validateCells,
  type ChartDoc,
  type ChartOp,
  type ChartRecord,
  type CraftId,
  type FinishedSize,
  type GaugeSpec,
  type PaletteColor,
  type PaletteInputColor,
} from '@stitchgrid/core';
import { chartVersions, charts, type ChartRow } from './db/schema.ts';
import type { AppDb } from './db/client.ts';

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export interface ChartSummary {
  id: string;
  title: string;
  craft: CraftId;
  width: number;
  height: number;
  version: number;
  stitches: number;
  colorsUsed: number;
  gauge: GaugeSpec | null;
  finishedSize: FinishedSize | null;
  createdAt: string;
  updatedAt: string;
}

export interface VersionSummary {
  version: number;
  note: string | null;
  createdAt: string;
  stitches: number;
  colorsUsed: number;
}

function toRecord(row: ChartRow): ChartRecord {
  return {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    width: row.width,
    height: row.height,
    palette: row.palette,
    cells: row.cells,
    version: row.version,
    gauge: row.gauge ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDoc(row: ChartRow): ChartDoc {
  return {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    width: row.width,
    height: row.height,
    palette: row.palette,
    cells: row.cells,
    version: row.version,
    gauge: row.gauge ?? null,
  };
}

function getRow(db: AppDb, id: string): ChartRow | undefined {
  return db.select().from(charts).where(eq(charts.id, id)).get();
}

function requireRow(db: AppDb, id: string): ChartRow {
  const row = getRow(db, id);
  if (!row) throw new NotFoundError(`Chart "${id}" not found. Use list_charts / GET /api/charts to see existing chart ids.`);
  return row;
}

export interface CreateChartRequest {
  title?: string;
  craft: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
  cells?: number[][];
  rows?: string[];
  symbolRows?: string[];
  mapping?: Record<string, string | null>;
  note?: string;
  gauge?: unknown;
}

export function createChart(db: AppDb, input: CreateChartRequest): ChartRecord {
  const gauge = normalizeGauge(input.gauge);
  const doc = createChartDoc({ ...input, gauge });
  const now = new Date().toISOString();
  const row: ChartRow = {
    id: doc.id,
    title: doc.title,
    craft: doc.craft,
    width: doc.width,
    height: doc.height,
    palette: doc.palette,
    cells: doc.cells,
    gauge,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  db.transaction((tx) => {
    tx.insert(charts).values(row).run();
    tx.insert(chartVersions)
      .values({ chartId: doc.id, version: 1, note: input.note?.slice(0, 200) || 'Created', snapshot: { ...doc, version: 1 }, createdAt: now })
      .run();
  });
  return toRecord(row);
}

export function getChart(db: AppDb, id: string): ChartRecord {
  return toRecord(requireRow(db, id));
}

export function listCharts(db: AppDb): ChartSummary[] {
  return db
    .select()
    .from(charts)
    .orderBy(desc(charts.updatedAt))
    .all()
    .map((row) => {
      const stats = computeStats(toDoc(row));
      const gauge = row.gauge ?? null;
      return {
        id: row.id,
        title: row.title,
        craft: row.craft as CraftId,
        width: row.width,
        height: row.height,
        version: row.version,
        stitches: stats.totalStitches,
        colorsUsed: stats.colorsUsed,
        gauge,
        finishedSize: finishedSizeForGrid(row.width, row.height, gauge),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    });
}

export function patchChart(db: AppDb, id: string, patch: { title?: string; gauge?: unknown }): ChartRecord {
  const row = requireRow(db, id);
  const nextTitle = patch.title === undefined ? row.title : String(patch.title).trim().slice(0, 120);
  if (!nextTitle) throw new ChartError('Title cannot be empty.');
  const nextGauge = 'gauge' in patch ? normalizeGauge(patch.gauge) : (row.gauge ?? null);
  const now = new Date().toISOString();
  db.update(charts).set({ title: nextTitle, gauge: nextGauge, updatedAt: now }).where(eq(charts.id, id)).run();
  return toRecord({ ...row, title: nextTitle, gauge: nextGauge, updatedAt: now });
}

export function deleteChart(db: AppDb, id: string): { ok: true; id: string } {
  requireRow(db, id);
  db.delete(charts).where(eq(charts.id, id)).run();
  return { ok: true, id };
}

export function applyChartOps(
  db: AppDb,
  id: string,
  ops: ChartOp[],
  note?: string,
): { chart: ChartRecord; applied: number } {
  const row = requireRow(db, id);
  const next = applyOps(toDoc(row), ops);
  const version = row.version + 1;
  const now = new Date().toISOString();
  const snapshot: ChartDoc = { ...next, version };
  db.transaction((tx) => {
    tx.update(charts)
      .set({
        width: next.width,
        height: next.height,
        palette: next.palette,
        cells: next.cells,
        version,
        updatedAt: now,
      })
      .where(eq(charts.id, id))
      .run();
    tx.insert(chartVersions)
      .values({ chartId: id, version, note: note?.slice(0, 200) || null, snapshot, createdAt: now })
      .run();
  });
  return {
    chart: toRecord({ ...row, width: next.width, height: next.height, palette: next.palette, cells: next.cells, version, updatedAt: now }),
    applied: ops.length,
  };
}

export interface ReplaceStateRequest {
  width?: number;
  height?: number;
  cells?: number[][];
  rows?: string[];
  symbolRows?: string[];
  mapping?: Record<string, string | null>;
  palette?: PaletteInputColor[];
  note?: string;
  gauge?: unknown;
}

export function replaceChartState(db: AppDb, id: string, input: ReplaceStateRequest): ChartRecord {
  const row = requireRow(db, id);
  const nextGauge = 'gauge' in input ? normalizeGauge(input.gauge) : (row.gauge ?? null);
  const palette: PaletteColor[] = input.palette ? finalizePalette(input.palette) : row.palette.map((c) => ({ ...c }));
  const rowsInput = input.rows ?? input.symbolRows;
  if (rowsInput !== undefined && input.cells !== undefined) {
    throw new ChartError('Provide either "cells" (numeric matrix) or "rows" (symbol grid), not both.');
  }

  let width: number;
  let height: number;
  let cells: number[][];
  if (rowsInput !== undefined) {
    const parsed = parseSymbolRows(rowsInput, palette, input.mapping ?? {});
    width = input.width ?? parsed.width;
    height = input.height ?? parsed.height;
    if (parsed.width !== width || parsed.height !== height) {
      throw new ChartError(
        `Symbol grid is ${parsed.width}x${parsed.height} but width/height is ${width}x${height}. Omit width/height or match the grid.`,
      );
    }
    cells = parsed.cells;
  } else {
    width = input.width ?? row.width;
    height = input.height ?? row.height;
    if (input.cells === undefined) {
      throw new ChartError('Provide "cells" (numeric rows x cols matrix) or "rows" (symbol grid) to replace the chart state.');
    }
    cells = validateCells(input.cells, width, height, palette.length);
  }
  for (const [label, value] of [
    ['width', width],
    ['height', height],
  ] as const) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 200) {
      throw new ChartError(`${label} must be a whole number from 1 to 200.`);
    }
  }
  const version = row.version + 1;
  const now = new Date().toISOString();
  const snapshot: ChartDoc = {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    width,
    height,
    palette,
    cells,
    version,
    gauge: nextGauge,
  };
  db.transaction((tx) => {
    tx.update(charts).set({ width, height, palette, cells, gauge: nextGauge, version, updatedAt: now }).where(eq(charts.id, id)).run();
    tx.insert(chartVersions)
      .values({ chartId: id, version, note: input.note?.slice(0, 200) || 'State replaced', snapshot, createdAt: now })
      .run();
  });
  return toRecord({ ...row, width, height, palette, cells, gauge: nextGauge, version, updatedAt: now });
}

export function listVersions(db: AppDb, id: string): VersionSummary[] {
  requireRow(db, id);
  return db
    .select()
    .from(chartVersions)
    .where(eq(chartVersions.chartId, id))
    .orderBy(desc(chartVersions.version))
    .all()
    .map((v) => {
      const stats = computeStats(v.snapshot);
      return {
        version: v.version,
        note: v.note,
        createdAt: v.createdAt,
        stitches: stats.totalStitches,
        colorsUsed: stats.colorsUsed,
      };
    });
}

export function restoreVersion(db: AppDb, id: string, version: number): ChartRecord {
  const row = requireRow(db, id);
  const target = db
    .select()
    .from(chartVersions)
    .where(eq(chartVersions.chartId, id))
    .all()
    .find((v) => v.version === version);
  if (!target) throw new NotFoundError(`Version ${version} was not found for chart "${id}".`);
  const snap = target.snapshot;
  const newVersion = row.version + 1;
  const now = new Date().toISOString();
  const restoredGauge = snap.gauge === undefined ? (row.gauge ?? null) : normalizeGauge(snap.gauge);
  const snapshot: ChartDoc = { ...snap, id: row.id, title: row.title, version: newVersion, gauge: restoredGauge };
  db.transaction((tx) => {
    tx.update(charts)
      .set({
        width: snap.width,
        height: snap.height,
        palette: snap.palette,
        cells: snap.cells,
        gauge: restoredGauge,
        version: newVersion,
        updatedAt: now,
      })
      .where(eq(charts.id, id))
      .run();
    tx.insert(chartVersions)
      .values({ chartId: id, version: newVersion, note: `Restored v${version}`, snapshot, createdAt: now })
      .run();
  });
  return toRecord({
    ...row,
    width: snap.width,
    height: snap.height,
    palette: snap.palette,
    cells: snap.cells,
    gauge: restoredGauge,
    version: newVersion,
    updatedAt: now,
  });
}
