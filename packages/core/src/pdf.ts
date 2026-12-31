import { computeStats } from './chart.ts';
import { gridColLabel, gridRowLabel } from './numbering.ts';
import { CRAFTS } from './presets.ts';
import { pageLabelOf, planPages, type PagePlan } from './pages.ts';
import type { ChartDoc } from './types.ts';
import type { RenderSlice } from './render.ts';

export interface PdfRenderOptions {
  /** Preferred maximum cell edge in PDF points (fitted down to fit the page). Default 18. */
  cellSize?: number;
  showCells?: boolean;
  showGrid?: boolean;
  showSymbols?: boolean;
  showNumbers?: boolean;
  showLegend?: boolean;
  showTitle?: boolean;
  background?: string;
  borderOpacity?: number;
  borderWidth?: number;
  gridOpacity?: number;
  gridColor?: string;
  gridContrast?: boolean;
  startCol?: number;
  startRow?: number;
  majorEvery?: number;
  minorEvery?: number;
  slice?: RenderSlice;
  pageLabel?: string;
  /** Split the chart into printable pages; pass both to enable splitting. */
  pageCols?: number;
  pageRows?: number;
  pageSize?: 'a4' | 'letter';
  orientation?: 'auto' | 'portrait' | 'landscape';
}

const FONT = 'Helvetica';
const FONT_BOLD = 'Helvetica-Bold';
const PAGE_SIZES = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
} as const;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function pdfText(input: string): string {
  const ascii = input
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2190]/g, '<-')
    .replace(/[\u2192]/g, '->')
    .replace(/[\u2022\u00b7]/g, '*')
    .replace(/[^\x20-\x7e]/g, '?');
  return ascii.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [1, 1, 1];
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function blend(fg: [number, number, number], bg: [number, number, number], alpha: number): [number, number, number] {
  const a = clamp(alpha, 0, 1);
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
}

function rgb(color: [number, number, number], stroke = false): string {
  const f = (n: number) => Number(n.toFixed(4));
  return `${f(color[0])} ${f(color[1])} ${f(color[2])} ${stroke ? 'RG' : 'rg'}`;
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function normalizePdfHex(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim());
  return match ? `#${match[1]!.toLowerCase()}` : undefined;
}

function rgbLuminance(color: [number, number, number]): number {
  return 0.2126 * color[0] + 0.7152 * color[1] + 0.0722 * color[2];
}

class PdfCanvas {
  private ops: string[] = [];
  constructor(
    private pageHeight: number,
    private bg: [number, number, number],
  ) {}

  /** Draw text with a top-based baseline y (PDF coordinates are flipped here). */
  text(
    value: string,
    x: number,
    baselineTopY: number,
    size: number,
    color: [number, number, number],
    opts: { bold?: boolean; align?: 'left' | 'center' | 'right' } = {},
  ) {
    const clean = pdfText(value);
    if (!clean) return;
    const factor = opts.bold ? 0.56 : 0.53;
    const approxWidth = clean.length * size * factor;
    let px = x;
    if (opts.align === 'center') px -= approxWidth / 2;
    else if (opts.align === 'right') px -= approxWidth;
    const y = this.pageHeight - baselineTopY;
    this.ops.push(`BT /${opts.bold ? 'F2' : 'F1'} ${size.toFixed(2)} Tf ${rgb(color)} ${px.toFixed(2)} ${y.toFixed(2)} Td (${clean}) Tj ET`);
  }

  rect(x: number, topY: number, w: number, h: number, fill?: [number, number, number], stroke?: [number, number, number], lineWidth = 1) {
    if (w <= 0 || h <= 0) return;
    const y = this.pageHeight - topY - h;
    if (fill) this.ops.push(`q ${rgb(fill)} ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f Q`);
    if (stroke) this.ops.push(`q ${lineWidth.toFixed(3)} w ${rgb(stroke, true)} ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S Q`);
  }

  line(x1: number, topY1: number, x2: number, topY2: number, color: [number, number, number], width: number) {
    const y1 = this.pageHeight - topY1;
    const y2 = this.pageHeight - topY2;
    this.ops.push(`q ${width.toFixed(3)} w ${rgb(color, true)} ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S Q`);
  }

  toString(): string {
    const bg = rgb(this.bg);
    return `q ${bg} 0 0 ${this.pageWidthValue} ${this.pageHeight} re f Q\n${this.ops.join('\n')}`;
  }

  private pageWidthValue = 0;
  setPageWidth(width: number) {
    this.pageWidthValue = width;
  }
}

