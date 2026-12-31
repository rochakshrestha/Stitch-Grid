import { Resvg } from '@resvg/resvg-js';
import { computeStats } from './chart.ts';
import { gridColLabel, gridRowLabel } from './numbering.ts';
import { CRAFTS } from './presets.ts';
import { ChartError, type ChartDoc } from './types.ts';
import { renderProjectSVG, type ProjectDoc, type ProjectRenderOptions } from './project.ts';
import {
  renderGarmentSVG,
  type ComposedGarmentCore,
  type GarmentRenderOptions,
} from './garment-engine.ts';
import type { GarmentLayoutState } from './garment.ts';

export interface RenderSlice {
  rowStart: number;
  colStart: number;
  rowEnd: number;
  colEnd: number;
}

export interface RenderOptions {
  /** Pixel size of one cell in the SVG/PNG. Default 28. */
  cellSize?: number;
  showGrid?: boolean;
  /** Draw colored cells (and their symbols/grid). Set false for a legend-only key sheet. Default true. */
  showCells?: boolean;
  /** Default: craft dependent (true for cross-stitch & diamond painting). */
  showSymbols?: boolean;
  showNumbers?: boolean;
  showLegend?: boolean;
  showTitle?: boolean;
  background?: string;
  /** Opacity of the outer chart border, 0–1. Default 0.55. */
  borderOpacity?: number;
  /** Stroke width of the outer chart border. Default 1.5. */
  borderWidth?: number;
  /** Multiplier for grid line opacity, 0–2. Default 1 (0 hides grid lines). */
  gridOpacity?: number;
  /** Base grid line color as `#rrggbb` (default `#000000`). */
  gridColor?: string;
  /** Automatically switch grid lines to a contrasting color over dark cells (default false). */
  gridContrast?: boolean;
  /** Number printed for the rightmost (working-first) chart column (default 1; labels shift, cells stay the same). */
  startCol?: number;
  /** Number printed for the bottom (working-first) chart row (default 1). */
  startRow?: number;
  /** Highlight every Nth grid line (default 10; 0 disables the major highlight). */
  majorEvery?: number;
  /** Secondary highlight interval (default 5; 0 disables the minor highlight). */
  minorEvery?: number;
  /** Render only a 1-based inclusive sub-rectangle; numbering stays in chart coordinates. */
  slice?: RenderSlice;
  /** Optional caption drawn under the title (e.g. "Page 1 of 4 · Rows 1–15 · Cols 1–15"). */
  pageLabel?: string;
  /**
   * SVG layout. `standard` (default) is the styled chart sheet. `stitchfiddle` emits
   * Stitch Fiddle-style layers (`Grid` rects, grid line highlights, ruler numbers)
   * that can be re-imported losslessly by StitchGrid or opened in vector editors.
   */
  layout?: 'standard' | 'stitchfiddle';
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const n = parseInt(m[1]!, 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const DEFAULT_GRID_COLOR = '#000000';
const GRID_CONTRAST_LIGHT = '#ffffff';
const GRID_CONTRAST_DARK = '#000000';
const EMPTY_CELL_LUMINANCE = 0.97;
/** Extra opacity on auto-contrasted grid segments so they stay readable over dark cells. */
const GRID_CONTRAST_BOOST = 1.5;

function normalizeGridColor(value: string | undefined): string {
  if (typeof value === 'string') {
    const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (match) return `#${match[1]!.toLowerCase()}`;
  }
  return DEFAULT_GRID_COLOR;
}

interface GridContrastPair {
  base: string;
  alt: string;
  baseLum: number;
  altLum: number;
}

function gridContrastPair(base: string): GridContrastPair {
  const baseLum = luminance(base);
  const alt = baseLum > 0.55 ? GRID_CONTRAST_DARK : GRID_CONTRAST_LIGHT;
  return { base, alt, baseLum, altLum: luminance(alt) };
}

function pickGridColor(cellLum: number, pair: GridContrastPair): { color: string; alt: boolean } {
  const baseDist = Math.abs(cellLum - pair.baseLum);
  const altDist = Math.abs(cellLum - pair.altLum);
  if (altDist > baseDist + 0.04) return { color: pair.alt, alt: true };
  return { color: pair.base, alt: false };
}

const FONT = "'DM Sans', 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** Maximum output pixel area allowed for a single SVG/PNG render. */
export const MAX_RENDER_PIXELS = 64_000_000;

/** Render a chart as a standalone SVG string (chart image + numbered grid + legend). */
export function renderChartSVG(doc: ChartDoc, opts: RenderOptions = {}): string {
  if (opts.layout === 'stitchfiddle') return renderStitchFiddleSVG(doc, opts);
  const craft = CRAFTS[doc.craft];
  const cell = Math.max(8, Math.min(80, Math.round(opts.cellSize ?? 28)));
  const showCells = opts.showCells !== false;
  const showGrid = opts.showGrid !== false;
  const showSymbols = opts.showSymbols ?? craft.showSymbols;
  const showNumbers = opts.showNumbers !== false;
  const showLegend = opts.showLegend !== false;
  const showTitle = opts.showTitle === true;
  const bg = opts.background ?? '#ffffff';
  const borderOpacity = clamp(opts.borderOpacity ?? 0.55, 0, 1);
  const borderWidth = clamp(opts.borderWidth ?? 1.5, 0, 8);
  const gridOpacity = clamp(opts.gridOpacity ?? 1, 0, 2);
  const startCol = Number.isFinite(opts.startCol) ? Math.trunc(opts.startCol!) : 1;
  const startRow = Number.isFinite(opts.startRow) ? Math.trunc(opts.startRow!) : 1;
  const majorEvery = opts.majorEvery === undefined ? 10 : Math.max(0, Math.trunc(opts.majorEvery));
  const minorEvery = opts.minorEvery === undefined ? 5 : Math.max(0, Math.trunc(opts.minorEvery));

  const slice = opts.slice;
  const colStart = clamp(Math.floor(slice?.colStart ?? 1), 1, doc.width);
  const colEnd = clamp(Math.floor(slice?.colEnd ?? doc.width), colStart, doc.width);
  const rowStart = clamp(Math.floor(slice?.rowStart ?? 1), 1, doc.height);
  const rowEnd = clamp(Math.floor(slice?.rowEnd ?? doc.height), rowStart, doc.height);
  const cols = colEnd - colStart + 1;
  const rows = rowEnd - rowStart + 1;
  const isSliced = colStart !== 1 || colEnd !== doc.width || rowStart !== 1 || rowEnd !== doc.height;

  const pad = 18;
  const gutter = showCells && showNumbers ? Math.max(20, Math.round(cell * 0.8)) : 0;
  const pageLabel = opts.pageLabel?.trim() ?? '';
  const titleH = (showTitle ? 40 : 0) + (pageLabel ? 24 : 0);
  const originX = pad + gutter;
  const originY = pad + gutter + titleH;
  const gridW = showCells ? cols * cell : 0;
  const gridH = showCells ? rows * cell : 0;

  const statsDoc: ChartDoc = isSliced
    ? {
        ...doc,
        width: cols,
        height: rows,
        cells: doc.cells.slice(rowStart - 1, rowEnd).map((row) => row.slice(colStart - 1, colEnd)),
      }
    : doc;
  const stats = computeStats(statsDoc);

  // Legend layout — page slices only list colors that actually appear on that page.
  const legendItems = isSliced ? stats.palette.filter((c) => c.count > 0) : stats.palette;
  const hasLegend = showLegend && legendItems.length > 0;
  const legendBasis = Math.max(gridW + gutter, hasLegend ? 420 : 0);
  const legendCols = hasLegend ? Math.max(1, Math.floor((legendBasis - 8) / 168)) : 1;
  const legendRows = hasLegend ? Math.ceil(legendItems.length / legendCols) : 0;
  const legendTop = showCells ? originY + gridH + pad + 6 : originY;
  const legendH = hasLegend ? legendRows * 22 + 10 : 0;
  const totalW = Math.max(originX + gridW + pad, hasLegend ? 438 : 260);
  const totalH = originY + gridH + (showCells ? pad : 0) + legendH + (showCells ? 0 : pad);
  if (!Number.isFinite(totalW) || !Number.isFinite(totalH) || totalW * totalH > MAX_RENDER_PIXELS) {
    throw new ChartError(
      `Rendered image is too large (${totalW}x${totalH}); reduce cellSize, use page splitting, or render a smaller area.`,
    );
  }

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="${FONT}">`,
  );
  parts.push(`<rect width="${totalW}" height="${totalH}" fill="${bg}"/>`);

  if (showTitle) {
    parts.push(
      `<text x="${pad}" y="${pad + 24}" font-size="20" font-weight="700" fill="#1c2a2e">${esc(doc.title)}</text>`,
    );
  }
  if (pageLabel) {
    const labelY = pad + (showTitle ? 46 : 18);
    parts.push(
      `<text x="${pad}" y="${labelY}" font-size="12" font-weight="600" fill="#55666b">${esc(pageLabel)}</text>`,
    );
  }

  if (showCells) {
    // Empty-cell base
    parts.push(`<rect x="${originX}" y="${originY}" width="${gridW}" height="${gridH}" fill="#fbfaf7"/>`);

    // Cells
    for (let r = rowStart; r <= rowEnd; r++) {
      for (let c = colStart; c <= colEnd; c++) {
        const v = doc.cells[r - 1]![c - 1]!;
        if (v < 0 || v >= doc.palette.length) continue;
        const color = doc.palette[v]!;
        const x = originX + (c - colStart) * cell;
        const y = originY + (r - rowStart) * cell;
        parts.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${color.hex}"/>`);
      }
    }
  }

  // Grid lines (thicker/darker every 5 and 10 chart cells, even across page splits)
  if (showCells && showGrid && gridOpacity > 0) {
    const gridColor = normalizeGridColor(opts.gridColor);
    const contrastPair = opts.gridContrast === true ? gridContrastPair(gridColor) : null;
    const paletteLum = contrastPair ? doc.palette.map((c) => luminance(c.hex)) : [];
    const cellLumAt = (r: number, c: number) => {
      const v = doc.cells[r - 1]?.[c - 1] ?? -1;
      return v >= 0 && v < paletteLum.length ? paletteLum[v]! : EMPTY_CELL_LUMINANCE;
    };
    const lw = Math.max(1, cell / 28);
    const minorOp = clamp(0.08 * gridOpacity, 0, 1);
    const midOp = clamp(0.2 * gridOpacity, 0, 1);
    const boldOp = clamp(0.42 * gridOpacity, 0, 1);
    const lineIsBold = (index: number) => majorEvery > 0 && index % majorEvery === 0;
    const lineIsMid = (index: number) => !lineIsBold(index) && minorEvery > 0 && index % minorEvery === 0;
    const lineOpacity = (index: number) => (lineIsBold(index) ? boldOp : lineIsMid(index) ? midOp : minorOp);
    const lineWidth = (index: number) => (lineIsBold(index) ? lw * 1.8 : lw);
    const clampOp = (value: number) => clamp(value, 0, 1);
    for (let i = 1; i < cols; i++) {
      const globalCol = colStart - 1 + i;
      const x = originX + i * cell;
      const width = lineWidth(globalCol);
      if (!contrastPair) {
        parts.push(
          `<line x1="${x}" y1="${originY}" x2="${x}" y2="${originY + gridH}" stroke="${gridColor}" stroke-opacity="${lineOpacity(globalCol)}" stroke-width="${width}"/>`,
        );
        continue;
      }
      const baseOp = lineOpacity(globalCol);
      let runStart = rowStart;
      let runColor = '';
      let runOp = 0;
      const flush = (endRow: number) => {
        if (!runColor) return;
        const y1 = originY + (runStart - rowStart) * cell;
        const y2 = originY + (endRow - rowStart + 1) * cell;
        parts.push(
          `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${runColor}" stroke-opacity="${runOp}" stroke-width="${width}"/>`,
        );
      };
      for (let r = rowStart; r <= rowEnd; r++) {
        const lum = (cellLumAt(r, globalCol) + cellLumAt(r, globalCol + 1)) / 2;
        const picked = pickGridColor(lum, contrastPair);
        const op = clampOp(baseOp * (picked.alt ? GRID_CONTRAST_BOOST : 1));
        if (runColor && (picked.color !== runColor || op !== runOp)) {
          flush(r - 1);
          runStart = r;
        }
        runColor = picked.color;
        runOp = op;
      }
      flush(rowEnd);
    }
    for (let i = 1; i < rows; i++) {
      const globalRow = rowStart - 1 + i;
      const y = originY + i * cell;
      const width = lineWidth(globalRow);
      if (!contrastPair) {
        parts.push(
          `<line x1="${originX}" y1="${y}" x2="${originX + gridW}" y2="${y}" stroke="${gridColor}" stroke-opacity="${lineOpacity(globalRow)}" stroke-width="${width}"/>`,
        );
        continue;
      }
      const baseOp = lineOpacity(globalRow);
      let runStart = colStart;
      let runColor = '';
      let runOp = 0;
      const flush = (endCol: number) => {
        if (!runColor) return;
        const x1 = originX + (runStart - colStart) * cell;
        const x2 = originX + (endCol - colStart + 1) * cell;
        parts.push(
          `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${runColor}" stroke-opacity="${runOp}" stroke-width="${width}"/>`,
        );
      };
      for (let c = colStart; c <= colEnd; c++) {
        const lum = (cellLumAt(globalRow, c) + cellLumAt(globalRow + 1, c)) / 2;
        const picked = pickGridColor(lum, contrastPair);
        const op = clampOp(baseOp * (picked.alt ? GRID_CONTRAST_BOOST : 1));
        if (runColor && (picked.color !== runColor || op !== runOp)) {
          flush(c - 1);
          runStart = c;
        }
        runColor = picked.color;
        runOp = op;
      }
      flush(colEnd);
    }
  }
  if (showCells && borderOpacity > 1e-3 && borderWidth > 0) {
    parts.push(
      `<rect x="${originX}" y="${originY}" width="${gridW}" height="${gridH}" fill="none" stroke="#1c2a2e" stroke-opacity="${borderOpacity}" stroke-width="${borderWidth}"/>`,
    );
  }

  // Symbols
  if (showCells && showSymbols && cell >= 10) {
    const fs = Math.max(8, cell * 0.52);
    for (let r = rowStart; r <= rowEnd; r++) {
      for (let c = colStart; c <= colEnd; c++) {
        const v = doc.cells[r - 1]![c - 1]!;
        if (v < 0 || v >= doc.palette.length) continue;
        const color = doc.palette[v]!;
        const x = originX + (c - colStart) * cell + cell / 2;
        const y = originY + (r - rowStart) * cell + cell / 2 + fs * 0.36;
        const fill = luminance(color.hex) > 0.62 ? '#111827' : '#ffffff';
        parts.push(
          `<text x="${x}" y="${y}" font-size="${fs.toFixed(1)}" font-weight="700" text-anchor="middle" fill="${fill}">${esc(color.symbol)}</text>`,
        );
      }
    }
  }

  // Numbers
  if (showCells && showNumbers && cell >= 10) {
    const fs = Math.max(8, Math.min(14, cell * 0.4));
    for (let c = colStart; c <= colEnd; c++) {
      const x = originX + (c - colStart) * cell + cell / 2;
      parts.push(
        `<text x="${x}" y="${originY - 6}" font-size="${fs.toFixed(1)}" font-weight="600" text-anchor="middle" fill="#55666b">${gridColLabel(c, doc.width, startCol)}</text>`,
      );
    }
    for (let r = rowStart; r <= rowEnd; r++) {
      const y = originY + (r - rowStart) * cell + cell / 2 + fs * 0.36;
      parts.push(
        `<text x="${originX - 7}" y="${y}" font-size="${fs.toFixed(1)}" font-weight="600" text-anchor="end" fill="#55666b">${gridRowLabel(r, doc.height, startRow)}</text>`,
      );
    }
  }

  // Legend
  if (hasLegend) {
    const colW = (legendBasis - 8) / legendCols;
    legendItems.forEach((color, i) => {
      const col = i % legendCols;
      const row = Math.floor(i / legendCols);
      const x = (showCells ? originX : pad) + col * colW;
      const y = legendTop + row * 22;
      const sw = 15;
      parts.push(`<rect x="${x}" y="${y}" width="${sw}" height="${sw}" rx="3" fill="${color.hex}" stroke="#1c2a2e" stroke-opacity="0.35" stroke-width="1"/>`);
      parts.push(
        `<text x="${x + sw / 2}" y="${y + sw / 2 + 4}" font-size="10" font-weight="700" text-anchor="middle" fill="${luminance(color.hex) > 0.62 ? '#111827' : '#ffffff'}">${esc(color.symbol)}</text>`,
      );
      parts.push(
        `<text x="${x + sw + 6}" y="${y + 12}" font-size="12" font-weight="500" fill="#2b3a3f">${esc(color.name)} · ${color.count}</text>`,
      );
    });
  }

  parts.push('</svg>');
  return parts.join('');
}

