import { afterAll, describe, expect, test } from 'bun:test';
import { createApi } from '../src/app.ts';

const { app, sqlite } = createApi({
  dbPath: ':memory:',
  authEnabled: false,
  serveWeb: false,
});

afterAll(() => {
  sqlite.close();
});

async function req(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (!headers.has('x-requested-with')) headers.set('x-requested-with', 'StitchGrid');
  if (init.body && !headers.has('content-type')) {
    headers.set('content-type', 'application/json');
  }
  return app.handle(new Request(`http://localhost:3000${path}`, { ...init, headers }));
}

describe('Option 1: garment schema, validation, and llms.txt', () => {
  test('GET /api/garments/schema returns schema, examples, and sizePresets', async () => {
    const res = await req('/api/garments/schema');
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.schemaVersion).toBe(1);
    expect(body.schema).toBeDefined();
    expect(body.examples).toBeDefined();
    expect(body.sizePresets).toBeDefined();
  });

  test('garment CRUD supports ETag, strict validation 400, and If-Match 409', async () => {
    const badRes = await req('/api/garments?strict=1', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Bad Garment',
        state: { garment: 'cape', baseYarnHex: 'invalid', motifs: [{}] },
      }),
    });
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { error: string; field?: string; allowed?: unknown; errors?: unknown[] };
    expect(badBody.field).toBe('garment');
    expect(Array.isArray(badBody.allowed)).toBe(true);
    expect(Array.isArray(badBody.errors)).toBe(true);

    const createRes = await req('/api/garments?strict=1', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Studio Beanie',
        garment: 'beanie',
      }),
    });
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get('etag')).toBe('"1"');
    const created = (await createRes.json()) as { id: string; version: number };
    expect(created.version).toBe(1);

    const okUpdate = await req(`/api/garments/${created.id}`, {
      method: 'PATCH',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({ title: 'Updated Beanie' }),
    });
    expect(okUpdate.status).toBe(200);
    expect(okUpdate.headers.get('etag')).toBe('"2"');

    const conflict = await req(`/api/garments/${created.id}`, {
      method: 'PATCH',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({ title: 'Stale Write' }),
    });
    expect(conflict.status).toBe(409);
  });

  test('GET /llms.txt documents new schema, fit, preview, concurrency, and MCP tools', async () => {
    const res = await req('/llms.txt');
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('/api/garments/schema');
    expect(text).toContain('/api/garment-studio/fit');
    expect(text).toContain('/api/preview/render');
    expect(text).toContain('If-Match');
    expect(text).toContain('fit_chart_to_garment');
  });
});

