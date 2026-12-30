import type { ImportAnalysis, PaletteColor, RgbaImage } from '@stitchgrid/core';

export const MAX_ANALYSIS_SIDE = 2000;
export const MAX_FILE_BYTES = 30 * 1024 * 1024;
export const MAX_SVG_FILE_BYTES = 5 * 1024 * 1024;

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '').trim();
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      Number.parseInt(clean[0]! + clean[0]!, 16),
      Number.parseInt(clean[1]! + clean[1]!, 16),
      Number.parseInt(clean[2]! + clean[2]!, 16),
    ];
  }
  const n = Number.parseInt(clean.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function contrastTextForHex(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 165 ? '#1d2b2f' : '#ffffff';
}

export function previewGridMetrics(
  width: number,
  height: number,
): { cell: number; gutter: number; canvasWidth: number; canvasHeight: number } {
  const maxDim = Math.max(1, width, height);
  const cell = Math.max(8, Math.min(48, Math.floor(1200 / maxDim)));
  const gutter = Math.max(16, Math.min(42, Math.round(cell * 1.15)));
  return { cell, gutter, canvasWidth: width * cell + gutter, canvasHeight: height * cell + gutter };
}

export function recomputeAnalysisStats(analysis: ImportAnalysis, nextCells: number[][]): ImportAnalysis {
  const colorCounts = new Array<number>(analysis.palette.length).fill(0);
  let filledCells = 0;
  for (const row of nextCells) {
    for (const v of row) {
      if (v >= 0 && v < colorCounts.length) {
        colorCounts[v]! += 1;
        filledCells += 1;
      }
    }
  }
  const totalCells = analysis.width * analysis.height;
  const symbolRows = nextCells.map((row) =>
    row.map((v) => (v >= 0 && analysis.palette[v] ? analysis.palette[v]!.symbol : '.')).join(''),
  );
  return {
    ...analysis,
    cells: nextCells,
    symbolRows,
    stats: {
      totalCells,
      filledCells,
      emptyCells: totalCells - filledCells,
      colorsUsed: colorCounts.filter((n) => n > 0).length,
      colorCounts,
    },
  };
}

/**
 * Apply user palette edits (merges/deletes) on top of an analyzed grid while
 * preserving cell indices, preview rendering, stats and the submitted payload.
 */
export function applyPaletteEdits(
  base: ImportAnalysis,
  merges: Record<string, string>,
  deleted: string[],
): ImportAnalysis {
  const hasMerges = Object.keys(merges).length > 0;
  if (!hasMerges && deleted.length === 0) return base;

  const deletedSet = new Set(deleted.map((h) => h.toLowerCase()));
  const normalizedMerges: Record<string, string> = {};
  for (const [from, to] of Object.entries(merges)) {
    normalizedMerges[from.toLowerCase()] = to.toLowerCase();
  }
  const resolveHex = (hex: string): string | null => {
    let cur = hex.toLowerCase();
    const seen = new Set<string>();
    while (normalizedMerges[cur] && !seen.has(cur)) {
      seen.add(cur);
      cur = normalizedMerges[cur]!;
    }
    return deletedSet.has(cur) ? null : cur;
  };

  const baseByHex = new Map(base.palette.map((c) => [c.hex.toLowerCase(), c]));
  const nextPalette: PaletteColor[] = [];
  const hexToNewIndex = new Map<string, number>();
  for (const color of base.palette) {
    const target = resolveHex(color.hex);
    if (!target || !baseByHex.has(target) || hexToNewIndex.has(target)) continue;
    hexToNewIndex.set(target, nextPalette.length);
    nextPalette.push({ ...baseByHex.get(target)! });
  }

  const oldToNew = base.palette.map((color) => {
    const target = resolveHex(color.hex);
    if (!target) return -1;
    return hexToNewIndex.get(target) ?? -1;
  });
  const nextCells = base.cells.map((row) =>
    row.map((v) => (v >= 0 && v < oldToNew.length ? oldToNew[v]! : -1)),
  );
  const remapped: ImportAnalysis = { ...base, palette: nextPalette, cells: nextCells };
  return recomputeAnalysisStats(remapped, nextCells);
}

/** Build a clean per-cell raster so an imported SVG grid can reuse the live preview + palette controls. */
export function svgAnalysisToRaster(analysis: ImportAnalysis): { image: RgbaImage; cellPx: number } {
  const cellPx = Math.max(1, Math.min(12, Math.floor(MAX_ANALYSIS_SIDE / Math.max(analysis.width, analysis.height))));
  const width = analysis.width * cellPx;
  const height = analysis.height * cellPx;
  const data = new Uint8ClampedArray(width * height * 4);
  const paletteRgb = analysis.palette.map((c) => parseHexRgb(c.hex));
  for (let r = 0; r < analysis.height; r++) {
    for (let c = 0; c < analysis.width; c++) {
      const v = analysis.cells[r]?.[c] ?? -1;
      if (v < 0 || !paletteRgb[v]) continue;
      const [pr, pg, pb] = paletteRgb[v]!;
      for (let y = r * cellPx; y < (r + 1) * cellPx; y++) {
        for (let x = c * cellPx; x < (c + 1) * cellPx; x++) {
          const i = (y * width + x) * 4;
          data[i] = pr;
          data[i + 1] = pg;
          data[i + 2] = pb;
          data[i + 3] = 255;
        }
      }
    }
  }
  return { image: { width, height, data }, cellPx };
}
