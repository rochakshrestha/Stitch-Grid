import { and, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  BASE_LAYER_ID,
  ChartError,
  applyOps,
  baseLayer,
  computeStats,
  createChartDoc,
  defaultGarmentLayout,
  defaultProgress,
  diffChartDocs,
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
  validateChartGroups,
  type ChartDiff,
  type ChartDoc,
  type ChartLayer,
  type ChartLayerGroup,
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
import { chartProgress, chartVersions, charts, garmentLayouts, projectParts, projects, type ChartRow } from './db/schema.ts';
import type { AppDb } from './db/client.ts';

export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class PreconditionRequiredError extends Error {
  status = 428;
  constructor(message = 'If-Match header or expectedVersion is required for this mutation. Read the chart version first (ETag / GET /api/charts/:id) and send it back to avoid overwriting concurrent edits.') {
    super(message);
    this.name = 'PreconditionRequiredError';
  }
}

export class VersionConflictError extends Error {
  status = 409;
  expectedVersion: number;
  currentVersion: number;
  diff: ChartDiff | Record<string, unknown> | null;
  latestMeta: {
    version: number;
    updatedAt: string;
    actor?: string | null;
    source?: string | null;
    note?: string | null;
  };

  constructor(
    message: string,
    opts: {
      expectedVersion: number;
      currentVersion: number;
      diff: ChartDiff | Record<string, unknown> | null;
      latestMeta: VersionConflictError['latestMeta'];
    },
  ) {
    super(message);
    this.name = 'VersionConflictError';
    this.expectedVersion = opts.expectedVersion;
    this.currentVersion = opts.currentVersion;
    this.diff = opts.diff;
    this.latestMeta = opts.latestMeta;
  }
}

export interface MutationMeta {
  expectedVersion?: number;
  actor?: string | null;
  source?: string | null;
  /** When true, reuse the latest version snapshot if actor, source, and note match. */
  coalesce?: boolean;
}

function sanitizeLabel(value: string | null | undefined, maxLen = 80): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || null;
}

function assertChartVersion(db: Pick<AppDb, 'select'>, row: ChartRow, expectedVersion?: number) {
  if (expectedVersion === undefined) throw new PreconditionRequiredError();
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new ChartError('expectedVersion / If-Match must be a positive integer.');
  }
  if (row.version === expectedVersion) return;

  const versions = db
    .select()
    .from(chartVersions)
    .where(eq(chartVersions.chartId, row.id))
    .orderBy(desc(chartVersions.version))
    .all();
  const expectedRow = versions.find((v) => v.version === expectedVersion);
  const latestRow = versions[0];
  const currentDoc = toDoc(row);
  const diff = expectedRow ? diffChartDocs(expectedRow.snapshot, currentDoc) : null;
  throw new VersionConflictError(
    `Version conflict: expected v${expectedVersion} but chart "${row.id}" is at v${row.version}.`,
    {
      expectedVersion,
      currentVersion: row.version,
      diff,
      latestMeta: {
        version: row.version,
        updatedAt: row.updatedAt,
        actor: latestRow?.actor ?? null,
        source: latestRow?.source ?? null,
        note: latestRow?.note ?? null,
      },
    },
  );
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
  actor: string | null;
  source: string | null;
  createdAt: string;
  stitches: number;
  colorsUsed: number;
}

function rowLayers(row: ChartRow): { layers: ChartLayer[]; activeLayerId: string; layerGroups: ChartLayerGroup[] } {
  return resolveChartLayers({
    cells: row.cells,
    layers: row.layers ?? undefined,
    layerGroups: row.layerGroups ?? undefined,
    activeLayerId: row.activeLayerId ?? undefined,
  });
}

