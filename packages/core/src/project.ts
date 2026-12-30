import { computeStats } from './chart.ts';
import { finishedSizeForGrid, normalizeGauge } from './gauge.ts';
import { ChartError, type ChartDoc, type CraftId, type FinishedSize, type GaugeSpec } from './types.ts';

/**
 * A project groups several stitch charts ("parts") that belong to the same piece — e.g. a
 * cap body and a cuff with different stitch gauges. Each part keeps its own square grid and
 * placement box (in shared project/source pixel coordinates) so parts align physically.
 */
export interface ProjectPartDoc {
  chart: ChartDoc;
  label: string;
  /** Placement box in shared project coordinates (pixels). */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Display/composite order (ascending). */
  order: number;
}

export interface ProjectDoc {
  id: string;
  title: string;
  craft: CraftId;
  sourceWidth: number | null;
  sourceHeight: number | null;
  /** Default yarn swatch / gauge for parts that do not carry their own gauge. */
  gauge?: GaugeSpec | null;
  parts: ProjectPartDoc[];
}

export interface ProjectRenderOptions {
  /** Output image width in pixels. Default: project bounds width capped at 1400px. */
  width?: number;
  /** CSS background colour. Default "#ffffff". */
  background?: string;
  /** Draw faint cell grid lines inside each part. Default false. */
  showGrid?: boolean;
  /** Draw part labels in the top-left corner of each placement box. Default false. */
  showPartLabels?: boolean;
}

export interface ProjectPartStats {
  chartId: string;
  label: string;
  width: number;
  height: number;
  stitches: number;
  colorsUsed: number;
  x: number;
  y: number;
  boxWidth: number;
  boxHeight: number;
  /** Physical pixel size of one stitch cell inside the placement box. */
  cellWidth: number;
  cellHeight: number;
  /** Effective swatch gauge (part chart gauge overrides project gauge), or null. */
  gauge: GaugeSpec | null;
  /** Finished physical size for this part's grid at its gauge, or null. */
  finishedSize: FinishedSize | null;
}

export interface ProjectStats {
  totalStitches: number;
  colorsUsed: number;
  partCount: number;
  parts: ProjectPartStats[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Bounding box of the project in shared coordinates (at least 1×1 px). */
export function projectBounds(project: ProjectDoc): { width: number; height: number } {
  let width = project.sourceWidth ?? 0;
  let height = project.sourceHeight ?? 0;
  for (const part of project.parts) {
    width = Math.max(width, part.x + part.width);
    height = Math.max(height, part.y + part.height);
  }
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

export function projectStats(project: ProjectDoc): ProjectStats {
  const parts: ProjectPartStats[] = [];
  let totalStitches = 0;
  const hexes = new Set<string>();
  for (const part of project.parts) {
    const stats = computeStats(part.chart);
    totalStitches += stats.totalStitches;
    for (const color of stats.palette) {
      if (color.count > 0) hexes.add(color.hex);
    }
    const gauge = normalizeGauge(part.chart.gauge ?? project.gauge ?? null);
    parts.push({
      chartId: part.chart.id,
      label: part.label,
      width: part.chart.width,
      height: part.chart.height,
      stitches: stats.totalStitches,
      colorsUsed: stats.colorsUsed,
      x: part.x,
      y: part.y,
      boxWidth: part.width,
      boxHeight: part.height,
      cellWidth: Math.round((part.width / Math.max(1, part.chart.width)) * 10000) / 10000,
      cellHeight: Math.round((part.height / Math.max(1, part.chart.height)) * 10000) / 10000,
      gauge,
      finishedSize: finishedSizeForGrid(part.chart.width, part.chart.height, gauge),
    });
  }
  parts.sort((a, b) => a.y - b.y || a.x - b.x);
  return {
    totalStitches,
    colorsUsed: hexes.size,
    partCount: parts.length,
    parts,
  };
}

const MAX_PROJECT_RENDER_PIXELS = 64_000_000;
const MAX_PROJECT_RENDER_SIDE = 16384;

/** Render the composite project (all parts at true physical scale) as an SVG string. */
export function renderProjectSVG(project: ProjectDoc, opts: ProjectRenderOptions = {}): string {
  const bounds = projectBounds(project);
  const bw = bounds.width;
  const bh = bounds.height;
  if (!Number.isFinite(bw) || !Number.isFinite(bh) || bw <= 0 || bh <= 0) {
    throw new ChartError('Project bounds are invalid; check source and placement dimensions.');
  }
  const requestedWidth = opts.width !== undefined && Number.isFinite(opts.width) ? opts.width : Math.min(bw, 1400);
  const outW = Math.max(16, Math.min(8000, Math.round(requestedWidth)));
  const outH = Math.max(1, Math.round((bh / bw) * outW));
  if (outH > MAX_PROJECT_RENDER_SIDE || outW * outH > MAX_PROJECT_RENDER_PIXELS) {
    throw new ChartError(
      `Project render is too large (${outW}x${outH}); reduce width or project/placement dimensions.`,
    );
  }
  const bg = opts.background ?? '#ffffff';
  const showGrid = opts.showGrid === true;
  const showLabels = opts.showPartLabels === true;
  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${bw} ${bh}" shape-rendering="crispEdges" font-family="'DM Sans', 'Helvetica Neue', Helvetica, Arial, sans-serif">`,
  );
  parts.push(`<rect width="${bw}" height="${bh}" fill="${bg}"/>`);
  const ordered = [...project.parts].sort((a, b) => a.order - b.order);
  for (const part of ordered) {
    const chart = part.chart;
    const sx = part.width / Math.max(1, chart.width);
    const sy = part.height / Math.max(1, chart.height);
    parts.push(`<g data-part="${esc(chart.id)}" data-label="${esc(part.label)}">`);
    for (let r = 0; r < chart.height; r++) {
      const row = chart.cells[r]!;
      for (let c = 0; c < chart.width; c++) {
        const v = row[c]!;
        if (v < 0 || v >= chart.palette.length) continue;
        const color = chart.palette[v]!;
        const x = part.x + c * sx;
        const y = part.y + r * sy;
        parts.push(
          `<rect x="${round2(x)}" y="${round2(y)}" width="${round2(sx)}" height="${round2(sy)}" fill="${color.hex}"/>`,
        );
      }
    }
    if (showGrid) {
      const lines: string[] = [];
      for (let c = 0; c <= chart.width; c++) {
        const x = part.x + c * sx;
        lines.push(`M${round2(x)} ${round2(part.y)}V${round2(part.y + part.height)}`);
      }
      for (let r = 0; r <= chart.height; r++) {
        const y = part.y + r * sy;
        lines.push(`M${round2(part.x)} ${round2(y)}H${round2(part.x + part.width)}`);
      }
      const lineW = Math.max(0.25, Math.min(sx, sy) * 0.06);
      parts.push(
        `<path d="${lines.join('')}" fill="none" stroke="#000000" stroke-opacity="0.18" stroke-width="${round2(lineW)}"/>`,
      );
    }
    if (showLabels) {
      const fontSize = Math.max(8, Math.min(28, part.height * 0.08, bw * 0.045));
      parts.push(
        `<text x="${round2(part.x + Math.max(2, bw * 0.008))}" y="${round2(part.y + fontSize + Math.max(2, bw * 0.008))}" font-size="${round2(fontSize)}" font-weight="700" fill="#1c2a2e" stroke="#ffffff" stroke-width="${round2(fontSize * 0.18)}" paint-order="stroke">${esc(part.label)}</text>`,
      );
    }
    parts.push('</g>');
  }
  parts.push('</svg>');
  return parts.join('');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
