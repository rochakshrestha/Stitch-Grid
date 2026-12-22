import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createApi, type Api } from '../../api/src/app.ts';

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

beforeAll(async () => {
  mkdirSync(outDir, { recursive: true });
  api = createApi({ dbPath: ':memory:', serveWeb: false });
  api.app.listen(0);
  const port = (api.app.server as { port: number }).port;
  transport = new StdioClientTransport({
    command: process.execPath,
    args: ['run', resolve(import.meta.dir, '../src/index.ts')],
    env: { ...process.env, STITCHGRID_API_URL: `http://localhost:${port}` },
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
      'list_versions',
      'restore_version',
      'delete_chart',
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

  test('errors are reported cleanly', async () => {
    const missing = (await client.callTool({ name: 'get_chart', arguments: { id: 'nope' } })) as any;
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toContain('not found');

    const badCell = (await client.callTool({ name: 'draw_cells', arguments: { id: chartId, cells: [{ row: 99, col: 1, color: 'red' }] } })) as any;
    expect(badCell.isError).toBe(true);
    expect(textOf(badCell)).toContain('outside');
  });
});
