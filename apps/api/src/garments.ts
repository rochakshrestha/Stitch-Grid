import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  ChartError,
  composeGarmentCore,
  defaultGarmentLayout,
  normalizeGarmentLayout,
  validateGarmentLayoutStrict,
  type ComposedGarmentCore,
  type GarmentLayoutState,
  type GarmentRecord,
  type GarmentSourceChart,
  type GarmentSummary,
  type GarmentType,
  type SchemaValidationIssue,
} from '@stitchgrid/core';
import type { AppDb } from './db/client.ts';
import { garments, type GarmentRow } from './db/schema.ts';
import { NotFoundError, PreconditionRequiredError, VersionConflictError, getChart, getGarmentLayout } from './charts.ts';

export class GarmentValidationError extends Error {
  status = 400;
  errors: SchemaValidationIssue[];
  constructor(message: string, errors: SchemaValidationIssue[]) {
    super(message);
    this.name = 'GarmentValidationError';
    this.errors = errors;
  }
}

export type VersionedGarmentRecord = GarmentRecord & { version: number };
export type VersionedGarmentSummary = GarmentSummary & { version: number };

function toSummary(row: GarmentRow): VersionedGarmentSummary {
  const state = normalizeGarmentLayout(row.state);
  return {
    id: row.id,
    title: row.title,
    garment: state.garment,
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

function toRecord(row: GarmentRow): VersionedGarmentRecord {
  return {
    id: row.id,
    title: row.title,
    state: normalizeGarmentLayout(row.state),
    version: row.version ?? 1,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function requireGarmentRow(db: AppDb, id: string, ownerId?: string): GarmentRow {
  const cond = ownerId ? and(eq(garments.id, id), eq(garments.ownerId, ownerId)) : eq(garments.id, id);
  const row = db.select().from(garments).where(cond).get();
  if (!row) throw new NotFoundError('Garment project not found.');
  return row;
}

function parseGarmentState(input: unknown, strict = false): GarmentLayoutState {
  if (strict) {
    const res = validateGarmentLayoutStrict(input);
    if (!res.ok) {
      throw new GarmentValidationError(
        `Invalid garment state: ${res.errors.map((e) => `${e.field}: ${e.message}`).join('; ')}`,
        res.errors,
      );
    }
    return res.state;
  }
  return normalizeGarmentLayout(input);
}

export function listGarments(db: AppDb, ownerId?: string): VersionedGarmentSummary[] {
  const rows = ownerId
    ? db.select().from(garments).where(eq(garments.ownerId, ownerId)).orderBy(desc(garments.updatedAt)).all()
    : db.select().from(garments).orderBy(desc(garments.updatedAt)).all();
  return rows.map(toSummary);
}

export function getGarment(db: AppDb, id: string, ownerId?: string): VersionedGarmentRecord {
  return toRecord(requireGarmentRow(db, id, ownerId));
}

export interface CreateGarmentInput {
  title?: string;
  garment?: GarmentType;
  state?: unknown;
  fromChartId?: string;
  strict?: boolean;
}

export function createGarment(db: AppDb, input: CreateGarmentInput, ownerId?: string): VersionedGarmentRecord {
  const now = new Date().toISOString();
  const id = `gm_${randomUUID().replace(/-/g, '').slice(0, 12)}`;

  let state: GarmentLayoutState;
  let defaultTitle = 'Untitled garment';

  if (input.state !== undefined) {
    state = parseGarmentState(input.state, input.strict === true);
  } else if (input.fromChartId) {
    const srcChart = getChart(db, input.fromChartId, ownerId);
    const existing = getGarmentLayout(db, input.fromChartId, ownerId);
    state = existing.state
      ? normalizeGarmentLayout(existing.state)
      : defaultGarmentLayout({ garment: input.garment ?? 'beanie', gauge: srcChart.gauge });
    defaultTitle = `${srcChart.title} ${state.garment === 'free' ? 'panel' : state.garment}`;
  } else {
    state = defaultGarmentLayout({ garment: input.garment ?? 'beanie' });
    defaultTitle =
      state.garment === 'sweater'
        ? 'Untitled sweater'
        : state.garment === 'cardigan'
          ? 'Untitled cardigan'
          : state.garment === 'mittens'
            ? 'Untitled mittens'
            : state.garment === 'free'
              ? 'Untitled panel'
              : 'Untitled beanie';
  }

  const rawTitle = typeof input.title === 'string' ? input.title.trim().slice(0, 100) : '';
  const title = rawTitle || defaultTitle;

  const row: GarmentRow = {
    id,
    ownerId: ownerId ?? null,
    title,
    state,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(garments).values(row).run();
  return toRecord(row);
}

export function updateGarment(
  db: AppDb,
  id: string,
  patch: { title?: string; state?: unknown; strict?: boolean; expectedVersion?: number },
  ownerId?: string,
): VersionedGarmentRecord {
  const existing = requireGarmentRow(db, id, ownerId);
  const currentVersion = existing.version ?? 1;
  if (patch.expectedVersion === undefined) throw new PreconditionRequiredError();
  if (!Number.isInteger(patch.expectedVersion) || patch.expectedVersion < 1) {
    throw new ChartError('expectedVersion / If-Match must be a positive integer.');
  }
  if (patch.expectedVersion !== currentVersion) {
    throw new VersionConflictError(
      `Version conflict: expected v${patch.expectedVersion} but garment "${id}" is at v${currentVersion}.`,
      {
        expectedVersion: patch.expectedVersion,
        currentVersion,
        diff: {
          garment: existing.state.garment,
          motifCount: existing.state.motifs?.length ?? 0,
          stripeCount: existing.state.stripes?.length ?? 0,
          title: existing.title,
        },
        latestMeta: { version: currentVersion, updatedAt: existing.updatedAt },
      },
    );
  }
  const nextTitle =
    patch.title !== undefined
      ? (() => {
          const t = String(patch.title).trim().slice(0, 100);
          if (!t) throw new ChartError('Garment title cannot be empty.');
          return t;
        })()
      : existing.title;
  const nextState =
    patch.state !== undefined
      ? parseGarmentState(patch.state, patch.strict === true)
      : normalizeGarmentLayout(existing.state);
  const nextVersion = currentVersion + 1;
  const now = new Date().toISOString();
  const res = db.update(garments)
    .set({ title: nextTitle, state: nextState, version: nextVersion, updatedAt: now })
    .where(and(eq(garments.id, id), eq(garments.version, patch.expectedVersion)))
    .returning().all();
  if (res.length === 0) {
    const latest = requireGarmentRow(db, id, ownerId);
    throw new VersionConflictError(
      `Version conflict: expected v${patch.expectedVersion} but garment "${id}" is at v${latest.version}.`,
      {
        expectedVersion: patch.expectedVersion,
        currentVersion: latest.version,
        diff: {
          garment: latest.state.garment,
          motifCount: latest.state.motifs?.length ?? 0,
          stripeCount: latest.state.stripes?.length ?? 0,
          title: latest.title,
        },
        latestMeta: { version: latest.version, updatedAt: latest.updatedAt },
      },
    );
  }
  return {
    id: existing.id,
    title: nextTitle,
    state: nextState,
    version: nextVersion,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
}

export function duplicateGarment(db: AppDb, id: string, ownerId?: string): VersionedGarmentRecord {
  const existing = requireGarmentRow(db, id, ownerId);
  const now = new Date().toISOString();
  const nextId = `gm_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const copyTitle = `${existing.title} copy`.slice(0, 100);
  const state = normalizeGarmentLayout(existing.state);
  const row: GarmentRow = {
    id: nextId,
    ownerId: ownerId ?? existing.ownerId,
    title: copyTitle,
    state,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(garments).values(row).run();
  return toRecord(row);
}

export function deleteGarment(db: AppDb, id: string, ownerId?: string, expectedVersion?: number): { ok: true; id: string } {
  const existing = requireGarmentRow(db, id, ownerId);
  if (expectedVersion === undefined) throw new PreconditionRequiredError();
  if (expectedVersion !== existing.version) {
    throw new VersionConflictError(
      `Version conflict: expected v${expectedVersion} but garment "${id}" is at v${existing.version}.`,
      {
        expectedVersion,
        currentVersion: existing.version,
        diff: { garment: existing.state.garment, title: existing.title },
        latestMeta: { version: existing.version, updatedAt: existing.updatedAt },
      },
    );
  }
  db.delete(garments).where(and(eq(garments.id, id), eq(garments.version, expectedVersion))).run();
  return { ok: true, id };
}

/** Compose a saved garment with its referenced source charts (gracefully skipping missing ones). */
export function composeGarmentRecord(
  db: AppDb,
  id: string,
  ownerId?: string,
): { garment: VersionedGarmentRecord; composed: ComposedGarmentCore } {
  const garment = getGarment(db, id, ownerId);
  const sourcesById: Record<string, GarmentSourceChart> = {};
  for (const motif of garment.state.motifs) {
    if (!motif.sourceChartId || sourcesById[motif.sourceChartId]) continue;
    try {
      const chart = getChart(db, motif.sourceChartId, ownerId);
      sourcesById[motif.sourceChartId] = {
        id: chart.id,
        title: chart.title,
        width: chart.width,
        height: chart.height,
        palette: chart.palette,
        cells: chart.cells,
      };
    } catch {
      // composeGarmentCore records a non-blocking warning in missingSourceIds
    }
  }
  const composed = composeGarmentCore(garment.state, sourcesById, garment.title);
  return { garment, composed };
}
