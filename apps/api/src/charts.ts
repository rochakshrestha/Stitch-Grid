import {
  ChartError,
  applyOps,
  computeStats,
  createChartDoc,
  finalizePalette,
  type ChartDoc,
  type ChartOp,
  type ChartRecord,
  type CraftId,
  type PaletteColor,
  type PaletteInputColor,
} from '@stitchgrid/core';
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

function cloneDoc(doc: ChartDoc): ChartDoc {
  return {
    id: doc.id,
    title: doc.title,
    craft: doc.craft,
    width: doc.width,
    height: doc.height,
    palette: doc.palette.map((c) => ({ ...c })),
    cells: doc.cells.map((row) => [...row]),
    version: doc.version,
  };
}

function cloneRecord(rec: ChartRecord): ChartRecord {
  return {
    ...cloneDoc(rec),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

function toDoc(row: ChartRecord): ChartDoc {
  return cloneDoc(row);
}

function requireRow(db: AppDb, id: string): ChartRecord {
  const row = db.charts.get(id);
  if (!row) {
    throw new NotFoundError(`Chart "${id}" not found. Use list_charts / GET /api/charts to see existing chart ids.`);
  }
  return row;
}

function pushVersion(db: AppDb, chartId: string, version: number, note: string | null, snapshot: ChartDoc, createdAt: string) {
  const list = db.versions.get(chartId) ?? [];
  list.push({
    id: db.nextVersionId++,
    chartId,
    version,
    note,
    snapshot: cloneDoc(snapshot),
    createdAt,
  });
  db.versions.set(chartId, list);
}

export interface CreateChartRequest {
  title?: string;
  craft: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
}

export function createChart(db: AppDb, input: CreateChartRequest): ChartRecord {
  const doc = createChartDoc(input);
  const now = new Date().toISOString();
  const record: ChartRecord = {
    ...cloneDoc(doc),
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  db.charts.set(record.id, record);
  pushVersion(db, record.id, 1, 'Created', { ...doc, version: 1 }, now);
  return cloneRecord(record);
}

export function getChart(db: AppDb, id: string): ChartRecord {
  return cloneRecord(requireRow(db, id));
}

export function listCharts(db: AppDb): ChartSummary[] {
  return Array.from(db.charts.values())
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .map((row) => {
      const stats = computeStats(toDoc(row));
      return {
        id: row.id,
        title: row.title,
        craft: row.craft,
        width: row.width,
        height: row.height,
        version: row.version,
        stitches: stats.totalStitches,
        colorsUsed: stats.colorsUsed,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    });
}

export function patchChart(db: AppDb, id: string, patch: { title?: string }): ChartRecord {
  const row = requireRow(db, id);
  const nextTitle = patch.title === undefined ? row.title : String(patch.title).trim().slice(0, 120);
  if (!nextTitle) throw new ChartError('Title cannot be empty.');
  const now = new Date().toISOString();
  const updated: ChartRecord = { ...cloneRecord(row), title: nextTitle, updatedAt: now };
  db.charts.set(id, updated);
  return cloneRecord(updated);
}

export function deleteChart(db: AppDb, id: string): { ok: true; id: string } {
  requireRow(db, id);
  db.charts.delete(id);
  db.versions.delete(id);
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
  const updated: ChartRecord = {
    ...cloneRecord(row),
    width: next.width,
    height: next.height,
    palette: next.palette.map((c) => ({ ...c })),
    cells: next.cells.map((r) => [...r]),
    version,
    updatedAt: now,
  };
  db.charts.set(id, updated);
  pushVersion(db, id, version, note?.slice(0, 200) || null, snapshot, now);
  return {
    chart: cloneRecord(updated),
    applied: ops.length,
  };
}

export interface ReplaceStateRequest {
  width?: number;
  height?: number;
  cells: number[][];
  palette?: PaletteInputColor[];
  note?: string;
}

export function replaceChartState(db: AppDb, id: string, input: ReplaceStateRequest): ChartRecord {
  const row = requireRow(db, id);
  const width = input.width ?? row.width;
  const height = input.height ?? row.height;
  for (const [label, value] of [
    ['width', width],
    ['height', height],
  ] as const) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 200) {
      throw new ChartError(`${label} must be a whole number from 1 to 200.`);
    }
  }
  const palette: PaletteColor[] = input.palette ? finalizePalette(input.palette) : row.palette.map((c) => ({ ...c }));
  if (!Array.isArray(input.cells) || input.cells.length !== height) {
    throw new ChartError(`cells must have exactly ${height} rows (one per grid row).`);
  }
  const cells: number[][] = [];
  for (const [r, line] of input.cells.entries()) {
    if (!Array.isArray(line) || line.length !== width) {
      throw new ChartError(`cells row ${r + 1} must have exactly ${width} columns.`);
    }
    cells.push(
      line.map((v, c) => {
        if (typeof v !== 'number' || !Number.isInteger(v) || v < -1 || v >= palette.length) {
          throw new ChartError(
            `cells[${r}][${c}] = ${JSON.stringify(v)} is not valid. Use -1 for empty or a palette index 0..${palette.length - 1}.`,
          );
        }
        return v;
      }),
    );
  }
  const version = row.version + 1;
  const now = new Date().toISOString();
  const snapshot: ChartDoc = {
    id: row.id,
    title: row.title,
    craft: row.craft,
    width,
    height,
    palette,
    cells,
    version,
  };
  const updated: ChartRecord = {
    ...snapshot,
    createdAt: row.createdAt,
    updatedAt: now,
  };
  db.charts.set(id, updated);
  pushVersion(db, id, version, input.note?.slice(0, 200) || 'State replaced', snapshot, now);
  return cloneRecord(updated);
}

export function listVersions(db: AppDb, id: string): VersionSummary[] {
  requireRow(db, id);
  const versions = db.versions.get(id) ?? [];
  return [...versions]
    .sort((a, b) => b.version - a.version)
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
  const target = (db.versions.get(id) ?? []).find((v) => v.version === version);
  if (!target) throw new NotFoundError(`Version ${version} was not found for chart "${id}".`);
  const snap = target.snapshot;
  const newVersion = row.version + 1;
  const now = new Date().toISOString();
  const snapshot: ChartDoc = {
    ...cloneDoc(snap),
    id: row.id,
    title: row.title,
    version: newVersion,
  };
  const updated: ChartRecord = {
    ...snapshot,
    createdAt: row.createdAt,
    updatedAt: now,
  };
  db.charts.set(id, updated);
  pushVersion(db, id, newVersion, `Restored v${version}`, snapshot, now);
  return cloneRecord(updated);
}

/** Seed initial demo charts (matching scripts/seed-demo.ts) into an empty in-memory store. */
export function seedDefaultCharts(db: AppDb) {
  if (db.charts.size > 0) return;

  const BLUEBIRD = [
    '....................',
    '..........BBBBB.....',
    '.........BBBBBBB....',
    '.........BBBBBBB....',
    '.......BBBBBBWWBB...',
    '.....BBBBBBBBWKBYYY.',
    '....BBBPBBBBBBBBYYYY',
    '....BPPPPBBBBBBBBYY.',
    '.BBBBPPPPBBBBBBB....',
    'BBBBBPPPPBBBYYBB....',
    'BBBBBPPPPBBYYYYB....',
    '.BBBBPPPPBYOOYYB....',
    '..BBBBPPBBYOOOYB....',
    '....BBBBBBYOOOYB....',
    '.....BBBBBBOOYY.....',
    '...GG.BPBBBBPY......',
    '...GG.PPPBBPPP......',
    '.GGGGGGGGGGGGGGGGGGG',
    '.....GGG....GGGG....',
    '.............GG.....',
  ];

  const STRAWBERRY = [
    '................',
    '.......GG.......',
    '......GGGG......',
    '...G.GGGGGG.G...',
    '..RRRRRRRRRRRR..',
    '.RRRRRRRRRRRRRR.',
    '.RRWRRRRRRRRWRR.',
    '.RRWWRRRRRRWWRR.',
    '.RRRRRRRRRRRRRR.',
    '..RRWRRRRRRWRR..',
    '..RRRWRRRRWRRR..',
    '...RRRRRRRRRR...',
    '....RRRRRRRR....',
    '.....RRRRRR.....',
    '......RRRR......',
    '.......RR.......',
  ];

  const strawberry = createChart(db, {
    title: 'Sweet Strawberry',
    craft: 'cross-stitch',
    width: 16,
    height: 16,
  });
  applyChartOps(
    db,
    strawberry.id,
    [{ type: 'stamp', row: 1, col: 1, pattern: STRAWBERRY, mapping: { R: 'red', G: 'green', W: 'white' } }],
    'Seed pattern',
  );

  const bluebird = createChart(db, {
    title: 'Little Bluebird',
    craft: 'pixel',
    width: 20,
    height: 20,
  });
  applyChartOps(
    db,
    bluebird.id,
    [
      {
        type: 'stamp',
        row: 1,
        col: 1,
        pattern: BLUEBIRD,
        mapping: { B: 'blue', P: 'purple', Y: 'yellow', O: 'orange', W: 'white', K: 'black', G: 'green' },
      },
    ],
    'Seed pattern',
  );
}
