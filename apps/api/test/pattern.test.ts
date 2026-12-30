import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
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

const PALETTE = [
  { id: 'knit', name: 'Knit', hex: '#f6e7c8', symbol: 'K', stitch: { code: 'k', consumes: 1, produces: 1 } },
  { id: 'yo', name: 'Yarn over', hex: '#f9a825', symbol: 'O', stitch: { code: 'yo', consumes: 0, produces: 1 } },
  { id: 'k2tog', name: 'K2tog', hex: '#e0603c', symbol: '/', stitch: { code: 'k2tog', consumes: 2, produces: 1 } },
];

beforeAll(async () => {
  api = createApi({ dbPath: ':memory:', serveWeb: false });
  authCookie = await cookieForNewUser(api);
});
afterAll(() => {
  api.sqlite.close();
});

describe('pattern-aware API', () => {
  test('knitting chart create/patch/state keeps pattern settings and stitch metadata', async () => {
    const created = await call('POST', '/api/charts', {
      title: 'Knit API',
      craft: 'knitting',
      width: 4,
      height: 2,
      palette: PALETTE,
      rows: ['KKK.', 'KO/.'],
      pattern: { mode: 'flat', start: 'left', rowWord: 'Row', notes: 'sample' },
    });
    expect(created.status).toBe(201);
    const id = created.json.id;
    expect(created.json.pattern).toEqual({ mode: 'flat', start: 'left', rowWord: 'Row', notes: 'sample' });
    expect(created.json.palette[0].stitch).toEqual({ code: 'k', consumes: 1, produces: 1 });

    const patched = await call('PATCH', `/api/charts/${id}`, { pattern: { mode: 'round', rowWord: 'Rnd' } });
    expect(patched.status).toBe(200);
    expect(patched.json.pattern).toEqual({ mode: 'round', rowWord: 'Rnd' });

    const state = await call('PUT', `/api/charts/${id}/state`, {
      cells: created.json.cells,
      palette: PALETTE,
      note: 'keep pattern',
    });
    expect(state.json.pattern).toEqual({ mode: 'round', rowWord: 'Rnd' });

    const cleared = await call('PATCH', `/api/charts/${id}`, { pattern: null });
    expect(cleared.json.pattern).toBeNull();

    const check = await call('GET', `/api/charts/${id}/check`);
    expect(check.status).toBe(200);
    expect(check.json.applicable).toBe(true);
    expect(check.json.ok).toBe(true);
    expect(check.json.rows[1]).toMatchObject({ used: 3, produced: 3, expected: 3, diff: 0 });

    const bad = await call('GET', `/api/charts/${id}/check`);
    expect(bad.status).toBe(200);
  });

  test('check reports mismatches and ops support tileRegion + stitch updates', async () => {
    const created = await call('POST', '/api/charts', {
      title: 'Tiling',
      craft: 'knitting',
      width: 6,
      height: 3,
      palette: PALETTE,
      rows: ['KKK...', 'KKKK..', 'KKK...'],
    });
    const id = created.json.id;
    const check = await call('GET', `/api/charts/${id}/check`);
    expect(check.json.ok).toBe(false);
    expect(check.json.issues.some((i: any) => i.code === 'stitch-mismatch' && i.row === 2)).toBe(true);

    const ops = await call('POST', `/api/charts/${id}/ops`, {
      ops: [
        { type: 'set', cells: [[1, 1, 'yo']] },
        { type: 'tileRegion', row1: 1, col1: 1, row2: 1, col2: 1, repeatCols: 4, repeatRows: 2 },
        { type: 'paletteUpdate', id: 'yo', stitch: { code: 'yo', label: 'yarn over', consumes: 0, produces: 1 } },
      ],
    });
    expect(ops.status).toBe(200);
    expect(ops.json.chart.cells[0].slice(0, 4)).toEqual([1, 1, 1, 1]);
    expect(ops.json.chart.cells[1].slice(0, 4)).toEqual([1, 1, 1, 1]);

    const ins = await call('GET', `/api/charts/${id}/instructions?format=json`);
    expect(ins.json.stitchAware).toBe(true);
    // The tiled yarn-over rows are internal rows 1-2, which are printed rows 3 and 2.
    expect(ins.json.rows[1].used).toBe(0);
    expect(ins.json.rows[1].produced).toBe(4);
  });

  test('QR chart endpoint creates an editable scannable chart', async () => {
    const created = await call('POST', '/api/charts/qr', {
      text: 'https://example.com',
      contentType: 'url',
      title: 'Shop QR',
      craft: 'pixel',
      moduleSize: 2,
      quietZone: 4,
      errorCorrection: 'M',
    });
    expect(created.status).toBe(201);
    expect(created.json.title).toBe('Shop QR');
    expect(created.json.palette.map((c: any) => c.hex)).toEqual(['#ffffff', '#111111']);
    expect(created.json.width).toBe(created.json.height);
    expect(created.json.qr.content).toBe('https://example.com');
    expect(created.json.qr.modules % 2).toBe(1); // QR module count is always odd
    const svg = await call('GET', `/api/charts/${created.json.id}/render?format=svg&symbols=0&numbers=0&legend=0`);
    expect(svg.status).toBe(200);
    expect(svg.text).toContain('#111111');

    const bad = await call('POST', '/api/charts/qr', { text: 'x'.repeat(1500), errorCorrection: 'H', moduleSize: 4 });
    expect(bad.status).toBe(400);
    const empty = await call('POST', '/api/charts/qr', { text: '' });
    expect(empty.status).toBe(422);
  });

  test('make-mode progress defaults, saves, clamps and survives chart reads', async () => {
    const created = await call('POST', '/api/charts', { title: 'Progress', craft: 'pixel', width: 5, height: 3 });
    const id = created.json.id;
    const initial = await call('GET', `/api/charts/${id}/progress`);
    expect(initial.status).toBe(200);
    expect(initial.json.updatedAt).toBeNull();
    expect(initial.json.state).toMatchObject({ direction: 'row', cursor: 1, start: 'start', dim: 'except-current', done: [] });

    const saved = await call('PUT', `/api/charts/${id}/progress`, {
      direction: 'diagonal',
      cursor: 999,
      start: 'end',
      dim: 'todo',
      brightness: 2,
      done: ['1,1', '1,2', 'bad', '1,1'],
    });
    expect(saved.status).toBe(200);
    expect(saved.json.state).toMatchObject({ direction: 'diagonal', cursor: 7, start: 'end', dim: 'todo', brightness: 0.75, done: ['1,1', '1,2'] });

    const fetched = await call('GET', `/api/charts/${id}/progress`);
    expect(fetched.json.state).toEqual(saved.json.state);
    expect(fetched.json.updatedAt).toBeTruthy();

    const invalid = await call('PUT', `/api/charts/${id}/progress`, 'nope');
    expect(invalid.status).toBe(400);
  });

  test('render PDF, legend-only and selection slices', async () => {
    const created = await call('POST', '/api/charts', {
      title: 'PDF sheet',
      craft: 'knitting',
      width: 4,
      height: 4,
      palette: PALETTE,
      rows: ['KKKK', 'K..K', 'K..K', 'KKKK'],
    });
    const id = created.json.id;

    const pdfRes = await api.app.handle(
      new Request(`http://localhost/api/charts/${id}/render?format=pdf&title=1&download=1&pageCols=2&pageRows=2`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }),
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    expect(pdfRes.headers.get('content-disposition')).toContain('pdf-sheet.pdf');
    const pdfBytes = new Uint8Array(await pdfRes.arrayBuffer());
    const pdfText = new TextDecoder().decode(pdfBytes);
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);
    expect(pdfText).toContain('/Count 4');
    expect(pdfText).toContain('Page 1 of 4');

    const onePage = await api.app.handle(
      new Request(`http://localhost/api/charts/${id}/render?format=pdf&pageCols=2&pageRows=2&page=2`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }),
    );
    const oneText = new TextDecoder().decode(new Uint8Array(await onePage.arrayBuffer()));
    expect(oneText).toContain('/Count 1');
    expect(oneText).toContain('Page 2 of 4');

    const xlsxRes = await api.app.handle(new Request(`http://localhost/api/charts/${id}/render?format=xlsx&download=1`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }));
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(xlsxRes.headers.get('content-disposition')).toContain('pdf-sheet.xlsx');
    const xlsxBytes = new Uint8Array(await xlsxRes.arrayBuffer());
    expect(Array.from(xlsxBytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const xlsxText = new TextDecoder().decode(xlsxBytes);
    expect(xlsxText).toContain('xl/workbook.xml');
    expect(xlsxText).toContain('xl/worksheets/sheet1.xml');

    const docxRes = await api.app.handle(new Request(`http://localhost/api/charts/${id}/render?format=docx&title=1&download=1`, { headers: { cookie: authCookie, 'x-requested-with': 'StitchGrid' } }));
    expect(docxRes.status).toBe(200);
    expect(docxRes.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(docxRes.headers.get('content-disposition')).toContain('pdf-sheet.docx');
    const docxBytes = new Uint8Array(await docxRes.arrayBuffer());
    expect(Array.from(docxBytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const docxText = new TextDecoder().decode(docxBytes);
    expect(docxText).toContain('word/document.xml');
    expect(docxText).toContain('PDF sheet');

    const gridSvg = await call('GET', `/api/charts/${id}/render?format=svg&startCol=5&startRow=7&majorEvery=2&minorEvery=0&numbers=1&legend=0`);
    expect(gridSvg.text).toContain('>5</text>');
    expect(gridSvg.text).toContain('>7</text>');
    expect(gridSvg.text).toContain('>8</text>');
    expect(gridSvg.text).toContain('>10</text>');

    const legendSvg = await call('GET', `/api/charts/${id}/render?format=svg&cells=0&title=1`);
    expect(legendSvg.text).not.toContain('fill="#fbfaf7"');
    expect(legendSvg.text).not.toContain('<line');
    expect(legendSvg.text).toContain('Knit');

    const sliceSvg = await call('GET', `/api/charts/${id}/render?format=svg&numbers=1&legend=0&row1=1&row2=1&col1=1&col2=1`);
    // Chart is 4x4; the top-left cell prints as row 4 / column 4 in Stitch Fiddle numbering.
    expect(sliceSvg.text).toContain('>4</text>');
    expect(sliceSvg.text).not.toContain('>1</text>');
    expect(sliceSvg.text).toContain('fill="#f6e7c8"');
  });
});
