import { finalizePalette, normalizeHex } from './chart.ts';
import {
  ciede2000Distance,
  consolidateGradientBuckets,
  gradientLabDistSq,
  labDistSq,
  packBucketEdge,
  rgbToLab,
  rgbToLab65,
  type Lab,
} from './clarity-color.ts';
import type { Lab65 } from 'culori';
import { ChartError, LIMITS } from './types.ts';
import type { PaletteColor } from './types.ts';
import { detectPartsFromGridBands } from './graph-grid.ts';

/* ------------------------------------------------------------------ */
/* Raw RGBA images & cropping                                          */
/* ------------------------------------------------------------------ */

/** Decoded image in RGBA byte order (4 bytes per pixel, row-major). */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface ImageCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(Number.isFinite(value) ? value : min)));
}

/** Crop an RGBA image to a pixel rectangle (clamped to the image bounds). */
export function cropRgba(image: RgbaImage, crop?: Partial<ImageCrop> | null): RgbaImage {
  if (!crop || (crop.x === undefined && crop.y === undefined && crop.width === undefined && crop.height === undefined)) {
    return image;
  }
  const x = clampInt(crop.x ?? 0, 0, image.width - 1);
  const y = clampInt(crop.y ?? 0, 0, image.height - 1);
  const width = clampInt(crop.width ?? image.width - x, 1, image.width - x);
  const height = clampInt(crop.height ?? image.height - y, 1, image.height - y);
  if (x === 0 && y === 0 && width === image.width && height === image.height) return image;
  const data = new Uint8ClampedArray(width * height * 4);
  const src = image.data;
  for (let row = 0; row < height; row++) {
    const srcStart = ((y + row) * image.width + x) * 4;
    data.set(src.subarray(srcStart, srcStart + width * 4), row * width * 4);
  }
  return { width, height, data };
}

/** Downscale an RGBA image with box filtering so very large uploads stay fast to preview. */
export function resizeRgba(image: RgbaImage, maxWidth: number, maxHeight: number): RgbaImage {
  const scale = Math.min(1, maxWidth / image.width, maxHeight / image.height);
  if (scale >= 1) return image;
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy0 = Math.floor((y * image.height) / height);
    const sy1 = Math.max(sy0 + 1, Math.floor(((y + 1) * image.height) / height));
    for (let x = 0; x < width; x++) {
      const sx0 = Math.floor((x * image.width) / width);
      const sx1 = Math.max(sx0 + 1, Math.floor(((x + 1) * image.width) / width));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let n = 0;
      for (let sy = sy0; sy < sy1; sy++) {
        for (let sx = sx0; sx < sx1; sx++) {
          const i = (sy * image.width + sx) * 4;
          r += image.data[i]!;
          g += image.data[i + 1]!;
          b += image.data[i + 2]!;
          a += image.data[i + 3]!;
          n++;
        }
      }
      const o = (y * width + x) * 4;
      data[o] = Math.round(r / n);
      data[o + 1] = Math.round(g / n);
      data[o + 2] = Math.round(b / n);
      data[o + 3] = Math.round(a / n);
    }
  }
  return { width, height, data };
}

/* ------------------------------------------------------------------ */
/* Color helpers                                                       */
/* ------------------------------------------------------------------ */

export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const h = normalizeHex(hex);
  const n = Number.parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  const part = (v: number) => clampInt(v, 0, 255).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

function colorDistSq(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return dr * dr + dg * dg + db * db;
}

/** Human-friendly color name from a hex value (e.g. "#c9a27a" → "Light Orange"). */
export function describeColor(hex: string): string {
  const [r, g, b] = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 0.08) {
    if (l < 0.16) return 'Black';
    if (l < 0.38) return 'Charcoal';
    if (l < 0.68) return 'Gray';
    if (l < 0.88) return 'Light gray';
    return 'White';
  }
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === rn) h = ((gn - bn) / d) % 6;
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  h = (h * 60 + 360) % 360;
  let base: string;
  if (h < 15 || h >= 345) base = 'Red';
  else if (h < 35) base = 'Orange';
  else if (h < 55) base = 'Yellow';
  else if (h < 80) base = 'Lime';
  else if (h < 160) base = 'Green';
  else if (h < 190) base = 'Teal';
  else if (h < 215) base = 'Sky';
  else if (h < 250) base = 'Blue';
  else if (h < 285) base = 'Purple';
  else if (h < 320) base = 'Magenta';
  else base = 'Pink';
  const prefix = l < 0.24 ? 'Dark ' : l > 0.82 && s < 0.55 ? 'Light ' : '';
  return `${prefix}${base}`;
}

/* ------------------------------------------------------------------ */
/* Grid detection                                                      */
/* ------------------------------------------------------------------ */

export interface GridSpec {
  /** Grid top-left corner in image pixels (relative to the cropped analysis region). */
  offsetX: number;
  offsetY: number;
  /** Pixel size of one grid cell (may be fractional, e.g. 9.64). */
  cellWidth: number;
  cellHeight: number;
  /** Number of columns. */
  cols: number;
  /** Number of rows. */
  rows: number;
}

export interface GridDetection extends GridSpec {
  /** 0–1 heuristic of how strongly periodic edges matched the detected grid. */
  confidence: number;
}

function edgeProfiles(image: RgbaImage): { ex: Float64Array; ey: Float64Array } {
  const { width: w, height: h, data } = image;
  // ex[x] = color change across the boundary between column x-1 and column x (x = 1..w-1).
  const ex = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 1; x < w; x++) {
      const i = row + x * 4;
      const j = i - 4;
      const a1 = data[i + 3]!;
      const a2 = data[j + 3]!;
      // Fully transparent neighbours create fake edges around cut-outs — skip them.
      if (a1 < 16 || a2 < 16) continue;
      ex[x]! += Math.abs(data[i]! - data[j]!) + Math.abs(data[i + 1]! - data[j + 1]!) + Math.abs(data[i + 2]! - data[j + 2]!);
    }
  }
  const ey = new Float64Array(h);
  for (let y = 1; y < h; y++) {
    const row = y * w * 4;
    const prev = row - w * 4;
    for (let x = 0; x < w; x++) {
      const i = row + x * 4;
      const j = prev + x * 4;
      const a1 = data[i + 3]!;
      const a2 = data[j + 3]!;
      if (a1 < 16 || a2 < 16) continue;
      ey[y]! += Math.abs(data[i]! - data[j]!) + Math.abs(data[i + 1]! - data[j + 1]!) + Math.abs(data[i + 2]! - data[j + 2]!);
    }
  }
  return { ex, ey };
}

interface AxisDetection {
  pitch: number;
  offset: number;
  confidence: number;
}

interface EdgePeak {
  pos: number;
  weight: number;
}

function latticeDistance(x: number, phase: number, pitch: number): number {
  const k = Math.round((x - phase) / pitch);
  return Math.abs(x - (phase + k * pitch));
}

