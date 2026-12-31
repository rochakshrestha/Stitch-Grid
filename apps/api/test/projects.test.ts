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

async function makeTwoBandPng(): Promise<Buffer> {
  const w = 190;
  const h = 130;
  const data = Buffer.alloc(w * h * 4);
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    const i = (y * w + x) * 4;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 255, 255, 255);
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 16; c++) {
      const [cr, cg, cb] = (r + c) % 2 ? [70, 40, 20] : [180, 130, 90];
      for (let dy = 0; dy < 10; dy++) for (let dx = 0; dx < 10; dx++) set(10 + c * 10 + dx, 10 + r * 10 + dy, cr, cg, cb);
    }
  }
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 32; c++) {
      const [cr, cg, cb] = (r + c) % 2 ? [30, 80, 160] : [220, 200, 150];
      for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) set(10 + c * 5 + dx, 75 + r * 5 + dy, cr, cg, cb);
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
}

beforeAll(async () => {
  api = createApi({ dbPath: ':memory:', serveWeb: false });
  authCookie = await cookieForNewUser(api);
});
afterAll(() => {
  api.sqlite.close();
});

const PART_PALETTE = [
  { id: 'dark', name: 'Dark', hex: '#482810', symbol: 'D' },
  { id: 'tan', name: 'Tan', hex: '#b88858', symbol: 'T' },
];

async function createSampleProject() {
  return call('POST', '/api/projects', {
    title: 'Sample beanie',
    craft: 'pixel',
    sourceWidth: 80,
    sourceHeight: 42,
    parts: [
      {
        label: 'Cap',
        placement: { x: 0, y: 0, width: 40, height: 20 },
        chart: { title: 'Cap chart', craft: 'pixel', palette: PART_PALETTE, rows: ['DTDT', 'TDTD'] },
      },
      {
        label: 'Cuff',
        placement: { x: 0, y: 30, width: 80, height: 12 },
        chart: {
          title: 'Cuff chart',
          craft: 'pixel',
          palette: [
            { id: 'tan', name: 'Tan', hex: '#b88858', symbol: 'T' },
            { id: 'cream', name: 'Cream', hex: '#e8e0c8', symbol: 'C' },
          ],
          rows: ['TCTCTCTC', 'CTCTCTCT'],
        },
      },
    ],
  });
}

