import { and, asc, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import {
  ChartError,
  applyOps,
  computeStats,
  createChartDoc,
  describeGauge,
  escapeMarkdown,
  finishedSizeForGrid,
  gaugeMetrics,
  generateInstructions,
  instructionsToMarkdown,
  instructionsToText,
  isCraftId,
  normalizeGauge,
  normalizeGarmentLayout,
  normalizePattern,
  projectStats,
  resolveChartLayers,
  type ChartDoc,
  type ChartLayer,
  type ChartLayerGroup,
  type ChartOp,
  type ChartRecord,
  type CraftId,
  type FinishedSize,
  type GarmentType,
  type GaugeSpec,
  type Instructions,
  type PaletteInputColor,
  type PatternSettings,
  type ProjectDoc,
  type ProjectPartDoc,
} from '@stitchgrid/core';
import { chartVersions, charts, garments, projectGarments, projectParts, projects, type ChartRow, type GarmentRow, type ProjectRow } from './db/schema.ts';
import type { AppDb } from './db/client.ts';
import { NotFoundError, PreconditionRequiredError, VersionConflictError, type MutationMeta } from './charts.ts';

const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function generateProjectId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ID_ALPHABET[b % ID_ALPHABET.length];
  return `proj-${out.slice(0, 5)}-${out.slice(5)}`;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

export interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacementInput {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

export interface InlineChartInput {
  title?: string;
  craft?: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
  cells?: number[][];
  rows?: string[];
  symbolRows?: string[];
  mapping?: Record<string, string | null>;
  gauge?: GaugeSpec | null;
  pattern?: PatternSettings | null;
}

export interface ProjectPartInput {
  label?: string;
  placement?: PlacementInput;
  chartId?: string;
  chart?: InlineChartInput;
  note?: string;
  // Inline chart fields are also accepted directly on the part.
  title?: string;
  craft?: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
  cells?: number[][];
  rows?: string[];
  symbolRows?: string[];
  mapping?: Record<string, string | null>;
  gauge?: unknown;
  pattern?: unknown;
}

export interface CreateProjectRequest {
  title?: string;
  craft?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  note?: string;
  gauge?: unknown;
  /** Chart parts to include. May be empty when garmentIds are supplied, or for an empty project. */
  parts?: ProjectPartInput[];
  /** Existing standalone garments to group into the new project. */
  garmentIds?: string[];
}

export interface ProjectPartView {
  chartId: string;
  label: string;
  order: number;
  placement: Placement;
  cellWidth: number;
  cellHeight: number;
  stitches: number;
  colorsUsed: number;
  /** Effective gauge for this part (part chart gauge, or the project gauge fallback). */
  gauge: GaugeSpec | null;
  /** Finished physical size for this part's grid at its gauge. */
  finishedSize: FinishedSize | null;
  chart: ChartRecord;
}

export interface ProjectGarmentView {
  id: string;
  title: string;
  garment: GarmentType;
  frontStyle: 'pullover' | 'cardigan' | null;
  baseYarnHex: string;
  widthCm: number;
  heightCm: number;
  motifCount: number;
  stripeCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectView {
  id: string;
  title: string;
  craft: CraftId;
  sourceWidth: number | null;
  sourceHeight: number | null;
  /** Project-wide swatch/gauge fallback for parts without their own gauge. */
  gauge: GaugeSpec | null;
  version: number;
  partCount: number;
  garmentCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ProjectPartView[];
  garments: ProjectGarmentView[];
  createdAt: string;
  updatedAt: string;
}

function chartLayers(row: ChartRow): { layers: ChartLayer[]; activeLayerId: string; layerGroups: ChartLayerGroup[] } {
  return resolveChartLayers({
    cells: row.cells,
    layers: row.layers ?? undefined,
    layerGroups: row.layerGroups ?? undefined,
    activeLayerId: row.activeLayerId ?? undefined,
  });
}

function toChartRecord(row: ChartRow): ChartRecord {
  const { layers, activeLayerId, layerGroups } = chartLayers(row);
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

function toChartDoc(row: ChartRow): ChartDoc {
  const { layers, activeLayerId, layerGroups } = chartLayers(row);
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

function requireProjectRow(db: AppDb, id: string, ownerId?: string, includeDeleted = false): ProjectRow {
  const base = ownerId === undefined ? eq(projects.id, id) : and(eq(projects.id, id), eq(projects.ownerId, ownerId));
  const where = includeDeleted ? base : and(base, isNull(projects.deletedAt));
  const row = db.select().from(projects).where(where).get();
  if (!row) {
    if (!includeDeleted) {
      const deleted = db
        .select()
        .from(projects)
        .where(and(base, isNotNull(projects.deletedAt)))
        .get();
      if (deleted) {
        throw new NotFoundError(`Project "${id}" is in the trash. Restore it via POST /api/trash/projects/${id}/restore first.`);
      }
    }
    throw new NotFoundError(`Project "${id}" not found. Use GET /api/projects to see existing projects.`);
  }
  return row;
}

function assertProjectVersion(row: ProjectRow, expectedVersion?: number) {
  if (expectedVersion === undefined) throw new PreconditionRequiredError();
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    throw new ChartError('expectedVersion / If-Match must be a positive integer.');
  }
  if (row.version === expectedVersion) return;
  throw new VersionConflictError(
    `Version conflict: expected v${expectedVersion} but project "${row.id}" is at v${row.version}.`,
    {
      expectedVersion,
      currentVersion: row.version,
      diff: { title: row.title, version: row.version },
      latestMeta: { version: row.version, updatedAt: row.updatedAt },
    },
  );
}

function getPartRows(db: AppDb, projectId: string, includeDeletedCharts = false): Array<{ part: typeof projectParts.$inferSelect; chart: ChartRow }> {
  const where = includeDeletedCharts
    ? eq(projectParts.projectId, projectId)
    : and(eq(projectParts.projectId, projectId), isNull(charts.deletedAt));
  return db
    .select({ part: projectParts, chart: charts })
    .from(projectParts)
    .innerJoin(charts, eq(projectParts.chartId, charts.id))
    .where(where)
    .orderBy(asc(projectParts.sortOrder), asc(projectParts.chartId))
    .all();
}

function getProjectGarmentRows(db: AppDb, projectId: string): Array<{ link: typeof projectGarments.$inferSelect; garment: GarmentRow }> {
  return db
    .select({ link: projectGarments, garment: garments })
    .from(projectGarments)
    .innerJoin(garments, eq(projectGarments.garmentId, garments.id))
    .where(eq(projectGarments.projectId, projectId))
    .orderBy(asc(projectGarments.sortOrder), asc(projectGarments.garmentId))
    .all();
}

function toProjectGarmentView(row: GarmentRow): ProjectGarmentView {
  const state = normalizeGarmentLayout(row.state);
  return {
    id: row.id,
    title: row.title,
    garment: state.garment,
    frontStyle: state.garment === 'sweater' ? state.sweater.frontStyle : null,
    baseYarnHex: state.baseYarnHex,
    widthCm: state.targetSize.widthCm,
    heightCm: state.targetSize.heightCm,
    motifCount: state.motifs.length,
    stripeCount: state.stripes.length,
    version: row.version ?? 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function normalizeGarmentIds(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new ChartError('"garmentIds" must be an array of garment ids.');
  const out: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const raw = value[i];
    if (typeof raw !== 'string' || !raw.trim()) throw new ChartError(`garmentIds[${i}] must be a non-empty string.`);
    const id = raw.trim();
    if (!out.includes(id)) out.push(id);
  }
  if (out.length > 100) throw new ChartError('A project can group at most 100 garments.');
  return out;
}

function ensureGarmentAttachable(db: AppDb, garmentId: string, ownerId?: string): GarmentRow {
  if (!garmentId || typeof garmentId !== 'string') throw new ChartError('garmentId must be a non-empty string.');
  const garmentWhere = ownerId === undefined
    ? eq(garments.id, garmentId)
    : and(eq(garments.id, garmentId), eq(garments.ownerId, ownerId));
  const row = db.select().from(garments).where(garmentWhere).get();
  if (!row) throw new NotFoundError(`Garment "${garmentId}" not found.`);
  const existing = db.select().from(projectGarments).where(eq(projectGarments.garmentId, garmentId)).get();
  if (existing) {
    const ownerProject = db.select({ title: projects.title, deletedAt: projects.deletedAt }).from(projects).where(eq(projects.id, existing.projectId)).get();
    if (ownerProject && !ownerProject.deletedAt) {
      throw new ChartError(`Garment "${garmentId}" is already part of project "${ownerProject.title}" (${existing.projectId}). Detach it first.`);
    }
    if (ownerProject?.deletedAt) {
      db.delete(projectGarments).where(eq(projectGarments.garmentId, garmentId)).run();
    }
  }
  return row;
}

function buildProjectView(db: AppDb, row: ProjectRow): ProjectView {
  const partRows = getPartRows(db, row.id);
  const garmentRows = getProjectGarmentRows(db, row.id);
  const garmentViews = garmentRows.map(({ garment }) => toProjectGarmentView(garment));
  const projectGauge = row.gauge ?? null;
  const parts: ProjectPartView[] = partRows.map(({ part, chart }) => {
    const stats = computeStats(toChartDoc(chart));
    const gauge = normalizeGauge(chart.gauge ?? projectGauge);
    return {
      chartId: part.chartId,
      label: part.label,
      order: part.sortOrder,
      placement: { x: part.x, y: part.y, width: part.width, height: part.height },
      cellWidth: round4(part.width / Math.max(1, chart.width)),
      cellHeight: round4(part.height / Math.max(1, chart.height)),
      stitches: stats.totalStitches,
      colorsUsed: stats.colorsUsed,
      gauge,
      finishedSize: finishedSizeForGrid(chart.width, chart.height, gauge),
      chart: toChartRecord(chart),
    };
  });
  const doc = buildProjectDoc(row, parts);
  const stats = projectStats(doc);
  return {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    sourceWidth: row.sourceWidth,
    sourceHeight: row.sourceHeight,
    gauge: projectGauge,
    version: row.version,
    partCount: parts.length,
    garmentCount: garmentViews.length,
    totalStitches: stats.totalStitches,
    colorsUsed: stats.colorsUsed,
    parts,
    garments: garmentViews,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function buildProjectDoc(row: ProjectRow, parts: ProjectPartView[]): ProjectDoc {
  return {
    id: row.id,
    title: row.title,
    craft: row.craft as CraftId,
    sourceWidth: row.sourceWidth,
    sourceHeight: row.sourceHeight,
    gauge: row.gauge ?? null,
    parts: parts.map(
      (p): ProjectPartDoc => ({
        chart: p.chart,
        label: p.label,
        x: p.placement.x,
        y: p.placement.y,
        width: p.placement.width,
        height: p.placement.height,
        order: p.order,
      }),
    ),
  };
}

function normalizeSide(value: unknown, label: string): number | null {
  if (value === undefined || value === null) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new ChartError(`source ${label} must be a positive number.`);
  if (n > 100000) throw new ChartError(`source ${label} is too large (max 100000).`);
  return Math.max(1, Math.round(n));
}

function normalizeCraft(value: unknown): CraftId {
  if (value === undefined || value === null || value === '') return 'pixel';
  if (typeof value !== 'string' || !isCraftId(value)) {
    throw new ChartError(`Unknown craft "${String(value)}". Choose one of: pixel, cross-stitch, fuse-beads, diamond-painting, knitting, crochet.`);
  }
  return value;
}

function resolvePlacement(
  raw: PlacementInput | undefined,
  chart: ChartDoc,
  previousBottom: number,
): Placement {
  const src = raw && typeof raw === 'object' ? raw : {};
  const defaultW = Math.max(1, chart.width * 10);
  const defaultH = Math.max(1, chart.height * 10);
  const num = (value: unknown, label: string, fallback: number, min: number): number => {
    if (value === undefined || value === null) return fallback;
    const n = Number(value);
    if (!Number.isFinite(n) || n < min) throw new ChartError(`placement.${label} must be a number ≥ ${min}.`);
    return Math.round(n);
  };
  const x = num(src.x, 'x', 0, -100000);
  const y = num(src.y, 'y', previousBottom > 0 ? previousBottom + 10 : 0, -100000);
  const width = num(src.width, 'width', defaultW, 1);
  const height = num(src.height, 'height', defaultH, 1);
  if (width > 100000 || height > 100000) throw new ChartError('placement width/height are too large (max 100000).');
  return { x, y, width, height };
}

function inlineChartInput(part: ProjectPartInput, defaultCraft: CraftId, defaultTitle: string): {
  input: InlineChartInput;
  craft: CraftId;
  title: string;
} {
  const src = part.chart && typeof part.chart === 'object' ? part.chart : part;
  const craft = src.craft === undefined || src.craft === null || src.craft === '' ? defaultCraft : normalizeCraft(src.craft);
  const title = String(src.title ?? defaultTitle).trim().slice(0, 120) || defaultTitle;
  return {
    craft,
    title,
    input: {
      title,
      craft,
      width: src.width,
      height: src.height,
      palette: src.palette,
      cells: src.cells,
      rows: src.rows,
      symbolRows: src.symbolRows,
      mapping: src.mapping,
      gauge: normalizeGauge(src.gauge),
      pattern: normalizePattern(src.pattern),
    },
  };
}

function ensureChartUnattached(db: AppDb, chartId: string): void {
  const existing = db.select().from(projectParts).where(eq(projectParts.chartId, chartId)).get();
  if (existing) {
    throw new ChartError(`Chart "${chartId}" is already part of project "${existing.projectId}". Detach it first.`);
  }
}

interface PreparedPart {
  chartId?: string;
  doc?: ChartDoc;
  craft?: CraftId;
  label: string;
  placement: Placement;
  note?: string;
}

function prepareParts(
  db: AppDb,
  rawParts: ProjectPartInput[],
  projectTitle: string,
  defaultCraft: CraftId,
  startIndex = 0,
  startBottom = 0,
  ownerId?: string,
): PreparedPart[] {
  if (!Array.isArray(rawParts)) {
    throw new ChartError('"parts" must be an array of parts (each with chartId or inline chart data).');
  }
  const prepared: PreparedPart[] = [];
  let bottom = startBottom;
  for (let i = 0; i < rawParts.length; i++) {
    const raw = rawParts[i]!;
    const part = raw && typeof raw === 'object' ? raw : ({} as ProjectPartInput);
    const labelRaw = String(part.label ?? '').trim().slice(0, 60);
    const label = labelRaw || `Part ${startIndex + i + 1}`;
    if (part.chartId !== undefined && part.chart !== undefined) {
      throw new ChartError(`Part ${i + 1}: provide either "chartId" or inline chart data, not both.`);
    }
    if (typeof part.chartId === 'string' && part.chartId.trim()) {
      const chartId = part.chartId.trim();
      const chartWhere = ownerId === undefined
        ? and(eq(charts.id, chartId), isNull(charts.deletedAt))
        : and(eq(charts.id, chartId), eq(charts.ownerId, ownerId), isNull(charts.deletedAt));
      const row = db.select().from(charts).where(chartWhere).get();
      if (!row) throw new NotFoundError(`Chart "${chartId}" not found.`);
      ensureChartUnattached(db, chartId);
      const placement = resolvePlacement(part.placement, toChartDoc(row), bottom);
      prepared.push({ chartId, craft: row.craft as CraftId, label, placement });
      bottom = Math.max(bottom, placement.y + placement.height);
      continue;
    }
    const { input, craft, title } = inlineChartInput(part, defaultCraft, `${projectTitle} — ${label}`);
    const doc = createChartDoc({ ...input, craft, title });
    const placement = resolvePlacement(part.placement, doc, bottom);
    prepared.push({ doc, craft, label, placement, note: part.note });
    bottom = Math.max(bottom, placement.y + placement.height);
  }
  return prepared;
}

export function createProject(db: AppDb, input: CreateProjectRequest, ownerId?: string): ProjectView {
  if (!input || typeof input !== 'object') throw new ChartError('Request body must be an object.');
  const title = String(input.title ?? 'Untitled project').trim().slice(0, 120) || 'Untitled project';
  const requestedCraft = input.craft === undefined || input.craft === null || input.craft === '' ? null : normalizeCraft(input.craft);
  const defaultCraft = requestedCraft ?? 'pixel';
  const sourceWidth = normalizeSide(input.sourceWidth, 'width');
  const sourceHeight = normalizeSide(input.sourceHeight, 'height');
  const gauge = normalizeGauge(input.gauge);
  const garmentIds = normalizeGarmentIds(input.garmentIds);
  const garmentRows = garmentIds.map((garmentId) => ensureGarmentAttachable(db, garmentId, ownerId));
  const prepared = prepareParts(db, input.parts ?? [], title, defaultCraft, 0, 0, ownerId);
  const projectCraft = requestedCraft ?? prepared.find((p) => p.craft)?.craft ?? (garmentRows.length > 0 ? 'knitting' : defaultCraft);

  // Generate a collision-free project id.
  let id = generateProjectId();
  for (let i = 0; i < 5; i++) {
    const hit = db.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get();
    if (!hit) break;
    id = generateProjectId();
  }
  const now = new Date().toISOString();
  const row: ProjectRow = {
    id,
    ownerId: ownerId ?? null,
    title,
    craft: projectCraft,
    sourceWidth,
    sourceHeight,
    gauge,
    version: 1,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  db.transaction((tx) => {
    tx.insert(projects).values(row).run();
    prepared.forEach((part, index) => {
      let chartId = part.chartId;
      if (!chartId && part.doc) {
        const doc = part.doc;
        chartId = doc.id;
        tx.insert(charts)
          .values({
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
            gauge: doc.gauge ?? null,
            pattern: doc.pattern ?? null,
            version: 1,
            createdAt: now,
            updatedAt: now,
          })
          .run();
        tx.insert(chartVersions)
          .values({
            chartId: doc.id,
            version: 1,
            note: (part.note ?? input.note ?? 'Imported part').slice(0, 200),
            snapshot: { ...doc, version: 1 },
            createdAt: now,
          })
          .run();
      }
      tx.insert(projectParts)
        .values({
          chartId: chartId!,
          projectId: id,
          label: part.label,
          sortOrder: index,
          x: part.placement.x,
          y: part.placement.y,
          width: part.placement.width,
          height: part.placement.height,
          createdAt: now,
        })
        .run();
    });
    garmentRows.forEach((garmentRow, index) => {
      tx.insert(projectGarments)
        .values({
          garmentId: garmentRow.id,
          projectId: id,
          sortOrder: index,
          createdAt: now,
        })
        .run();
    });
  });
  return getProject(db, id, ownerId);
}

export function getProject(db: AppDb, id: string, ownerId?: string): ProjectView {
  return buildProjectView(db, requireProjectRow(db, id, ownerId));
}

export function getProjectDoc(db: AppDb, id: string, ownerId?: string): { project: ProjectView; doc: ProjectDoc } {
  const row = requireProjectRow(db, id, ownerId);
  const view = buildProjectView(db, row);
  return { project: view, doc: buildProjectDoc(row, view.parts) };
}

export function listProjects(db: AppDb, ownerId?: string): Array<{
  id: string;
  title: string;
  craft: CraftId;
  sourceWidth: number | null;
  sourceHeight: number | null;
  gauge: GaugeSpec | null;
  version: number;
  partCount: number;
  garmentCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ReturnType<typeof projectStats>['parts'];
  garments: ProjectGarmentView[];
  createdAt: string;
  updatedAt: string;
}> {
  const ownerWhere = ownerId === undefined ? undefined : eq(projects.ownerId, ownerId);
  const where = ownerWhere ? and(ownerWhere, isNull(projects.deletedAt)) : isNull(projects.deletedAt);
  return db.select().from(projects).where(where)
    .orderBy(desc(projects.updatedAt))
    .all()
    .map((row) => {
      const view = buildProjectView(db, row);
      const doc = buildProjectDoc(row, view.parts);
      const stats = projectStats(doc);
      return {
        id: view.id,
        title: view.title,
        craft: view.craft,
        sourceWidth: view.sourceWidth,
        sourceHeight: view.sourceHeight,
        gauge: view.gauge,
        version: view.version,
        partCount: view.partCount,
        garmentCount: view.garmentCount,
        totalStitches: view.totalStitches,
        colorsUsed: view.colorsUsed,
        parts: stats.parts,
        garments: view.garments,
        createdAt: view.createdAt,
        updatedAt: view.updatedAt,
      };
    });
}

export function patchProject(
  db: AppDb,
  id: string,
  patch: { title?: string; gauge?: unknown },
  ownerId?: string,
  meta?: MutationMeta,
): ProjectView {
  const row = requireProjectRow(db, id, ownerId);
  assertProjectVersion(row, meta?.expectedVersion);
  const nextTitle = patch.title === undefined ? row.title : String(patch.title).trim().slice(0, 120);
  if (!nextTitle) throw new ChartError('Title cannot be empty.');
  const nextGauge = 'gauge' in patch ? normalizeGauge(patch.gauge) : (row.gauge ?? null);
  const now = new Date().toISOString();
  const res = db.update(projects)
    .set({ title: nextTitle, gauge: nextGauge, version: row.version + 1, updatedAt: now })
    .where(and(eq(projects.id, id), eq(projects.version, meta!.expectedVersion!)))
    .returning().all();
  if (res.length === 0) assertProjectVersion(requireProjectRow(db, id, ownerId, true), meta?.expectedVersion);
  return getProject(db, id, ownerId);
}

export function deleteProject(
  db: AppDb,
  id: string,
  opts: { keepCharts?: boolean } = {},
  ownerId?: string,
  meta?: MutationMeta,
): { ok: true; id: string; deletedCharts: string[] } {
  const row = requireProjectRow(db, id, ownerId);
  assertProjectVersion(row, meta?.expectedVersion);
  const partRows = getPartRows(db, id);
  const chartIds = partRows.map((p) => p.chart.id);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    const res = tx.update(projects)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(projects.id, id), eq(projects.version, meta!.expectedVersion!)))
      .returning().all();
    if (res.length === 0) assertProjectVersion(requireProjectRow(db, id, ownerId, true), meta?.expectedVersion);
    if (opts.keepCharts) {
      tx.delete(projectParts).where(eq(projectParts.projectId, id)).run();
    } else {
      for (const chartId of chartIds) {
        tx.update(charts).set({ deletedAt: now, updatedAt: now }).where(eq(charts.id, chartId)).run();
      }
    }
    // Garments are standalone first-class records: deleting a project detaches them instead of trashing them.
    tx.delete(projectGarments).where(eq(projectGarments.projectId, id)).run();
  });
  return { ok: true, id: row.id, deletedCharts: opts.keepCharts ? [] : chartIds };
}

export function listTrashProjects(db: AppDb, ownerId?: string) {
  const ownerWhere = ownerId === undefined ? undefined : eq(projects.ownerId, ownerId);
  const where = ownerWhere ? and(ownerWhere, isNotNull(projects.deletedAt)) : isNotNull(projects.deletedAt);
  return db
    .select()
    .from(projects)
    .where(where)
    .orderBy(desc(projects.deletedAt))
    .all()
    .map((row) => {
      const parts = getPartRows(db, row.id, true);
      return {
        id: row.id,
        title: row.title,
        craft: row.craft as CraftId,
        version: row.version,
        partCount: parts.length,
        chartIds: parts.map((p) => p.chart.id),
        deletedAt: row.deletedAt,
        updatedAt: row.updatedAt,
      };
    });
}

export function restoreDeletedProject(db: AppDb, id: string, ownerId?: string): ProjectView {
  const row = requireProjectRow(db, id, ownerId, true);
  if (!row.deletedAt) throw new ChartError(`Project "${id}" is not in the trash.`);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(projects).set({ deletedAt: null, version: row.version + 1, updatedAt: now }).where(eq(projects.id, id)).run();
    const parts = tx.select().from(projectParts).where(eq(projectParts.projectId, id)).all();
    for (const part of parts) {
      tx.update(charts).set({ deletedAt: null, updatedAt: now }).where(eq(charts.id, part.chartId)).run();
    }
  });
  return getProject(db, id, ownerId);
}

export function purgeDeletedProject(db: AppDb, id: string, ownerId?: string): { ok: true; id: string } {
  const row = requireProjectRow(db, id, ownerId, true);
  if (!row.deletedAt) throw new ChartError(`Project "${id}" must be moved to trash before it can be permanently deleted.`);
  const partRows = getPartRows(db, id, true);
  const chartIds = partRows.map((p) => p.chart.id);
  db.transaction((tx) => {
    for (const chartId of chartIds) tx.delete(charts).where(eq(charts.id, chartId)).run();
    tx.delete(projects).where(eq(projects.id, id)).run();
  });
  return { ok: true, id };
}

export function addProjectPart(
  db: AppDb,
  projectId: string,
  input: ProjectPartInput,
  ownerId?: string,
  meta?: MutationMeta,
): ProjectView {
  const project = requireProjectRow(db, projectId, ownerId);
  assertProjectVersion(project, meta?.expectedVersion);
  const existing = getPartRows(db, projectId);
  const bottom = existing.reduce((max, p) => Math.max(max, p.part.y + p.part.height), 0);
  const prepared = prepareParts(
    db,
    [input],
    project.title,
    project.craft as CraftId,
    existing.length,
    bottom,
    ownerId,
  )[0]!;
  const now = new Date().toISOString();
  db.transaction((tx) => {
    let chartId = prepared.chartId;
    if (!chartId && prepared.doc) {
      const doc = prepared.doc;
      chartId = doc.id;
      tx.insert(charts)
        .values({
          id: doc.id,
          ownerId: project.ownerId ?? null,
          title: doc.title,
          craft: doc.craft,
          width: doc.width,
          height: doc.height,
          palette: doc.palette,
          cells: doc.cells,
          layers: doc.layers ?? null,
          layerGroups: doc.layerGroups ?? null,
          activeLayerId: doc.activeLayerId ?? null,
          gauge: doc.gauge ?? null,
          pattern: doc.pattern ?? null,
          version: 1,
          createdAt: now,
          updatedAt: now,
        })
        .run();
      tx.insert(chartVersions)
        .values({ chartId: doc.id, version: 1, note: 'Imported part', snapshot: { ...doc, version: 1 }, createdAt: now })
        .run();
    }
    tx.insert(projectParts)
      .values({
        chartId: chartId!,
        projectId,
        label: prepared.label,
        sortOrder: existing.length,
        x: prepared.placement.x,
        y: prepared.placement.y,
        width: prepared.placement.width,
        height: prepared.placement.height,
        createdAt: now,
      })
      .run();
    const res = tx.update(projects)
      .set({ version: project.version + 1, updatedAt: now })
      .where(and(eq(projects.id, projectId), eq(projects.version, meta!.expectedVersion!)))
      .returning().all();
    if (res.length === 0) assertProjectVersion(requireProjectRow(db, projectId, ownerId, true), meta?.expectedVersion);
  });
  return getProject(db, projectId, ownerId);
}

export function patchProjectPart(
  db: AppDb,
  projectId: string,
  chartId: string,
  patch: { label?: string; placement?: PlacementInput },
  ownerId?: string,
  meta?: MutationMeta,
): ProjectView {
  const project = requireProjectRow(db, projectId, ownerId);
  assertProjectVersion(project, meta?.expectedVersion);
  const existing = getPartRows(db, projectId).find((p) => p.part.chartId === chartId);
  if (!existing) throw new NotFoundError(`Part "${chartId}" was not found in project "${projectId}".`);
  const part = existing.part;
  let label = part.label;
  if (patch.label !== undefined) {
    label = String(patch.label).trim().slice(0, 60);
    if (!label) throw new ChartError('Part label cannot be empty.');
  }
  let placement: Placement = { x: part.x, y: part.y, width: part.width, height: part.height };
  if (patch.placement !== undefined) {
    if (!patch.placement || typeof patch.placement !== 'object') {
      throw new ChartError('placement must be an object with optional x, y, width, height.');
    }
    const p = patch.placement;
    const next = { ...placement };
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      const value = p[key];
      if (value === undefined) continue;
      const n = Number(value);
      if (!Number.isFinite(n)) throw new ChartError(`placement.${key} must be a number.`);
      if ((key === 'width' || key === 'height') && n < 1) throw new ChartError(`placement.${key} must be ≥ 1.`);
      if ((key === 'width' || key === 'height') && n > 100000) throw new ChartError(`placement.${key} is too large (max 100000).`);
      next[key] = Math.round(n);
    }
    placement = next;
  }
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(projectParts)
      .set({ label, x: placement.x, y: placement.y, width: placement.width, height: placement.height })
      .where(eq(projectParts.chartId, chartId))
      .run();
    const res = tx.update(projects)
      .set({ version: project.version + 1, updatedAt: now })
      .where(and(eq(projects.id, projectId), eq(projects.version, meta!.expectedVersion!)))
      .returning().all();
    if (res.length === 0) assertProjectVersion(requireProjectRow(db, projectId, ownerId, true), meta?.expectedVersion);
  });
  return getProject(db, projectId, ownerId);
}

