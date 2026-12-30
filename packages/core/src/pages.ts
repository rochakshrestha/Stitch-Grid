export interface PagePlan {
  /** 1-based page number in reading order (left to right, top to bottom). */
  page: number;
  totalPages: number;
  /** 1-based page grid position. */
  gridRow: number;
  gridCol: number;
  /** 1-based inclusive chart coordinates covered by this page. */
  rowStart: number;
  rowEnd: number;
  colStart: number;
  colEnd: number;
  rows: number;
  cols: number;
}

import { ChartError } from './types.ts';

/** Upper bound on pages produced by a single split render/PDF request. */
export const MAX_PAGE_PLANS = 500;

export interface PageLayout {
  colsPerPage: number;
  rowsPerPage: number;
  colPages: number;
  rowPages: number;
  totalPages: number;
  pages: PagePlan[];
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = value === undefined || !Number.isFinite(value) ? fallback : Math.floor(value);
  return Math.max(min, Math.min(max, n));
}

/** Split a width × height chart into printable rectangular pages. */
export function planPages(width: number, height: number, pageCols?: number, pageRows?: number): PageLayout {
  const safeW = Math.max(1, Math.floor(width));
  const safeH = Math.max(1, Math.floor(height));
  const colsPerPage = clampInt(pageCols, safeW, 1, safeW);
  const rowsPerPage = clampInt(pageRows, safeH, 1, safeH);
  const colPages = Math.ceil(safeW / colsPerPage);
  const rowPages = Math.ceil(safeH / rowsPerPage);
  const totalPages = colPages * rowPages;
  if (totalPages > MAX_PAGE_PLANS) {
    throw new ChartError(
      `Page split would create ${totalPages} pages; maximum is ${MAX_PAGE_PLANS}. Increase pageCols/pageRows or reduce the chart size.`,
    );
  }
  const pages: PagePlan[] = [];

  for (let gridRow = 0; gridRow < rowPages; gridRow++) {
    for (let gridCol = 0; gridCol < colPages; gridCol++) {
      const rowStart = gridRow * rowsPerPage + 1;
      const rowEnd = Math.min(safeH, rowStart + rowsPerPage - 1);
      const colStart = gridCol * colsPerPage + 1;
      const colEnd = Math.min(safeW, colStart + colsPerPage - 1);
      pages.push({
        page: pages.length + 1,
        totalPages,
        gridRow: gridRow + 1,
        gridCol: gridCol + 1,
        rowStart,
        rowEnd,
        colStart,
        colEnd,
        rows: rowEnd - rowStart + 1,
        cols: colEnd - colStart + 1,
      });
    }
  }

  return { colsPerPage, rowsPerPage, colPages, rowPages, totalPages, pages };
}

export interface PageLabelOptions {
  /** Full chart width in cells (needed to map slices to printed column numbers). */
  width: number;
  /** Full chart height in cells (needed to map slices to printed row numbers). */
  height: number;
  startRow?: number;
  startCol?: number;
}

/** Human-friendly caption for a rendered page, using printed (Stitch Fiddle) numbering. */
export function pageLabelOf(page: PagePlan, opts: PageLabelOptions): string {
  const startRow = Number.isFinite(opts.startRow) ? Math.trunc(opts.startRow!) : 1;
  const startCol = Number.isFinite(opts.startCol) ? Math.trunc(opts.startCol!) : 1;
  const rowLo = startRow + opts.height - page.rowEnd;
  const rowHi = startRow + opts.height - page.rowStart;
  const colLo = startCol + opts.width - page.colEnd;
  const colHi = startCol + opts.width - page.colStart;
  const rows = rowLo === rowHi ? `Row ${rowLo}` : `Rows ${rowLo}–${rowHi}`;
  const cols = colLo === colHi ? `Col ${colLo}` : `Cols ${colLo}–${colHi}`;
  if (page.totalPages <= 1) return `${rows} · ${cols}`;
  return `Page ${page.page} of ${page.totalPages} · ${rows} · ${cols}`;
}
