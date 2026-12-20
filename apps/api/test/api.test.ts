import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApi, type Api } from '../src/app.ts';

let api: Api;

async function call(method: string, path: string, body?: unknown) {
  const res = await api.app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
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

beforeAll(() => {
  api = createApi({ dbPath: ':memory:', serveWeb: false });
});
afterAll(() => {
  api.sqlite.close();
});

describe('meta', () => {
  test('health & crafts', async () => {
    const health = await call('GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.json.ok).toBe(true);
    const crafts = await call('GET', '/api/crafts');
    expect(crafts.json.crafts.map((c: any) => c.id)).toEqual(['pixel', 'cross-stitch', 'fuse-beads', 'diamond-painting']);
  });
});

describe('charts lifecycle', () => {
  let id = '';

  test('create chart', async () => {
    const res = await call('POST', '/api/charts', { title: 'API Test', craft: 'pixel', width: 8, height: 8 });
    expect(res.status).toBe(201);
    expect(res.json.id).toBeTruthy();
    expect(res.json.cells).toHaveLength(8);
    expect(res.json.version).toBe(1);
    id = res.json.id;
    const list = await call('GET', '/api/charts');
    expect(list.json.charts.some((c: any) => c.id === id)).toBe(true);
  });

  test('bad create requests are rejected', async () => {
    expect((await call('POST', '/api/charts', { craft: 'knitting' })).status).toBe(400);
    expect((await call('POST', '/api/charts', { craft: 'pixel', width: 3.5 })).status).toBe(422);
    expect((await call('POST', '/api/charts', { craft: 'pixel', width: 500 })).status).toBe(422);
    expect((await call('POST', '/api/charts', '{oops' as never)).status).toBe(422);
  });

  test('apply ops, render, instructions', async () => {
    const ops = await call('POST', `/api/charts/${id}/ops`, {
      note: 'draw',
      ops: [
        { type: 'rect', row1: 2, col1: 2, row2: 4, col2: 4, color: 'blue' },
        { type: 'set', cells: [[3, 3, 'yellow']] },
      ],
    });
    expect(ops.status).toBe(200);
    expect(ops.json.chart.version).toBe(2);
    expect(ops.json.chart.cells[1][1]).toBe(4);
    expect(ops.json.chart.cells[2][2]).toBe(2);

    const bad = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'set', cells: [[99, 1, 'red']] }] });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toContain('outside');

    const chart = await call('GET', `/api/charts/${id}`);
    expect(chart.json.version).toBe(2); // failed batch did not change anything

    const png = await api.app.handle(new Request(`http://localhost/api/charts/${id}/render?cellSize=16`));
    expect(png.status).toBe(200);
    expect(png.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await png.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const svg = await api.app.handle(new Request(`http://localhost/api/charts/${id}/render?format=svg`));
    expect(await svg.text()).toContain('<svg');

    const ins = await call('GET', `/api/charts/${id}/instructions?format=json`);
    expect(ins.json.totalStitches).toBe(9);
    expect(ins.json.rows[1].text).toBe('1 empty, 3 Blue (B), 4 empty');

    const ascii = await call('GET', `/api/charts/${id}/ascii`);
    expect(ascii.text).toContain('BBB');
  });

  test('title update & versions restore', async () => {
    const patched = await call('PATCH', `/api/charts/${id}`, { title: 'Renamed' });
    expect(patched.json.title).toBe('Renamed');

    const v2 = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'fill', row: 8, col: 8, color: 'red' }] });
    expect(v2.json.chart.version).toBe(3);

    const versions = await call('GET', `/api/charts/${id}/versions`);
    expect(versions.json.versions[0].version).toBe(3);

    const restored = await call('POST', `/api/charts/${id}/restore/2`);
    expect(restored.json.version).toBe(4);
    expect(restored.json.cells[7][7]).toBe(-1);
    expect(restored.json.title).toBe('Renamed');
  });

  test('state replace validates dimensions', async () => {
    const chart = await call('GET', `/api/charts/${id}`);
    const cells = chart.json.cells.map((row: number[]) => row.slice());
    cells[0][0] = 1;
    const replaced = await call('PUT', `/api/charts/${id}/state`, { cells, note: 'Undo' });
    expect(replaced.status).toBe(200);
    expect(replaced.json.cells[0][0]).toBe(1);
    const bad = await call('PUT', `/api/charts/${id}/state`, { cells: [[1, 2]] });
    expect(bad.status).toBe(400);
  });

  test('region ops over HTTP: copy, mirror, rotate, delete', async () => {
    const created = await call('POST', '/api/charts', { title: 'Region test', craft: 'pixel', width: 6, height: 6 });
    expect(created.status).toBe(201);
    const id2 = created.json.id;
    const res = await call('POST', `/api/charts/${id2}/ops`, {
      note: 'region playground',
      ops: [
        { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue'], [2, 1, 'green']] },
        { type: 'moveRegion', row1: 1, col1: 1, row2: 2, col2: 2, dRow: 3, dCol: 3, copy: true },
        { type: 'flipRegion', row1: 4, col1: 4, row2: 5, col2: 5, axis: 'horizontal' },
        { type: 'rotateRegion', row1: 4, col1: 4, row2: 5, col2: 5, direction: 'cw' },
        { type: 'clear', row1: 1, col1: 1, row2: 2, col2: 2 },
      ],
    });
    expect(res.status).toBe(200);
    const cells = res.json.chart.cells;
    expect(cells[0][0]).toBe(-1); // source cleared
    expect(cells[3][4]).toBe(4); // blue → (4,5)
    expect(cells[4][3]).toBe(3); // green → (5,4)
    expect(cells[4][4]).toBe(0); // red → (5,5)
    const bad = await call('POST', `/api/charts/${id2}/ops`, { ops: [{ type: 'flipRegion', row1: 1, col1: 1, row2: 2, col2: 2, axis: 'sideways' }] });
    expect(bad.status).toBe(400);
  });

  test('resize ops, swapColors and state replace with new dimensions (undo path)', async () => {
    const created = await call('POST', '/api/charts', { title: 'Resize test', craft: 'pixel', width: 5, height: 4 });
    const id3 = created.json.id;
    const before = created.json;
    const resized = await call('POST', `/api/charts/${id3}/ops`, {
      ops: [
        { type: 'set', cells: [[1, 1, 'red']] },
        { type: 'resize', width: 7, height: 6, offsetRow: 2, offsetCol: 2 },
      ],
    });
    expect(resized.json.chart.width).toBe(7);
    expect(resized.json.chart.height).toBe(6);
    expect(resized.json.chart.cells[2][2]).toBe(0);
    expect(resized.json.chart.cells[0][0]).toBe(-1);

    // undo via state replace (this is what the editor's ⌘Z sends after a resize)
    const undone = await call('PUT', `/api/charts/${id3}/state`, {
      width: before.width,
      height: before.height,
      cells: before.cells,
      palette: before.palette,
      note: 'Undo',
    });
    expect(undone.status).toBe(200);
    expect(undone.json.width).toBe(5);
    expect(undone.json.height).toBe(4);
    expect(undone.json.cells).toHaveLength(4);

    const swapped = await call('POST', `/api/charts/${id3}/ops`, {
      ops: [
        { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue']] },
        { type: 'swapColors', a: 'red', b: 'blue' },
      ],
    });
    expect(swapped.json.chart.cells[0][0]).toBe(4);
    expect(swapped.json.chart.cells[0][1]).toBe(0);

    const bad = await call('PUT', `/api/charts/${id3}/state`, { width: 2, height: 2, cells: [[0]] });
    expect(bad.status).toBe(400);
  });

  test('not found & delete', async () => {
    expect((await call('GET', '/api/charts/does-not-exist')).status).toBe(404);
    expect((await call('POST', '/api/charts/does-not-exist/ops', { ops: [] })).status).toBe(404);
    const del = await call('DELETE', `/api/charts/${id}`);
    expect(del.json.ok).toBe(true);
    expect((await call('GET', `/api/charts/${id}`)).status).toBe(404);
  });
});
