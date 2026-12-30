import { finalizePalette, normalizeHex } from './chart.ts';
import { ChartError, LIMITS } from './types.ts';
import type { ImportAnalysis } from './import.ts';
import type { PaletteColor } from './types.ts';
import { describeColor } from './import.ts';

/* ------------------------------------------------------------------ */
/* Stitch Fiddle / grid-layer SVG import                               */
/* ------------------------------------------------------------------ */

/**
 * Options for parsing a Stitch Fiddle-style SVG.
 *
 * Stitch Fiddle exports the chart as a `<g id="Grid">` layer containing one
 * `<rect>` per cell (plus optional highlight/ruler layers that are ignored).
 * Parsing the rects directly recovers the exact grid, palette and cells without
 * rasterization, even when the export has margins, ruler numbers or grid lines.
 */
export interface SvgGridImportOptions {
  /** RGB Euclidean distance under which near-identical fills are merged. Default 32. */
  colorTolerance?: number;
  /** Maximum number of detected colors. Default 64 (the chart palette limit). */
  maxColors?: number;
  /** Optional target palette; when supplied, fills are quantized into it instead of clustered. */
  palette?: Array<{ id?: string; name?: string; hex: string; symbol?: string }>;
}

type Rgb = [number, number, number];

function colorDistSq(a: Rgb, b: Rgb): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

function hexToRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const NAMED_COLORS: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  lime: '#00ff00',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  cyan: '#00ffff',
  aqua: '#00ffff',
  magenta: '#ff00ff',
  fuchsia: '#ff00ff',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  olive: '#808000',
  purple: '#800080',
  teal: '#008080',
  navy: '#000080',
  orange: '#ffa500',
  pink: '#ffc0cb',
  brown: '#a52a2a',
  gold: '#ffd700',
};

function parseSvgPaint(value: string | undefined): string | null {
  if (value === undefined) return null;
  const raw = value.trim().toLowerCase();
  if (!raw || raw === 'none' || raw === 'transparent' || raw.startsWith('url(')) return null;
  if (raw.startsWith('#')) return normalizeHex(raw);
  const named = NAMED_COLORS[raw];
  if (named) return named;
  const rgbMatch = /^rgba?\(([^)]+)\)$/.exec(raw);
  if (rgbMatch) {
    const parts = rgbMatch[1]!.split(/[,/\s]+/).filter(Boolean);
    if (parts.length >= 3) {
      const channel = (part: string, max: number) => {
        if (part.endsWith('%')) return Math.round((parseFloat(part) / 100) * max);
        return Math.round(parseFloat(part));
      };
      const r = channel(parts[0]!, 255);
      const g = channel(parts[1]!, 255);
      const b = channel(parts[2]!, 255);
      const alpha = parts[3] !== undefined ? (parts[3]!.endsWith('%') ? parseFloat(parts[3]!) / 100 : parseFloat(parts[3]!)) : 1;
      if ([r, g, b, alpha].every(Number.isFinite) && alpha > 0) {
        const clamp = (v: number) => Math.max(0, Math.min(255, v));
        return `#${[r, g, b].map((v) => clamp(v).toString(16).padStart(2, '0')).join('')}`;
      }
    }
  }
  throw new ChartError(`Unsupported SVG fill color "${value}". Use hex or rgb() colors in the Grid layer.`);
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([:\w.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) {
    attrs[m[1]!.toLowerCase()] = decodeXmlEntities(m[2] ?? m[3] ?? '');
  }
  return attrs;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)));
}

function styleProperty(style: string | undefined, name: string): string | undefined {
  if (!style) return undefined;
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim().toLowerCase() === name) return part.slice(idx + 1).trim();
  }
  return undefined;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Quick sniff test for SVG text (used before choosing the raster decoder). */
export function looksLikeSvgText(text: string): boolean {
  const head = text.replace(/^\uFEFF/, '').slice(0, 8192).trimStart().toLowerCase();
  if (head.startsWith('<svg')) return true;
  return (head.startsWith('<?xml') || head.startsWith('<!--') || head.startsWith('<!doctype')) && head.includes('<svg');
}

function extractSvgTitle(svgText: string): string | undefined {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(svgText);
  if (!m) return undefined;
  const title = decodeXmlEntities(m[1]!.replace(/\s+/g, ' ').trim());
  return title || undefined;
}

/**
 * Parse a Stitch Fiddle-style SVG (`<g id="Grid">` with one rect per cell)
 * into the same `ImportAnalysis` shape returned by `analyzeImage()`.
 */
const MAX_SVG_SOURCE_CHARS = 5 * 1024 * 1024;
const MAX_SVG_RECTS = 100_000;

