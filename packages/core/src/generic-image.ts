import { finalizePalette, normalizeHex } from './chart.ts';
import * as iq from 'image-q';
import type { Lab65 } from 'culori';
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
import {
  cropRgba,
  describeColor,
  hexToRgb,
  rgbToHex,
  type GridSpec,
  type ImageCrop,
  type ImportAnalysis,
  type Rgb,
  type RgbaImage,
} from './import.ts';
import { LIMITS } from './types.ts';

export type DitherMode = 'none' | 'floyd-steinberg' | 'atkinson' | 'sierra' | 'bayer';

export interface GenericImageOptions {
  /** Desired chart columns (optional; derived from height + aspect when omitted). */
  targetWidth?: number;
  /** Desired chart rows (optional; derived from width + aspect when omitted). */
  targetHeight?: number;
  /** Stitch aspect ratio (stitch width / stitch height). Default 1 (square). */
  cellAspect?: number;
  /** Maximum colors to detect when no target palette is supplied (default 12). */
  maxColors?: number;
  /**
   * Image clarity (0–100, default 0). Higher values merge subtle gradients and near-identical
   * shades (in perceptual Lab space) before quantization so smooth areas stay clean.
   */
  clarity?: number;
  /** Optional target palette to quantize into instead of detecting colors. */
  palette?: Array<{ id?: string; name?: string; hex: string; symbol?: string }>;
  /** Background removal mode: "auto" (border color), "none", or hex color. */
  background?: 'auto' | 'none' | string;
  /** RGB distance tolerance for background removal (0–442, default 36). */
  backgroundTolerance?: number;
  /** Alpha threshold below which pixels are transparent/empty (default 16). */
  alphaThreshold?: number;
  /** Dithering algorithm for smooth tonal transitions (default "none"). */
  dither?: DitherMode;
  /** Optional crop rectangle in source pixels. */
  crop?: Partial<ImageCrop>;
}

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const ERROR_DIFFUSION_KERNELS: Record<
  Exclude<DitherMode, 'none' | 'bayer'>,
  Array<[number, number, number]>
