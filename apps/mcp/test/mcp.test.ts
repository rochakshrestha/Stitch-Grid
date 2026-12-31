import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { applyOps, createChartDoc } from '@stitchgrid/core';
import { renderChartPNG } from '@stitchgrid/core/render';
import { createApi, type Api } from '../../api/src/app.ts';
import { apiKeyForNewUser } from '../../api/test/auth-helper.ts';

let api: Api;
let client: Client;
let transport: StdioClientTransport;
const outDir = resolve(import.meta.dir, '../.tmp-test');
let chartId = '';

function textOf(result: any): string {
  return (result.content ?? [])
    .filter((c: any) => c.type === 'text')
    .map((c: any) => c.text)
    .join('\n');
}


function crc32(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    let c = (crc ^ buf[n]!) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function makeTwoBandPng(): Buffer {
  const w = 190;
  const h = 130;
  const rgba = Buffer.alloc(w * h * 4);
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    const i = (y * w + x) * 4;
    rgba[i] = r;
    rgba[i + 1] = g;
    rgba[i + 2] = b;
    rgba[i + 3] = 255;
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
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

beforeAll(async () => {
  mkdirSync(outDir, { recursive: true });
  api = createApi({ dbPath: ':memory:', serveWeb: false });
  const apiKey = await apiKeyForNewUser(api);
  api.app.listen(0);
  const port = (api.app.server as { port: number }).port;
  transport = new StdioClientTransport({
    command: process.execPath,
    args: ['run', resolve(import.meta.dir, '../src/index.ts')],
    env: { ...process.env, STITCHGRID_API_URL: `http://localhost:${port}`, STITCHGRID_API_KEY: apiKey },
    stderr: 'pipe',
  });
  client = new Client({ name: 'stitchgrid-test-client', version: '1.0.0' });
  await client.connect(transport);
});

afterAll(async () => {
  await client?.close();
  api?.app.stop();
  rmSync(outDir, { recursive: true, force: true });
});

describe('mcp server', () => {
  test('exposes tools and prompt', async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const expected of [
      'list_crafts',
      'create_chart',
      'create_qr_chart',
      'list_charts',
      'get_chart',
      'draw_cells',
      'fill_region',
      'draw_rect',
      'draw_line',
      'stamp_pattern',
      'edit_chart',
      'transform_region',
      'render_chart',
      'get_instructions',
      'check_chart',
      'detect_repeats',
      'split_repeats',
      'list_versions',
      'restore_version',
      'delete_chart',
      'import_grid',
      'import_image',
      'import_project',
      'list_projects',
      'get_project',
      'edit_project',
    ]) {
      expect(names).toContain(expected);
    }
    const prompts = await client.listPrompts();
    expect(prompts.prompts.some((p) => p.name === 'design-chart')).toBe(true);
    const prompt = await client.getPrompt({ name: 'design-chart', arguments: { subject: 'a fox', craft: 'pixel', size: '16x16' } });
    expect(JSON.stringify(prompt.messages)).toContain('stamp_pattern');
  });

  test('list_crafts & create_chart', async () => {
    const crafts = await client.callTool({ name: 'list_crafts', arguments: {} });
    expect(textOf(crafts as any)).toContain('cross-stitch');

    const created = await client.callTool({
      name: 'create_chart',
      arguments: { title: 'MCP Fox', craft: 'pixel', width: 8, height: 8 },
    });
    const txt = textOf(created as any);
    expect(txt).toContain('Created chart "MCP Fox"');
    chartId = /id: ([a-z0-9-]+)/.exec(txt)![1]!;
    expect(chartId.length).toBeGreaterThan(3);
  });

  test('stamp_pattern, draw_cells, fill_region, render with saveTo', async () => {
    const stamped = await client.callTool({
      name: 'stamp_pattern',
      arguments: {
        id: chartId,
        row: 1,
        col: 1,
        pattern: ['RR..', '.RR.', '..RR'],
        mapping: { R: 'red' },
      },
    });
    const st = textOf(stamped as any);
    expect(st).toContain('Stamped 3-row pattern');
    expect(st).toContain('version 2');
    expect(st).toContain('RR..');

    const cells = await client.callTool({
      name: 'draw_cells',
      arguments: { id: chartId, cells: [{ row: 8, col: 8, color: 'blue' }, { row: 1, col: 1, color: null }] },
    });
    expect(textOf(cells as any)).toContain('Updated 2 cell(s)');

    const filled = await client.callTool({ name: 'fill_region', arguments: { id: chartId, row: 8, col: 1, color: 'green' } });
    expect(textOf(filled as any)).toContain('version 4');

    const outPath = join(outDir, 'fox.png');
    const rendered = (await client.callTool({
      name: 'render_chart',
      arguments: { id: chartId, cellSize: 16, saveTo: outPath },
    })) as any;
    expect(rendered.isError).toBeFalsy();
    const image = rendered.content.find((c: any) => c.type === 'image');
    expect(image).toBeTruthy();
    expect(image.mimeType).toBe('image/png');
    const bytes = Buffer.from(image.data, 'base64');
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50);
    expect(existsSync(outPath)).toBe(true);
    expect(textOf(rendered)).toContain('Saved to');
  });

  test('edit_chart, instructions, versions, restore', async () => {
    const edited = await client.callTool({
      name: 'edit_chart',
      arguments: {
        id: chartId,
        note: 'add teal + recolor',
        ops: [
          { type: 'paletteAdd', color: { name: 'Teal', hex: '#009688' } },
          { type: 'replaceColor', from: 'blue', to: 'teal' },
          { type: 'flip', axis: 'horizontal' },
        ],
      },
    });
    expect(textOf(edited as any)).toContain('Applied 3 op(s)');
    expect(textOf(edited as any)).toContain('version 5');

    const ins = await client.callTool({ name: 'get_instructions', arguments: { id: chartId, format: 'markdown' } });
    expect(textOf(ins as any)).toContain('## Row-by-row instructions');

    const check = await client.callTool({ name: 'check_chart', arguments: { id: chartId } });
    expect(textOf(check as any)).toContain('Chart check for');

    const versions = await client.callTool({ name: 'list_versions', arguments: { id: chartId } });
    expect(textOf(versions as any)).toContain('v5');

    const restored = await client.callTool({ name: 'restore_version', arguments: { id: chartId, version: 2 } });
    expect(textOf(restored as any)).toContain('Restored v2 → now version 6');

    const list = await client.callTool({ name: 'list_charts', arguments: {} });
    expect(textOf(list as any)).toContain('MCP Fox');
  });

  test('transform_region copies, mirrors, rotates, fills and deletes sections', async () => {
    const fill = await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 2, col2: 2, action: 'fill', color: 'red' },
    });
    expect(textOf(fill as any)).toContain('Fill section on section 2x2');
    expect(textOf(fill as any)).toContain('version 7');

    const copy = await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 2, col2: 2, action: 'copy', dRow: 4, dCol: 4 },
    });
    const copiedText = textOf(copy as any);
    expect(copiedText).toContain('Copy section');
    expect(copiedText).toContain('version 8');
    expect(copiedText).toContain('1 | RR......');
    expect(copiedText).toContain('5 | ....RR..');
    expect(copiedText).toContain('6 | ....RR..');

    const mirror = await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 1, col2: 2, action: 'mirror-horizontal' },
    });
    expect(textOf(mirror as any)).toContain('Mirror horizontal');
    expect(textOf(mirror as any)).toContain('version 9');

    const rot = await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 1, col2: 2, action: 'rotate-right' },
    });
    expect(textOf(rot as any)).toContain('Rotate right');
    expect(textOf(rot as any)).toContain('version 10');
    expect(textOf(rot as any)).toContain('1 | R.......');

    const del = await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 5, col1: 5, row2: 6, col2: 6, action: 'delete' },
    });
    expect(textOf(del as any)).toContain('Delete section');
    expect(textOf(del as any)).toContain('6 | ........');

    const doubled = await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 2, col2: 2, action: 'double' },
    });
    expect(textOf(doubled as any)).toContain('Double section');
    expect(textOf(doubled as any)).toContain('Double selection');
    expect(textOf(doubled as any)).toContain('8x8');
    const halved = await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 4, col2: 4, action: 'halve' },
    });
    expect(textOf(halved as any)).toContain('Halve section');
    expect(textOf(halved as any)).toContain('Halve selection');
    expect(textOf(halved as any)).toContain('8x8');

    const badFill = (await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 2, col2: 2, action: 'fill' },
    })) as any;
    expect(badFill.isError).toBe(true);
    const badCopy = (await client.callTool({
      name: 'transform_region',
      arguments: { id: chartId, row1: 1, col1: 1, row2: 2, col2: 2, action: 'copy' },
    })) as any;
    expect(badCopy.isError).toBe(true);
  });

  test('import_grid creates a finished chart in one call', async () => {
    const imported = await client.callTool({
      name: 'import_grid',
      arguments: {
        title: 'Grid Import',
        craft: 'pixel',
        palette: [
          { name: 'Tan', hex: '#d2a679', symbol: 'T' },
          { name: 'Brown', hex: '#5b3a29', symbol: 'D' },
        ],
        rows: ['DD..', 'DTTD', '.TT.'],
      },
    });
    const txt = textOf(imported as any);
    expect(txt).toContain('Imported grid');
    expect(txt).toContain('Grid Import');
    expect(txt).toContain('version 1');
    expect(txt).toContain('1 | DD..');
    expect(txt).toContain('2 | DTTD');

    const mapped = await client.callTool({
      name: 'import_grid',
      arguments: { craft: 'pixel', rows: ['xX'], mapping: { x: 'red', X: null } },
    });
    expect(textOf(mapped as any)).toContain('1 | R.');

    const bad = (await client.callTool({ name: 'import_grid', arguments: { craft: 'pixel' } })) as any;
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toContain('rows');
  });

  test('import_image previews and creates a chart from a PNG file', async () => {
    let doc = createChartDoc({
      craft: 'pixel',
      width: 8,
      height: 4,
      palette: [
        { name: 'Red', hex: '#e53935', symbol: 'R' },
        { name: 'Blue', hex: '#1e88e5', symbol: 'B' },
      ],
    });
    doc = applyOps(doc, [
      { type: 'rect', row1: 2, col1: 2, row2: 3, col2: 6, color: 'red' },
      { type: 'set', cells: [[2, 2, 'blue'], [3, 6, 'blue']] },
    ]);
    const png = renderChartPNG(doc, {
      cellSize: 12,
      showGrid: false,
      showNumbers: false,
      showLegend: false,
      showTitle: false,
      showSymbols: false,
    });
    const pngPath = join(outDir, 'mockup.png');
    writeFileSync(pngPath, png);

    const dry = (await client.callTool({
      name: 'import_image',
      arguments: { file_path: pngPath, max_colors: 4, dry_run: true },
    })) as any;
    const dryText = textOf(dry);
    expect(dry.isError).toBeFalsy();
    expect(dryText).toContain('Preview only');
    expect(dryText).toContain('Red');
    expect(dryText).toContain('#1e88e5');
    expect(dryText).toContain('10 filled cells');
    const dryImage = dry.content.find((c: any) => c.type === 'image');
    expect(dryImage).toBeTruthy();
    expect(Buffer.from(dryImage.data, 'base64').subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    const created = (await client.callTool({
      name: 'import_image',
      arguments: { file_path: pngPath, title: 'Imported Mockup', craft: 'pixel', max_colors: 4, sample: 'majority' },
    })) as any;
    const createdText = textOf(created);
    expect(created.isError).toBeFalsy();
    expect(createdText).toContain('Imported Mockup');
    expect(createdText).toContain('created chart');
    expect(created.content.some((c: any) => c.type === 'image')).toBe(true);

    const list = await client.callTool({ name: 'list_charts', arguments: {} });
    expect(textOf(list as any)).toContain('Imported Mockup');

    const missing = (await client.callTool({
      name: 'import_image',
      arguments: { file_path: join(outDir, 'does-not-exist.png') },
    })) as any;
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain('not found');

    const noSource = (await client.callTool({ name: 'import_image', arguments: {} })) as any;
    expect(noSource.isError).toBe(true);
    expect(textOf(noSource)).toContain('file_path');
  });


  test('project tools: proposal import, list, get, and composite edit', async () => {
    const pngPath = join(outDir, 'twoband.png');
    writeFileSync(pngPath, makeTwoBandPng());

    // Dry-run proposes parts without saving a project.
    const dry = (await client.callTool({
      name: 'import_project',
      arguments: { file_path: pngPath, max_colors: 4, dry_run: true },
    })) as any;
    expect(dry.isError).toBeFalsy();
    const dryText = textOf(dry);
    expect(dryText).toContain('Detected 2 parts');
    expect(dryText).toContain('16×6 cells');
    expect(dryText).toContain('32×9 cells');
    expect(dry.content.some((c: any) => c.type === 'image')).toBe(true);
    expect(textOf((await client.callTool({ name: 'list_projects', arguments: {} })) as any)).toContain('No projects yet');

    // Save the proposals as a project.
    const saved = (await client.callTool({
      name: 'import_project',
      arguments: { file_path: pngPath, title: 'MCP Beanie', craft: 'pixel', max_colors: 4, dry_run: false },
    })) as any;
    expect(saved.isError).toBeFalsy();
    const savedText = textOf(saved);
    expect(savedText).toContain('created project "MCP Beanie"');
    expect(savedText).toContain('2 parts');
    expect(savedText).toContain('384 stitches');
    expect(saved.content.some((c: any) => c.type === 'image')).toBe(true);
    const projectId = /\(proj-[a-z0-9-]+\)/.exec(savedText)![0].slice(1, -1);

    const list = (await client.callTool({ name: 'list_projects', arguments: {} })) as any;
    const listText = textOf(list);
    expect(listText).toContain(projectId);
    expect(listText).toContain('MCP Beanie');
    expect(listText).toContain('Part 1');
    expect(listText).toContain('Part 2');

    const got = (await client.callTool({ name: 'get_project', arguments: { id: projectId, include_image: true } })) as any;
    expect(got.isError).toBeFalsy();
    const gotText = textOf(got);
    expect(gotText).toContain('Project "MCP Beanie"');
    expect(gotText).toContain('Part palettes:');
    expect(got.content.some((c: any) => c.type === 'image')).toBe(true);

    // Composite edit across both parts in one atomic batch.
    const edited = (await client.callTool({
      name: 'edit_project',
      arguments: {
        id: projectId,
        note: 'mcp composite edit',
        ops: [
          { part: 'Part 1', type: 'set', cells: [[1, 1, null]] },
          { part: 'Part 2', type: 'set', cells: [[1, 2, null]] },
        ],
      },
    })) as any;
    expect(edited.isError).toBeFalsy();
    const editText = textOf(edited);
    expect(editText).toContain('Applied 2 op(s) across parts');
    expect(editText).toContain('Part 1: 1 op(s) → v2');
    expect(editText).toContain('Part 2: 1 op(s) → v2');
    expect(editText).toContain('382 stitches');

    // A failed multi-part op returns an MCP error and leaves versions untouched.
    const failed = (await client.callTool({
      name: 'edit_project',
      arguments: {
        id: projectId,
        ops: [
          { part: 'Part 1', type: 'set', cells: [[1, 1, 'red']] },
          { part: 'Nope', type: 'set', cells: [[1, 1, null]] },
        ],
      },
    })) as any;
    expect(failed.isError).toBe(true);
    const after = textOf((await client.callTool({ name: 'get_project', arguments: { id: projectId } })) as any);
    expect(after).toContain('382 stitches');
    expect(after).toContain('v2');

    // Explicit part overrides are respected on save (crop + cols/rows).
    const adjusted = (await client.callTool({
      name: 'import_project',
      arguments: {
        file_path: pngPath,
        title: 'Adjusted project',
        max_colors: 4,
        dry_run: false,
        parts: [{ label: 'Cuff only', crop: { x: 10, y: 75, width: 160, height: 45 }, cols: 32, rows: 9 }],
      },
    })) as any;
    expect(adjusted.isError).toBeFalsy();
    expect(textOf(adjusted)).toContain('1 parts');
    expect(textOf(adjusted)).toContain('288 stitches');
  });

  test('edit_chart supports layer operations and get_chart lists layers', async () => {
    const created = (await client.callTool({
      name: 'create_chart',
      arguments: { title: 'MCP Layers', craft: 'pixel', width: 4, height: 4 },
    })) as any;
    const layerChartId = /id: ([a-z0-9-]+)/.exec(textOf(created))![1]!;
    const edited = (await client.callTool({
      name: 'edit_chart',
      arguments: {
        id: layerChartId,
        ops: [
          { type: 'set', cells: [[1, 1, 'red']] },
          { type: 'layerAdd', id: 'top', name: 'Top' },
          { type: 'set', cells: [[1, 1, 'blue']] },
          { type: 'layerUpdate', id: 'top', locked: true },
        ],
      },
    })) as any;
    expect(edited.isError).toBeFalsy();
    expect(textOf(edited)).toContain('Applied 4 op(s)');
    const state = textOf((await client.callTool({ name: 'get_chart', arguments: { id: layerChartId } })) as any);
    expect(state).toContain('Layers (bottom→top):');
    expect(state).toContain('top "Top" [active] [locked]');
    const blocked = (await client.callTool({
      name: 'edit_chart',
      arguments: { id: layerChartId, ops: [{ type: 'set', cells: [[2, 2, 'green']] }] },
    })) as any;
    expect(blocked.isError).toBe(true);
    expect(textOf(blocked)).toContain('locked');
  });

  test('optimistic concurrency conflicts and delete scope are enforced', async () => {
    const conflicted = (await client.callTool({
      name: 'edit_chart',
      arguments: { id: chartId, expected_version: 9999, ops: [{ type: 'set', cells: [[1, 1, 'red']] }] },
    })) as any;
    expect(conflicted.isError).toBe(true);
    const conflictText = textOf(conflicted);
    expect(conflictText).toContain('Version conflict');
    expect(conflictText).toContain('current v');

    const deniedDelete = (await client.callTool({ name: 'delete_chart', arguments: { id: chartId } })) as any;
    expect(deniedDelete.isError).toBe(true);
    expect(textOf(deniedDelete)).toContain('"delete"');
  });

  test('draft branch tools create, edit, diff and merge', async () => {
    const created = textOf(
      (await client.callTool({ name: 'create_draft', arguments: { chart_id: chartId, name: 'MCP draft' } })) as any,
    );
    expect(created).toContain('Created draft "MCP draft"');
    const draftId = /\(([^)]+)\)/.exec(created)![1]!;

    const edited = textOf(
      (await client.callTool({
        name: 'edit_draft',
        arguments: { id: draftId, ops: [{ type: 'set', cells: [[1, 1, 'red']] }], note: 'mcp draft edit' },
      })) as any,
    );
    expect(edited).toContain('draft v2');

    const diff = textOf((await client.callTool({ name: 'diff_draft', arguments: { id: draftId } })) as any);
    expect(diff).toContain('Changed cells');

    const listed = textOf((await client.callTool({ name: 'list_drafts', arguments: { chart_id: chartId } })) as any);
    expect(listed).toContain(draftId);

    const render = (await client.callTool({ name: 'render_draft', arguments: { id: draftId, cell_size: 12 } })) as any;
    expect((render.content ?? []).some((c: any) => c.type === 'image' && c.mimeType === 'image/png')).toBe(true);

    const detail = textOf((await client.callTool({ name: 'get_draft', arguments: { id: draftId } })) as any);
    const chartVersion = Number(/current chart v(\d+)/.exec(detail)![1]);
    const merged = textOf(
      (await client.callTool({
        name: 'merge_draft',
        arguments: { id: draftId, draft_version: 2, chart_version: chartVersion },
      })) as any,
    );
    expect(merged).toContain('now chart v');

    // discard requires delete scope (this key is read+write)
    const discardDenied = (await client.callTool({ name: 'discard_draft', arguments: { id: draftId } })) as any;
    expect(discardDenied.isError).toBe(true);
    expect(textOf(discardDenied)).toContain('"delete"');
  });

  test('detect_repeats and split_repeats split copies into layers', async () => {
    const created = textOf(
      (await client.callTool({
        name: 'create_chart',
        arguments: {
          title: 'MCP Repeats',
          craft: 'pixel',
          width: 6,
          height: 2,
          palette: [
            { id: 'a', name: 'A', hex: '#111111', symbol: 'A' },
            { id: 'b', name: 'B', hex: '#22aa22', symbol: 'B' },
            { id: 'c', name: 'C', hex: '#cc3333', symbol: 'C' },
            { id: 'd', name: 'D', hex: '#3355cc', symbol: 'D' },
          ],
        },
      })) as any,
    );
    const id = /id: ([a-z0-9-]+)/.exec(created)![1]!;
    const cells: Array<[number, number, string]> = [];
    const rows = [
      ['a', 'b', 'a', 'b', 'a', 'b'],
      ['c', 'd', 'c', 'd', 'c', 'd'],
    ];
    rows.forEach((row, r) => row.forEach((color, c) => cells.push([r + 1, c + 1, color])));
    const drawn = textOf(
      (await client.callTool({
        name: 'edit_chart',
        arguments: { id, ops: [{ type: 'set', cells }] },
      })) as any,
    );
    expect(drawn).toContain('Applied 1 op(s)');

    const detected = textOf(
      (await client.callTool({ name: 'detect_repeats', arguments: { id } })) as any,
    );
    expect(detected).toContain('Motif: 2 wide × 2 tall');
    expect(detected).toContain('3 across × 1 down = 3 copies');
    expect(detected).toContain('Splittable: yes');

    const split = textOf(
      (await client.callTool({ name: 'split_repeats', arguments: { id } })) as any,
    );
    expect(split).toContain('Split into 3 layers');
    expect(split).toContain('Layers (bottom→top):');
    expect(split).toContain('Copy 1');
    expect(split).toContain('Copy 2');
    expect(split).toContain('Copy 3');

    const none = textOf(
      (await client.callTool({ name: 'detect_repeats', arguments: { id } })) as any,
    );
    expect(none).toContain('No repeating pattern found');
  });

  test('errors are reported cleanly', async () => {
    const missing = (await client.callTool({ name: 'get_chart', arguments: { id: 'nope' } })) as any;
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain('not found');

    const badCell = (await client.callTool({ name: 'draw_cells', arguments: { id: chartId, cells: [{ row: 99, col: 1, color: 'red' }] } })) as any;
    expect(badCell.isError).toBe(true);
    expect(textOf(badCell)).toContain('outside');
  });
});
