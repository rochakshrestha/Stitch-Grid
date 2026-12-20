import { resampleGrid } from './fit.ts';
import { ChartError } from './types.ts';

/** Wrap an integer-like value into 0..modulo-1 (supports negatives). */
export function wrapIndex(value: number, modulo: number): number {
  if (!Number.isInteger(modulo) || modulo < 1) throw new ChartError('modulo must be a positive integer.');
  const m = Math.round(modulo);
  return ((Math.round(value) % m) + m) % m;
}

/**
 * Height in rounds for a motif that is `widthStitches` stitches wide, preserving the source
 * image's physical proportions under a (possibly non-square) knit cell aspect.
 */
export function motifHeightForWidth(widthStitches: number, sourceAspect: number, cellAspect: number): number {
  if (!Number.isFinite(widthStitches) || widthStitches <= 0) {
    throw new ChartError('widthStitches must be a positive number.');
  }
  if (!Number.isFinite(sourceAspect) || sourceAspect <= 0) {
    throw new ChartError('sourceAspect must be a positive number.');
  }
  if (!Number.isFinite(cellAspect) || cellAspect <= 0) {
    throw new ChartError('cellAspect must be a positive number.');
  }
  const width = Math.max(1, Math.round(widthStitches));
  return Math.max(1, Math.round((width * cellAspect) / sourceAspect));
}

/** Resample a source motif grid to an exact stitch width × round height, preserving its palette. */
export function scaleMotifCells(sourceCells: number[][], widthStitches: number, heightRounds: number): number[][] {
  const width = Math.max(1, Math.round(widthStitches));
  const height = Math.max(1, Math.round(heightRounds));
  return resampleGrid(sourceCells, width, height, { mode: 'stretch' }).cells;
}

export interface MotifPlacementInput {
  id: string;
  /** Top-left chart column; may be any integer (wraps horizontally when wrapX is true). */
  col: number;
  /** Top-left chart row (0-based). */
  row: number;
  /** Scaled motif grid; -1 = transparent (does not paint over the beanie). */
  cells: number[][];
}

export interface PlacementOverlap {
  a: string;
  b: string;
  count: number;
}

export interface PlacementComposition {
  width: number;
  height: number;
  /** Base grid with placements painted in order (later placements win on overlap). */
  cells: number[][];
  /** Topmost placement id that painted each cell, or null for base/empty. */
  owner: Array<Array<string | null>>;
  /** Number of painted cells per placement that landed inside the grid. */
  paintedCounts: Record<string, number>;
  /** Pairs of placements that paint at least one shared stitch. */
  overlaps: PlacementOverlap[];
}

/**
 * Compose independent motif placements onto a rectangular beanie chart.
 * Horizontal positions wrap around the tube by default; rows outside the chart are clipped.
 */
export function composeMotifPlacements(
  baseCells: number[][],
  placements: MotifPlacementInput[],
  options: { wrapX?: boolean } = {},
): PlacementComposition {
  const height = baseCells.length;
  const width = height > 0 ? Math.max(0, ...baseCells.map((r) => r.length)) : 0;
  if (width === 0 || height === 0) throw new ChartError('Base beanie grid is empty.');
  const wrapX = options.wrapX !== false;
  const cells: number[][] = Array.from({ length: height }, (_, r) =>
    Array.from({ length: width }, (_, c) => baseCells[r]?.[c] ?? -1),
  );
  const owner: Array<Array<string | null>> = Array.from({ length: height }, () => new Array<string | null>(width).fill(null));
  const paintedCounts: Record<string, number> = {};
  const overlapMap = new Map<string, PlacementOverlap>();

  for (const placement of placements) {
    let painted = 0;
    for (let mr = 0; mr < placement.cells.length; mr++) {
      const motifRow = placement.cells[mr]!;
      const targetRow = Math.round(placement.row) + mr;
      if (targetRow < 0 || targetRow >= height) continue;
      for (let mc = 0; mc < motifRow.length; mc++) {
        const value = motifRow[mc] ?? -1;
        if (value < 0) continue;
        const rawCol = Math.round(placement.col) + mc;
        const targetCol = wrapX ? wrapIndex(rawCol, width) : rawCol;
        if (targetCol < 0 || targetCol >= width) continue;
        const previous = owner[targetRow]![targetCol] ?? null;
        if (previous && previous !== placement.id) {
          const [a, b] = previous < placement.id ? [previous, placement.id] : [placement.id, previous];
          const key = `${a}\u0000${b}`;
          const existing = overlapMap.get(key);
          if (existing) existing.count++;
          else overlapMap.set(key, { a, b, count: 1 });
        }
        cells[targetRow]![targetCol] = value;
        owner[targetRow]![targetCol] = placement.id;
        painted++;
      }
    }
    paintedCounts[placement.id] = (paintedCounts[placement.id] ?? 0) + painted;
  }

  return {
    width,
    height,
    cells,
    owner,
    paintedCounts,
    overlaps: [...overlapMap.values()].sort((x, y) => y.count - x.count),
  };
}

