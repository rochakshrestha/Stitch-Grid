import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import { swagger } from '@elysiajs/swagger';
import { existsSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import {
  CRAFT_LIST,
  ChartError,
  chartToAscii,
  generateInstructions,
  instructionsToMarkdown,
  instructionsToText,
  slugify,
  type ChartDoc,
  type ChartOp,
  type PaletteInputColor,
} from '@stitchgrid/core';
import { renderChartPNG, renderChartSVG, type RenderOptions } from '@stitchgrid/core/render';
import { createDb } from './db/client.ts';
import * as charts from './charts.ts';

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

function renderOptionsFromQuery(query: Record<string, string | undefined>): RenderOptions {
  return {
    cellSize: parseCellSize(query.cellSize),
    showGrid: parseBool(query.grid, true),
    showSymbols: query.symbols === undefined ? undefined : parseBool(query.symbols, true),
    showNumbers: parseBool(query.numbers, true),
    showLegend: parseBool(query.legend, true),
    showTitle: parseBool(query.title, false),
  };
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
        exclude: ['/', '/favicon.svg', /^\/charts\//, /^\/assets\//],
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
          width: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Columns (default depends on craft)' })),
          height: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Rows (default depends on craft)' })),
          palette: t.Optional(paletteInput),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Create a blank chart',
          description:
            'Creates a chart with a craft-appropriate (or custom) palette. Auto-generates a shareable id. ' +
            'Example: `{"title":"Little Fox","craft":"pixel","width":24,"height":24}`.',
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
          return charts.patchChart(db, params.id, { title: body.title });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({ title: t.Optional(t.String()) }),
        detail: { tags: ['Charts'], summary: 'Update chart metadata (title)' },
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
          return charts.replaceChartState(db, params.id, {
            width: body.width,
            height: body.height,
            cells: body.cells,
            palette: body.palette as PaletteInputColor[] | undefined,
            note: body.note,
          });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          width: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Optional new width (defaults to current width)' })),
          height: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Optional new height (defaults to current height)' })),
          cells: t.Array(t.Array(t.Integer()), { description: 'rows x cols matrix of palette indices (-1 = empty)' }),
          palette: paletteInput,
          note: t.Optional(t.String()),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Replace the whole grid state (used by undo/redo, resize undo and bulk import)',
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
          const opts = renderOptionsFromQuery(query);
          const download = parseBool(query.download, false);
          const base = slugify(doc.title);
          if (format === 'svg') {
            const headers: Record<string, string> = { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}.svg"`;
            return new Response(renderChartSVG(doc, opts), { headers });
          }
          if (format !== 'png') {
            set.status = 400;
            return { error: 'format must be "png" or "svg".' };
          }
          const png = renderChartPNG(doc, opts);
          const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'no-cache' };
          if (download) headers['content-disposition'] = `attachment; filename="${base}.png"`;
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
          download: t.Optional(t.String({ description: '1 — send as an attachment' })),
        }),
        detail: { tags: ['Charts'], summary: 'Render the chart as PNG or SVG (preview / printable chart / download)' },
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
    app.get('/charts/:id', () => html());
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