interface ResolvedPage {
  plan: PagePlan;
  slice: RenderSlice;
  label: string;
  cols: number;
  rows: number;
}

function legendItemsFor(doc: ChartDoc, page: ResolvedPage, isSliced: boolean) {
  if (!isSliced) return computeStats(doc).palette;
  const slicedDoc: ChartDoc = {
    ...doc,
    width: page.cols,
    height: page.rows,
    cells: doc.cells.slice(page.slice.rowStart - 1, page.slice.rowEnd).map((row) => row.slice(page.slice.colStart - 1, page.slice.colEnd)),
  };
  return computeStats(slicedDoc).palette.filter((c) => c.count > 0);
}

function drawPdfPage(doc: ChartDoc, page: ResolvedPage, opts: PdfRenderOptions, pageW: number, pageH: number): string {
  const bgHex = opts.background ?? '#ffffff';
  const bg = hexToRgb(bgHex);
  const black: [number, number, number] = [0.11, 0.16, 0.18];
  const muted: [number, number, number] = [0.33, 0.4, 0.42];
  const showCells = opts.showCells !== false;
  const showGrid = opts.showGrid !== false;
  const showSymbols = opts.showSymbols ?? CRAFTS[doc.craft]?.showSymbols ?? false;
  const showNumbers = opts.showNumbers !== false;
  const showLegend = opts.showLegend !== false;
  const showTitle = opts.showTitle === true;
  const borderOpacity = clamp(opts.borderOpacity ?? 0.55, 0, 1);
  const borderWidth = clamp(opts.borderWidth ?? 1.5, 0, 8);
  const gridOpacity = clamp(opts.gridOpacity ?? 1, 0, 2);
  const customGridHex = normalizePdfHex(opts.gridColor);
  const gridBaseRgb: [number, number, number] = customGridHex ? hexToRgb(customGridHex) : black;
  const gridBaseLum = rgbLuminance(gridBaseRgb);
  const gridAltRgb: [number, number, number] = gridBaseLum > 0.55 ? [0, 0, 0] : [1, 1, 1];
  const gridAltLum = rgbLuminance(gridAltRgb);
  const gridContrast = opts.gridContrast === true;
  const paletteLum = gridContrast ? doc.palette.map((p) => luminance(p.hex)) : [];
  const startCol = Number.isFinite(opts.startCol) ? Math.trunc(opts.startCol!) : 1;
  const startRow = Number.isFinite(opts.startRow) ? Math.trunc(opts.startRow!) : 1;
  const majorEvery = opts.majorEvery === undefined ? 10 : Math.max(0, Math.trunc(opts.majorEvery));
  const minorEvery = opts.minorEvery === undefined ? 5 : Math.max(0, Math.trunc(opts.minorEvery));
  const lineIsBold = (index: number) => majorEvery > 0 && index % majorEvery === 0;
  const lineIsMid = (index: number) => !lineIsBold(index) && minorEvery > 0 && index % minorEvery === 0;
  const margin = 28;
  const titleH = showTitle ? 26 : 0;
  const labelH = page.label ? 15 : 0;

  const canvas = new PdfCanvas(pageH, bg);
  canvas.setPageWidth(pageW);
  if (showTitle) canvas.text(doc.title, margin, margin + 17, 17, black, { bold: true });
  if (page.label) canvas.text(page.label, margin, margin + titleH + 10, 9.5, muted);

  const isSliced = page.slice.rowStart !== 1 || page.slice.rowEnd !== doc.height || page.slice.colStart !== 1 || page.slice.colEnd !== doc.width;
  const legendItems = legendItemsFor(doc, page, isSliced);
  const hasLegend = showLegend && legendItems.length > 0;
  const contentW = pageW - margin * 2;
  const contentH = pageH - margin * 2;

  if (!showCells) {
    if (hasLegend) {
      const cols = Math.max(1, Math.floor(contentW / 178));
      const itemH = 17;
      const top = margin + titleH + labelH + 4;
      legendItems.forEach((color, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = margin + col * (contentW / cols);
        const y = top + row * itemH;
        canvas.rect(x, y, 11, 11, hexToRgb(color.hex), blend(black, bg, 0.25), 0.5);
        canvas.text(color.symbol, x + 5.5, y + 8.5, 7, luminance(color.hex) > 0.62 ? black : [1, 1, 1], { bold: true, align: 'center' });
        canvas.text(`${color.name} · ${color.count}`, x + 16, y + 9, 9.5, black);
      });
    }
    return canvas.toString();
  }

  const requestedCell = clamp(opts.cellSize ?? 18, 4, 30);
  const gutterWanted = showNumbers ? 16 : 0;
  let cell = requestedCell;
  let gridW = page.cols * cell;
  let gridH = page.rows * cell;
  let legendCols = 1;
  let legendRows = 0;
  let legendH = 0;

  for (let iter = 0; iter < 6; iter++) {
    gridW = page.cols * cell;
    gridH = page.rows * cell;
    legendCols = hasLegend ? Math.max(1, Math.floor((gridW + gutterWanted - 6) / 160)) : 1;
    legendRows = hasLegend ? Math.ceil(legendItems.length / legendCols) : 0;
    legendH = hasLegend ? legendRows * 15 + 8 : 0;
    const maxCellW = (contentW - gutterWanted) / page.cols;
    const maxCellH = (contentH - titleH - labelH - gutterWanted - (hasLegend ? legendH + 10 : 0)) / page.rows;
    const next = Math.max(1, Math.min(requestedCell, maxCellW, maxCellH));
    if (Math.abs(next - cell) < 0.01) break;
    cell = next;
  }
  gridW = page.cols * cell;
  gridH = page.rows * cell;
  const gutter = showNumbers && cell >= 5 ? gutterWanted : 0;
  const originX = margin + gutter;
  const originY = margin + titleH + labelH + gutter;

  // Empty-cell base
  canvas.rect(originX, originY, gridW, gridH, [0.984, 0.98, 0.969]);

  // Cells
  for (let r = page.slice.rowStart; r <= page.slice.rowEnd; r++) {
    for (let c = page.slice.colStart; c <= page.slice.colEnd; c++) {
      const v = doc.cells[r - 1]?.[c - 1] ?? -1;
      if (v < 0 || v >= doc.palette.length) continue;
      const color = doc.palette[v]!;
      const x = originX + (c - page.slice.colStart) * cell;
      const y = originY + (r - page.slice.rowStart) * cell;
      canvas.rect(x, y, cell, cell, hexToRgb(color.hex));
    }
  }

  // Grid lines
  if (showGrid && gridOpacity > 0) {
    const lw = Math.max(0.35, cell / 20);
    const minorOp = clamp(0.08 * gridOpacity, 0, 1);
    const midOp = clamp(0.2 * gridOpacity, 0, 1);
    const boldOp = clamp(0.42 * gridOpacity, 0, 1);
    const minor = blend(gridBaseRgb, bg, minorOp);
    const mid = blend(gridBaseRgb, bg, midOp);
    const bold = blend(gridBaseRgb, bg, boldOp);
    const cellLumAt = (r: number, c: number) => {
      const v = doc.cells[r - 1]?.[c - 1] ?? -1;
      return v >= 0 && v < paletteLum.length ? paletteLum[v]! : 0.97;
    };
    const gridSegmentColor = (cellLum: number, alpha: number): [number, number, number] => {
      const baseDist = Math.abs(cellLum - gridBaseLum);
      const altDist = Math.abs(cellLum - gridAltLum);
      const useAlt = altDist > baseDist + 0.04;
      return blend(useAlt ? gridAltRgb : gridBaseRgb, bg, clamp(alpha * (useAlt ? 1.5 : 1), 0, 1));
    };
    for (let i = 1; i < page.cols; i++) {
      const globalCol = page.slice.colStart - 1 + i;
      const width = lineIsBold(globalCol) ? lw * 1.8 : lw;
      const alpha = lineIsBold(globalCol) ? boldOp : lineIsMid(globalCol) ? midOp : minorOp;
      const x = originX + i * cell;
      if (!gridContrast) {
        const color = lineIsBold(globalCol) ? bold : lineIsMid(globalCol) ? mid : minor;
        canvas.line(x, originY, x, originY + gridH, color, width);
        continue;
      }
      let runStart = page.slice.rowStart;
      let runColor: [number, number, number] | null = null;
      const flush = (endRow: number) => {
        if (!runColor) return;
        const y1 = originY + (runStart - page.slice.rowStart) * cell;
        const y2 = originY + (endRow - page.slice.rowStart + 1) * cell;
        canvas.line(x, y1, x, y2, runColor, width);
      };
      for (let r = page.slice.rowStart; r <= page.slice.rowEnd; r++) {
        const lum = (cellLumAt(r, globalCol) + cellLumAt(r, globalCol + 1)) / 2;
        const color = gridSegmentColor(lum, alpha);
        if (runColor && (color[0] !== runColor[0] || color[1] !== runColor[1] || color[2] !== runColor[2])) {
          flush(r - 1);
          runStart = r;
        }
        runColor = color;
      }
      flush(page.slice.rowEnd);
    }
    for (let i = 1; i < page.rows; i++) {
      const globalRow = page.slice.rowStart - 1 + i;
      const width = lineIsBold(globalRow) ? lw * 1.8 : lw;
      const alpha = lineIsBold(globalRow) ? boldOp : lineIsMid(globalRow) ? midOp : minorOp;
      const y = originY + i * cell;
      if (!gridContrast) {
        const color = lineIsBold(globalRow) ? bold : lineIsMid(globalRow) ? mid : minor;
        canvas.line(originX, y, originX + gridW, y, color, width);
        continue;
      }
      let runStart = page.slice.colStart;
      let runColor: [number, number, number] | null = null;
      const flush = (endCol: number) => {
        if (!runColor) return;
        const x1 = originX + (runStart - page.slice.colStart) * cell;
        const x2 = originX + (endCol - page.slice.colStart + 1) * cell;
        canvas.line(x1, y, x2, y, runColor, width);
      };
      for (let c = page.slice.colStart; c <= page.slice.colEnd; c++) {
        const lum = (cellLumAt(globalRow, c) + cellLumAt(globalRow + 1, c)) / 2;
        const color = gridSegmentColor(lum, alpha);
        if (runColor && (color[0] !== runColor[0] || color[1] !== runColor[1] || color[2] !== runColor[2])) {
          flush(c - 1);
          runStart = c;
        }
        runColor = color;
      }
      flush(page.slice.colEnd);
    }
  }

  if (borderOpacity > 1e-3 && borderWidth > 0) {
    canvas.rect(originX, originY, gridW, gridH, undefined, blend(black, bg, borderOpacity), borderWidth);
  }

  // Symbols
  if (showSymbols && cell >= 8) {
    const fs = Math.max(5, Math.min(13, cell * 0.54));
    for (let r = page.slice.rowStart; r <= page.slice.rowEnd; r++) {
      for (let c = page.slice.colStart; c <= page.slice.colEnd; c++) {
        const v = doc.cells[r - 1]?.[c - 1] ?? -1;
        if (v < 0 || v >= doc.palette.length) continue;
        const color = doc.palette[v]!;
        const x = originX + (c - page.slice.colStart) * cell + cell / 2;
        const y = originY + (r - page.slice.rowStart) * cell + cell / 2 + fs * 0.36;
        const fill = luminance(color.hex) > 0.62 ? [0.07, 0.09, 0.11] as [number, number, number] : [1, 1, 1] as [number, number, number];
        canvas.text(color.symbol, x, y, fs, fill, { bold: true, align: 'center' });
      }
    }
  }

  // Numbers
  if (showNumbers && cell >= 6) {
    const fs = Math.max(5, Math.min(9, cell * 0.38));
    for (let c = page.slice.colStart; c <= page.slice.colEnd; c++) {
      const x = originX + (c - page.slice.colStart) * cell + cell / 2;
      canvas.text(String(gridColLabel(c, doc.width, startCol)), x, originY - 3, fs, muted, { align: 'center', bold: true });
    }
    for (let r = page.slice.rowStart; r <= page.slice.rowEnd; r++) {
      const y = originY + (r - page.slice.rowStart) * cell + cell / 2 + fs * 0.36;
      canvas.text(String(gridRowLabel(r, doc.height, startRow)), originX - 4, y, fs, muted, { align: 'right', bold: true });
    }
  }

  // Legend
  if (hasLegend) {
    const top = originY + gridH + 12;
    const colW = (gridW + gutter - 6) / legendCols;
    legendItems.forEach((color, i) => {
      const col = i % legendCols;
      const row = Math.floor(i / legendCols);
      const x = originX + col * colW;
      const y = top + row * 15;
      canvas.rect(x, y, 10, 10, hexToRgb(color.hex), blend(black, bg, 0.3), 0.5);
      canvas.text(color.symbol, x + 5, y + 7.6, 6.5, luminance(color.hex) > 0.62 ? black : [1, 1, 1], { bold: true, align: 'center' });
      const st = color.stitch ? ` · ${color.stitch.code}` : '';
      canvas.text(`${color.name}${st} · ${color.count}`, x + 14, y + 8.2, 9, black);
    });
  }

  return canvas.toString();
}

