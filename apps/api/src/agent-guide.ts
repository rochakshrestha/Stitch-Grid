import { CRAFT_LIST } from '@stitchgrid/core';

/**
 * A single Markdown document that tells an AI agent everything it needs to get
 * started with this StitchGrid instance: base URL, REST quick start, MCP setup,
 * conventions and the full tool/endpoint list.
 */
export function agentGuide(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  const crafts = CRAFT_LIST.map(
    (c) => `- \`${c.id}\` — ${c.name} (default ${c.defaultSize.width}×${c.defaultSize.height})`,
  ).join('\n');

  return `# StitchGrid — agent quickstart

> StitchGrid is an agent-native pattern studio for pixel art, cross-stitch, fuse beads and diamond painting.
> Charts are plain grids editable through a REST API and a stdio MCP server. Every mutation is atomic and versioned.

- **Base URL:** ${base}
- **This guide:** ${base}/llms.txt (also ${base}/agent.md)
- **Web editor:** ${base}/
- **API reference (Scalar):** ${base}/docs
- **OpenAPI JSON:** ${base}/docs/json
- **Health check:** ${base}/api/health

## Quick start (REST)

1. Pick a craft (\`GET ${base}/api/crafts\`):
${crafts}
2. Create a chart:
   \`\`\`bash
   curl -s -X POST ${base}/api/charts \\
     -H 'content-type: application/json' \\
     -d '{"title":"Sunset fox","craft":"pixel","width":24,"height":24}'
   \`\`\`
   The response includes \`id\` and a default \`palette\`.
3. Draw with an op batch (\`POST ${base}/api/charts/{id}/ops\`):
   \`\`\`bash
   curl -s -X POST ${base}/api/charts/{id}/ops \\
     -H 'content-type: application/json' \\
     -d '{"ops":[{"type":"stamp","row":2,"col":2,"pattern":[".RR.","RRRR","RRRR",".RR."],"mapping":{"R":"red"}}]}'
   \`\`\`
4. Look at the result:
   - PNG: \`GET ${base}/api/charts/{id}/render?cellSize=28&title=1\`
   - SVG: \`GET ${base}/api/charts/{id}/render?format=svg\`
   - ASCII map: \`GET ${base}/api/charts/{id}/ascii\`
5. Export the pattern sheet:
   \`GET ${base}/api/charts/{id}/instructions?format=markdown\` (\`text\` or \`json\` also work)

## Bulk import: symbol grids, cells matrices & images

- **One-shot grid import (no numeric indices).** \`POST ${base}/api/charts/import\` — or \`POST ${base}/api/charts\` — accepts \`rows\` as symbol-grid strings (one equal-length string per row) plus optional \`palette\` and \`mapping\`; width/height are inferred. Characters resolve from \`mapping\` first, then palette symbols / ids; \`.\` and space are empty.
  \`\`\`bash
  curl -s -X POST ${base}/api/charts/import \\
    -H 'content-type: application/json' \\
    -d '{"title":"Mug","craft":"pixel","palette":[{"name":"Tan","hex":"#d2a679","symbol":"T"},{"name":"Brown","hex":"#5b3a29","symbol":"D"}],"rows":["DD..DD","DTTTTD","DDDDDD"]}'
  \`\`\`
  You can also pass \`cells\` as a numeric rows × cols matrix (\`-1\` = empty, otherwise palette index) instead of \`rows\`.
- **Replace an existing chart's grid** with \`PUT ${base}/api/charts/{id}/state\` using either \`rows\` or \`cells\` (plus optional \`palette\`, \`note\`). The old state stays in version history.
- **Image → pattern preview.** \`POST ${base}/api/import/image\` accepts a multipart upload (\`-F file=@mockup.png\`) or JSON \`{ "image": "data:image/png;base64,..." }\` (base64 or data URL; PNG/JPG/WebP/GIF/TIFF). It decodes the image, finds or applies the grid, detects dominant colors (or quantizes into your \`palette\`), turns background pixels into empty cells and returns \`{ width, height, grid, palette, cells, symbolRows, background, stats }\`. Add \`includePreview: true\` to also get \`previewPng\` (a \`data:image/png;base64,...\` URL). Useful options:
  - Grid controls (pixels; omit to auto-detect): \`offsetX\`, \`offsetY\`, \`cellWidth\`, \`cellHeight\`, and \`cols\`/\`width\`, \`rows\`/\`height\` (or nest them under \`grid\`). Cell size may be fractional (e.g. \`9.64\`).
  - Sampling: \`sample: "majority"\` (area vote, default) or \`"center"\` (nearest pixel at the cell centre).
  - Colors: \`maxColors\` (default 12) or a target \`palette: [{name, hex, symbol?}]\`.
  - Background: \`background: "auto"\` (default, border color → empty), \`"none"\`, or a hex like \`"#ffffff"\`; \`backgroundTolerance\` (0–442, default 36). Transparent pixels are always empty.
  - Region crop: \`crop: {x, y, width, height}\` in source pixels — import just one part of a mockup (e.g. only the cap body or only the cuff).
  - Yarn swatch / gauge: \`gauge: { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? }\` (e.g. 10 × 10 cm = 21 stitches × 30 rows) converts the grid into finished centimetres; responses and instructions include \`finishedSize\`.
  \`\`\`bash
  # preview a PNG (dry run — nothing saved)
  curl -s -X POST ${base}/api/import/image -F file=@mockup.png -F maxColors=12 -F sample=majority -F includePreview=true
  # create a finished chart in one call
  curl -s -X POST ${base}/api/charts/import -F craft=pixel -F title="Mockup cap" -F file=@mockup.png -F maxColors=12
  \`\`\`
- **One-shot image import.** Send the same image/grid/sampling/color/background/crop fields to \`POST ${base}/api/charts/import\` with \`craft\` (and optional \`title\`) to create a finished chart whose version 1 already contains the imported artwork. Alternatively save the preview response with \`POST /api/charts\` using \`{ craft, palette, cells }\`.
- **MCP tools:** \`import_grid\` creates a chart from \`rows\` or \`cells\` in one call; \`import_image\` reads a local \`file_path\` (or \`image_base64\`), supports \`width\`/\`height\`/\`offset_x\`/\`offset_y\`/\`cell_width\`/\`cell_height\`/\`sample\`/\`max_colors\`/\`palette\`/\`background\`/\`crop\`, and returns a preview PNG. Call it with \`dry_run: true\` first to check the grid overlay and palette without saving, then with \`dry_run: false\` to create the chart. For multi-gauge mockups, \`import_project\` proposes parts (crops, grids, palettes, stitch counts) with \`dry_run: true\` and saves them as one project with \`dry_run: false\` (optionally passing adjusted \`parts\`); \`list_projects\`, \`get_project\` and \`edit_project\` manage projects and atomic multi-part edits.

## Multi-part projects (cap body + cuff, etc.)

Mockups sometimes stack bands with **different stitch gauges** (e.g. a 50-column cap body above an 80-column cuff — a 5:8 pitch ratio). A single grid cannot represent both without distorting stitches, so StitchGrid models them as a **project** with **parts**: each part is a normal chart with its own grid, palette, cells, version history and tools, plus a placement box in shared project pixels.

1. **Propose parts** from an image: call \`POST ${base}/api/import/image\` with \`proposeParts: true\` (multipart or JSON). Besides the usual single-grid preview it returns \`parts[]\`: detected horizontal bands with \`crop: {x,y,width,height}\`, \`grid\`, \`width\`, \`height\`, \`palette\`, \`cells\`, \`symbolRows\`, \`stats\` and \`confidence\`. Review/adjust crops, grids and labels before saving.
2. **Save as a project**: \`POST ${base}/api/projects\` with \`{ title, craft?, sourceWidth?, sourceHeight?, parts: [ { label, placement: {x,y,width,height}, chart: { craft?, palette?, cells?|rows?, width?, height? } } | { label, placement, chartId } ] }\`. Inline parts are created atomically; existing charts can be attached by \`chartId\` (a chart can belong to only one project).
3. **Edit a part separately**: use all the normal chart endpoints/tools with the part's chart id (\`POST /api/charts/{chartId}/ops\`, render, instructions, versions…).
4. **Edit parts together (composite)**: \`POST ${base}/api/projects/{id}/ops\` with \`{ ops: [ { part: "<chartId or label>", ...chartOp }, ... ], note? }\`. Ops are validated then applied atomically across parts in one transaction; each affected part gets a new version and the project version increments.
5. **Inspect / arrange / render**:
   - \`GET ${base}/api/projects\` — summaries with per-part and total stitch counts
   - \`GET ${base}/api/projects/{id}\` — full parts (placement + charts + totals)
   - \`PATCH ${base}/api/projects/{id}\` — rename \`{ title }\`
   - \`POST ${base}/api/projects/{id}/parts\` — add a part; \`PATCH ${base}/api/projects/{id}/parts/{chartId}\` — relabel/move (\`{ label?, placement? }\`); \`DELETE …/parts/{chartId}\` — detach (add \`?deleteChart=1\` to delete the chart)
   - \`DELETE ${base}/api/projects/{id}\` — delete project + part charts (add \`?keepCharts=1\` to keep charts standalone)
   - \`GET ${base}/api/projects/{id}/render\` — composite PNG/SVG at true physical scale (\`format\`, \`width\`, \`grid=1\`, \`labels=1\`, \`background\`, \`download=1\`)
   - \`GET ${base}/api/projects/{id}/instructions\` — written instructions for every part plus totals and finished sizes (\`format=markdown|text|json\`)
   - Project gauge: pass \`gauge: { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? }\` on \`POST /api/projects\` / \`PATCH /api/projects/{id}\` (or per-part \`gauge\` on inline charts). Parts inherit the project gauge unless they set their own; each part reports \`gauge\` and \`finishedSize\`.

## Conventions

- Coordinates are **1-based**: row 1, col 1 is the top-left cell. Rows go down, columns go right.
- Colors can be referenced by palette \`id\` (e.g. \`"blue"\`), palette symbol (e.g. \`"B"\`) or hex (e.g. \`"#1e88e5"\`).
- In \`stamp\` patterns, \`.\` and spaces are transparent; other characters resolve from \`mapping\` first, then palette symbol/id/hex. Patterns are clipped at grid edges.
- A batch of ops is applied atomically: if any op fails, nothing changes. Every successful mutation increments \`version\` and stores a snapshot.
- Erase a cell with \`null\` in a \`set\` cell, or use \`clear\`.

## Ops (\`POST /api/charts/{id}/ops\` body: \`{ "ops": [...], "note"?: string }\`)

- \`{"type":"set","cells":[[row,col,"color|null"], ...]}\`
- \`{"type":"rect","row1":1,"col1":1,"row2":5,"col2":5,"color":"blue","outline":false}\`
- \`{"type":"fill","row":3,"col":4,"color":"blue"}\`
- \`{"type":"line","row1":1,"col1":1,"row2":8,"col2":8,"color":"blue"}\`
- \`{"type":"clear","row1":1,"col1":1,"row2":4,"col2":4}\`
- \`{"type":"stamp","row":3,"col":4,"pattern":["x.x",".x."],"mapping":{"x":"red"}}\`
- \`{"type":"replaceColor","from":"red","to":"blue"}\`
- \`{"type":"swapColors","a":"red","b":"blue"}\`
- \`{"type":"shift","dRow":1,"dCol":-1}\`
- \`{"type":"flip","axis":"horizontal"}\` (or \`"vertical"\`)
- \`{"type":"moveRegion","row1":8,"col1":5,"row2":13,"col2":9,"dRow":0,"dCol":4,"copy":false}\`
- \`{"type":"flipRegion","row1":8,"col1":5,"row2":13,"col2":9,"axis":"horizontal"}\`
- \`{"type":"rotateRegion","row1":8,"col1":5,"row2":13,"col2":9,"direction":"cw"}\` (or \`"ccw"\`)
- \`{"type":"resize","width":30,"height":30,"offsetRow":0,"offsetCol":0}\`
- \`{"type":"paletteAdd","color":{"name":"Teal","hex":"#0d9488"}}\`
- \`{"type":"paletteUpdate","id":"teal","hex":"#00bcd4"}\`
- \`{"type":"paletteRemove","id":"teal"}\`

## REST endpoints

- \`GET /api/health\` — health check
- \`GET /api/crafts\` — crafts, default sizes, default palettes
- \`GET /api/charts\` — list charts (newest first)
- \`POST /api/charts\` — create \`{ title?, craft, width?, height?, palette?, cells?, rows?, mapping?, note?, gauge? }\` (blank, cells matrix, or symbol-grid rows; \`gauge\` gives finished cm sizes)
- \`POST /api/charts/import\` — one-shot create from an image (multipart \`file\` or JSON base64 \`image\`) or from \`rows\`/\`cells\`; returns a finished chart
- \`POST /api/import/image\` — preview an image → pattern conversion without saving (grid, sampling, palette, background, crop options; \`includePreview\` adds \`previewPng\`)
- \`GET /api/charts/{id}\` — full chart (palette + cells matrix + version)
- \`PATCH /api/charts/{id}\` — rename and/or set swatch gauge: \`{ title?, gauge? }\` (send \`gauge: null\` to clear)
- \`DELETE /api/charts/{id}\` — delete chart + history
- \`POST /api/charts/{id}/ops\` — apply an atomic batch of ops
- \`PUT /api/charts/{id}/state\` — replace whole grid state (undo/redo, bulk import with \`cells\` or symbol-grid \`rows\`)
- \`GET /api/charts/{id}/render\` — PNG or SVG (\`format\`, \`cellSize\`, \`grid\`, \`symbols\`, \`numbers\`, \`legend\`, \`title\`, \`download\`, \`borderOpacity\` 0–1, \`borderWidth\` 0–8, \`gridOpacity\` 0–2). Add \`pageCols\`/\`pageRows\` to split printable pages; omit \`page\` to get a ZIP of all pages, or pass \`page=N\` for one page image (page captions keep global row/column numbers).
- \`GET /api/charts/{id}/instructions\` — written instructions (\`format=markdown|text|json\`)
- \`GET /api/charts/{id}/ascii\` — token-friendly ASCII map + legend
- \`GET /api/charts/{id}/versions\` — version snapshots
- \`POST /api/charts/{id}/restore/{version}\` — restore a snapshot as a new version
- \`GET /api/projects\` — list multi-part projects (per-part + total stitch counts, gauge and finished sizes)
- \`POST /api/projects\` — create a project from inline parts and/or attached \`chartId\`s with placement boxes
- \`GET /api/projects/{id}\` / \`PATCH /api/projects/{id}\` / \`DELETE /api/projects/{id}\` — get, rename, delete (default deletes part charts; \`keepCharts=1\` detaches)
- \`POST /api/projects/{id}/parts\` / \`PATCH /api/projects/{id}/parts/{chartId}\` / \`DELETE /api/projects/{id}/parts/{chartId}\` — add, relabel/move, detach parts
- \`POST /api/projects/{id}/ops\` — atomic multi-part ops (each op has a \`part\` selector: chart id or label)
- \`GET /api/projects/{id}/render\` — composite PNG/SVG of all parts at true physical scale (\`format\`, \`width\`, \`grid\`, \`labels\`, \`background\`, \`download\`)
- \`GET /api/projects/{id}/instructions\` — per-part instructions + project totals (\`format=markdown|text|json\`)

## MCP server (stdio)

The MCP server is a thin client over this REST API. Point it at this instance:

\`\`\`json
{
  "mcpServers": {
    "stitchgrid": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/stitch-grid/apps/mcp/src/index.ts"],
      "env": { "STITCHGRID_API_URL": "${base}" }
    }
  }
}
\`\`\`

Claude Code one-liner:

\`\`\`bash
claude mcp add stitchgrid -e STITCHGRID_API_URL=${base} -- bun run /absolute/path/to/stitch-grid/apps/mcp/src/index.ts
\`\`\`

The server ships 22 tools: \`list_crafts\`, \`create_chart\`, \`list_charts\`, \`get_chart\`, \`draw_cells\`, \`fill_region\`, \`draw_rect\`, \`draw_line\`, \`stamp_pattern\`, \`edit_chart\`, \`transform_region\`, \`import_grid\`, \`import_image\`, \`import_project\`, \`list_projects\`, \`get_project\`, \`edit_project\`, \`render_chart\`, \`get_instructions\`, \`list_versions\`, \`restore_version\`, \`delete_chart\`, plus a \`design-chart\` prompt.

Recommended agent loop: create chart (or \`import_grid\` / \`import_image\` from existing artwork) → stamp/draw → \`render_chart\` (returns the PNG so the agent can see it) → inspect and fix → \`get_instructions\` → export.
`;
}
