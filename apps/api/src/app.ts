import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import { swagger } from '@elysiajs/swagger';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  CRAFT_LIST,
  ChartError,
  analyzeImage,
  chartToAscii,
  cropRgba,
  detectParts,
  finishedSizeForGrid,
  normalizeHex,
  generateInstructions,
  instructionsToMarkdown,
  instructionsToText,
  isCraftId,
  pageLabelOf,
  planPages,
  slugify,
  type ChartDoc,
  type ChartOp,
  type PaletteInputColor,
} from '@stitchgrid/core';
import { renderChartPNG, renderChartSVG, renderProjectPNG, type RenderOptions } from '@stitchgrid/core/render';
import { renderProjectSVG } from '@stitchgrid/core';
import { createDb } from './db/client.ts';
import * as charts from './charts.ts';
import * as projects from './projects.ts';
import { agentGuide } from './agent-guide.ts';
import { analyzeImportRequest, IMPORT_FIELDS_DOC } from './image-import.ts';
import { createZip } from './zip.ts';

export interface ApiOptions {
  /** Path to the SQLite file, or ':memory:'. Defaults to STITCHGRID_DB or ./data/stitchgrid.sqlite */
  dbPath?: string;
  /** Serve the built web app from apps/web/dist when present (default true). */
  serveWeb?: boolean;
}

const DEFAULT_DB = resolve(import.meta.dir, '../../../data/stitchgrid.sqlite');

const paletteInput = t.Optional(
  t.Array(
    t.Object({
      id: t.Optional(t.String()),
      name: t.String(),
      hex: t.String(),
      symbol: t.Optional(t.String()),
    }),
  ),
);

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  if (/^(1|true|yes|on)$/i.test(value)) return true;
  if (/^(0|false|no|off)$/i.test(value)) return false;
  return fallback;
}

function parseCellSize(value: string | undefined, fallback = 28): number {
  const n = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(8, Math.min(80, n));
}

function parseFloatInRange(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function parseOptionalInt(value: string | undefined, min: number, max: number): number | undefined {
  if (value === undefined || value === '') return undefined;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, n));
}

function renderOptionsFromQuery(query: Record<string, string | undefined>): RenderOptions {
  return {
    cellSize: parseCellSize(query.cellSize),
    showGrid: parseBool(query.grid, true),
    showSymbols: query.symbols === undefined ? undefined : parseBool(query.symbols, true),
    showNumbers: parseBool(query.numbers, true),
    showLegend: parseBool(query.legend, true),
    showTitle: parseBool(query.title, false),
    borderOpacity: parseFloatInRange(query.borderOpacity, 0.55, 0, 1),
    borderWidth: parseFloatInRange(query.borderWidth, 1.5, 0, 8),
    gridOpacity: parseFloatInRange(query.gridOpacity, 1, 0, 2),
  };
}

function publicBaseUrl(request: Request): string {
  const url = new URL(request.url);
  const first = (value: string | null) => value?.split(',')[0]?.trim();
  const proto = first(request.headers.get('x-forwarded-proto')) ?? url.protocol.replace(/:$/, '');
  const host = first(request.headers.get('x-forwarded-host')) ?? request.headers.get('host') ?? url.host;
  return `${proto}://${host}`;
}

function handleError(set: { status?: number | string }, err: unknown) {
  if (err instanceof charts.NotFoundError) {
    set.status = 404;
    return { error: err.message };
  }
  if (err instanceof ChartError) {
    set.status = 400;
    return { error: err.message };
  }
  throw err;
}

function docOf(record: charts.ChartSummary | ChartDoc): ChartDoc {
  const r = record as ChartDoc;
  return {
    id: r.id,
    title: r.title,
    craft: r.craft,
    width: r.width,
    height: r.height,
    palette: r.palette,
    cells: r.cells,
    version: r.version,
    gauge: r.gauge ?? null,
  };
}

