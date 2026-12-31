import { applyOps, computeStats, type ChartOp } from './chart.ts';
import type { ChartDoc } from './types.ts';

export interface CellDiffSample {
  /** 1-based row index. */
  row: number;
  /** 1-based column index. */
  col: number;
  from: string | null;
  to: string | null;
}

export interface ColorCountDelta {
  id: string;
  name: string;
  hex: string;
  before: number;
  after: number;
  delta: number;
}

export interface ChartDiff {
  beforeVersion: number;
  afterVersion: number;
  sizeChanged: boolean;
  beforeSize: { width: number; height: number };
  afterSize: { width: number; height: number };
  paletteChanged: boolean;
  layersChanged: boolean;
  changedCellsCount: number;
  bbox: { row1: number; col1: number; row2: number; col2: number } | null;
  colorCountsDelta: ColorCountDelta[];
  sampleChanges: CellDiffSample[];
  summary: string;
}

function colorIdOf(doc: ChartDoc, idx: number): string | null {
  if (idx < 0 || idx >= doc.palette.length) return null;
  return doc.palette[idx]!.id;
}

/**
 * Compute a structured diff between two ChartDoc snapshots.
 * Coordinates in `bbox` and `sampleChanges` are 1-based (top-left = row 1, col 1).
 */
export function diffChartDocs(before: ChartDoc, after: ChartDoc, maxSamples = 40): ChartDiff {
  const sizeChanged = before.width !== after.width || before.height !== after.height;
  const maxH = Math.max(before.height, after.height);
  const maxW = Math.max(before.width, after.width);

  let minR = Infinity;
  let minC = Infinity;
  let maxR = -1;
  let maxC = -1;
  let changedCellsCount = 0;
  const sampleChanges: CellDiffSample[] = [];

  for (let r = 0; r < maxH; r++) {
    for (let c = 0; c < maxW; c++) {
      const bVal = r < before.height && c < before.width ? (before.cells[r]?.[c] ?? -1) : -2;
      const aVal = r < after.height && c < after.width ? (after.cells[r]?.[c] ?? -1) : -2;
      const bId = bVal === -2 ? '__oob__' : colorIdOf(before, bVal);
      const aId = aVal === -2 ? '__oob__' : colorIdOf(after, aVal);
      if (bId !== aId) {
        changedCellsCount++;
        const rr = r + 1;
        const cc = c + 1;
        if (rr < minR) minR = rr;
        if (rr > maxR) maxR = rr;
        if (cc < minC) minC = cc;
        if (cc > maxC) maxC = cc;
        if (sampleChanges.length < maxSamples) {
          sampleChanges.push({
            row: rr,
            col: cc,
            from: bId === '__oob__' ? null : bId,
            to: aId === '__oob__' ? null : aId,
          });
        }
      }
    }
  }

  const beforeStats = computeStats(before);
  const afterStats = computeStats(after);
  const beforeMap = new Map(beforeStats.palette.map((c) => [c.id, c]));
  const afterMap = new Map(afterStats.palette.map((c) => [c.id, c]));
  const allIds = new Set([...beforeMap.keys(), ...afterMap.keys()]);

  const colorCountsDelta: ColorCountDelta[] = [];
  for (const id of allIds) {
    const b = beforeMap.get(id);
    const a = afterMap.get(id);
    const bCount = b?.count ?? 0;
    const aCount = a?.count ?? 0;
    if (bCount !== aCount) {
      colorCountsDelta.push({
        id,
        name: a?.name ?? b?.name ?? id,
        hex: a?.hex ?? b?.hex ?? '#000000',
        before: bCount,
        after: aCount,
        delta: aCount - bCount,
      });
    }
  }

  const paletteChanged =
    before.palette.length !== after.palette.length ||
    before.palette.some((bp, i) => {
      const ap = after.palette[i];
      return !ap || ap.id !== bp.id || ap.hex !== bp.hex || ap.symbol !== bp.symbol || ap.name !== bp.name;
    });

  const beforeLayers = before.layers ?? [];
  const afterLayers = after.layers ?? [];
  const beforeGroups = before.layerGroups ?? [];
  const afterGroups = after.layerGroups ?? [];
  const layersChanged =
    beforeLayers.length !== afterLayers.length ||
    beforeLayers.some((bl, i) => {
      const al = afterLayers[i];
      return (
        !al ||
        al.id !== bl.id ||
        al.name !== bl.name ||
        al.visible !== bl.visible ||
        al.locked !== bl.locked ||
        (bl.groupId ?? null) !== (al.groupId ?? null)
      );
    }) ||
    beforeGroups.length !== afterGroups.length ||
    beforeGroups.some((bg, i) => {
      const ag = afterGroups[i];
      return !ag || ag.id !== bg.id || ag.name !== bg.name;
    });

  const bbox =
    changedCellsCount > 0 && Number.isFinite(minR)
      ? { row1: minR, col1: minC, row2: maxR, col2: maxC }
      : null;

  const parts: string[] = [];
  if (sizeChanged) parts.push(`resized ${before.width}×${before.height} → ${after.width}×${after.height}`);
  if (changedCellsCount > 0 && bbox) {
    parts.push(`${changedCellsCount} cell(s) changed in rows ${bbox.row1}..${bbox.row2}, cols ${bbox.col1}..${bbox.col2}`);
  }
  if (paletteChanged) parts.push('palette updated');
  if (layersChanged) parts.push('layers updated');
  if (parts.length === 0) parts.push('no visible changes');

  return {
    beforeVersion: before.version,
    afterVersion: after.version,
    sizeChanged,
    beforeSize: { width: before.width, height: before.height },
    afterSize: { width: after.width, height: after.height },
    paletteChanged,
    layersChanged,
    changedCellsCount,
    bbox,
    colorCountsDelta,
    sampleChanges,
    summary: parts.join('; '),
  };
}

