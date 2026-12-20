import { gaugeMetrics, normalizeGauge } from './gauge.ts';
import { ChartError } from './types.ts';
import type { GaugeSpec } from './types.ts';

/**
 * Knit garment panel fitting.
 *
 * A panel is described by its target finished size (cm) and a yarn swatch/gauge. The gauge
 * solves the required stitch/row counts, then the source artwork is resampled into those
 * counts without introducing colors outside the source palette.
 */
export const FIT_LIMITS = {
  maxSide: 500,
} as const;

export type PanelFitMode = 'contain' | 'stretch' | 'tile';

export interface PanelSizeTarget {
  /** Finished panel width in cm. */
  widthCm: number;
  /** Finished panel height in cm. */
  heightCm: number;
}

export interface PanelPlan {
  targetWidthCm: number;
  targetHeightCm: number;
  /** Columns / stitches required to reach the target width at this gauge. */
  cols: number;
  /** Rows required to reach the target height at this gauge. */
  rows: number;
  /** Finished size after rounding to whole stitches/rows. */
  actualWidthCm: number;
  actualHeightCm: number;
  stitchesPerCm: number;
  rowsPerCm: number;
  stitchWidthCm: number;
  rowHeightCm: number;
  /** Physical width / height of one grid cell (stitch) — not 1 for knit gauge. */
  cellAspect: number;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function positive(value: unknown, label: string): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) {
    throw new ChartError(`${label} must be a positive number (got ${JSON.stringify(value)}).`);
  }
  return n;
}

/** Solve a panel's stitch/row counts from its target finished size and a yarn swatch gauge. */
export function planPanelGrid(target: PanelSizeTarget, gauge: GaugeSpec): PanelPlan {
  const widthCm = positive(target?.widthCm, 'target.widthCm');
  const heightCm = positive(target?.heightCm, 'target.heightCm');
  const normalizedGauge = normalizeGauge(gauge);
  if (!normalizedGauge) throw new ChartError('A yarn swatch / gauge is required to plan a panel.');
  const metrics = gaugeMetrics(normalizedGauge);
  const cols = Math.max(1, Math.round(widthCm * metrics.stitchesPerCm));
  const rows = Math.max(1, Math.round(heightCm * metrics.rowsPerCm));
  if (cols > FIT_LIMITS.maxSide || rows > FIT_LIMITS.maxSide) {
    throw new ChartError(
      `Panel needs ${cols} × ${rows} stitches at this gauge, which is above the ${FIT_LIMITS.maxSide}-cell prototype limit. Reduce the target size or use a chunkier gauge.`,
    );
  }
  return {
    targetWidthCm: widthCm,
    targetHeightCm: heightCm,
    cols,
    rows,
    actualWidthCm: round(cols * metrics.stitchWidthCm, 2),
    actualHeightCm: round(rows * metrics.rowHeightCm, 2),
    stitchesPerCm: metrics.stitchesPerCm,
    rowsPerCm: metrics.rowsPerCm,
    stitchWidthCm: metrics.stitchWidthCm,
    rowHeightCm: metrics.rowHeightCm,
    cellAspect: metrics.stitchWidthCm / metrics.rowHeightCm,
  };
}

export interface ResampleGridOptions {
  /** How source art maps into the target grid. Default "stretch". */
  mode?: PanelFitMode;
  /**
   * Source artwork visual aspect (width / height). Used by "contain" to preserve the motif's
   * proportions. Defaults to the source grid's column / row count.
   */
  sourceAspect?: number;
  /**
   * Physical width / height of one destination cell. 1 = square cells; for knit gauge this is
   * stitchWidthCm / rowHeightCm. Used by "contain".
   */
  cellAspect?: number;
  /** Number of repeats across for "tile" (default 2). */
  repeatX?: number;
  /** Number of repeats down for "tile" (default 2). */
  repeatY?: number;
  /** Palette index for margins/empty cells (default -1). */
  background?: number;
}

