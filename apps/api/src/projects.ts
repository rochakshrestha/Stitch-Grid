import { randomBytes } from 'node:crypto';
import { and, asc, desc, eq } from 'drizzle-orm';
import {
  ChartError,
  computeStats,
  finishedSizeForGrid,
  generateInstructions,
  instructionsToMarkdown,
  instructionsToText,
  normalizeGauge,
  type ChartOp,
  type ChartRecord,
  type GaugeSpec,
  type Instructions,
  type PaletteInputColor,
  type ProjectDoc,
} from '@stitchgrid/core';
import * as charts from './charts.ts';
import type { AppDb } from './db/client.ts';
import { charts as chartsTable, projectParts, projects, type ProjectPartRow, type ProjectRow } from './db/schema.ts';

export interface ProjectPartPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProjectPartInput {
  label?: string;
  placement?: Partial<ProjectPartPlacement>;
  chartId?: string;
  chart?: {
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
  };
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
  note?: string;
}

export interface CreateProjectRequest {
  title?: string;
  craft?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  gauge?: unknown;
  note?: string;
  parts: ProjectPartInput[];
}

export interface ProjectPartView {
  chartId: string;
  label: string;
  order: number;
  placement: ProjectPartPlacement;
  cellWidth: number;
  cellHeight: number;
  stitches: number;
  colorsUsed: number;
  gauge: GaugeSpec | null;
  finishedSize: ReturnType<typeof finishedSizeForGrid>;
  chart: ChartRecord;
}