/** Encode chart rows as compact symbol strings (`.` = empty). */
export function chartToSymbolRows(doc: ChartDoc): string[] {
  return doc.cells.map((row) =>
    row.map((v) => (v >= 0 && v < doc.palette.length ? doc.palette[v]!.symbol : '.')).join(''),
  );
}

/** Run-length encode each symbol row (compact LLM-friendly representation). */
export function chartToRleRows(doc: ChartDoc): string[] {
  return chartToSymbolRows(doc).map((line) => {
    if (!line) return '';
    const runs: string[] = [];
    let current = line[0]!;
    let count = 1;
    for (let i = 1; i < line.length; i++) {
      if (line[i] === current) {
        count++;
      } else {
        runs.push(count > 1 ? `${count}${current}` : current);
        current = line[i]!;
        count = 1;
      }
    }
    runs.push(count > 1 ? `${count}${current}` : current);
    return runs.join(' ');
  });
}

export interface DryRunSummary {
  dryRun: true;
  applied: number;
  width: number;
  height: number;
  totalStitches: number;
  colorsUsed: number;
  colorCounts: Array<{ id: string; name: string; hex: string; symbol: string; count: number }>;
  affectedBbox: ChartDiff['bbox'];
  changedCellsCount: number;
  diff: ChartDiff;
}

/** Compute a full dry-run summary for an op batch without mutating the source doc. */
export function dryRunChartOps(doc: ChartDoc, ops: ChartOp[]): DryRunSummary {
  const next = applyOps(doc, ops);
  const diff = diffChartDocs(doc, next);
  const stats = computeStats(next);
  return {
    dryRun: true,
    applied: ops.length,
    width: next.width,
    height: next.height,
    totalStitches: stats.totalStitches,
    colorsUsed: stats.colorsUsed,
    colorCounts: stats.palette.map((c) => ({
      id: c.id,
      name: c.name,
      hex: c.hex,
      symbol: c.symbol,
      count: c.count,
    })),
    affectedBbox: diff.bbox,
    changedCellsCount: diff.changedCellsCount,
    diff,
  };
}