describe('Option 2: concurrency, actor labels, coalesce, dry-run, diff, compact reads, preview', () => {
  test('optimistic concurrency, actor/source labels, coalesce, dry-run, diff, and compact formats', async () => {
    const createRes = await req('/api/charts', {
      method: 'POST',
      headers: { 'X-Actor': 'Alice', 'X-Source': 'mcp' },
      body: JSON.stringify({
        title: 'Concurrency Chart',
        craft: 'pixel',
        width: 6,
        height: 4,
        palette: [
          { id: 'bg', name: 'White', hex: '#ffffff', symbol: '.' },
          { id: 'ink', name: 'Ink', hex: '#111111', symbol: '#' },
        ],
        rows: ['......', '.####.', '.####.', '......'],
      }),
    });
    expect(createRes.status).toBe(201);
    expect(createRes.headers.get('etag')).toBe('"1"');
    const chart = (await createRes.json()) as { id: string; version: number };

    // Dry-run does not increment version
    const dryRes = await req(`/api/charts/${chart.id}/ops?dryRun=1`, {
      method: 'POST',
      body: JSON.stringify({
        ops: [{ type: 'set', cells: [[1, 1, 'ink']] }],
      }),
    });
    expect(dryRes.status).toBe(200);
    const dryBody = (await dryRes.json()) as { dryRun: boolean; changedCellsCount: number; affectedBbox: { row1: number; col1: number } };
    expect(dryBody.dryRun).toBe(true);
    expect(dryBody.changedCellsCount).toBe(1);
    expect(dryBody.affectedBbox).toMatchObject({ row1: 1, col1: 1 });

    // First real op batch -> version 2
    const op1 = await req(`/api/charts/${chart.id}/ops`, {
      method: 'POST',
      headers: { 'If-Match': '"1"', 'X-Actor': 'AgentBot', 'X-Source': 'mcp' },
      body: JSON.stringify({
        note: 'Agent pass',
        coalesce: true,
        ops: [{ type: 'set', cells: [[1, 1, 'ink']] }],
      }),
    });
    expect(op1.status).toBe(200);
    expect(op1.headers.get('etag')).toBe('"2"');

    // Second coalesced op batch with same actor, source, note keeps version count stable
    const op2 = await req(`/api/charts/${chart.id}/ops`, {
      method: 'POST',
      headers: { 'If-Match': '"2"', 'X-Actor': 'AgentBot', 'X-Source': 'mcp' },
      body: JSON.stringify({
        note: 'Agent pass',
        coalesce: true,
        ops: [{ type: 'set', cells: [[1, 2, 'ink']] }],
      }),
    });
    expect(op2.status).toBe(200);

    const versionsRes = await req(`/api/charts/${chart.id}/versions`);
    expect(versionsRes.status).toBe(200);
    const versionsBody = (await versionsRes.json()) as {
      versions: Array<{ version: number; actor: string | null; source: string | null; note: string | null }>;
    };
    expect(versionsBody.versions.length).toBe(2);
    expect(versionsBody.versions[0]?.actor).toBe('AgentBot');
    expect(versionsBody.versions[0]?.source).toBe('mcp');

    // Stale expectedVersion returns 409 with diff
    const conflictRes = await req(`/api/charts/${chart.id}/ops`, {
      method: 'POST',
      body: JSON.stringify({
        expectedVersion: 1,
        ops: [{ type: 'set', cells: [[4, 6, 'ink']] }],
      }),
    });
    expect(conflictRes.status).toBe(409);
    const conflictBody = (await conflictRes.json()) as { code: string; diff: { changedCellsCount: number } };
    expect(conflictBody.code).toBe('VERSION_CONFLICT');
    expect(conflictBody.diff.changedCellsCount).toBeGreaterThanOrEqual(1);

    // Version diff endpoint
    const diffRes = await req(`/api/charts/${chart.id}/versions/2/diff`);
    expect(diffRes.status).toBe(200);
    const diffBody = (await diffRes.json()) as {
      fromVersion: number;
      toVersion: number;
      diff: { changedCellsCount: number; summary: string };
    };
    expect(diffBody.fromVersion).toBe(1);
    expect(diffBody.toVersion).toBe(2);
    expect(diffBody.diff.changedCellsCount).toBe(2);

    // Compact reads and field projection
    const rowsRes = await req(`/api/charts/${chart.id}?format=rows&fields=id,title,version,rows`);
    expect(rowsRes.status).toBe(200);
    const rowsBody = (await rowsRes.json()) as Record<string, unknown>;
    expect(Object.keys(rowsBody).sort()).toEqual(['id', 'rows', 'title', 'version']);
    expect(Array.isArray(rowsBody.rows)).toBe(true);

    const rleRes = await req(`/api/charts/${chart.id}?format=rle`);
    expect(rleRes.status).toBe(200);
    const rleBody = (await rleRes.json()) as { rleRows: string[] };
    expect(rleBody.rleRows.length).toBe(4);

    const asciiRes = await req(`/api/charts/${chart.id}?format=ascii`);
    expect(asciiRes.status).toBe(200);
    expect(await asciiRes.text()).toContain('#');
  });

  test('POST /api/preview/render returns png, svg, ascii, and json without creating charts', async () => {
    const beforeList = (await (await req('/api/charts')).json()) as { charts: unknown[] };

    const payload = {
      craft: 'pixel',
      title: 'Ephemeral',
      palette: [{ id: 'r', name: 'Red', hex: '#cc0000', symbol: 'R' }],
      rows: ['RR.', '.RR'],
      ops: [{ type: 'set', cells: [[1, 3, 'r']] }],
    };

    const pngRes = await req('/api/preview/render', { method: 'POST', body: JSON.stringify({ ...payload, format: 'png' }) });
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get('content-type')).toContain('image/png');

    const svgRes = await req('/api/preview/render', { method: 'POST', body: JSON.stringify({ ...payload, format: 'svg' }) });
    expect(svgRes.status).toBe(200);
    expect(await svgRes.text()).toContain('<svg');

    const asciiRes = await req('/api/preview/render', { method: 'POST', body: JSON.stringify({ ...payload, format: 'ascii' }) });
    expect(asciiRes.status).toBe(200);
    expect(await asciiRes.text()).toContain('R');

    const jsonRes = await req('/api/preview/render', {
      method: 'POST',
      body: JSON.stringify({ ...payload, format: 'json', includeMetrics: true }),
    });
    expect(jsonRes.status).toBe(200);
    const jsonBody = (await jsonRes.json()) as { stats: { totalStitches: number }; rows: string[]; rleRows: string[] };
    expect(jsonBody.stats.totalStitches).toBe(5);
    expect(jsonBody.rows[0]).toBe('RRR');

    const afterList = (await (await req('/api/charts')).json()) as { charts: unknown[] };
    expect(afterList.charts.length).toBe(beforeList.charts.length);
  });
});

