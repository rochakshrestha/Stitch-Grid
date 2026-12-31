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

beforeAll(async () => {
  api = createApi({ dbPath: ':memory:', serveWeb: false });
  authCookie = await cookieForNewUser(api);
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
    expect(crafts.json.crafts.map((c: any) => c.id)).toEqual(['pixel', 'cross-stitch', 'fuse-beads', 'diamond-painting', 'knitting', 'crochet']);

    const guide = await call('GET', '/llms.txt');
    expect(guide.status).toBe(200);
    expect(guide.headers.get('content-type')).toContain('text/markdown');
    expect(guide.text).toContain('http://localhost/llms.txt');
    expect(guide.text).toContain('/api/charts/{id}/ops');
    expect(guide.text).toContain('STITCHGRID_API_URL');
    expect(guide.text).toContain('/api/import/image');
    expect(guide.text).toContain('/api/charts/import');
    expect(guide.text).toContain('import_image');
    expect(guide.text).toContain('import_grid');

    const alias = await call('GET', '/agent.md');
    expect(alias.status).toBe(200);
    expect(alias.text).toBe(guide.text);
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
    expect((await call('POST', '/api/charts', { craft: 'macrame' })).status).toBe(400);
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

    const png = await api.app.handle(new Request(`http://localhost/api/charts/${id}/render?cellSize=16`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }));
    expect(png.status).toBe(200);
    expect(png.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await png.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    const svg = await api.app.handle(new Request(`http://localhost/api/charts/${id}/render?format=svg`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }));
    expect(await svg.text()).toContain('<svg');

    const ins = await call('GET', `/api/charts/${id}/instructions?format=json`);
    expect(ins.json.totalStitches).toBe(9);
    // Internal row 2 is printed row 7 on an 8-row chart (row 1 is the bottom).
    expect(ins.json.rows[6].text).toBe('1 empty, 3 Blue (B), 4 empty');

    const ascii = await call('GET', `/api/charts/${id}/ascii`);
    expect(ascii.text).toContain('BBB');

    // Self-contained offline HTML export (attachment by default, inline without download)
    const offline = await call('GET', `/api/charts/${id}/offline?download=1`);
    expect(offline.status).toBe(200);
    expect(offline.headers.get('content-type')).toContain('text/html');
    expect(offline.headers.get('content-disposition')).toContain('api-test-offline.html');
    expect(offline.text).toContain('<!doctype html>');
    expect(offline.text).not.toContain('fetch(');
    expect(offline.text).not.toContain('https://');
    const payloadMatch = /<script type="application\/json" id="stitchgrid-data">([\s\S]*?)<\/script>/.exec(offline.text)!;
    const offlinePayload = JSON.parse(payloadMatch[1]!);
    expect(offlinePayload.chart.id).toBe(id);
    expect(offlinePayload.instructions.totalStitches).toBe(9);
    expect(offlinePayload.chart.cells[1][1]).toBe(4);
    const offlineInline = await call('GET', `/api/charts/${id}/offline`);
    expect(offlineInline.status).toBe(200);
    expect(offlineInline.headers.get('content-disposition')).toBeNull();

    // Export customization: border/grid options + page splitting
    const styled = await call('GET', `/api/charts/${id}/render?format=svg&borderOpacity=1&borderWidth=4&gridOpacity=0`);
    expect(styled.status).toBe(200);
    expect(styled.text).toContain('stroke-opacity="1" stroke-width="4"');
    expect(styled.text).not.toContain('<line');

    const coloredGrid = await call('GET', `/api/charts/${id}/render?format=svg&gridColor=%23e11d48&gridContrast=1&legend=0`);
    expect(coloredGrid.status).toBe(200);
    expect(coloredGrid.text).toContain('stroke="#e11d48"');
    expect(coloredGrid.text).toContain('stroke="#ffffff"');

    const pageOneRes = await api.app.handle(
      new Request(`http://localhost/api/charts/${id}/render?format=svg&pageCols=4&pageRows=4&page=1`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }),
    );
    expect(pageOneRes.status).toBe(200);
    expect(pageOneRes.headers.get('content-type')).toContain('image/svg+xml');
    const pageOne = await pageOneRes.text();
    // Top-left page covers internal rows/cols 1-4, which print as rows/cols 5-8 on an 8x8 chart.
    expect(pageOne).toContain('Page 1 of 4 · Rows 5–8 · Cols 5–8');

    const zipRes = await api.app.handle(
      new Request(`http://localhost/api/charts/${id}/render?format=svg&pageCols=4&pageRows=4`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }),
    );
    expect(zipRes.status).toBe(200);
    expect(zipRes.headers.get('content-type')).toBe('application/zip');
    expect(zipRes.headers.get('content-disposition')).toContain('api-test-pages.zip');
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer());
    expect(Array.from(zipBytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const zipText = new TextDecoder().decode(zipBytes);
    expect(zipText).toContain('api-test-page-01.svg');
    expect(zipText).toContain('api-test-page-04.svg');

    const badPage = await call('GET', `/api/charts/${id}/render?pageCols=4&pageRows=4&page=9`);
    expect(badPage.status).toBe(400);
    expect(badPage.json.error).toContain('page must be between 1 and 4');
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

  test('scaleRegion doubles and halves sections over HTTP', async () => {
    const created = await call('POST', '/api/charts', { title: 'Scale test', craft: 'pixel', width: 5, height: 4 });
    expect(created.status).toBe(201);
    const id = created.json.id;
    const base = await call('POST', `/api/charts/${id}/ops`, {
      ops: [{ type: 'set', cells: [[1, 1, 'red'], [1, 2, 'red'], [2, 1, 'red']] }],
    });
    expect(base.status).toBe(200);
    const doubled = await call('POST', `/api/charts/${id}/ops`, {
      note: 'Double section',
      ops: [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 2, col2: 2, factor: 2 }],
    });
    expect(doubled.status).toBe(200);
    expect(doubled.json.chart.width).toBe(7);
    expect(doubled.json.chart.height).toBe(6);
    expect(doubled.json.chart.cells[0].slice(0, 5)).toEqual([0, 0, 0, 0, -1]);
    const halved = await call('POST', `/api/charts/${id}/ops`, {
      note: 'Halve section',
      ops: [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 4, col2: 4, factor: 0.5 }],
    });
    expect(halved.status).toBe(200);
    // Halving keeps the chart size and clears the leftover cells inside the selection.
    expect(halved.json.chart.width).toBe(7);
    expect(halved.json.chart.height).toBe(6);
    expect(halved.json.chart.cells[0]).toEqual([0, 0, -1, -1, -1, -1, -1]);
    expect(halved.json.chart.cells[1]).toEqual([0, -1, -1, -1, -1, -1, -1]);
    expect(halved.json.chart.cells[2]).toEqual([-1, -1, -1, -1, -1, -1, -1]);
    const originalCells = halved.json.chart.cells;
    const onNewLayer = await call('POST', `/api/charts/${id}/ops`, {
      note: 'Double to new layer',
      ops: [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 2, col2: 2, factor: 2, toNewLayer: true }],
    });
    expect(onNewLayer.status).toBe(200);
    expect(onNewLayer.json.chart.width).toBe(7);
    expect(onNewLayer.json.chart.height).toBe(6);
    expect(onNewLayer.json.chart.layers).toHaveLength(2);
    expect(onNewLayer.json.chart.layers.find((l: { id: string }) => l.id === onNewLayer.json.chart.activeLayerId).name).toBe('Double selection');
    expect(onNewLayer.json.chart.layers[0].cells).toEqual(originalCells);
    const bad = await call('POST', `/api/charts/${id}/ops`, {
      ops: [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 1, col2: 1, factor: 3 }],
    });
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