export function removeProjectPart(
  db: AppDb,
  projectId: string,
  chartId: string,
  opts: { deleteChart?: boolean } = {},
  ownerId?: string,
  meta?: MutationMeta,
): ProjectView {
  const project = requireProjectRow(db, projectId, ownerId);
  assertProjectVersion(project, meta?.expectedVersion);
  const existing = getPartRows(db, projectId).find((p) => p.part.chartId === chartId);
  if (!existing) throw new NotFoundError(`Part "${chartId}" was not found in project "${projectId}".`);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.delete(projectParts).where(eq(projectParts.chartId, chartId)).run();
    if (opts.deleteChart) tx.update(charts).set({ deletedAt: now, updatedAt: now }).where(eq(charts.id, chartId)).run();
    const res = tx.update(projects)
      .set({ version: project.version + 1, updatedAt: now })
      .where(and(eq(projects.id, projectId), eq(projects.version, meta!.expectedVersion!)))
      .returning().all();
    if (res.length === 0) assertProjectVersion(requireProjectRow(db, projectId, ownerId, true), meta?.expectedVersion);
  });
  return getProject(db, projectId, ownerId);
}

export function addProjectGarment(
  db: AppDb,
  projectId: string,
  garmentId: string,
  ownerId?: string,
  meta?: MutationMeta,
): ProjectView {
  const project = requireProjectRow(db, projectId, ownerId);
  assertProjectVersion(project, meta?.expectedVersion);
  const garment = ensureGarmentAttachable(db, garmentId, ownerId);
  const existingLinks = getProjectGarmentRows(db, projectId);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.insert(projectGarments)
      .values({
        garmentId: garment.id,
        projectId,
        sortOrder: existingLinks.length,
        createdAt: now,
      })
      .run();
    const res = tx.update(projects)
      .set({ version: project.version + 1, updatedAt: now })
      .where(and(eq(projects.id, projectId), eq(projects.version, meta!.expectedVersion!)))
      .returning().all();
    if (res.length === 0) assertProjectVersion(requireProjectRow(db, projectId, ownerId, true), meta?.expectedVersion);
  });
  return getProject(db, projectId, ownerId);
}

