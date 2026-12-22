import type { ChartDoc } from './types.ts';

export interface ProjectPartDoc {
  chartId: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  chart: ChartDoc;
}

export interface ProjectDoc {
  id: string;
  title: string;
  craft: string;
  sourceWidth?: number | null;
  sourceHeight?: number | null;
  parts: ProjectPartDoc[];
}

export interface ProjectRenderOptions {
  width?: number;
  background?: string;
  showGrid?: boolean;
  showPartLabels?: boolean;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderProjectSVG(project: ProjectDoc, opts: ProjectRenderOptions = {}): string {
  const bg = opts.background ?? '#ffffff';
  const showGrid = Boolean(opts.showGrid);
  const showLabels = Boolean(opts.showPartLabels);

  let maxX = project.sourceWidth ?? 0;
  let maxY = project.sourceHeight ?? 0;
  for (const part of project.parts) {
    maxX = Math.max(maxX, part.x + part.width);
    maxY = Math.max(maxY, part.y + part.height);
  }
  const viewW = Math.max(1, maxX || 400);
  const viewH = Math.max(1, maxY || 400);
  const outW = opts.width ? Math.max(16, Math.min(8000, Math.round(opts.width))) : Math.min(1400, viewW);
  const outH = Math.max(16, Math.round((outW * viewH) / viewW));

  const lines: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewW} ${viewH}" width="${outW}" height="${outH}">`,
    `<rect width="${viewW}" height="${viewH}" fill="${esc(bg)}"/>`,
  ];

  for (const part of project.parts) {
    const ch = part.chart;
    const cw = part.width / Math.max(1, ch.width);
    const chPx = part.height / Math.max(1, ch.height);
    lines.push(`<g data-part="${esc(part.label)}">`);
    for (let r = 0; r < ch.height; r++) {
      const row = ch.cells[r] ?? [];
      for (let c = 0; c < ch.width; c++) {
        const idx = row[c] ?? -1;
        if (idx < 0 || idx >= ch.palette.length) continue;
        const hex = ch.palette[idx]!.hex;
        const x = (part.x + c * cw).toFixed(2);
        const y = (part.y + r * chPx).toFixed(2);
        lines.push(`<rect x="${x}" y="${y}" width="${(cw + 0.05).toFixed(2)}" height="${(chPx + 0.05).toFixed(2)}" fill="${hex}"/>`);
      }
    }
    if (showGrid) {
      lines.push(`<rect x="${part.x}" y="${part.y}" width="${part.width}" height="${part.height}" fill="none" stroke="rgba(29,43,47,0.35)" stroke-width="1"/>`);
    }
    if (showLabels) {
      lines.push(
        `<text x="${part.x + 6}" y="${part.y + 18}" font-family="sans-serif" font-size="14" font-weight="700" fill="#1d2b2f">${esc(part.label)}</text>`,
      );
    }
    lines.push('</g>');
  }

  lines.push('</svg>');
  return lines.join('\n');
}