describe('Option 3: deterministic garment fit and render/instructions/export/offline endpoints', () => {
  test('fit endpoint is reproducible and resolves sourceChartId, and garment endpoints return all formats', async () => {
    const motifRes = await req('/api/charts', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Snowflake',
        craft: 'knitting',
        width: 5,
        height: 5,
        palette: [
          { id: 'w', name: 'White', hex: '#ffffff', symbol: '.' },
          { id: 'n', name: 'Navy', hex: '#1e3a5f', symbol: 'N' },
        ],
        rows: ['..N..', '.NNN.', 'NNNNN', '.NNN.', '..N..'],
      }),
    });
    const motif = (await motifRes.json()) as { id: string };

    const fitBody = {
      title: 'Winter Beanie',
      garment: 'beanie',
      size: 'adult-m',
      seed: 'det-123',
      includePreview: true,
      previewView: 'mockup',
      motifs: [{ sourceChartId: motif.id, preferredZone: 'band' }],
    };

    const fit1 = await req('/api/garment-studio/fit', { method: 'POST', body: JSON.stringify(fitBody) });
    const fit2 = await req('/api/garment-studio/fit', { method: 'POST', body: JSON.stringify(fitBody) });
    expect(fit1.status).toBe(200);
    expect(fit2.status).toBe(200);
    const f1 = (await fit1.json()) as { layout: unknown; previewSvg: string; slots: unknown[] };
    const f2 = (await fit2.json()) as { layout: unknown };
    expect(f1.layout).toEqual(f2.layout);
    expect(f1.previewSvg).toContain('<svg');
    expect(f1.slots.length).toBe(1);

    const savedRes = await req('/api/garments?strict=1', {
      method: 'POST',
      body: JSON.stringify({ title: 'Winter Beanie', state: f1.layout }),
    });
    expect(savedRes.status).toBe(201);
    const saved = (await savedRes.json()) as { id: string };

    for (const view of ['mockup', 'schematic', 'flat']) {
      const svgRes = await req(`/api/garments/${saved.id}/render?format=svg&view=${view}`);
      expect(svgRes.status).toBe(200);
      expect(svgRes.headers.get('content-type')).toContain('image/svg+xml');
    }

    const pngRes = await req(`/api/garments/${saved.id}/render?format=png&view=mockup`);
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get('content-type')).toContain('image/png');

    const insMd = await req(`/api/garments/${saved.id}/instructions?format=markdown`);
    expect(insMd.status).toBe(200);
    expect(await insMd.text()).toContain('# Winter Beanie');

    const insTxt = await req(`/api/garments/${saved.id}/instructions?format=text`);
    expect(insTxt.status).toBe(200);

    const insJson = await req(`/api/garments/${saved.id}/instructions?format=json`);
    expect(insJson.status).toBe(200);
    expect(((await insJson.json()) as { assemblyOrder: unknown[] }).assemblyOrder.length).toBeGreaterThan(0);

    const expJson = await req(`/api/garments/${saved.id}/export?format=json`);
    expect(expJson.status).toBe(200);
    expect(((await expJson.json()) as { yarnList: unknown[] }).yarnList.length).toBeGreaterThanOrEqual(2);

    const expCsv = await req(`/api/garments/${saved.id}/export?format=csv`);
    expect(expCsv.status).toBe(200);
    expect(await expCsv.text()).toContain('Section,Name,Hex,Stitches');

    const offline = await req(`/api/garments/${saved.id}/offline`);
    expect(offline.status).toBe(200);
    const html = await offline.text();
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Flat stitch chart');
  });
});