export function removeProjectGarment(
  db: AppDb,
  projectId: string,
  garmentId: string,
  ownerId?: string,
  meta?: MutationMeta,
): ProjectView {
  const project = requireProjectRow(db, projectId, ownerId);
  assertProjectVersion(project, meta?.expectedVersion);
  const existing = db
    .select()
    .from(projectGarments)
    .where(and(eq(projectGarments.projectId, projectId), eq(projectGarments.garmentId, garmentId)))
    .get();
  if (!existing) throw new NotFoundError(`Garment "${garmentId}" is not attached to project "${projectId}".`);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.delete(projectGarments)
      .where(and(eq(projectGarments.projectId, projectId), eq(projectGarments.garmentId, garmentId)))
      .run();
    const res = tx.update(projects)
      .set({ version: project.version + 1, updatedAt: now })
      .where(and(eq(projects.id, projectId), eq(projects.version, meta!.expectedVersion!)))
      .returning().all();
    if (res.length === 0) assertProjectVersion(requireProjectRow(db, projectId, ownerId, true), meta?.expectedVersion);
  });
  return getProject(db, projectId, ownerId);
}

export interface ProjectOpResult {
  project: ProjectView;
  applied: Array<{ chartId: string; label: string; applied: number; version: number }>;
  totalApplied: number;
}