function toRecord(row: ChartRow): ChartRecord {
  const { layers, activeLayerId, layerGroups } = rowLayers(row);
  const record: ChartRecord = {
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
  if (layerGroups.length > 0) record.layerGroups = layerGroups;
  return record;
}

function toDoc(row: ChartRow): ChartDoc {
  const { layers, activeLayerId, layerGroups } = rowLayers(row);
  const doc: ChartDoc = {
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
  if (layerGroups.length > 0) doc.layerGroups = layerGroups;
  return doc;
}

function getRow(db: AppDb, id: string, ownerId?: string, includeDeleted = false): ChartRow | undefined {
  const base = ownerId === undefined ? eq(charts.id, id) : and(eq(charts.id, id), eq(charts.ownerId, ownerId));
  const where = includeDeleted ? base : and(base, isNull(charts.deletedAt));
  return db.select().from(charts).where(where).get();
}

function requireRow(db: AppDb, id: string, ownerId?: string, includeDeleted = false): ChartRow {
  const row = getRow(db, id, ownerId, includeDeleted);
  if (!row) {
    if (!includeDeleted) {
      const deleted = getRow(db, id, ownerId, true);
      if (deleted) {
        throw new NotFoundError(`Chart "${id}" is in the trash. Restore it via POST /api/trash/charts/${id}/restore before editing.`);
      }
    }
    throw new NotFoundError(`Chart "${id}" not found. Use list_charts / GET /api/charts to see existing chart ids.`);
  }
  return row;
}

/** Bump the owning project's version when a part chart changes outside project ops. */
function touchProjectForChart(tx: Pick<AppDb, 'select' | 'update'>, chartId: string, now: string) {
  const part = tx.select().from(projectParts).where(eq(projectParts.chartId, chartId)).get();
  if (!part) return;
  const project = tx.select().from(projects).where(eq(projects.id, part.projectId)).get();
  if (!project || project.deletedAt) return;
  tx.update(projects)
    .set({ version: project.version + 1, updatedAt: now })
    .where(eq(projects.id, part.projectId))
    .run();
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

export function createChart(
  db: AppDb,
  input: CreateChartRequest,
  ownerId?: string,
  meta?: MutationMeta,
): ChartRecord {
  const gauge = normalizeGauge(input.gauge);
  const pattern = normalizePattern(input.pattern);
  const doc = createChartDoc({ ...input, gauge, pattern });
  const now = new Date().toISOString();
  const actor = sanitizeLabel(meta?.actor);
  const source = sanitizeLabel(meta?.source, 32);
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
    layerGroups: doc.layerGroups ?? null,
    activeLayerId: doc.activeLayerId ?? null,
    gauge,
    pattern,
    version: 1,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  db.transaction((tx) => {
    tx.insert(charts).values(row).run();
    tx.insert(chartVersions)
      .values({
        chartId: doc.id,
        version: 1,
        note: input.note?.slice(0, 200) || 'Created',
        actor,
        source,
        snapshot: { ...doc, version: 1 },
        createdAt: now,
      })
      .run();
  });
  return toRecord(row);
}

export function getChart(db: AppDb, id: string, ownerId?: string): ChartRecord {
  return toRecord(requireRow(db, id, ownerId));
}

function toSummary(row: ChartRow): ChartSummary & { deletedAt?: string | null } {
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
}

export function listCharts(db: AppDb, ownerId?: string): ChartSummary[] {
  const ownerWhere = ownerId === undefined ? undefined : eq(charts.ownerId, ownerId);
  const where = ownerWhere ? and(ownerWhere, isNull(charts.deletedAt)) : isNull(charts.deletedAt);
  return db.select().from(charts).where(where).orderBy(desc(charts.updatedAt)).all().map(toSummary);
}

export function listTrashCharts(db: AppDb, ownerId?: string) {
  const ownerWhere = ownerId === undefined ? undefined : eq(charts.ownerId, ownerId);
  const where = ownerWhere ? and(ownerWhere, isNotNull(charts.deletedAt)) : isNotNull(charts.deletedAt);
  return db
    .select()
    .from(charts)
    .where(where)
    .orderBy(desc(charts.deletedAt))
    .all()
    .map((row) => ({ ...toSummary(row), deletedAt: row.deletedAt }));
}

export function patchChart(
  db: AppDb,
  id: string,
  patch: { title?: string; gauge?: unknown; pattern?: unknown; activeLayerId?: string },
  ownerId?: string,
  meta?: MutationMeta,
): ChartRecord {
  const row = requireRow(db, id, ownerId);
  assertChartVersion(db, row, meta?.expectedVersion);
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
  db.transaction((tx) => {
    const res = tx.update(charts)
      .set({ title: nextTitle, gauge: nextGauge, pattern: nextPattern, activeLayerId: nextActiveLayerId, updatedAt: now })
      .where(meta?.expectedVersion !== undefined ? and(eq(charts.id, id), eq(charts.version, meta.expectedVersion)) : eq(charts.id, id))
      .returning().all();
    if (meta?.expectedVersion !== undefined && res.length === 0) {
      const latest = tx.select().from(charts).where(eq(charts.id, id)).get()!;
      assertChartVersion(tx, latest, meta.expectedVersion);
    }
    touchProjectForChart(tx, id, now);
  });
  return toRecord({ ...row, title: nextTitle, gauge: nextGauge, pattern: nextPattern, activeLayerId: nextActiveLayerId, updatedAt: now });
}

export function deleteChart(db: AppDb, id: string, ownerId?: string, meta?: MutationMeta): { ok: true; id: string } {
  const row = requireRow(db, id, ownerId);
  assertChartVersion(db, row, meta?.expectedVersion);
  if (meta?.expectedVersion === undefined) throw new PreconditionRequiredError();
  const now = new Date().toISOString();
  db.transaction((tx) => {
    const res = tx.update(charts)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(charts.id, id), eq(charts.version, meta.expectedVersion!)))
      .returning().all();
    if (res.length === 0) {
      const latest = tx.select().from(charts).where(eq(charts.id, id)).get()!;
      assertChartVersion(tx, latest, meta.expectedVersion);
    }
    touchProjectForChart(tx, id, now);
  });
  return { ok: true, id };
}

export function restoreDeletedChart(db: AppDb, id: string, ownerId?: string): ChartRecord {
  const row = requireRow(db, id, ownerId, true);
  if (!row.deletedAt) throw new ChartError(`Chart "${id}" is not in the trash.`);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(charts).set({ deletedAt: null, updatedAt: now }).where(eq(charts.id, id)).run();
    touchProjectForChart(tx, id, now);
  });
  return toRecord({ ...row, deletedAt: null, updatedAt: now } as ChartRow);
}