export interface ProjectView {
  id: string;
  title: string;
  craft: string;
  sourceWidth: number | null;
  sourceHeight: number | null;
  gauge: GaugeSpec | null;
  version: number;
  partCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ProjectPartView[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectInstructions {
  projectId: string;
  title: string;
  craft: string;
  totalStitches: number;
  colorsUsed: number;
  parts: Array<{ chartId: string; label: string; instructions: Instructions }>;
}

function genId(): string {
  return `prj-${randomBytes(5).toString('hex')}`;
}

function requireProjectRow(db: AppDb, id: string, ownerId?: string): ProjectRow {
  const where = ownerId === undefined ? eq(projects.id, id) : and(eq(projects.id, id), eq(projects.ownerId, ownerId));
  const row = db.select().from(projects).where(where).get();
  if (!row) throw new charts.NotFoundError(`Project "${id}" not found.`);
  return row;
}

function partRowsOf(db: AppDb, projectId: string): ProjectPartRow[] {
  return db.select().from(projectParts).where(eq(projectParts.projectId, projectId)).orderBy(asc(projectParts.sortOrder)).all();
}

function buildProjectView(db: AppDb, row: ProjectRow, ownerId?: string): ProjectView {
  const partsRows = partRowsOf(db, row.id);
  const colorSet = new Set<string>();
  let totalStitches = 0;

  const parts: ProjectPartView[] = partsRows.map((pr, i) => {
    const ch = charts.getChart(db, pr.chartId, ownerId);
    const stats = computeStats(ch);
    totalStitches += stats.totalStitches;
    for (const p of stats.palette) if (p.count > 0) colorSet.add(p.hex);
    const gauge = ch.gauge ?? row.gauge ?? null;
    return {
      chartId: pr.chartId,
      label: pr.label,
      order: i,
      placement: { x: pr.x, y: pr.y, width: pr.width, height: pr.height },
      cellWidth: pr.width / Math.max(1, ch.width),
      cellHeight: pr.height / Math.max(1, ch.height),
      stitches: stats.totalStitches,
      colorsUsed: stats.colorsUsed,
      gauge,
      finishedSize: finishedSizeForGrid(ch.width, ch.height, gauge),
      chart: ch,
    };
  });

  return {
    id: row.id,
    title: row.title,
    craft: row.craft,
    sourceWidth: row.sourceWidth ?? null,
    sourceHeight: row.sourceHeight ?? null,
    gauge: row.gauge ?? null,
    version: row.version,
    partCount: parts.length,
    totalStitches,
    colorsUsed: colorSet.size,
    parts,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listProjects(db: AppDb, ownerId?: string) {
  const q = db.select().from(projects);
  const rows = (ownerId === undefined ? q : q.where(eq(projects.ownerId, ownerId))).orderBy(desc(projects.updatedAt)).all();
  return rows.map((row) => {
    const v = buildProjectView(db, row, ownerId);
    return {
      id: v.id,
      title: v.title,
      craft: v.craft,
      sourceWidth: v.sourceWidth,
      sourceHeight: v.sourceHeight,
      gauge: v.gauge,
      version: v.version,
      partCount: v.partCount,
      totalStitches: v.totalStitches,
      colorsUsed: v.colorsUsed,
      parts: v.parts.map((p) => ({
        chartId: p.chartId,
        label: p.label,
        width: p.chart.width,
        height: p.chart.height,
        stitches: p.stitches,
        colorsUsed: p.colorsUsed,
        x: p.placement.x,
        y: p.placement.y,
        boxWidth: p.placement.width,
        boxHeight: p.placement.height,
        cellWidth: p.cellWidth,
        cellHeight: p.cellHeight,
        gauge: p.gauge,
        finishedSize: p.finishedSize,
      })),
      createdAt: v.createdAt,
      updatedAt: v.updatedAt,
    };
  });
}

export function getProject(db: AppDb, id: string, ownerId?: string): ProjectView {
  return buildProjectView(db, requireProjectRow(db, id, ownerId), ownerId);
}

export function getProjectDoc(db: AppDb, id: string, ownerId?: string): { doc: ProjectDoc; view: ProjectView } {
  const view = getProject(db, id, ownerId);
  return {
    view,
    doc: {
      id: view.id,
      title: view.title,
      craft: view.craft,
      sourceWidth: view.sourceWidth,
      sourceHeight: view.sourceHeight,
      parts: view.parts.map((p) => ({
        chartId: p.chartId,
        label: p.label,
        x: p.placement.x,
        y: p.placement.y,
        width: p.placement.width,
        height: p.placement.height,
        chart: p.chart,
      })),
    },
  };
}

function attachPartRecord(
  db: AppDb,
  projectId: string,
  defaultCraft: string,
  part: ProjectPartInput,
  index: number,
  defaultY: number,
  ownerId?: string,
) {
  let chartRec: ChartRecord;
  if (part.chartId) {
    const existingLink = db.select().from(projectParts).where(eq(projectParts.chartId, part.chartId)).get();
    if (existingLink) throw new ChartError(`Chart "${part.chartId}" already belongs to another project.`);
    chartRec = charts.getChart(db, part.chartId, ownerId);
  } else {
    const src = part.chart ?? part;
    chartRec = charts.createChart(
      db,
      {
        title: src.title ?? part.label ?? `Part ${index + 1}`,
        craft: src.craft ?? defaultCraft,
        width: src.width,
        height: src.height,
        palette: src.palette,
        cells: src.cells,
        rows: src.rows,
        symbolRows: src.symbolRows,
        mapping: src.mapping,
        gauge: src.gauge,
        note: part.note ?? 'Created as project part',
      },
      ownerId,
    );
  }
  const width = Math.max(1, Math.round(part.placement?.width ?? chartRec.width * 10));
  const height = Math.max(1, Math.round(part.placement?.height ?? chartRec.height * 10));
  const x = Math.round(part.placement?.x ?? 0);
  const y = Math.round(part.placement?.y ?? defaultY);
  const label = (part.label?.trim() || chartRec.title || `Part ${index + 1}`).slice(0, 80);
  db.insert(projectParts)
    .values({
      chartId: chartRec.id,
      projectId,
      label,
      sortOrder: index,
      x,
      y,
      width,
      height,
      createdAt: new Date().toISOString(),
    })
    .run();
  return y + height;
}

export function createProject(db: AppDb, input: CreateProjectRequest, ownerId?: string): ProjectView {
  if (!Array.isArray(input.parts) || input.parts.length === 0) {
    throw new ChartError('A project needs at least one part.');
  }
  const id = genId();
  const title = (input.title?.trim() || 'Untitled project').slice(0, 120);
  const craft = input.craft ?? 'pixel';
  const gauge = normalizeGauge(input.gauge);
  const now = new Date().toISOString();

  db.transaction((tx) => {
    tx.insert(projects)
      .values({
        id,
        ownerId: ownerId ?? null,
        title,
        craft,
        sourceWidth: input.sourceWidth ?? null,
        sourceHeight: input.sourceHeight ?? null,
        gauge,
        version: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    let y = 0;
    input.parts.forEach((p, idx) => {
      y = attachPartRecord(tx as unknown as AppDb, id, craft, p, idx, y, ownerId);
    });
  });

  return getProject(db, id, ownerId);
}

export function patchProject(
  db: AppDb,
  id: string,
  patch: { title?: string; gauge?: unknown },
  ownerId?: string,
): ProjectView {
  const row = requireProjectRow(db, id, ownerId);
  const nextTitle = patch.title === undefined ? row.title : String(patch.title).trim().slice(0, 120);
  if (!nextTitle) throw new ChartError('Project title cannot be empty.');
  const nextGauge = 'gauge' in patch ? normalizeGauge(patch.gauge) : (row.gauge ?? null);
  db.update(projects)
    .set({ title: nextTitle, gauge: nextGauge, updatedAt: new Date().toISOString() })
    .where(eq(projects.id, id))
    .run();
  return getProject(db, id, ownerId);
}

export function deleteProject(db: AppDb, id: string, opts: { keepCharts?: boolean } = {}, ownerId?: string) {
  requireProjectRow(db, id, ownerId);
  const links = partRowsOf(db, id);
  const deletedCharts: string[] = [];
  db.transaction((tx) => {
    tx.delete(projects).where(eq(projects.id, id)).run();
    if (!opts.keepCharts) {
      for (const link of links) {
        tx.delete(chartsTable).where(eq(chartsTable.id, link.chartId)).run();
        deletedCharts.push(link.chartId);
      }
    }
  });
  return { ok: true as const, id, deletedCharts };
}

export function addProjectPart(db: AppDb, projectId: string, part: ProjectPartInput, ownerId?: string): ProjectView {
  const row = requireProjectRow(db, projectId, ownerId);
  const existing = partRowsOf(db, projectId);
  const maxY = existing.reduce((m, p) => Math.max(m, p.y + p.height), 0);
  attachPartRecord(db, projectId, row.craft, part, existing.length, maxY, ownerId);
  db.update(projects).set({ version: row.version + 1, updatedAt: new Date().toISOString() }).where(eq(projects.id, projectId)).run();
  return getProject(db, projectId, ownerId);
}

export function patchProjectPart(
  db: AppDb,
  projectId: string,
  chartId: string,
  patch: { label?: string; placement?: Partial<ProjectPartPlacement> },
  ownerId?: string,
): ProjectView {
  const row = requireProjectRow(db, projectId, ownerId);
  const part = db
    .select()
    .from(projectParts)
    .where(and(eq(projectParts.projectId, projectId), eq(projectParts.chartId, chartId)))
    .get();
  if (!part) throw new charts.NotFoundError(`Part "${chartId}" not found in project "${projectId}".`);
  const nextLabel = patch.label !== undefined ? String(patch.label).trim().slice(0, 80) || part.label : part.label;
  const pl = patch.placement ?? {};
  db.update(projectParts)
    .set({
      label: nextLabel,
      x: pl.x !== undefined ? Math.round(pl.x) : part.x,
      y: pl.y !== undefined ? Math.round(pl.y) : part.y,
      width: pl.width !== undefined ? Math.max(1, Math.round(pl.width)) : part.width,
      height: pl.height !== undefined ? Math.max(1, Math.round(pl.height)) : part.height,
    })
    .where(eq(projectParts.chartId, chartId))
    .run();
  db.update(projects).set({ version: row.version + 1, updatedAt: new Date().toISOString() }).where(eq(projects.id, projectId)).run();
  return getProject(db, projectId, ownerId);
}

export function removeProjectPart(
  db: AppDb,
  projectId: string,
  chartId: string,
  opts: { deleteChart?: boolean } = {},
  ownerId?: string,
): ProjectView {
  const row = requireProjectRow(db, projectId, ownerId);
  db.delete(projectParts).where(and(eq(projectParts.projectId, projectId), eq(projectParts.chartId, chartId))).run();
  if (opts.deleteChart) {
    db.delete(chartsTable).where(eq(chartsTable.id, chartId)).run();
  }
  db.update(projects).set({ version: row.version + 1, updatedAt: new Date().toISOString() }).where(eq(projects.id, projectId)).run();
  return getProject(db, projectId, ownerId);
}

export function applyProjectOps(db: AppDb, projectId: string, rawOps: unknown[], note?: string, ownerId?: string) {
  const row = requireProjectRow(db, projectId, ownerId);
  const parts = partRowsOf(db, projectId);
  if (parts.length === 0) throw new ChartError('Project has no parts.');
  if (!Array.isArray(rawOps) || rawOps.length === 0) throw new ChartError('ops must be a non-empty array.');

  const grouped = new Map<string, { part: ProjectPartRow; ops: ChartOp[] }>();
  for (const raw of rawOps) {
    if (!raw || typeof raw !== 'object') throw new ChartError('Each op must be an object.');
    const obj = { ...(raw as Record<string, unknown>) };
    const selector = obj.part;
    delete obj.part;
    let target: ProjectPartRow | undefined;
    if (selector === undefined || selector === null || selector === '') {
      if (parts.length === 1) target = parts[0];
      else throw new ChartError('Each op must specify "part" (chart id or label) on multi-part projects.');
    } else {
      const s = String(selector).toLowerCase();
      target = parts.find((p) => p.chartId.toLowerCase() === s || p.label.toLowerCase() === s);
    }
    if (!target) throw new ChartError(`Unknown project part "${String(selector)}".`);
    const entry = grouped.get(target.chartId) ?? { part: target, ops: [] };
    entry.ops.push(obj as unknown as ChartOp);
    grouped.set(target.chartId, entry);
  }

  const applied: Array<{ chartId: string; label: string; applied: number; version: number }> = [];
  let totalApplied = 0;
  for (const { part, ops } of grouped.values()) {
    const res = charts.applyChartOps(db, part.chartId, ops, note, ownerId);
    applied.push({ chartId: part.chartId, label: part.label, applied: res.applied, version: res.chart.version });
    totalApplied += res.applied;
  }
  db.update(projects).set({ version: row.version + 1, updatedAt: new Date().toISOString() }).where(eq(projects.id, projectId)).run();
  return { project: getProject(db, projectId, ownerId), applied, totalApplied };
}

export function getProjectInstructions(db: AppDb, projectId: string, ownerId?: string): ProjectInstructions {
  const view = getProject(db, projectId, ownerId);
  return {
    projectId: view.id,
    title: view.title,
    craft: view.craft,
    totalStitches: view.totalStitches,
    colorsUsed: view.colorsUsed,
    parts: view.parts.map((p) => ({
      chartId: p.chartId,
      label: p.label,
      instructions: generateInstructions(p.chart),
    })),
  };
}

export function projectInstructionsToMarkdown(data: ProjectInstructions): string {
  const out = [`# ${data.title}`, '', `**Parts:** ${data.parts.length} · **Total stitches:** ${data.totalStitches}`, ''];
  for (const p of data.parts) {
    out.push(`## Part: ${p.label}`, '', instructionsToMarkdown(p.instructions), '');
  }
  return out.join('\n');
}

export function projectInstructionsToText(data: ProjectInstructions): string {
  const out = [`${data.title} (${data.parts.length} parts, ${data.totalStitches} stitches)`, ''];
  for (const p of data.parts) {
    out.push(`=== ${p.label} ===`, instructionsToText(p.instructions), '');
  }
  return out.join('\n');
}