/**
 * Apply a batch of ops across one or more parts atomically. Each op is a normal chart op
 * plus a `part` selector (chart id or part label). All ops are validated before anything is
 * written; if any op fails, no part changes and no versions are created.
 */
export function applyProjectOps(
  db: AppDb,
  projectId: string,
  rawOps: unknown[],
  note?: string,
  ownerId?: string,
  meta?: MutationMeta,
): ProjectOpResult {
  const project = requireProjectRow(db, projectId, ownerId);
  assertProjectVersion(project, meta?.expectedVersion);
  if (!Array.isArray(rawOps) || rawOps.length === 0) {
    throw new ChartError('"ops" must be a non-empty array of chart ops, each with a "part" selector (chart id or part label).');
  }
  const partRows = getPartRows(db, projectId);
  if (partRows.length === 0) throw new ChartError('Project has no parts to edit.');
  const resolvePart = (selector: unknown): (typeof partRows)[number] | undefined => {
    if (typeof selector !== 'string' || !selector.trim()) return undefined;
    const s = selector.trim();
    return (
      partRows.find((p) => p.part.chartId === s) ??
      partRows.find((p) => p.part.label.toLowerCase() === s.toLowerCase())
    );
  };

  type Group = { row: (typeof partRows)[number]; ops: ChartOp[] };
  const groups = new Map<string, Group>();
  for (let i = 0; i < rawOps.length; i++) {
    const raw = rawOps[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ChartError(`ops[${i}] must be an object with a "part" selector and a chart op type.`);
    }
    const obj = raw as Record<string, unknown>;
    let target: (typeof partRows)[number] | undefined;
    if (obj.part !== undefined) {
      target = resolvePart(obj.part);
      if (!target) {
        throw new ChartError(
          `ops[${i}]: unknown part "${String(obj.part)}". Available parts: ${partRows
            .map((p) => `${p.part.label} (${p.part.chartId})`)
            .join(', ')}.`,
        );
      }
    } else if (partRows.length === 1) {
      target = partRows[0]!;
    } else {
      throw new ChartError(`ops[${i}]: specify "part" (chart id or label) — project has ${partRows.length} parts.`);
    }
    const { part: _selector, ...chartOp } = obj;
    let group = groups.get(target.part.chartId);
    if (!group) {
      group = { row: target, ops: [] };
      groups.set(target.part.chartId, group);
    }
    group.ops.push(chartOp as ChartOp);
  }

  // Validate + compute every part's next state in memory before writing.
  const now = new Date().toISOString();
  const updates: Array<{
    chartId: string;
    label: string;
    row: ChartRow;
    next: ChartDoc;
    version: number;
    applied: number;
  }> = [];
  for (const group of groups.values()) {
    const row = group.row.chart;
    const next = applyOps(toChartDoc(row), group.ops);
    updates.push({
      chartId: row.id,
      label: group.row.part.label,
      row,
      next,
      version: row.version + 1,
      applied: group.ops.length,
    });
  }

  db.transaction((tx) => {
    for (const u of updates) {
      const snapshot: ChartDoc = { ...u.next, id: u.row.id, title: u.row.title, version: u.version };
      tx.update(charts)
        .set({
          width: u.next.width,
          height: u.next.height,
          palette: u.next.palette,
          cells: u.next.cells,
          layers: u.next.layers ?? null,
          layerGroups: u.next.layerGroups ?? null,
          activeLayerId: u.next.activeLayerId ?? null,
          version: u.version,
          updatedAt: now,
        })
        .where(eq(charts.id, u.chartId))
        .run();
      tx.insert(chartVersions)
        .values({
          chartId: u.chartId,
          version: u.version,
          note: note?.slice(0, 200) || 'Project edit',
          snapshot,
          createdAt: now,
        })
        .run();
    }
    const res = tx.update(projects)
      .set({ version: project.version + 1, updatedAt: now })
      .where(and(eq(projects.id, projectId), eq(projects.version, meta!.expectedVersion!)))
      .returning().all();
    if (res.length === 0) assertProjectVersion(requireProjectRow(db, projectId, ownerId, true), meta?.expectedVersion);
  });

  return {
    project: getProject(db, projectId, ownerId),
    applied: updates.map((u) => ({ chartId: u.chartId, label: u.label, applied: u.applied, version: u.version })),
    totalApplied: rawOps.length,
  };
}

