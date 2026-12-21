import { Resvg } from '@resvg/resvg-js';
import { computeStats } from './chart.ts';
import { gridColLabel, gridRowLabel } from './numbering.ts';
import { CRAFTS } from './presets.ts';
import type { ChartDoc } from './types.ts';
import { renderProjectSVG, type ProjectDoc, type ProjectRenderOptions } from './project.ts';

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

const FONT = "'DM Sans', 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** Render a chart as a standalone SVG string (chart image + numbered grid + legend). */
export function renderChartSVG(doc: ChartDoc, opts: RenderOptions = {}): string {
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
    const lw = Math.max(1, cell / 28);
    const minorOp = clamp(0.08 * gridOpacity, 0, 1);
    const midOp = clamp(0.2 * gridOpacity, 0, 1);
    const boldOp = clamp(0.42 * gridOpacity, 0, 1);
    const lineIsBold = (index: number) => majorEvery > 0 && index % majorEvery === 0;
    const lineIsMid = (index: number) => !lineIsBold(index) && minorEvery > 0 && index % minorEvery === 0;
    for (let i = 1; i < cols; i++) {
      const globalCol = colStart - 1 + i;
      const bold = lineIsBold(globalCol);
      const mid = lineIsMid(globalCol);
      const x = originX + i * cell;
      parts.push(
        `<line x1="${x}" y1="${originY}" x2="${x}" y2="${originY + gridH}" stroke="#000" stroke-opacity="${bold ? boldOp : mid ? midOp : minorOp}" stroke-width="${bold ? lw * 1.8 : lw}"/>`,
      );
    }
    for (let i = 1; i < rows; i++) {
      const globalRow = rowStart - 1 + i;
      const bold = lineIsBold(globalRow);
      const mid = lineIsMid(globalRow);
      const y = originY + i * cell;
      parts.push(
        `<line x1="${originX}" y1="${y}" x2="${originX + gridW}" y2="${y}" stroke="#000" stroke-opacity="${bold ? boldOp : mid ? midOp : minorOp}" stroke-width="${bold ? lw * 1.8 : lw}"/>`,
      );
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