export function purgeDeletedChart(db: AppDb, id: string, ownerId?: string): { ok: true; id: string } {
  const row = requireRow(db, id, ownerId, true);
  if (!row.deletedAt) throw new ChartError(`Chart "${id}" must be moved to trash before it can be permanently deleted.`);
  db.delete(charts).where(eq(charts.id, id)).run();
  return { ok: true, id };
}

export function applyChartOps(
  db: AppDb,
  id: string,
  ops: ChartOp[],
  note?: string,
  ownerId?: string,
  meta?: MutationMeta,
): { chart: ChartRecord; applied: number; coalesced?: boolean } {
  const row = requireRow(db, id, ownerId);
  assertChartVersion(db, row, meta?.expectedVersion);
  const next = applyOps(toDoc(row), ops);
  const cleanNote = note?.slice(0, 200) || null;
  const actor = sanitizeLabel(meta?.actor);
  const source = sanitizeLabel(meta?.source, 32);
  const now = new Date().toISOString();

  let coalesced = false;
  let version = row.version + 1;

  db.transaction((tx) => {
    const latestVersion = meta?.coalesce
      ? tx
          .select()
          .from(chartVersions)
          .where(eq(chartVersions.chartId, id))
          .orderBy(desc(chartVersions.version))
          .get()
      : undefined;

    if (
      meta?.coalesce &&
      latestVersion &&
      latestVersion.version === row.version &&
      latestVersion.note === cleanNote &&
      (latestVersion.actor ?? null) === actor &&
      (latestVersion.source ?? null) === source &&
      cleanNote !== null
    ) {
      coalesced = true;
      version = row.version;
      const snapshot: ChartDoc = { ...next, version };
      const res = tx.update(charts)
        .set({
          width: next.width,
          height: next.height,
          palette: next.palette,
          cells: next.cells,
          layers: next.layers ?? null,
          layerGroups: next.layerGroups ?? null,
          activeLayerId: next.activeLayerId ?? null,
          updatedAt: now,
        })
        .where(meta?.expectedVersion !== undefined ? and(eq(charts.id, id), eq(charts.version, meta.expectedVersion)) : eq(charts.id, id))
        .returning().all();
      if (meta?.expectedVersion !== undefined && res.length === 0) {
        const latest = tx.select().from(charts).where(eq(charts.id, id)).get()!;
        assertChartVersion(tx, latest, meta.expectedVersion);
      }
      tx.update(chartVersions)
        .set({ snapshot, createdAt: now })
        .where(eq(chartVersions.id, latestVersion.id))
        .run();
      touchProjectForChart(tx, id, now);
      return;
    }

    const snapshot: ChartDoc = { ...next, version };
    const res = tx.update(charts)
      .set({
        width: next.width,
        height: next.height,
        palette: next.palette,
        cells: next.cells,
        layers: next.layers ?? null,
        layerGroups: next.layerGroups ?? null,
        activeLayerId: next.activeLayerId ?? null,
        version,
        updatedAt: now,
      })
      .where(meta?.expectedVersion !== undefined ? and(eq(charts.id, id), eq(charts.version, meta.expectedVersion)) : eq(charts.id, id))
      .returning().all();
    if (meta?.expectedVersion !== undefined && res.length === 0) {
      const latest = tx.select().from(charts).where(eq(charts.id, id)).get()!;
      assertChartVersion(tx, latest, meta.expectedVersion);
    }
    tx.insert(chartVersions)
      .values({ chartId: id, version, note: cleanNote, actor, source, snapshot, createdAt: now })
      .run();
    touchProjectForChart(tx, id, now);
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
      layerGroups: next.layerGroups ?? null,
      activeLayerId: next.activeLayerId ?? null,
      version,
      updatedAt: now,
    }),
    applied: ops.length,
    ...(coalesced ? { coalesced: true } : {}),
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
  layerGroups?: unknown;
  activeLayerId?: string;
  note?: string;
  gauge?: unknown;
  pattern?: unknown;
}