export interface ProjectInstructions {
  project: {
    id: string;
    title: string;
    craft: CraftId;
    totalStitches: number;
    colorsUsed: number;
    partCount: number;
    garmentCount: number;
    gauge: GaugeSpec | null;
  };
  parts: Array<{
    chartId: string;
    label: string;
    placement: Placement;
    instructions: Instructions;
  }>;
  garments: ProjectGarmentView[];
}

export function getProjectInstructions(db: AppDb, id: string, ownerId?: string): ProjectInstructions {
  const view = getProject(db, id, ownerId);
  return {
    project: {
      id: view.id,
      title: view.title,
      craft: view.craft,
      totalStitches: view.totalStitches,
      colorsUsed: view.colorsUsed,
      partCount: view.partCount,
      garmentCount: view.garmentCount,
      gauge: view.gauge,
    },
    parts: view.parts.map((p) => ({
      chartId: p.chartId,
      label: p.label,
      placement: p.placement,
      instructions: generateInstructions({ ...p.chart, gauge: p.gauge ?? p.chart.gauge ?? null }),
    })),
    garments: view.garments,
  };
}

function demoteMarkdown(md: string): string {
  return md
    .split('\n')
    .map((line) => {
      if (/^##\s/.test(line)) return `#${line}`;
      if (/^#\s/.test(line)) return `#${line}`;
      return line;
    })
    .join('\n');
}

function fmtCm(n: number): string {
  return String(Math.round(n * 100) / 100);
}

export function projectInstructionsToMarkdown(data: ProjectInstructions): string {
  const out: string[] = [];
  out.push(`# ${escapeMarkdown(data.project.title)}`);
  out.push('');
  out.push(`**Parts:** ${data.project.partCount}  `);
  out.push(`**Garments:** ${data.project.garmentCount}  `);
  out.push(`**Stitches / pieces:** ${data.project.totalStitches}  `);
  out.push(`**Colors used:** ${data.project.colorsUsed}`);
  if (data.project.gauge) {
    const m = gaugeMetrics(data.project.gauge);
    out.push(
      `**Swatch gauge:** ${escapeMarkdown(describeGauge(data.project.gauge))}${data.project.gauge.yarn ? ` · yarn: ${escapeMarkdown(data.project.gauge.yarn)}` : ''} — ${fmtCm(m.stitchesPerCm)} stitches/cm · ${fmtCm(m.rowsPerCm)} rows/cm`,
    );
  }
  out.push('');
  out.push('## Parts');
  for (const part of data.parts) {
    const size = part.instructions.finishedSize
      ? `, ${fmtCm(part.instructions.finishedSize.widthCm)} × ${fmtCm(part.instructions.finishedSize.heightCm)} cm`
      : '';
    out.push(
      `- **${escapeMarkdown(part.label)}** (\`${escapeMarkdown(part.chartId).replace(/`/g, "'")}\`) — ${part.instructions.width} × ${part.instructions.height}, ${part.instructions.totalStitches} stitches${size}`,
    );
  }
  if (data.garments.length > 0) {
    out.push('');
    out.push('## Garments');
    for (const garment of data.garments) {
      out.push(
        `- **${escapeMarkdown(garment.title)}** (\`${escapeMarkdown(garment.id).replace(/`/g, "'")}\`) — ${garment.garment}, ${fmtCm(garment.widthCm)} × ${fmtCm(garment.heightCm)} cm, ${garment.motifCount} motif(s)`,
      );
    }
  }
  for (const part of data.parts) {
    out.push('');
    out.push('---');
    out.push('');
    out.push(`## Part: ${escapeMarkdown(part.label)}`);
    out.push('');
    out.push(demoteMarkdown(instructionsToMarkdown(part.instructions)));
  }
  return out.join('\n');
}

export function projectInstructionsToText(data: ProjectInstructions): string {
  const out: string[] = [];
  out.push(`${data.project.title} — ${data.project.partCount} parts — ${data.project.garmentCount} garments — ${data.project.totalStitches} stitches total`);
  if (data.garments.length > 0) {
    out.push(`Garments: ${data.garments.map((g) => `${g.title} (${g.garment}, ${g.id})`).join('; ')}`);
  }
  if (data.project.gauge) {
    out.push(`Swatch gauge: ${describeGauge(data.project.gauge)}${data.project.gauge.yarn ? ` (${data.project.gauge.yarn})` : ''}`);
  }
  for (const part of data.parts) {
    out.push('');
    out.push('========================================');
    out.push(`Part: ${part.label} (${part.chartId})`);
    out.push('========================================');
    out.push('');
    out.push(instructionsToText(part.instructions));
  }
  return out.join('\n');
}
