import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import {
  ChartError,
  defaultGarmentLayout,
  normalizeGarmentLayout,
  type GarmentLayoutState,
  type GarmentRecord,
  type GarmentSummary,
  type GarmentType,
} from '@stitchgrid/core';
import type { AppDb } from './db/client.ts';
import { garments, type GarmentRow } from './db/schema.ts';
import { NotFoundError, getChart, getGarmentLayout } from './charts.ts';

function toSummary(row: GarmentRow): GarmentSummary {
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
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toRecord(row: GarmentRow): GarmentRecord {
  return {
    id: row.id,
    title: row.title,
    state: normalizeGarmentLayout(row.state),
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

export function listGarments(db: AppDb, ownerId?: string): GarmentSummary[] {
  const rows = ownerId
    ? db.select().from(garments).where(eq(garments.ownerId, ownerId)).orderBy(desc(garments.updatedAt)).all()
    : db.select().from(garments).orderBy(desc(garments.updatedAt)).all();
  return rows.map(toSummary);
}

export function getGarment(db: AppDb, id: string, ownerId?: string): GarmentRecord {
  return toRecord(requireGarmentRow(db, id, ownerId));
}

export interface CreateGarmentInput {
  title?: string;
  garment?: GarmentType;
  state?: unknown;
  fromChartId?: string;
}

export function createGarment(db: AppDb, input: CreateGarmentInput, ownerId?: string): GarmentRecord {
  const now = new Date().toISOString();
  const id = `gm_${randomUUID().replace(/-/g, '').slice(0, 12)}`;

  let state: GarmentLayoutState;
  let defaultTitle = 'Untitled garment';

  if (input.state !== undefined) {
    state = normalizeGarmentLayout(input.state);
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
    createdAt: now,
    updatedAt: now,
  };
  db.insert(garments).values(row).run();
  return toRecord(row);
}

export function updateGarment(
  db: AppDb,
  id: string,
  patch: { title?: string; state?: unknown },
  ownerId?: string,
): GarmentRecord {
  const existing = requireGarmentRow(db, id, ownerId);
  const nextTitle =
    patch.title !== undefined
      ? (() => {
          const t = String(patch.title).trim().slice(0, 100);
          if (!t) throw new ChartError('Garment title cannot be empty.');
          return t;
        })()
      : existing.title;
  const nextState = patch.state !== undefined ? normalizeGarmentLayout(patch.state) : normalizeGarmentLayout(existing.state);
  const now = new Date().toISOString();
  db.update(garments)
    .set({ title: nextTitle, state: nextState, updatedAt: now })
    .where(eq(garments.id, id))
    .run();
  return {
    id: existing.id,
    title: nextTitle,
    state: nextState,
    createdAt: existing.createdAt,
    updatedAt: now,
  };
}

export function duplicateGarment(db: AppDb, id: string, ownerId?: string): GarmentRecord {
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
    createdAt: now,
    updatedAt: now,
  };
  db.insert(garments).values(row).run();
  return toRecord(row);
}

export function deleteGarment(db: AppDb, id: string, ownerId?: string): { ok: true; id: string } {
  requireGarmentRow(db, id, ownerId);
  db.delete(garments).where(eq(garments.id, id)).run();
  return { ok: true, id };
}