describe('image & grid import', () => {
  async function makeMockupPng(): Promise<Uint8Array> {
    const width = 80;
    const height = 40;
    const raw = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const cx = Math.floor(x / 10);
        const cy = Math.floor(y / 10);
        let color = [250, 250, 250];
        if (cx >= 1 && cx <= 5 && cy >= 1 && cy <= 3) {
          color = (cx + cy) % 2 === 0 ? [210, 60, 50] : cx === 5 ? [40, 80, 170] : [240, 200, 80];
        }
        raw[i] = color[0]!;
        raw[i + 1] = color[1]!;
        raw[i + 2] = color[2]!;
        raw[i + 3] = 255;
      }
    }
    return new Uint8Array(await sharp(raw, { raw: { width, height, channels: 4 } }).png().toBuffer());
  }

  test('POST /api/charts accepts symbol-grid rows and a cells matrix', async () => {
    const palette = [
      { name: 'Tan', hex: '#d2a679', symbol: 'T' },
      { name: 'Brown', hex: '#5b3a29', symbol: 'D' },
    ];
    const fromRows = await call('POST', '/api/charts', { title: 'Mug rows', craft: 'pixel', palette, rows: ['DD..', 'DTTD', '.TT.'] });
    expect(fromRows.status).toBe(201);
    expect(fromRows.json.width).toBe(4);
    expect(fromRows.json.height).toBe(3);
    expect(fromRows.json.cells).toEqual([
      [1, 1, -1, -1],
      [1, 0, 0, 1],
      [-1, 0, 0, -1],
    ]);
    expect(fromRows.json.palette.map((c: any) => c.symbol)).toEqual(['T', 'D']);

    const fromCells = await call('POST', '/api/charts', { title: 'Mug cells', craft: 'pixel', cells: [[0, -1], [1, 0]] });
    expect(fromCells.status).toBe(201);
    expect(fromCells.json.width).toBe(2);
    expect(fromCells.json.cells).toEqual([[0, -1], [1, 0]]);

    const mapped = await call('POST', '/api/charts', { craft: 'pixel', rows: ['x.'], mapping: { x: 'red' } });
    expect(mapped.status).toBe(201);
    expect(mapped.json.cells).toEqual([[0, -1]]);

    const ragged = await call('POST', '/api/charts', { craft: 'pixel', rows: ['RR', 'R'] });
    expect(ragged.status).toBe(400);
    expect(ragged.json.error).toContain('row 2 has 1 columns');
    const badCell = await call('POST', '/api/charts', { craft: 'pixel', cells: [[0, 99]] });
    expect(badCell.status).toBe(400);
    const both = await call('POST', '/api/charts', { craft: 'pixel', rows: ['R'], cells: [[0]] });
    expect(both.status).toBe(400);
  });

  test('POST /api/charts/import is a one-shot create for grids and images', async () => {
    const grid = await call('POST', '/api/charts/import', {
      title: 'Imported grid',
      craft: 'pixel',
      palette: [{ name: 'Red', hex: '#ff0000', symbol: 'R' }, { name: 'Blue', hex: '#0000ff', symbol: 'B' }],
      rows: ['RR..', 'RRBB', '..BB'],
    });
    expect(grid.status).toBe(201);
    expect(grid.json.version).toBe(1);
    expect(grid.json.width).toBe(4);
    expect(grid.json.height).toBe(3);
    expect(grid.json.cells[2]).toEqual([-1, -1, 1, 1]);
    const gridVersions = await call('GET', `/api/charts/${grid.json.id}/versions`);
    expect(gridVersions.json.versions[0].note).toBe('Imported grid');

    const oneCell = await call('POST', '/api/charts/import', { craft: 'pixel', palette: ['#ff0000', '#0000ff'], cells: [[0, -1], [1, 0]] });
    expect(oneCell.status).toBe(201);
    expect(oneCell.json.cells).toEqual([[0, -1], [1, 0]]);
    expect(oneCell.json.palette[0].hex).toBe('#ff0000');

    const png = await makeMockupPng();
    const fromImage = await call('POST', '/api/charts/import', {
      title: 'Imported image',
      craft: 'pixel',
      image: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
      maxColors: 6,
    });
    expect(fromImage.status).toBe(201);
    expect(fromImage.json.width).toBe(8);
    expect(fromImage.json.height).toBe(4);
    const hexes = fromImage.json.palette.map((c: any) => c.hex);
    expect(hexes).toContain('#d23c32');
    expect(hexes).toContain('#2850aa');
    expect(fromImage.json.cells[0].every((v: number) => v === -1)).toBe(true);
    const imageVersions = await call('GET', `/api/charts/${fromImage.json.id}/versions`);
    expect(imageVersions.json.versions[0].note).toBe('Imported from image');

    // Explicit grid + crop + target palette + keep-background on JSON base64 input.
    const target = await call('POST', '/api/import/image', {
      image: Buffer.from(png).toString('base64'),
      crop: { x: 0, y: 0, width: 60, height: 30 },
      offsetX: 0,
      offsetY: 0,
      cellWidth: 10,
      cellHeight: 10,
      cols: 6,
      rows: 3,
      sample: 'center',
      background: 'none',
      palette: [
        { name: 'Crimson', hex: '#d23c32', symbol: 'C' },
        { name: 'Navy', hex: '#2850aa', symbol: 'N' },
        { name: 'Yellow', hex: '#f0c850', symbol: 'Y' },
      ],
    });
    expect(target.status).toBe(200);
    expect(target.json.width).toBe(6);
    expect(target.json.height).toBe(3);
    expect(target.json.background).toBeNull();
    expect(target.json.stats.filledCells).toBe(18);
    expect(target.json.palette.map((c: any) => c.id)).toEqual(['crimson', 'navy', 'yellow']);
    expect(target.json.symbolRows).toHaveLength(3);

    // width/height aliases + explicit-fit behavior on image import
    const fit = await call('POST', '/api/import/image', {
      image: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
      width: 8,
      height: 4,
      sample: 'majority',
      maxColors: 5,
    });
    expect(fit.status).toBe(200);
    expect(fit.json.width).toBe(8);
    expect(fit.json.height).toBe(4);
    expect(fit.json.grid.cellWidth).toBeCloseTo(10, 1);
    expect(fit.json.stats.filledCells).toBe(15);

    const bad = await call('POST', '/api/charts/import', { title: 'Nope', craft: 'knitting', image: 'abc' });
    expect(bad.status).toBe(400);
  });

  test('SVG import parses Stitch Fiddle Grid layers + Stitch Fiddle-layout SVG export', async () => {
    const svg = `<?xml version="1.0" encoding="utf-8" ?>
      <svg xmlns="http://www.w3.org/2000/svg" width="210" height="120" viewBox="0 0 210 120">
        <title>SVG Sun</title>
        <g id="Grid">
          <rect x="50" y="20" width="50" height="40" fill="#a114f0" stroke="#dddddd"/>
          <rect x="100" y="20" width="50" height="40" fill="#9900ff" stroke="#dddddd"/>
          <rect x="50" y="60" width="50" height="40" fill="#f8e642" stroke="#dddddd"/>
          <rect x="100" y="60" width="50" height="40" fill="none" stroke="#dddddd"/>
        </g>
        <g id="Ruler_numbers"><text x="75" y="15">2</text></g>
      </svg>`;

    const previewForm = new FormData();
    previewForm.set('file', new File([svg], 'sun.svg', { type: 'image/svg+xml' }));
    previewForm.set('includePreview', 'true');
    const previewRes = await api.app.handle(
      new Request('http://localhost/api/import/image', { method: 'POST', headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' }, body: previewForm }),
    );
    expect(previewRes.status).toBe(200);
    const preview: any = await previewRes.json();
    expect(preview.width).toBe(2);
    expect(preview.height).toBe(2);
    expect(preview.palette.map((c: any) => c.hex)).toEqual(['#a114f0', '#f8e642']);
    expect(preview.cells).toEqual([[0, 0], [1, -1]]);
    expect(preview.stats.filledCells).toBe(3);
    expect(preview.background).toBeNull();
    expect(preview.previewPng.startsWith('data:image/png;base64,')).toBe(true);

    const created = await call('POST', '/api/charts/import', {
      craft: 'cross-stitch',
      image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    });
    expect(created.status).toBe(201);
    expect(created.json.title).toBe('SVG Sun');
    expect(created.json.width).toBe(2);
    expect(created.json.height).toBe(2);
    expect(created.json.cells).toEqual([[0, 0], [1, -1]]);

    const sfSvg = await api.app.handle(
      new Request(`http://localhost/api/charts/${created.json.id}/render?format=svg&layout=stitchfiddle&cellSize=32`, {
        headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' },
      }),
    );
    expect(sfSvg.status).toBe(200);
    expect(sfSvg.headers.get('content-type')).toContain('image/svg+xml');
    const sfText = await sfSvg.text();
    expect(sfText).toContain('<g id="Grid">');
    expect(sfText).toContain('fill="none"');
    const roundTripForm = new FormData();
    roundTripForm.set('file', new File([sfText], 'roundtrip.svg', { type: 'image/svg+xml' }));
    const roundTripRes = await api.app.handle(
      new Request('http://localhost/api/import/image', { method: 'POST', headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' }, body: roundTripForm }),
    );
    expect(roundTripRes.status).toBe(200);
    const roundTrip: any = await roundTripRes.json();
    expect(roundTrip.cells).toEqual([[0, 0], [1, -1]]);
    expect(roundTrip.palette.map((c: any) => c.hex)).toEqual(['#a114f0', '#f8e642']);

    const badForm = new FormData();
    badForm.set('file', new File(['<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>'], 'plain.svg', { type: 'image/svg+xml' }));
    const badRes = await api.app.handle(
      new Request('http://localhost/api/import/image', { method: 'POST', headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' }, body: badForm }),
    );
    expect(badRes.status).toBe(400);
    expect((await badRes.json()).error).toContain('Grid');
  });

  test('POST /api/import/image accepts multipart uploads, previews PNG and cancels cleanly', async () => {
    const png = await makeMockupPng();
    const form = new FormData();
    form.set('file', new File([png], 'mockup.png', { type: 'image/png' }));
    form.set('sample', 'majority');
    form.set('maxColors', '6');
    form.set('backgroundTolerance', '40');
    form.set('includePreview', 'true');
    const res = await api.app.handle(new Request('http://localhost/api/import/image', { method: 'POST', headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' }, body: form }));
    expect(res.status).toBe(200);
    const data: any = await res.json();
    expect(data.width).toBe(8);
    expect(data.height).toBe(4);
    expect(data.background).toBe('#fafafa');
    expect(data.palette.map((c: any) => c.hex)).toContain('#d23c32');
    expect(data.stats.filledCells).toBe(15);
    expect(data.symbolRows[0]).toBe('........');
    expect(data.palette[0].symbol).toBe(data.symbolRows[1][1]);
    expect(typeof data.previewPng).toBe('string');
    expect(data.previewPng.startsWith('data:image/png;base64,')).toBe(true);

    const previewBytes = Buffer.from(data.previewPng.split(',')[1], 'base64');
    expect(Array.from(previewBytes.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    // Multipart one-shot chart creation
    const form2 = new FormData();
    form2.set('file', new File([png], 'mockup.png', { type: 'image/png' }));
    form2.set('title', 'Multipart cap');
    form2.set('craft', 'cross-stitch');
    form2.set('maxColors', '6');
    const created = await api.app.handle(new Request('http://localhost/api/charts/import', { method: 'POST', headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' }, body: form2 }));
    expect(created.status).toBe(201);
    const chart: any = await created.json();
    expect(chart.title).toBe('Multipart cap');
    expect(chart.craft).toBe('cross-stitch');
    expect(chart.width).toBe(8);
    expect(chart.height).toBe(4);

    // Missing / undecodable images produce clean 400 errors
    const missing = await call('POST', '/api/import/image', { maxColors: 6 });
    expect(missing.status).toBe(400);
    expect(missing.json.error).toContain('No image found');

    const garbage = await call('POST', '/api/import/image', { image: Buffer.from('not an image').toString('base64') });
    expect(garbage.status).toBe(400);
    expect(garbage.json.error).toContain('Could not decode image');
  });

  test('PUT /api/charts/:id/state accepts symbol-grid rows', async () => {
    const created = await call('POST', '/api/charts', { title: 'State rows', craft: 'pixel', width: 5, height: 5 });
    const id = created.json.id;
    const replaced = await call('PUT', `/api/charts/${id}/state`, {
      palette: [
        { name: 'Black', hex: '#111111', symbol: 'X' },
        { name: 'Cream', hex: '#fff8e7', symbol: 'O' },
      ],
      rows: ['XO', 'OX'],
    });
    expect(replaced.status).toBe(200);
    expect(replaced.json.width).toBe(2);
    expect(replaced.json.height).toBe(2);
    expect(replaced.json.cells).toEqual([[0, 1], [1, 0]]);

    const wrongSize = await call('PUT', `/api/charts/${id}/state`, { rows: ['XO'], width: 3 });
    expect(wrongSize.status).toBe(400);
    const both = await call('PUT', `/api/charts/${id}/state`, { rows: ['XO'], cells: [[0, 1]] });
    expect(both.status).toBe(400);
  });
});

describe('chart layers API', () => {
  test('layer lifecycle ops, visibility, lock, reorder and active-layer targeting', async () => {
    const created = await call('POST', '/api/charts', { title: 'Layers test', craft: 'pixel', width: 4, height: 4 });
    expect(created.status).toBe(201);
    expect(created.json.layers).toHaveLength(1);
    expect(created.json.layers[0]).toMatchObject({ id: 'base', name: 'Base', visible: true, locked: false });
    expect(created.json.activeLayerId).toBe('base');
    const id = created.json.id;

    const res = await call('POST', `/api/charts/${id}/ops`, {
      ops: [
        { type: 'set', cells: [[1, 1, 'red']] },
        { type: 'layerAdd', id: 'detail', name: 'Detail' },
        { type: 'set', cells: [[1, 1, 'blue'], [1, 2, 'blue']] },
      ],
    });
    expect(res.status).toBe(200);
    let chart = res.json.chart;
    expect(chart.layers.map((l: any) => l.id)).toEqual(['base', 'detail']);
    expect(chart.activeLayerId).toBe('detail');
    expect(chart.layers[0].cells[0][0]).toBe(0); // Base still red under Detail
    expect(chart.layers[1].cells[0][0]).toBe(4); // blue on Detail
    expect(chart.cells[0][0]).toBe(4); // top non-empty cell wins
    expect(chart.cells[0][1]).toBe(4);

    const hidden = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'layerUpdate', id: 'detail', visible: false }] });
    expect(hidden.status).toBe(200);
    chart = hidden.json.chart;
    expect(chart.layers[1].visible).toBe(false);
    expect(chart.cells[0][0]).toBe(0); // falls through to Base
    expect(chart.cells[0][1]).toBe(-1);

    const shown = await call('POST', `/api/charts/${id}/ops`, {
      ops: [
        { type: 'layerUpdate', id: 'detail', visible: true, locked: true },
        { type: 'layerRename', id: 'detail', name: 'Accent' },
      ],
    });
    expect(shown.status).toBe(200);
    expect(shown.json.chart.layers[1].name).toBe('Accent');

    const lockedEdit = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'set', cells: [[2, 2, 'green']] }] });
    expect(lockedEdit.status).toBe(400);
    expect(lockedEdit.json.error).toContain('locked');
    const otherLayer = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'set', layerId: 'base', cells: [[2, 2, 'green']] }] });
    expect(otherLayer.status).toBe(200);

    const reordered = await call('POST', `/api/charts/${id}/ops`, {
      ops: [
        { type: 'layerUpdate', id: 'detail', locked: false },
        { type: 'layerReorder', id: 'detail', toIndex: 0 },
      ],
    });
    expect(reordered.status).toBe(200);
    chart = reordered.json.chart;
    expect(chart.layers.map((l: any) => l.id)).toEqual(['detail', 'base']);
    expect(chart.cells[0][0]).toBe(0); // Base now on top
    expect(chart.cells[0][1]).toBe(4); // Detail shows through where Base is empty

    // PATCH activeLayerId persists without creating a version, and ops default to it.
    const patched = await call('PATCH', `/api/charts/${id}`, { activeLayerId: 'base' });
    expect(patched.status).toBe(200);
    expect(patched.json.activeLayerId).toBe('base');
    expect((await call('PATCH', `/api/charts/${id}`, { activeLayerId: 'nope' })).status).toBe(400);
    const onBase = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'set', cells: [[3, 3, 'yellow']] }] });
    expect(onBase.status).toBe(200);
    expect(onBase.json.chart.layers.find((l: any) => l.id === 'base').cells[2][2]).toBe(2);

    const fetched = await call('GET', `/api/charts/${id}`);
    expect(fetched.json.layers).toHaveLength(2);
    expect(fetched.json.activeLayerId).toBe('base');

    const duplicated = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'layerDuplicate', id: 'base', name: 'Base copy' }] });
    expect(duplicated.status).toBe(200);
    expect(duplicated.json.chart.layers).toHaveLength(3);
    expect(duplicated.json.chart.layers[2].name).toBe('Base copy');
    expect(duplicated.json.chart.activeLayerId).toBe(duplicated.json.chart.layers[2].id);

    const removed = await call('POST', `/api/charts/${id}/ops`, { ops: [{ type: 'layerRemove', id: duplicated.json.chart.activeLayerId }] });
    expect(removed.status).toBe(200);
    expect(removed.json.chart.layers).toHaveLength(2);
  });

  test('layer groups persist through ops, state replace and version restore', async () => {
    const created = await call('POST', '/api/charts', { title: 'Layer groups', craft: 'pixel', width: 4, height: 4 });
    expect(created.status).toBe(201);
    const id = created.json.id;
    const grouped = await call('POST', `/api/charts/${id}/ops`, {
      ops: [
        { type: 'set', cells: [[1, 1, 'red']] },
        { type: 'layerAdd', id: 'top', name: 'Top' },
        { type: 'set', cells: [[1, 1, 'blue'], [2, 2, 'blue']] },
        { type: 'layerGroupCreate', id: 'g1', name: 'Detail', layerIds: ['top', 'base'] },
      ],
    });
    expect(grouped.status).toBe(200);
    expect(grouped.json.chart.layerGroups).toEqual([{ id: 'g1', name: 'Detail' }]);
    expect(grouped.json.chart.layers.map((l: any) => l.id)).toEqual(['base', 'top']);
    expect(grouped.json.chart.layers.every((l: any) => l.groupId === 'g1')).toBe(true);

    const renamed = await call('POST', `/api/charts/${id}/ops`, {
      ops: [
        { type: 'layerGroupRename', id: 'g1', name: 'Main' },
        { type: 'layerGroupUnassign', layerIds: ['base'] },
      ],
    });
    expect(renamed.status).toBe(200);
    expect(renamed.json.chart.layerGroups).toEqual([{ id: 'g1', name: 'Main' }]);
    expect(renamed.json.chart.layers.find((l: any) => l.id === 'base').groupId).toBeUndefined();
    expect(renamed.json.chart.layers.find((l: any) => l.id === 'top').groupId).toBe('g1');

    const fetched = await call('GET', `/api/charts/${id}`);
    expect(fetched.json.layerGroups).toEqual([{ id: 'g1', name: 'Main' }]);
    expect(fetched.json.layers.find((l: any) => l.id === 'top').groupId).toBe('g1');

    const layers = [
      { id: 'under', name: 'Under', visible: true, locked: false, groupId: 'g2', cells: [[0, -1], [-1, -1]] },
      { id: 'over', name: 'Over', visible: true, locked: false, groupId: 'g2', cells: [[-1, 4], [-1, -1]] },
    ];
    const replaced = await call('PUT', `/api/charts/${id}/state`, {
      width: 2,
      height: 2,
      layers,
      layerGroups: [{ id: 'g2', name: 'Pair' }],
      activeLayerId: 'over',
      palette: created.json.palette,
      note: 'Grouped state',
    });
    expect(replaced.status).toBe(200);
    expect(replaced.json.layerGroups).toEqual([{ id: 'g2', name: 'Pair' }]);
    expect(replaced.json.layers.map((l: any) => l.groupId)).toEqual(['g2', 'g2']);

    const bad = await call('PUT', `/api/charts/${id}/state`, {
      width: 2,
      height: 2,
      layers: [{ id: 'solo', name: 'Solo', cells: [[-1, -1], [-1, -1]] }, ...layers],
      layerGroups: [],
      palette: created.json.palette,
    });
    expect(bad.status).toBe(400);
    expect(bad.json.error).toContain('unknown layer group');

    const restored = await call('POST', `/api/charts/${id}/restore/${grouped.json.chart.version}`);
    expect(restored.status).toBe(200);
    expect(restored.json.layerGroups).toEqual([{ id: 'g1', name: 'Detail' }]);
    expect(restored.json.layers.find((l: any) => l.id === 'top').groupId).toBe('g1');
  });

  test('state replace and version restore preserve layers and active selection', async () => {
    const created = await call('POST', '/api/charts', { title: 'Layer restore', craft: 'pixel', width: 3, height: 3 });
    const id = created.json.id;
    const v2 = await call('POST', `/api/charts/${id}/ops`, {
      ops: [
        { type: 'set', cells: [[1, 1, 'red']] },
        { type: 'layerAdd', id: 'top', name: 'Top' },
        { type: 'set', cells: [[1, 1, 'blue']] },
      ],
    });
    expect(v2.status).toBe(200);
    expect(v2.json.chart.version).toBe(2);
    expect(v2.json.chart.layers).toHaveLength(2);

    // Replace whole state with a custom layer stack (undo/redo snapshot path).
    const layers = [
      { id: 'under', name: 'Under', visible: true, locked: false, cells: [[0, -1], [-1, -1]] as number[][] },
      { id: 'over', name: 'Over', visible: true, locked: false, cells: [[-1, 4], [-1, -1]] as number[][] },
    ];
    const replaced = await call('PUT', `/api/charts/${id}/state`, { width: 2, height: 2, layers, activeLayerId: 'over', palette: created.json.palette, note: 'Layer undo' });
    expect(replaced.status).toBe(200);
    expect(replaced.json.width).toBe(2);
    expect(replaced.json.layers.map((l: any) => l.id)).toEqual(['under', 'over']);
    expect(replaced.json.activeLayerId).toBe('over');
    expect(replaced.json.cells).toEqual([[0, 4], [-1, -1]]);
    expect(replaced.json.version).toBe(3);

    // Version 2 still had the original 3x3 two-layer stack.
    const restored = await call('POST', `/api/charts/${id}/restore/2`);
    expect(restored.status).toBe(200);
    expect(restored.json.width).toBe(3);
    expect(restored.json.layers.map((l: any) => l.id)).toEqual(['base', 'top']);
    expect(restored.json.cells[0][0]).toBe(4);

    // Version 1 predates layers: it restores as a single Base layer with the old cells.
    const restoredLegacy = await call('POST', `/api/charts/${id}/restore/1`);
    expect(restoredLegacy.status).toBe(200);
    expect(restoredLegacy.json.layers).toHaveLength(1);
    expect(restoredLegacy.json.layers[0].id).toBe('base');
    expect(restoredLegacy.json.cells[0][0]).toBe(-1);
  });
});

