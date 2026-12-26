import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  BASE_LAYER_ID,
  ChartError,
  applyOps,
  baseLayer,
  computeStats,
  createChartDoc,
  defaultGarmentLayout,
  defaultProgress,
  finalizePalette,
  finishedSizeForGrid,
  flattenLayers,
  maxCursorForGrid,
  normalizeGarmentLayout,
  normalizeGauge,
  normalizePattern,
  normalizeProgress,
  parseSymbolRows,
  resolveChartLayers,
  validateCells,
  validateChartLayers,
  type ChartDoc,
  type ChartLayer,
  type ChartOp,
  type ChartProgress,
  type ChartRecord,
  type CraftId,
  type FinishedSize,
  type GarmentLayoutState,
  type GaugeSpec,
  type PaletteColor,
  type PaletteInputColor,
  type PatternSettings,
} from '@stitchgrid/core';
import { chartProgress, chartVersions, charts, garmentLayouts, type ChartRow } from './db/schema.ts';
import type { AppDb } from './db/client.ts';

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

const DEFAULT_MAX_CHART_VERSIONS = 100;

function maxChartVersions(): number {
  const raw = process.env.STITCHGRID_MAX_VERSIONS;
  if (raw === undefined || raw === '') return DEFAULT_MAX_CHART_VERSIONS;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_MAX_CHART_VERSIONS;
  if (parsed <= 0) return 0; // 0 disables pruning
  return Math.max(10, parsed);
}

function pruneChartVersions(tx: { select: AppDb['select']; delete: AppDb['delete'] }, chartId: string) {
  const limit = maxChartVersions();
  if (limit <= 0) return;
  const stale = tx
    .select({ id: chartVersions.id })
    .from(chartVersions)
    .where(eq(chartVersions.chartId, chartId))
    .orderBy(desc(chartVersions.version))
    .all()
    .slice(limit);
  if (stale.length === 0) return;
  tx.delete(chartVersions)
    .where(inArray(chartVersions.id, stale.map((r) => r.id)))
    .run();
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
  pattern: PatternSettings | null;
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

function rowLayers(row: ChartRow): { layers: ChartLayer[]; activeLayerId: string } {
  return resolveChartLayers({
    cells: row.cells,
    layers: row.layers ?? undefined,
    activeLayerId: row.activeLayerId ?? undefined,
  });
}

function toRecord(row: ChartRow): ChartRecord {
  const { layers, activeLayerId } = rowLayers(row);
  return {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    width: row.width,
    height: row.height,
    palette: row.palette,
    cells: row.cells,
    layers,
    activeLayerId,
    version: row.version,
    gauge: row.gauge ?? null,
    pattern: row.pattern ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDoc(row: ChartRow): ChartDoc {
  const { layers, activeLayerId } = rowLayers(row);
  return {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    width: row.width,
    height: row.height,
    palette: row.palette,
    cells: row.cells,
    layers,
    activeLayerId,
    version: row.version,
    gauge: row.gauge ?? null,
    pattern: row.pattern ?? null,
  };
}

function getRow(db: AppDb, id: string, ownerId?: string): ChartRow | undefined {
  const where = ownerId === undefined ? eq(charts.id, id) : and(eq(charts.id, id), eq(charts.ownerId, ownerId));
  return db.select().from(charts).where(where).get();
}

function requireRow(db: AppDb, id: string, ownerId?: string): ChartRow {
  const row = getRow(db, id, ownerId);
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
  pattern?: unknown;
}

export function createChart(db: AppDb, input: CreateChartRequest, ownerId?: string): ChartRecord {
  const gauge = normalizeGauge(input.gauge);
  const pattern = normalizePattern(input.pattern);
  const doc = createChartDoc({ ...input, gauge, pattern });
  const now = new Date().toISOString();
  const row: ChartRow = {
    id: doc.id,
    ownerId: ownerId ?? null,
    title: doc.title,
    craft: doc.craft,
    width: doc.width,
    height: doc.height,
    palette: doc.palette,
    cells: doc.cells,
    layers: doc.layers ?? null,
    activeLayerId: doc.activeLayerId ?? null,
    gauge,
    pattern,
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

export function getChart(db: AppDb, id: string, ownerId?: string): ChartRecord {
  return toRecord(requireRow(db, id, ownerId));
}

export function listCharts(db: AppDb, ownerId?: string): ChartSummary[] {
  const query = db.select().from(charts);
  return (ownerId === undefined ? query : query.where(eq(charts.ownerId, ownerId)))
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
        pattern: row.pattern ?? null,
        finishedSize: finishedSizeForGrid(row.width, row.height, gauge),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    });
}

export function patchChart(
  db: AppDb,
  id: string,
  patch: { title?: string; gauge?: unknown; pattern?: unknown; activeLayerId?: string },
  ownerId?: string,
): ChartRecord {
  const row = requireRow(db, id, ownerId);
  const nextTitle = patch.title === undefined ? row.title : String(patch.title).trim().slice(0, 120);
  if (!nextTitle) throw new ChartError('Title cannot be empty.');
  const nextGauge = 'gauge' in patch ? normalizeGauge(patch.gauge) : (row.gauge ?? null);
  const nextPattern = 'pattern' in patch ? normalizePattern(patch.pattern) : (row.pattern ?? null);
  const resolved = rowLayers(row);
  let nextActiveLayerId = resolved.activeLayerId;
  if (patch.activeLayerId !== undefined) {
    const idValue = String(patch.activeLayerId);
    if (!resolved.layers.some((l) => l.id === idValue)) {
      throw new ChartError(`Unknown layer "${idValue}". Available layers: ${resolved.layers.map((l) => l.id).join(', ')}.`);
    }
    nextActiveLayerId = idValue;
  }
  const now = new Date().toISOString();
  db.update(charts)
    .set({ title: nextTitle, gauge: nextGauge, pattern: nextPattern, activeLayerId: nextActiveLayerId, updatedAt: now })
    .where(eq(charts.id, id))
    .run();
  return toRecord({ ...row, title: nextTitle, gauge: nextGauge, pattern: nextPattern, activeLayerId: nextActiveLayerId, updatedAt: now });
}

export function deleteChart(db: AppDb, id: string, ownerId?: string): { ok: true; id: string } {
  requireRow(db, id, ownerId);
  db.delete(charts).where(eq(charts.id, id)).run();
  return { ok: true, id };
}

export function applyChartOps(
  db: AppDb,
  id: string,
  ops: ChartOp[],
  note?: string,
  ownerId?: string,
): { chart: ChartRecord; applied: number } {
  const row = requireRow(db, id, ownerId);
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
        layers: next.layers ?? null,
        activeLayerId: next.activeLayerId ?? null,
        version,
        updatedAt: now,
      })
      .where(eq(charts.id, id))
      .run();
    tx.insert(chartVersions)
      .values({ chartId: id, version, note: note?.slice(0, 200) || null, snapshot, createdAt: now })
      .run();
    pruneChartVersions(tx, id);
  });
  return {
    chart: toRecord({
      ...row,
      width: next.width,
      height: next.height,
      palette: next.palette,
      cells: next.cells,
      layers: next.layers ?? null,
      activeLayerId: next.activeLayerId ?? null,
      version,
      updatedAt: now,
    }),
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
  layers?: unknown;
  activeLayerId?: string;
  note?: string;
  gauge?: unknown;
  pattern?: unknown;
}

