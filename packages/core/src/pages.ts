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

/** Human-friendly caption for a rendered page. */
export function pageLabelOf(page: PagePlan): string {
  const rows = page.rowStart === page.rowEnd ? `Row ${page.rowStart}` : `Rows ${page.rowStart}–${page.rowEnd}`;
  const cols = page.colStart === page.colEnd ? `Col ${page.colStart}` : `Cols ${page.colStart}–${page.colEnd}`;
  if (page.totalPages <= 1) return `${rows} · ${cols}`;
  return `Page ${page.page} of ${page.totalPages} · ${rows} · ${cols}`;
}