describe('concurrency guard, trash and live presence', () => {
  async function raw(method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}) {
    const h: Record<string, string> = { cookie: authCookie, 'x-requested-with': 'StitchGrid', ...(opts.headers ?? {}) };
    if (opts.body !== undefined) h['content-type'] = 'application/json';
    const res = await api.app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: h,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      }),
    );
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, headers: res.headers, json, text };
  }

  test('mutations require a version guard and stale versions return 409 with diff', async () => {
    const created = await call('POST', '/api/charts', { title: 'Guard test', craft: 'pixel', width: 4, height: 4 });
    const id = created.json.id;

    const missing = await raw('POST', `/api/charts/${id}/ops`, { body: { ops: [{ type: 'set', cells: [[1, 1, 'red']] }] } });
    expect(missing.status).toBe(428);
    expect(missing.json.code).toBe('PRECONDITION_REQUIRED');

    const ok = await raw('POST', `/api/charts/${id}/ops`, {
      headers: { 'if-match': '"1"' },
      body: { ops: [{ type: 'set', cells: [[1, 1, 'red']] }] },
    });
    expect(ok.status).toBe(200);
    expect(ok.json.chart.version).toBe(2);

    const stale = await raw('POST', `/api/charts/${id}/ops`, {
      headers: { 'if-match': '"1"' },
      body: { ops: [{ type: 'set', cells: [[2, 2, 'blue']] }] },
    });
    expect(stale.status).toBe(409);
    expect(stale.json.code).toBe('VERSION_CONFLICT');
    expect(stale.json.currentVersion).toBe(2);
    expect(stale.json.expectedVersion).toBe(1);
    expect(stale.json.latestMeta.version).toBe(2);

    // chart content was not mutated by the stale request
    const check = await raw('GET', `/api/charts/${id}`);
    expect(check.json.version).toBe(2);
    expect(check.json.cells[1][1]).toBe(-1);

    // other guarded mutations also require the header
    expect((await raw('PATCH', `/api/charts/${id}`, { body: { title: 'No guard' } })).status).toBe(428);
    expect((await raw('PUT', `/api/charts/${id}/state`, { body: { cells: [[-1, -1, -1, -1]] } })).status).toBe(428);
    expect((await raw('DELETE', `/api/charts/${id}`)).status).toBe(428);
    expect((await raw('POST', `/api/charts/${id}/restore/1`)).status).toBe(428);

    // stale metadata patch also conflicts
    const stalePatch = await raw('PATCH', `/api/charts/${id}`, {
      headers: { 'if-match': '"1"' },
      body: { title: 'Stale title' },
    });
    expect(stalePatch.status).toBe(409);
  });

  test('delete moves charts/projects to trash; restore and purge work', async () => {
    const created = await call('POST', '/api/charts', { title: 'Trash me', craft: 'pixel', width: 3, height: 3 });
    const id = created.json.id;
    const del = await call('DELETE', `/api/charts/${id}`);
    expect(del.status).toBe(200);
    expect(del.json.trashed).toBe(true);
    expect((await call('GET', `/api/charts/${id}`)).status).toBe(404);
    const list = await call('GET', '/api/charts');
    expect(list.json.charts.some((c: any) => c.id === id)).toBe(false);
    const trash = await call('GET', '/api/trash');
    expect(trash.json.charts.some((c: any) => c.id === id)).toBe(true);

    const restored = await call('POST', `/api/trash/charts/${id}/restore`);
    expect(restored.status).toBe(200);
    expect((await call('GET', `/api/charts/${id}`)).status).toBe(200);

    await call('DELETE', `/api/charts/${id}`);
    const purge = await call('DELETE', `/api/trash/charts/${id}`);
    expect(purge.status).toBe(200);
    const trash2 = await call('GET', '/api/trash');
    expect(trash2.json.charts.some((c: any) => c.id === id)).toBe(false);
    expect((await call('GET', `/api/charts/${id}`)).status).toBe(404);

    // project soft delete + restore
    const proj = await call('POST', '/api/projects', {
      title: 'Trash project',
      parts: [{ label: 'Body', chart: { title: 'Body', craft: 'pixel', width: 3, height: 3 } }],
    });
    const projectId = proj.json.id;
    const partId = proj.json.parts[0].chartId;
    const delProj = await call('DELETE', `/api/projects/${projectId}`);
    expect(delProj.status).toBe(200);
    expect(delProj.json.trashed).toBe(true);
    expect((await call('GET', `/api/projects/${projectId}`)).status).toBe(404);
    expect((await call('GET', `/api/charts/${partId}`)).status).toBe(404);
    const restoreProj = await call('POST', `/api/trash/projects/${projectId}/restore`);
    expect(restoreProj.status).toBe(200);
    expect((await call('GET', `/api/projects/${projectId}`)).status).toBe(200);
    expect((await call('GET', `/api/charts/${partId}`)).status).toBe(200);
  });

  test('SSE stream starts with hello and presence heartbeat is listed', async () => {
    const created = await call('POST', '/api/charts', { title: 'Live test', craft: 'pixel', width: 3, height: 3 });
    const id = created.json.id;
    const presence = await call('POST', `/api/charts/${id}/presence`, { clientId: 'tab-1', name: 'Web editor' });
    expect(presence.status).toBe(200);
    expect(presence.json.participants.some((p: any) => p.id === 'tab-1')).toBe(true);

    const res = await api.app.handle(new Request(`http://localhost/api/charts/${id}/events`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    const reader = res.body!.getReader();
    const first = await reader.read();
    const chunk = new TextDecoder().decode(first.value);
    expect(chunk).toContain('event: hello');
    expect(chunk).toContain('"presence"');
    await reader.cancel();
  });
});