export function replaceChartState(db: AppDb, id: string, input: ReplaceStateRequest, ownerId?: string): ChartRecord {
  const row = requireRow(db, id, ownerId);
  const nextGauge = 'gauge' in input ? normalizeGauge(input.gauge) : (row.gauge ?? null);
  const nextPattern = 'pattern' in input ? normalizePattern(input.pattern) : (row.pattern ?? null);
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
  } else if (input.layers !== undefined) {
    width = input.width ?? row.width;
    height = input.height ?? row.height;
    cells = [];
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

  let layers: ChartLayer[];
  let activeLayerId: string;
  if (input.layers !== undefined) {
    layers = validateChartLayers(input.layers, width, height, palette.length);
    activeLayerId =
      typeof input.activeLayerId === 'string' && layers.some((l) => l.id === input.activeLayerId)
        ? input.activeLayerId
        : layers[layers.length - 1]!.id;
    cells = flattenLayers(layers, width, height);
  } else {
    layers = [baseLayer(cells)];
    activeLayerId = BASE_LAYER_ID;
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
    layers,
    activeLayerId,
    version,
    gauge: nextGauge,
    pattern: nextPattern,
  };
  db.transaction((tx) => {
    tx.update(charts)
      .set({
        width,
        height,
        palette,
        cells,
        layers,
        activeLayerId,
        gauge: nextGauge,
        pattern: nextPattern,
        version,
        updatedAt: now,
      })
      .where(eq(charts.id, id))
      .run();
    tx.insert(chartVersions)
      .values({ chartId: id, version, note: input.note?.slice(0, 200) || 'State replaced', snapshot, createdAt: now })
      .run();
    pruneChartVersions(tx, id);
  });
  return toRecord({
    ...row,
    width,
    height,
    palette,
    cells,
    layers,
    activeLayerId,
    gauge: nextGauge,
    pattern: nextPattern,
    version,
    updatedAt: now,
  });
}

