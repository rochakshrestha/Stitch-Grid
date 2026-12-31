import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { apiBinary as defaultApiBinary, apiJson as defaultApiJson, apiText as defaultApiText } from './api.ts';

export interface McpApiClient {
  apiJson: typeof defaultApiJson;
  apiText: typeof defaultApiText;
  apiBinary: typeof defaultApiBinary;
}

/** Encode a caller-supplied path/query value so it cannot escape its URL segment. */
const enc = (value: string | number): string => encodeURIComponent(String(value)).replace(/\./g, '%2E');

interface ChartRecord {
  id: string;
  title: string;
  craft: string;
  width: number;
  height: number;
  palette: Array<{ id: string; name: string; hex: string; symbol: string; stitch?: { code: string; label?: string; consumes?: number; produces?: number; noStitch?: boolean } }>;
  cells: number[][];
  layers?: Array<{ id: string; name: string; visible: boolean; locked: boolean; cells: number[][] }>;
  activeLayerId?: string;
  version: number;
  updatedAt: string;
}

interface ChartSummary {
  id: string;
  title: string;
  craft: string;
  width: number;
  height: number;
  version: number;
  stitches: number;
  colorsUsed: number;
  updatedAt: string;
}

interface ImageAnalysis {
  width: number;
  height: number;
  grid: { offsetX: number; offsetY: number; cellWidth: number; cellHeight: number; cols: number; rows: number };
  palette: Array<{ id: string; name: string; hex: string; symbol: string }>;
  cells: number[][];
  symbolRows: string[];
  background: string | null;
  stats: { totalCells: number; filledCells: number; emptyCells: number; colorsUsed: number; colorCounts: number[] };
  previewPng?: string;
  diagnostics?: {
    mode?: string;
    matchedKind?: string;
    confidence?: number;
    shiftedBandCount?: number;
    lowConfidenceCount?: number;
    cleanedCells?: number;
    tile?: { periodX: number; periodY: number; startRow?: number; endRow?: number; confidence: number; applied: boolean; changedCells: number } | null;
    bandTiles?: Array<{ periodX: number; periodY: number; startRow: number; endRow: number; confidence: number; applied: boolean; changedCells: number }>;
    warnings?: Array<{ code: string; severity: string; startRow?: number; endRow?: number; message: string; suggestedFlags?: string[]; actionTaken?: string }>;
  };
}

interface ProjectProposal {
  id: string;
  label: string;
  crop: { x: number; y: number; width: number; height: number };
  grid: { offsetX: number; offsetY: number; cellWidth: number; cellHeight: number; cols: number; rows: number };
  width: number;
  height: number;
  palette: Array<{ id: string; name: string; hex: string; symbol: string }>;
  cells: number[][];
  symbolRows: string[];
  background: string | null;
  stats: { totalCells: number; filledCells: number; emptyCells: number; colorsUsed: number; colorCounts: number[] };
  confidence: number;
}

interface ProjectPartView {
  chartId: string;
  label: string;
  order: number;
  placement: { x: number; y: number; width: number; height: number };
  cellWidth: number;
  cellHeight: number;
  stitches: number;
  colorsUsed: number;
  chart: ChartRecord;
}

interface ProjectGarmentView {
  id: string;
  title: string;
  garment: string;
  baseYarnHex: string;
  widthCm: number;
  heightCm: number;
  motifCount: number;
  stripeCount: number;
  version: number;
  updatedAt: string;
}

interface ProjectView {
  id: string;
  title: string;
  craft: string;
  sourceWidth: number | null;
  sourceHeight: number | null;
  version: number;
  partCount: number;
  garmentCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ProjectPartView[];
  garments: ProjectGarmentView[];
  createdAt: string;
  updatedAt: string;
}

interface ProjectSummary {
  id: string;
  title: string;
  craft: string;
  sourceWidth: number | null;
  sourceHeight: number | null;
  version: number;
  partCount: number;
  garmentCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: Array<{ chartId: string; label: string; stitches: number; colorsUsed: number }>;
  garments: ProjectGarmentView[];
  updatedAt: string;
}

const CRAFT_ENUM = z.enum(['pixel', 'cross-stitch', 'fuse-beads', 'diamond-painting', 'knitting', 'crochet']);

const GAUGE_SCHEMA = z
  .object({
    swatchWidthCm: z.number().positive().optional().describe('Measured swatch width in cm (default 10)'),
    swatchHeightCm: z.number().positive().optional().describe('Measured swatch height in cm (default 10)'),
    stitches: z.number().positive().describe('Stitches counted across the swatch (e.g. 21)'),
    rows: z.number().positive().describe('Rows counted over the swatch height (e.g. 30)'),
    yarn: z.string().optional().describe('Optional yarn / needle label, e.g. "Merino 4-ply"'),
  })
  .describe('Yarn swatch / gauge used to convert grid columns × rows into finished centimetres, e.g. { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30 }');

const STITCH_SCHEMA = z.object({
  code: z.string().describe('Short written-pattern code, e.g. "k", "p", "yo", "sc"'),
  label: z.string().optional().describe('Optional human-readable stitch name'),
  consumes: z.number().min(0).optional().describe('Stitches consumed from the previous row (default 1)'),
  produces: z.number().min(0).optional().describe('Stitches produced for the next row (default 1)'),
  noStitch: z.boolean().optional().describe('True for visual no-stitch spacers'),
});

const PATTERN_SCHEMA = z
  .object({
    mode: z.enum(['flat', 'round', 'c2c']).optional().describe('flat = alternating RS/WS rows; round = in the round; c2c = corner-to-corner diagonals'),
    start: z.enum(['left', 'right']).optional().describe('Where the first row starts'),
    rowWord: z.string().optional().describe('Row word in written instructions, e.g. "Row" or "Rnd"'),
    notes: z.string().optional().describe('Extra notes for the pattern sheet'),
  })
  .optional();

const PALETTE_SCHEMA = z
  .array(
    z.object({
      name: z.string().optional().describe('Color name, e.g. "Ocean"'),
      hex: z.string().describe('Hex color, e.g. "#1e88e5"'),
      id: z.string().optional().describe('Optional short id used in ops; derived from the name when omitted'),
      symbol: z.string().optional().describe('Optional single chart symbol; auto-assigned when omitted'),
      stitch: STITCH_SCHEMA.optional().describe('Optional craft-aware stitch metadata for knitting/crochet charts'),
    }),
  )
  .optional();

function analysisText(a: ImageAnalysis, lead: string): string {
  const counts = a.stats.colorCounts ?? [];
  const palette = a.palette.map((c, i) => `${c.symbol}=${c.id} "${c.name}" ${c.hex}${counts[i] !== undefined ? ` ×${counts[i]}` : ''}`).join(', ');
  const rows = a.symbolRows.map((line, i) => `${String(i + 1).padStart(String(a.height).length, ' ')} | ${line}`).join('\n');
  const diagParts: string[] = [];
  const warningLines: string[] = [];
  if (a.diagnostics) {
    const d = a.diagnostics;
    if (d.matchedKind) diagParts.push(`kind=${d.matchedKind}`);
    if (typeof d.confidence === 'number') diagParts.push(`conf=${Math.round(d.confidence * 100)}%`);
    if (d.shiftedBandCount) diagParts.push(`shiftedBands=${d.shiftedBandCount}`);
    if (d.bandTiles && d.bandTiles.length > 0) {
      diagParts.push(
        `tiles=[${d.bandTiles
          .map((t) => `r${t.startRow}-${t.endRow - 1}:${t.periodX}×${t.periodY}${t.applied ? `(${t.changedCells})` : ''}`)
          .join(', ')}]`,
      );
    } else if (d.tile?.periodX && d.tile?.periodY) {
      diagParts.push(`tile=${d.tile.periodX}×${d.tile.periodY}${d.tile.applied ? ` (snapped ${d.tile.changedCells})` : ''}`);
    }
    if (d.cleanedCells) diagParts.push(`cleaned=${d.cleanedCells}`);
    if (d.lowConfidenceCount) diagParts.push(`noisyCells=${d.lowConfidenceCount}`);
    for (const w of d.warnings ?? []) {
      const flags = w.suggestedFlags?.length ? ` [try: ${w.suggestedFlags.join(', ')}]` : '';
      warningLines.push(`- [${w.severity}] ${w.message}${flags}`);
    }
  }
  return [
    lead,
    `Grid: ${a.width} columns × ${a.height} rows · cell ${a.grid.cellWidth}×${a.grid.cellHeight}px · offset (${a.grid.offsetX}, ${a.grid.offsetY})px`,
    ...(diagParts.length > 0 ? [`Diagnostics: ${diagParts.join(' · ')}`] : []),
    ...(warningLines.length > 0 ? ['Warnings:', ...warningLines] : []),
    `Background: ${a.background ? `${a.background} → empty cells` : 'kept as stitches'}`,
    `Stats: ${a.stats.filledCells} filled cells · ${a.stats.emptyCells} empty · ${a.stats.colorsUsed} colors · ${a.palette.length} in palette`,
    `Palette: ${palette}`,
    '',
    rows,
  ].join('\n');
}

function previewSize(width: number, height: number): number {
  return Math.max(8, Math.min(28, Math.floor(560 / Math.max(width, height))));
}

async function imagePreviewContent(bytes: Uint8Array): Promise<{ type: 'image'; data: string; mimeType: string } | null> {
  if (bytes.length === 0) return null;
  return { type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType: 'image/png' };
}

function decodeDataUrlBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

type ToolResult = { content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>; isError?: boolean };

const COORDS = 'Coordinates are 1-based: row 1 is the top row, col 1 is the left column.';

function legendOf(chart: Pick<ChartRecord, 'palette'>): string {
  return chart.palette.map((c) => `${c.symbol}=${c.id} "${c.name}" ${c.hex}`).join(', ');
}

function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24 || bytes[0] !== 0x89 || bytes[1] !== 0x50) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

async function run(fn: () => Promise<ToolResult>): Promise<ToolResult> {
  try {
    return await fn();
  } catch (err) {
    return { content: [{ type: 'text', text: err instanceof Error ? err.message : String(err) }], isError: true };
  }
}

const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] });

function projectText(project: ProjectView, lead: string): string {
  const parts = project.parts
    .map(
      (p) =>
        `- ${p.label} (chartId: ${p.chartId}) — ${p.chart.width}×${p.chart.height} · ${p.stitches} stitches · ${p.colorsUsed} colors · ` +
        `box x=${p.placement.x} y=${p.placement.y} ${p.placement.width}×${p.placement.height} px · cell ${p.cellWidth}×${p.cellHeight} px · v${p.chart.version}`,
    )
    .join('\n');
  const palettes = project.parts
    .map((p) => `  ${p.label}: ${legendOf(p.chart)}`)
    .join('\n');
  const garments = (project.garments ?? [])
    .map(
      (g) =>
        `- ${g.title} (garmentId: ${g.id}) — ${g.garment} · ${g.widthCm}×${g.heightCm} cm · ${g.motifCount} motif(s) · v${g.version}`,
    )
    .join('\n');
  return [
    lead,
    `Project "${project.title}" (${project.id}) — ${project.craft} — version ${project.version} — ${project.partCount} parts — ${project.garmentCount ?? 0} garments — ${project.totalStitches} stitches — ${project.colorsUsed} colors`,
    parts || 'No chart parts attached.',
    ...(garments ? ['Grouped garments:', garments] : []),
    'Part palettes:',
    palettes || '(none)',
    `Edit one part with the normal chart tools using its chartId, or edit parts together with edit_project (atomic batch across parts). Render the composite with GET /api/projects/${enc(project.id)}/render.`,
  ].join('\n');
}

function proposalText(proposal: ProjectProposal, index: number): string {
  const counts = proposal.stats.colorCounts ?? [];
  const palette = proposal.palette
    .map((c, i) => `${c.symbol}=${c.id} "${c.name}" ${c.hex}${counts[i] !== undefined ? ` ×${counts[i]}` : ''}`)
    .join(', ');
  return (
    `- [${index}] ${proposal.label} (id: ${proposal.id}) — crop x=${proposal.crop.x} y=${proposal.crop.y} ${proposal.crop.width}×${proposal.crop.height} px → ` +
    `${proposal.width}×${proposal.height} cells (pitch ${proposal.grid.cellWidth}×${proposal.grid.cellHeight}px) · ${proposal.stats.filledCells} stitches · ` +
    `${proposal.palette.length} colors · confidence ${proposal.confidence}\n  palette: ${palette}`
  );
}