function detectAxis(profile: Float64Array, len: number, minPitch: number, maxPitch: number): AxisDetection {
  const fallbackPitch = Math.max(minPitch, Math.min(maxPitch, len / 50));
  const fallback = (confidence = 0): AxisDetection => ({ pitch: fallbackPitch, offset: 0, confidence });

  // Smooth the edge profile a touch so antialiased/2px grid lines read as one peak.
  const p = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const a = profile[Math.max(0, i - 1)] ?? 0;
    const b = profile[i] ?? 0;
    const c = profile[Math.min(len - 1, i + 1)] ?? 0;
    p[i] = (a + 2 * b + c) / 4;
  }
  let maxVal = 0;
  for (let i = 1; i < len; i++) if (p[i]! > maxVal) maxVal = p[i]!;
  if (maxVal <= 0) return fallback();

  // 1) Collect edge peaks: local maxima above a noise floor, merging antialias rims
  //    that sit within ~2.5px of each other into a single weighted centroid.
  const threshold = maxVal * 0.12;
  const rawPeaks: EdgePeak[] = [];
  for (let i = 1; i < len - 1; i++) {
    const cur = p[i]!;
    if (cur < threshold) continue;
    if (cur < p[i - 1]! || cur < p[i + 1]!) continue;
    // Skip flat plateaus (keep only the first index of an equal run).
    if (cur === p[i - 1] && cur === p[i + 1]) continue;
    const prev = rawPeaks[rawPeaks.length - 1];
    if (prev && i - prev.pos <= 2.5) {
      // Merge antialias rim peaks around the same boundary.
      const w = prev.weight + cur;
      prev.pos = (prev.pos * prev.weight + i * cur) / w;
      prev.weight = Math.max(prev.weight, cur) + Math.min(prev.weight, cur) * 0.25;
    } else {
      rawPeaks.push({ pos: i, weight: cur });
    }
  }
  if (rawPeaks.length < 2) return fallback();

  // Keep at most 80 peaks (strongest) so noisy photos stay fast.
  let peaks = rawPeaks;
  if (peaks.length > 80) {
    peaks = [...peaks].sort((a, b) => b.weight - a.weight).slice(0, 80).sort((a, b) => a.pos - b.pos);
  }
  let totalWeight = 0;
  for (const pk of peaks) totalWeight += pk.weight;
  if (totalWeight <= 0) return fallback();

  // 2) Generate candidate pitches from distances between nearby edge peaks:
  //    every observed gap is an integer multiple of the cell pitch.
  const candidateSet = new Set<number>();
  const addCandidate = (value: number) => {
    if (!Number.isFinite(value)) return;
    if (value < minPitch || value > maxPitch) return;
    candidateSet.add(Math.round(value * 1000) / 1000);
  };
  addCandidate(fallbackPitch);
  for (let i = 0; i < peaks.length; i++) {
    for (let j = i + 1; j < Math.min(peaks.length, i + 6); j++) {
      const diff = peaks[j]!.pos - peaks[i]!.pos;
      if (diff < minPitch) continue;
      const maxM = Math.min(12, Math.floor(diff / minPitch));
      for (let m = 1; m <= maxM; m++) addCandidate(diff / m);
    }
  }
  if (candidateSet.size === 0) return fallback();

  // 3) Fit a lattice to the peaks for each candidate pitch. Pick the pitch that
  //    explains the largest share of edge weight; ties prefer the coarser lattice.
  interface Fit {
    pitch: number;
    phase: number;
    score: number;
    intervals: number;
  }
  const fitLattice = (posWeight: EdgePeak[], p0: number, phase0: number, tol: number): Fit | null => {
    let pitch = p0;
    let phase = phase0;
    let matched: EdgePeak[] = [];
    let sumW = 0;
    for (let pass = 0; pass < 3; pass++) {
      matched = [];
      sumW = 0;
      for (const pk of posWeight) {
        if (latticeDistance(pk.pos, phase, pitch) <= tol) {
          matched.push(pk);
          sumW += pk.weight;
        }
      }
      if (matched.length < 2) return null;
      // Least-squares fit pos = phase + k·pitch over matched peaks.
      let sw = 0;
      let sk = 0;
      let sy = 0;
      let skk = 0;
      let sky = 0;
      for (const pk of matched) {
        const k = Math.round((pk.pos - phase) / pitch);
        sw += pk.weight;
        sk += pk.weight * k;
        sy += pk.weight * pk.pos;
        skk += pk.weight * k * k;
        sky += pk.weight * k * pk.pos;
      }
      const denom = sw * skk - sk * sk;
      if (denom <= 1e-9) break;
      const slope = (sw * sky - sk * sy) / denom;
      const intercept = (sy - slope * sk) / sw;
      if (!Number.isFinite(slope) || slope < minPitch * 0.75 || slope > maxPitch * 1.25) return null;
      const nextPhase = intercept;
      const changed = Math.abs(slope - pitch) > 1e-5 || Math.abs(nextPhase - phase) > 1e-4;
      pitch = slope;
      phase = nextPhase;
      if (!changed) break;
    }
    // Final match count with a tight tolerance.
    let finalW = 0;
    let minPos = Infinity;
    let maxPos = -Infinity;
    let count = 0;
    for (const pk of posWeight) {
      if (latticeDistance(pk.pos, phase, pitch) <= tol) {
        finalW += pk.weight;
        count++;
        if (pk.pos < minPos) minPos = pk.pos;
        if (pk.pos > maxPos) maxPos = pk.pos;
      }
    }
    if (count < 2) return null;
    return { pitch, phase, score: finalW / totalWeight, intervals: (maxPos - minPos) / pitch };
  };

  const anchors = [...peaks].sort((a, b) => b.weight - a.weight).slice(0, 14);
  let best: Fit | null = null;
  for (const cand of candidateSet) {
    for (const anchor of anchors) {
      const phase0 = anchor.pos - cand * Math.round(anchor.pos / cand);
      const fit = fitLattice(peaks, cand, phase0, 0.95);
      if (!fit) continue;
      const fitTol = fitLattice(peaks, fit.pitch, fit.phase, 0.8) ?? fit;
      if (!best) {
        best = fitTol;
        continue;
      }
      const better = fitTol.score > best.score + 1e-6;
      const nearTie = Math.abs(fitTol.score - best.score) <= 0.012;
      // Among lattices that explain the same peaks, prefer the coarser one
      // (e.g. 12px cells over its 6px sub-lattice) when it spans several cells.
      const coarserTie = nearTie && fitTol.intervals >= 2 && fitTol.pitch > best.pitch * 1.05;
      const finerButClearer = fitTol.score > best.score + 0.03 && fitTol.pitch < best.pitch;
      if (better || coarserTie || finerButClearer) best = fitTol;
    }
  }

  if (!best || best.score < 0.55) return fallback(best?.score ?? 0);
  let pitch = best.pitch;
  if (pitch > maxPitch * 1.25) pitch = Math.min(maxPitch, pitch);
  let phase = best.phase % pitch;
  // Cell edges sit at phase + k·pitch. Normalize the first cell edge to
  // [-pitch/2, pitch/2) so cell 0 covers the left edge of the image instead of
  // skipping a whole cell (a tiny negative offset means the grid starts just left of x=0).
  if (phase >= pitch / 2) phase -= pitch;
  if (phase < -pitch / 2) phase += pitch;
  return { pitch, offset: phase, confidence: Math.max(0, Math.min(1, best.score)) };
}

