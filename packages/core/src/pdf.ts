import { gridColLabel, gridRowLabel } from './numbering.ts';
import { pageLabelOf, planPages } from './pages.ts';
import { CRAFTS } from './presets.ts';
import type { ChartDoc } from './types.ts';

export interface PdfRenderOptions {
  cellSize?: number;
  showCells?: boolean;
  showGrid?: boolean;
  showSymbols?: boolean;
  showNumbers?: boolean;
  showLegend?: boolean;
  showTitle?: boolean;
  startCol?: number;
  startRow?: number;
  majorEvery?: number;
  minorEvery?: number;
  slice?: { rowStart: number; rowEnd: number; colStart: number; colEnd: number };
  pageLabel?: string;
  pageCols?: number;
  pageRows?: number;
  pageSize?: 'a4' | 'letter';
  orientation?: 'auto' | 'portrait' | 'landscape';
}

function pdfText(s: string): string {
  return s.replace(/[^\x20-\x7e]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [0.5, 0.5, 0.5];
  const n = parseInt(m[1]!, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function f(n: number): string {
  return n.toFixed(2);
}

/** Pure-TS vector PDF generator for StitchGrid charts (multi-page capable). */
export function renderChartPDF(doc: ChartDoc, opts: PdfRenderOptions = {}): Uint8Array {
  const pageSize = opts.pageSize ?? 'a4';
  const baseW = pageSize === 'letter' ? 612 : 595.28;
  const baseH = pageSize === 'letter' ? 792 : 841.89;
  const orient = opts.orientation ?? 'auto';
  const isLandscape = orient === 'landscape' || (orient === 'auto' && doc.width > doc.height);
  const pageW = isLandscape ? baseH : baseW;
  const pageH = isLandscape ? baseW : baseH;
  const margin = 36;
  const showCells = opts.showCells !== false;
  const showGrid = opts.showGrid !== false;
  const showNumbers = opts.showNumbers !== false;
  const showTitle = opts.showTitle !== false;
  const showLegend = opts.showLegend !== false;
  const showSymbols = opts.showSymbols ?? CRAFTS[doc.craft].showSymbols;
  const startCol = opts.startCol ?? 1;
  const startRow = opts.startRow ?? 1;
  const majorEvery = opts.majorEvery ?? 10;
  const minorEvery = opts.minorEvery ?? 5;

  const slices = opts.slice
    ? [{ ...opts.slice, label: opts.pageLabel ?? '' }]
    : opts.pageCols || opts.pageRows
      ? planPages(doc.width, doc.height, opts.pageCols, opts.pageRows).pages.map((p) => ({
          rowStart: p.rowStart,
          rowEnd: p.rowEnd,
          colStart: p.colStart,
          colEnd: p.colEnd,
          label: pageLabelOf(p, { width: doc.width, height: doc.height, startRow, startCol }),
        }))
      : [{ rowStart: 1, rowEnd: doc.height, colStart: 1, colEnd: doc.width, label: opts.pageLabel ?? '' }];

  const objects: string[] = [];
  const addObj = (body: string) => {
    objects.push(body);
    return objects.length;
  };

  const fontId = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pagesId = addObj(''); // filled later
  const pageIds: number[] = [];

  for (const s of slices) {
    const cols = s.colEnd - s.colStart + 1;
    const rows = s.rowEnd - s.rowStart + 1;
    const titleOffset = showTitle ? 28 : 0;
    const labelOffset = s.label ? 16 : 0;
    const legendReserve = showLegend ? Math.min(110, 18 + Math.ceil(doc.palette.length / 4) * 14) : 0;
    const gutter = showNumbers ? 20 : 0;
    const availW = Math.max(40, pageW - margin * 2 - gutter * 2);
    const availH = Math.max(40, pageH - margin * 2 - titleOffset - labelOffset - legendReserve - gutter * 2);
    const cell = showCells ? Math.min(28, Math.max(3, Math.min(availW / cols, availH / rows))) : 0;
    const gridW = cols * cell;
    const gridH = rows * cell;
    const originX = margin + gutter + Math.max(0, (availW - gridW) / 2);
    const topY = pageH - margin - titleOffset - labelOffset - gutter;

    const cmds: string[] = [];
    if (showTitle) {
      cmds.push(`BT /F1 14 Tf 0.11 0.17 0.18 rg ${f(margin)} ${f(pageH - margin - 14)} Td (${pdfText(doc.title)}) Tj ET`);
    }
    if (s.label) {
      cmds.push(`BT /F1 9 Tf 0.35 0.42 0.44 rg ${f(margin)} ${f(pageH - margin - titleOffset - 10)} Td (${pdfText(s.label)}) Tj ET`);
    }

    if (showCells) {
      for (let r = s.rowStart; r <= s.rowEnd; r++) {
        for (let c = s.colStart; c <= s.colEnd; c++) {
          const idx = doc.cells[r - 1]?.[c - 1] ?? -1;
          const x = originX + (c - s.colStart) * cell;
          const y = topY - (r - s.rowStart + 1) * cell;
          if (idx >= 0 && idx < doc.palette.length) {
            const col = doc.palette[idx]!;
            const [cr, cg, cb] = hexRgb(col.hex);
            cmds.push(`${f(cr)} ${f(cg)} ${f(cb)} rg ${f(x)} ${f(y)} ${f(cell)} ${f(cell)} re f`);
            if (showSymbols && cell >= 8) {
              const lum = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb;
              cmds.push(
                lum > 0.6
                  ? `0.1 0.12 0.14 rg BT /F1 ${f(cell * 0.55)} Tf ${f(x + cell * 0.3)} ${f(y + cell * 0.28)} Td (${pdfText(col.symbol)}) Tj ET`
                  : `1 1 1 rg BT /F1 ${f(cell * 0.55)} Tf ${f(x + cell * 0.3)} ${f(y + cell * 0.28)} Td (${pdfText(col.symbol)}) Tj ET`,
              );
            }
          }
        }
      }
      if (showGrid) {
        for (let i = 0; i <= cols; i++) {
          const x = originX + i * cell;
          const isMajor = majorEvery > 0 && i % majorEvery === 0;
          const isMinor = minorEvery > 0 && i % minorEvery === 0;
          cmds.push(isMajor ? '0.6 w 0.2 0.25 0.28 RG' : isMinor ? '0.4 w 0.45 0.5 0.52 RG' : '0.2 w 0.75 0.78 0.8 RG');
          cmds.push(`${f(x)} ${f(topY - gridH)} m ${f(x)} ${f(topY)} l S`);
        }
        for (let i = 0; i <= rows; i++) {
          const y = topY - i * cell;
          const isMajor = majorEvery > 0 && i % majorEvery === 0;
          const isMinor = minorEvery > 0 && i % minorEvery === 0;
          cmds.push(isMajor ? '0.6 w 0.2 0.25 0.28 RG' : isMinor ? '0.4 w 0.45 0.5 0.52 RG' : '0.2 w 0.75 0.78 0.8 RG');
          cmds.push(`${f(originX)} ${f(y)} m ${f(originX + gridW)} ${f(y)} l S`);
        }
      }
      if (showNumbers && cell >= 7) {
        const step = cell >= 12 ? 1 : 5;
        cmds.push('0.35 0.42 0.44 rg');
        for (let c = s.colStart; c <= s.colEnd; c += step) {
          const x = originX + (c - s.colStart) * cell + 1;
          const lbl = String(gridColLabel(c, doc.width, startCol));
          cmds.push(`BT /F1 6 Tf ${f(x)} ${f(topY + 4)} Td (${pdfText(lbl)}) Tj ET`);
        }
        for (let r = s.rowStart; r <= s.rowEnd; r += step) {
          const y = topY - (r - s.rowStart + 0.7) * cell;
          const lbl = String(gridRowLabel(r, doc.height, startRow));
          cmds.push(`BT /F1 6 Tf ${f(originX - 16)} ${f(y)} Td (${pdfText(lbl)}) Tj ET`);
        }
      }
    }

    if (showLegend && doc.palette.length > 0) {
      let lx = margin;
      let ly = showCells ? Math.max(margin + 12, topY - gridH - 28) : topY;
      const colW = (pageW - margin * 2) / 4;
      for (let i = 0; i < doc.palette.length; i++) {
        const p = doc.palette[i]!;
        const [cr, cg, cb] = hexRgb(p.hex);
        cmds.push(`${f(cr)} ${f(cg)} ${f(cb)} rg ${f(lx)} ${f(ly - 2)} 9 9 re f`);
        cmds.push('0.2 0.25 0.28 RG 0.4 w ' + `${f(lx)} ${f(ly - 2)} 9 9 re S`);
        cmds.push(`0.11 0.17 0.18 rg BT /F1 7.5 Tf ${f(lx + 13)} ${f(ly)} Td (${pdfText(`${p.symbol} ${p.name}`)}) Tj ET`);
        lx += colW;
        if ((i + 1) % 4 === 0) {
          lx = margin;
          ly -= 14;
          if (ly < margin) break;
        }
      }
    }

    const stream = cmds.join('\n');
    const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = addObj(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${f(pageW)} ${f(pageH)}] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const catalogId = addObj(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]!).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