export function buildReplacedChartDoc(
  row: ChartRow,
  input: ReplaceStateRequest,
): { width: number; height: number; palette: PaletteColor[]; cells: number[][]; layers: ChartLayer[]; layerGroups: ChartLayerGroup[]; activeLayerId: string; gauge: GaugeSpec | null; pattern: PatternSettings | null; snapshot: ChartDoc } {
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
  let layerGroups: ChartLayerGroup[];
  let activeLayerId: string;
  if (input.layers !== undefined) {
    layers = validateChartLayers(input.layers, width, height, palette.length);
    const groups = validateChartGroups(input.layerGroups);
    const groupIds = new Set(groups.map((g) => g.id));
    for (const layer of layers) {
      if (layer.groupId && !groupIds.has(layer.groupId)) {
        throw new ChartError(`layers: unknown layer group "${layer.groupId}".`);
      }
    }
    const usedGroupIds = new Set(
      layers.map((l) => l.groupId).filter((v): v is string => typeof v === 'string' && v.length > 0),
    );
    layerGroups = groups.filter((g) => usedGroupIds.has(g.id));
    activeLayerId =
      typeof input.activeLayerId === 'string' && layers.some((l) => l.id === input.activeLayerId)
        ? input.activeLayerId
        : layers[layers.length - 1]!.id;
    cells = flattenLayers(layers, width, height);
  } else {
    layers = [baseLayer(cells)];
    layerGroups = [];
    activeLayerId = BASE_LAYER_ID;
  }

  const snapshot: ChartDoc = {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    width,
    height,
    palette,
    cells,
    layers,
    ...(layerGroups.length > 0 ? { layerGroups } : {}),
    activeLayerId,
    version: row.version + 1,
    gauge: nextGauge,
    pattern: nextPattern,
  };
  return { width, height, palette, cells, layers, layerGroups, activeLayerId, gauge: nextGauge, pattern: nextPattern, snapshot };
}

export function previewReplaceChartState(db: AppDb, id: string, input: ReplaceStateRequest, ownerId?: string): ChartDiff {
  const row = requireRow(db, id, ownerId);
  const built = buildReplacedChartDoc(row, input);
  return diffChartDocs(toDoc(row), built.snapshot);
}

export function replaceChartState(
  db: AppDb,
  id: string,
  input: ReplaceStateRequest,
  ownerId?: string,
  meta?: MutationMeta,
): ChartRecord {
  const row = requireRow(db, id, ownerId);
  assertChartVersion(db, row, meta?.expectedVersion);
  const built = buildReplacedChartDoc(row, input);
  const { width, height, palette, cells, layers, layerGroups, activeLayerId, gauge: nextGauge, pattern: nextPattern, snapshot } = built;
  const version = row.version + 1;
  const now = new Date().toISOString();
  const actor = sanitizeLabel(meta?.actor);
  const source = sanitizeLabel(meta?.source, 32);
  db.transaction((tx) => {
    const res = tx.update(charts)
      .set({
        width,
        height,
        palette,
        cells,
        layers,
        layerGroups,
        activeLayerId,
        gauge: nextGauge,
        pattern: nextPattern,
        version,
        updatedAt: now,
      })
      .where(meta?.expectedVersion !== undefined ? and(eq(charts.id, id), eq(charts.version, meta.expectedVersion)) : eq(charts.id, id))
      .returning().all();
    if (meta?.expectedVersion !== undefined && res.length === 0) {
      const latest = tx.select().from(charts).where(eq(charts.id, id)).get()!;
      assertChartVersion(tx, latest, meta.expectedVersion);
    }
    tx.insert(chartVersions)
      .values({
        chartId: id,
        version,
        note: input.note?.slice(0, 200) || 'State replaced',
        actor,
        source,
        snapshot: { ...snapshot, version },
        createdAt: now,
      })
      .run();
    touchProjectForChart(tx, id, now);
    pruneChartVersions(tx, id);
  });
  return toRecord({
    ...row,
    width,
    height,
    palette,
    cells,
    layers,
    layerGroups,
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
        actor: v.actor ?? null,
        source: v.source ?? null,
        createdAt: v.createdAt,
        stitches: stats.totalStitches,
        colorsUsed: stats.colorsUsed,
      };
    });
}

