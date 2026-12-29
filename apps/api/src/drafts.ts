import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  ChartError,
  applyOps,
  diffChartDocs,
  normalizeGauge,
  normalizePattern,
  type ChartDiff,
  type ChartDoc,
  type ChartOp,
  type ChartRecord,
} from '@stitchgrid/core';
import type { AppDb } from './db/client.ts';
import { chartDrafts, chartVersions, type ChartDraftRow } from './db/schema.ts';
import {
  NotFoundError,
  PreconditionRequiredError,
  VersionConflictError,
  getChart,
  replaceChartState,
  type MutationMeta,
} from './charts.ts';

export type DraftStatus = 'open' | 'merged';

export interface DraftSummary {
  id: string;
  chartId: string;
  name: string;
  baseVersion: number;
  version: number;
  status: DraftStatus;
  actor: string | null;
  source: string | null;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  mergedVersion: number | null;
  diffSummary: string | null;
  changedCellsCount: number | null;
}

export interface DraftDetail extends DraftSummary {
  doc: ChartDoc;
  currentChartVersion: number;
  diff: ChartDiff;
  baseDiff: ChartDiff | null;
}

function draftId(): string {
  return `dr_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function sanitizeLabel(value: string | null | undefined, maxLen = 80): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, maxLen);
  return trimmed || null;
}

function requireDraftRow(db: AppDb, id: string, ownerId?: string): ChartDraftRow {
  const where = ownerId === undefined ? eq(chartDrafts.id, id) : and(eq(chartDrafts.id, id), eq(chartDrafts.ownerId, ownerId));
  const row = db.select().from(chartDrafts).where(where).get();
  if (!row) throw new NotFoundError(`Draft "${id}" not found.`);
  return row;
}

function toDocRecord(row: ChartRecord): ChartDoc {
  return {
    id: row.id,
    title: row.title,
    craft: row.craft,
    width: row.width,
    height: row.height,
    palette: row.palette,
    cells: row.cells,
    layers: row.layers,
    activeLayerId: row.activeLayerId,
    version: row.version,
    gauge: row.gauge ?? null,
    pattern: row.pattern ?? null,
  };
}

function summaryFromRow(db: AppDb, row: ChartDraftRow): DraftSummary {
  let diffSummary: string | null = null;
  let changedCellsCount: number | null = null;
  try {
    const current = getChart(db, row.chartId, row.ownerId ?? undefined);
    const diff = diffChartDocs(toDocRecord(current), row.doc);
    diffSummary = diff.summary;
    changedCellsCount = diff.changedCellsCount;
  } catch {
    /* chart may have been purged; still show draft metadata */
  }
  return {
    id: row.id,
    chartId: row.chartId,
    name: row.name,
    baseVersion: row.baseVersion,
    version: row.version,
    status: row.status as DraftStatus,
    actor: row.actor ?? null,
    source: row.source ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    mergedAt: row.mergedAt ?? null,
    mergedVersion: row.mergedVersion ?? null,
    diffSummary,
    changedCellsCount,
  };
}

function detailFromRow(db: AppDb, row: ChartDraftRow): DraftDetail {
  const current = getChart(db, row.chartId, row.ownerId ?? undefined);
  const currentDoc = toDocRecord(current);
  return {
    ...summaryFromRow(db, row),
    doc: row.doc,
    currentChartVersion: current.version,
    diff: diffChartDocs(currentDoc, row.doc),
    baseDiff: row.baseSnapshot ? diffChartDocs(row.baseSnapshot, row.doc) : null,
  };
}

export function createDraft(
  db: AppDb,
  chartId: string,
  input: { name?: string; fromVersion?: number },
  ownerId?: string,
  meta?: MutationMeta,
): DraftDetail {
  const current = getChart(db, chartId, ownerId);
  let baseDoc: ChartDoc = toDocRecord(current);
  let baseVersion = current.version;
  if (input.fromVersion !== undefined) {
    if (!Number.isInteger(input.fromVersion) || input.fromVersion < 1) {
      throw new ChartError('fromVersion must be a positive integer.');
    }
    const snap = db
      .select()
      .from(chartVersions)
      .where(and(eq(chartVersions.chartId, chartId), eq(chartVersions.version, input.fromVersion)))
      .get();
    if (!snap) throw new NotFoundError(`Chart version ${input.fromVersion} not found.`);
    baseDoc = snap.snapshot;
    baseVersion = input.fromVersion;
  }
  const name = sanitizeLabel(input.name, 80) || `Draft from v${baseVersion}`;
  const now = new Date().toISOString();
  const id = draftId();
  const doc: ChartDoc = { ...baseDoc, id: current.id, title: current.title, version: 1 };
  db.insert(chartDrafts)
    .values({
      id,
      chartId,
      ownerId: ownerId ?? null,
      name,
      baseVersion,
      baseSnapshot: baseDoc,
      doc,
      version: 1,
      actor: sanitizeLabel(meta?.actor) ?? null,
      source: sanitizeLabel(meta?.source, 32) ?? null,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      mergedAt: null,
      mergedVersion: null,
    })
    .run();
  return detailFromRow(db, requireDraftRow(db, id, ownerId));
}

export function listDrafts(db: AppDb, chartId: string, ownerId?: string, includeClosed = false): DraftSummary[] {
  // Ensure the chart exists/owned even if there are no drafts yet.
  getChart(db, chartId, ownerId);
  const ownerWhere = ownerId === undefined ? undefined : eq(chartDrafts.ownerId, ownerId);
  const chartWhere = eq(chartDrafts.chartId, chartId);
  const where = ownerWhere ? and(chartWhere, ownerWhere) : chartWhere;
  return db
    .select()
    .from(chartDrafts)
    .where(where)
    .orderBy(desc(chartDrafts.updatedAt))
    .all()
    .filter((row) => includeClosed || row.status === 'open')
    .map((row) => summaryFromRow(db, row));
}

export function getDraft(db: AppDb, id: string, ownerId?: string): DraftDetail {
  return detailFromRow(db, requireDraftRow(db, id, ownerId));
}

export function getDraftDoc(db: AppDb, id: string, ownerId?: string): { row: ChartDraftRow; doc: ChartDoc } {
  const row = requireDraftRow(db, id, ownerId);
  return { row, doc: row.doc };
}

export function getDraftDiff(db: AppDb, id: string, ownerId?: string, against: 'current' | 'base' = 'current'): {
  chartId: string;
  baseVersion: number;
  draftVersion: number;
  currentChartVersion: number;
  against: 'current' | 'base';
  diff: ChartDiff;
} {
  const row = requireDraftRow(db, id, ownerId);
  const current = getChart(db, row.chartId, row.ownerId ?? undefined);
  const diff =
    against === 'base'
      ? diffChartDocs(row.baseSnapshot, row.doc)
      : diffChartDocs(toDocRecord(current), row.doc);
  return {
    chartId: row.chartId,
    baseVersion: row.baseVersion,
    draftVersion: row.version,
    currentChartVersion: current.version,
    against,
    diff,
  };
}

export function applyDraftOps(
  db: AppDb,
  id: string,
  ops: ChartOp[],
  note: string | undefined,
  ownerId?: string,
  meta?: MutationMeta,
): { draft: DraftDetail; applied: number } {
  const row = requireDraftRow(db, id, ownerId);
  if (row.status !== 'open') throw new ChartError(`Draft "${id}" is ${row.status} and cannot be edited.`);
  if (meta?.expectedVersion === undefined) throw new PreconditionRequiredError();
  if (!Number.isInteger(meta.expectedVersion) || meta.expectedVersion < 1) {
    throw new ChartError('expectedVersion / If-Match must be a positive integer.');
  }
  if (meta.expectedVersion !== row.version) {
    const current = getChart(db, row.chartId, row.ownerId ?? undefined);
    throw new VersionConflictError(
      `Draft version conflict: expected v${meta.expectedVersion} but draft "${id}" is at v${row.version}.`,
      {
        expectedVersion: meta.expectedVersion,
        currentVersion: row.version,
        diff: diffChartDocs(toDocRecord(current), row.doc),
        latestMeta: {
          version: row.version,
          updatedAt: row.updatedAt,
          actor: row.actor,
          source: row.source,
          note: note ?? null,
        },
      },
    );
  }
  const next = applyOps(row.doc, ops);
  const version = row.version + 1;
  const now = new Date().toISOString();
  const doc: ChartDoc = { ...next, id: row.chartId, version };
  const res = db
    .update(chartDrafts)
    .set({
      doc,
      version,
      actor: sanitizeLabel(meta.actor) ?? row.actor,
      source: sanitizeLabel(meta.source, 32) ?? row.source,
      updatedAt: now,
    })
    .where(and(eq(chartDrafts.id, id), eq(chartDrafts.version, meta.expectedVersion)))
    .returning()
    .all();
  if (res.length === 0) {
    const latest = requireDraftRow(db, id, ownerId);
    throw new VersionConflictError(
      `Draft version conflict: expected v${meta.expectedVersion} but draft "${id}" is at v${latest.version}.`,
      {
        expectedVersion: meta.expectedVersion,
        currentVersion: latest.version,
        diff: null,
        latestMeta: { version: latest.version, updatedAt: latest.updatedAt, actor: latest.actor, source: latest.source },
      },
    );
  }
  return { draft: detailFromRow(db, requireDraftRow(db, id, ownerId)), applied: ops.length };
}

export function mergeDraft(
  db: AppDb,
  id: string,
  input: { draftVersion: number; chartVersion: number; note?: string },
  ownerId?: string,
  meta?: MutationMeta,
): { chart: ChartRecord; draft: DraftDetail } {
  const row = requireDraftRow(db, id, ownerId);
  if (row.status !== 'open') throw new ChartError(`Draft "${id}" is ${row.status} and cannot be merged.`);
  if (!Number.isInteger(input.draftVersion) || input.draftVersion < 1) {
    throw new ChartError('draftVersion must be a positive integer.');
  }
  if (!Number.isInteger(input.chartVersion) || input.chartVersion < 1) {
    throw new ChartError('chartVersion must be a positive integer.');
  }
  if (input.draftVersion !== row.version) {
    throw new VersionConflictError(
      `Draft version conflict: expected v${input.draftVersion} but draft "${id}" is at v${row.version}.`,
      {
        expectedVersion: input.draftVersion,
        currentVersion: row.version,
        diff: null,
        latestMeta: { version: row.version, updatedAt: row.updatedAt, actor: row.actor, source: row.source },
      },
    );
  }
  const doc = row.doc;
  const note = (input.note?.trim().slice(0, 160) || `Merged draft "${row.name}"`).slice(0, 200);
  const replaceInput: Parameters<typeof replaceChartState>[2] = {
    width: doc.width,
    height: doc.height,
    palette: doc.palette,
    ...(doc.layers ? { layers: doc.layers, activeLayerId: doc.activeLayerId } : { cells: doc.cells }),
    gauge: doc.gauge ?? null,
    pattern: doc.pattern ?? null,
    note,
  };
  const chart = replaceChartState(
    db,
    row.chartId,
    replaceInput,
    ownerId,
    { ...meta, expectedVersion: input.chartVersion },
  );
  const now = new Date().toISOString();
  db.update(chartDrafts)
    .set({
      status: 'merged',
      mergedAt: now,
      mergedVersion: chart.version,
      updatedAt: now,
      actor: sanitizeLabel(meta?.actor) ?? row.actor,
      source: sanitizeLabel(meta?.source, 32) ?? row.source,
    })
    .where(eq(chartDrafts.id, id))
    .run();
  return { chart, draft: detailFromRow(db, requireDraftRow(db, id, ownerId)) };
}

export function discardDraft(db: AppDb, id: string, ownerId?: string): { ok: true; id: string } {
  requireDraftRow(db, id, ownerId);
  db.delete(chartDrafts).where(eq(chartDrafts.id, id)).run();
  return { ok: true, id };
}

export { normalizeGauge, normalizePattern };