> = {
  'floyd-steinberg': [
    [1, 0, 7 / 16],
    [-1, 1, 3 / 16],
    [0, 1, 5 / 16],
    [1, 1, 1 / 16],
  ],
  atkinson: [
    [1, 0, 1 / 8],
    [2, 0, 1 / 8],
    [-1, 1, 1 / 8],
    [0, 1, 1 / 8],
    [1, 1, 1 / 8],
    [0, 2, 1 / 8],
  ],
  sierra: [
    [1, 0, 5 / 32],
    [2, 0, 3 / 32],
    [-2, 1, 2 / 32],
    [-1, 1, 4 / 32],
    [0, 1, 5 / 32],
    [1, 1, 4 / 32],
    [2, 1, 2 / 32],
    [-1, 2, 2 / 32],
    [0, 2, 3 / 32],
    [1, 2, 2 / 32],
  ],
};

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function clampByte(n: number): number {
  return n <= 0 ? 0 : n >= 255 ? 255 : Math.round(n);
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function rgbDistSq(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

/**
 * Fit target chart dimensions while preserving source image aspect ratio and respecting `LIMITS.maxSide`.
 */
export function fitTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  targetWidth?: number,
  targetHeight?: number,
  cellAspect = 1,
): { cols: number; rows: number } {
  const w = Math.max(1, srcWidth);
  const h = Math.max(1, srcHeight);
  const aspect = Number.isFinite(cellAspect) && cellAspect > 0 ? cellAspect : 1;
  const hasW = typeof targetWidth === 'number' && Number.isFinite(targetWidth) && targetWidth > 0;
  const hasH = typeof targetHeight === 'number' && Number.isFinite(targetHeight) && targetHeight > 0;

  if (hasW && hasH) {
    return {
      cols: clamp(Math.round(targetWidth!), 1, LIMITS.maxSide),
      rows: clamp(Math.round(targetHeight!), 1, LIMITS.maxSide),
    };
  }
  if (hasW) {
    const cols = clamp(Math.round(targetWidth!), 1, LIMITS.maxSide);
    const rows = clamp(Math.round((cols * (h / w)) * aspect), 1, LIMITS.maxSide);
    return { cols, rows };
  }
  if (hasH) {
    const rows = clamp(Math.round(targetHeight!), 1, LIMITS.maxSide);
    const cols = clamp(Math.round((rows * (w / h)) / aspect), 1, LIMITS.maxSide);
    return { cols, rows };
  }
  const defaultLong = Math.min(64, Math.max(16, Math.max(w, h)));
  if (w >= h) {
    const cols = clamp(defaultLong, 1, LIMITS.maxSide);
    const rows = clamp(Math.round((cols * (h / w)) * aspect), 1, LIMITS.maxSide);
    return { cols, rows };
  }
  const rows = clamp(defaultLong, 1, LIMITS.maxSide);
  const cols = clamp(Math.round((rows * (w / h)) / aspect), 1, LIMITS.maxSide);
  return { cols, rows };
}

/**
 * Downscale (or sample) an RGBA buffer to exact `cols × rows` using premultiplied area averaging
 * so fine details in photos and illustrations stay clean without harsh aliasing.
 */
function areaResampleRgba(src: RgbaImage, cols: number, rows: number): Float32Array {
  const { width: sw, height: sh, data } = src;
  const out = new Float32Array(cols * rows * 4);
  const sxScale = sw / cols;
  const syScale = sh / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * syScale;
    const y1 = (r + 1) * syScale;
    const iy0 = Math.max(0, Math.floor(y0));
    const iy1 = Math.min(sh, Math.ceil(y1));

    for (let c = 0; c < cols; c++) {
      const x0 = c * sxScale;
      const x1 = (c + 1) * sxScale;
      const ix0 = Math.max(0, Math.floor(x0));
      const ix1 = Math.min(sw, Math.ceil(x1));

      let sumW = 0;
      let sumA = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;

      for (let y = iy0; y < iy1; y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        if (wy <= 0) continue;
        for (let x = ix0; x < ix1; x++) {
          const wx = Math.min(x + 1, x1) - Math.max(x, x0);
          if (wx <= 0) continue;
          const w = wx * wy;
          const i = (y * sw + x) * 4;
          const a = data[i + 3]! / 255;
          sumW += w;
          sumA += w * a;
          sumR += w * a * data[i]!;
          sumG += w * a * data[i + 1]!;
          sumB += w * a * data[i + 2]!;
        }
      }

      const o = (r * cols + c) * 4;
      if (sumW > 0 && sumA > 1e-6) {
        out[o] = sumR / sumA;
        out[o + 1] = sumG / sumA;
        out[o + 2] = sumB / sumA;
        out[o + 3] = (sumA / sumW) * 255;
      }
    }
  }

  return out;
}

function detectBorderColor(buf: Float32Array, cols: number, rows: number, alphaThreshold: number): Rgb | null {
  const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
  let total = 0;
  let transparent = 0;

  const visit = (c: number, r: number) => {
    const o = (r * cols + c) * 4;
    total += 1;
    if (buf[o + 3]! < alphaThreshold) {
      transparent += 1;
      return;
    }
    const rr = clampByte(buf[o]!);
    const gg = clampByte(buf[o + 1]!);
    const bb = clampByte(buf[o + 2]!);
    const key = ((rr >> 4) << 8) | ((gg >> 4) << 4) | (bb >> 4);
    const cur = buckets.get(key);
    if (cur) {
      cur.r += rr;
      cur.g += gg;
      cur.b += bb;
      cur.n += 1;
    } else {
      buckets.set(key, { r: rr, g: gg, b: bb, n: 1 });
    }
  };

  for (let c = 0; c < cols; c++) {
    visit(c, 0);
    if (rows > 1) visit(c, rows - 1);
  }
  for (let r = 1; r < rows - 1; r++) {
    visit(0, r);
    if (cols > 1) visit(cols - 1, r);
  }

  if (total === 0 || transparent * 2 >= total || buckets.size === 0) return null;
  let best: { r: number; g: number; b: number; n: number } | null = null;
  for (const b of buckets.values()) {
    if (!best || b.n > best.n) best = b;
  }
  if (!best || best.n / Math.max(1, total - transparent) < 0.35) return null;
  return [Math.round(best.r / best.n), Math.round(best.g / best.n), Math.round(best.b / best.n)];
}

