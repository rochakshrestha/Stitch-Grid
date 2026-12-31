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
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  return app.handle(new Request(`http://localhost:3000${path}`, { ...init, headers }));
}

const PALETTE = [
  { id: 'a', name: 'A', hex: '#111111', symbol: 'A' },
  { id: 'b', name: 'B', hex: '#22aa22', symbol: 'B' },
  { id: 'c', name: 'C', hex: '#cc3333', symbol: 'C' },
  { id: 'd', name: 'D', hex: '#3355cc', symbol: 'D' },
];

async function createChart(rows: string[], title = 'Repeat API') {
  const res = await req('/api/charts', {
    method: 'POST',
    body: JSON.stringify({ title, craft: 'pixel', palette: PALETTE, rows }),
  });
  expect(res.status).toBe(201);
  return (await res.json()) as {
    id: string;
    version: number;
    width: number;
    height: number;
    cells: number[][];
    layers: Array<{ id: string; name: string; cells: number[][] }>;
    activeLayerId: string;
  };
}

describe('repeat detection & split API', () => {
  test('GET /repeats detects the active layer repeat and POST /repeats/split creates one layer per copy', async () => {
    const chart = await createChart(['ABABAB', 'CDCDCD']);

    const detected = await req(`/api/charts/${chart.id}/repeats`);
    expect(detected.status).toBe(200);
    const body = (await detected.json()) as any;
    expect(body.layerId).toBe('base');
    expect(body.splittable).toBe(true);
    expect(body.match).toMatchObject({
      motifRows: 2,
      motifCols: 2,
      repeatRows: 1,
      repeatCols: 3,
      hasTransforms: false,
      hasClipped: false,
      directions: ['horizontal'],
    });
    expect(body.match.copies).toHaveLength(3);
    expect(typeof body.match.signature).toBe('string');

    const missingVersion = await req(`/api/charts/${chart.id}/repeats/split`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    expect(missingVersion.status).toBe(428);

    const stale = await req(`/api/charts/${chart.id}/repeats/split`, {
      method: 'POST',
      headers: { 'If-Match': '"99"' },
      body: JSON.stringify({}),
    });
    expect(stale.status).toBe(409);

    const split = await req(`/api/charts/${chart.id}/repeats/split`, {
      method: 'POST',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({ note: 'Split motif' }),
    });
    expect(split.status).toBe(200);
    expect(split.headers.get('etag')).toBe('"2"');
    const result = (await split.json()) as any;
    expect(result.chart.version).toBe(2);
    expect(result.copyLayers).toHaveLength(3);
    expect(result.copyLayers[0]).toMatchObject({ copyIndex: 1, layerId: 'base', name: 'Copy 1', reused: true });
    expect(result.chart.layers).toHaveLength(3);
    expect(result.chart.layers.map((l: any) => l.name)).toEqual(['Copy 1', 'Copy 2', 'Copy 3']);
    expect(result.chart.cells).toEqual(chart.cells);
    for (const layer of result.chart.layers) {
      expect(layer.cells.flat().filter((v: number) => v >= 0)).toHaveLength(4);
    }

    const after = await req(`/api/charts/${chart.id}/repeats`);
    const afterBody = (await after.json()) as any;
    expect(afterBody.match).toBeNull();
  });

  test('detection defaults to the active layer and accepts an explicit layerId', async () => {
    const chart = await createChart(['ABABAB', 'CDCDCD']);
    const ops = await req(`/api/charts/${chart.id}/ops`, {
      method: 'POST',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({
        ops: [
          { type: 'layerAdd', id: 'top', name: 'Top' },
          { type: 'rect', row1: 1, col1: 1, row2: 2, col2: 6, color: 'c' },
        ],
      }),
    });
    expect(ops.status).toBe(200);

    const active = (await (await req(`/api/charts/${chart.id}/repeats`)).json()) as any;
    expect(active.layerId).toBe('top');
    expect(active.match).toBeNull();

    const base = (await (await req(`/api/charts/${chart.id}/repeats?layerId=base`)).json()) as any;
    expect(base.layerId).toBe('base');
    expect(base.match).not.toBeNull();
    expect(base.match.repeatCols).toBe(3);
  });

  test('reports mirrored/rotated and clipped copies, and splits rotated copies accurately', async () => {
    // 2x2 [[a,b],[c,d]] + clockwise-rotated copy [[c,a],[d,b]].
    const chart = await createChart(['ABCA', 'CDDB'], 'Rotated repeat');
    const detected = (await (await req(`/api/charts/${chart.id}/repeats`)).json()) as any;
    expect(detected.match).not.toBeNull();
    expect(detected.match.hasTransforms).toBe(true);
    expect(detected.match.copies[1].transform).toBe('rotate-90');
    expect(detected.splittable).toBe(true);

    const split = await req(`/api/charts/${chart.id}/repeats/split`, {
      method: 'POST',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({}),
    });
    expect(split.status).toBe(200);
    const result = (await split.json()) as any;
    expect(result.chart.layers).toHaveLength(2);
    expect(result.chart.layers[1].name).toContain('rotated 90°');
    expect(result.chart.cells).toEqual(chart.cells);

    // Clipped copy: one full 2x2 motif + half (one column) of the next.
    const clipped = await createChart(['ABA', 'CDC'], 'Clipped repeat');
    const clippedDetected = (await (await req(`/api/charts/${clipped.id}/repeats`)).json()) as any;
    expect(clippedDetected.match.hasClipped).toBe(true);
    expect(clippedDetected.match.copies[1]).toMatchObject({ clipped: true, cols: 1, col1: 3, col2: 3 });
    const clippedSplit = await req(`/api/charts/${clipped.id}/repeats/split`, {
      method: 'POST',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({}),
    });
    expect(clippedSplit.status).toBe(200);
    const clippedResult = (await clippedSplit.json()) as any;
    expect(clippedResult.chart.cells).toEqual(clipped.cells);
    expect(clippedResult.chart.layers[1].cells.flat().filter((v: number) => v >= 0)).toHaveLength(2);
  });

  test('split rejects charts with no repeat and respects layer locks', async () => {
    const plain = await createChart(['AB..C', '.D.A.', 'C..BD'], 'No repeat');
    const none = (await (await req(`/api/charts/${plain.id}/repeats`)).json()) as any;
    expect(none.match).toBeNull();
    expect(none.splittable).toBe(false);

    const noRepeatSplit = await req(`/api/charts/${plain.id}/repeats/split`, {
      method: 'POST',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({}),
    });
    expect(noRepeatSplit.status).toBe(400);

    const repeat = await createChart(['ABABAB', 'CDCDCD'], 'Locked repeat');
    const lock = await req(`/api/charts/${repeat.id}/ops`, {
      method: 'POST',
      headers: { 'If-Match': '"1"' },
      body: JSON.stringify({ ops: [{ type: 'layerUpdate', id: 'base', locked: true }] }),
    });
    expect(lock.status).toBe(200);
    const locked = (await (await req(`/api/charts/${repeat.id}/repeats`)).json()) as any;
    expect(locked.match).not.toBeNull();
    expect(locked.splittable).toBe(false);
    expect(locked.splitReason).toContain('locked');
    const lockedSplit = await req(`/api/charts/${repeat.id}/repeats/split`, {
      method: 'POST',
      headers: { 'If-Match': '"2"' },
      body: JSON.stringify({ layerId: 'base' }),
    });
    expect(lockedSplit.status).toBe(400);
  });
});
