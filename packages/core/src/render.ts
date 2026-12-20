import { Resvg } from '@resvg/resvg-js';
import { computeStats } from './chart.ts';
import { CRAFTS } from './presets.ts';
import type { ChartDoc } from './types.ts';

export interface RenderOptions {
  /** Pixel size of one cell in the SVG/PNG. Default 28. */
  cellSize?: number;
  showGrid?: boolean;
  /** Default: craft dependent (true for cross-stitch & diamond painting). */
  showSymbols?: boolean;
  showNumbers?: boolean;
  showLegend?: boolean;
  showTitle?: boolean;
  background?: string;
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
  const showGrid = opts.showGrid !== false;
  const showSymbols = opts.showSymbols ?? craft.showSymbols;
  const showNumbers = opts.showNumbers !== false;
  const showLegend = opts.showLegend !== false;
  const showTitle = opts.showTitle === true;
  const bg = opts.background ?? '#ffffff';
  const pad = 18;
  const gutter = showNumbers ? Math.max(20, Math.round(cell * 0.8)) : 0;
  const titleH = showTitle ? 40 : 0;
  const originX = pad + gutter;
  const originY = pad + gutter + titleH;
  const gridW = doc.width * cell;
  const gridH = doc.height * cell;
  const stats = computeStats(doc);

  // Legend layout
  const legendItems = stats.palette;
  const legendCols = showLegend ? Math.max(1, Math.floor((gridW + gutter - 8) / 168)) : 1;
  const legendRows = showLegend ? Math.ceil(legendItems.length / legendCols) : 0;
  const legendTop = originY + gridH + pad + 6;
  const legendH = showLegend ? legendRows * 22 + 10 : 0;
  const totalW = Math.max(originX + gridW + pad, 260);
  const totalH = originY + gridH + pad + legendH;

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

  // Empty-cell base
  parts.push(`<rect x="${originX}" y="${originY}" width="${gridW}" height="${gridH}" fill="#fbfaf7"/>`);

  // Cells
  for (let r = 0; r < doc.height; r++) {
    for (let c = 0; c < doc.width; c++) {
      const v = doc.cells[r]![c]!;
      if (v < 0 || v >= doc.palette.length) continue;
      const color = doc.palette[v]!;
      const x = originX + c * cell;
      const y = originY + r * cell;
      parts.push(`<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${color.hex}"/>`);
    }
  }

  // Grid lines
  if (showGrid) {
    const lw = Math.max(1, cell / 28);
    for (let i = 1; i < doc.width; i++) {
      const bold = i % 10 === 0;
      const mid = i % 5 === 0;
      const x = originX + i * cell;
      parts.push(
        `<line x1="${x}" y1="${originY}" x2="${x}" y2="${originY + gridH}" stroke="#000" stroke-opacity="${bold ? 0.42 : mid ? 0.2 : 0.08}" stroke-width="${bold ? lw * 1.8 : lw}"/>`,
      );
    }
    for (let i = 1; i < doc.height; i++) {
      const bold = i % 10 === 0;
      const mid = i % 5 === 0;
      const y = originY + i * cell;
      parts.push(
        `<line x1="${originX}" y1="${y}" x2="${originX + gridW}" y2="${y}" stroke="#000" stroke-opacity="${bold ? 0.42 : mid ? 0.2 : 0.08}" stroke-width="${bold ? lw * 1.8 : lw}"/>`,
      );
    }
  }
  parts.push(
    `<rect x="${originX}" y="${originY}" width="${gridW}" height="${gridH}" fill="none" stroke="#1c2a2e" stroke-opacity="0.55" stroke-width="1.5"/>`,
  );

  // Symbols
  if (showSymbols && cell >= 10) {
    const fs = Math.max(8, cell * 0.52);
    for (let r = 0; r < doc.height; r++) {
      for (let c = 0; c < doc.width; c++) {
        const v = doc.cells[r]![c]!;
        if (v < 0 || v >= doc.palette.length) continue;
        const color = doc.palette[v]!;
        const x = originX + c * cell + cell / 2;
        const y = originY + r * cell + cell / 2 + fs * 0.36;
        const fill = luminance(color.hex) > 0.62 ? '#111827' : '#ffffff';
        parts.push(
          `<text x="${x}" y="${y}" font-size="${fs.toFixed(1)}" font-weight="700" text-anchor="middle" fill="${fill}">${esc(color.symbol)}</text>`,
        );
      }
    }
  }

  // Numbers
  if (showNumbers && cell >= 10) {
    const fs = Math.max(8, Math.min(14, cell * 0.4));
    for (let c = 0; c < doc.width; c++) {
      const x = originX + c * cell + cell / 2;
      parts.push(
        `<text x="${x}" y="${originY - 6}" font-size="${fs.toFixed(1)}" font-weight="600" text-anchor="middle" fill="#55666b">${c + 1}</text>`,
      );
    }
    for (let r = 0; r < doc.height; r++) {
      const y = originY + r * cell + cell / 2 + fs * 0.36;
      parts.push(
        `<text x="${originX - 7}" y="${y}" font-size="${fs.toFixed(1)}" font-weight="600" text-anchor="end" fill="#55666b">${r + 1}</text>`,
      );
    }
  }

  // Legend
  if (showLegend) {
    const colW = (gridW + gutter - 8) / legendCols;
    legendItems.forEach((color, i) => {
      const col = i % legendCols;
      const row = Math.floor(i / legendCols);
      const x = originX + col * colW;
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