export function listVersions(db: AppDb, id: string, ownerId?: string): VersionSummary[] {
  requireRow(db, id, ownerId);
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

export function restoreVersion(db: AppDb, id: string, version: number, ownerId?: string): ChartRecord {
  const row = requireRow(db, id, ownerId);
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
  const restoredPattern = snap.pattern === undefined ? (row.pattern ?? null) : normalizePattern(snap.pattern);
  const resolved = resolveChartLayers({ cells: snap.cells, layers: snap.layers, activeLayerId: snap.activeLayerId });
  const layers = resolved.layers;
  const activeLayerId = resolved.activeLayerId;
  const cells = flattenLayers(layers, snap.width, snap.height);
  const snapshot: ChartDoc = {
    ...snap,
    id: row.id,
    title: row.title,
    version: newVersion,
    cells,
    layers,
    activeLayerId,
    gauge: restoredGauge,
    pattern: restoredPattern,
  };
  db.transaction((tx) => {
    tx.update(charts)
      .set({
        width: snap.width,
        height: snap.height,
        palette: snap.palette,
        cells,
        layers,
        activeLayerId,
        gauge: restoredGauge,
        pattern: restoredPattern,
        version: newVersion,
        updatedAt: now,
      })
      .where(eq(charts.id, id))
      .run();
    tx.insert(chartVersions)
      .values({ chartId: id, version: newVersion, note: `Restored v${version}`, snapshot, createdAt: now })
      .run();
    pruneChartVersions(tx, id);
  });
  return toRecord({
    ...row,
    width: snap.width,
    height: snap.height,
    palette: snap.palette,
    cells,
    layers,
    activeLayerId,
    gauge: restoredGauge,
    pattern: restoredPattern,
    version: newVersion,
    updatedAt: now,
  });
}

/* ------------------------------------------------------------------ */
/* Make-mode progress                                                  */
/* ------------------------------------------------------------------ */

export interface ChartProgressResponse {
  chartId: string;
  state: ChartProgress;
  updatedAt: string | null;
}

export function getChartProgress(db: AppDb, id: string, ownerId?: string): ChartProgressResponse {
  const row = requireRow(db, id, ownerId);
  const stored = db.select().from(chartProgress).where(eq(chartProgress.chartId, id)).get();
  if (!stored) return { chartId: id, state: defaultProgress(), updatedAt: null };
  return {
    chartId: id,
    state: normalizeProgress(stored.state, (direction) => maxCursorForGrid(row.width, row.height, direction)),
    updatedAt: stored.updatedAt,
  };
}

export function saveChartProgress(db: AppDb, id: string, input: unknown, ownerId?: string): ChartProgressResponse {
  const row = requireRow(db, id, ownerId);
  const state = normalizeProgress(input, (direction) => maxCursorForGrid(row.width, row.height, direction));
  const now = new Date().toISOString();
  db.insert(chartProgress)
    .values({ chartId: id, state, updatedAt: now })
    .onConflictDoUpdate({ target: chartProgress.chartId, set: { state, updatedAt: now } })
    .run();
  return { chartId: id, state, updatedAt: now };
}

/* ------------------------------------------------------------------ */
/* Garment Studio layouts                                              */
/* ------------------------------------------------------------------ */

export interface GarmentLayoutResponse {
  chartId: string;
  state: GarmentLayoutState | null;
  updatedAt: string | null;
}

export function getGarmentLayout(db: AppDb, id: string, ownerId?: string): GarmentLayoutResponse {
  const row = requireRow(db, id, ownerId);
  const stored = db.select().from(garmentLayouts).where(eq(garmentLayouts.chartId, id)).get();
  if (!stored) {
    return {
      chartId: id,
      state: null,
      updatedAt: null,
    };
  }
  const normalized = normalizeGarmentLayout(stored.state);
  // Keep gauge synced fallback only if missing; preserve user's studio gauge edits.
  if (!normalized.gauge && row.gauge) normalized.gauge = row.gauge;
  return {
    chartId: id,
    state: normalized,
    updatedAt: stored.updatedAt,
  };
}

export function saveGarmentLayout(db: AppDb, id: string, input: unknown, ownerId?: string): GarmentLayoutResponse {
  requireRow(db, id, ownerId);
  const state = normalizeGarmentLayout(input);
  const now = new Date().toISOString();
  db.insert(garmentLayouts)
    .values({ chartId: id, state, updatedAt: now })
    .onConflictDoUpdate({ target: garmentLayouts.chartId, set: { state, updatedAt: now } })
    .run();
  return { chartId: id, state, updatedAt: now };
}

export { defaultGarmentLayout };