export interface ColumnSegment {
  startCol: number;
  width: number;
}

/**
 * Split a motif's horizontal footprint into 1–2 in-bounds column segments (wrapping across
 * the tube's side edge). A footprint at least as wide as the chart covers the full chart.
 */
export function placementColumnSegments(col: number, width: number, chartCols: number): ColumnSegment[] {
  if (!Number.isInteger(chartCols) || chartCols < 1) throw new ChartError('chartCols must be a positive integer.');
  const w = Math.max(1, Math.round(width));
  if (w >= chartCols) return [{ startCol: 0, width: chartCols }];
  const start = wrapIndex(col, chartCols);
  if (start + w <= chartCols) return [{ startCol: start, width: w }];
  return [
    { startCol: start, width: chartCols - start },
    { startCol: 0, width: start + w - chartCols },
  ];
}

export type RibType = '1x1' | '2x2' | '3x2';

export interface RibOption {
  type: RibType;
  label: string;
  /** Stitch count must be divisible by this number. */
  multiple: number;
}

export const RIB_OPTIONS: RibOption[] = [
  { type: '1x1', label: '1×1 rib', multiple: 2 },
  { type: '2x2', label: '2×2 rib', multiple: 4 },
  { type: '3x2', label: '3×2 rib', multiple: 5 },
];

export function ribStitchMultiple(rib: RibType): number {
  return RIB_OPTIONS.find((r) => r.type === rib)?.multiple ?? 2;
}

/** Nearest positive integer to `value` that is divisible by `multiple`. */
export function nearestMultiple(value: number, multiple: number): number {
  if (!Number.isFinite(value) || value <= 0) throw new ChartError('value must be a positive number.');
  const m = Math.max(1, Math.round(multiple));
  const lower = Math.floor(value / m) * m;
  const upper = Math.ceil(value / m) * m;
  if (lower <= 0) return upper;
  return value - lower <= upper - value ? lower : upper;
}

/**
 * Simplified crown schedule: decrease one stitch per wedge every other round until one stitch
 * remains per wedge. Returns the number of decrease rounds and total rounds needed.
 */
export function crownDecreaseSchedule(stitches: number, wedges: number): { decreaseRounds: number; totalRounds: number } {
  if (!Number.isFinite(stitches) || stitches <= 0) throw new ChartError('stitches must be positive.');
  if (!Number.isFinite(wedges) || wedges <= 0) throw new ChartError('wedges must be positive.');
  const perWedge = Math.floor(stitches / Math.max(1, Math.round(wedges)));
  const decreaseRounds = Math.max(0, perWedge - 1);
  const totalRounds = decreaseRounds <= 0 ? 0 : (decreaseRounds - 1) * 2 + 1;
  return { decreaseRounds, totalRounds };
}

/**
 * Longest run of stitches in a circular row that are NOT painted with `color`.
 * Used as a simple stranded-colorwork float indicator.
 */
export function longestFloatInRow(row: number[], color: number): number {
  const n = row.length;
  if (n === 0) return 0;
  let hasColor = false;
  for (const v of row) if (v === color) hasColor = true;
  if (!hasColor) return 0; // color not used in this round → no float carried for it
  let best = 0;
  let run = 0;
  for (let i = 0; i < n * 2; i++) {
    const v = row[i % n]!;
    if (v === color) {
      best = Math.max(best, run);
      run = 0;
      if (i >= n) break;
    } else {
      run++;
    }
  }
  return Math.min(n, best);
}
