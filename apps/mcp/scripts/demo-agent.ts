/**
 * Live demo of the agent workflow over MCP (stdio):
 * connects a real MCP client to apps/mcp, creates a chart, stamps ASCII pixel art,
 * adds details, renders the PNG back to "look" at it, and writes the pattern sheet.
 *
 *   bun run demo        (API must be running: bun run dev:api)
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '../../..');
const exportsDir = resolve(root, 'exports');
mkdirSync(exportsDir, { recursive: true });

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ['run', resolve(root, 'apps/mcp/src/index.ts')],
  env: { ...process.env, STITCHGRID_API_URL: process.env.STITCHGRID_API_URL ?? 'http://localhost:3001' },
  stderr: 'inherit',
});
const client = new Client({ name: 'stitchgrid-demo-agent', version: '0.1.0' });
await client.connect(transport);

const textOf = (r: any) => (r.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');

const tools = await client.listTools();
console.log(`Connected to StitchGrid MCP — ${tools.tools.length} tools available: ${tools.tools.map((t) => t.name).join(', ')}\n`);

// 1) Create a chart: a pixel-art sunset over hills (16×16)
const created = await client.callTool({
  name: 'create_chart',
  arguments: { title: 'Sunset over the Hills', craft: 'pixel', width: 16, height: 16 },
});
const id = /id: ([a-z0-9-]+)/.exec(textOf(created))![1]!;
console.log(textOf(created).split('\n').slice(0, 3).join('\n'), '\n');

// 2) Plan as ASCII art and stamp it (mapping chars → palette ids)
const sky = [
  'OOOOOOOOOOOOOOOO',
  'OYYYYYYYYYYYYYYO',
  'OYYYYYYYYYYYYYYO',
  'OYYYYYYKKYYYYYYO',
  'OYYYYYKKKKYYYYYO',
  'OYYYYKKKKKKYYYYO',
  'OYYYYKKKKKKYYYYO',
  'OYYYYYKKKKYYYYYO',
  'OYYYYYYKKYYYYYYO',
  'OYYYYYYYYYYYYYYO',
  'OOOOOOOOOOOOOOOO',
];
const hills = [
  '.....GGGG.......',
  '...GGGGGGGG..GG.',
  '..GGGGGGGGGGGGG.',
  '.GGGGGGGGGGGGGGG',
  'GGGGGGGGGGGGGGGG',
];
const stamped = await client.callTool({
  name: 'stamp_pattern',
  arguments: {
    id,
    row: 3,
    col: 1,
    pattern: [...sky, ...hills],
    mapping: { O: 'orange', Y: 'yellow', K: 'red', G: 'green' },
    note: 'Sunset over hills',
  },
});
console.log(textOf(stamped).split('\n')[0]);

// 3) Add a little detail: a bird silhouette flying across the sunset
const detail = await client.callTool({
  name: 'draw_cells',
  arguments: {
    id,
    cells: [
      { row: 5, col: 12, color: 'black' },
      { row: 5, col: 14, color: 'black' },
      { row: 6, col: 13, color: 'black' },
      { row: 12, col: 2, color: 'black' },
      { row: 12, col: 15, color: 'black' },
    ],
    note: 'Birds + tree trunks',
  },
});
console.log(textOf(detail).split('\n')[0]);

// 4) Look at the rendered PNG (the agent receives an image block)
const pngPath = resolve(exportsDir, 'sunset-over-the-hills.png');
const rendered = (await client.callTool({
  name: 'render_chart',
  arguments: { id, cellSize: 28, title: true, legend: true, saveTo: pngPath },
})) as any;
const image = rendered.content.find((c: any) => c.type === 'image');
console.log(`render_chart → received ${image ? Math.round(image.data.length / 1024) : 0} KB image (base64)`, '·', textOf(rendered).split('\n').join(' | '));

// 5) Write the pattern sheet
const sheet = await client.callTool({ name: 'get_instructions', arguments: { id, format: 'markdown' } });
console.log(`get_instructions → ${textOf(sheet).split('\n').length} lines of markdown\n`);
console.log(`Chart id: ${id}  ·  web editor: http://localhost:5173/charts/${id}  ·  PNG: ${pngPath}`);

await client.close();