describe('projects API', () => {
  test('create, list, and get a multi-part project', async () => {
    const created = await createSampleProject();
    expect(created.status).toBe(201);
    const p = created.json;
    expect(p.id).toStartWith('proj-');
    expect(p.title).toBe('Sample beanie');
    expect(p.partCount).toBe(2);
    expect(p.totalStitches).toBe(24);
    expect(p.colorsUsed).toBe(3);
    expect(p.version).toBe(1);
    expect(p.parts).toHaveLength(2);
    expect(p.parts[0].label).toBe('Cap');
    expect(p.parts[0].placement).toEqual({ x: 0, y: 0, width: 40, height: 20 });
    expect(p.parts[0].chart.width).toBe(4);
    expect(p.parts[0].chart.height).toBe(2);
    expect(p.parts[0].cellWidth).toBe(10);
    expect(p.parts[0].stitches).toBe(8);
    expect(p.parts[1].label).toBe('Cuff');
    expect(p.parts[1].stitches).toBe(16);
    expect(p.parts[1].cellHeight).toBe(6);

    const list = await call('GET', '/api/projects');
    expect(list.status).toBe(200);
    const found = list.json.projects.find((x: any) => x.id === p.id);
    expect(found).toBeTruthy();
    expect(found.totalStitches).toBe(24);
    expect(found.parts).toHaveLength(2);

    const detail = await call('GET', `/api/projects/${p.id}`);
    expect(detail.status).toBe(200);
    expect(detail.json.parts[0].chart.cells).toHaveLength(2);

    // Parts are normal charts and available individually.
    const capChart = await call('GET', `/api/charts/${p.parts[0].chartId}`);
    expect(capChart.status).toBe(200);
    expect(capChart.json.title).toBe('Cap chart');
    expect(capChart.json.width).toBe(4);

    // Default placements stack parts below each other.
    const stacked = await call('POST', '/api/projects', {
      title: 'Stacked',
      craft: 'pixel',
      parts: [
        { label: 'A', palette: PART_PALETTE, rows: ['DT'] },
        { label: 'B', palette: PART_PALETTE, rows: ['TD'] },
      ],
    });
    expect(stacked.status).toBe(201);
    expect(stacked.json.parts[0].placement).toEqual({ x: 0, y: 0, width: 20, height: 10 });
    expect(stacked.json.parts[1].placement).toEqual({ x: 0, y: 20, width: 20, height: 10 });
    expect(stacked.json.parts[0].chart.title).toBe('Stacked — A');
  });

  test('attaching an existing chart and rejecting double membership', async () => {
    const existing = await call('POST', '/api/charts', { title: 'Loose chart', craft: 'pixel', width: 3, height: 2 });
    expect(existing.status).toBe(201);
    const attached = await call('POST', '/api/projects', {
      title: 'Attached',
      parts: [{ label: 'Body', chartId: existing.json.id, placement: { x: 5, y: 7, width: 30, height: 20 } }],
    });
    expect(attached.status).toBe(201);
    expect(attached.json.parts[0].chartId).toBe(existing.json.id);
    expect(attached.json.parts[0].label).toBe('Body');
    expect(attached.json.parts[0].placement).toEqual({ x: 5, y: 7, width: 30, height: 20 });

    const again = await call('POST', '/api/projects', {
      title: 'Duplicate',
      parts: [{ label: 'Body', chartId: existing.json.id }],
    });
    expect(again.status).toBe(400);
    expect(again.json.error).toContain('already part of project');

    const missing = await call('POST', '/api/projects', {
      title: 'Missing',
      parts: [{ label: 'Nope', chartId: 'does-not-exist' }],
    });
    expect(missing.status).toBe(404);

    // Projects can start empty and have charts/garments grouped later.
    const empty = await call('POST', '/api/projects', { title: 'Empty', parts: [] });
    expect(empty.status).toBe(201);
    expect(empty.json.partCount).toBe(0);
    expect(empty.json.garmentCount).toBe(0);
    expect(empty.json.parts).toEqual([]);
    expect(empty.json.garments).toEqual([]);
  });

  test('projects group standalone garments together with chart parts', async () => {
    const garmentA = await call('POST', '/api/garments', { title: 'Winter beanie', garment: 'beanie' });
    expect(garmentA.status).toBe(201);
    const garmentB = await call('POST', '/api/garments', { title: 'Matching mittens', garment: 'mittens' });
    expect(garmentB.status).toBe(201);

    // Create a garment-only project using garmentIds (no chart parts required).
    const created = await call('POST', '/api/projects', {
      title: 'Winter set',
      garmentIds: [garmentA.json.id],
    });
    expect(created.status).toBe(201);
    const project = created.json;
    expect(project.partCount).toBe(0);
    expect(project.garmentCount).toBe(1);
    expect(project.garments).toHaveLength(1);
    expect(project.garments[0]).toMatchObject({
      id: garmentA.json.id,
      title: 'Winter beanie',
      garment: 'beanie',
      version: 1,
    });
    expect(project.totalStitches).toBe(0);

    // The list summary carries grouped garments too.
    const listed = await call('GET', '/api/projects');
    const summary = listed.json.projects.find((p: any) => p.id === project.id);
    expect(summary.garmentCount).toBe(1);
    expect(summary.garments[0].id).toBe(garmentA.json.id);

    // Attach another garment and a chart part to the existing project.
    const withGarment = await call('POST', `/api/projects/${project.id}/garments`, { garmentId: garmentB.json.id });
    expect(withGarment.status).toBe(200);
    expect(withGarment.json.version).toBe(2);
    expect(withGarment.json.garmentCount).toBe(2);
    expect(withGarment.json.garments.map((g: any) => g.id)).toEqual([garmentA.json.id, garmentB.json.id]);

    const chart = await call('POST', '/api/charts', { title: 'Hat chart', craft: 'knitting', width: 4, height: 4 });
    const attachedChart = await call('POST', `/api/projects/${project.id}/parts`, {
      label: 'Hat chart',
      chartId: chart.json.id,
    });
    expect(attachedChart.status).toBe(200);
    expect(attachedChart.json.partCount).toBe(1);
    expect(attachedChart.json.garmentCount).toBe(2);

    // A garment can only belong to one project at a time.
    const duplicate = await call('POST', `/api/projects/${project.id}/garments`, { garmentId: garmentB.json.id });
    expect(duplicate.status).toBe(400);
    expect(duplicate.json.error).toContain('already part of project');
    const other = await call('POST', '/api/projects', { title: 'Other' });
    expect(other.status).toBe(201);
    const steal = await call('POST', `/api/projects/${other.json.id}/garments`, { garmentId: garmentB.json.id });
    expect(steal.status).toBe(400);
    expect((await call('POST', `/api/projects/${project.id}/garments`, { garmentId: 'gm_missing' })).status).toBe(404);

    // Detach keeps the garment, and detach errors are clear.
    const detached = await call('DELETE', `/api/projects/${project.id}/garments/${garmentB.json.id}`);
    expect(detached.status).toBe(200);
    expect(detached.json.garmentCount).toBe(1);
    expect((await call('GET', `/api/garments/${garmentB.json.id}`)).status).toBe(200);
    expect((await call('DELETE', `/api/projects/${project.id}/garments/${garmentB.json.id}`)).status).toBe(404);

    // Instructions mention grouped garments, and deleting a project detaches garments (does not delete them).
    const md = await call('GET', `/api/projects/${project.id}/instructions?format=markdown`);
    expect(md.status).toBe(200);
    expect(md.text).toContain('Garments');
    expect(md.text).toContain('Winter beanie');
    const deleted = await call('DELETE', `/api/projects/${project.id}`);
    expect(deleted.status).toBe(200);
    expect((await call('GET', `/api/garments/${garmentA.json.id}`)).status).toBe(200);
    // Detached garment can now be grouped into another project.
    const regrouped = await call('POST', `/api/projects/${other.json.id}/garments`, { garmentId: garmentA.json.id });
    expect(regrouped.status).toBe(200);
    expect(regrouped.json.garmentCount).toBe(1);
  });

  test('parts can be edited separately and together atomically', async () => {
    const project = (await createSampleProject()).json;
    const [cap, cuff] = project.parts;

    // Separate edit through the normal chart endpoint.
    const sep = await call('POST', `/api/charts/${cap.chartId}/ops`, {
      ops: [{ type: 'set', cells: [[1, 1, 'tan']] }],
      note: 'separate edit',
    });
    expect(sep.status).toBe(200);
    expect(sep.json.chart.version).toBe(2);
    const afterSep = await call('GET', `/api/projects/${project.id}`);
    expect(afterSep.json.parts[0].chart.cells[0][0]).toBe(1);
    expect(afterSep.json.parts[0].chart.version).toBe(2);
    expect(afterSep.json.parts[1].chart.version).toBe(1);

    // Composite batch across both parts.
    const together = await call('POST', `/api/projects/${project.id}/ops`, {
      note: 'composite edit',
      ops: [
        { part: 'Cap', type: 'set', cells: [[1, 2, 'dark']] },
        { part: cuff.chartId, type: 'set', cells: [[2, 2, 'cream']] },
      ],
    });
    expect(together.status).toBe(200);
    expect(together.json.totalApplied).toBe(2);
    expect(together.json.applied).toHaveLength(2);
    expect(together.json.applied.map((a: any) => a.label).sort()).toEqual(['Cap', 'Cuff']);
    const detail = together.json.project;
    expect(detail.version).toBe(3);
    expect(detail.parts[0].chart.version).toBe(3);
    expect(detail.parts[1].chart.version).toBe(2);
    expect(detail.parts[0].chart.cells[0][2]).toBe(0);
    expect(detail.parts[1].chart.cells[1][1]).toBe(1);
    const capVersions = await call('GET', `/api/charts/${cap.chartId}/versions`);
    expect(capVersions.json.versions[0].version).toBe(3);
    expect(capVersions.json.versions[0].note).toBe('composite edit');

    // Failed op rolls back everything (including the successful part).
    const failed = await call('POST', `/api/projects/${project.id}/ops`, {
      ops: [
        { part: 'Cap', type: 'set', cells: [[1, 1, 'dark']] },
        { part: 'Cuff', type: 'set', cells: [[99, 99, 'cream']] },
      ],
    });
    expect(failed.status).toBe(400);
    const afterFail = await call('GET', `/api/projects/${project.id}`);
    expect(afterFail.json.version).toBe(detail.version);
    expect(afterFail.json.parts[0].chart.version).toBe(detail.parts[0].chart.version);
    expect(afterFail.json.parts[0].chart.cells[0][0]).toBe(1);
    expect(afterFail.json.parts[1].chart.version).toBe(detail.parts[1].chart.version);

    // Missing selector on a multi-part project is rejected; unknown part too.
    expect(
      (await call('POST', `/api/projects/${project.id}/ops`, { ops: [{ type: 'set', cells: [[1, 1, 'tan']] }] })).status,
    ).toBe(400);
    expect(
      (await call('POST', `/api/projects/${project.id}/ops`, { ops: [{ part: 'Nope', type: 'set', cells: [[1, 1, 'tan']] }] })).status,
    ).toBe(400);
    expect((await call('POST', `/api/projects/${project.id}/ops`, { ops: [] })).status).toBe(400);

    // Single-part projects can omit the selector.
    const single = (
      await call('POST', '/api/projects', {
        title: 'Single',
        craft: 'pixel',
        parts: [{ label: 'Only', palette: PART_PALETTE, rows: ['DT'] }],
      })
    ).json;
    const okSingle = await call('POST', `/api/projects/${single.id}/ops`, {
      ops: [{ type: 'set', cells: [[1, 2, 'tan']] }],
    });
    expect(okSingle.status).toBe(200);
    expect(okSingle.json.project.parts[0].chart.cells[0][1]).toBe(1);
  });

  test('composite render, instructions, and project/part metadata edits', async () => {
    const created = (await createSampleProject()).json;
    const id = created.id;
    const [cap, cuff] = created.parts;

    // Composite SVG scales parts into shared coordinates: 80 × 42 project px.
    const svg = await call('GET', `/api/projects/${id}/render?format=svg&width=160&grid=1&labels=1`);
    expect(svg.status).toBe(200);
    expect(svg.headers.get('content-type')).toContain('image/svg+xml');
    expect(svg.text).toContain('viewBox="0 0 80 42"');
    expect(svg.text).toContain('width="160"');
    expect(svg.text).toContain(`data-part="${cap.chartId}"`);
    expect(svg.text).toContain('data-label="Cuff"');
    expect(svg.text).toContain('stroke-opacity="0.18"');

    const pngRes = await api.app.handle(new Request(`http://localhost/api/projects/${id}/render?width=120`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }));
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get('content-type')).toBe('image/png');
    const pngBytes = new Uint8Array(await pngRes.arrayBuffer());
    expect(Array.from(pngBytes.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect((await call('GET', `/api/projects/${id}/render?format=bmp`)).status).toBe(400);

    // Instructions cover every part and project totals.
    const insJson = await call('GET', `/api/projects/${id}/instructions?format=json`);
    expect(insJson.status).toBe(200);
    expect(insJson.json.project.partCount).toBe(2);
    expect(insJson.json.project.totalStitches).toBe(24);
    expect(insJson.json.parts.map((p: any) => p.label)).toEqual(['Cap', 'Cuff']);
    expect(insJson.json.parts[0].instructions.rows).toHaveLength(2);
    const md = await call('GET', `/api/projects/${id}/instructions?format=markdown`);
    expect(md.status).toBe(200);
    expect(md.text).toContain('# Sample beanie');
    expect(md.text).toContain('## Part: Cap');
    expect(md.text).toContain('## Part: Cuff');
    const txt = await call('GET', `/api/projects/${id}/instructions?format=text`);
    expect(txt.text).toContain('Part: Cuff');

    // Rename project + relabel/move part.
    const renamed = await call('PATCH', `/api/projects/${id}`, { title: 'Renamed beanie' });
    expect(renamed.status).toBe(200);
    expect(renamed.json.title).toBe('Renamed beanie');
    expect(renamed.json.version).toBe(2);
    const moved = await call('PATCH', `/api/projects/${id}/parts/${cuff.chartId}`, {
      label: 'Brim',
      placement: { y: 28, width: 84 },
    });
    expect(moved.status).toBe(200);
    expect(moved.json.parts[1].label).toBe('Brim');
    expect(moved.json.parts[1].placement).toEqual({ x: 0, y: 28, width: 84, height: 12 });
    expect((await call('PATCH', `/api/projects/${id}/parts/${cuff.chartId}`, { label: '   ' })).status).toBe(400);
    expect((await call('PATCH', `/api/projects/${id}/parts/unknown`, { label: 'X' })).status).toBe(404);

    // Add part, then detach (chart survives) and delete project (charts go too).
    const addedChart = await call('POST', '/api/charts', { title: 'Pom', craft: 'pixel', width: 2, height: 2 });
    const added = await call('POST', `/api/projects/${id}/parts`, {
      label: 'Pom',
      chartId: addedChart.json.id,
      placement: { x: 1, y: 1, width: 10, height: 10 },
    });
    expect(added.status).toBe(200);
    expect(added.json.partCount).toBe(3);

    const detached = await call('DELETE', `/api/projects/${id}/parts/${addedChart.json.id}`);
    expect(detached.status).toBe(200);
    expect(detached.json.partCount).toBe(2);
    expect((await call('GET', `/api/charts/${addedChart.json.id}`)).status).toBe(200);

    const deleted = await call('DELETE', `/api/projects/${id}`);
    expect(deleted.status).toBe(200);
    expect(deleted.json.ok).toBe(true);
    expect((await call('GET', `/api/projects/${id}`)).status).toBe(404);
    expect((await call('GET', `/api/charts/${cap.chartId}`)).status).toBe(404);
    expect((await call('GET', `/api/charts/${cuff.chartId}`)).status).toBe(404);

    // keepCharts=1 leaves the charts as standalone charts.
    const keptProject = (await createSampleProject()).json;
    const deletedKeep = await call('DELETE', `/api/projects/${keptProject.id}?keepCharts=1`);
    expect(deletedKeep.status).toBe(200);
    expect((await call('GET', `/api/projects/${keptProject.id}`)).status).toBe(404);
    const solo = await call('GET', `/api/charts/${keptProject.parts[0].chartId}`);
    expect(solo.status).toBe(200);
    expect(solo.json.width).toBe(4);
  });

  test('import proposals can be saved as a project end-to-end', async () => {
    const png = await makeTwoBandPng();
    const image = `data:image/png;base64,${png.toString('base64')}`;

    const preview = await call('POST', '/api/import/image', { image, proposeParts: true, maxColors: 4 });
    expect(preview.status).toBe(200);
    expect(Array.isArray(preview.json.parts)).toBe(true);
    expect(preview.json.parts).toHaveLength(2);
    const [cap, cuff] = preview.json.parts;
    expect(cap.crop).toEqual({ x: 10, y: 10, width: 160, height: 60 });
    expect(cap.width).toBe(16);
    expect(cap.height).toBe(6);
    expect(cap.symbolRows).toHaveLength(6);
    expect(cap.cells[0]).toHaveLength(16);
    expect(cuff.crop).toEqual({ x: 10, y: 75, width: 160, height: 45 });
    expect(cuff.width).toBe(32);
    expect(cuff.height).toBe(9);
    expect(cuff.palette.length).toBeGreaterThanOrEqual(2);

    // Without proposeParts, no parts field is added.
    const plain = await call('POST', '/api/import/image', { image, maxColors: 4 });
    expect(plain.status).toBe(200);
    expect(plain.json.parts).toBeUndefined();

    // Save the reviewed proposals as a project: one part per crop + placement box.
    const saved = await call('POST', '/api/projects', {
      title: 'Two-band mockup',
      craft: 'pixel',
      sourceWidth: 190,
      sourceHeight: 130,
      parts: preview.json.parts.map((part: any) => ({
        label: part.label,
        placement: {
          x: part.crop.x,
          y: part.crop.y,
          width: part.crop.width,
          height: part.crop.height,
        },
        chart: {
          title: `Two-band — ${part.label}`,
          craft: 'pixel',
          palette: part.palette,
          cells: part.cells,
        },
      })),
    });
    expect(saved.status).toBe(201);
    const project = saved.json;
    expect(project.partCount).toBe(2);
    expect(project.parts[0].placement).toEqual({ x: 10, y: 10, width: 160, height: 60 });
    expect(project.parts[1].placement).toEqual({ x: 10, y: 75, width: 160, height: 45 });
    // Both parts are fully filled in this synthetic mockup.
    expect(project.parts[0].stitches).toBe(16 * 6);
    expect(project.parts[1].stitches).toBe(32 * 9);
    expect(project.totalStitches).toBe(16 * 6 + 32 * 9);

    const composite = await api.app.handle(new Request(`http://localhost/api/projects/${project.id}/render?width=190`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }));
    expect(composite.status).toBe(200);
    expect(composite.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await composite.arrayBuffer());
    expect(Array.from(bytes.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