/**
 * Render a chart in Stitch Fiddle's layered SVG layout: one `<rect>` per cell in
 * `<g id="Grid">`, optional grid highlights and numbered rulers in separate groups.
 * Empty cells are emitted with `fill="none"` so the full grid geometry round-trips.
 */
export function renderStitchFiddleSVG(doc: ChartDoc, opts: RenderOptions = {}): string {
  const cell = clamp(Math.round(opts.cellSize ?? 32), 8, 80);
  const showCells = opts.showCells !== false;
  const showGrid = opts.showGrid !== false && showCells;
  const showNumbers = opts.showNumbers !== false;
  const showSymbols = opts.showSymbols ?? CRAFTS[doc.craft].showSymbols;
  const startCol = Number.isFinite(opts.startCol) ? Math.trunc(opts.startCol!) : 1;
  const startRow = Number.isFinite(opts.startRow) ? Math.trunc(opts.startRow!) : 1;
  const majorEvery = opts.majorEvery === undefined ? 10 : Math.max(0, Math.trunc(opts.majorEvery));
  const minorEvery = opts.minorEvery === undefined ? 5 : Math.max(0, Math.trunc(opts.minorEvery));
  const gridOpacity = clamp(opts.gridOpacity ?? 1, 0, 2);
  const hasCustomGridColor = typeof opts.gridColor === 'string' && /^#?[0-9a-f]{6}$/i.test(opts.gridColor.trim());
  const gridColor = normalizeGridColor(opts.gridColor);
  const contrastPair = opts.gridContrast === true ? gridContrastPair(hasCustomGridColor ? gridColor : DEFAULT_GRID_COLOR) : null;
  const paletteLum = contrastPair ? doc.palette.map((c) => luminance(c.hex)) : [];

  const slice = opts.slice;
  const colStart = clamp(Math.floor(slice?.colStart ?? 1), 1, doc.width);
  const colEnd = clamp(Math.floor(slice?.colEnd ?? doc.width), colStart, doc.width);
  const rowStart = clamp(Math.floor(slice?.rowStart ?? 1), 1, doc.height);
  const rowEnd = clamp(Math.floor(slice?.rowEnd ?? doc.height), rowStart, doc.height);
  const cols = colEnd - colStart + 1;
  const rows = rowEnd - rowStart + 1;

  const pad = cell;
  const originX = pad;
  const originY = pad;
  const gridW = cols * cell;
  const gridH = rows * cell;
  const totalW = gridW + pad * 2;
  const totalH = gridH + pad * 2;
  if (!Number.isFinite(totalW) || !Number.isFinite(totalH) || totalW * totalH > MAX_RENDER_PIXELS) {
    throw new ChartError(
      `Rendered image is too large (${totalW}x${totalH}); reduce cellSize, use page splitting, or render a smaller area.`,
    );
  }
  const strokeWidth = Math.max(0.5, Math.round((cell / 30) * 1000) / 1000);
  const labelSize = Math.max(8, Math.round(cell * 0.4 * 100) / 100);
  const title = esc(doc.title || 'StitchGrid chart');

  const parts: string[] = [];
  parts.push('<?xml version="1.0" encoding="utf-8" ?>');
  parts.push('<!-- Created with StitchGrid -->');
  parts.push(
    `<svg version="1.1" xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}">`,
  );
  parts.push(`<title>${title}</title>`);
  parts.push(`<desc>${title}</desc>`);

  // Cell layer — one rect per cell, including empty cells with fill="none".
  parts.push('<g id="Grid">');
  for (let r = rowStart; r <= rowEnd; r++) {
    for (let c = colStart; c <= colEnd; c++) {
      const v = doc.cells[r - 1]![c - 1]!;
      const fill = v >= 0 && v < doc.palette.length ? doc.palette[v]!.hex : 'none';
      const x = originX + (c - colStart) * cell;
      const y = originY + (r - rowStart) * cell;
      let strokeAttrs = '';
      if (showGrid && gridOpacity > 0) {
        let stroke = hasCustomGridColor ? gridColor : '#dddddd';
        if (contrastPair) {
          const lum = v >= 0 && v < paletteLum.length ? paletteLum[v]! : EMPTY_CELL_LUMINANCE;
          stroke = pickGridColor(lum, contrastPair).color;
        }
        strokeAttrs = ` stroke="${stroke}" stroke-width="${strokeWidth}"`;
      }
      parts.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${fill}"${strokeAttrs}/>`);
    }
  }
  parts.push('</g>');

  // Major/minor guide highlights, kept out of the Grid layer so importers ignore them.
  if (showGrid && gridOpacity > 0 && (majorEvery > 0 || minorEvery > 0)) {
    const lines: string[] = [];
    const highlightWidth = Math.max(1, strokeWidth * 2);
    let highlightMajor = hasCustomGridColor ? gridColor : '#000000';
    let highlightMinor = hasCustomGridColor ? gridColor : '#aaaaaa';
    if (contrastPair) {
      let sum = 0;
      let count = 0;
      for (let r = rowStart; r <= rowEnd; r++) {
        for (let c = colStart; c <= colEnd; c++) {
          const v = doc.cells[r - 1]![c - 1]!;
          sum += v >= 0 && v < paletteLum.length ? paletteLum[v]! : EMPTY_CELL_LUMINANCE;
          count++;
        }
      }
      const picked = pickGridColor(count > 0 ? sum / count : EMPTY_CELL_LUMINANCE, contrastPair).color;
      highlightMajor = picked;
      highlightMinor = picked;
    }
    const addLine = (x1: number, y1: number, x2: number, y2: number, index: number) => {
      const major = majorEvery > 0 && index % majorEvery === 0;
      const minor = minorEvery > 0 && index % minorEvery === 0;
      if (!major && !minor) return;
      const stroke = major ? highlightMajor : highlightMinor;
      const opacity = clamp((major ? 0.65 : 0.4) * gridOpacity, 0, 1);
      lines.push(
        `<line x1="${roundSvg(x1)}" y1="${roundSvg(y1)}" x2="${roundSvg(x2)}" y2="${roundSvg(y2)}" stroke-linecap="none" stroke="${stroke}" stroke-opacity="${roundSvg(opacity)}" stroke-width="${highlightWidth}"/>`,
      );
    };
    for (let i = 1; i < cols; i++) {
      const x = originX + i * cell;
      addLine(x, originY, x, originY + gridH, i);
    }
    for (let i = 1; i < rows; i++) {
      const y = originY + i * cell;
      addLine(originX, y, originX + gridW, y, i);
    }
    if (lines.length > 0) {
      parts.push('<g id="Grid_line_highlights">');
      parts.push(...lines);
      parts.push('</g>');
    }
  }

  if (showCells && showSymbols && cell >= 10) {
    const fs = Math.max(8, cell * 0.52);
    const symbols: string[] = [];
    for (let r = rowStart; r <= rowEnd; r++) {
      for (let c = colStart; c <= colEnd; c++) {
        const v = doc.cells[r - 1]![c - 1]!;
        if (v < 0 || v >= doc.palette.length) continue;
        const color = doc.palette[v]!;
        const x = originX + (c - colStart) * cell + cell / 2;
        const y = originY + (r - rowStart) * cell + cell / 2 + fs * 0.36;
        symbols.push(
          `<text x="${roundSvg(x)}" y="${roundSvg(y)}" font-family="Arial" font-size="${roundSvg(fs)}" font-weight="700" text-anchor="middle" fill="${luminance(color.hex) > 0.62 ? '#111827' : '#ffffff'}">${esc(color.symbol)}</text>`,
        );
      }
    }
    if (symbols.length > 0) {
      parts.push('<g id="Symbols">');
      parts.push(...symbols);
      parts.push('</g>');
    }
  }

  if (showNumbers) {
    const numbers: string[] = [];
    for (let c = colStart; c <= colEnd; c++) {
      const x = originX + (c - colStart) * cell + cell / 2;
      const label = gridColLabel(c, doc.width, startCol);
      numbers.push(`<text x="${roundSvg(x)}" y="${roundSvg(originY - labelSize * 0.45)}" text-anchor="middle" fill="#000000" font-family="Arial" font-size="${labelSize}">${label}</text>`);
      numbers.push(`<text x="${roundSvg(x)}" y="${roundSvg(totalH - pad + labelSize)}" text-anchor="middle" fill="#000000" font-family="Arial" font-size="${labelSize}">${label}</text>`);
    }
    for (let r = rowStart; r <= rowEnd; r++) {
      const y = originY + (r - rowStart) * cell + cell / 2 + labelSize * 0.36;
      const label = gridRowLabel(r, doc.height, startRow);
      numbers.push(`<text x="${roundSvg(originX / 2)}" y="${roundSvg(y)}" text-anchor="middle" fill="#000000" font-family="Arial" font-size="${labelSize}">${label}</text>`);
      numbers.push(`<text x="${roundSvg(totalW - pad / 2)}" y="${roundSvg(y)}" text-anchor="middle" fill="#000000" font-family="Arial" font-size="${labelSize}">${label}</text>`);
    }
    if (numbers.length > 0) {
      parts.push('<g id="Ruler_numbers">');
      parts.push(...numbers);
      parts.push('</g>');
    }
  }

  parts.push('</svg>');
  return parts.join('\n');
}

function roundSvg(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Rasterize a chart to PNG bytes. */
export function renderChartPNG(doc: ChartDoc, opts: RenderOptions = {}): Uint8Array {
  const svg = renderChartSVG(doc, opts);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: true, defaultFontFamily: 'Helvetica' },
  });
  return resvg.render().asPng();
}

/** Rasterize a composite multi-part project to PNG bytes. */
export function renderProjectPNG(project: ProjectDoc, opts: ProjectRenderOptions = {}): Uint8Array {
  const svg = renderProjectSVG(project, opts);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: true, defaultFontFamily: 'Helvetica' },
  });
  return resvg.render().asPng();
}

/** Rasterize a composed garment view (mockup / schematic / flat) to PNG bytes. */
export function renderGarmentPNG(
  composed: ComposedGarmentCore,
  layout: GarmentLayoutState,
  opts: GarmentRenderOptions = {},
): Uint8Array {
  const svg = renderGarmentSVG(composed, layout, opts);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'original' },
    font: { loadSystemFonts: true, defaultFontFamily: 'Helvetica' },
  });
  return resvg.render().asPng();
}