describe('draft branches (visual merge workflow)', () => {
  async function raw(method: string, path: string, opts: { body?: unknown; headers?: Record<string, string> } = {}) {
    const h: Record<string, string> = { cookie: authCookie, 'x-requested-with': 'StitchGrid', ...(opts.headers ?? {}) };
    if (opts.body !== undefined) h['content-type'] = 'application/json';
    const res = await api.app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: h,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      }),
    );
    const buf = await res.arrayBuffer();
    const text = new TextDecoder().decode(buf);
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not json */
    }
    return { status: res.status, headers: res.headers, json, text, bytes: new Uint8Array(buf) };
  }

  test('create, edit, diff, render, merge, and discard a draft', async () => {
    const created = await raw('POST', '/api/charts', {
      body: { title: 'Draft target', craft: 'pixel', width: 4, height: 4 },
    });
    const chartId = created.json.id;

    // Agent branches from chart v1
    const draft = await raw('POST', `/api/charts/${chartId}/drafts`, { body: { name: 'Agent redesign' } });
    expect(draft.status).toBe(201);
    expect(draft.json.version).toBe(1);
    expect(draft.json.baseVersion).toBe(1);
    expect(draft.json.status).toBe('open');
    const draftId = draft.json.id;

    // Edit draft with version guard
    const edited = await raw('POST', `/api/drafts/${draftId}/ops`, {
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[1, 1, 'red'], [2, 2, 'blue']] }], note: 'agent edit' },
    });
    expect(edited.status).toBe(200);
    expect(edited.json.draft.version).toBe(2);
    expect(edited.json.applied).toBe(1);

    // Missing/stale draft guard
    expect((await raw('POST', `/api/drafts/${draftId}/ops`, { body: { ops: [{ type: 'set', cells: [[1, 2, 'green']] }] } })).status).toBe(428);
    const staleDraft = await raw('POST', `/api/drafts/${draftId}/ops`, {
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[1, 2, 'green']] }] },
    });
    expect(staleDraft.status).toBe(409);

    // Live chart is untouched
    const live = await raw('GET', `/api/charts/${chartId}`);
    expect(live.json.version).toBe(1);
    expect(live.json.cells[0][0]).toBe(-1);

    // Diff + render preview
    const diff = await raw('GET', `/api/drafts/${draftId}/diff`);
    expect(diff.status).toBe(200);
    expect(diff.json.diff.changedCellsCount).toBe(2);
    const baseDiff = await raw('GET', `/api/drafts/${draftId}/diff?against=base`);
    expect(baseDiff.json.diff.changedCellsCount).toBe(2);
    const render = await raw('GET', `/api/drafts/${draftId}/render?cellSize=12&grid=0&numbers=0&legend=0`);
    expect(render.status).toBe(200);
    expect(render.headers.get('content-type')).toBe('image/png');
    expect(Array.from(render.bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);

    // List drafts
    const list = await raw('GET', `/api/charts/${chartId}/drafts`);
    expect(list.json.drafts.some((d: any) => d.id === draftId)).toBe(true);

    // Stale draft/chart merge guards
    const staleChartMerge = await raw('POST', `/api/drafts/${draftId}/merge`, {
      body: { draftVersion: 2, chartVersion: 99 },
    });
    expect(staleChartMerge.status).toBe(409);
    const staleDraftMerge = await raw('POST', `/api/drafts/${draftId}/merge`, {
      body: { draftVersion: 1, chartVersion: 1 },
    });
    expect(staleDraftMerge.status).toBe(409);

    // Merge succeeds as new chart version
    const merged = await raw('POST', `/api/drafts/${draftId}/merge`, {
      body: { draftVersion: 2, chartVersion: 1, note: 'Approved draft' },
    });
    expect(merged.status).toBe(200);
    expect(merged.json.chart.version).toBe(2);
    expect(merged.json.chart.cells[0][0]).toBe(merged.json.chart.palette.findIndex((c: any) => c.id === 'red'));
    expect(merged.json.draft.status).toBe('merged');
    expect(merged.json.draft.mergedVersion).toBe(2);

    const versions = await raw('GET', `/api/charts/${chartId}/versions`);
    expect(versions.json.versions[0].note).toBe('Approved draft');

    // Discard another draft
    const draft2 = await raw('POST', `/api/charts/${chartId}/drafts`, { body: { name: 'Throwaway' } });
    expect(draft2.status).toBe(201);
    expect((await raw('DELETE', `/api/drafts/${draft2.json.id}`)).status).toBe(200);
    expect((await raw('GET', `/api/drafts/${draft2.json.id}`)).status).toBe(404);
    const open = await raw('GET', `/api/charts/${chartId}/drafts`);
    expect(open.json.drafts.some((d: any) => d.id === draft2.json.id)).toBe(false);
  });

  test('merge detects concurrent chart changes and reviews latest diff', async () => {
    const created = await raw('POST', '/api/charts', { body: { title: 'Concurrent draft', craft: 'pixel', width: 4, height: 4 } });
    const chartId = created.json.id;
    const draft = await raw('POST', `/api/charts/${chartId}/drafts`, { body: { name: 'Parallel work' } });
    const draftId = draft.json.id;
    await raw('POST', `/api/drafts/${draftId}/ops`, {
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[1, 1, 'red']] }] },
    });
    // User edits the live chart concurrently (v1 → v2)
    const liveEdit = await raw('POST', `/api/charts/${chartId}/ops`, {
      headers: { 'if-match': '"1"' },
      body: { ops: [{ type: 'set', cells: [[2, 2, 'blue']] }] },
    });
    expect(liveEdit.status).toBe(200);
    expect(liveEdit.json.chart.version).toBe(2);

    // Merge with pre-edit chartVersion fails, draft remains open
    const stale = await raw('POST', `/api/drafts/${draftId}/merge`, {
      body: { draftVersion: 2, chartVersion: 1 },
    });
    expect(stale.status).toBe(409);
    const afterFail = await raw('GET', `/api/drafts/${draftId}`);
    expect(afterFail.json.status).toBe('open');

    // Review updated diff (against current v2) then merge with chartVersion 2
    const diff = await raw('GET', `/api/drafts/${draftId}/diff`);
    expect(diff.json.currentChartVersion).toBe(2);
    expect(diff.json.diff.changedCellsCount).toBeGreaterThan(0);
    const merged = await raw('POST', `/api/drafts/${draftId}/merge`, {
      body: { draftVersion: 2, chartVersion: 2 },
    });
    expect(merged.status).toBe(200);
    expect(merged.json.chart.version).toBe(3);
  });
});