export interface DetectGridOptions {
  /** Maximum columns/rows to suggest (default 200, the chart limit). */
  maxSide?: number;
  /** Smallest cell pitch to consider in pixels (default 2). */
  minCell?: number;
  /** Largest cell pitch to consider in pixels (default min(image side)/3, at most 160). */
  maxCell?: number;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/**
 * Auto-suggest a uniform grid for an image by finding the strongest periodic
 * lattice of color-change edges (works for pixel art, gridded mockups and photos).
 * Offsets and pitch are fractional so large grids (e.g. 50 × 9.64px) stay aligned.
 */
export function detectGrid(image: RgbaImage, opts: DetectGridOptions = {}): GridDetection {
  if (!image || image.width < 2 || image.height < 2) {
    throw new ChartError('Image is too small to detect a grid (need at least 2×2 pixels).');
  }
  const maxSide = Math.max(4, Math.min(LIMITS.maxSide, opts.maxSide ?? LIMITS.maxSide));
  const { width: w, height: h } = image;
  const { ex, ey } = edgeProfiles(image);
  const minX = Math.max(opts.minCell ?? 2, w / (maxSide + 0.5));
  const minY = Math.max(opts.minCell ?? 2, h / (maxSide + 0.5));
  const maxX = Math.max(minX + 1, Math.min(opts.maxCell ?? 160, Math.floor(w / 3)));
  const maxY = Math.max(minY + 1, Math.min(opts.maxCell ?? 160, Math.floor(h / 3)));
  const ax = detectAxis(ex, w, Math.min(minX, maxX), maxX);
  const ay = detectAxis(ey, h, Math.min(minY, maxY), maxY);

  let offsetX = ax.offset;
  let offsetY = ay.offset;
  let cellWidth = ax.pitch;
  let cellHeight = ay.pitch;
  // Number of cells that cover the image from the first cell edge at/before x=0.
  let cols = Math.max(1, Math.round((w - offsetX) / cellWidth));
  let rows = Math.max(1, Math.round((h - offsetY) / cellHeight));
  if (cols > maxSide) {
    cols = maxSide;
    cellWidth = (w - offsetX) / cols;
  }
  if (rows > maxSide) {
    rows = maxSide;
    cellHeight = (h - offsetY) / rows;
  }
  // Avoid tiny floating-point offsets that are really zero.
  if (Math.abs(offsetX) < 0.05) offsetX = 0;
  if (Math.abs(offsetY) < 0.05) offsetY = 0;
  return {
    offsetX: round4(offsetX),
    offsetY: round4(offsetY),
    cellWidth: round4(cellWidth),
    cellHeight: round4(cellHeight),
    cols,
    rows,
    confidence: round4(Math.min(ax.confidence, ay.confidence)),
  };
}

/* ------------------------------------------------------------------ */
/* Background & palette detection                                      */
/* ------------------------------------------------------------------ */

export interface AnalyzeImageOptions {
  /** Explicit grid (aliases: cols/rows map to chart width/height). Omitted fields come from detectGrid(). */
  grid?: Partial<GridSpec>;
  /** Sampling strategy: majority of all pixels in the cell (default) or only the center pixel. */
  sample?: 'majority' | 'center';
  /** Maximum number of colors to detect when no target palette is supplied (default 12). */
  maxColors?: number;
  /**
   * Image clarity (0–100, default 0). Higher values merge subtle gradients and near-identical
   * shades into one color so noisy cells do not split into extra colors.
   */
  clarity?: number;
  /** Target palette to quantize into. When omitted, colors are detected from the image. */
  palette?: Array<{ id?: string; name?: string; hex: string; symbol?: string }>;
  /**
   * Background handling: "auto" (default) samples the border color and turns matching pixels
   * into empty cells; "none" keeps the background as a color; or pass a hex color to remove.
   */
  background?: 'auto' | 'none' | string;
  /** RGB distance tolerance for background removal (0–442, default 36). */
  backgroundTolerance?: number;
  /** Alpha below this value counts as transparent/empty (default 16). */
  alphaThreshold?: number;
  /** Optional crop rectangle in source pixels; everything else is relative to the crop. */
  crop?: Partial<ImageCrop>;
}

export interface ImportAnalysis {
  /** Optional title carried by the source (e.g. the SVG <title>). */
  title?: string;
  /** Chart columns (alias of grid.cols). */
  width: number;
  /** Chart rows (alias of grid.rows). */
  height: number;
  grid: GridSpec;
  palette: PaletteColor[];
  cells: number[][];
  /** One string per row using palette symbols; "." = empty. */
  symbolRows: string[];
  /** Background color removed (or detected), or null when background is kept. */
  background: string | null;
  stats: {
    totalCells: number;
    filledCells: number;
    emptyCells: number;
    colorsUsed: number;
    colorCounts: number[];
  };
}

function validateGridSpec(grid: GridSpec, image: RgbaImage): GridSpec {
  const { cols, rows } = grid;
  if (!Number.isInteger(cols) || cols < 1 || cols > LIMITS.maxSide) {
    throw new ChartError(`Grid columns must be a whole number from 1 to ${LIMITS.maxSide} (got ${JSON.stringify(cols)}).`);
  }
  if (!Number.isInteger(rows) || rows < 1 || rows > LIMITS.maxSide) {
    throw new ChartError(`Grid rows must be a whole number from 1 to ${LIMITS.maxSide} (got ${JSON.stringify(rows)}).`);
  }
  for (const [label, value] of [
    ['cellWidth', grid.cellWidth],
    ['cellHeight', grid.cellHeight],
  ] as const) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new ChartError(`${label} must be a positive number of pixels (got ${JSON.stringify(value)}).`);
    }
  }
  for (const [label, value] of [
    ['offsetX', grid.offsetX],
    ['offsetY', grid.offsetY],
  ] as const) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new ChartError(`${label} must be a number of pixels (got ${JSON.stringify(value)}).`);
    }
  }
  if (grid.offsetX >= image.width || grid.offsetY >= image.height) {
    throw new ChartError('Grid offset is outside the image. Move offsetX/offsetY back inside the image bounds.');
  }
  return grid;
}

function resolveGrid(image: RgbaImage, partial?: Partial<GridSpec>): GridSpec {
  const detected = detectGrid(image);
  const offsetX = partial?.offsetX ?? detected.offsetX;
  const offsetY = partial?.offsetY ?? detected.offsetY;
  let cellWidth: number;
  let cellHeight: number;
  let cols: number;
  let rows: number;

  if (partial?.cols !== undefined) {
    cols = partial.cols;
    cellWidth = partial.cellWidth ?? (image.width - offsetX) / cols;
  } else if (partial?.cellWidth !== undefined) {
    cellWidth = partial.cellWidth;
    cols = Math.max(1, Math.min(LIMITS.maxSide, Math.round((image.width - offsetX) / cellWidth)));
  } else {
    cellWidth = detected.cellWidth;
    cols = detected.cols;
  }

  if (partial?.rows !== undefined) {
    rows = partial.rows;
    cellHeight = partial.cellHeight ?? (image.height - offsetY) / rows;
  } else if (partial?.cellHeight !== undefined) {
    cellHeight = partial.cellHeight;
    rows = Math.max(1, Math.min(LIMITS.maxSide, Math.round((image.height - offsetY) / cellHeight)));
  } else {
    cellHeight = detected.cellHeight;
    rows = detected.rows;
  }

  return validateGridSpec({ offsetX, offsetY, cellWidth, cellHeight, cols, rows }, image);
}

interface BgInfo {
  rgb: Rgb;
  hex: string;
}

function detectBackgroundColor(image: RgbaImage): BgInfo | null {
  const { width: w, height: h, data } = image;
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  const add = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (data[i + 3]! < 16) return;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const cur = buckets.get(key);
    if (cur) {
      cur.r += r;
      cur.g += g;
      cur.b += b;
      cur.n++;
    } else buckets.set(key, { r, g, b, n: 1 });
  };
  const stepX = Math.max(1, Math.floor(w / 256));
  const stepY = Math.max(1, Math.floor(h / 256));
  for (let x = 0; x < w; x += stepX) {
    add(x, 0);
    add(x, h - 1);
  }
  for (let y = 0; y < h; y += stepY) {
    add(0, y);
    add(w - 1, y);
  }
  let best: { r: number; g: number; b: number; n: number } | null = null;
  for (const b of buckets.values()) if (!best || b.n > best.n) best = b;
  if (!best) return null;
  // Refine using the average of all border pixels close to the mode.
  const mode: Rgb = [best.r / best.n, best.g / best.n, best.b / best.n];
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sn = 0;
  const collect = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    if (data[i + 3]! < 16) return;
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    if (colorDistSq(r, g, b, mode[0], mode[1], mode[2]) <= 24 * 24) {
      sr += r;
      sg += g;
      sb += b;
      sn++;
    }
  };
  for (let x = 0; x < w; x += stepX) {
    collect(x, 0);
    collect(x, h - 1);
  }
  for (let y = 0; y < h; y += stepY) {
    collect(0, y);
    collect(w - 1, y);
  }
  const rgb: Rgb = sn > 0 ? [sr / sn, sg / sn, sb / sn] : mode;
  return { rgb, hex: rgbToHex(rgb) };
}

interface ColorBucket {
  key: number;
  r: number;
  g: number;
  b: number;
  n: number;
}

interface HistogramData {
  hist: Map<number, ColorBucket>;
  spatialEdges: Map<number, number>;
}

function addSpatialEdge(spatialEdges: Map<number, number>, k1: number, k2: number): void {
  if (k1 < 0 || k2 < 0 || k1 === k2) return;
  const packed = packBucketEdge(k1, k2);
  spatialEdges.set(packed, (spatialEdges.get(packed) ?? 0) + 1);
}

