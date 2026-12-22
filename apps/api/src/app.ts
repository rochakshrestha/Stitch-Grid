import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface ApiOptions {
  /** Ignored in in-memory mode; kept for API compatibility. */
  dbPath?: string;
  /** Serve the built web app from apps/web/dist when present (default true). */
  serveWeb?: boolean;
  /** Seed demo charts on startup when empty (default true). */
  seed?: boolean;
}

function qstr(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return undefined;
}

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

function renderOptionsFromQuery(query: Record<string, unknown>): RenderOptions {
  const symbolsRaw = qstr(query.symbols);
  return {
    cellSize: parseCellSize(qstr(query.cellSize)),
    showGrid: parseBool(qstr(query.grid), true),
    showSymbols: symbolsRaw === undefined ? undefined : parseBool(symbolsRaw, true),
    showNumbers: parseBool(qstr(query.numbers), true),
    showLegend: parseBool(qstr(query.legend), true),
    showTitle: parseBool(qstr(query.title), false),
  };
}

function handleError(res: Response, err: unknown) {
  if (err instanceof charts.NotFoundError) {
    return res.status(404).json({ error: err.message });
  }
  if (err instanceof ChartError) {
    return res.status(400).json({ error: err.message });
  }
  console.error('[stitchgrid-api] unhandled error', err);
  return res.status(500).json({ error: 'Internal server error' });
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

const OPENAPI_SPEC = {
  openapi: '3.0.3',
  info: {
    title: 'StitchGrid API',
    version: '0.1.0',
    description:
      'REST API for grid-based craft charts: pixel art, cross-stitch, fuse beads and diamond painting. ' +
      'Rows and columns are 1-based. Every mutating call creates an automatic version snapshot you can list and restore.',
  },
  paths: {
    '/api/health': { get: { tags: ['Meta'], summary: 'Health check', responses: { '200': { description: 'OK' } } } },
    '/api/crafts': { get: { tags: ['Meta'], summary: 'List supported crafts and default palettes', responses: { '200': { description: 'OK' } } } },
    '/api/charts': {
      get: { tags: ['Charts'], summary: 'List charts (newest first)', responses: { '200': { description: 'OK' } } },
      post: { tags: ['Charts'], summary: 'Create a blank chart', responses: { '201': { description: 'Created' } } },
    },
    '/api/charts/{id}': {
      get: { tags: ['Charts'], summary: 'Get a chart', responses: { '200': { description: 'OK' }, '404': { description: 'Not found' } } },
      patch: { tags: ['Charts'], summary: 'Update chart title', responses: { '200': { description: 'OK' } } },
      delete: { tags: ['Charts'], summary: 'Delete a chart', responses: { '200': { description: 'OK' } } },
    },
    '/api/charts/{id}/ops': { post: { tags: ['Charts'], summary: 'Apply a batch of drawing / palette operations', responses: { '200': { description: 'OK' } } } },
    '/api/charts/{id}/state': { put: { tags: ['Charts'], summary: 'Replace the whole grid state', responses: { '200': { description: 'OK' } } } },
    '/api/charts/{id}/render': { get: { tags: ['Charts'], summary: 'Render the chart as PNG or SVG', responses: { '200': { description: 'Image' } } } },
    '/api/charts/{id}/instructions': { get: { tags: ['Charts'], summary: 'Generate row-by-row written instructions', responses: { '200': { description: 'OK' } } } },
    '/api/charts/{id}/ascii': { get: { tags: ['Charts'], summary: 'Token-friendly ASCII map of the chart', responses: { '200': { description: 'Text' } } } },
    '/api/charts/{id}/versions': { get: { tags: ['History'], summary: 'List version snapshots', responses: { '200': { description: 'OK' } } } },
    '/api/charts/{id}/restore/{version}': { post: { tags: ['History'], summary: 'Restore a previous version', responses: { '200': { description: 'OK' } } } },
  },
};

const DOCS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>StitchGrid API Reference</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 2.5rem auto; padding: 0 1.25rem; background: #f3ecdd; color: #1d2b2f; line-height: 1.55; }
    h1 { font-size: 2rem; margin-bottom: .25rem; }
    p.lead { color: #5d7075; margin-top: 0; }
    .ep { background: #fffcf5; border: 1px solid #e4dac6; border-radius: 12px; padding: .75rem 1rem; margin: .6rem 0; display: flex; gap: .75rem; align-items: baseline; }
    .m { font-family: ui-monospace, monospace; font-size: .75rem; font-weight: 700; padding: .15rem .45rem; border-radius: 6px; min-width: 58px; text-align: center; }
    .GET { background: #dcefe9; color: #185853; }
    .POST { background: #fbe6dc; color: #c24c2b; }
    .PUT { background: #fdf1cf; color: #7a5a00; }
    .PATCH { background: #fdf1cf; color: #7a5a00; }
    .DELETE { background: #f9d8d8; color: #8c1d1d; }
    code { font-family: ui-monospace, monospace; font-size: .9rem; }
    a { color: #22736c; font-weight: 600; }
  </style>
</head>
<body>
  <h1>StitchGrid API</h1>
  <p class="lead">REST API for pixel art, cross-stitch, fuse beads and diamond painting charts. <a href="/">← Back to studio</a> · <a href="/docs/json">OpenAPI JSON</a></p>
  ${Object.entries(OPENAPI_SPEC.paths)
    .flatMap(([path, methods]) =>
      Object.entries(methods).map(
        ([method, info]) =>
          `<div class="ep"><span class="m ${method.toUpperCase()}">${method.toUpperCase()}</span><code>${path}</code><span>${(info as { summary: string }).summary}</span></div>`,
      ),
    )
    .join('\n  ')}
</body>
</html>`;

export function createApi(opts: ApiOptions = {}) {
  const serveWeb = opts.serveWeb !== false;
  const { db } = createDb(opts.dbPath);
  if (opts.seed !== false) {
    charts.seedDefaultCharts(db);
  }
  const webDist = resolve(__dirname, '../../web/dist');

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  // Malformed JSON error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'status' in err && (err as { status?: number }).status === 400) {
      return res.status(400).json({ error: 'Request body could not be parsed as JSON.' });
    }
    return next(err);
  });

  /* ----------------------------- Docs ----------------------------- */
  app.get('/docs/json', (_req, res) => {
    res.json(OPENAPI_SPEC);
  });
  app.get('/docs', (_req, res) => {
    res.type('html').send(DOCS_HTML);
  });

  /* ----------------------------- Meta ----------------------------- */
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, name: 'stitchgrid-api', version: '0.1.0', time: new Date().toISOString() });
  });
  app.get('/api/crafts', (_req, res) => {
    res.json({ crafts: CRAFT_LIST });
  });

  /* ---------------------------- Charts ---------------------------- */
  app.get('/api/charts', (_req, res) => {
    res.json({ charts: charts.listCharts(db) });
  });

  app.post('/api/charts', (req, res) => {
    try {
      const body = req.body ?? {};
      if (typeof body.craft !== 'string' || !body.craft) {
        return res.status(422).json({ error: 'Request validation failed: craft is required.' });
      }
      const record = charts.createChart(db, {
        title: typeof body.title === 'string' ? body.title : undefined,
        craft: body.craft,
        width: body.width,
        height: body.height,
        palette: body.palette as PaletteInputColor[] | undefined,
      });
      return res.status(201).json(record);
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.get('/api/charts/:id', (req, res) => {
    try {
      return res.json(charts.getChart(db, req.params.id));
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.patch('/api/charts/:id', (req, res) => {
    try {
      const body = req.body ?? {};
      return res.json(charts.patchChart(db, req.params.id, { title: body.title }));
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.delete('/api/charts/:id', (req, res) => {
    try {
      return res.json(charts.deleteChart(db, req.params.id));
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.post('/api/charts/:id/ops', (req, res) => {
    try {
      const body = req.body ?? {};
      if (!Array.isArray(body.ops)) {
        return res.status(422).json({ error: 'Request validation failed: ops must be an array.' });
      }
      return res.json(charts.applyChartOps(db, req.params.id, body.ops as ChartOp[], body.note));
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.put('/api/charts/:id/state', (req, res) => {
    try {
      const body = req.body ?? {};
      if (!Array.isArray(body.cells)) {
        return res.status(422).json({ error: 'Request validation failed: cells must be a 2D array.' });
      }
      return res.json(
        charts.replaceChartState(db, req.params.id, {
          width: body.width,
          height: body.height,
          cells: body.cells,
          palette: body.palette as PaletteInputColor[] | undefined,
          note: body.note,
        }),
      );
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.get('/api/charts/:id/render', (req, res) => {
    try {
      const record = charts.getChart(db, req.params.id);
      const doc = docOf(record);
      const format = (qstr(req.query.format) ?? 'png').toLowerCase();
      const renderOpts = renderOptionsFromQuery(req.query as Record<string, unknown>);
      const download = parseBool(qstr(req.query.download), false);
      const base = slugify(doc.title);
      if (format === 'svg') {
        res.setHeader('content-type', 'image/svg+xml; charset=utf-8');
        res.setHeader('cache-control', 'no-cache');
        if (download) res.setHeader('content-disposition', `attachment; filename="${base}.svg"`);
        return res.send(renderChartSVG(doc, renderOpts));
      }
      if (format !== 'png') {
        return res.status(400).json({ error: 'format must be "png" or "svg".' });
      }
      const png = renderChartPNG(doc, renderOpts);
      res.setHeader('content-type', 'image/png');
      res.setHeader('cache-control', 'no-cache');
      if (download) res.setHeader('content-disposition', `attachment; filename="${base}.png"`);
      return res.send(Buffer.from(png));
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.get('/api/charts/:id/instructions', (req, res) => {
    try {
      const record = charts.getChart(db, req.params.id);
      const ins = generateInstructions(docOf(record));
      const format = (qstr(req.query.format) ?? 'markdown').toLowerCase();
      if (format === 'json') return res.json(ins);
      if (format === 'text' || format === 'txt') {
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        return res.send(instructionsToText(ins));
      }
      res.setHeader('content-type', 'text/markdown; charset=utf-8');
      return res.send(instructionsToMarkdown(ins));
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.get('/api/charts/:id/ascii', (req, res) => {
    try {
      const record = charts.getChart(db, req.params.id);
      const text = chartToAscii(docOf(record), {
        numbers: parseBool(qstr(req.query.numbers), true),
        legend: parseBool(qstr(req.query.legend), true),
      });
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      return res.send(text);
    } catch (err) {
      return handleError(res, err);
    }
  });

  /* ---------------------------- History --------------------------- */
  app.get('/api/charts/:id/versions', (req, res) => {
    try {
      return res.json({ versions: charts.listVersions(db, req.params.id) });
    } catch (err) {
      return handleError(res, err);
    }
  });

  app.post('/api/charts/:id/restore/:version', (req, res) => {
    try {
      const version = Number.parseInt(req.params.version, 10);
      if (!Number.isInteger(version)) {
        return res.status(400).json({ error: 'version must be an integer.' });
      }
      return res.json(charts.restoreVersion(db, req.params.id, version));
    } catch (err) {
      return handleError(res, err);
    }
  });

  // Unknown API route 404
  app.all('/api/{*splat}', (_req, res) => {
    res.status(404).json({ error: 'Route not found. See /docs for the API reference.' });
  });

  // Serve the built web editor when available (single-port production mode).
  if (serveWeb && existsSync(join(webDist, 'index.html'))) {
    app.use(express.static(webDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(join(webDist, 'index.html'));
    });
  }

  return { app, db, webDist };
}

export type Api = ReturnType<typeof createApi>;
