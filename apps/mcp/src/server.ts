import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { apiBinary, apiJson, apiText } from './api.ts';

interface ChartRecord {
  id: string;
  title: string;
  craft: string;
  width: number;
  height: number;
  palette: Array<{ id: string; name: string; hex: string; symbol: string }>;
  cells: number[][];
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

async function stateText(chart: ChartRecord, lead: string): Promise<string> {
  const filled = chart.cells.flat().filter((v) => v >= 0).length;
  const ascii = await apiText(`/api/charts/${chart.id}/ascii`);
  return `${lead}\nChart "${chart.title}" (${chart.id}) — ${chart.width}x${chart.height} ${chart.craft} — version ${chart.version} — ${filled} stitches.\n\n${ascii}`;
}

export function createMcpServer(): McpServer {
  const server = new McpServer(
    { name: 'stitchgrid', version: '0.1.0' },
    {
      instructions:
        'StitchGrid is an agent-native pattern studio for grid crafts (pixel art, cross-stitch, fuse beads, diamond painting). ' +
        'Typical workflow: create_chart → draw with stamp_pattern / draw_cells / fill_region / draw_rect / draw_line / edit_chart → ' +
        'duplicate, move, mirror or rotate sections with transform_region → ' +
        'render_chart to LOOK at the result and iterate → get_instructions or render_chart with saveTo to deliver the final chart. ' +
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
        return text(`Supported crafts:\n\n${lines.join('\n')}\n\nUse the craft id (e.g. "pixel", "cross-stitch", "fuse-beads", "diamond-painting") in create_chart.`);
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
        craft: z.enum(['pixel', 'cross-stitch', 'fuse-beads', 'diamond-painting']).describe('Craft type'),
        width: z.number().int().min(1).max(200).optional().describe('Number of columns (default depends on craft: pixel 20, cross-stitch 30, fuse-beads 29, diamond-painting 40)'),
        height: z.number().int().min(1).max(200).optional().describe('Number of rows (default depends on craft)'),
        palette: z
          .array(
            z.object({
              name: z.string().describe('Color name, e.g. "Ocean"'),
              hex: z.string().describe('Hex color, e.g. "#1e88e5"'),
              id: z.string().optional().describe('Optional short id used in ops; derived from the name when omitted'),
              symbol: z.string().optional().describe('Optional single chart symbol; auto-assigned when omitted'),
            }),
          )
          .optional()
          .describe('Custom palette (max 64 colors). Omit to use the craft default palette.'),
      },
    },
    ({ title, craft, width, height, palette }) =>
      run(async () => {
        const chart = await apiJson<ChartRecord>('POST', '/api/charts', { title, craft, width, height, palette });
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
      title: 'Read a chart as ASCII',
      description:
        'Get the current state of a chart as a compact ASCII map with a palette legend (each palette symbol = one color; "." = empty). ' +
        'Use it to check what is drawn before making further edits. ' + COORDS,
      inputSchema: { id: z.string().describe('Chart id') },
      annotations: { readOnlyHint: true },
    },
    ({ id }) =>
      run(async () => {
        const chart = await apiJson<ChartRecord>('GET', `/api/charts/${id}`);
        return text(await stateText(chart, `Chart state (${COORDS})`));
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
        show_grid: z.boolean().optional().describe('Return the updated ASCII grid (default true)'),
      },
    },
    ({ id, cells, note, show_grid }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord; applied: number }>('POST', `/api/charts/${id}/ops`, {
          note: note ?? 'draw_cells',
          ops: [{ type: 'set', cells: cells.map((c) => [c.row, c.col, c.color]) }],
        });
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
      },
    },
    ({ id, row, col, color, note }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${id}/ops`, {
          note: note ?? 'fill_region',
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
      },
    },
    ({ id, row1, col1, row2, col2, color, outline, note }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${id}/ops`, {
          note: note ?? 'draw_rect',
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
      },
    },
    ({ id, row1, col1, row2, col2, color, note }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${id}/ops`, {
          note: note ?? 'draw_line',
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
      },
    },
    ({ id, row, col, pattern, mapping, note }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${id}/ops`, {
          note: note ?? 'stamp_pattern',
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
        '{"type":"resize","width":30,"height":30,"offsetRow":0,"offsetCol":0} resize canvas (optional offsets: positive adds rows/cols above/left, negative crops top/left; default crops/pads bottom-right); ' +
        '{"type":"paletteAdd","color":{"name":"Teal","hex":"#009688"}}; ' +
        '{"type":"paletteUpdate","id":"teal","hex":"#00bcd4"}; ' +
        '{"type":"paletteRemove","id":"teal"} (clears its cells); ' +
        'plus "set", "rect", "fill", "line", "stamp" with the same fields as the dedicated tools. ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        ops: z.array(z.record(z.string(), z.unknown())).min(1).describe('Array of ops, each with a "type" field'),
        note: z.string().optional().describe('Short label for version history'),
      },
    },
    ({ id, ops, note }) =>
      run(async () => {
        const res = await apiJson<{ chart: ChartRecord; applied: number }>('POST', `/api/charts/${id}/ops`, { note: note ?? 'edit_chart', ops });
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
        '"delete" (erase the section) or "fill" (paint the whole section with `color`). ' + COORDS,
      inputSchema: {
        id: z.string().describe('Chart id'),
        row1: z.number().int().describe('1-based top row of the section'),
        col1: z.number().int().describe('1-based left column of the section'),
        row2: z.number().int().describe('1-based bottom row (inclusive)'),
        col2: z.number().int().describe('1-based right column (inclusive)'),
        action: z
          .enum(['copy', 'move', 'mirror-horizontal', 'mirror-vertical', 'rotate-right', 'rotate-left', 'delete', 'fill'])
          .describe('What to do with the section'),
        dRow: z.number().int().optional().describe('Rows to shift for copy/move (positive = down, negative = up)'),
        dCol: z.number().int().optional().describe('Columns to shift for copy/move (positive = right, negative = left)'),
        color: z.string().optional().describe('Fill color for action "fill" (palette id, symbol or hex)'),
        note: z.string().optional().describe('Short label for version history'),
      },
    },
    ({ id, row1, col1, row2, col2, action, dRow, dCol, color, note }) =>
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
        const res = await apiJson<{ chart: ChartRecord }>('POST', `/api/charts/${id}/ops`, {
          note: note ?? label,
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
        numbers: z.boolean().optional().describe('Draw row/column numbers (default true)'),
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
        const { bytes } = await apiBinary(`/api/charts/${id}/render?${params.toString()}`);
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
          const data = await apiJson<Record<string, unknown>>('GET', `/api/charts/${id}/instructions?format=json`);
          return text(JSON.stringify(data, null, 2));
        }
        const out = await apiText(`/api/charts/${id}/instructions?format=${fmt}`);
        return text(out);
      }),
  );

  server.registerTool(
    'list_versions',
    {
      title: 'List chart versions',
      description: 'List the automatic version snapshots of a chart (newest first). Every edit creates a version you can restore.',
      inputSchema: { id: z.string().describe('Chart id') },
      annotations: { readOnlyHint: true },
    },
    ({ id }) =>
      run(async () => {
        const data = await apiJson<{ versions: Array<{ version: number; note: string | null; createdAt: string; stitches: number; colorsUsed: number }> }>(
          'GET',
          `/api/charts/${id}/versions`,
        );
        const lines = data.versions.map((v) => `- v${v.version} — ${v.note ?? 'edit'} — ${v.createdAt} — ${v.stitches} stitches, ${v.colorsUsed} colors`);
        return text(`Versions for ${id} (newest first):\n${lines.join('\n')}`);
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
      },
    },
    ({ id, version }) =>
      run(async () => {
        const chart = await apiJson<ChartRecord>('POST', `/api/charts/${id}/restore/${version}`);
        return text(await stateText(chart, `Restored v${version} → now version ${chart.version}.`));
      }),
  );

  server.registerTool(
    'delete_chart',
    {
      title: 'Delete a chart',
      description: 'Permanently delete a chart and its version history. Only use when the user explicitly asks to delete it.',
      inputSchema: { id: z.string().describe('Chart id') },
      annotations: { destructiveHint: true },
    },
    ({ id }) =>
      run(async () => {
        await apiJson<{ ok: boolean }>('DELETE', `/api/charts/${id}`);
        return text(`Deleted chart ${id}.`);
      }),
  );

  server.registerPrompt(
    'design-chart',
    {
      title: 'Design a craft chart',
      description: 'Guided workflow for designing a grid-based craft chart with StitchGrid and iterating using rendered previews.',
      argsSchema: {
        subject: z.string().describe('What to design, e.g. "a sleepy fox sitting on a branch"'),
        craft: z.string().optional().describe('pixel, cross-stitch, fuse-beads or diamond-painting'),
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
              '1. Call list_crafts to pick a craft (and its default palette + size), then create_chart with a fitting title, craft and size.',
              '2. Plan the pixel art on paper as ASCII rows first (limit colors to 4–7, keep shapes bold and readable at this resolution, leave a 1-cell empty margin).',
              '3. Stamp the main silhouette with stamp_pattern, then add details with draw_cells / draw_rect / fill_region.',
              '4. Call render_chart to view the PNG. Critically compare it with what you intended (proportions, holes, eyes, outline) and fix issues — repeat 2–3 rounds.',
              '5. When it looks good, call render_chart with saveTo to save a PNG (e.g. "exports/<name>.png"), and get_instructions for the written pattern.',
              'Keep coordinates 1-based (row 1 = top, col 1 = left).',
            ].join('\n'),
          },
        },
      ],
    }),
  );

  return server;
}