/**
 * Deterministic perceptual palette clustering in CIE Lab space (gradient consolidation +
 * farthest-point seeding + weighted k-means).
 */
function buildPerceptualPalette(
  samples: Array<{ rgb: Rgb; lab: Lab; weight: number }>,
  maxColors: number,
  clarity = 0,
  spatialEdges: Map<number, number> = new Map(),
): Rgb[] {
  if (samples.length === 0) return [];
  const k = Math.min(maxColors, samples.length);

  // Merge exact/near-identical quantized bins first so clustering is fast and deterministic.
  const bins = new Map<number, { key: number; r: number; g: number; b: number; n: number }>();
  for (const s of samples) {
    const key = ((s.rgb[0] >> 3) << 10) | ((s.rgb[1] >> 3) << 5) | (s.rgb[2] >> 3);
    const cur = bins.get(key);
    if (cur) {
      cur.r += s.rgb[0] * s.weight;
      cur.g += s.rgb[1] * s.weight;
      cur.b += s.rgb[2] * s.weight;
      cur.n += s.weight;
    } else {
      bins.set(key, { key, r: s.rgb[0] * s.weight, g: s.rgb[1] * s.weight, b: s.rgb[2] * s.weight, n: s.weight });
    }
  }

  const pts = [...bins.values()]
    .map((b) => {
      const rgb: Rgb = [Math.round(b.r / b.n), Math.round(b.g / b.n), Math.round(b.b / b.n)];
      return { key: b.key, rgb, lab: rgbToLab(rgb[0], rgb[1], rgb[2]), weight: b.n };
    })
    .sort((a, b) => b.weight - a.weight);

  const clarityNorm = clamp(clarity / 100, 0, 1);
  const mergeClose = (entries: Array<{ rgb: Rgb; weight: number }>): Rgb[] => {
    if (clarityNorm <= 0) return entries.map((o) => o.rgb);
    // Collapse palette entries whose perceptual gradient distance is small (subtle gradients/compression noise).
    const thresholdSq = (2.5 + clarityNorm * 15) ** 2;
    const merged: Array<{ rgb: Rgb; lab: Lab; weight: number }> = [];
    for (const entry of entries) {
      const lab = rgbToLab(entry.rgb[0], entry.rgb[1], entry.rgb[2]);
      let target: { rgb: Rgb; lab: Lab; weight: number } | null = null;
      let bestD = thresholdSq;
      for (const m of merged) {
        const d = gradientLabDistSq(lab, m.lab, clarityNorm);
        if (d <= bestD) {
          bestD = d;
          target = m;
        }
      }
      if (target) {
        const total = target.weight + entry.weight;
        target.rgb = [
          Math.round((target.rgb[0] * target.weight + entry.rgb[0] * entry.weight) / total),
          Math.round((target.rgb[1] * target.weight + entry.rgb[1] * entry.weight) / total),
          Math.round((target.rgb[2] * target.weight + entry.rgb[2] * entry.weight) / total),
        ];
        target.lab = rgbToLab(target.rgb[0], target.rgb[1], target.rgb[2]);
        target.weight = total;
      } else {
        merged.push({ rgb: entry.rgb, lab, weight: entry.weight });
      }
    }
    return merged.sort((a, b) => b.weight - a.weight).map((o) => o.rgb);
  };

  if (pts.length <= k && clarityNorm <= 0) return pts.map((p) => p.rgb);

  // Consolidate continuous spatial gradients & subtle ramps BEFORE farthest-point seeding so
  // gradient shading does not steal palette slots from distinct motif accents.
  const consolidated = consolidateGradientBuckets(
    pts.map((p) => ({ key: p.key, r: p.rgb[0], g: p.rgb[1], b: p.rgb[2], weight: p.weight })),
    spatialEdges,
    clarity,
    0,
  );
  if (consolidated.length === 0) return [];

  let centers: Lab[];
  if (consolidated.length <= k) {
    centers = consolidated.map((c) => [...c.lab] as Lab);
  } else {
    // Deterministic farthest-point seeding biased by frequency over consolidated gradient components.
    centers = [[...consolidated[0]!.lab] as Lab];
    while (centers.length < k) {
      let bestIdx = -1;
      let bestScore = -1;
      for (let i = 0; i < consolidated.length; i++) {
        const p = consolidated[i]!;
        let minD = Number.POSITIVE_INFINITY;
        for (const c of centers) {
          const d = labDistSq(p.lab, c);
          if (d < minD) minD = d;
        }
        if (minD <= 1e-6) continue;
        const score = minD * Math.sqrt(p.weight);
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) break;
      centers.push([...consolidated[bestIdx]!.lab] as Lab);
    }
  }

  // Run weighted k-means iterations in Lab, accumulating linear/sRGB means for output swatches.
  const clusterCount = centers.length;
  const assign = new Int32Array(pts.length);
  for (let iter = 0; iter < 12; iter++) {
    let changed = false;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      let bestC = 0;
      let bestD = Number.POSITIVE_INFINITY;
      for (let c = 0; c < clusterCount; c++) {
        const d = labDistSq(p.lab, centers[c]!);
        if (d < bestD) {
          bestD = d;
          bestC = c;
        }
      }
      if (assign[i] !== bestC) {
        assign[i] = bestC;
        changed = true;
      }
    }
    if (!changed && iter > 0) break;

    const sumL = new Float64Array(clusterCount);
    const sumA = new Float64Array(clusterCount);
    const sumB = new Float64Array(clusterCount);
    const sumW = new Float64Array(clusterCount);
    for (let i = 0; i < pts.length; i++) {
      const c = assign[i]!;
      const p = pts[i]!;
      sumL[c]! += p.lab[0] * p.weight;
      sumA[c]! += p.lab[1] * p.weight;
      sumB[c]! += p.lab[2] * p.weight;
      sumW[c]! += p.weight;
    }
    for (let c = 0; c < clusterCount; c++) {
      const w = sumW[c]!;
      if (w > 0) centers[c] = [sumL[c]! / w, sumA[c]! / w, sumB[c]! / w];
    }
  }

  const out: Array<{ rgb: Rgb; weight: number }> = [];
  for (let c = 0; c < clusterCount; c++) {
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let sw = 0;
    for (let i = 0; i < pts.length; i++) {
      if (assign[i] !== c) continue;
      const p = pts[i]!;
      sr += p.rgb[0] * p.weight;
      sg += p.rgb[1] * p.weight;
      sb += p.rgb[2] * p.weight;
      sw += p.weight;
    }
    if (sw > 0) {
      out.push({ rgb: [Math.round(sr / sw), Math.round(sg / sw), Math.round(sb / sw)], weight: sw });
    }
  }
  out.sort((a, b) => b.weight - a.weight);
  return mergeClose(out);
}