export function parseSvgGrid(svgText: string, options: SvgGridImportOptions = {}): ImportAnalysis {
  if (typeof svgText !== 'string' || !svgText.trim()) throw new ChartError('The SVG file is empty.');
  if (svgText.length > MAX_SVG_SOURCE_CHARS) throw new ChartError('SVG is too large. Maximum size is 5 MB.');
  if (!looksLikeSvgText(svgText)) throw new ChartError('That file does not look like an SVG image.');

  // Remove comments so commented-out markup is never parsed as cells.
  const source = svgText.replace(/<!--[\s\S]*?-->/g, '');

  interface RawRect {
    x: number;
    y: number;
    width: number;
    height: number;
    fill: string | null;
  }

  const rects: RawRect[] = [];
  const groupStack: Array<{ tag: string; isGrid: boolean }> = [];
  let foundGridGroup = false;
  const inGrid = () => groupStack.some((frame) => frame.isGrid);

  const tagRe = /<\s*(\/?)\s*([a-zA-Z][\w:.-]*)\b([^>]*)>/g;
  let match: RegExpExecArray | null;
  while ((match = tagRe.exec(source))) {
    const closing = match[1] === '/';
    const tag = match[2]!.toLowerCase();
    const rawAttrs = match[3] ?? '';
    const selfClosing = /\/\s*$/.test(rawAttrs);
    if (closing) {
      if (tag === 'g') {
        // Pop the nearest matching <g>; tolerate minor malformed nesting.
        for (let i = groupStack.length - 1; i >= 0; i--) {
          if (groupStack[i]!.tag === 'g') {
            groupStack.splice(i);
            break;
          }
        }
      } else if (groupStack.length > 0 && groupStack[groupStack.length - 1]!.tag === tag) {
        groupStack.pop();
      }
      continue;
    }

    if (tag === 'g') {
      const attrs = parseAttributes(rawAttrs);
      const id = (attrs.id ?? '').trim().toLowerCase();
      const label = (attrs['inkscape:label'] ?? attrs.label ?? '').trim().toLowerCase();
      const isGrid = id === 'grid' || (id === '' && label === 'grid');
      if (isGrid) foundGridGroup = true;
      if (!selfClosing) groupStack.push({ tag: 'g', isGrid });
      continue;
    }

    if (tag === 'rect' && inGrid()) {
      const attrs = parseAttributes(rawAttrs);
      const num = (key: string) => {
        const value = attrs[key];
        if (value === undefined || value === '') return NaN;
        return Number.parseFloat(value);
      };
      const x = num('x');
      const y = num('y');
      const width = num('width');
      const height = num('height');
      if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) continue;
      const fillRaw = attrs.fill ?? styleProperty(attrs.style, 'fill');
      const opacityRaw = attrs.opacity ?? styleProperty(attrs.style, 'opacity');
      const fillOpacityRaw = attrs['fill-opacity'] ?? styleProperty(attrs.style, 'fill-opacity');
      const opacity = opacityRaw !== undefined && opacityRaw !== '' ? Number.parseFloat(opacityRaw) : 1;
      const fillOpacity = fillOpacityRaw !== undefined && fillOpacityRaw !== '' ? Number.parseFloat(fillOpacityRaw) : 1;
      if (rects.length >= MAX_SVG_RECTS) {
        throw new ChartError('SVG contains too many cell rectangles (maximum 100,000).');
      }
      if ((Number.isFinite(opacity) && opacity <= 0) || (Number.isFinite(fillOpacity) && fillOpacity <= 0)) {
        rects.push({ x, y, width, height, fill: null });
        continue;
      }
      // An omitted fill is black in SVG; explicit none/transparent is an empty cell.
      const fill = fillRaw === undefined ? '#000000' : parseSvgPaint(fillRaw);
      rects.push({ x, y, width, height, fill });
      continue;
    }
  }

  if (!foundGridGroup) {
    throw new ChartError(
      'SVG has no <g id="Grid"> cell layer. Export the chart from Stitch Fiddle as SVG with the grid layer included.',
    );
  }
  if (rects.length === 0) throw new ChartError('The SVG Grid layer contains no cell rectangles.');

  const modeOf = (values: number[]): number => {
    const counts = new Map<number, number>();
    for (const v of values) {
      const key = Math.round(v * 1000) / 1000;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    let best = values[0]!;
    let bestCount = -1;
    for (const [value, count] of counts) {
      if (count > bestCount || (count === bestCount && value > best)) {
        best = value;
        bestCount = count;
      }
    }
    return best;
  };

  const cellWidth = modeOf(rects.map((r) => r.width));
  const cellHeight = modeOf(rects.map((r) => r.height));
  if (!(cellWidth > 0) || !(cellHeight > 0)) throw new ChartError('Could not determine the cell size in the SVG Grid layer.');

  // Keep rects on the dominant cell lattice so stray decorative rects in the layer don't inflate the grid.
  const gridRects = rects.filter(
    (r) => Math.abs(r.width - cellWidth) <= Math.max(0.01, cellWidth * 0.05) && Math.abs(r.height - cellHeight) <= Math.max(0.01, cellHeight * 0.05),
  );
  if (gridRects.length === 0) throw new ChartError('The SVG Grid layer contains no uniformly sized cell rectangles.');

  const minX = Math.min(...gridRects.map((r) => r.x));
  const minY = Math.min(...gridRects.map((r) => r.y));
  interface Positioned extends RawRect {
    row: number;
    col: number;
  }
  const positioned: Positioned[] = gridRects.map((r) => ({
    ...r,
    col: Math.max(0, Math.round((r.x - minX) / cellWidth)),
    row: Math.max(0, Math.round((r.y - minY) / cellHeight)),
  }));
  const cols = Math.max(...positioned.map((r) => r.col)) + 1;
  const rows = Math.max(...positioned.map((r) => r.row)) + 1;
  if (cols > LIMITS.maxSide || rows > LIMITS.maxSide) {
    throw new ChartError(
      `SVG grid is ${cols}×${rows} cells; charts support at most ${LIMITS.maxSide}×${LIMITS.maxSide}.`,
    );
  }

  const fills: Array<Array<string | null>> = Array.from({ length: rows }, () => Array.from({ length: cols }, () => null));
  for (const r of positioned) {
    if (r.row < rows && r.col < cols) fills[r.row]![r.col] = r.fill;
  }

  const counts = new Map<string, number>();
  for (const row of fills) for (const fill of row) if (fill) counts.set(fill, (counts.get(fill) ?? 0) + 1);

  if (counts.size === 0) throw new ChartError('The SVG Grid layer has no filled cells.');

  let paletteColors: PaletteColor[];
  const fillToIndex = new Map<string, number>();

  if (options.palette && options.palette.length > 0) {
    paletteColors = finalizePalette(
      options.palette.map((c) => ({
        id: c.id,
        name: c.name?.trim() || describeColor(c.hex),
        hex: c.hex,
        symbol: c.symbol,
      })),
    );
    const paletteRgb = paletteColors.map((c) => hexToRgb(c.hex));
    for (const fill of counts.keys()) {
      const rgb = hexToRgb(fill);
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < paletteRgb.length; i++) {
        const d = colorDistSq(rgb, paletteRgb[i]!);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      fillToIndex.set(fill, best);
    }
  } else {
    const tolerance = Math.max(0, Math.min(255, Number.isFinite(options.colorTolerance) ? options.colorTolerance! : 32));
    const toleranceSq = tolerance * tolerance;
    const maxColors = Math.max(1, Math.min(LIMITS.maxPalette, Math.round(options.maxColors ?? LIMITS.maxPalette)));
    interface Cluster {
      hex: string;
      rgb: Rgb;
      count: number;
    }
    const clusters: Cluster[] = [];
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    for (const [hex, count] of sorted) {
      const rgb = hexToRgb(hex);
      const hit = clusters.find((c) => colorDistSq(rgb, c.rgb) <= toleranceSq);
      if (hit) {
        hit.count += count;
        fillToIndex.set(hex, clusters.indexOf(hit));
      } else {
        if (clusters.length >= maxColors) {
          throw new ChartError(
            `SVG uses more than ${maxColors} distinct colors; StitchGrid charts support at most ${LIMITS.maxPalette}.`,
          );
        }
        fillToIndex.set(hex, clusters.length);
        clusters.push({ hex, rgb, count });
      }
    }
    // Keep palette ordered by stitch count, like detectColorClusters().
    const order = clusters
      .map((cluster, index) => ({ cluster, index }))
      .sort((a, b) => b.cluster.count - a.cluster.count);
    const remap = new Map<number, number>();
    order.forEach((entry, newIndex) => remap.set(entry.index, newIndex));
    for (const [hex, oldIndex] of fillToIndex) fillToIndex.set(hex, remap.get(oldIndex) ?? 0);
    paletteColors = finalizePalette(
      order.map(({ cluster }) => ({ name: describeColor(cluster.hex), hex: cluster.hex })),
    );
  }

  const cells: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      const fill = fills[r]![c];
      row.push(fill ? (fillToIndex.get(fill) ?? -1) : -1);
    }
    cells.push(row);
  }

  const colorCounts = new Array<number>(paletteColors.length).fill(0);
  let filled = 0;
  for (const row of cells) {
    for (const v of row) {
      if (v >= 0 && v < colorCounts.length) {
        colorCounts[v]!++;
        filled++;
      }
    }
  }
  const symbolRows = cells.map((row) => row.map((v) => (v >= 0 && v < paletteColors.length ? paletteColors[v]!.symbol : '.')).join(''));

  return {
    width: cols,
    height: rows,
    grid: {
      offsetX: round4(minX),
      offsetY: round4(minY),
      cellWidth: round4(cellWidth),
      cellHeight: round4(cellHeight),
      cols,
      rows,
    },
    palette: paletteColors,
    cells,
    symbolRows,
    background: null,
    stats: {
      totalCells: cols * rows,
      filledCells: filled,
      emptyCells: cols * rows - filled,
      colorsUsed: colorCounts.filter((n) => n > 0).length,
      colorCounts,
    },
    title: extractSvgTitle(svgText),
  };
}