function collectHistogram(
  image: RgbaImage,
  grid: GridSpec,
  alphaThreshold: number,
  bg: BgInfo | null,
  bgTolSq: number,
): HistogramData {
  const { width: w, height: h, data } = image;
  const hist = new Map<number, ColorBucket>();
  const spatialEdges = new Map<number, number>();
  // Sample at most ~256 pixels per cell so huge uploads stay fast.
  const cw = Math.max(1, Math.ceil(grid.cellWidth));
  const ch = Math.max(1, Math.ceil(grid.cellHeight));
  const stride = Math.max(1, Math.floor(Math.sqrt((cw * ch) / 256)));
  const cellKeys = new Int32Array(grid.rows * grid.cols).fill(-1);
  const prevRowSampleKeys = new Int32Array(256).fill(-1);

  for (let r = 0; r < grid.rows; r++) {
    const y0 = Math.max(0, Math.floor(grid.offsetY + r * grid.cellHeight));
    const y1 = Math.min(h, Math.ceil(grid.offsetY + (r + 1) * grid.cellHeight));
    for (let c = 0; c < grid.cols; c++) {
      const x0 = Math.max(0, Math.floor(grid.offsetX + c * grid.cellWidth));
      const x1 = Math.min(w, Math.ceil(grid.offsetX + (c + 1) * grid.cellWidth));
      let cr = 0;
      let cg = 0;
      let cb = 0;
      let cn = 0;
      let firstRowInCell = true;

      for (let y = y0; y < y1; y += stride) {
        let prevXKey = -1;
        let xi = 0;
        for (let x = x0; x < x1; x += stride) {
          const i = (y * w + x) * 4;
          if (data[i + 3]! < alphaThreshold) {
            prevXKey = -1;
            if (xi < prevRowSampleKeys.length) prevRowSampleKeys[xi] = -1;
            xi++;
            continue;
          }
          const rr = data[i]!;
          const gg = data[i + 1]!;
          const bb = data[i + 2]!;
          if (bg && colorDistSq(rr, gg, bb, bg.rgb[0], bg.rgb[1], bg.rgb[2]) <= bgTolSq) {
            prevXKey = -1;
            if (xi < prevRowSampleKeys.length) prevRowSampleKeys[xi] = -1;
            xi++;
            continue;
          }
          const key = ((rr >> 3) << 10) | ((gg >> 3) << 5) | (bb >> 3);
          const cur = hist.get(key);
          if (cur) {
            cur.r += rr;
            cur.g += gg;
            cur.b += bb;
            cur.n++;
          } else hist.set(key, { key, r: rr, g: gg, b: bb, n: 1 });
          cr += rr;
          cg += gg;
          cb += bb;
          cn++;

          if (prevXKey >= 0) addSpatialEdge(spatialEdges, prevXKey, key);
          if (!firstRowInCell && xi < prevRowSampleKeys.length && prevRowSampleKeys[xi]! >= 0) {
            addSpatialEdge(spatialEdges, prevRowSampleKeys[xi]!, key);
          }
          prevXKey = key;
          if (xi < prevRowSampleKeys.length) prevRowSampleKeys[xi] = key;
          xi++;
        }
        firstRowInCell = false;
      }

      if (cn > 0) {
        const mr = Math.round(cr / cn);
        const mg = Math.round(cg / cn);
        const mb = Math.round(cb / cn);
        const ck = ((mr >> 3) << 10) | ((mg >> 3) << 5) | (mb >> 3);
        const cellIdx = r * grid.cols + c;
        cellKeys[cellIdx] = ck;
        if (c > 0) addSpatialEdge(spatialEdges, cellKeys[cellIdx - 1]!, ck);
        if (r > 0) addSpatialEdge(spatialEdges, cellKeys[cellIdx - grid.cols]!, ck);
      }
    }
  }
  return { hist, spatialEdges };
}

interface Cluster {
  r: number;
  g: number;
  b: number;
  n: number;
}

function detectColorClusters(
  hist: Map<number, ColorBucket>,
  spatialEdges: Map<number, number>,
  maxColors: number,
  clarity = 0,
): Cluster[] {
  const buckets = [...hist.values()].sort((a, b) => b.n - a.n);
  if (buckets.length === 0) return [];

  const samples = buckets.slice(0, 1536).map((b) => {
    const r = b.r / b.n;
    const g = b.g / b.n;
    const bVal = b.b / b.n;
    return { key: b.key, r, g, b: bVal, lab: rgbToLab(r, g, bVal), weight: b.n };
  });
  let totalWeight = 0;
  for (const s of samples) totalWeight += s.weight;

  // Step 1: Detect and consolidate smooth spatial gradients and near-identical shades in CIE Lab.
  const clarityNorm = Math.max(0, Math.min(1, clarity / 100));
  const consolidated = consolidateGradientBuckets(samples, spatialEdges, clarity, 5.0);
  if (consolidated.length === 0) return [];

  // Step 2: Select up to `maxColors` diverse centroids via frequency-weighted farthest-point seeding.
  const seedTarget = Math.min(maxColors, consolidated.length);
  const seedIndices: number[] = [0];
  while (seedIndices.length < seedTarget) {
    let bestIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < consolidated.length; i++) {
      const c = consolidated[i]!;
      let minD = Number.POSITIVE_INFINITY;
      for (const si of seedIndices) {
        const d = labDistSq(c.lab, consolidated[si]!.lab);
        if (d < minD) minD = d;
      }
      if (minD <= 1e-6) continue;
      const score = minD * Math.sqrt(c.weight);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    seedIndices.push(bestIdx);
  }

  const centers: Lab[] = seedIndices.map((idx) => [...consolidated[idx]!.lab] as Lab);
  const seedMeta = seedIndices.map((idx) => consolidated[idx]!);

  // Step 3: Perceptual Lab K-means refinement weighted by pixel counts.
  const assign = new Int32Array(samples.length);
  for (let iter = 0; iter < 8; iter++) {
    let changed = false;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i]!;
      let best = 0;
      let bestD = Infinity;
      for (let k = 0; k < centers.length; k++) {
        const d = labDistSq(s.lab, centers[k]!);
        if (d < bestD) {
          bestD = d;
          best = k;
        }
      }
      if (assign[i] !== best) {
        assign[i] = best;
        changed = true;
      }
    }
    if (!changed && iter > 0) break;

    const sumL = new Float64Array(centers.length);
    const sumA = new Float64Array(centers.length);
    const sumB = new Float64Array(centers.length);
    const sumW = new Float64Array(centers.length);
    for (let i = 0; i < samples.length; i++) {
      const k = assign[i]!;
      const s = samples[i]!;
      sumL[k]! += s.lab[0] * s.weight;
      sumA[k]! += s.lab[1] * s.weight;
      sumB[k]! += s.lab[2] * s.weight;
      sumW[k]! += s.weight;
    }
    for (let k = 0; k < centers.length; k++) {
      const w = sumW[k]!;
      if (w > 0) centers[k] = [sumL[k]! / w, sumA[k]! / w, sumB[k]! / w];
    }
  }

  const rawClusters: Array<{ r: number; g: number; b: number; n: number; lab: Lab; gradScore: number }> = [];
  for (let k = 0; k < centers.length; k++) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sn = 0;
    for (let i = 0; i < samples.length; i++) {
      if (assign[i] !== k) continue;
      const s = samples[i]!;
      sr += s.r * s.weight;
      sg += s.g * s.weight;
      sb += s.b * s.weight;
      sn += s.weight;
    }
    if (sn > 0) {
      rawClusters.push({
        r: sr,
        g: sg,
        b: sb,
        n: sn,
        lab: rgbToLab(sr / sn, sg / sn, sb / sn),
        gradScore: seedMeta[k]!.gradScore,
      });
    }
  }
  rawClusters.sort((a, b) => b.n - a.n);

  // Step 4: Post-K-means perceptual close merge when clarity > 0 so drifting gradient stops consolidate cleanly.
  const refined = clarityNorm > 0 ? [] as typeof rawClusters : rawClusters;
  if (clarityNorm > 0) {
    const postRadiusSq = (3 + clarityNorm * 14) ** 2;
    for (const c of rawClusters) {
      let target: (typeof rawClusters)[number] | null = null;
      let bestD = postRadiusSq;
      for (const m of refined) {
        const d = gradientLabDistSq(c.lab, m.lab, clarityNorm);
        if (d <= bestD) {
          bestD = d;
          target = m;
        }
      }
      if (target) {
        target.r += c.r;
        target.g += c.g;
        target.b += c.b;
        target.n += c.n;
        target.gradScore = Math.max(target.gradScore, c.gradScore);
        target.lab = rgbToLab(target.r / target.n, target.g / target.n, target.b / target.n);
      } else {
        refined.push({ ...c });
      }
    }
    refined.sort((a, b) => b.n - a.n);
  }

  // Step 5: Prune anti-aliasing / gradient tail fringes while preserving crisp high-contrast accent details.
  const hardFloor = totalWeight * 0.0008;
  const minShare = totalWeight * (0.002 + clarityNorm * 0.018);
  const kept: Cluster[] = [];
  const keptLabs: Lab[] = [];
  for (const c of refined) {
    if (c.n >= minShare) {
      kept.push({ r: c.r, g: c.g, b: c.b, n: c.n });
      keptLabs.push(c.lab);
      continue;
    }
    if (c.n < hardFloor) continue;
    let minLabDistSq = Infinity;
    for (const kl of keptLabs) {
      const d = labDistSq(c.lab, kl);
      if (d < minLabDistSq) minLabDistSq = d;
    }
    // Keep small crisp non-gradient accents that contrast clearly with existing palette colors.
    if (minLabDistSq > 26 * 26 && c.gradScore <= 0.35) {
      kept.push({ r: c.r, g: c.g, b: c.b, n: c.n });
      keptLabs.push(c.lab);
    }
  }

  const finalList = kept.slice(0, maxColors);
  if (finalList.length > 0) return finalList;
  const fallback = refined[0];
  return fallback ? [{ r: fallback.r, g: fallback.g, b: fallback.b, n: fallback.n }] : [];
}