export function getVersionDiff(
  db: AppDb,
  id: string,
  version: number,
  againstVersion?: number,
  ownerId?: string,
): { diff: ChartDiff; fromVersion: number; toVersion: number; note: string | null; actor: string | null; source: string | null; createdAt: string } {
  const row = requireRow(db, id, ownerId);
  const all = db
    .select()
    .from(chartVersions)
    .where(eq(chartVersions.chartId, id))
    .orderBy(desc(chartVersions.version))
    .all();
  const target = all.find((v) => v.version === version);
  if (!target) throw new NotFoundError(`Version ${version} was not found for chart "${id}".`);

  let baseRow = againstVersion !== undefined ? all.find((v) => v.version === againstVersion) : undefined;
  if (againstVersion !== undefined && !baseRow) {
    throw new NotFoundError(`Comparison version ${againstVersion} was not found for chart "${id}".`);
  }
  if (!baseRow) {
    // Compare against the immediately preceding saved version when available, otherwise compare with current chart
    baseRow = all.find((v) => v.version < version);
  }
  const beforeDoc = baseRow ? baseRow.snapshot : toDoc(row);
  const diff = diffChartDocs(beforeDoc, target.snapshot);
  return {
    diff,
    fromVersion: beforeDoc.version,
    toVersion: target.version,
    note: target.note,
    actor: target.actor ?? null,
    source: target.source ?? null,
    createdAt: target.createdAt,
  };
}

export function restoreVersion(
  db: AppDb,
  id: string,
  version: number,
  ownerId?: string,
  meta?: MutationMeta,
): ChartRecord {
  const row = requireRow(db, id, ownerId);
  assertChartVersion(db, row, meta?.expectedVersion);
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
  const actor = sanitizeLabel(meta?.actor);
  const source = sanitizeLabel(meta?.source, 32);
  const restoredGauge = snap.gauge === undefined ? (row.gauge ?? null) : normalizeGauge(snap.gauge);
  const restoredPattern = snap.pattern === undefined ? (row.pattern ?? null) : normalizePattern(snap.pattern);
  const resolved = resolveChartLayers({ cells: snap.cells, layers: snap.layers, layerGroups: snap.layerGroups, activeLayerId: snap.activeLayerId });
  const layers = resolved.layers;
  const layerGroups = resolved.layerGroups;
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
  if (layerGroups.length > 0) snapshot.layerGroups = layerGroups;
  else delete snapshot.layerGroups;
  db.transaction((tx) => {
    const res = tx.update(charts)
      .set({
        width: snap.width,
        height: snap.height,
        palette: snap.palette,
        cells,
        layers,
        layerGroups,
        activeLayerId,
        gauge: restoredGauge,
        pattern: restoredPattern,
        version: newVersion,
        updatedAt: now,
      })
      .where(meta?.expectedVersion !== undefined ? and(eq(charts.id, id), eq(charts.version, meta.expectedVersion)) : eq(charts.id, id))
      .returning().all();
    if (meta?.expectedVersion !== undefined && res.length === 0) {
      const latest = tx.select().from(charts).where(eq(charts.id, id)).get()!;
      assertChartVersion(tx, latest, meta.expectedVersion);
    }
    tx.insert(chartVersions)
      .values({ chartId: id, version: newVersion, note: `Restored v${version}`, actor, source, snapshot, createdAt: now })
      .run();
    touchProjectForChart(tx, id, now);
    pruneChartVersions(tx, id);
  });
  return toRecord({
    ...row,
    width: snap.width,
    height: snap.height,
    palette: snap.palette,
    cells,
    layers,
    layerGroups,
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