export interface ResampledGrid {
  width: number;
  height: number;
  cells: number[][];
  /** Destination rect that received the source art (contain/stretch), if any. */
  content: { col: number; row: number; cols: number; rows: number } | null;
  /** Repeat counts used by tile mode. */
  repeats: { x: number; y: number } | null;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sourceSize(cells: number[][]): { width: number; height: number } {
  if (!Array.isArray(cells) || cells.length === 0) throw new ChartError('Source grid has no rows.');
  let width = 0;
  for (const row of cells) {
    if (!Array.isArray(row)) throw new ChartError('Source grid rows must be arrays.');
    width = Math.max(width, row.length);
  }
  if (width === 0) throw new ChartError('Source grid has no columns.');
  return { width, height: cells.length };
}

/**
 * Area-majority sample of a rectangular region in continuous source-cell coordinates.
 * Source values are palette indexes; -1 is empty. Ties favor empty so half-covered edges
 * stay clean, matching the image import sampler.
 */
function sampleArea(
  cells: number[][],
  srcW: number,
  srcH: number,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
): number {
  const xStart = Math.max(0, Math.floor(sx0));
  const xEnd = Math.min(srcW, Math.ceil(sx1));
  const yStart = Math.max(0, Math.floor(sy0));
  const yEnd = Math.min(srcH, Math.ceil(sy1));
  if (xStart >= xEnd || yStart >= yEnd) return -1;
  const weights = new Map<number, number>();
  for (let sy = yStart; sy < yEnd; sy++) {
    const oh = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
    if (oh <= 0) continue;
    const row = cells[sy]!;
    for (let sx = xStart; sx < xEnd; sx++) {
      const ow = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
      if (ow <= 0) continue;
      const val = row[sx] ?? -1;
      weights.set(val, (weights.get(val) ?? 0) + ow * oh);
    }
  }
  let bestVal = -1;
  let bestWeight = weights.get(-1) ?? 0;
  for (const [val, weight] of weights) {
    if (val >= 0 && weight > bestWeight) {
      bestVal = val;
      bestWeight = weight;
    }
  }
  return bestVal;
}

/** Tile-mode sampler using adaptive sub-sampling across repeat seams. */
function sampleTile(
  cells: number[][],
  srcW: number,
  srcH: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  repeatX: number,
  repeatY: number,
): number {
  // x0..x1 / y0..y1 are normalized destination coordinates in [0, 1].
  const spanX = (x1 - x0) * repeatX;
  const spanY = (y1 - y0) * repeatY;
  const scale = Math.max(spanX * srcW, spanY * srcH);
  const k = clampInt(Math.ceil(scale * 2), 3, 7);
  const votes = new Map<number, number>();
  for (let iy = 0; iy < k; iy++) {
    const ty = (((y0 + ((iy + 0.5) / k) * (y1 - y0)) * repeatY) % 1 + 1) % 1;
    const sy = Math.min(srcH - 1, Math.floor(ty * srcH));
    const row = cells[sy]!;
    for (let ix = 0; ix < k; ix++) {
      const tx = (((x0 + ((ix + 0.5) / k) * (x1 - x0)) * repeatX) % 1 + 1) % 1;
      const sx = Math.min(srcW - 1, Math.floor(tx * srcW));
      const val = row[sx] ?? -1;
      votes.set(val, (votes.get(val) ?? 0) + 1);
    }
  }
  let bestVal = -1;
  let bestCount = votes.get(-1) ?? 0;
  for (const [val, count] of votes) {
    if (val >= 0 && count > bestCount) {
      bestVal = val;
      bestCount = count;
    }
  }
  return bestVal;
}

/**
 * Resample a palette-indexed grid into a target stitch/row count.
 *
 * - `contain` keeps the source's physical proportions (accounting for `cellAspect`) and centers
 *   it in the target, filling margins with `background`.
 * - `stretch` maps the whole source across the whole target.
 * - `tile` repeats the source `repeatX × repeatY` times across the target.
 *
 * Only palette indexes already present in the source (plus `background`) are emitted.
 */
export function resampleGrid(
  cells: number[][],
  targetWidth: number,
  targetHeight: number,
  options: ResampleGridOptions = {},
): ResampledGrid {
  const src = sourceSize(cells);
  const width = Number.isInteger(targetWidth) ? targetWidth : Math.round(targetWidth);
  const height = Number.isInteger(targetHeight) ? targetHeight : Math.round(targetHeight);
  if (!Number.isInteger(width) || width < 1 || width > FIT_LIMITS.maxSide) {
    throw new ChartError(`Target width must be a whole number from 1 to ${FIT_LIMITS.maxSide} (got ${JSON.stringify(targetWidth)}).`);
  }
  if (!Number.isInteger(height) || height < 1 || height > FIT_LIMITS.maxSide) {
    throw new ChartError(`Target height must be a whole number from 1 to ${FIT_LIMITS.maxSide} (got ${JSON.stringify(targetHeight)}).`);
  }
  const mode = options.mode ?? 'stretch';
  if (mode !== 'contain' && mode !== 'stretch' && mode !== 'tile') {
    throw new ChartError('fit mode must be "contain", "stretch" or "tile".');
  }
  const background = options.background === undefined ? -1 : clampInt(options.background, -1, 100000);
  const sourceAspect = positive(options.sourceAspect ?? src.width / src.height, 'sourceAspect');
  const cellAspect = positive(options.cellAspect ?? 1, 'cellAspect');

  if (mode === 'tile') {
    const repeatX = clampInt(options.repeatX ?? 2, 1, 100);
    const repeatY = clampInt(options.repeatY ?? 2, 1, 100);
    const out: number[][] = [];
    for (let r = 0; r < height; r++) {
      const y0 = r / height;
      const y1 = (r + 1) / height;
      const row: number[] = [];
      for (let c = 0; c < width; c++) {
        row.push(sampleTile(cells, src.width, src.height, c / width, y0, (c + 1) / width, y1, repeatX, repeatY));
      }
      out.push(row);
    }
    return { width, height, cells: out, content: null, repeats: { x: repeatX, y: repeatY } };
  }

  if (mode === 'stretch') {
    const out: number[][] = [];
    for (let r = 0; r < height; r++) {
      const sy0 = (r * src.height) / height;
      const sy1 = ((r + 1) * src.height) / height;
      const row: number[] = [];
      for (let c = 0; c < width; c++) {
        const sx0 = (c * src.width) / width;
        const sx1 = ((c + 1) * src.width) / width;
        row.push(sampleArea(cells, src.width, src.height, sx0, sy0, sx1, sy1));
      }
      out.push(row);
    }
    return { width, height, cells: out, content: { col: 0, row: 0, cols: width, rows: height }, repeats: null };
  }

  // contain: match source physical proportions inside the panel, then center.
  const contentRatio = sourceAspect / cellAspect; // desired content cols / rows
  const targetRatio = width / height;
  let contentCols: number;
  let contentRows: number;
  if (contentRatio >= targetRatio) {
    contentCols = width;
    contentRows = Math.max(1, Math.min(height, Math.round(width / contentRatio)));
  } else {
    contentRows = height;
    contentCols = Math.max(1, Math.min(width, Math.round(height * contentRatio)));
  }
  const col0 = Math.floor((width - contentCols) / 2);
  const row0 = Math.floor((height - contentRows) / 2);
  const out: number[][] = Array.from({ length: height }, () => new Array<number>(width).fill(background));
  for (let r = 0; r < contentRows; r++) {
    const sy0 = (r * src.height) / contentRows;
    const sy1 = ((r + 1) * src.height) / contentRows;
    const row = out[row0 + r]!;
    for (let c = 0; c < contentCols; c++) {
      const sx0 = (c * src.width) / contentCols;
      const sx1 = ((c + 1) * src.width) / contentCols;
      row[col0 + c] = sampleArea(cells, src.width, src.height, sx0, sy0, sx1, sy1);
    }
  }
  return {
    width,
    height,
    cells: out,
    content: { col: col0, row: row0, cols: contentCols, rows: contentRows },
    repeats: null,
  };
}

export interface PanelFitOptions {
  mode?: PanelFitMode;
  sourceAspect?: number;
  repeatX?: number;
  repeatY?: number;
  background?: number;
}

/** Convenience wrapper: resample artwork into a planned panel grid (gauge-aware for "contain"). */
export function fitGridToPanel(cells: number[][], plan: PanelPlan, options: PanelFitOptions = {}): ResampledGrid {
  return resampleGrid(cells, plan.cols, plan.rows, {
    mode: options.mode ?? 'contain',
    sourceAspect: options.sourceAspect,
    cellAspect: plan.cellAspect,
    repeatX: options.repeatX,
    repeatY: options.repeatY,
    background: options.background,
  });
}