interface PaletteMatcher {
  paletteRgb: Rgb[];
  paletteLab: Lab[];
  paletteLab65: Lab65[];
  lut: Int16Array | null;
}

function createPaletteMatcher(paletteRgb: Rgb[]): PaletteMatcher {
  const paletteLab = paletteRgb.map(([r, g, b]) => rgbToLab(r, g, b));
  const paletteLab65 = paletteRgb.map(([r, g, b]) => rgbToLab65(r, g, b));
  let minRgbDistSq = Infinity;
  for (let i = 0; i < paletteRgb.length; i++) {
    for (let j = i + 1; j < paletteRgb.length; j++) {
      const d = colorDistSq(
        paletteRgb[i]![0],
        paletteRgb[i]![1],
        paletteRgb[i]![2],
        paletteRgb[j]![0],
        paletteRgb[j]![1],
        paletteRgb[j]![2],
      );
      if (d < minRgbDistSq) minRgbDistSq = d;
    }
  }
  const lut = paletteRgb.length > 0 && minRgbDistSq > 256 ? new Int16Array(32768).fill(-2) : null;
  return { paletteRgb, paletteLab, paletteLab65, lut };
}

function pixelToCellVote(
  image: RgbaImage,
  x: number,
  y: number,
  alphaThreshold: number,
  bg: BgInfo | null,
  bgTolSq: number,
  matcher: PaletteMatcher,
): number {
  const i = (y * image.width + x) * 4;
  const data = image.data;
  if (data[i + 3]! < alphaThreshold) return -1;
  const r = data[i]!;
  const g = data[i + 1]!;
  const b = data[i + 2]!;
  if (bg && colorDistSq(r, g, b, bg.rgb[0], bg.rgb[1], bg.rgb[2]) <= bgTolSq) return -1;
  const { paletteLab65, lut } = matcher;
  if (paletteLab65.length === 0) return -1;
  if (lut) {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const cached = lut[key]!;
    if (cached >= 0) return cached;
    const lab = rgbToLab65(r, g, b);
    let best = 0;
    let bestD = Infinity;
    for (let k = 0; k < paletteLab65.length; k++) {
      const d = ciede2000Distance(lab, paletteLab65[k]!);
      if (d < bestD) {
        bestD = d;
        best = k;
      }
    }
    lut[key] = best;
    return best;
  }
  const lab = rgbToLab65(r, g, b);
  let best = 0;
  let bestD = Infinity;
  for (let k = 0; k < paletteLab65.length; k++) {
    const d = ciede2000Distance(lab, paletteLab65[k]!);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/**
 * Analyze an image into a chart grid: detect or use the supplied grid, find the
 * dominant colors, turn background pixels into empty cells and classify each cell.
 * Pure function shared by the API, the web editor and tests.
 */
export function analyzeImage(source: RgbaImage, options: AnalyzeImageOptions = {}): ImportAnalysis {
  if (!source || !source.width || !source.height || source.data.length < source.width * source.height * 4) {
    throw new ChartError('Image pixel data is missing or malformed.');
  }
  if (options.crop) source = cropRgba(source, options.crop);
  const grid = resolveGrid(source, options.grid);

  const sample = options.sample ?? 'majority';
  if (sample !== 'majority' && sample !== 'center') {
    throw new ChartError('sample must be "majority" or "center".');
  }
  const alphaThreshold = Math.max(0, Math.min(255, Math.round(options.alphaThreshold ?? 16)));
  const bgTolerance = Math.max(0, Math.min(442, Number(options.backgroundTolerance ?? 36)));
  const bgTolSq = bgTolerance * bgTolerance;
  const backgroundMode = options.background ?? 'auto';
  if (backgroundMode !== 'auto' && backgroundMode !== 'none') normalizeHex(backgroundMode);
  const maxColors = Math.max(1, Math.min(LIMITS.maxPalette, Math.round(options.maxColors ?? 12)));
  const clarity = Math.max(0, Math.min(100, Number.isFinite(options.clarity) ? Number(options.clarity) : 0));

  let bg: BgInfo | null = null;
  if (backgroundMode === 'auto') bg = detectBackgroundColor(source);
  else if (backgroundMode !== 'none') {
    const hex = normalizeHex(backgroundMode);
    bg = { hex, rgb: hexToRgb(hex) };
  }

  const target =
    options.palette && options.palette.length > 0
      ? finalizePalette(
          options.palette.map((c) => ({
            id: c.id,
            name: c.name?.trim() || describeColor(c.hex),
            hex: c.hex,
            symbol: c.symbol,
          })),
        )
      : null;

  let paletteColors: PaletteColor[];
  if (target) {
    paletteColors = target;
  } else {
    const { hist, spatialEdges } = collectHistogram(source, grid, alphaThreshold, bg, bgTolSq);
    const clusters = detectColorClusters(hist, spatialEdges, maxColors, clarity);
    if (clusters.length === 0) {
      paletteColors = finalizePalette([{ name: 'Gray', hex: '#9e9e9e' }]);
    } else {
      const nameCounts = new Map<string, number>();
      paletteColors = finalizePalette(
        clusters.map((c) => {
          const hex = rgbToHex([c.r / c.n, c.g / c.n, c.b / c.n]);
          const base = describeColor(hex);
          const seen = (nameCounts.get(base) ?? 0) + 1;
          nameCounts.set(base, seen);
          return { name: seen === 1 ? base : `${base} ${seen}`, hex };
        }),
      );
    }
  }
  const paletteRgb = paletteColors.map((c) => hexToRgb(c.hex));
  const paletteMatcher = createPaletteMatcher(paletteRgb);

  const cells: number[][] = [];
  for (let r = 0; r < grid.rows; r++) {
    const row: number[] = [];
    const y0 = Math.max(0, Math.floor(grid.offsetY + r * grid.cellHeight));
    const y1 = Math.min(source.height, Math.ceil(grid.offsetY + (r + 1) * grid.cellHeight));
    for (let c = 0; c < grid.cols; c++) {
      const x0 = Math.max(0, Math.floor(grid.offsetX + c * grid.cellWidth));
      const x1 = Math.min(source.width, Math.ceil(grid.offsetX + (c + 1) * grid.cellWidth));
      let result = -1;
      if (x0 < x1 && y0 < y1) {
        if (sample === 'center') {
          // Nearest-center sampling: classify the pixel under the cell's midpoint.
          const cx = Math.max(x0, Math.min(x1 - 1, Math.floor(grid.offsetX + (c + 0.5) * grid.cellWidth)));
          const cy = Math.max(y0, Math.min(y1 - 1, Math.floor(grid.offsetY + (r + 0.5) * grid.cellHeight)));
          result = pixelToCellVote(source, cx, cy, alphaThreshold, bg, bgTolSq, paletteMatcher);
        } else {
          // Majority-area sampling: classify every (sub)sampled pixel in the cell and take the mode.
          const area = (x1 - x0) * (y1 - y0);
          const stride = Math.max(1, Math.floor(Math.sqrt(area / 256)));
          const votes = new Array<number>(paletteRgb.length + 1).fill(0);
          let total = 0;
          for (let y = y0; y < y1; y += stride) {
            for (let x = x0; x < x1; x += stride) {
              const idx = pixelToCellVote(source, x, y, alphaThreshold, bg, bgTolSq, paletteMatcher);
              votes[idx + 1]!++;
              total++;
            }
          }
          const emptyCount = votes[0]!;
          let bestCount = 0;
          let bestIdx = 0;
          for (let k = 0; k < paletteRgb.length; k++) {
            if (votes[k + 1]! > bestCount) {
              bestCount = votes[k + 1]!;
              bestIdx = k;
            }
          }
          // Strict majority wins; ties go to empty (half-covered edge cells stay empty).
          if (total > 0 && bestCount > emptyCount && bestCount > 0) result = bestIdx;
        }
      }
      row.push(result);
    }
    cells.push(row);
  }

  // For detected palettes, keep only colors actually used and order them by stitch count.
  if (!target) {
    const counts = new Array<number>(paletteColors.length).fill(0);
    for (const row of cells) for (const v of row) if (v >= 0) counts[v]!++;
    const used = paletteColors
      .map((color, index) => ({ color, count: counts[index]!, index }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => b.count - a.count);
    if (used.length === 0) {
      paletteColors = finalizePalette([{ name: 'Gray', hex: '#9e9e9e' }]);
    } else {
      const remap = new Map<number, number>();
      used.forEach((entry, newIndex) => remap.set(entry.index, newIndex));
      for (const row of cells) {
        for (let c = 0; c < row.length; c++) {
          const v = row[c]!;
          if (v >= 0) row[c] = remap.get(v) ?? -1;
        }
      }
      paletteColors = finalizePalette(
        used.map((entry) => ({
          name: entry.color.name,
          hex: entry.color.hex,
          id: entry.color.id,
          symbol: entry.color.symbol,
        })),
      );
    }
  }

  const finalCounts = new Array<number>(paletteColors.length).fill(0);
  let filled = 0;
  for (const row of cells) {
    for (const v of row) {
      if (v >= 0 && v < finalCounts.length) {
        finalCounts[v]!++;
        filled++;
      }
    }
  }
  const symbolRows = cells.map((row) => row.map((v) => (v >= 0 && v < paletteColors.length ? paletteColors[v]!.symbol : '.')).join(''));
  return {
    width: grid.cols,
    height: grid.rows,
    grid,
    palette: paletteColors,
    cells,
    symbolRows,
    background: bg ? bg.hex : null,
    stats: {
      totalCells: grid.cols * grid.rows,
      filledCells: filled,
      emptyCells: grid.cols * grid.rows - filled,
      colorsUsed: finalCounts.filter((n) => n > 0).length,
      colorCounts: finalCounts,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Alias helper for API/MCP input                                      */
/* ------------------------------------------------------------------ */

/** Normalize API input where `cols`/`rows` may be passed as `width`/`height`. */
export function gridFromInput(input: {
  offsetX?: number;
  offsetY?: number;
  cellWidth?: number;
  cellHeight?: number;
  cols?: number;
  rows?: number;
  width?: number;
  height?: number;
  grid?: Partial<GridSpec>;
}): Partial<GridSpec> | undefined {
  const g = input.grid ?? {};
  const out: Partial<GridSpec> = {
    offsetX: g.offsetX ?? input.offsetX,
    offsetY: g.offsetY ?? input.offsetY,
    cellWidth: g.cellWidth ?? input.cellWidth,
    cellHeight: g.cellHeight ?? input.cellHeight,
    cols: g.cols ?? input.cols ?? input.width,
    rows: g.rows ?? input.rows ?? input.height,
  };
  for (const key of Object.keys(out) as Array<keyof GridSpec>) {
    if (out[key] === undefined) delete out[key];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/* ------------------------------------------------------------------ */
/* Multi-part detection                                                */
/* ------------------------------------------------------------------ */

export interface PartRegion {
  /** Stable id used inside import proposals, e.g. "part-1". */
  id: string;
  /** Suggested display label ("Part 1", "Part 2", …). */
  label: string;
  /** Crop rectangle in source image pixels (x, y, width, height). */
  crop: ImageCrop;
  /** Grid relative to the crop rectangle. */
  grid: GridSpec;
  /** 0–1 heuristic confidence for the region's periodic grid. */
  confidence: number;
}

export interface DetectPartsOptions {
  /** Minimum height in pixels for a band to be proposed as a part. */
  minBandHeight?: number;
  /** Maximum number of proposed parts (default 6). */
  maxParts?: number;
  /** Minimum grid confidence (default 0.05). */
  minConfidence?: number;
  /**
   * Minimum average colour purity (0–1) inside occupied cells. Irregular, textured
   * regions (like a pom-pom or a photo) are rejected below this threshold (default 0.68).
   */
  minPurity?: number;
}

interface CellProbe {
  /** Fraction of sampled pixels that differ from the detected background. */
  content: number;
  /** Fraction of non-background pixels close to the cell's average colour. */
  purity: number;
}

/**
 * Propose stitch regions ("parts") inside a mockup image.
 *
 * Garment mockups often stack bands with *different* cell gauges (e.g. a 50-column cap
 * body above an 80-column cuff). A single grid cannot represent both, so this detector
 * looks for horizontal bands whose dominant horizontal cell pitch differs, fits each
 * band's own grid, expands it over the full consistent cells and trims it to occupied
 * columns. The result is a reviewable proposal — callers should let users confirm and
 * adjust crops, grids and palettes before saving.
 */
export function detectParts(image: RgbaImage, opts: DetectPartsOptions = {}): PartRegion[] {
  if (!image || image.width < 8 || image.height < 8) return [];
  const { width: w, height: h, data } = image;
  const minBandHeight = Math.max(6, Math.round(opts.minBandHeight ?? Math.max(10, Math.min(32, h * 0.07))));
  const maxParts = Math.max(1, Math.min(12, Math.round(opts.maxParts ?? 6)));
  const minConfidence = Math.max(0, Math.min(1, opts.minConfidence ?? 0.05));
  const minPurity = Math.max(0, Math.min(1, opts.minPurity ?? 0.72));
  const bg = detectBackgroundColor(image);
  const bgTolSq = 36 * 36;

  // 1) Per-row run lengths between consecutive colour-change edges.
  //    Cell boundaries produce gaps that are multiples of the cell pitch; taking the
  //    smallest significant gap histogram peak over a vertical window recovers the pitch.
  const MAX_GAP = 80;
  const gapsByRow: number[][] = new Array(h);
  for (let y = 0; y < h; y++) {
    const gaps: number[] = [];
    let prevEdgeX = -1;
    let inEdge = false;
    for (let x = 1; x < w; x++) {
      const i = (y * w + x) * 4;
      const j = i - 4;
      let edge = false;
      if (data[i + 3]! >= 16 && data[j + 3]! >= 16) {
        const d =
          Math.abs(data[i]! - data[j]!) +
          Math.abs(data[i + 1]! - data[j + 1]!) +
          Math.abs(data[i + 2]! - data[j + 2]!);
        if (d > 48) edge = true;
      }
      if (edge && !inEdge) {
        if (prevEdgeX >= 0) {
          const gap = x - prevEdgeX;
          if (gap >= 4 && gap <= MAX_GAP) gaps.push(gap);
        }
        prevEdgeX = x;
      }
      inEdge = edge;
    }
    gapsByRow[y] = gaps;
  }

  const half = Math.max(12, Math.min(28, Math.round(h * 0.025)));
  const hist = new Float64Array(MAX_GAP + 2);
  const addRow = (y: number, delta: number) => {
    for (const d of gapsByRow[y]!) hist[d]! += delta;
  };
  for (let y = 0; y <= Math.min(h - 1, half); y++) addRow(y, 1);
  const pitchPerRow = new Float64Array(h);
  const sm = new Float64Array(MAX_GAP + 2);
  for (let y = 0; y < h; y++) {
    if (y > 0) {
      const prevLo = y - 1 - half;
      if (prevLo >= 0) addRow(prevLo, -1);
      const newHi = y + half;
      if (newHi < h && newHi !== prevLo) addRow(newHi, 1);
    }
    let maxSm = 0;
    let total = 0;
    for (let i = 4; i <= MAX_GAP; i++) {
      sm[i] = (hist[i - 1] ?? 0) + hist[i]! + (hist[i + 1] ?? 0);
      if (sm[i]! > maxSm) maxSm = sm[i]!;
      total += hist[i]!;
    }
    if (maxSm < 8 || total < 8) continue;
    for (let i = 4; i <= MAX_GAP; i++) {
      if (sm[i]! >= maxSm * 0.25 && sm[i]! >= sm[i - 1]! && sm[i]! >= sm[i + 1]!) {
        let n = 0;
        let sum = 0;
        for (let d = i - 1; d <= i + 1; d++) {
          n += hist[d] ?? 0;
          sum += d * (hist[d] ?? 0);
        }
        if (n > 0) pitchPerRow[y] = sum / n;
        break;
      }
    }
  }

  // 2) Cluster row pitches using a fixed reference span so nearby bands don't chain.
  const sortedPitches = [...pitchPerRow].filter((v) => v > 0).sort((a, b) => a - b);
  if (sortedPitches.length < minBandHeight) return [];
  interface PitchCluster {
    ref: number;
    sum: number;
    n: number;
    mean: number;
  }
  const clusters: PitchCluster[] = [];
  for (const v of sortedPitches) {
    const last = clusters[clusters.length - 1];
    if (last && v <= last.ref * 1.12) {
      last.sum += v;
      last.n++;
      last.mean = last.sum / last.n;
    } else {
      clusters.push({ ref: v, sum: v, n: 1, mean: v });
    }
  }
  // Merge neighbouring clusters whose means are close (pitch estimates jitter row to row,
  // e.g. a cuff oscillating between 5.5 and 6.0 px).
  for (;;) {
    let mergedAny = false;
    for (let i = 0; i < clusters.length - 1; i++) {
      const a = clusters[i]!;
      const b = clusters[i + 1]!;
      if (b.mean / a.mean < 1.3) {
        const n = a.n + b.n;
        clusters.splice(i, 2, { ref: a.ref, n, sum: a.sum + b.sum, mean: (a.sum + b.sum) / n });
        mergedAny = true;
        break;
      }
    }
    if (!mergedAny) break;
  }
  const pitchToLabel = new Map<number, number>();
  const assignLabel = (v: number): number => {
    let bi = 0;
    let bd = Infinity;
    for (let i = 0; i < clusters.length; i++) {
      const d = Math.abs(Math.log(v / clusters[i]!.mean));
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    return bi;
  };
  const rowLabels = new Int16Array(h).fill(-1);
  const labelCounts = new Array<number>(clusters.length).fill(0);
  for (let y = 0; y < h; y++) {
    const v = pitchPerRow[y]!;
    if (!v) continue;
    let lab = pitchToLabel.get(v);
    if (lab === undefined) {
      lab = assignLabel(v);
      pitchToLabel.set(v, lab);
    }
    rowLabels[y] = lab;
    labelCounts[lab]!++;
  }
  // Merge harmonic clusters (e.g. 2× or 3× the cuff pitch) into a stronger fundamental.
  for (let big = 0; big < clusters.length; big++) {
    if (labelCounts[big]! < minBandHeight) continue;
    for (let small = 0; small < clusters.length; small++) {
      if (small === big || labelCounts[small]! <= labelCounts[big]!) continue;
      const ratio = clusters[big]!.mean / clusters[small]!.mean;
      for (const k of [2, 3]) {
        if (Math.abs(ratio - k) <= k * 0.09) {
          for (let y = 0; y < h; y++) if (rowLabels[y] === big) rowLabels[y] = small;
          labelCounts[small]! += labelCounts[big]!;
          labelCounts[big] = 0;
          small = clusters.length;
          break;
        }
      }
    }
  }

  // 3) Contiguous row bands with the same pitch label.
  interface Band {
    label: number;
    y0: number;
    y1: number;
  }
  const rawBands: Band[] = [];
  let curLabel = rowLabels[0]!;
  let curStart = 0;
  for (let y = 1; y <= h; y++) {
    const lab = y < h ? rowLabels[y]! : -2;
    if (lab !== curLabel) {
      if (curLabel >= 0 && y - curStart >= minBandHeight) rawBands.push({ label: curLabel, y0: curStart, y1: y });
      curLabel = lab;
      curStart = y;
    }
  }

  const imageForCrop: RgbaImage = image;
  const colorDist = (r: number, g: number, b: number, rr: number, gg: number, bb: number) =>
    (r - rr) * (r - rr) + (g - gg) * (g - gg) + (b - bb) * (b - bb);
  const isBgPixel = (r: number, g: number, b: number, a: number) => {
    if (a < 16) return true;
    return bg ? colorDist(r, g, b, bg.rgb[0], bg.rgb[1], bg.rgb[2]) <= bgTolSq : false;
  };

  /** Probe a grid cell (global pixel bounds) for background fraction and colour purity. */
  const probeCell = (x0: number, x1: number, y0: number, y1: number): CellProbe => {
    const ix0 = Math.max(0, Math.floor(x0));
    const ix1 = Math.min(w, Math.ceil(x1));
    const iy0 = Math.max(0, Math.floor(y0));
    const iy1 = Math.min(h, Math.ceil(y1));
    if (ix1 <= ix0 || iy1 <= iy0) return { content: 0, purity: 1 };
    const xa = Math.floor(ix0 + (ix1 - ix0) * 0.2);
    const xb = Math.max(xa + 1, Math.ceil(ix1 - (ix1 - ix0) * 0.2));
    const ya = Math.floor(iy0 + (iy1 - iy0) * 0.2);
    const yb = Math.max(ya + 1, Math.ceil(iy1 - (iy1 - iy0) * 0.2));
    const stepX = Math.max(1, Math.floor((xb - xa) / 4));
    const stepY = Math.max(1, Math.floor((yb - ya) / 4));
    let total = 0;
    let content = 0;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    const samples: number[] = [];
    for (let y = ya; y < yb; y += stepY) {
      for (let x = xa; x < xb; x += stepX) {
        if (x < ix0 || x >= ix1 || y < iy0 || y >= iy1) continue;
        const i = (y * w + x) * 4;
        total++;
        if (isBgPixel(data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!)) continue;
        content++;
        sr += data[i]!;
        sg += data[i + 1]!;
        sb += data[i + 2]!;
        samples.push(i);
      }
    }
    if (total === 0 || content === 0) return { content: total ? 0 : 0, purity: 1 };
    const mr = sr / content;
    const mg = sg / content;
    const mb = sb / content;
    let inliers = 0;
    for (const i of samples) {
      if (colorDist(data[i]!, data[i + 1]!, data[i + 2]!, mr, mg, mb) <= 30 * 30) inliers++;
    }
    return { content: content / total, purity: inliers / content };
  };

  interface EvaluatedRow {
    contentCells: number;
    pureCells: number;
    status: 'fit' | 'empty' | 'impure';
  }
  const evaluateRow = (
    offsetX: number,
    cellWidth: number,
    cols: number,
    y0: number,
    y1: number,
  ): EvaluatedRow => {
    let contentCells = 0;
    let pureCells = 0;
    for (let c = 0; c < cols; c++) {
      const probe = probeCell(offsetX + c * cellWidth, offsetX + (c + 1) * cellWidth, y0, y1);
      if (probe.content < 0.35) continue;
      contentCells++;
      if (probe.purity >= 0.72) pureCells++;
    }
    if (contentCells === 0) return { contentCells, pureCells, status: 'empty' };
    const ratio = pureCells / contentCells;
    return { contentCells, pureCells, status: ratio >= 0.7 ? 'fit' : 'impure' };
  };

  const regions: PartRegion[] = [];
  const maxBandAttempts = Math.max(8, maxParts * 4);
  let bandAttempts = 0;
  for (const band of rawBands) {
    if (regions.length >= maxParts || bandAttempts >= maxBandAttempts) break;
    bandAttempts++;
    const bandH = band.y1 - band.y0;
    const bandPitches: number[] = [];
    for (let y = band.y0; y < band.y1; y++) {
      const v = pitchPerRow[y]!;
      if (v > 0) bandPitches.push(v);
    }
    if (bandPitches.length === 0 || bandH < 8) continue;
    bandPitches.sort((a, b) => a - b);
    const pGuess = bandPitches[Math.floor(bandPitches.length / 2)]!;
    if (pGuess <= 0) continue;
    const bandCrop = cropRgba(imageForCrop, { x: 0, y: band.y0, width: w, height: bandH });
    let detected: GridDetection;
    try {
      detected = detectGrid(bandCrop, {
        minCell: Math.max(3.5, pGuess * 0.86),
        maxCell: Math.max(pGuess * 1.25, pGuess * 0.86 + 1),
      });
    } catch {
      continue;
    }
    if (detected.confidence < minConfidence) continue;
    if (detected.cellWidth < pGuess * 0.8 || detected.cellWidth > pGuess * 1.22) continue;
    const cellWidth = detected.cellWidth;
    const cellHeight = detected.cellHeight;
    const cols = detected.cols;
    const offsetX = detected.offsetX;
    if (!(cellWidth >= 3 && cellHeight >= 3 && cols >= 2)) continue;

    // Global lattice of cell rows: y = baseY + k * cellHeight.
    const baseY = band.y0 + detected.offsetY;
    const kInitialStart = 0;
    const kInitialEnd = Math.max(0, detected.rows - 1);
    const rowStatuses = new Map<number, EvaluatedRow>();
    const getRow = (k: number): EvaluatedRow => {
      let v = rowStatuses.get(k);
      if (!v) {
        v = evaluateRow(offsetX, cellWidth, cols, baseY + k * cellHeight, baseY + (k + 1) * cellHeight);
        rowStatuses.set(k, v);
      }
      return v;
    };
    // Longest contiguous run of fitting rows inside the detected crop.
    let runStart = -1;
    let runEnd = -1;
    let bestStart = -1;
    let bestLen = 0;
    for (let k = kInitialStart; k <= kInitialEnd; k++) {
      if (getRow(k).status === 'fit') {
        if (runStart < 0) runStart = k;
        runEnd = k;
      } else {
        if (runStart >= 0 && runEnd - runStart + 1 > bestLen) {
          bestLen = runEnd - runStart + 1;
          bestStart = runStart;
        }
        runStart = -1;
      }
    }
    if (runStart >= 0 && runEnd - runStart + 1 > bestLen) {
      bestLen = runEnd - runStart + 1;
      bestStart = runStart;
    }
    if (bestStart < 0 || bestLen === 0) continue;
    // Border/trim rows can be slightly impure (thin outline crossing a cell) while still
    // belonging to the same band. Accept an impure neighbour only when its colour-change
    // run lengths are multiples of this grid's cell width — rows from an adjacent band
    // with a different gauge (cap body vs finer cuff) fail this test and stop expansion.
    const rowMatchesBandPitch = (k: number): boolean => {
      const y0 = Math.max(0, Math.floor(baseY + k * cellHeight));
      const y1 = Math.min(h, Math.ceil(baseY + (k + 1) * cellHeight));
      if (y1 - y0 < 1) return false;
      const tol = Math.max(1.0, cellWidth * 0.12);
      let total = 0;
      let good = 0;
      for (let y = y0; y < y1; y++) {
        for (const d of gapsByRow[y]!) {
          total++;
          const maxM = Math.max(1, Math.min(40, Math.ceil(MAX_GAP / cellWidth)));
          for (let m = 1; m <= maxM; m++) {
            if (Math.abs(d - m * cellWidth) <= tol) {
              good++;
              break;
            }
          }
        }
      }
      return total >= 4 && good / total >= 0.55;
    };
    const canExtend = (k: number): boolean => {
      const yTop = baseY + k * cellHeight;
      const yBot = baseY + (k + 1) * cellHeight;
      if (yTop < -0.5 || yBot > h + 0.5) return false;
      const r = getRow(k);
      if (r.status === 'fit') return true;
      return r.status === 'impure' && rowMatchesBandPitch(k);
    };
    let kStart = bestStart;
    let kEnd = bestStart + bestLen - 1;
    // Expand up/down over neighbouring rows that still fit the same lattice.
    let impureEdges = 0;
    for (let guard = 0; guard < LIMITS.maxSide; guard++) {
      const k = kStart - 1;
      const yTop = baseY + k * cellHeight;
      const yBot = baseY + (k + 1) * cellHeight;
      if (yTop < -0.5 || yBot > h + 0.5) break;
      const r = getRow(k);
      if (r.status === 'fit') {
        impureEdges = 0;
        kStart--;
        continue;
      }
      if (r.status === 'impure' && impureEdges < 1 && rowMatchesBandPitch(k)) {
        impureEdges++;
        kStart--;
        continue;
      }
      break;
    }
    impureEdges = 0;
    for (let guard = 0; guard < LIMITS.maxSide; guard++) {
      const k = kEnd + 1;
      const yTop = baseY + k * cellHeight;
      const yBot = baseY + (k + 1) * cellHeight;
      if (yTop < -0.5 || yBot > h + 0.5) break;
      const r = getRow(k);
      if (r.status === 'fit') {
        impureEdges = 0;
        kEnd++;
        continue;
      }
      if (r.status === 'impure' && impureEdges < 1 && rowMatchesBandPitch(k)) {
        impureEdges++;
        kEnd++;
        continue;
      }
      break;
    }
    const rows = kEnd - kStart + 1;
    if (rows < 1 || rows > LIMITS.maxSide) continue;

    // Trim to occupied columns (cells with at least one solid-content row).
    const filledCount = new Array<number>(cols).fill(0);
    for (let k = kStart; k <= kEnd; k++) {
      const y0 = baseY + k * cellHeight;
      const y1 = baseY + (k + 1) * cellHeight;
      for (let c = 0; c < cols; c++) {
        const probe = probeCell(offsetX + c * cellWidth, offsetX + (c + 1) * cellWidth, y0, y1);
        if (probe.content >= 0.55 && probe.purity >= 0.72) filledCount[c]!++;
      }
    }
    let firstCol = -1;
    let lastCol = -1;
    for (let c = 0; c < cols; c++) {
      if (filledCount[c]! >= Math.max(1, Math.round(rows * 0.04))) {
        if (firstCol < 0) firstCol = c;
        lastCol = c;
      }
    }
    if (firstCol < 0 || lastCol < firstCol) continue;
    const outCols = lastCol - firstCol + 1;

    // Purity validation over the final occupied cells (rejects textured regions like pom-poms).
    let totalContent = 0;
    let totalPure = 0;
    let puritySum = 0;
    for (let k = kStart; k <= kEnd; k++) {
      const y0 = baseY + k * cellHeight;
      const y1 = baseY + (k + 1) * cellHeight;
      for (let c = firstCol; c <= lastCol; c++) {
        const probe = probeCell(offsetX + c * cellWidth, offsetX + (c + 1) * cellWidth, y0, y1);
        if (probe.content < 0.35) continue;
        totalContent++;
        puritySum += probe.purity;
        if (probe.purity >= 0.72) totalPure++;
      }
    }
    const gy1 = baseY + (kEnd + 1) * cellHeight;
    const regionHeight = gy1 - (baseY + kStart * cellHeight);
    if (totalContent < 4 || regionHeight < minBandHeight || regionHeight < bandH * 0.5) continue;
    const avgPurity = puritySum / totalContent;
    const pureRatio = totalPure / totalContent;
    if (avgPurity < minPurity || pureRatio < 0.7) continue;

    const gx0 = offsetX + firstCol * cellWidth;
    const gx1 = offsetX + (lastCol + 1) * cellWidth;
    const gy0 = baseY + kStart * cellHeight;
    const cropX = Math.max(0, Math.min(w - 1, Math.round(gx0)));
    const cropY = Math.max(0, Math.min(h - 1, Math.round(gy0)));
    const cropW = Math.max(1, Math.min(w - cropX, Math.round(gx1) - cropX));
    const cropH = Math.max(1, Math.min(h - cropY, Math.round(gy1) - cropY));
    const regionCols = Math.max(1, Math.min(LIMITS.maxSide, outCols));
    const regionRows = Math.max(1, Math.min(LIMITS.maxSide, rows));
    const idx = regions.length + 1;
    regions.push({
      id: `part-${idx}`,
      label: `Part ${idx}`,
      crop: { x: cropX, y: cropY, width: cropW, height: cropH },
      grid: {
        offsetX: 0,
        offsetY: 0,
        cellWidth: round4(cropW / regionCols),
        cellHeight: round4(cropH / regionRows),
        cols: regionCols,
        rows: regionRows,
      },
      confidence: round4(Math.max(0, Math.min(1, detected.confidence * pureRatio))),
    });
  }
  regions.sort((a, b) => a.crop.y - b.crop.y);
  if (regions.length < 2) {
    const bandParts = detectPartsFromGridBands(image, { maxParts });
    if (bandParts.length >= 2) return bandParts;
  }
  return regions.slice(0, maxParts);
}