export function createMcpServer(client?: McpApiClient): McpServer {
  const apiJson = client?.apiJson ?? defaultApiJson;
  const apiText = client?.apiText ?? defaultApiText;
  const apiBinary = client?.apiBinary ?? defaultApiBinary;

  async function stateText(chart: ChartRecord, lead: string): Promise<string> {
    const filled = chart.cells.flat().filter((v) => v >= 0).length;
    const ascii = await apiText(`/api/charts/${enc(chart.id)}/ascii`);
    const layers = chart.layers ?? [];
    const layerLine =
      layers.length > 1
        ? `\nLayers (bottom→top): ${layers
            .map((l) => `${l.id} "${l.name}"${l.id === chart.activeLayerId ? ' [active]' : ''}${l.visible ? '' : ' [hidden]'}${l.locked ? ' [locked]' : ''}`)
            .join(', ')}.`
        : '';
    return `${lead}\nChart "${chart.title}" (${chart.id}) — ${chart.width}x${chart.height} ${chart.craft} — version ${chart.version} — ${filled} stitches.${layerLine}\n\n${ascii}`;
  }

  const server = new McpServer(
    { name: 'stitchgrid', version: '0.1.0' },
    {
      instructions:
        'StitchGrid is an agent-native pattern studio for grid crafts (pixel art, cross-stitch, fuse beads, diamond painting). ' +
        'Typical workflow: create_chart → draw with stamp_pattern / draw_cells / fill_region / draw_rect / draw_line / edit_chart → ' +
        'duplicate, move, mirror or rotate sections with transform_region → ' +
        'render_chart to LOOK at the result and iterate → get_instructions or render_chart with saveTo to deliver the final chart. ' +
        'To bring in existing artwork use import_grid (symbol-grid rows → chart) or import_image (PNG/JPG → chart with auto-detected grid, palette and background removal; dry_run first to check the overlay). ' +
        'For mockups that stack bands with different stitch gauges (e.g. cap body + finer cuff), use import_project to propose separate parts and save them as one multi-part project; edit parts separately via their chart ids or together with edit_project. ' +
        COORDS,
    },
  );

  server.registerTool(
    'list_crafts',
    {
      title: 'List crafts & default palettes',
      description:
        'List supported crafts with their default grid size, default palette colors (id, name, hex, symbol) and whether charts show symbols.',
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const data = await apiJson<{ crafts: Array<Record<string, unknown>> }>('GET', '/api/crafts');
        const lines = data.crafts.map((c) => {
          const palette = c.defaultPalette as Array<{ id: string; name: string; hex: string; symbol: string }>;
          const size = c.defaultSize as { width: number; height: number };
          return [
            `- ${c.name} (craft: "${c.id}") — default ${size.width}x${size.height}, symbols: ${c.showSymbols ? 'yes' : 'no'}`,
            `  ${c.description}`,
            `  Default palette: ${palette.map((p) => `${p.symbol}=${p.id} "${p.name}" ${p.hex}`).join(', ')}`,
          ].join('\n');
        });
        return text(`Supported crafts:\n\n${lines.join('\n')}\n\nUse the craft id (e.g. "pixel", "cross-stitch", "knitting", "crochet") in create_chart.`);
      }),
  );

  server.registerTool(
    'create_chart',
    {
      title: 'Create a blank chart',
      description:
        'Create a new blank chart and return its id. Choose a craft and optional size (1–200 per side). ' +
        'Omit palette to use the craft default palette (recommended). Pass a custom palette to override it. ' +
        'After creating, draw with draw_cells / stamp_pattern / draw_rect / fill_region / draw_line / edit_chart, then call render_chart to see the image.',
      inputSchema: {
        title: z.string().optional().describe('Chart title, e.g. "Little Bluebird"'),
        craft: CRAFT_ENUM.describe('Craft type'),
        width: z.number().int().min(1).max(200).optional().describe('Number of columns (default depends on craft: pixel 20, cross-stitch 30, fuse-beads 29, diamond-painting 40, knitting 30, crochet 24)'),
        height: z.number().int().min(1).max(200).optional().describe('Number of rows (default depends on craft)'),
        palette: z
          .array(
            z.object({
              name: z.string().describe('Color name, e.g. "Ocean"'),
              hex: z.string().describe('Hex color, e.g. "#1e88e5"'),
              id: z.string().optional().describe('Optional short id used in ops; derived from the name when omitted'),
              symbol: z.string().optional().describe('Optional single chart symbol; auto-assigned when omitted'),
              stitch: STITCH_SCHEMA.optional().describe('Optional stitch metadata for knitting/crochet'),
            }),
          )
          .optional()
          .describe('Custom palette (max 64 colors). Omit to use the craft default palette.'),
        gauge: GAUGE_SCHEMA.optional(),
        pattern: PATTERN_SCHEMA.describe('Optional written-pattern settings (flat/round/c2c, start side, row word, notes)'),
      },
    },
    ({ title, craft, width, height, palette, gauge, pattern }) =>
      run(async () => {
        const chart = await apiJson<ChartRecord>('POST', '/api/charts', { title, craft, width, height, palette, gauge, pattern });
        return text(
          [
            `Created chart "${chart.title}" — id: ${chart.id}`,
            `Size: ${chart.width}x${chart.height} · craft: ${chart.craft} · version: ${chart.version}`,
            `Palette: ${legendOf(chart)}`,
            '',
            'Next steps: draw with stamp_pattern (ASCII art), draw_cells, fill_region, draw_rect, draw_line or edit_chart, then call render_chart with this id to SEE the chart and iterate. ' +
              'Tip: call get_chart any time to read the current grid as ASCII.',
          ].join('\n'),
        );
      }),
  );

  server.registerTool(
    'create_qr_chart',
    {
      title: 'Create a QR code chart',
      description:
        'Create a new chart containing a scannable QR code for text, a URL, an email address or a phone number. ' +
        'Supports stitches per module, quiet-zone width, error-correction level and light-module handling. ' +
        'Returns the new chart id plus QR metadata; call render_chart to see the chart.',
      inputSchema: {
        text: z.string().min(1).describe('Text, URL, email address or phone number to encode'),
        contentType: z.enum(['text', 'url', 'email', 'phone']).optional().describe('Content type (default "text") — adds https://, mailto: or tel: as needed'),
        title: z.string().optional().describe('Chart title (default derives from the QR content)'),
        craft: CRAFT_ENUM.optional().describe('Chart craft (default "pixel")'),
        moduleSize: z.number().int().min(1).max(12).optional().describe('Stitches per QR module (default 1)'),
        quietZone: z.number().int().min(0).max(16).optional().describe('Quiet-zone width in modules (default 4)'),
        errorCorrection: z.enum(['L', 'M', 'Q', 'H']).optional().describe('QR error correction level (default M)'),
        leaveLightEmpty: z.boolean().optional().describe('Leave light modules as empty cells instead of white stitches'),
        darkHex: z.string().optional().describe('Dark module hex color (default #111111)'),
        lightHex: z.string().optional().describe('Light module hex color (default #ffffff)'),
        note: z.string().optional().describe('Optional label for version 1'),
      },
    },
    ({ text: value, contentType, title, craft, moduleSize, quietZone, errorCorrection, leaveLightEmpty, darkHex, lightHex, note }) =>
      run(async () => {
        const chart = await apiJson<ChartRecord & { qr: { content: string; version: number; modules: number; errorCorrection: string } }>(
          'POST',
          '/api/charts/qr',
          { text: value, contentType, title, craft, moduleSize, quietZone, errorCorrection, leaveLightEmpty, darkHex, lightHex, note },
        );
        return text(
          [
            `Created QR chart "${chart.title}" — id: ${chart.id}`,
            `Size: ${chart.width}x${chart.height} · craft: ${chart.craft} · version: ${chart.version}`,
            `QR: version ${chart.qr.version}, ${chart.qr.modules} modules, EC ${chart.qr.errorCorrection}, content "${chart.qr.content}"`,
            `Palette: ${legendOf(chart)}`,
            '',
            'Next: call render_chart with this id to verify the QR code visually.',
          ].join('\n'),
        );
      }),
  );

  server.registerTool(
    'import_grid',
    {
      title: 'Create a chart from a symbol grid or cells matrix',
      description:
        'One-shot bulk import: create a finished chart from ASCII symbol rows (e.g. ["DDTT..", "DDTT..", ".DD..."]) or a numeric cells matrix, without computing palette indices. ' +
        'Pass `rows` with an optional `craft`, `palette` and `mapping` (char → color id/symbol/hex). Characters resolve from mapping first, then palette symbols; "." and space are empty. ' +
        'Rows must all have the same width; width/height are inferred from the grid. Returns the new chart id and ASCII state — call render_chart with it to see the PNG.',
      inputSchema: {
        title: z.string().optional().describe('Chart title, e.g. "Cap mockup"'),
        craft: CRAFT_ENUM.describe('Craft type'),
        rows: z
          .array(z.string())
          .optional()
          .describe('Symbol-grid rows, one equal-length string per grid row, e.g. ["DDTT..", "DDTT..", ".DD..."]; "." or space = empty'),
        cells: z
          .array(z.array(z.number().int()))
          .optional()
          .describe('Numeric rows × cols matrix of palette indices (-1 = empty) — alternative to rows'),
        palette: PALETTE_SCHEMA.describe('Custom palette (max 64 colors). For symbol grids give each color a `symbol` matching the characters in rows, or use mapping. Omit for the craft default palette.'),
        mapping: z
          .record(z.string(), z.union([z.string(), z.null()]))
          .optional()
          .describe('Optional char → color override, e.g. {"D":"#4a3728","T":"#d2a679"}. Use null to make a char empty.'),
        width: z.number().int().min(1).max(200).optional().describe('Optional width check (defaults to the grid width)'),
        height: z.number().int().min(1).max(200).optional().describe('Optional height check (defaults to the grid height)'),
        note: z.string().optional().describe('Optional label for version 1'),
        gauge: GAUGE_SCHEMA.optional(),
      },
    },
    ({ title, craft, rows, cells, palette, mapping, width, height, note, gauge }) =>
      run(async () => {
        if (!rows && !cells) throw new Error('import_grid needs either `rows` (symbol-grid strings) or `cells` (numeric matrix).');
        if (rows && cells) throw new Error('Provide either `rows` or `cells`, not both.');
        const chart = await apiJson<ChartRecord>('POST', '/api/charts/import', {
          title,
          craft,
          rows,
          cells,
          palette,
          mapping,
          width,
          height,
          note,
          gauge,
        });
        return text(await stateText(chart, `Imported grid → created chart "${chart.title}" (id: ${chart.id}) — version ${chart.version}.`));
      }),
  );

  server.registerTool(
    'import_image',
    {
      title: 'Import a PNG/JPG or Stitch Fiddle SVG into a chart (auto grid + palette)',
      description:
        'Turn a reference image (PNG, JPG, WebP, GIF, TIFF) or a Stitch Fiddle SVG export into a stitch chart. Reads the file from a local `file_path` (or `image_base64` data URL). ' +
        'SVG exports with a `<g id="Grid">` cell-rect layer are parsed directly for exact cells and colors (margins, rulers and grid highlights are ignored). ' +
        'By default it auto-detects the cell grid (cols/rows/cell size/offset), detects the dominant colors, turns the background into empty cells and creates a finished chart, returning the new id plus a preview PNG. ' +
        'Use dry_run=true to preview the quantized grid/palette WITHOUT saving. ' +
        'Tune the extraction when needed: pass `mode: "auto"|"grid"|"generic"` (generic uses perceptual Lab quantization + optional `dither`), `width`/`height` (columns/rows) and/or `offset_x`,`offset_y`,`cell_width`,`cell_height` (pixels) to override the detected grid; `band_aware`, `snap_to_tile`, `clean_specks`, `exclude_grid_lines` for mockup cleanup; `sample: "center"` for nearest-pixel sampling or "majority" (default) for area voting; `max_colors` or a target `palette`; `background: "none"` / "#hex" and `background_tolerance`; or `crop` to import only one region of a mockup (e.g. only the cap body or only the cuff).',
      inputSchema: {
        title: z.string().optional().describe('Chart title (e.g. "Mockup cap")'),
        craft: CRAFT_ENUM.optional().describe('Craft type (default "pixel")'),
        file_path: z.string().optional().describe('Local path to the image or Stitch Fiddle SVG file on this machine, e.g. "mockups/cap.png" or "chart.svg"'),
        image_base64: z.string().optional().describe('Alternative to file_path: base64 image data or a data:image/... URL (data:image/svg+xml works too)'),
        mode: z.enum(['auto', 'grid', 'generic']).optional().describe('Import mode: "auto" (default), "grid" (pattern chart), or "generic" (photo/illustration with Lab quantization)'),
        dither: z.enum(['none', 'floyd-steinberg', 'bayer']).optional().describe('Dithering mode for generic photos: "none" (default), "floyd-steinberg", or "bayer"'),
        band_aware: z.boolean().optional().describe('Align shifted horizontal bands/cuffs to integer grid squares (default true for matched mockups)'),
        snap_to_tile: z.boolean().optional().describe('Detect a repeating motif tile and harmonize noisy repeats by majority vote (default false)'),
        clean_specks: z.boolean().optional().describe('Remove isolated 1-cell specks surrounded on all 4 sides by one color (default false)'),
        exclude_grid_lines: z.boolean().optional().describe('Sample clean interior of each detected grid cell to ignore lines/symbols (default true for matched grids)'),
        width: z.number().int().min(1).max(200).optional().describe('Grid columns (omit to auto-detect; when set without cell_width the grid fits the image width)'),
        height: z.number().int().min(1).max(200).optional().describe('Grid rows (omit to auto-detect)'),
        cell_width: z.number().positive().optional().describe('Cell width in source pixels (fractional allowed, e.g. 9.64)'),
        cell_height: z.number().positive().optional().describe('Cell height in source pixels'),
        offset_x: z.number().optional().describe('Grid left edge in source pixels (fractional/negative allowed)'),
        offset_y: z.number().optional().describe('Grid top edge in source pixels'),
        sample: z.enum(['majority', 'center']).optional().describe('Cell sampling: "majority" area vote (default) or "center" nearest pixel at cell centre'),
        max_colors: z.number().int().min(1).max(64).optional().describe('Maximum detected colors when no palette is supplied (default 12)'),
        palette: PALETTE_SCHEMA.describe('Target palette to quantize the image into (omit to detect colors from the image)'),
        background: z.string().optional().describe('Background handling: "auto" (default, border color → empty), "none" (keep as stitches), or a hex color like "#ffffff"'),
        background_tolerance: z.number().min(0).max(442).optional().describe('RGB distance tolerance for background removal (default 36)'),
        crop: z
          .object({
            x: z.number(),
            y: z.number(),
            width: z.number(),
            height: z.number(),
          })
          .optional()
          .describe('Import only this pixel rectangle of the source image (in source pixels)'),
        dry_run: z.boolean().optional().describe('If true, preview the quantized grid/palette and return the preview PNG without creating a chart'),
        include_image: z.boolean().optional().describe('Return a preview PNG image (default true)'),
        note: z.string().optional().describe('Optional label for version 1'),
        gauge: GAUGE_SCHEMA.optional(),
      },
    },
    ({ title, craft, file_path, image_base64, mode, dither, band_aware, snap_to_tile, clean_specks, exclude_grid_lines, width, height, cell_width, cell_height, offset_x, offset_y, sample, max_colors, palette, background, background_tolerance, crop, dry_run, include_image, note, gauge }) =>
      run(async () => {
        if (!file_path && !image_base64) throw new Error('import_image needs a `file_path` (local PNG/JPG/SVG path) or `image_base64` (data URL/base64).');
        if (file_path && image_base64) throw new Error('Provide either `file_path` or `image_base64`, not both.');
        let imageBase64 = image_base64;
        let sourceLabel = 'base64 image';
        if (file_path) {
          const target = resolve(process.cwd(), file_path);
          const file = Bun.file(target);
          if (!(await file.exists())) throw new Error(`Image file not found: ${target}`);
          const bytes = new Uint8Array(await file.arrayBuffer());
          imageBase64 = Buffer.from(bytes).toString('base64');
          sourceLabel = target;
        }
        const options: Record<string, unknown> = {
          title,
          craft: craft ?? 'pixel',
          image: imageBase64,
          mode,
          dither,
          bandAware: band_aware,
          snapToTile: snap_to_tile,
          cleanSpecks: clean_specks,
          excludeGridLines: exclude_grid_lines,
          width,
          height,
          offsetX: offset_x,
          offsetY: offset_y,
          cellWidth: cell_width,
          cellHeight: cell_height,
          sample,
          maxColors: max_colors,
          palette,
          background,
          backgroundTolerance: background_tolerance,
          crop,
          note,
          gauge,
        };
        const showImage = include_image !== false;

        if (dry_run) {
          const analysis = await apiJson<ImageAnalysis>('POST', '/api/import/image', { ...options, includePreview: showImage });
          const content: ToolResult['content'] = [
            {
              type: 'text',
              text: analysisText(
                analysis,
                `Preview only (dry run — nothing saved) from ${sourceLabel}.\nCall import_image again with dry_run:false to save this chart, or adjust width/height/offset/cell sizes/sample/background and re-run.`,
              ),
            },
          ];
          if (showImage && analysis.previewPng) {
            const img = await imagePreviewContent(decodeDataUrlBytes(analysis.previewPng));
            if (img) content.push(img);
          }
          return { content };
        }

        const chart = await apiJson<ChartRecord>('POST', '/api/charts/import', options);
        const content: ToolResult['content'] = [];
        const lead = `Imported ${sourceLabel} → created chart "${chart.title}" (id: ${chart.id}) — ${chart.width}×${chart.height} — version ${chart.version}.`;
        const details = await stateText(chart, lead);
        content.push({
          type: 'text',
          text: `${details}\n\nPalette: ${legendOf(chart)}\nNext: call render_chart with this id to see the PNG, then refine with draw_cells / edit_chart.`,
        });
        if (showImage) {
          const size = previewSize(chart.width, chart.height);
          const { bytes } = await apiBinary(`/api/charts/${enc(chart.id)}/render?cellSize=${size}&title=1&legend=1`);
          const img = await imagePreviewContent(bytes);
          if (img) content.push(img);
        }
        return { content };
      }),
  );

  server.registerTool(
    'list_charts',
    {
      title: 'List charts',
      description: 'List all saved charts with id, title, craft, size, stitch count and version.',
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const data = await apiJson<{ charts: ChartSummary[] }>('GET', '/api/charts');
        if (data.charts.length === 0) return text('No charts yet. Call create_chart to make one.');
        const lines = data.charts.map(
          (c) => `- ${c.id} — "${c.title}" · ${c.craft} · ${c.width}x${c.height} · ${c.stitches} stitches · ${c.colorsUsed} colors · v${c.version} · updated ${c.updatedAt}`,
        );
        return text(`Charts (${data.charts.length}):\n${lines.join('\n')}`);
      }),
  );

  server.registerTool(
    'get_chart',
    {
      title: 'Read a chart (ASCII, symbol rows, RLE, or JSON)',
      description:
        'Get the current state of a chart. Defaults to a compact ASCII map with legend; pass format="rows" for symbol-grid rows, format="rle" for run-length encoded rows, or format="json" for metadata + palette + rows. ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        format: z.enum(['ascii', 'rows', 'rle', 'json']).optional().describe('Compact read format (default "ascii")'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id, format }) =>
      run(async () => {
        const mode = format ?? 'ascii';
        if (mode === 'ascii') {
          const chart = await apiJson<ChartRecord>('GET', `/api/charts/${enc(id)}`);
          return text(await stateText(chart, `Chart state (${COORDS})`));
        }
        const queryFmt = mode === 'rle' ? 'rle' : 'rows';
        const data = await apiJson<Record<string, unknown>>('GET', `/api/charts/${enc(id)}?format=${queryFmt}`);
        return text(JSON.stringify(data, null, 2));
      }),
  );

  server.registerTool(
    'preview_render',
    {
      title: 'Preview a chart without saving',
      description:
        'Stateless dry-run render: pass rows (symbol grid) or cells plus optional palette and ops, and receive a rendered PNG image + stitch/color stats without creating or modifying any chart in the library.',
      inputSchema: {
        title: z.string().optional().describe('Preview title'),
        craft: CRAFT_ENUM.optional().describe('Craft type (default "pixel")'),
        width: z.number().int().min(1).max(200).optional(),
        height: z.number().int().min(1).max(200).optional(),
        palette: PALETTE_SCHEMA,
        rows: z.array(z.string()).optional().describe('Symbol-grid rows'),
        cells: z.array(z.array(z.number().int())).optional().describe('Numeric palette index matrix (-1 = empty)'),
        mapping: z.record(z.string(), z.union([z.string(), z.null()])).optional(),
        ops: z.array(z.record(z.string(), z.unknown())).optional().describe('Optional ops to apply in memory before rendering'),
        cell_size: z.number().int().min(8).max(80).optional(),
        include_image: z.boolean().optional().describe('Return PNG image preview (default true)'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ title, craft, width, height, palette, rows, cells, mapping, ops, cell_size, include_image }) =>
      run(async () => {
        const res = await apiJson<{
          width: number;
          height: number;
          stats: { totalStitches: number; colorsUsed: number; palette: Array<{ id: string; name: string; count: number }> };
          imagePngDataUrl?: string;
        }>('POST', '/api/preview/render', {
          title,
          craft: craft ?? 'pixel',
          width,
          height,
          palette,
          rows,
          cells,
          mapping,
          ops,
          format: 'png',
          cellSize: cell_size,
          includeMetrics: true,
        });
        const content: ToolResult['content'] = [
          {
            type: 'text',
            text: `Preview (nothing saved): ${res.width}×${res.height} · ${res.stats.totalStitches} stitches · ${res.stats.colorsUsed} color(s) used.\nCounts: ${res.stats.palette.filter((p) => p.count > 0).map((p) => `${p.name}=${p.count}`).join(', ') || 'empty'}`,
          },
        ];
        if (include_image !== false && res.imagePngDataUrl) {
          const img = await imagePreviewContent(decodeDataUrlBytes(res.imagePngDataUrl));
          if (img) content.push(img);
        }
        return { content };
      }),
  );

  server.registerTool(
    'draw_cells',
    {
      title: 'Draw / erase individual cells',
      description:
        'Set individual cells to a color (or erase them with color null). Batch many cells in one call — this is the most precise drawing tool. ' +
        'Colors can be a palette color id (e.g. "blue"), a palette symbol (e.g. "B") or a hex code. ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        cells: z
          .array(
            z.object({
              row: z.number().int().describe('1-based row'),
              col: z.number().int().describe('1-based column'),
              color: z.string().nullable().describe('Palette color id / symbol / hex, or null to erase'),
            }),
          )
          .min(1)
          .describe('Cells to set, e.g. [{"row":1,"col":1,"color":"blue"}]'),
        note: z.string().optional().describe('Short label for this edit in version history'),
        expected_version: z.number().int().min(1).optional().describe('Optimistic concurrency guard (returns conflict diff if chart moved)'),
        dry_run: z.boolean().optional().describe('Simulate without saving and return affected bbox & color counts'),
        show_grid: z.boolean().optional().describe('Return the updated ASCII grid (default true)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ id, cells, note, expected_version, dry_run, show_grid }) =>
      run(async () => {
        const res = await apiJson<{
          dryRun?: boolean;
          changedCellsCount?: number;
          affectedBbox?: { row1: number; col1: number; row2: number; col2: number } | null;
          chart: ChartRecord;
          applied: number;
        }>('POST', `/api/charts/${enc(id)}/ops`, {
          note: note ?? 'draw_cells',
          expectedVersion: expected_version,
          dryRun: dry_run,
          ops: [{ type: 'set', cells: cells.map((c) => [c.row, c.col, c.color]) }],
        });
        if (dry_run) {
          return text(
            `Dry run (nothing saved): ${res.changedCellsCount ?? 0} cell(s) would change` +
              (res.affectedBbox ? ` in rows ${res.affectedBbox.row1}..${res.affectedBbox.row2}, cols ${res.affectedBbox.col1}..${res.affectedBbox.col2}.` : '.'),
          );
        }
        if (show_grid === false) return text(`Updated ${cells.length} cell(s) → version ${res.chart.version}.`);
        return text(await stateText(res.chart, `Updated ${cells.length} cell(s) → version ${res.chart.version}.`));
      }),
  );

  server.registerTool(
    'fill_region',
    {
      title: 'Flood fill a region',
      description:
        'Flood fill the connected region of same-colored (or empty) cells starting at (row, col) with a color. ' +
        'Great for filling a background or a closed outline. ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        row: z.number().int().describe('1-based row where the fill starts'),
        col: z.number().int().describe('1-based column where the fill starts'),
        color: z.string().describe('Fill color (palette id, symbol or hex)'),
        note: z.string().optional(),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ id, row, col, color, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${enc(id)}/ops`, {
          note: note ?? 'fill_region',
          expectedVersion: expected_version,
          ops: [{ type: 'fill', row, col, color }],
        });
        return text(await stateText(res.chart, `Filled region at (${row}, ${col}) → version ${res.chart.version}.`));
      }),
  );

  server.registerTool(
    'draw_rect',
    {
      title: 'Draw a rectangle',
      description:
        'Draw a filled or outline rectangle between two opposite corners (inclusive). Out-of-grid parts are clipped. ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        row1: z.number().int().describe('1-based row of one corner'),
        col1: z.number().int().describe('1-based column of one corner'),
        row2: z.number().int().describe('1-based row of the opposite corner'),
        col2: z.number().int().describe('1-based column of the opposite corner'),
        color: z.string().describe('Color (palette id, symbol or hex)'),
        outline: z.boolean().optional().describe('true = only the border, false/omitted = filled'),
        note: z.string().optional(),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ id, row1, col1, row2, col2, color, outline, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${enc(id)}/ops`, {
          note: note ?? 'draw_rect',
          expectedVersion: expected_version,
          ops: [{ type: 'rect', row1, col1, row2, col2, color, outline: Boolean(outline) }],
        });
        return text(await stateText(res.chart, `Drew rectangle (${row1},${col1})–(${row2},${col2}) → version ${res.chart.version}.`));
      }),
  );

  server.registerTool(
    'draw_line',
    {
      title: 'Draw a line',
      description: 'Draw a 1-cell-thick straight line between two cells (inclusive, Bresenham). ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        row1: z.number().int(),
        col1: z.number().int(),
        row2: z.number().int(),
        col2: z.number().int(),
        color: z.string().describe('Color (palette id, symbol or hex)'),
        note: z.string().optional(),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ id, row1, col1, row2, col2, color, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${enc(id)}/ops`, {
          note: note ?? 'draw_line',
          expectedVersion: expected_version,
          ops: [{ type: 'line', row1, col1, row2, col2, color }],
        });
        return text(await stateText(res.chart, `Drew line → version ${res.chart.version}.`));
      }),
  );

  server.registerTool(
    'stamp_pattern',
    {
      title: 'Stamp ASCII pixel art',
      description:
        'Paste a block of ASCII pixel art onto the chart. Pass pattern as an array of strings (one per row, top to bottom) and (row, col) as the 1-based top-left anchor. ' +
        'Characters resolve in this order: "." or space = transparent (leave existing cells untouched); entries in mapping (e.g. {"x":"blue"}); otherwise the palette symbol or color id directly (e.g. "B" = Blue, "R" = Red). ' +
        'Patterns are clipped at the chart edges, so they can safely extend past the border. ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        row: z.number().int().describe('1-based row of the pattern top-left'),
        col: z.number().int().describe('1-based column of the pattern top-left'),
        pattern: z.array(z.string()).min(1).describe('Rows of ASCII art, e.g. ["..RR..", ".RRRR.", "R.RR.R"]'),
        mapping: z.record(z.string(), z.string().nullable()).optional().describe('Optional char → color id map, e.g. {"x":"blue"}. Use null to make a char transparent.'),
        note: z.string().optional(),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ id, row, col, pattern, mapping, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${enc(id)}/ops`, {
          note: note ?? 'stamp_pattern',
          expectedVersion: expected_version,
          ops: [{ type: 'stamp', row, col, pattern, mapping: mapping ?? {} }],
        });
        return text(await stateText(res.chart, `Stamped ${pattern.length}-row pattern at (${row}, ${col}) → version ${res.chart.version}.`));
      }),
  );

  server.registerTool(
    'edit_chart',
    {
      title: 'Apply batch chart operations',
      description:
        'Power tool: apply an array of raw StitchGrid ops atomically. Use this for structural edits and palette changes. ' +
        'Supported ops: ' +
        '{"type":"clear","row1":1,"col1":1,"row2":4,"col2":4} erase a rectangle; ' +
        '{"type":"replaceColor","from":"red","to":"blue"} recolor everywhere (to:null erases); ' +
        '{"type":"swapColors","a":"red","b":"blue"} swap two colors everywhere; ' +
        '{"type":"shift","dRow":1,"dCol":-1} move all cells; ' +
        '{"type":"flip","axis":"horizontal"|"vertical"} mirror the whole chart; ' +
        '{"type":"moveRegion","row1":1,"col1":1,"row2":4,"col2":4,"dRow":2,"dCol":2,"copy":false} move (or with copy:true duplicate) a section by a row/col delta; ' +
        '{"type":"flipRegion","row1":1,"col1":1,"row2":4,"col2":4,"axis":"horizontal"|"vertical"} mirror a section in place; ' +
        '{"type":"rotateRegion","row1":1,"col1":1,"row2":4,"col2":4,"direction":"cw"|"ccw"} rotate a section 90° right/left (anchored at its top-left, clipped to grid); ' +
        '{"type":"scaleRegion","row1":1,"col1":1,"row2":4,"col2":4,"factor":2|0.5,"toNewLayer":true} double ("factor":2, each stitch → 2×2, canvas pads only if needed) or halve ("factor":0.5, each 2×2 → 1, chart size unchanged); with toNewLayer:true the result goes on a new active layer while original layers stay untouched (without it, double shifts all layers and halve edits the target layer in place); ' +
        '{"type":"resize","width":30,"height":30,"offsetRow":0,"offsetCol":0} resize canvas (optional offsets: positive adds rows/cols above/left, negative crops top/left; default crops/pads bottom-right); ' +
        '{"type":"paletteAdd","color":{"name":"Teal","hex":"#009688"}}; ' +
        '{"type":"paletteUpdate","id":"teal","hex":"#00bcd4"}; ' +
        '{"type":"paletteRemove","id":"teal"} (clears its cells); ' +
        'layers: {"type":"layerAdd","name":"Details"} (blank top layer, becomes active), {"type":"layerDuplicate","id":"base"}, ' +
        '{"type":"layerRename","id":"base","name":"Background"}, {"type":"layerUpdate","id":"base","visible":false} or "locked":true, ' +
        '{"type":"layerRemove","id":"layer-2"}, {"type":"layerReorder","id":"layer-2","toIndex":0}, {"type":"layerActivate","id":"base"}; ' +
        'layer groups: {"type":"layerGroupCreate","name":"Face","layerIds":["base","layer-2"]}, {"type":"layerGroupRename","id":"group-1","name":"Head"}, ' +
        '{"type":"layerGroupAssign","id":"group-1","layerIds":["layer-3"]}, {"type":"layerGroupUnassign","layerIds":["base"]}, {"type":"layerGroupRemove","id":"group-1"} (grouped layers stay contiguous); ' +
        'drawing ops default to the active layer (add `layerId` to target another layer or `allLayers:true` for all layers); ' +
        'plus "set", "rect", "fill" (optional connectivity 4|8, mode "connected"|"all", matchColors, sampleAllLayers, clip), "line", "stamp" with the same fields as the dedicated tools. ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        ops: z.array(z.record(z.string(), z.unknown())).min(1).describe('Array of ops, each with a "type" field'),
        note: z.string().optional().describe('Short label for version history'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ id, ops, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord; applied: number }>('POST', `/api/charts/${enc(id)}/ops`, {
          note: note ?? 'edit_chart',
          expectedVersion: expected_version,
          ops,
        });
        return text(await stateText(res.chart, `Applied ${res.applied} op(s) → version ${res.chart.version}.`));
      }),
  );

  server.registerTool(
    'transform_region',
    {
      title: 'Copy / move / mirror / rotate / delete a section',
      description:
        'Transform a rectangular section of the chart in one call (the same actions as the editor’s Select tool). ' +
        '`action`: "copy" (duplicate the section shifted by dRow/dCol, source stays), "move" (shift the section by dRow/dCol; source is cleared), ' +
        '"mirror-horizontal" or "mirror-vertical" (flip the section in place), "rotate-right" or "rotate-left" (rotate the section 90°, anchored at its top-left), ' +
        '"double" (each stitch → 2×2 on a new active layer, padding the canvas only if needed), "halve" (each 2×2 block → 1 stitch on a new active layer; chart size stays the same) — both preserve the original layer/design, ' +
        '"delete" (erase the section) or "fill" (paint the whole section with `color`). ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        row1: z.number().int().describe('1-based top row of the section'),
        col1: z.number().int().describe('1-based left column of the section'),
        row2: z.number().int().describe('1-based bottom row (inclusive)'),
        col2: z.number().int().describe('1-based right column (inclusive)'),
        action: z
          .enum(['copy', 'move', 'mirror-horizontal', 'mirror-vertical', 'rotate-right', 'rotate-left', 'double', 'halve', 'delete', 'fill'])
          .describe('What to do with the section'),
        dRow: z.number().int().optional().describe('Rows to shift for copy/move (positive = down, negative = up)'),
        dCol: z.number().int().optional().describe('Columns to shift for copy/move (positive = right, negative = left)'),
        color: z.string().optional().describe('Fill color for action "fill" (palette id, symbol or hex)'),
        note: z.string().optional().describe('Short label for version history'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ id, row1, col1, row2, col2, action, dRow, dCol, color, note, expected_version }) =>
      run(async () => {
        let op: Record<string, unknown>;
        let label: string;
        switch (action) {
          case 'copy':
          case 'move': {
            const dr = dRow ?? 0;
            const dc = dCol ?? 0;
            if (action === 'copy' && dr === 0 && dc === 0) {
              throw new Error('copy needs a dRow or dCol offset to place the duplicate (e.g. dRow: 1, dCol: 1).');
            }
            op = { type: 'moveRegion', row1, col1, row2, col2, dRow: dr, dCol: dc, copy: action === 'copy' };
            label = action === 'copy' ? 'Copy section' : 'Move section';
            break;
          }
          case 'mirror-horizontal':
          case 'mirror-vertical':
            op = { type: 'flipRegion', row1, col1, row2, col2, axis: action === 'mirror-horizontal' ? 'horizontal' : 'vertical' };
            label = action === 'mirror-horizontal' ? 'Mirror horizontal' : 'Mirror vertical';
            break;
          case 'rotate-right':
            op = { type: 'rotateRegion', row1, col1, row2, col2, direction: 'cw' };
            label = 'Rotate right';
            break;
          case 'rotate-left':
            op = { type: 'rotateRegion', row1, col1, row2, col2, direction: 'ccw' };
            label = 'Rotate left';
            break;
          case 'double':
            op = { type: 'scaleRegion', row1, col1, row2, col2, factor: 2, toNewLayer: true };
            label = 'Double section';
            break;
          case 'halve':
            op = { type: 'scaleRegion', row1, col1, row2, col2, factor: 0.5, toNewLayer: true };
            label = 'Halve section';
            break;
          case 'delete':
            op = { type: 'clear', row1, col1, row2, col2 };
            label = 'Delete section';
            break;
          case 'fill':
            if (!color) throw new Error('fill needs a color (palette id, symbol or hex), e.g. color: "blue".');
            op = { type: 'rect', row1, col1, row2, col2, color };
            label = 'Fill section';
            break;
        }
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${enc(id)}/ops`, {
          note: note ?? label,
          expectedVersion: expected_version,
          ops: [op],
        });
        const size = `${Math.abs(row2 - row1) + 1}x${Math.abs(col2 - col1) + 1}`;
        return text(await stateText(res.chart, `${label} on section ${size} (rows ${Math.min(row1, row2)}..${Math.max(row1, row2)}, cols ${Math.min(col1, col2)}..${Math.max(col1, col2)}) → version ${res.chart.version}.`));
      }),
  );

  server.registerTool(
    'render_chart',
    {
      title: 'Render chart to PNG (see your work)',
      description:
        'Render the chart as a PNG image and return it so you can LOOK at the result and check your work visually. ' +
        'Call this after drawing (and especially after big steps) to catch mistakes early and iterate on the design. ' +
        'Optionally save the PNG to disk with saveTo (relative paths resolve against the server working directory).',
      inputSchema: {
        id: z.string().describe('Chart id'),
        cellSize: z.number().int().min(8).max(80).optional().describe('Pixels per cell (default 28; use ~48–64 for large previews of small charts)'),
        symbols: z.boolean().optional().describe('Draw color symbols in cells (default: on for cross-stitch / diamond painting)'),
        grid: z.boolean().optional().describe('Draw grid lines (default true)'),
        numbers: z.boolean().optional().describe('Draw row/column numbers in Stitch Fiddle order — rows bottom-to-top, columns right-to-left (default true)'),
        legend: z.boolean().optional().describe('Draw the color legend under the chart (default true)'),
        title: z.boolean().optional().describe('Draw the chart title above the grid (default false)'),
        saveTo: z.string().optional().describe('Optional file path to save the PNG to, e.g. "exports/bird.png"'),
      },
    },
    ({ id, cellSize, symbols, grid, numbers, legend, title, saveTo }) =>
      run(async () => {
        const params = new URLSearchParams();
        if (cellSize !== undefined) params.set('cellSize', String(cellSize));
        if (symbols !== undefined) params.set('symbols', symbols ? '1' : '0');
        if (grid !== undefined) params.set('grid', grid ? '1' : '0');
        if (numbers !== undefined) params.set('numbers', numbers ? '1' : '0');
        if (legend !== undefined) params.set('legend', legend ? '1' : '0');
        if (title !== undefined) params.set('title', title ? '1' : '0');
        const { bytes } = await apiBinary(`/api/charts/${enc(id)}/render?${params.toString()}`);
        const size = pngSize(bytes);
        const base64 = Buffer.from(bytes).toString('base64');
        const info: string[] = [`Rendered chart ${id} as PNG${size ? ` (${size.width}x${size.height}px)` : ''}, ${Math.round(bytes.length / 1024)} KB.`];
        if (saveTo) {
          const target = resolve(process.cwd(), saveTo);
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, bytes);
          info.push(`Saved to ${target}`);
        }
        info.push('Look at the image, compare it with the design you intended, and fix any issues with the drawing tools.');
        return {
          content: [
            { type: 'text', text: info.join('\n') },
            { type: 'image', data: base64, mimeType: 'image/png' },
          ],
        };
      }),
  );

  server.registerTool(
    'get_instructions',
    {
      title: 'Get written instructions',
      description:
        'Generate human-readable row-by-row instructions and a color legend for the chart. ' +
        'Formats: "markdown" (default, great for saving as a pattern sheet), "text" (plain text) or "json" (structured runs).',
      inputSchema: {
        id: z.string().describe('Chart id'),
        format: z.enum(['markdown', 'text', 'json']).optional().describe('Output format (default markdown)'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ id, format }) =>
      run(async () => {
        const fmt = format ?? 'markdown';
        if (fmt === 'json') {
          const data = await apiJson<Record<string, unknown>>('GET', `/api/charts/${enc(id)}/instructions?format=json`);
          return text(JSON.stringify(data, null, 2));
        }
        const out = await apiText(`/api/charts/${enc(id)}/instructions?format=${fmt}`);
        return text(out);
      }),
  );

  server.registerTool(
    'check_chart',
    {
      title: 'Check chart stitch counts',
      description:
        'Check a chart for stitch-count errors and craft warnings. For knitting/crochet (or any chart whose palette entries define stitch metadata), compares each row\'s consumed stitches with the previous row\'s produced stitches, accounting for increases, decreases, yarn overs and no-stitch spacers. Also reports empty rows and colorwork row warnings.',
      inputSchema: { id: z.string().describe('Chart id') },
      annotations: { readOnlyHint: true },
    },
    ({ id }) =>
      run(async () => {
        const result = await apiJson<{
          craftName: string;
          applicable: boolean;
          ok: boolean;
          errorCount: number;
          warningCount: number;
          summary: { rows: number; stitches: number; colorsUsed: number; maxColorsInRow: number };
          issues: Array<{ severity: string; row?: number; message: string }>;
          rows: Array<{ row: number; stitches: number; used: number; produced: number; expected: number | null; diff: number | null; colorsUsed: number }>;
        }>('GET', `/api/charts/${enc(id)}/check`);
        const lines = [
          `Chart check for ${id} (${result.craftName}): ${result.ok ? 'OK' : `${result.errorCount} error(s)`}${result.warningCount ? `, ${result.warningCount} warning(s)` : ''}.`,
          `Rows: ${result.summary.rows} · stitches: ${result.summary.stitches} · colors: ${result.summary.colorsUsed} · max colors/row: ${result.summary.maxColorsInRow}`,
        ];
        if (result.issues.length > 0) {
          lines.push('', 'Issues:');
          for (const issue of result.issues.slice(0, 60)) lines.push(`- [${issue.severity}]${issue.row ? ` row ${issue.row}:` : ''} ${issue.message}`);
          if (result.issues.length > 60) lines.push(`- … and ${result.issues.length - 60} more`);
        }
        if (result.applicable) {
          lines.push('', 'Row counts (row: used → produced, expected from previous row):');
          for (const r of result.rows.slice(0, 80)) {
            const diff = r.diff === null ? '' : r.diff === 0 ? ' ✓' : ` (${r.diff > 0 ? '+' : ''}${r.diff})`;
            lines.push(`- Row ${r.row}: ${r.used} → ${r.produced}${diff}`);
          }
        }
        return text(lines.join('\n'));
      }),
  );

  server.registerTool(
    'detect_repeats',
    {
      title: 'Detect a repeating pattern',
      description:
        'Find the smallest repeating motif on the active layer (or layer_id) and report its bounds, motif size, gaps, repeat counts and copies. ' +
        'Copies may be mirrored/rotated and a copy clipped at the chart edge is included when at least half visible; every copy reports its transform and whether it is clipped. ' +
        'Returns whether the repeat can be split into one layer per copy (max 32 layers). Read-only — use split_repeats to apply the split.',
      inputSchema: {
        id: z.string().describe('Chart id'),
        layer_id: z.string().optional().describe('Layer to inspect (defaults to the active layer)'),
        allow_transforms: z.boolean().optional().describe('Accept mirrored/rotated copies (default true)'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id, layer_id, allow_transforms }) =>
      run(async () => {
        const qs = new URLSearchParams();
        if (layer_id) qs.set('layerId', layer_id);
        if (allow_transforms === false) qs.set('allowTransforms', '0');
        const q = qs.toString();
        const result = await apiJson<{
          layerId: string;
          layerName: string;
          match: {
            row1: number; col1: number; row2: number; col2: number;
            motifRows: number; motifCols: number; gapRows: number; gapCols: number;
            repeatRows: number; repeatCols: number;
            hasTransforms: boolean; hasClipped: boolean;
            directions: string[];
            signature: string;
            copies: Array<{
              index: number; row: number; col: number; rows: number; cols: number;
              row1: number; col1: number; row2: number; col2: number;
              transform: string; clipped: boolean; stitches: number;
            }>;
          } | null;
          splittable: boolean;
          splitReason: string | null;
          layerCount: number;
          maxLayers: number;
        }>('GET', `/api/charts/${enc(id)}/repeats${q ? `?${q}` : ''}`);
        if (!result.match) {
          return text(`No repeating pattern found on layer "${result.layerName}" (${result.layerId}).`);
        }
        const m = result.match;
        const lines = [
          `Repeating pattern on layer "${result.layerName}" (${result.layerId}):`,
          `- Motif: ${m.motifCols} wide × ${m.motifRows} tall${m.gapCols || m.gapRows ? `, gap ${m.gapCols} col / ${m.gapRows} row` : ''}`,
          `- Copies: ${m.repeatCols} across × ${m.repeatRows} down = ${m.copies.length} copies (${m.directions.join(' + ') || 'single'})`,
          `- Region: rows ${m.row1}..${m.row2}, cols ${m.col1}..${m.col2}`,
          `- Transforms: ${m.hasTransforms ? 'some copies are mirrored/rotated' : 'none (all original)'}; clipped copies: ${m.hasClipped ? 'yes (included)' : 'no'}`,
          `- Signature: ${m.signature}`,
        ];
        for (const c of m.copies.slice(0, 40)) {
          const tags = [c.transform, c.clipped ? 'clipped' : ''].filter(Boolean).join(', ');
          lines.push(`  ${c.index}. r${c.row1}..${c.row2} c${c.col1}..${c.col2} — ${tags} · ${c.stitches} stitches`);
        }
        if (m.copies.length > 40) lines.push(`  … and ${m.copies.length - 40} more copies`);
        lines.push(
          result.splittable
            ? `Splittable: yes — ${m.copies.length} copies would use ${result.layerCount + m.copies.length - 1} of ${result.maxLayers} layers. Call split_repeats to create one layer per copy.`
            : `Splittable: no — ${result.splitReason ?? 'not enough layer capacity'}`,
        );
        return text(lines.join('\n'));
      }),
  );

  server.registerTool(
    'split_repeats',
    {
      title: 'Split a repeating pattern into layers',
      description:
        'Detect the repeat on the active layer (or layer_id) and atomically split it into one layer per copy. ' +
        'Copy 1 reuses the current layer and copies 2..N are new layers; mirrored/rotated and edge-clipped copies are placed on their own layers. ' +
        'Requires room under the 32-layer limit. Read the result with render_chart or get_chart after splitting.',
      inputSchema: {
        id: z.string().describe('Chart id'),
        layer_id: z.string().optional().describe('Layer holding the repeat (defaults to the active layer)'),
        allow_transforms: z.boolean().optional().describe('Accept mirrored/rotated copies (default true)'),
        note: z.string().optional().describe('Short label for version history'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ id, layer_id, allow_transforms, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{
          chart: ChartRecord;
          applied: number;
          copyLayers: Array<{ copyIndex: number; layerId: string; name: string; reused: boolean }>;
          layerCount: number;
        }>('POST', `/api/charts/${enc(id)}/repeats/split`, {
          layerId: layer_id,
          allowTransforms: allow_transforms,
          note: note ?? 'split_repeats',
          expectedVersion: expected_version,
        });
        const layers = res.copyLayers.map((l) => `${l.name} (${l.layerId})`).join(', ');
        return text(
          await stateText(
            res.chart,
            `Split into ${res.copyLayers.length} layers (${layers}) → ${res.layerCount} total layers, version ${res.chart.version}.`,
          ),
        );
      }),
  );

  server.registerTool(
    'list_versions',
    {
      title: 'List chart versions',
      description: 'List the automatic version snapshots of a chart (newest first), including actor and source labels.',
      inputSchema: { id: z.string().describe('Chart id') },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id }) =>
      run(async () => {
        const data = await apiJson<{
          versions: Array<{
            version: number;
            note: string | null;
            actor?: string | null;
            source?: string | null;
            createdAt: string;
            stitches: number;
            colorsUsed: number;
          }>;
        }>('GET', `/api/charts/${enc(id)}/versions`);
        const lines = data.versions.map((v) => {
          const who = [v.actor, v.source].filter(Boolean).join('/');
          return `- v${v.version} — ${v.note ?? 'edit'}${who ? ` (${who})` : ''} — ${v.createdAt} — ${v.stitches} stitches, ${v.colorsUsed} colors`;
        });
        return text(`Versions for ${id} (newest first):\n${lines.join('\n')}`);
      }),
  );

  server.registerTool(
    'get_version_diff',
    {
      title: 'Diff a chart version',
      description: 'Inspect cell changes, affected bounding box, and color count deltas for a chart version (compared against the preceding version or an explicit `against` version).',
      inputSchema: {
        id: z.string().describe('Chart id'),
        version: z.number().int().min(1).describe('Version number to inspect'),
        against: z.number().int().min(1).optional().describe('Optional baseline version number'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id, version, against }) =>
      run(async () => {
        const qs = against !== undefined ? `?against=${against}` : '';
        const data = await apiJson<{
          fromVersion: number;
          toVersion: number;
          note: string | null;
          actor: string | null;
          source: string | null;
          diff: {
            summary: string;
            changedCellsCount: number;
            bbox: { row1: number; col1: number; row2: number; col2: number } | null;
            colorCountsDelta: Array<{ id: string; name: string; before: number; after: number; delta: number }>;
            sampleChanges: Array<{ row: number; col: number; from: string | null; to: string | null }>;
          };
        }>('GET', `/api/charts/${enc(id)}/versions/${enc(version)}/diff${qs}`);
        const lines = [
          `Diff for ${id} v${data.fromVersion} → v${data.toVersion}: ${data.diff.summary}`,
          ...(data.note ? [`Note: ${data.note}`] : []),
          ...(data.actor || data.source ? [`Actor: ${[data.actor, data.source].filter(Boolean).join(' / ')}`] : []),
        ];
        if (data.diff.colorCountsDelta.length > 0) {
          lines.push('Color deltas: ' + data.diff.colorCountsDelta.map((c) => `${c.name} ${c.delta >= 0 ? '+' : ''}${c.delta}`).join(', '));
        }
        return text(lines.join('\n'));
      }),
  );

  server.registerTool(
    'restore_version',
    {
      title: 'Restore a previous version',
      description: 'Restore the chart to an earlier version snapshot (creates a new version on top with the restored content).',
      inputSchema: {
        id: z.string().describe('Chart id'),
        version: z.number().int().min(1).describe('Version number to restore (see list_versions)'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency version guard'),
      },
      annotations: { destructiveHint: true },
    },
    ({ id, version, expected_version }) =>
      run(async () => {
        const qs = expected_version !== undefined ? `?expectedVersion=${expected_version}` : '';
        const chart = await apiJson<ChartRecord>('POST', `/api/charts/${enc(id)}/restore/${enc(version)}${qs}`);
        return text(await stateText(chart, `Restored v${version} → now version ${chart.version}.`));
      }),
  );

  server.registerTool(
    'delete_chart',
    {
      title: 'Delete a chart',
      description: 'Move a chart to the trash (soft delete; recoverable via the web UI / API trash). Requires an API key with the "delete" scope and only use when the user explicitly asks to delete it.',
      inputSchema: {
        id: z.string().describe('Chart id'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
      annotations: { destructiveHint: true },
    },
    ({ id, expected_version }) =>
      run(async () => {
        await apiJson<{ ok: boolean }>('DELETE', `/api/charts/${enc(id)}`, undefined, expected_version !== undefined ? { 'if-match': `"${expected_version}"` } : undefined);
        return text(`Moved chart ${id} to trash.`);
      }),
  );

  server.registerTool(
    'list_projects',
    {
      title: 'List multi-part projects',
      description: 'List saved projects (groups of charts/parts such as a cap body and a cuff with different stitch gauges) with per-part and total stitch counts.',
      annotations: { readOnlyHint: true },
    },
    () =>
      run(async () => {
        const data = await apiJson<{ projects: ProjectSummary[] }>('GET', '/api/projects');
        if (data.projects.length === 0) return text('No projects yet. Use import_project to propose parts from a mockup image and save them as a project.');
        const lines = data.projects.map(
          (p) =>
            `- ${p.id} — "${p.title}" · ${p.craft} · ${p.partCount} parts${p.garmentCount ? ` · ${p.garmentCount} garments` : ''} · ${p.totalStitches} stitches · ${p.colorsUsed} colors · v${p.version} · updated ${p.updatedAt}\n` +
            [
              ...p.parts.map((part) => `    · ${part.label} (${part.chartId}) — ${part.stitches} stitches`),
              ...(p.garments ?? []).map((g) => `    · ${g.title} (${g.id}) — ${g.garment}, ${g.widthCm}×${g.heightCm} cm`),
            ].join('\n'),
        );
        return text(`Projects (newest first):\n${lines.join('\n')}`);
      }),
  );

  server.registerTool(
    'get_project',
    {
      title: 'Get a project with all parts',
      description:
        'Get a multi-part project: each part\'s label, chart id, grid size, placement box, stitch count, palette and version plus project totals. Use the chart ids with get_chart / draw_cells / render_chart to inspect or edit a single part.',
      inputSchema: {
        id: z.string().describe('Project id'),
        include_image: z.boolean().optional().describe('Return a composite PNG of all parts at true physical scale (default false)'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ id, include_image }) =>
      run(async () => {
        const project = await apiJson<ProjectView>('GET', `/api/projects/${enc(id)}`);
        const content: ToolResult['content'] = [{ type: 'text', text: projectText(project, `Project ${id} loaded.`) }];
        if (include_image) {
          const { bytes } = await apiBinary(`/api/projects/${enc(id)}/render?width=640&labels=1`);
          const img = await imagePreviewContent(bytes);
          if (img) content.push(img);
        }
        return { content };
      }),
  );

  server.registerTool(
    'edit_project',
    {
      title: 'Edit parts together atomically',
      description:
        'Apply a batch of chart ops across one or more parts of a project in a single atomic transaction. ' +
        'Each op is a regular StitchGrid op plus a `part` selector (part label like "Cap"/"Cuff" or chart id); when the project has one part the selector may be omitted. ' +
        'Example: [{ "part": "Cap", "type": "set", "cells": [[1, 25, "dark"]] }, { "part": "Cuff", "type": "replaceColor", "from": "cream", "to": "yellow" }]. ' +
        'Every affected part gets a new version; if any op fails nothing changes. ' +
        'Supported ops include set, clear, rect, fill, line, stamp, replaceColor, swapColors, shift, flip, moveRegion, flipRegion, rotateRegion, resize, paletteAdd, paletteUpdate, paletteRemove. ' +
        COORDS,
      inputSchema: {
        id: z.string().describe('Project id'),
        ops: z.array(z.record(z.string(), z.unknown())).min(1).describe('Array of ops, each with a "type" plus a "part" selector (chart id or part label)'),
        note: z.string().optional().describe('Short label for version history on every affected part'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ id, ops, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{
          project: ProjectView;
          applied: Array<{ chartId: string; label: string; applied: number; version: number }>;
          totalApplied: number;
        }>('POST', `/api/projects/${enc(id)}/ops`, { note: note ?? 'edit_project', expectedVersion: expected_version, ops });
        const summary = res.applied.map((a) => `${a.label}: ${a.applied} op(s) → v${a.version}`).join('; ');
        return text(projectText(res.project, `Applied ${res.totalApplied} op(s) across parts (${summary}).`));
      }),
  );

  server.registerTool(
    'import_project',
    {
      title: 'Import a mockup with multiple stitch gauges as a project',
      description:
        'Turn a mockup image that stacks bands with different cell pitches (e.g. a 50-column cap body above an 80-column cuff) into a multi-part project. ' +
        'Reads the image from local `file_path` (or `image_base64`). By default (dry_run=true) it only proposes parts — no project is saved — and returns each proposal\'s crop box, grid, palette, stitch count and confidence plus a preview image. ' +
        'Call again with dry_run:false to create the project from the proposals, optionally reviewing/adjusting them in `parts` ' +
        '(each entry: { label?, crop?: {x,y,width,height}, cols?, rows?, cellWidth?, cellHeight?, offsetX?, offsetY?, palette? }). ' +
        'Each saved part becomes a regular chart (own grid/palette/versions) with a placement box matching its source crop, so parts can be edited separately or together.',
      inputSchema: {
        title: z.string().optional().describe('Project title (e.g. "Fair Isle beanie")'),
        craft: CRAFT_ENUM.optional().describe('Craft type for all parts (default "pixel")'),
        file_path: z.string().optional().describe('Local path to the image file on this machine, e.g. "mockups/beanie.png"'),
        image_base64: z.string().optional().describe('Alternative to file_path: base64 image data or a data:image/... URL'),
        max_colors: z.number().int().min(1).max(64).optional().describe('Maximum detected colors per part (default 12)'),
        sample: z.enum(['majority', 'center']).optional().describe('Cell sampling: "majority" (default) or "center"'),
        background: z.string().optional().describe('Background handling: "auto" (default), "none", or a hex color like "#ffffff"'),
        background_tolerance: z.number().min(0).max(442).optional().describe('RGB distance tolerance for background removal (default 36)'),
        parts: z
          .array(
            z.object({
              label: z.string().optional().describe('Part label, e.g. "Cap" or "Cuff"'),
              crop: z
                .object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() })
                .optional()
                .describe('Crop rectangle in source pixels (override the proposed box)'),
              cols: z.number().int().min(1).max(200).optional().describe('Override grid columns'),
              rows: z.number().int().min(1).max(200).optional().describe('Override grid rows'),
              cellWidth: z.number().positive().optional().describe('Override cell width in source pixels'),
              cellHeight: z.number().positive().optional().describe('Override cell height in source pixels'),
              offsetX: z.number().optional().describe('Override grid offset X in pixels (relative to crop)'),
              offsetY: z.number().optional().describe('Override grid offset Y in pixels (relative to crop)'),
              palette: PALETTE_SCHEMA.describe('Optional target palette for this part'),
            }),
          )
          .optional()
          .describe('Optional adjusted/confirmed parts. Omit to save the auto-proposed parts; pass a list to override crops, labels or grid settings.'),
        dry_run: z.boolean().optional().describe('Default true: return proposals and preview without saving. Pass false to create the project.'),
        include_image: z.boolean().optional().describe('Return a preview PNG (default true)'),
        note: z.string().optional().describe('Optional version-1 note for created part charts'),
        gauge: GAUGE_SCHEMA.optional().describe('Optional project-wide swatch/gauge applied to every part to report finished cm sizes'),
      },
    },
    ({ title, craft, file_path, image_base64, max_colors, sample, background, background_tolerance, parts: partOverrides, dry_run, include_image, note, gauge }) =>
      run(async () => {
        if (!file_path && !image_base64) throw new Error('import_project needs a `file_path` (local PNG/JPG path) or `image_base64` (data URL/base64).');
        if (file_path && image_base64) throw new Error('Provide either `file_path` or `image_base64`, not both.');
        let imageBase64 = image_base64;
        let sourceLabel = 'base64 image';
        if (file_path) {
          const target = resolve(process.cwd(), file_path);
          const file = Bun.file(target);
          if (!(await file.exists())) throw new Error(`Image file not found: ${target}`);
          const bytes = new Uint8Array(await file.arrayBuffer());
          imageBase64 = Buffer.from(bytes).toString('base64');
          sourceLabel = target;
        }
        const baseOptions: Record<string, unknown> = {
          image: imageBase64,
          craft: craft ?? 'pixel',
          maxColors: max_colors,
          sample,
          background,
          backgroundTolerance: background_tolerance,
        };
        const analysis = await apiJson<
          ImageAnalysis & { imageWidth?: number; imageHeight?: number; parts?: ProjectProposal[] }
        >('POST', '/api/import/image', { ...baseOptions, proposeParts: true, includePreview: include_image !== false });
        const proposals = analysis.parts ?? [];
        const showImage = include_image !== false;
        if (proposals.length === 0) {
          return text(
            `No distinct stitch bands were detected in ${sourceLabel}. Use import_image instead to import the image with a single uniform grid.`,
          );
        }

        if (dry_run !== false) {
          const content: ToolResult['content'] = [
            {
              type: 'text',
              text: [
                `Preview only (dry run — nothing saved) from ${sourceLabel}. Detected ${proposals.length} parts with different cell gauges:`,
                ...proposals.map((p, i) => proposalText(p, i)),
                '',
                'Call import_project again with dry_run:false to save these parts as one project. To adjust first, pass `parts` with overrides, e.g.',
                `{"dry_run":false,"parts":[${proposals
                  .map((p) => `{"label":"${p.label}","crop":${JSON.stringify(p.crop)}}`)
                  .concat('{"label":"Cuff","crop":{"x":21,"y":744,"width":485,"height":170},"cols":80,"rows":28}')
                  .slice(0, proposals.length)
                  .join(',')}]}`,
              ].join('\n'),
            },
          ];
          if (showImage && analysis.previewPng) {
            const img = await imagePreviewContent(decodeDataUrlBytes(analysis.previewPng));
            if (img) content.push(img);
          }
          return { content };
        }

        // Build parts from either explicit overrides or the auto proposals.
        const sourceBg =
          background === undefined || background === '' || background === 'auto'
            ? (analysis.background ?? 'none')
            : background;
        const builtParts: Array<{
          label: string;
          placement: { x: number; y: number; width: number; height: number };
          chart: {
            title?: string;
            craft: string;
            palette: Array<{ id: string; name: string; hex: string; symbol: string }>;
            cells: number[][];
          };
        }> = [];

        if (partOverrides && partOverrides.length > 0) {
          for (let i = 0; i < partOverrides.length; i++) {
            const entry = partOverrides[i]!;
            const proposal = proposals[i] ?? proposals[0]!;
            const crop = entry.crop ?? proposal.crop;
            const grid: Record<string, unknown> = {
              offsetX: entry.offsetX ?? (entry.crop ? 0 : proposal.grid.offsetX),
              offsetY: entry.offsetY ?? (entry.crop ? 0 : proposal.grid.offsetY),
              cellWidth: entry.cellWidth ?? (entry.crop || entry.cols || entry.rows ? undefined : proposal.grid.cellWidth),
              cellHeight: entry.cellHeight ?? (entry.crop || entry.cols || entry.rows ? undefined : proposal.grid.cellHeight),
              cols: entry.cols,
              rows: entry.rows,
            };
            const partAnalysis = await apiJson<ImageAnalysis>('POST', '/api/import/image', {
              ...baseOptions,
              craft: craft ?? 'pixel',
              crop,
              grid,
              palette: entry.palette,
              background: sourceBg,
            });
            const label = (entry.label ?? `Part ${i + 1}`).trim() || `Part ${i + 1}`;
            builtParts.push({
              label,
              placement: { x: Math.round(crop.x), y: Math.round(crop.y), width: Math.round(crop.width), height: Math.round(crop.height) },
              chart: {
                title: `${title?.trim() || 'Imported project'} — ${label}`,
                craft: craft ?? 'pixel',
                palette: partAnalysis.palette,
                cells: partAnalysis.cells,
              },
            });
          }
        } else {
          for (let i = 0; i < proposals.length; i++) {
            const p = proposals[i]!;
            const label = p.label || `Part ${i + 1}`;
            builtParts.push({
              label,
              placement: { x: Math.round(p.crop.x), y: Math.round(p.crop.y), width: Math.round(p.crop.width), height: Math.round(p.crop.height) },
              chart: {
                title: `${title?.trim() || 'Imported project'} — ${label}`,
                craft: craft ?? 'pixel',
                palette: p.palette,
                cells: p.cells,
              },
            });
          }
        }

        const project = await apiJson<ProjectView>('POST', '/api/projects', {
          title,
          craft: craft ?? 'pixel',
          sourceWidth: analysis.imageWidth,
          sourceHeight: analysis.imageHeight,
          note: note ?? `Imported from ${sourceLabel}`,
          gauge,
          parts: builtParts,
        });
        const content: ToolResult['content'] = [
          { type: 'text', text: projectText(project, `Imported ${sourceLabel} → created project "${project.title}" (${project.id}).`) },
        ];
        if (showImage) {
          const { bytes } = await apiBinary(`/api/projects/${enc(project.id)}/render?width=640&labels=1`);
          const img = await imagePreviewContent(bytes);
          if (img) content.push(img);
        }
        return { content };
      }),
  );

  /* ----------------------- Garment Studio Tools ----------------------- */
  server.registerTool(
    'get_garment_schema',
    {
      title: 'Get Garment Studio JSON schema',
      description: 'Fetch the published JSON Schema, canonical examples (beanie, sweater, cardigan, mittens), and size presets for constructing or editing valid GarmentLayoutState objects. Cardigan is a sweater frontStyle, not a separate garment type.',
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    () =>
      run(async () => {
        const data = await apiJson<Record<string, unknown>>('GET', '/api/garments/schema');
        return text(JSON.stringify(data, null, 2));
      }),
  );

  server.registerTool(
    'list_garments',
    {
      title: 'List garments',
      description: 'List saved standalone Garment Studio projects (beanies, sweaters/cardigans, mittens, panels) with version, frontStyle, target dimensions, motif counts and stripe counts.',
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    () =>
      run(async () => {
        const data = await apiJson<{
          garments: Array<{
            id: string;
            title: string;
            garment: string;
            frontStyle?: 'pullover' | 'cardigan' | null;
            widthCm: number;
            heightCm: number;
            motifCount: number;
            stripeCount: number;
            version: number;
            updatedAt: string;
          }>;
        }>('GET', '/api/garments');
        if (data.garments.length === 0) return text('No garments yet. Call create_garment or fit_chart_to_garment to create one.');
        const lines = data.garments.map((g) => {
          const kind = g.garment === 'sweater' && g.frontStyle === 'cardigan' ? 'cardigan' : g.garment;
          return `- ${g.id} — "${g.title}" (${kind}) · ${g.widthCm}×${g.heightCm} cm · ${g.motifCount} motif(s) · ${g.stripeCount} stripe(s) · v${g.version}`;
        });
        return text(`Garments (${data.garments.length}):\n${lines.join('\n')}`);
      }),
  );

  server.registerTool(
    'get_garment',
    {
      title: 'Get a garment',
      description: 'Read a standalone Garment Studio project including its full validated state and current version.',
      inputSchema: { id: z.string().describe('Garment id') },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id }) =>
      run(async () => {
        const garment = await apiJson<Record<string, unknown>>('GET', `/api/garments/${enc(id)}`);
        return text(JSON.stringify(garment, null, 2));
      }),
  );

  server.registerTool(
    'create_garment',
    {
      title: 'Create a garment',
      description: 'Create a standalone Garment Studio project (beanie, sweater, mittens or free panel) from defaults, from an existing chart id, or from a validated state object. For a cardigan, use garment "sweater" with sweater.frontStyle "cardigan" in state (legacy garment "cardigan" is accepted as an alias).',
      inputSchema: {
        title: z.string().optional(),
        garment: z
          .enum(['beanie', 'sweater', 'cardigan', 'mittens', 'free'])
          .optional()
          .describe('Canonical: beanie, sweater, mittens, free. "cardigan" is a legacy alias for a cardigan-front sweater.'),
        from_chart_id: z.string().optional().describe('Optional source chart id to seed gauge/layout'),
        state: z.record(z.string(), z.unknown()).optional().describe('Optional GarmentLayoutState (see get_garment_schema)'),
        strict: z.boolean().optional().describe('Default true: reject invalid fields with machine-readable errors'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ title, garment, from_chart_id, state, strict }) =>
      run(async () => {
        const created = await apiJson<{ id: string; title: string; version: number; state: Record<string, unknown> }>(
          'POST',
          '/api/garments',
          { title, garment, fromChartId: from_chart_id, state, strict: strict !== false },
        );
        return text(`Created garment "${created.title}" (${created.id}) — v${created.version}.\n${JSON.stringify(created.state, null, 2)}`);
      }),
  );

  server.registerTool(
    'edit_garment',
    {
      title: 'Edit a garment',
      description: 'Update a garment title and/or state with optional optimistic concurrency (expected_version) and strict schema validation.',
      inputSchema: {
        id: z.string().describe('Garment id'),
        title: z.string().optional(),
        state: z.record(z.string(), z.unknown()).optional().describe('Updated GarmentLayoutState'),
        expected_version: z.number().int().min(1).optional().describe('Optimistic concurrency guard'),
        strict: z.boolean().optional().describe('Default true: reject invalid schema fields'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ id, title, state, expected_version, strict }) =>
      run(async () => {
        const updated = await apiJson<{ id: string; title: string; version: number }>(
          'PATCH',
          `/api/garments/${enc(id)}`,
          { title, state, expectedVersion: expected_version, strict: strict !== false },
        );
        return text(`Updated garment "${updated.title}" (${updated.id}) → v${updated.version}.`);
      }),
  );

  server.registerTool(
    'render_garment',
    {
      title: 'Render a garment',
      description: 'Render a saved garment as a silhouette mockup, schematic diagram, or flat stitch chart (PNG returned to the agent to view).',
      inputSchema: {
        id: z.string().describe('Garment id'),
        view: z.enum(['mockup', 'schematic', 'flat']).optional().describe('Render view (default "mockup")'),
        width: z.number().int().min(420).max(1200).optional(),
        saveTo: z.string().optional().describe('Optional local file path to save the rendered PNG or SVG'),
        format: z.enum(['png', 'svg']).optional().describe('Output format when saving (default "png")'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id, view, width, saveTo, format }) =>
      run(async () => {
        const v = view ?? 'mockup';
        const fmt = format ?? 'png';
        const qs = new URLSearchParams({ format: fmt, view: v, ...(width ? { width: String(width) } : {}) });
        const { bytes } = await apiBinary(`/api/garments/${enc(id)}/render?${qs.toString()}`);
        if (saveTo) {
          const target = resolve(process.cwd(), saveTo);
          await mkdir(dirname(target), { recursive: true });
          await writeFile(target, bytes);
        }
        if (fmt === 'svg') {
          return text(`Rendered garment ${id} (${v} SVG)${saveTo ? ` → saved to ${saveTo}` : ''}.`);
        }
        const content: ToolResult['content'] = [
          { type: 'text', text: `Rendered garment ${id} (${v} view)${saveTo ? ` → saved to ${saveTo}` : ''}.` },
        ];
        const img = await imagePreviewContent(bytes);
        if (img) content.push(img);
        return { content };
      }),
  );

  server.registerTool(
    'garment_instructions',
    {
      title: 'Get garment instructions',
      description: 'Generate garment assembly instructions, band counts, yarn list (with weight/meter estimates when swatchWeightG is set), and fit warnings.',
      inputSchema: {
        id: z.string().describe('Garment id'),
        format: z.enum(['markdown', 'text', 'json']).optional().describe('Output format (default "markdown")'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id, format }) =>
      run(async () => {
        const fmt = format ?? 'markdown';
        const out = await apiText(`/api/garments/${enc(id)}/instructions?format=${fmt}`);
        return text(out);
      }),
  );

  server.registerTool(
    'fit_chart_to_garment',
    {
      title: 'Deterministically fit chart motif(s) to a garment',
      description:
        'Run the deterministic garment fit solver (pure math, zero LLM calls, reproducible with seed). Computes motif slots, aspect-preserving scales, repeat counts, and rib-multiple snapping. Optionally saves the result as a new garment when save=true.',
      inputSchema: {
        title: z.string().optional(),
        garment: z
          .enum(['beanie', 'sweater', 'cardigan', 'mittens', 'free'])
          .optional()
          .describe('Canonical: beanie, sweater, mittens, free. "cardigan" is a legacy alias for a cardigan-front sweater.'),
        size: z.union([z.string(), z.object({ widthCm: z.number(), heightCm: z.number() })]).optional(),
        gauge: GAUGE_SCHEMA.optional(),
        strategy: z.enum(['auto', 'center', 'yoke', 'hem', 'band', 'pocket']).optional(),
        seed: z.union([z.string(), z.number()]).optional(),
        motifs: z
          .array(
            z.object({
              sourceChartId: z.string().optional(),
              label: z.string().optional(),
              sourceWidth: z.number().int().min(1).max(200).optional(),
              sourceHeight: z.number().int().min(1).max(200).optional(),
              preferredZone: z.enum(['custom', 'center', 'yoke', 'hem', 'band', 'pocket']).optional(),
              repeatX: z.number().int().min(1).max(24).optional(),
              gapCols: z.number().int().min(0).max(100).optional(),
            }),
          )
          .min(1),
        include_preview: z.boolean().optional().describe('Return PNG mockup preview (default true)'),
        save: z.boolean().optional().describe('When true, save the fitted layout as a new garment project'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ title, garment, size, gauge, strategy, seed, motifs, include_preview, save }) =>
      run(async () => {
        const res = await apiJson<{
          seed: string;
          layout: Record<string, unknown>;
          grid: { cols: number; rows: number; actualWidthCm: number; actualHeightCm: number };
          slots: Array<{ label: string; zone: string; col: number; row: number; widthStitches: number; heightRounds: number; repeatX: number }>;
          changes: string[];
          warnings: string[];
          previewPng?: string;
        }>('POST', '/api/garment-studio/fit', {
          title,
          garment: garment ?? 'beanie',
          size,
          gauge,
          strategy,
          seed,
          motifs,
          dryRun: !save,
          includePreview: include_preview !== false,
          previewFormat: 'png',
        });

        let savedLine = 'Preview only (pass save=true to create a garment).';
        if (save) {
          const created = await apiJson<{ id: string; title: string; version: number }>('POST', '/api/garments', {
            title: title ?? `Fitted ${garment ?? 'beanie'}`,
            state: res.layout,
            strict: false,
          });
          savedLine = `Saved garment "${created.title}" (${created.id}) — v${created.version}.`;
        }

        const lines = [
          savedLine,
          `Grid: ${res.grid.cols} st × ${res.grid.rows} rows (${res.grid.actualWidthCm}×${res.grid.actualHeightCm} cm) · seed: ${res.seed}`,
          'Changes:',
          ...res.changes.map((c) => `- ${c}`),
          ...(res.warnings.length > 0 ? ['Warnings:', ...res.warnings.map((w) => `- ${w}`)] : []),
        ];
        const content: ToolResult['content'] = [{ type: 'text', text: lines.join('\n') }];
        if (include_preview !== false && res.previewPng) {
          const img = await imagePreviewContent(decodeDataUrlBytes(res.previewPng));
          if (img) content.push(img);
        }
        return { content };
      }),
  );

  server.registerTool(
    'delete_garment',
    {
      title: 'Delete a garment',
      description: 'Permanently delete a standalone garment project. Requires an API key with the "delete" scope; only call when the user explicitly asks to delete it.',
      inputSchema: {
        id: z.string().describe('Garment id'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
      annotations: { destructiveHint: true },
    },
    ({ id, expected_version }) =>
      run(async () => {
        await apiJson<{ ok: boolean }>('DELETE', `/api/garments/${enc(id)}`, undefined, expected_version !== undefined ? { 'if-match': `"${expected_version}"` } : undefined);
        return text(`Deleted garment ${id}.`);
      }),
  );

  /* -------------------- Additional Project Tools -------------------- */
  server.registerTool(
    'create_project',
    {
      title: 'Create a project',
      description: 'Create a project grouping chart parts (existing chartIds or inline charts) and/or existing standalone garments (garmentIds). Charts get placement boxes; garments stay standalone but linked to the project.',
      inputSchema: {
        title: z.string().optional(),
        craft: CRAFT_ENUM.optional(),
        gauge: GAUGE_SCHEMA.optional(),
        parts: z.array(z.record(z.string(), z.unknown())).optional().describe('Optional chart parts; may be empty or omitted when garment_ids are supplied'),
        garment_ids: z.array(z.string()).optional().describe('Optional standalone garment ids to group into this project'),
        note: z.string().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ title, craft, gauge, parts, garment_ids, note }) =>
      run(async () => {
        const project = await apiJson<ProjectView>('POST', '/api/projects', {
          title,
          craft,
          gauge,
          parts: parts ?? [],
          garmentIds: garment_ids ?? [],
          note,
        });
        return text(projectText(project, `Created project "${project.title}" (${project.id}).`));
      }),
  );

  server.registerTool(
    'add_project_part',
    {
      title: 'Add a part to a project',
      description: 'Attach an existing chartId or create an inline chart part inside an existing multi-part project.',
      inputSchema: {
        project_id: z.string().describe('Project id'),
        part: z.record(z.string(), z.unknown()).describe('{ label?, placement?: {x,y,width,height}, chartId } or inline chart fields'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ project_id, part, expected_version }) =>
      run(async () => {
        const project = await apiJson<ProjectView>('POST', `/api/projects/${enc(project_id)}/parts`, { ...part, expectedVersion: expected_version });
        return text(projectText(project, `Added part to project ${project_id}.`));
      }),
  );

  server.registerTool(
    'update_project_part',
    {
      title: 'Update a project part',
      description: 'Relabel or move/resize the placement box of a part inside a project.',
      inputSchema: {
        project_id: z.string().describe('Project id'),
        chart_id: z.string().describe('Part chart id'),
        label: z.string().optional(),
        placement: z
          .object({
            x: z.number().optional(),
            y: z.number().optional(),
            width: z.number().optional(),
            height: z.number().optional(),
          })
          .optional(),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
    },
    ({ project_id, chart_id, label, placement, expected_version }) =>
      run(async () => {
        const project = await apiJson<ProjectView>('PATCH', `/api/projects/${enc(project_id)}/parts/${enc(chart_id)}`, { label, placement, expectedVersion: expected_version });
        return text(projectText(project, `Updated part ${chart_id} in project ${project_id}.`));
      }),
  );

  server.registerTool(
    'remove_project_part',
    {
      title: 'Remove a part from a project',
      description: 'Detach a part chart from a project (optionally delete the chart itself).',
      inputSchema: {
        project_id: z.string().describe('Project id'),
        chart_id: z.string().describe('Part chart id'),
        delete_chart: z.boolean().optional().describe('Also move the detached chart to trash (default false)'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
      annotations: { destructiveHint: true },
    },
    ({ project_id, chart_id, delete_chart, expected_version }) =>
      run(async () => {
        const qs = delete_chart ? '?deleteChart=1' : '';
        await apiJson<unknown>('DELETE', `/api/projects/${enc(project_id)}/parts/${enc(chart_id)}${qs}`, undefined, expected_version !== undefined ? { 'if-match': `"${expected_version}"` } : undefined);
        return text(`Removed part ${chart_id} from project ${project_id}${delete_chart ? ' (chart moved to trash)' : ' (chart kept standalone)'}.`);
      }),
  );

  server.registerTool(
    'render_project',
    {
      title: 'Render a composite project',
      description: 'Render all parts of a multi-part project at true physical scale as a PNG image.',
      inputSchema: {
        id: z.string().describe('Project id'),
        width: z.number().int().min(16).max(4000).optional(),
        labels: z.boolean().optional().describe('Show part labels (default true)'),
        grid: z.boolean().optional().describe('Show faint cell grids (default false)'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id, width, labels, grid }) =>
      run(async () => {
        const qs = new URLSearchParams({
          labels: labels === false ? '0' : '1',
          grid: grid ? '1' : '0',
          ...(width ? { width: String(width) } : {}),
        });
        const { bytes } = await apiBinary(`/api/projects/${enc(id)}/render?${qs.toString()}`);
        const content: ToolResult['content'] = [{ type: 'text', text: `Rendered composite project ${id}.` }];
        const img = await imagePreviewContent(bytes);
        if (img) content.push(img);
        return { content };
      }),
  );

  server.registerTool(
    'project_instructions',
    {
      title: 'Get project instructions',
      description: 'Generate written instructions for every part in a project plus combined totals and finished sizes.',
      inputSchema: {
        id: z.string().describe('Project id'),
        format: z.enum(['markdown', 'text', 'json']).optional().describe('Output format (default "markdown")'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ id, format }) =>
      run(async () => {
        const fmt = format ?? 'markdown';
        const out = await apiText(`/api/projects/${enc(id)}/instructions?format=${fmt}`);
        return text(out);
      }),
  );

  server.registerTool(
    'delete_project',
    {
      title: 'Delete a project',
      description: 'Delete a multi-part project. By default also deletes its part charts; pass keep_charts=true to keep them standalone.',
      inputSchema: {
        id: z.string().describe('Project id'),
        keep_charts: z.boolean().optional().describe('Keep part charts standalone (default false)'),
        expected_version: z.number().int().min(1).optional().describe('Optional optimistic concurrency guard (defaults to auto-fetched current version)'),
      },
      annotations: { destructiveHint: true },
    },
    ({ id, keep_charts, expected_version }) =>
      run(async () => {
        const qs = keep_charts ? '?keepCharts=1' : '';
        await apiJson<{ ok: boolean }>('DELETE', `/api/projects/${enc(id)}${qs}`, undefined, expected_version !== undefined ? { 'if-match': `"${expected_version}"` } : undefined);
        return text(`Moved project ${id} to trash${keep_charts ? ' (part charts kept standalone)' : ' (part charts also trashed)'}.`);
      }),
  );

  /* ------------------------- Drafts / branches ------------------------ */
  server.registerTool(
    'list_drafts',
    {
      title: 'List draft branches for a chart',
      description: 'List open draft branches of a chart (agent proposals isolated from the live chart). Each draft shows its version, base version, author and diff summary against the current chart.',
      inputSchema: {
        chart_id: z.string().describe('Chart id'),
        include_closed: z.boolean().optional().describe('Include merged drafts too (default false)'),
      },
      annotations: { readOnlyHint: true, idempotentHint: true },
    },
    ({ chart_id, include_closed }) =>
      run(async () => {
        const qs = include_closed ? '?includeClosed=1' : '';
        const data = await apiJson<{ drafts: Array<Record<string, any>> }>('GET', `/api/charts/${enc(chart_id)}/drafts${qs}`);
        if (data.drafts.length === 0) return text(`No drafts for chart ${chart_id}.`);
        const lines = data.drafts.map(
          (d) =>
            `- ${d.id} — "${d.name}" · draft v${d.version} · base chart v${d.baseVersion} · ${d.status} · by ${d.actor ?? 'unknown'}${d.source ? `/${d.source}` : ''} · changes: ${d.diffSummary ?? 'n/a'}`,
        );
        return text(`Drafts for ${chart_id}:\n${lines.join('\n')}`);
      }),
  );

  server.registerTool(
    'create_draft',
    {
      title: 'Create a draft branch of a chart',
      description: 'Snapshot the current chart (or a specific version) into an isolated draft branch. Edit the draft with edit_draft, inspect with diff_draft/render_draft, then merge_draft or discard_draft. Use drafts for larger re-designs so the user can review a visual diff before merging.',
      inputSchema: {
        chart_id: z.string().describe('Chart id'),
        name: z.string().optional().describe('Human label for the draft'),
        from_version: z.number().int().min(1).optional().describe('Optional chart version to branch from (defaults to current)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ chart_id, name, from_version }) =>
      run(async () => {
        const draft = await apiJson<Record<string, any>>('POST', `/api/charts/${enc(chart_id)}/drafts`, {
          name,
          fromVersion: from_version,
        });
        return text(`Created draft "${draft.name}" (${draft.id}) from chart v${draft.baseVersion} — draft v${draft.version}.`);
      }),
  );

  server.registerTool(
    'get_draft',
    {
      title: 'Get a draft branch',
      description: 'Get a draft branch including its document metadata, current chart version and diff against the current chart.',
      inputSchema: { id: z.string().describe('Draft id') },
      annotations: { readOnlyHint: true },
    },
    ({ id }) =>
      run(async () => {
        const draft = await apiJson<Record<string, any>>('GET', `/api/drafts/${enc(id)}`);
        return text(
          [
            `Draft ${draft.id} — "${draft.name}" · v${draft.version} · base chart v${draft.baseVersion} · current chart v${draft.currentChartVersion} · status ${draft.status}`,
            `Diff vs current: ${draft.diff?.summary ?? 'no changes'}`,
            `Size: ${draft.doc?.width}×${draft.doc?.height}`,
          ].join('\n'),
        );
      }),
  );

  server.registerTool(
    'diff_draft',
    {
      title: 'Diff a draft branch',
      description: 'Return the structured diff for a draft branch against the current chart (default) or its base snapshot, including changed cells, bbox and color deltas.',
      inputSchema: {
        id: z.string().describe('Draft id'),
        against: z.enum(['current', 'base']).optional().describe('Compare against the live chart (default) or the draft base snapshot'),
      },
      annotations: { readOnlyHint: true },
    },
    ({ id, against }) =>
      run(async () => {
        const qs = against === 'base' ? '?against=base' : '';
        const data = await apiJson<Record<string, any>>('GET', `/api/drafts/${enc(id)}/diff${qs}`);
        return text(
          [
            `Draft ${id} v${data.draftVersion} vs ${data.against} chart v${data.currentChartVersion}: ${data.diff?.summary ?? 'no changes'}`,
            `Changed cells: ${data.diff?.changedCellsCount ?? 0}`,
            ...(data.diff?.colorCountsDelta?.length
              ? [`Color deltas: ${data.diff.colorCountsDelta.map((c: any) => `${c.name} ${c.delta >= 0 ? '+' : ''}${c.delta}`).join(', ')}`]
              : []),
          ].join('\n'),
        );
      }),
  );

  server.registerTool(
    'edit_draft',
    {
      title: 'Edit a draft branch',
      description: 'Apply a batch of chart ops to a draft branch (same ops as edit_chart). Requires the draft version guard (auto-fetched unless expected_version is supplied). Does not touch the live chart.',
      inputSchema: {
        id: z.string().describe('Draft id'),
        ops: z.array(z.record(z.string(), z.unknown())).min(1).describe('Array of chart ops (same format as edit_chart)'),
        note: z.string().optional().describe('Short label for this draft edit'),
        expected_version: z.number().int().min(1).optional().describe('Draft version guard (defaults to auto-fetched current draft version)'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ id, ops, note, expected_version }) =>
      run(async () => {
        const res = await apiJson<{ draft: Record<string, any>; applied: number }>('POST', `/api/drafts/${enc(id)}/ops`, {
          ops,
          note: note ?? 'edit_draft',
          expectedVersion: expected_version,
        });
        return text(
          `Applied ${res.applied} op(s) to draft "${res.draft.name}" (${res.draft.id}) → draft v${res.draft.version}. Live chart ${res.draft.chartId} unchanged (at v${res.draft.currentChartVersion}). Diff vs current: ${res.draft.diff?.summary ?? 'n/a'}`,
        );
      }),
  );

  server.registerTool(
    'render_draft',
    {
      title: 'Render a draft branch (see the proposal)',
      description: 'Render the draft branch as a PNG so the agent and user can visually review the proposal before merging.',
      inputSchema: {
        id: z.string().describe('Draft id'),
        cell_size: z.number().int().min(8).max(80).optional(),
        symbols: z.boolean().optional(),
        grid: z.boolean().optional(),
        numbers: z.boolean().optional(),
        legend: z.boolean().optional(),
        title: z.boolean().optional(),
      },
      annotations: { readOnlyHint: true },
    },
    ({ id, cell_size, symbols, grid, numbers, legend, title }) =>
      run(async () => {
        const params = new URLSearchParams();
        if (cell_size !== undefined) params.set('cellSize', String(cell_size));
        if (symbols !== undefined) params.set('symbols', symbols ? '1' : '0');
        if (grid !== undefined) params.set('grid', grid ? '1' : '0');
        if (numbers !== undefined) params.set('numbers', numbers ? '1' : '0');
        if (legend !== undefined) params.set('legend', legend ? '1' : '0');
        if (title !== undefined) params.set('title', title ? '1' : '0');
        const { bytes } = await apiBinary(`/api/drafts/${enc(id)}/render?${params.toString()}`);
        const content: ToolResult['content'] = [
          { type: 'text', text: `Rendered draft ${id} preview (${bytes.length} bytes).` },
          { type: 'image', data: Buffer.from(bytes).toString('base64'), mimeType: 'image/png' },
        ];
        return { content };
      }),
  );

  server.registerTool(
    'merge_draft',
    {
      title: 'Merge a draft branch into the live chart',
      description: 'Merge the reviewed draft into the live chart as a new saved version. Requires the draft version you reviewed and the current chart version you reviewed the diff against; if either moved, returns a conflict so you can re-read and retry.',
      inputSchema: {
        id: z.string().describe('Draft id'),
        draft_version: z.number().int().min(1).describe('Draft version you reviewed'),
        chart_version: z.number().int().min(1).describe('Current chart version you reviewed the diff against'),
        note: z.string().optional().describe('Version history note for the merge'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    ({ id, draft_version, chart_version, note }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord; draft: Record<string, any> }>('POST', `/api/drafts/${enc(id)}/merge`, {
          draftVersion: draft_version,
          chartVersion: chart_version,
          note,
        });
        return text(
          `Merged draft "${res.draft.name}" into chart ${res.chart.id} → now chart v${res.chart.version} (draft marked ${res.draft.status}).`,
        );
      }),
  );

  server.registerTool(
    'discard_draft',
    {
      title: 'Discard a draft branch',
      description: 'Delete a draft branch without touching the live chart. Requires the "delete" scope on the API key.',
      inputSchema: { id: z.string().describe('Draft id') },
      annotations: { destructiveHint: true },
    },
    ({ id }) =>
      run(async () => {
        await apiJson<{ ok: boolean }>('DELETE', `/api/drafts/${enc(id)}`);
        return text(`Discarded draft ${id}.`);
      }),
  );

  server.registerPrompt(
    'design-chart',
    {
      title: 'Design a craft chart',
      description: 'Guided workflow for designing a grid-based craft chart with StitchGrid and iterating using rendered previews.',
      argsSchema: {
        subject: z.string().describe('What to design, e.g. "a sleepy fox sitting on a branch"'),
        craft: z.string().optional().describe('pixel, cross-stitch, fuse-beads, diamond-painting, knitting or crochet'),
        size: z.string().optional().describe('Grid size like 24x24'),
      },
    },
    ({ subject, craft, size }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Design a ${craft ?? 'pixel'} chart of: ${subject}${size ? ` on a ${size} grid` : ''}.`,
              '',
              'Workflow:',
              '1. Call list_crafts to pick a craft (and its default palette + size), then create_chart with a fitting title, craft and size. (If working from a reference image or an existing symbol grid, use import_image or import_grid instead.)',
              '2. Plan the pixel art on paper as ASCII rows first (limit colors to 4–7, keep shapes bold and readable at this resolution, leave a 1-cell empty margin).',
              '3. Use preview_render to experiment without polluting the library, then stamp the main silhouette with stamp_pattern and add details with draw_cells / draw_rect / fill_region.',
              '4. Call render_chart to view the PNG. Critically compare it with what you intended (proportions, holes, eyes, outline) and fix issues — repeat 2–3 rounds.',
              '5. When it looks good, call render_chart with saveTo to save a PNG (e.g. "exports/<name>.png"), and get_instructions for the written pattern.',
              'Keep coordinates 1-based (row 1 = top, col 1 = left).',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'design-garment',
    {
      title: 'Design a knitted garment',
      description: 'Guided workflow for fitting one or more StitchGrid charts onto a beanie, sweater (pullover or cardigan-front), or mitten layout.',
      argsSchema: {
        garment: z.string().describe('beanie, sweater, or mittens; for a cardigan use garment "sweater" with sweater.frontStyle "cardigan"'),
        goal: z.string().describe('Design goal, e.g. "Nordic star band around adult M beanie"'),
        size: z.string().optional().describe('Size preset like adult-m or M'),
      },
    },
    ({ garment, goal, size }) => ({
      messages: [
        {
          role: 'user' as const,
          content: {
            type: 'text' as const,
            text: [
              `Design a knitted ${garment} for: ${goal}${size ? ` (size ${size})` : ''}.`,
              '',
              'Workflow:',
              '1. Call get_garment_schema to review valid fields and size presets.',
              '2. Pick or create the motif chart(s) using list_charts / create_chart / import_grid.',
              '3. Call fit_chart_to_garment with dry preview (save=false) to check crown/shaping clearance, ribbing stitch multiple, and repeats.',
              '4. Save the fitted layout with save=true (or create_garment), then call render_garment (mockup, schematic, flat) to inspect visually.',
              '5. Call garment_instructions to deliver yarn list, assembly steps, and float warnings.',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  return server;
}