export function createApi(opts: ApiOptions = {}) {
  const serveWeb = opts.serveWeb !== false;
  const { db, sqlite } = createDb(opts.dbPath ?? process.env.STITCHGRID_DB ?? DEFAULT_DB);
  const webDist = resolve(import.meta.dir, '../../web/dist');

  const app = new Elysia({ name: 'stitchgrid-api' })
    .use(cors())
    .use(
      swagger({
        path: '/docs',
        exclude: ['/', '/favicon.svg', '/garment-fit', '/beanie-design', '/llms.txt', '/agent.md', /^\/charts\//, /^\/assets\//],
        documentation: {
          info: {
            title: 'StitchGrid API',
            version: '0.1.0',
            description:
              'REST API for grid-based craft charts: pixel art, cross-stitch, fuse beads and diamond painting. ' +
              'The same operations power the web editor, this API and the StitchGrid MCP server for AI agents.\n\n' +
              '**Conventions** — Rows and columns are 1-based (`row 1, col 1` is the top-left cell). ' +
              'Colors are referenced by palette color `id` (or hex / symbol). ' +
              'Every mutating call creates an automatic version snapshot you can list and restore.',
          },
          tags: [
            { name: 'Meta', description: 'Health check and craft presets' },
            { name: 'Charts', description: 'Create, read, edit, render and export charts' },
            { name: 'Import', description: 'Image → pattern import and one-shot grid import' },
            { name: 'Projects', description: 'Multi-part projects: separate charts with independent grids edited separately or together' },
            { name: 'History', description: 'Version snapshots and restore' },
          ],
        },
      }),
    )
    .onError(({ code, error, set }) => {
      if (code === 'NOT_FOUND') {
        set.status = 404;
        return { error: 'Route not found. See /docs for the API reference.' };
      }
      if (code === 'VALIDATION') {
        set.status = 422;
        const detail = (error as { all?: Array<{ summary?: string; path?: string }> }).all;
        const summary = Array.isArray(detail)
          ? detail.map((d) => `${d.path ?? ''} ${d.summary ?? ''}`.trim()).join('; ')
          : (error as Error).message;
        return { error: `Request validation failed: ${summary}` };
      }
      if (code === 'PARSE') {
        set.status = 400;
        return { error: 'Request body could not be parsed as JSON.' };
      }
      set.status = 500;
      console.error('[stitchgrid-api] unhandled error', error);
      return { error: 'Internal server error' };
    })

    /* ----------------------------- Meta ----------------------------- */
    .get('/api/health', () => ({ ok: true, name: 'stitchgrid-api', version: '0.1.0', time: new Date().toISOString() }), {
      detail: { tags: ['Meta'], summary: 'Health check' },
    })
    .get('/api/crafts', () => ({ crafts: CRAFT_LIST }), {
      detail: {
        tags: ['Meta'],
        summary: 'List supported crafts, default sizes and default palettes',
      },
    })
    .get(
      '/llms.txt',
      ({ request }) =>
        new Response(agentGuide(publicBaseUrl(request)), {
          headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-cache' },
        }),
      {
        detail: {
          tags: ['Meta'],
          summary: 'Agent quickstart guide (Markdown) — start here if you are an AI agent',
        },
      },
    )
    .get(
      '/agent.md',
      ({ request }) =>
        new Response(agentGuide(publicBaseUrl(request)), {
          headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-cache' },
        }),
      {
        detail: {
          tags: ['Meta'],
          summary: 'Alias of /llms.txt — agent quickstart guide (Markdown)',
        },
      },
    )

    /* ---------------------------- Charts ---------------------------- */
    .get('/api/charts', () => ({ charts: charts.listCharts(db) }), {
      detail: { tags: ['Charts'], summary: 'List charts (newest first)' },
    })
    .post(
      '/api/charts',
      ({ body, set }) => {
        try {
          const record = charts.createChart(db, {
            title: body.title,
            craft: body.craft,
            width: body.width,
            height: body.height,
            palette: body.palette as PaletteInputColor[] | undefined,
            cells: body.cells as number[][] | undefined,
            rows: body.rows as string[] | undefined,
            symbolRows: body.symbolRows as string[] | undefined,
            mapping: body.mapping as Record<string, string | null> | undefined,
            note: body.note,
            gauge: body.gauge,
          });
          set.status = 201;
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          title: t.Optional(t.String({ description: 'Chart title (default "Untitled chart")' })),
          craft: t.String({ description: 'One of: pixel, cross-stitch, fuse-beads, diamond-painting' }),
          width: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Columns (default depends on craft, or inferred from cells/rows)' })),
          height: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Rows (default depends on craft, or inferred from cells/rows)' })),
          palette: t.Optional(paletteInput),
          cells: t.Optional(
            t.Array(t.Array(t.Integer()), {
              description: 'Optional full rows x cols matrix of palette indices (-1 = empty) for one-shot import',
            }),
          ),
          rows: t.Optional(
            t.Array(t.String(), {
              description: 'Optional symbol-grid rows (one equal-length string per grid row, e.g. ["DDTT..", "DDTT..", ".DD..."]) as an alternative to cells. Resolves chars by palette symbol, palette id, or mapping.',
            }),
          ),
          symbolRows: t.Optional(t.Array(t.String(), { description: 'Alias for rows' })),
          mapping: t.Optional(t.Record(t.String(), t.Union([t.String(), t.Null()]), { description: 'Optional char → color reference override used with rows' })),
          note: t.Optional(t.String({ description: 'Optional label for the initial version snapshot' })),
          gauge: t.Optional(
            t.Any({
              description:
                'Optional swatch/gauge { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? } to convert grid columns × rows into finished centimetres, or null to clear.',
            }),
          ),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Create a chart (blank, from a cells matrix, or from symbol-grid rows)',
          description:
            'Creates a chart with a craft-appropriate (or custom) palette. Auto-generates a shareable id. ' +
            'Examples: `{"title":"Little Fox","craft":"pixel","width":24,"height":24}` (blank), ' +
            '`{"title":"Mug","craft":"pixel","palette":[{"name":"Tan","hex":"#d2a679"},{"name":"Brown","hex":"#5b3a29","symbol":"D"}],"rows":["DD..DD","DDDDDD"]}` ' +
            '(symbol grid — width/height are inferred), or pass `cells` as a numeric matrix (-1 = empty, otherwise palette index). ' +
            'For image uploads use `POST /api/charts/import`.',
        },
      },
    )
    .post(
      '/api/charts/import',
      async ({ body, set }) => {
        try {
          const { parsed, analysis, bytes } = await analyzeImportRequest(body);
          if (analysis && bytes) {
            if (parsed.cells !== undefined || parsed.rows !== undefined) {
              throw new ChartError('Provide either an image or cells/rows when importing, not both.');
            }
            const craft = parsed.craft ?? 'pixel';
            if (!isCraftId(craft)) {
              throw new ChartError(`Unknown craft "${craft}". Choose one of: pixel, cross-stitch, fuse-beads, diamond-painting.`);
            }
            const record = charts.createChart(db, {
              title: parsed.title,
              craft,
              width: analysis.width,
              height: analysis.height,
              palette: analysis.palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol })),
              cells: analysis.cells,
              note: parsed.note ?? 'Imported from image',
              gauge: parsed.gauge,
            });
            set.status = 201;
            return record;
          }
          if (parsed.cells === undefined && parsed.rows === undefined) {
            throw new ChartError('Provide an image (multipart "file" or JSON "image"), a "cells" matrix, or "rows" symbol-grid strings.');
          }
          if (!parsed.craft) {
            throw new ChartError('Grid import needs "craft" (pixel, cross-stitch, fuse-beads or diamond-painting).');
          }
          const record = charts.createChart(db, {
            title: parsed.title,
            craft: parsed.craft,
            width: parsed.width,
            height: parsed.height,
            palette: parsed.palette,
            cells: parsed.cells,
            rows: parsed.rows,
            mapping: parsed.mapping,
            note: parsed.note ?? 'Imported grid',
            gauge: parsed.gauge,
          });
          set.status = 201;
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Import', 'Charts'],
          summary: 'One-shot import: create a chart from an image, cells matrix, or symbol-grid rows',
          description: [
            'Creates a finished chart in a single call (version 1 already contains the imported artwork).',
            '',
            ...IMPORT_FIELDS_DOC.map((line) => `- ${line}`),
            '- Grid import: `craft`, optional `palette`, and either `cells` (numeric matrix) or `rows` (symbol-grid strings); optional `mapping`.',
            '',
            'Examples: upload a PNG with multipart form data (`curl -F craft=pixel -F file=@mockup.png .../api/charts/import`), ' +
              'or JSON `{ "craft": "pixel", "image": "data:image/png;base64,...", "width": 50, "cellWidth": 9.64, "offsetX": 0 }`, ' +
              'or JSON `{ "craft": "pixel", "title": "Mug", "rows": ["DD..DD", "DDDDDD"] }`.',
          ].join('\n'),
        },
      },
    )
    .post(
      '/api/import/image',
      async ({ body, set }) => {
        try {
          const { parsed, analysis, bytes, image } = await analyzeImportRequest(body);
          if (!analysis || !bytes) {
            throw new ChartError('No image found. Send a multipart form field named "file" (PNG/JPG/WebP) or JSON "image" with a base64 string or data URL.');
          }
          const result: Record<string, unknown> = {
            imageWidth: image?.width,
            imageHeight: image?.height,
            width: analysis.width,
            height: analysis.height,
            grid: analysis.grid,
            palette: analysis.palette,
            cells: analysis.cells,
            symbolRows: analysis.symbolRows,
            background: analysis.background,
            stats: analysis.stats,
            gauge: parsed.gauge ?? null,
            finishedSize: parsed.gauge ? finishedSizeForGrid(analysis.width, analysis.height, parsed.gauge) : null,
          };
          if (parsed.proposeParts && image) {
            const baseImage = parsed.analyze.crop ? cropRgba(image, parsed.analyze.crop) : image;
            const regions = detectParts(baseImage);
            // Reuse the whole-image background detection: a tight part crop may have
            // pattern colours touching every edge, which would make auto-detection treat
            // a legitimate stitch colour as background.
            const autoBg =
              parsed.analyze.background === undefined || parsed.analyze.background === 'auto'
                ? (analysis.background ?? 'none')
                : parsed.analyze.background;
            result.parts = regions.map((region) => {
              const partAnalysis = analyzeImage(baseImage, {
                ...parsed.analyze,
                crop: region.crop,
                grid: region.grid,
                background: autoBg,
              });
              return {
                id: region.id,
                label: region.label,
                crop: region.crop,
                grid: partAnalysis.grid,
                width: partAnalysis.width,
                height: partAnalysis.height,
                palette: partAnalysis.palette,
                cells: partAnalysis.cells,
                symbolRows: partAnalysis.symbolRows,
                background: partAnalysis.background,
                stats: partAnalysis.stats,
                confidence: region.confidence,
              };
            });
          }
          if (parsed.includePreview) {
            const craft = parsed.craft ?? 'pixel';
            if (!isCraftId(craft)) {
              throw new ChartError(`Unknown craft "${craft}". Choose one of: pixel, cross-stitch, fuse-beads, diamond-painting.`);
            }
            const cellSize = Math.max(8, Math.min(32, Math.floor(520 / Math.max(analysis.width, analysis.height))));
            const png = renderChartPNG(
              {
                id: 'preview',
                title: parsed.title ?? 'Preview',
                craft,
                width: analysis.width,
                height: analysis.height,
                palette: analysis.palette,
                cells: analysis.cells,
                version: 1,
              },
              { cellSize, showGrid: true, showNumbers: false, showLegend: false, showTitle: false, showSymbols: false },
            );
            result.previewPng = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
          }
          return result;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Import'],
          summary: 'Preview an image → pattern conversion without saving (adjustable grid, sampling, palette & background)',
          description: [
            'Decodes the uploaded image, detects or applies the grid, samples each cell, detects the dominant palette (or quantizes into your palette) and turns background pixels into empty cells (-1). Returns the grid + palette + cells + symbolRows so you can preview before saving.',
            '',
            ...IMPORT_FIELDS_DOC.map((line) => `- ${line}`),
            '',
            'Save the result with `POST /api/charts/import` (same fields) or `POST /api/charts` with `{craft, palette, cells}`.',
          ].join('\n'),
        },
      },
    )
    .get(
      '/api/charts/:id',
      ({ params, set }) => {
        try {
          return charts.getChart(db, params.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Charts'], summary: 'Get a chart (palette + cells matrix)' } },
    )
    .patch(
      '/api/charts/:id',
      ({ params, body, set }) => {
        try {
          const patch: { title?: string; gauge?: unknown } = {};
          if (body.title !== undefined) patch.title = body.title;
          if (Object.prototype.hasOwnProperty.call(body, 'gauge')) patch.gauge = body.gauge;
          return charts.patchChart(db, params.id, patch);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          title: t.Optional(t.String()),
          gauge: t.Optional(
            t.Any({
              description:
                'Swatch/gauge { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? } or null to clear. Omit to leave unchanged.',
            }),
          ),
        }),
        detail: { tags: ['Charts'], summary: 'Update chart metadata (title and/or swatch gauge)' },
      },
    )
    .delete(
      '/api/charts/:id',
      ({ params, set }) => {
        try {
          return charts.deleteChart(db, params.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Charts'], summary: 'Delete a chart' } },
    )
    .post(
      '/api/charts/:id/ops',
      ({ params, body, set }) => {
        try {
          return charts.applyChartOps(db, params.id, body.ops as ChartOp[], body.note);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          ops: t.Array(t.Any(), {
            description:
              'Batch of operations applied atomically. Op types: set, clear, rect, fill, line, stamp, replaceColor, shift, flip, resize, paletteAdd, paletteUpdate, paletteRemove. See description for examples.',
          }),
          note: t.Optional(t.String({ description: 'Optional snapshot label shown in version history' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Apply a batch of drawing / palette operations',
          description: [
            'Coordinates are 1-based. All ops in the batch are applied atomically; if one fails nothing is saved.',
            '',
            'Ops:',
            '- `{"type":"set","cells":[[row,col,"colorId|null"], ...]}` — set individual cells (null erases)',
            '- `{"type":"rect","row1":1,"col1":1,"row2":5,"col2":5,"color":"blue","outline":false}` — filled/outline rectangle',
            '- `{"type":"fill","row":3,"col":4,"color":"blue"}` — flood fill connected area',
            '- `{"type":"line","row1":1,"col1":1,"row2":8,"col2":8,"color":"blue"}` — Bresenham line',
            '- `{"type":"clear","row1":1,"col1":1,"row2":4,"col2":4}` — erase a rectangle',
            '- `{"type":"stamp","row":3,"col":4,"pattern":["x.x",".x."],"mapping":{"x":"red"}}` — paste ASCII art (`.` and space are transparent; chars fall back to palette symbols/ids)',
            '- `{"type":"replaceColor","from":"red","to":"blue"}` — replace one color with another everywhere (`null` clears)',
            '- `{"type":"swapColors","a":"red","b":"blue"}` — swap the cells of two colors with each other',
            '- `{"type":"shift","dRow":1,"dCol":-1}` — move all cells',
            '- `{"type":"flip","axis":"horizontal"}` — mirror the whole chart left↔right (or `"vertical"`)',
            '- `{"type":"moveRegion","row1":8,"col1":5,"row2":13,"col2":9,"dRow":0,"dCol":4,"copy":false}` — move a rectangular section by (dRow, dCol); set `"copy":true` to duplicate it and leave the source in place',
            '- `{"type":"flipRegion","row1":8,"col1":5,"row2":13,"col2":9,"axis":"horizontal"}` — mirror a rectangular section in place (`"horizontal"` or `"vertical"`)',
            '- `{"type":"rotateRegion","row1":8,"col1":5,"row2":13,"col2":9,"direction":"cw"}` — rotate a rectangular section 90° right (`"cw"`, clockwise) or left (`"ccw"`); the rotated block is anchored at the section top-left and clipped to the grid',
            '- `{"type":"resize","width":30,"height":30,"offsetRow":0,"offsetCol":0}` — resize the canvas; optional offsets shift existing content in the new grid (positive = add rows above / columns left and push content right/down; negative = crop from the top/left). Default offsets 0 crop/pad from the bottom-right',
            '- `{"type":"swapColors","a":"red","b":"blue"}` — swap all cells of color a with color b',
            '- `{"type":"paletteAdd","color":{"name":"Teal","hex":"#009688"}}` — add a color (symbol auto-assigned)',
            '- `{"type":"paletteUpdate","id":"teal","hex":"#00bcd4"}` — change color name/hex/symbol',
            '- `{"type":"paletteRemove","id":"teal"}` — remove color (its cells are cleared)',
          ].join('\n'),
        },
      },
    )
    .put(
      '/api/charts/:id/state',
      ({ params, body, set }) => {
        try {
          const input: charts.ReplaceStateRequest = {
            width: body.width,
            height: body.height,
            cells: body.cells as number[][] | undefined,
            rows: body.rows as string[] | undefined,
            symbolRows: body.symbolRows as string[] | undefined,
            mapping: body.mapping as Record<string, string | null> | undefined,
            palette: body.palette as PaletteInputColor[] | undefined,
            note: body.note,
          };
          if (Object.prototype.hasOwnProperty.call(body, 'gauge')) input.gauge = body.gauge;
          return charts.replaceChartState(db, params.id, input);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          width: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Optional new width (defaults to current width; inferred from rows/cells for grid import)' })),
          height: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Optional new height (defaults to current height; inferred from rows/cells for grid import)' })),
          cells: t.Optional(t.Array(t.Array(t.Integer()), { description: 'rows x cols matrix of palette indices (-1 = empty)' })),
          rows: t.Optional(t.Array(t.String(), { description: 'Symbol-grid rows as an alternative to cells (e.g. ["DDTT..", "DDTT.."])' })),
          symbolRows: t.Optional(t.Array(t.String(), { description: 'Alias for rows' })),
          mapping: t.Optional(t.Record(t.String(), t.Union([t.String(), t.Null()]), { description: 'Optional char → color override used with rows' })),
          palette: paletteInput,
          note: t.Optional(t.String()),
          gauge: t.Optional(t.Any({ description: 'Optional swatch/gauge to set alongside the state, or null to clear; omit to keep the current gauge.' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Replace the whole grid state (used by undo/redo, resize undo and bulk import)',
          description:
            'Pass either `cells` (numeric matrix) or `rows` (symbol-grid strings) plus optional `palette`. ' +
            'Example bulk import without numeric indices: `{ "palette": [{"name":"Tan","hex":"#d2a679"},{"name":"Brown","hex":"#5b3a29","symbol":"D"}], "rows": ["DD..", "DDDD"] }`.',
        },
      },
    )
    .get(
      '/api/charts/:id/render',
      ({ params, query, set }) => {
        try {
          const record = charts.getChart(db, params.id);
          const doc = docOf(record);
          const format = (query.format ?? 'png').toLowerCase();
          if (format !== 'png' && format !== 'svg') {
            set.status = 400;
            return { error: 'format must be "png" or "svg".' };
          }
          const opts = renderOptionsFromQuery(query);
          const download = parseBool(query.download, false);
          const base = slugify(doc.title);

          const pageCols = parseOptionalInt(query.pageCols, 1, 200) ?? doc.width;
          const pageRows = parseOptionalInt(query.pageRows, 1, 200) ?? doc.height;
          const plan = planPages(doc.width, doc.height, pageCols, pageRows);
          const multiPage = plan.totalPages > 1;
          let pageIndex: number | undefined;
          if (query.page !== undefined && query.page !== '') {
            const parsed = Number.parseInt(query.page, 10);
            if (!Number.isInteger(parsed) || parsed < 1 || parsed > plan.totalPages) {
              set.status = 400;
              return { error: `page must be between 1 and ${plan.totalPages}.` };
            }
            pageIndex = parsed;
          }
          const pageDigits = Math.max(2, String(plan.totalPages).length);
          const padPage = (n: number) => String(n).padStart(pageDigits, '0');

          // Multi-page export without an explicit page → ZIP archive of every page image.
          if (multiPage && pageIndex === undefined) {
            const entries = plan.pages.map((p) => {
              const pageOpts: RenderOptions = {
                ...opts,
                slice: { rowStart: p.rowStart, rowEnd: p.rowEnd, colStart: p.colStart, colEnd: p.colEnd },
                pageLabel: pageLabelOf(p),
              };
              const data =
                format === 'svg'
                  ? new TextEncoder().encode(renderChartSVG(doc, pageOpts))
                  : renderChartPNG(doc, pageOpts);
              return { name: `${base}-page-${padPage(p.page)}.${format}`, data };
            });
            const zip = createZip(entries);
            return new Response(Buffer.from(zip), {
              headers: {
                'content-type': 'application/zip',
                'content-disposition': `attachment; filename="${base}-pages.zip"`,
                'cache-control': 'no-cache',
              },
            });
          }

          let fileSuffix = '';
          if (multiPage) {
            const p = plan.pages[(pageIndex ?? 1) - 1]!;
            opts.slice = { rowStart: p.rowStart, rowEnd: p.rowEnd, colStart: p.colStart, colEnd: p.colEnd };
            opts.pageLabel = pageLabelOf(p);
            fileSuffix = `-page-${padPage(p.page)}`;
          }

          if (format === 'svg') {
            const headers: Record<string, string> = { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}${fileSuffix}.svg"`;
            return new Response(renderChartSVG(doc, opts), { headers });
          }
          const png = renderChartPNG(doc, opts);
          const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'no-cache' };
          if (download) headers['content-disposition'] = `attachment; filename="${base}${fileSuffix}.png"`;
          return new Response(Buffer.from(png), { headers });
        } catch (err) {
          if (err instanceof charts.NotFoundError || err instanceof ChartError) return handleError(set, err);
          throw err;
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String({ description: '"png" (default) or "svg"' })),
          cellSize: t.Optional(t.String({ description: '8–80 px per cell (default 28)' })),
          grid: t.Optional(t.String({ description: '1/0 — draw grid lines' })),
          symbols: t.Optional(t.String({ description: '1/0 — draw color symbols inside cells (default: craft dependent)' })),
          numbers: t.Optional(t.String({ description: '1/0 — draw row/column numbers' })),
          legend: t.Optional(t.String({ description: '1/0 — draw color legend below the chart' })),
          title: t.Optional(t.String({ description: '1/0 — draw the chart title' })),
          borderOpacity: t.Optional(t.String({ description: '0–1 — opacity/darkness of the outer chart border (default 0.55)' })),
          borderWidth: t.Optional(t.String({ description: '0–8 — width of the outer chart border (default 1.5)' })),
          gridOpacity: t.Optional(t.String({ description: '0–2 — multiplier for grid line darkness (default 1, 0 hides lines)' })),
          pageCols: t.Optional(t.String({ description: 'Columns per printed page when splitting the chart (default: full width)' })),
          pageRows: t.Optional(t.String({ description: 'Rows per printed page when splitting the chart (default: full height)' })),
          page: t.Optional(t.String({ description: '1-based page to render when splitting; omit to receive a ZIP of all pages' })),
          download: t.Optional(t.String({ description: '1 — send as an attachment' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Render the chart as PNG or SVG (preview / printable chart / download)',
          description:
            'Customize grid/border darkness and thickness, toggle numbers/symbols/legend/title, and split large charts into printable pages with `pageCols`/`pageRows`. ' +
            'If the split produces more than one page and `page` is omitted, the response is a ZIP archive of every page image. ' +
            'Pass `page=N` to fetch one page image directly (useful for previews).',
        },
      },
    )
    .get(
      '/api/charts/:id/instructions',
      ({ params, query, set }) => {
        try {
          const record = charts.getChart(db, params.id);
          const ins = generateInstructions(docOf(record));
          const format = (query.format ?? 'markdown').toLowerCase();
          if (format === 'json') return ins;
          if (format === 'text' || format === 'txt') {
            return new Response(instructionsToText(ins), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
          }
          return new Response(instructionsToMarkdown(ins), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ format: t.Optional(t.String({ description: 'markdown (default), text or json' })) }),
        detail: { tags: ['Charts'], summary: 'Generate row-by-row written instructions and a color legend' },
      },
    )
    .get(
      '/api/charts/:id/ascii',
      ({ params, query, set }) => {
        try {
          const record = charts.getChart(db, params.id);
          const text = chartToAscii(docOf(record), { numbers: parseBool(query.numbers, true), legend: parseBool(query.legend, true) });
          return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ numbers: t.Optional(t.String()), legend: t.Optional(t.String()) }),
        detail: { tags: ['Charts'], summary: 'Token-friendly ASCII map of the chart (legend + grid)' },
      },
    )

    /* ---------------------------- Projects -------------------------- */
    .get('/api/projects', () => ({ projects: projects.listProjects(db) }), {
      detail: { tags: ['Projects'], summary: 'List multi-part projects (newest first)' },
    })
    .post(
      '/api/projects',
      ({ body, set }) => {
        try {
          set.status = 201;
          return projects.createProject(db, body as unknown as projects.CreateProjectRequest);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          title: t.Optional(t.String({ description: 'Project title (default "Untitled project")' })),
          craft: t.Optional(t.String({ description: 'Default craft for inline parts (pixel, cross-stitch, fuse-beads, diamond-painting)' })),
          sourceWidth: t.Optional(t.Number({ description: 'Optional source image width in pixels (shared coordinate space)' })),
          sourceHeight: t.Optional(t.Number({ description: 'Optional source image height in pixels (shared coordinate space)' })),
          gauge: t.Optional(
            t.Any({
              description:
                'Optional project-wide swatch/gauge { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? } inherited by parts without their own gauge.',
            }),
          ),
          note: t.Optional(t.String()),
          parts: t.Array(t.Any(), {
            description:
              'Parts (at least one). Each part: { label?, placement?: {x,y,width,height}, chartId } to attach an existing chart, ' +
              'or inline chart data: { label?, placement?, chart?: { craft?, title?, width?, height?, palette?, cells?, rows?, symbolRows?, mapping? }, note? } ' +
              '(inline chart fields may also be supplied directly on the part).',
          }),
        }),
        detail: {
          tags: ['Projects'],
          summary: 'Create a multi-part project (parts keep their own grids, palettes & versions)',
          description: [
            'A project groups charts ("parts") that belong to one piece — e.g. a cap body (50×56) and a cuff (80×28) with different stitch gauges.',
            'Each part is a normal chart row (own grid, palette, cells, versions and REST/MCP tools) plus a placement box `{x,y,width,height}` in shared project/source pixels.',
            'Parts can be created inline (same fields as POST /api/charts) or attached by `chartId`. Attaching a chart that already belongs to another project is rejected.',
            'All parts and the project are created atomically in one transaction. Edit parts individually via `/api/charts/{partId}/ops`, or together via `POST /api/projects/{id}/ops` and render the composite with `GET /api/projects/{id}/render`.',
          ].join('\n'),
        },
      },
    )
    .get(
      '/api/projects/:id',
      ({ params, set }) => {
        try {
          return projects.getProject(db, params.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Projects'], summary: 'Get a project with all parts (placement + full charts + totals)' } },
    )
    .patch(
      '/api/projects/:id',
      ({ params, body, set }) => {
        try {
          const patch: { title?: string; gauge?: unknown } = {};
          if (body.title !== undefined) patch.title = body.title;
          if (Object.prototype.hasOwnProperty.call(body, 'gauge')) patch.gauge = body.gauge;
          return projects.patchProject(db, params.id, patch);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          title: t.Optional(t.String()),
          gauge: t.Optional(t.Any({ description: 'Project-wide swatch/gauge object, or null to clear. Omit to leave unchanged.' })),
        }),
        detail: { tags: ['Projects'], summary: 'Rename a project and/or set its swatch gauge' },
      },
    )
    .delete(
      '/api/projects/:id',
      ({ params, query, set }) => {
        try {
          return projects.deleteProject(db, params.id, { keepCharts: parseBool(query.keepCharts, false) });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ keepCharts: t.Optional(t.String({ description: '1 — detach and keep part charts instead of deleting them' })) }),
        detail: { tags: ['Projects'], summary: 'Delete a project (by default also deletes its part charts; keepCharts=1 keeps them)' },
      },
    )
    .post(
      '/api/projects/:id/parts',
      ({ params, body, set }) => {
        try {
          return projects.addProjectPart(db, params.id, body as unknown as projects.ProjectPartInput);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Any(),
        detail: {
          tags: ['Projects'],
          summary: 'Add a part to a project (attach chartId or inline chart data + placement)',
          description:
            'Body is one part: `{ label?, placement?: {x,y,width,height}, chartId }` or inline chart fields (`craft`, `title`, `width`, `height`, `palette`, `cells`, `rows`, `mapping`). ' +
            'Placement defaults to 10 px per cell, stacked below existing parts.',
        },
      },
    )
    .patch(
      '/api/projects/:id/parts/:chartId',
      ({ params, body, set }) => {
        try {
          return projects.patchProjectPart(db, params.id, params.chartId, { label: body.label, placement: body.placement });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), chartId: t.String() }),
        body: t.Object({
          label: t.Optional(t.String({ description: 'Part label, e.g. "Cap" or "Cuff"' })),
          placement: t.Optional(
            t.Object({
              x: t.Optional(t.Number()),
              y: t.Optional(t.Number()),
              width: t.Optional(t.Number()),
              height: t.Optional(t.Number()),
            }),
          ),
        }),
        detail: { tags: ['Projects'], summary: 'Update a part label and/or placement box' },
      },
    )
    .delete(
      '/api/projects/:id/parts/:chartId',
      ({ params, query, set }) => {
        try {
          return projects.removeProjectPart(db, params.id, params.chartId, { deleteChart: parseBool(query.deleteChart, false) });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), chartId: t.String() }),
        query: t.Object({ deleteChart: t.Optional(t.String({ description: '1 — also delete the detached chart' })) }),
        detail: { tags: ['Projects'], summary: 'Remove a part from a project (detaches the chart by default; deleteChart=1 deletes it)' },
      },
    )
    .post(
      '/api/projects/:id/ops',
      ({ params, body, set }) => {
        try {
          return projects.applyProjectOps(db, params.id, body.ops as unknown[], body.note);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          ops: t.Array(t.Any(), {
            description:
              'Chart ops each with a `part` selector (chart id or label): e.g. {"part":"Cap","type":"set","cells":[[1,1,"dark"]]}. ' +
              'When the project has one part the selector may be omitted. All ops are validated and applied atomically.',
          }),
          note: t.Optional(t.String({ description: 'Optional version note for every affected part' })),
        }),
        detail: {
          tags: ['Projects'],
          summary: 'Edit one or more parts atomically in a single batch (composite editing)',
          description: [
            'Each op is a regular chart op plus a `part` field naming the part (chart id or label, e.g. `"Cap"` / `"Cuff"`).',
            'Example: `{ "ops": [ { "part": "Cap", "type": "set", "cells": [[1, 25, "dark"]] }, { "part": "Cuff", "type": "replaceColor", "from": "cream", "to": "yellow" } ] }`.',
            'Every affected part gets a new version snapshot (in one SQLite transaction) and the project version increments. If any op fails, nothing changes.',
          ].join('\n'),
        },
      },
    )
    .get(
      '/api/projects/:id/render',
      ({ params, query, set }) => {
        try {
          const { doc } = projects.getProjectDoc(db, params.id);
          const format = (query.format ?? 'png').toLowerCase();
          if (format !== 'png' && format !== 'svg') {
            set.status = 400;
            return { error: 'format must be "png" or "svg".' };
          }
          const width = query.width !== undefined && query.width !== '' ? parseOptionalInt(query.width, 16, 8000) : undefined;
          let background = '#ffffff';
          if (query.background !== undefined && query.background !== '') background = normalizeHex(query.background);
          const opts = {
            width,
            background,
            showGrid: parseBool(query.grid, false),
            showPartLabels: parseBool(query.labels, false),
          };
          const download = parseBool(query.download, false);
          const base = slugify(doc.title);
          if (format === 'svg') {
            const headers: Record<string, string> = { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}-composite.svg"`;
            return new Response(renderProjectSVG(doc, opts), { headers });
          }
          const png = renderProjectPNG(doc, opts);
          const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'no-cache' };
          if (download) headers['content-disposition'] = `attachment; filename="${base}-composite.png"`;
          return new Response(Buffer.from(png), { headers });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String({ description: '"png" (default) or "svg"' })),
          width: t.Optional(t.String({ description: 'Output width in px (16–8000, default: project bounds capped at 1400)' })),
          grid: t.Optional(t.String({ description: '1/0 — draw faint cell lines per part' })),
          labels: t.Optional(t.String({ description: '1/0 — draw part labels' })),
          background: t.Optional(t.String({ description: 'Background hex colour (default #ffffff)' })),
          download: t.Optional(t.String({ description: '1 — send as an attachment' })),
        }),
        detail: {
          tags: ['Projects'],
          summary: 'Render the composite project (all parts at true physical scale) as PNG or SVG',
          description:
            'Renders every part at its placement box using its own grid, so a 50-column cap above an 80-column cuff stays square and aligned like the source mockup. Each part is still rendered separately via `/api/charts/{partId}/render` for printable pattern sheets.',
        },
      },
    )
    .get(
      '/api/projects/:id/instructions',
      ({ params, query, set }) => {
        try {
          const data = projects.getProjectInstructions(db, params.id);
          const format = (query.format ?? 'markdown').toLowerCase();
          if (format === 'json') return data;
          if (format === 'text' || format === 'txt') {
            return new Response(projects.projectInstructionsToText(data), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
          }
          return new Response(projects.projectInstructionsToMarkdown(data), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ format: t.Optional(t.String({ description: 'markdown (default), text or json' })) }),
        detail: { tags: ['Projects'], summary: 'Written instructions for every part with project totals' },
      },
    )

    /* ---------------------------- History --------------------------- */
    .get(
      '/api/charts/:id/versions',
      ({ params, set }) => {
        try {
          return { versions: charts.listVersions(db, params.id) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['History'], summary: 'List version snapshots (newest first)' } },
    )
    .post(
      '/api/charts/:id/restore/:version',
      ({ params, set }) => {
        try {
          const version = Number.parseInt(params.version, 10);
          if (!Number.isInteger(version)) {
            set.status = 400;
            return { error: 'version must be an integer.' };
          }
          return charts.restoreVersion(db, params.id, version);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), version: t.String() }),
        detail: { tags: ['History'], summary: 'Restore a previous version (creates a new version on top)' },
      },
    );

  // Serve the built web editor when available (single-port production mode).
  if (serveWeb && existsSync(join(webDist, 'index.html'))) {
    const indexFile = join(webDist, 'index.html');
    const html = () =>
      new Response(Bun.file(indexFile), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
    app.get('/', () => html());
    app.get('/garment-fit', () => html());
    app.get('/beanie-design', () => html());
    app.get('/charts/:id', () => html());
    app.get('/projects/:id', () => html());
    app.get('/favicon.svg', () => new Response(Bun.file(join(webDist, 'favicon.svg'))));
    app.get('/assets/*', ({ params, set }) => {
      const rel = String((params as Record<string, string>)['*'] ?? '');
      const assetsRoot = join(webDist, 'assets');
      const file = resolve(assetsRoot, rel);
      if (!file.startsWith(assetsRoot + sep) || !existsSync(file)) {
        set.status = 404;
        return 'Not found';
      }
      return new Response(Bun.file(file));
    });
  }

  return { app, db, sqlite, webDist };
}

export type Api = ReturnType<typeof createApi>;
