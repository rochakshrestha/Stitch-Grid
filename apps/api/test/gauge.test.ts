import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import sharp from 'sharp';
import { createApi, type Api } from '../src/app.ts';
import { autoVersionHeader, cookieForNewUser } from './auth-helper.ts';

let api: Api;
let authCookie = '';

async function call(method: string, path: string, body?: unknown) {
  const headers: Record<string, string> = { cookie: authCookie, 'x-requested-with': 'StitchGrid' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const auto = await autoVersionHeader(api, method, path, headers, body);
  if (auto) headers['if-match'] = auto;
  const res = await api.app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, headers: res.headers, text, json };
}

const MERINO = { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30, yarn: 'Merino 4-ply' };
const PALETTE = [
  { id: 'red', name: 'Red', hex: '#d23c32', symbol: 'R' },
  { id: 'blue', name: 'Blue', hex: '#2850aa', symbol: 'B' },
];

beforeAll(async () => {
  api = createApi({ dbPath: ':memory:', serveWeb: false });
  authCookie = await cookieForNewUser(api);
});
afterAll(() => {
  api.sqlite.close();
});

describe('gauge API', () => {
  test('chart gauge create, patch, clear and state-replace preservation', async () => {
    const created = await call('POST', '/api/charts', { title: 'Gauge chart', craft: 'pixel', width: 50, height: 56, gauge: MERINO });
    expect(created.status).toBe(201);
    expect(created.json.gauge).toEqual(MERINO);
    const id = created.json.id;

    const ins = await call('GET', `/api/charts/${id}/instructions?format=json`);
    expect(ins.json.gauge).toEqual(MERINO);
    expect(ins.json.finishedSize.widthCm).toBeCloseTo((50 * 10) / 21, 2);
    expect(ins.json.finishedSize.heightCm).toBeCloseTo((56 * 10) / 30, 2);
    const md = await call('GET', `/api/charts/${id}/instructions?format=markdown`);
    expect(md.text).toContain('**Finished size:** 23.81 × 18.66 cm');
    expect(md.text).toContain('Merino 4-ply');

    // Summary list includes gauge + finishedSize.
    const list = await call('GET', '/api/charts');
    const summary = list.json.charts.find((c: any) => c.id === id);
    expect(summary.gauge).toEqual(MERINO);
    expect(summary.finishedSize.widthCm).toBeCloseTo((50 * 10) / 21, 2);

    // Patching only the title keeps the gauge.
    const renamed = await call('PATCH', `/api/charts/${id}`, { title: 'Renamed gauge chart' });
    expect(renamed.status).toBe(200);
    expect(renamed.json.gauge).toEqual(MERINO);

    // Replacing the grid state without `gauge` keeps it too.
    const replaced = await call('PUT', `/api/charts/${id}/state`, {
      width: 50,
      height: 56,
      palette: PALETTE,
      cells: Array.from({ length: 56 }, () => Array(50).fill(-1)),
    });
    expect(replaced.status).toBe(200);
    expect(replaced.json.gauge).toEqual(MERINO);

    // Explicit null clears it, then a new gauge can be set.
    const cleared = await call('PATCH', `/api/charts/${id}`, { gauge: null });
    expect(cleared.status).toBe(200);
    expect(cleared.json.gauge).toBeNull();
    const clearedIns = await call('GET', `/api/charts/${id}/instructions?format=json`);
    expect(clearedIns.json.gauge).toBeNull();
    expect(clearedIns.json.finishedSize).toBeNull();

    const reset = await call('PATCH', `/api/charts/${id}`, { gauge: { stitches: 25, rows: 30 } });
    expect(reset.status).toBe(200);
    expect(reset.json.gauge).toEqual({ swatchWidthCm: 10, swatchHeightCm: 10, stitches: 25, rows: 30 });

    // State replace can set a gauge alongside new cells.
    const withGauge = await call('PUT', `/api/charts/${id}/state`, {
      width: 10,
      height: 10,
      palette: PALETTE,
      cells: Array.from({ length: 10 }, () => Array(10).fill(-1)),
      gauge: MERINO,
    });
    expect(withGauge.status).toBe(200);
    expect(withGauge.json.gauge).toEqual(MERINO);

    // Invalid gauges are rejected.
    const bad = await call('POST', '/api/charts', { title: 'Bad', craft: 'pixel', gauge: { stitches: 0, rows: 30 } });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toContain('gauge.stitches');
    const badPatch = await call('PATCH', `/api/charts/${id}`, { gauge: { stitches: 21, rows: -1 } });
    expect(badPatch.status).toBe(400);
  });

  test('project gauge applies to parts, survives rename and can be cleared or overridden', async () => {
    const created = await call('POST', '/api/projects', {
      title: 'Mitten project',
      craft: 'pixel',
      gauge: MERINO,
      parts: [
        {
          label: 'Body',
          palette: PALETTE,
          rows: ['RRRR', 'RBBR', 'RBBR', 'RRRR'],
          placement: { x: 0, y: 0, width: 40, height: 40 },
        },
        {
          label: 'Thumb',
          palette: PALETTE,
          rows: ['BB', 'RR'],
          gauge: { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 20, rows: 40 },
          placement: { x: 0, y: 45, width: 20, height: 20 },
        },
      ],
    });
    expect(created.status).toBe(201);
    expect(created.json.gauge).toEqual(MERINO);
    const [body, thumb] = created.json.parts;
    expect(body.gauge).toEqual(MERINO);
    expect(body.finishedSize.widthCm).toBeCloseTo((4 * 10) / 21, 2);
    expect(body.finishedSize.heightCm).toBeCloseTo((4 * 10) / 30, 2);
    // Thumb overrides with its own chart-level swatch.
    expect(thumb.gauge.stitches).toBe(20);
    expect(thumb.finishedSize.widthCm).toBeCloseTo((2 * 10) / 20, 2);
    expect(thumb.finishedSize.heightCm).toBeCloseTo((2 * 10) / 40, 2);
    expect(thumb.chart.gauge.stitches).toBe(20);

    const id = created.json.id;
    const list = await call('GET', '/api/projects');
    const summary = list.json.projects.find((p: any) => p.id === id);
    expect(summary.gauge).toEqual(MERINO);
    expect(summary.parts.find((p: any) => p.label === 'Body').finishedSize.widthCm).toBeCloseTo((4 * 10) / 21, 2);

    // Rename keeps the project gauge.
    const renamed = await call('PATCH', `/api/projects/${id}`, { title: 'Renamed mittens' });
    expect(renamed.status).toBe(200);
    expect(renamed.json.gauge).toEqual(MERINO);
    expect(renamed.json.parts[0].gauge).toEqual(MERINO);

    // Project instructions include swatch/finished sizes per part.
    const md = await call('GET', `/api/projects/${id}/instructions?format=markdown`);
    expect(md.text).toContain('**Swatch gauge:**');
    expect(md.text).toContain('Merino 4-ply');
    expect(md.text).toContain('Finished size:');

    // Changing the project gauge updates inherited parts without touching the overridden thumb.
    const nextGauge = { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 20, rows: 20 };
    const updated = await call('PATCH', `/api/projects/${id}`, { gauge: nextGauge });
    expect(updated.status).toBe(200);
    expect(updated.json.gauge).toEqual(nextGauge);
    expect(updated.json.parts[0].gauge).toEqual(nextGauge);
    expect(updated.json.parts[0].finishedSize.widthCm).toBeCloseTo(2, 3);
    expect(updated.json.parts[1].gauge.stitches).toBe(20);
    expect(updated.json.parts[1].gauge.rows).toBe(40);

    // Clearing the project gauge removes inherited finished sizes.
    const cleared = await call('PATCH', `/api/projects/${id}`, { gauge: null });
    expect(cleared.status).toBe(200);
    expect(cleared.json.gauge).toBeNull();
    expect(cleared.json.parts[0].gauge).toBeNull();
    expect(cleared.json.parts[0].finishedSize).toBeNull();

    const bad = await call('POST', '/api/projects', {
      title: 'Bad project',
      craft: 'pixel',
      gauge: { stitches: 10, rows: 0 },
      parts: [{ label: 'A', palette: PALETTE, rows: ['R'] }],
    });
    expect(bad.status).toBe(400);
  });

  test('image import preview and one-shot chart creation accept gauge', async () => {
    const w = 40;
    const h = 40;
    const data = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const red = Math.floor(x / 10) % 2 === Math.floor(y / 10) % 2;
        data[i] = red ? 210 : 40;
        data[i + 1] = red ? 60 : 80;
        data[i + 2] = red ? 50 : 170;
        data[i + 3] = 255;
      }
    }
    const png = await sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
    const image = `data:image/png;base64,${png.toString('base64')}`;

    const preview = await call('POST', '/api/import/image', {
      image,
      maxColors: 4,
      gauge: MERINO,
      includePreview: false,
    });
    expect(preview.status).toBe(200);
    expect(preview.json.gauge).toEqual(MERINO);
    expect(preview.json.finishedSize.widthCm).toBeCloseTo((preview.json.width * 10) / 21, 2);

    const created = await call('POST', '/api/charts/import', {
      title: 'Imported with swatch',
      craft: 'pixel',
      image,
      maxColors: 4,
      gauge: MERINO,
    });
    expect(created.status).toBe(201);
    expect(created.json.gauge).toEqual(MERINO);
    const state = await call('GET', `/api/charts/${created.json.id}/instructions?format=json`);
    expect(state.json.gauge).toEqual(MERINO);
    expect(state.json.finishedSize).not.toBeNull();
  });
});