/**
 * Edge-preserving perceptual bilateral filter over foreground cells.
 * Smooths subtle compression ripples and gradient waves without bleeding across crisp motif edges.
 */
function smoothGradientCells(work: Float32Array, isEmpty: Uint8Array, cols: number, rows: number, clarity: number): void {
  const clarityNorm = clamp(clarity / 100, 0, 1);
  if (clarityNorm <= 0) return;

  const labs: Array<Lab | null> = new Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    if (isEmpty[i]) {
      labs[i] = null;
    } else {
      const o = i * 4;
      labs[i] = rgbToLab(work[o]!, work[o + 1]!, work[o + 2]!);
    }
  }

  const sigmaDE = 2.5 + clarityNorm * 11;
  const maxDESq = (sigmaDE * 2.2) ** 2;
  const twoSigmaSq = 2 * sigmaDE * sigmaDE;
  const src = new Float32Array(work);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const centerLab = labs[idx];
      if (!centerLab) continue;

      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;

      for (let dr = -1; dr <= 1; dr++) {
        const nr = r + dr;
        if (nr < 0 || nr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const nc = c + dc;
          if (nc < 0 || nc >= cols) continue;
          const nIdx = nr * cols + nc;
          const nLab = labs[nIdx];
          if (!nLab) continue;
          const dSq = labDistSq(centerLab, nLab);
          if (dSq > maxDESq) continue;
          const spatialW = dr === 0 && dc === 0 ? 1.5 : dr === 0 || dc === 0 ? 1 : 0.7;
          const w = spatialW * Math.exp(-dSq / twoSigmaSq);
          const no = nIdx * 4;
          sr += src[no]! * w;
          sg += src[no + 1]! * w;
          sb += src[no + 2]! * w;
          sw += w;
        }
      }

      if (sw > 0) {
        const o = idx * 4;
        work[o] = sr / sw;
        work[o + 1] = sg / sw;
        work[o + 2] = sb / sw;
      }
    }
  }
}

