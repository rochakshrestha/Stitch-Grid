import { SYMBOL_POOL } from './presets.ts';
import type { PaletteColor } from './types.ts';

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export interface CropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GridSpec {
  offsetX: number;
  offsetY: number;
  cellWidth: number;
  cellHeight: number;
  cols: number;
  rows: number;
}

export interface AnalyzeImageOptions {
  title?: string;
  width?: number;
  height?: number;
  maxColors?: number;
  background?: 'auto' | 'none' | string;
  crop?: CropBox;
  grid?: Partial<GridSpec>;
  palette?: PaletteColor[];
}

export interface AnalyzedPartRegion {
  id: string;
  label: string;
  crop: CropBox;
  grid: GridSpec;
  confidence: number;
}

export interface ImageAnalysisResult {
  title?: string;
  width: number;
  height: number;
  grid: GridSpec;
  palette: PaletteColor[];
  cells: number[][];
  symbolRows: string[];
  background: string | null;
  stats: {
    totalCells: number;
    filledCells: number;
    emptyCells: number;
    colorsUsed: number;
    colorCounts: number[];
  };
}

function toHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
}

function parseHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function colorDist2(a: [number, number, number], b: [number, number, number]): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

export function cropRgba(img: RgbaImage, crop: CropBox): RgbaImage {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.floor(crop.x)));
  const y0 = Math.max(0, Math.min(img.height - 1, Math.floor(crop.y)));
  const w = Math.max(1, Math.min(img.width - x0, Math.round(crop.width)));
  const h = Math.max(1, Math.min(img.height - y0, Math.round(crop.height)));
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const srcStart = ((y0 + y) * img.width + x0) * 4;
    const dstStart = y * w * 4;
    out.set(img.data.subarray(srcStart, srcStart + w * 4), dstStart);
  }
  return { width: w, height: h, data: out };
}

export function detectParts(img: RgbaImage): AnalyzedPartRegion[] {
  const cols = Math.max(8, Math.min(60, Math.round(img.width / Math.max(1, img.width / 40))));
  const rows = Math.max(8, Math.min(60, Math.round((cols * img.height) / Math.max(1, img.width))));
  return [
    {
      id: 'main',
      label: 'Main',
      crop: { x: 0, y: 0, width: img.width, height: img.height },
      grid: {
        offsetX: 0,
        offsetY: 0,
        cellWidth: img.width / cols,
        cellHeight: img.height / rows,
        cols,
        rows,
      },
      confidence: 1,
    },
  ];
}

export function analyzeImage(rawImage: RgbaImage, opts: AnalyzeImageOptions = {}): ImageAnalysisResult {
  const img = opts.crop ? cropRgba(rawImage, opts.crop) : rawImage;
  const cols = Math.max(1, Math.min(200, Math.round(opts.grid?.cols ?? opts.width ?? Math.min(40, img.width))));
  const rows = Math.max(
    1,
    Math.min(200, Math.round(opts.grid?.rows ?? opts.height ?? Math.max(1, Math.round((cols * img.height) / Math.max(1, img.width))))),
  );
  const offsetX = opts.grid?.offsetX ?? 0;
  const offsetY = opts.grid?.offsetY ?? 0;
  const cellWidth = opts.grid?.cellWidth ?? img.width / cols;
  const cellHeight = opts.grid?.cellHeight ?? img.height / rows;
  const maxColors = Math.max(2, Math.min(32, Math.round(opts.maxColors ?? 12)));

  const sampled: Array<Array<[number, number, number, number]>> = [];
  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();

  for (let r = 0; r < rows; r++) {
    const row: Array<[number, number, number, number]> = [];
    for (let c = 0; c < cols; c++) {
      const px = Math.max(0, Math.min(img.width - 1, Math.floor(offsetX + (c + 0.5) * cellWidth)));
      const py = Math.max(0, Math.min(img.height - 1, Math.floor(offsetY + (r + 0.5) * cellHeight)));
      const i = (py * img.width + px) * 4;
      const rv = img.data[i] ?? 0;
      const gv = img.data[i + 1] ?? 0;
      const bv = img.data[i + 2] ?? 0;
      const av = img.data[i + 3] ?? 255;
      row.push([rv, gv, bv, av]);
      if (av >= 128) {
        const key = `${rv >> 4},${gv >> 4},${bv >> 4}`;
        const prev = buckets.get(key);
        if (prev) {
          prev.r += rv;
          prev.g += gv;
          prev.b += bv;
          prev.count += 1;
        } else {
          buckets.set(key, { r: rv, g: gv, b: bv, count: 1 });
        }
      }
    }
    sampled.push(row);
  }

  let palette: PaletteColor[];
  if (opts.palette && opts.palette.length > 0) {
    palette = opts.palette.map((p) => ({ ...p }));
  } else {
    const ranked = [...buckets.values()].sort((a, b) => b.count - a.count).slice(0, maxColors);
    palette = ranked.map((b, idx) => {
      const hex = toHex(b.r / b.count, b.g / b.count, b.b / b.count);
      return {
        id: `color-${idx + 1}`,
        name: `Color ${idx + 1}`,
        hex,
        symbol: SYMBOL_POOL[idx % SYMBOL_POOL.length] ?? '■',
      };
    });
    if (palette.length === 0) {
      palette = [{ id: 'color-1', name: 'Color 1', hex: '#111111', symbol: '■' }];
    }
  }

  const paletteRgb = palette.map((p) => parseHex(p.hex));
  const bgOption = opts.background ?? 'auto';
  let bgRgb: [number, number, number] | null = null;
  let background: string | null = null;
  if (bgOption !== 'none') {
    if (bgOption === 'auto') {
      const corners = [sampled[0]?.[0], sampled[0]?.[cols - 1], sampled[rows - 1]?.[0], sampled[rows - 1]?.[cols - 1]].filter(
        (x): x is [number, number, number, number] => Boolean(x && x[3] >= 128),
      );
      if (corners.length > 0) {
        const c = corners[0]!;
        bgRgb = [c[0], c[1], c[2]];
        background = toHex(c[0], c[1], c[2]);
      }
    } else if (/^#?[0-9a-f]{6}$/i.test(bgOption)) {
      bgRgb = parseHex(bgOption);
      background = toHex(bgRgb[0], bgRgb[1], bgRgb[2]);
    }
  }

  const colorCounts = new Array<number>(palette.length).fill(0);
  const cells: number[][] = [];
  const symbolRows: string[] = [];
  let filledCells = 0;

  for (let r = 0; r < rows; r++) {
    const rowCells: number[] = [];
    let sym = '';
    for (let c = 0; c < cols; c++) {
      const [rv, gv, bv, av] = sampled[r]![c]!;
      if (av < 128 || (bgRgb && colorDist2([rv, gv, bv], bgRgb) < 900)) {
        rowCells.push(-1);
        sym += '.';
        continue;
      }
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < paletteRgb.length; i++) {
        const d = colorDist2([rv, gv, bv], paletteRgb[i]!);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      rowCells.push(best);
      colorCounts[best]! += 1;
      filledCells += 1;
      sym += palette[best]!.symbol;
    }
    cells.push(rowCells);
    symbolRows.push(sym);
  }

  const totalCells = rows * cols;
  return {
    title: opts.title,
    width: cols,
    height: rows,
    grid: { offsetX, offsetY, cellWidth, cellHeight, cols, rows },
    palette,
    cells,
    symbolRows,
    background,
    stats: {
      totalCells,
      filledCells,
      emptyCells: totalCells - filledCells,
      colorsUsed: colorCounts.filter((n) => n > 0).length,
      colorCounts,
    },
  };
}
