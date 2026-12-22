import { gridColLabel, gridRowLabel } from './numbering.ts';

export interface ChartPage {
  page: number;
  pageRow: number;
  pageCol: number;
  rowStart: number;
  rowEnd: number;
  colStart: number;
  colEnd: number;
}

export interface PagePlan {
  pageCols: number;
  pageRows: number;
  pagesAcross: number;
  pagesDown: number;
  totalPages: number;
  pages: ChartPage[];
}

export function planPages(width: number, height: number, pageCols?: number, pageRows?: number): PagePlan {
  const cols = Math.max(1, Math.min(width, Math.round(pageCols ?? width)));
  const rows = Math.max(1, Math.min(height, Math.round(pageRows ?? height)));
  const pagesAcross = Math.ceil(width / cols);
  const pagesDown = Math.ceil(height / rows);
  const pages: ChartPage[] = [];
  let page = 1;
  for (let pr = 0; pr < pagesDown; pr++) {
    const rowStart = pr * rows + 1;
    const rowEnd = Math.min(height, rowStart + rows - 1);
    for (let pc = 0; pc < pagesAcross; pc++) {
      const colStart = pc * cols + 1;
      const colEnd = Math.min(width, colStart + cols - 1);
      pages.push({ page: page++, pageRow: pr + 1, pageCol: pc + 1, rowStart, rowEnd, colStart, colEnd });
    }
  }
  return { pageCols: cols, pageRows: rows, pagesAcross, pagesDown, totalPages: pages.length, pages };
}

export function pageLabelOf(
  p: ChartPage,
  opts: { width: number; height: number; startRow?: number; startCol?: number },
): string {
  const rA = gridRowLabel(p.rowEnd, opts.height, opts.startRow ?? 1);
  const rB = gridRowLabel(p.rowStart, opts.height, opts.startRow ?? 1);
  const cA = gridColLabel(p.colEnd, opts.width, opts.startCol ?? 1);
  const cB = gridColLabel(p.colStart, opts.width, opts.startCol ?? 1);
  return `Page ${p.page} · Rows ${rA}–${rB} · Cols ${cA}–${cB}`;
}