/**
 * Convert a generic photo, illustration, or artwork (without an existing stitch grid)
 * into a stitch chart using area-averaged downscaling, perceptual CIE Lab quantization,
 * optional dithering, and background removal.
 */
export function convertGenericImage(source: RgbaImage, options: GenericImageOptions = {}): ImportAnalysis {
  const cropped = options.crop ? cropRgba(source, options.crop) : source;
  const { cols, rows } = fitTargetDimensions(
    cropped.width,
    cropped.height,
    options.targetWidth,
    options.targetHeight,
    options.cellAspect ?? 1,
  );
  const maxColors = clamp(Math.round(options.maxColors ?? 12), 1, LIMITS.maxPalette);
  const clarity = clamp(Number.isFinite(options.clarity) ? Number(options.clarity) : 0, 0, 100);
  const alphaThreshold = clamp(options.alphaThreshold ?? 16, 0, 255);
  const bgTol = clamp(options.backgroundTolerance ?? 36, 0, 442);
  const bgTolSq = bgTol * bgTol;
  const dither: DitherMode = options.dither ?? 'none';

  const buf = areaResampleRgba(cropped, cols, rows);

  // Determine background removal color.
  let bgRgb: Rgb | null = null;
  let backgroundHex: string | null = null;
  const bgMode = options.background ?? 'auto';
  if (bgMode === 'auto') {
    bgRgb = detectBorderColor(buf, cols, rows, alphaThreshold);
    backgroundHex = bgRgb ? rgbToHex(bgRgb) : null;
  } else if (bgMode !== 'none') {
    backgroundHex = normalizeHex(bgMode);
    bgRgb = hexToRgb(backgroundHex);
  }

  // Classify opaque foreground vs empty cells and collect 2D spatial gradient transitions.
  const isEmpty = new Uint8Array(cols * rows);
  const cellKeys = new Int32Array(cols * rows).fill(-1);
  const spatialEdges = new Map<number, number>();
  const samples: Array<{ rgb: Rgb; lab: Lab; weight: number }> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const o = i * 4;
      if (buf[o + 3]! < alphaThreshold) {
        isEmpty[i] = 1;
        continue;
      }
      const rgb: Rgb = [clampByte(buf[o]!), clampByte(buf[o + 1]!), clampByte(buf[o + 2]!)];
      if (bgRgb && rgbDistSq(rgb, bgRgb) <= bgTolSq) {
        isEmpty[i] = 1;
        continue;
      }
      const key = ((rgb[0] >> 3) << 10) | ((rgb[1] >> 3) << 5) | (rgb[2] >> 3);
      cellKeys[i] = key;
      if (c > 0 && cellKeys[i - 1]! >= 0 && cellKeys[i - 1]! !== key) {
        const packed = packBucketEdge(cellKeys[i - 1]!, key);
        spatialEdges.set(packed, (spatialEdges.get(packed) ?? 0) + 1);
      }
      if (r > 0 && cellKeys[i - cols]! >= 0 && cellKeys[i - cols]! !== key) {
        const packed = packBucketEdge(cellKeys[i - cols]!, key);
        spatialEdges.set(packed, (spatialEdges.get(packed) ?? 0) + 1);
      }
      samples.push({ rgb, lab: rgbToLab(rgb[0], rgb[1], rgb[2]), weight: 1 });
    }
  }

  // Build finalized palette (user-supplied or perceptually clustered).
  const palette = options.palette && options.palette.length > 0
    ? finalizePalette(
        options.palette.map((c) => {
          const hex = normalizeHex(c.hex);
          return {
            id: c.id,
            name: c.name?.trim() || describeColor(hex),
            hex,
            symbol: c.symbol,
          };
        }),
      )
    : finalizePalette(
        buildPerceptualPalette(samples, maxColors, clarity, spatialEdges).map((rgb) => {
          const hex = rgbToHex(rgb);
          return { name: describeColor(hex), hex };
        }),
      );

  const palRgb: Rgb[] = palette.map((c) => hexToRgb(c.hex));
  const palLab65: Lab65[] = palRgb.map(([r, g, b]) => rgbToLab65(r, g, b));

  const nearestPaletteIndex = (r: number, g: number, b: number): number => {
    if (palLab65.length === 0) return -1;
    const lab = rgbToLab65(clampByte(r), clampByte(g), clampByte(b));
    let best = 0;
    let bestD = Number.POSITIVE_INFINITY;
    for (let i = 0; i < palLab65.length; i++) {
      const d = ciede2000Distance(lab, palLab65[i]!);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  // Quantize cells with optional edge-preserving gradient smoothing and dithering.
  const work = new Float32Array(buf);
  if (clarity > 0 && dither === 'none') {
    smoothGradientCells(work, isEmpty, cols, rows, clarity);
  }

  // High-quality error-diffusion dithering via image-q (Floyd–Steinberg, Atkinson, Sierra).
  // When the chart has transparent/background-empty cells, use a mask-aware pass instead:
  // image-q treats empty pixels as opaque black and would diffuse their error into neighbours.
  const iqDitherCells = new Int32Array(cols * rows).fill(-1);
  let useIqDither = false;
  const isErrorDiffusion = dither === 'floyd-steinberg' || dither === 'atkinson' || dither === 'sierra';
  if (isErrorDiffusion) {
    let hasEmptyCells = false;
    for (let i = 0; i < cols * rows; i++) {
      if (isEmpty[i]) {
        hasEmptyCells = true;
        break;
      }
    }
    if (!hasEmptyCells) {
      try {
        const rgba = new Uint8Array(cols * rows * 4);
        for (let i = 0; i < cols * rows; i++) {
          const o = i * 4;
          rgba[o] = clampByte(work[o]!);
          rgba[o + 1] = clampByte(work[o + 1]!);
          rgba[o + 2] = clampByte(work[o + 2]!);
          rgba[o + 3] = 255;
        }
        const pointContainer = iq.utils.PointContainer.fromUint8Array(rgba, cols, rows);
        const iqPalette = new iq.utils.Palette();
        for (const [pr, pg, pb] of palRgb) iqPalette.add(iq.utils.Point.createByRGBA(pr, pg, pb, 255));
        const dithered = iq.applyPaletteSync(pointContainer, iqPalette, {
          colorDistanceFormula: 'ciede2000',
          imageQuantization: dither,
        });
        const out = dithered.toUint8Array();
        for (let i = 0; i < cols * rows; i++) {
          const o = i * 4;
          iqDitherCells[i] = nearestPaletteIndex(out[o]!, out[o + 1]!, out[o + 2]!);
        }
        useIqDither = true;
      } catch {
        useIqDither = false;
      }
    }
    if (!useIqDither) {
      const kernel = ERROR_DIFFUSION_KERNELS[dither];
      const scratch = new Float32Array(work);
      for (let r = 0; r < rows; r++) {
        const dir = r % 2 === 0 ? 1 : -1;
        const start = dir === 1 ? 0 : cols - 1;
        const end = dir === 1 ? cols : -1;
        for (let c = start; c !== end; c += dir) {
          const idx = r * cols + c;
          if (isEmpty[idx]) continue;
          const o = idx * 4;
          const pr = clamp(scratch[o]!, 0, 255);
          const pg = clamp(scratch[o + 1]!, 0, 255);
          const pb = clamp(scratch[o + 2]!, 0, 255);
          const palIdx = nearestPaletteIndex(pr, pg, pb);
          iqDitherCells[idx] = palIdx;
          const chosen = palRgb[palIdx] ?? [0, 0, 0];
          const er = pr - chosen[0];
          const eg = pg - chosen[1];
          const eb = pb - chosen[2];
          for (const [dx, dy, weight] of kernel) {
            const nc = c + dx * dir;
            const nr = r + dy;
            if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
            const ni = nr * cols + nc;
            if (isEmpty[ni]) continue;
            const no = ni * 4;
            scratch[no] = scratch[no]! + er * weight;
            scratch[no + 1] = scratch[no + 1]! + eg * weight;
            scratch[no + 2] = scratch[no + 2]! + eb * weight;
          }
        }
      }
      useIqDither = true;
    }
  }
  const cells: number[][] = [];
  const colorCounts = new Array<number>(palette.length).fill(0);
  let filledCells = 0;

  for (let r = 0; r < rows; r++) {
    const rowCells: number[] = [];
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (isEmpty[idx] || palRgb.length === 0) {
        rowCells.push(-1);
        continue;
      }
      if (useIqDither) {
        const palIdx = iqDitherCells[idx]!;
        const safeIdx = palIdx >= 0 ? palIdx : 0;
        rowCells.push(safeIdx);
        colorCounts[safeIdx]! += 1;
        filledCells += 1;
        continue;
      }

      const o = idx * 4;
      let pr = work[o]!;
      let pg = work[o + 1]!;
      let pb = work[o + 2]!;

      if (dither === 'bayer') {
        const threshold = (BAYER_4X4[r & 3]![c & 3]! / 16 - 0.5) * 38;
        pr += threshold;
        pg += threshold;
        pb += threshold;
      }

      const palIdx = nearestPaletteIndex(pr, pg, pb);
      rowCells.push(palIdx);
      colorCounts[palIdx]! += 1;
      filledCells += 1;
    }
    cells.push(rowCells);
  }

  const symbolRows = cells.map((row) => row.map((v) => (v >= 0 && palette[v] ? palette[v]!.symbol : '.')).join(''));
  const totalCells = cols * rows;
  const grid: GridSpec = {
    offsetX: 0,
    offsetY: 0,
    cellWidth: round4(cropped.width / cols),
    cellHeight: round4(cropped.height / rows),
    cols,
    rows,
  };

  return {
    width: cols,
    height: rows,
    grid,
    palette,
    cells,
    symbolRows,
    background: backgroundHex,
    stats: {
      totalCells,
      filledCells,
      emptyCells: totalCells - filledCells,
      colorsUsed: colorCounts.filter((n) => n > 0).length,
      colorCounts,
    },
  };
}