/** Render a chart (or split printable pages) as a vector PDF. */
export function renderChartPDF(doc: ChartDoc, opts: PdfRenderOptions = {}): Uint8Array {
  const size = PAGE_SIZES[opts.pageSize ?? 'a4'] ?? PAGE_SIZES.a4;
  const startRow = Number.isFinite(opts.startRow) ? Math.trunc(opts.startRow!) : 1;
  const startCol = Number.isFinite(opts.startCol) ? Math.trunc(opts.startCol!) : 1;
  const split = opts.pageCols !== undefined || opts.pageRows !== undefined;
  const layout = split
    ? planPages(doc.width, doc.height, opts.pageCols ?? doc.width, opts.pageRows ?? doc.height)
    : planPages(doc.width, doc.height);

  const pages: ResolvedPage[] = layout.pages.map((plan) => {
    if (!split && opts.slice) {
      const s = opts.slice;
      const rowStart = clamp(Math.floor(s.rowStart), 1, doc.height);
      const rowEnd = clamp(Math.floor(s.rowEnd), rowStart, doc.height);
      const colStart = clamp(Math.floor(s.colStart), 1, doc.width);
      const colEnd = clamp(Math.floor(s.colEnd), colStart, doc.width);
      return {
        plan: { ...plan, rowStart, rowEnd, colStart, colEnd, rows: rowEnd - rowStart + 1, cols: colEnd - colStart + 1 },
        slice: { rowStart, rowEnd, colStart, colEnd },
        label: opts.pageLabel?.trim() ?? '',
        cols: colEnd - colStart + 1,
        rows: rowEnd - rowStart + 1,
      };
    }
    return {
      plan,
      slice: { rowStart: plan.rowStart, rowEnd: plan.rowEnd, colStart: plan.colStart, colEnd: plan.colEnd },
      label:
        split && layout.totalPages > 1
          ? pageLabelOf(plan, { width: doc.width, height: doc.height, startRow, startCol })
          : (opts.pageLabel?.trim() ?? ''),
      cols: plan.cols,
      rows: plan.rows,
    };
  });
  const first = pages[0]!;
  const autoLandscape = first.cols >= first.rows;
  const orientation = opts.orientation === 'auto' || opts.orientation === undefined
    ? autoLandscape ? 'landscape' : 'portrait'
    : opts.orientation;
  const pageW = orientation === 'landscape' ? Math.max(size.width, size.height) : Math.min(size.width, size.height);
  const pageH = orientation === 'landscape' ? Math.min(size.width, size.height) : Math.max(size.width, size.height);

  const contents = pages.map((page) => drawPdfPage(doc, page, opts, pageW, pageH));

  const chunks: string[] = [];
  const offsets: number[] = [];
  let byteLength = 0;
  const append = (s: string) => {
    chunks.push(s);
    byteLength += new TextEncoder().encode(s).length;
  };
  const addObject = (body: string) => {
    const id = offsets.length + 1;
    offsets.push(byteLength);
    append(`${id} 0 obj\n${body}\nendobj\n`);
  };

  append('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  // Object ids: 1 catalog, 2 pages, 3 fonts regular, 4 bold, then page/content pairs from 5.
  addObject('<< /Type /Catalog /Pages 2 0 R >>');
  const pageObjIds: number[] = [];
  const totalObjects = 4 + pages.length * 2;
  const kids: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    const pageObj = 5 + i * 2;
    pageObjIds.push(pageObj);
    kids.push(`${pageObj} 0 R`);
  }
  addObject(`<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pages.length} >>`);
  addObject(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONT} /Encoding /WinAnsiEncoding >>`);
  addObject(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONT_BOLD} /Encoding /WinAnsiEncoding >>`);

  for (let i = 0; i < pages.length; i++) {
    const pageObj = 5 + i * 2;
    const contentObj = pageObj + 1;
    const stream = contents[i]!;
    const streamLen = new TextEncoder().encode(stream).length;
    addObject(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObj} 0 R >>`,
    );
    addObject(`<< /Length ${streamLen} >>\nstream\n${stream}\nendstream`);
  }

  const xrefOffset = byteLength;
  let xref = `xref\n0 ${totalObjects + 1}\n0000000000 65535 f \n`;
  for (let i = 0; i < totalObjects; i++) {
    xref += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  }
  append(xref);
  append(`trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(byteLength);
  let cursor = 0;
  const enc = new TextEncoder();
  for (const chunk of chunks) {
    const bytes = enc.encode(chunk);
    out.set(bytes, cursor);
    cursor += bytes.length;
  }
  return out;
}
