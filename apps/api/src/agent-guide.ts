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

> StitchGrid is an agent-native pattern studio for pixel art, cross-stitch, fuse beads, diamond painting, knitting and crochet.
> Charts are plain grids editable through a REST API and an MCP server (Streamable HTTP at \`/mcp\` or stdio). Every mutation is atomic and versioned.

- **Base URL:** ${base}
- **MCP endpoint (Streamable HTTP):** ${base}/mcp
- **This guide:** ${base}/llms.txt (also ${base}/agent.md)
- **Web studio (signed-in):** ${base}/ (public overview homepage: ${base}/?view=home)
- **Feature guide & shortcuts:** ${base}/features
- **Profile, Agents & MCP, API keys, paired clients & Trash:** ${base}/profile (\`?section=agents\`, \`?section=keys\`, \`?section=clients\`, \`?section=trash\`)
- **API reference (Scalar):** ${base}/docs
- **OpenAPI JSON:** ${base}/docs/json
- **Health check:** ${base}/api/health
- **Auth:** data routes require a session cookie from \`POST /api/auth/login\` (create an account first with \`POST /api/auth/register\`, which returns a generic response) or an API key via \`Authorization: Bearer <key>\`. API keys are **scoped** (\`read\`, \`write\`, \`delete\`, \`ai\`, \`plugins\`; default \`read+write\`, default 90-day expiry), can optionally be limited to specific chart ids (\`chartIds\`), and **cannot manage keys/clients or change passwords** — a browser session must create/rotate/revoke keys via \`/api/auth/api-keys\`. \`GET /api/auth/me\` returns the current user. Devices/agents can instead pair via the device-code flow (\`POST /api/auth/device/code\` → user approves at \`/?pair=CODE\` → \`POST /api/auth/device/token\` returns a short-lived access token + rotating refresh token; see \`bun run pair\`).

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
3. Read the chart version (\`GET ${base}/api/charts/{id}\` → \`version\` or \`ETag\`) and draw with a version-guarded op batch (\`If-Match: "<version>"\` header or \`expectedVersion\` in the body):
   \`\`\`bash
   curl -s -X POST ${base}/api/charts/{id}/ops \\
     -H 'content-type: application/json' \\
     -d '{"ops":[{"type":"stamp","row":2,"col":2,"pattern":[".RR.","RRRR","RRRR",".RR."],"mapping":{"R":"red"}}]}'
   \`\`\`
4. Look at the result:
   - PNG: \`GET ${base}/api/charts/{id}/render?cellSize=28&title=1\`
   - SVG: \`GET ${base}/api/charts/{id}/render?format=svg\` (add \`layout=stitchfiddle\` for Stitch Fiddle-style layered SVG: \`<g id="Grid">\` rects + highlights + rulers, re-importable)
   - PDF: \`GET ${base}/api/charts/{id}/render?format=pdf&title=1\` (vector; multi-page with \`pageCols\`/\`pageRows\`)
   - ASCII map: \`GET ${base}/api/charts/{id}/ascii\`
5. Export the pattern sheet:
   \`GET ${base}/api/charts/{id}/instructions?format=markdown\` (\`text\` or \`json\` also work)
6. Take the chart offline:
   \`GET ${base}/api/charts/{id}/offline?download=1\` returns a single self-contained HTML file with the chart, legend, written rows and an interactive Make mode. It makes no network requests and works from \`file://\`; progress is saved in the browser's \`localStorage\`.

## Bulk import: symbol grids, cells matrices & images

- **One-shot grid import (no numeric indices).** \`POST ${base}/api/charts/import\` — or \`POST ${base}/api/charts\` — accepts \`rows\` as symbol-grid strings (one equal-length string per row) plus optional \`palette\` and \`mapping\`; width/height are inferred. Characters resolve from \`mapping\` first, then palette symbols / ids; \`.\` and space are empty.
  \`\`\`bash
  curl -s -X POST ${base}/api/charts/import \\
    -H 'content-type: application/json' \\
    -d '{"title":"Mug","craft":"pixel","palette":[{"name":"Tan","hex":"#d2a679","symbol":"T"},{"name":"Brown","hex":"#5b3a29","symbol":"D"}],"rows":["DD..DD","DTTTTD","DDDDDD"]}'
  \`\`\`
  You can also pass \`cells\` as a numeric rows × cols matrix (\`-1\` = empty, otherwise palette index) instead of \`rows\`.
- **Replace an existing chart's grid** with \`PUT ${base}/api/charts/{id}/state\` using either \`rows\` or \`cells\` (plus optional \`palette\`, \`note\`). The old state stays in version history.
- **Image / Stitch Fiddle SVG → pattern preview.** \`POST ${base}/api/import/image\` accepts a multipart upload (\`-F file=@mockup.png\` or \`-F file=@chart.svg\`) or JSON \`{ "image": "data:image/png;base64,..." }\` (base64 or data URL; PNG/JPG/WebP/GIF/TIFF or SVG). Stitch Fiddle SVG exports with a \`<g id="Grid">\` cell-rect layer are parsed directly for exact cells and colors — margins, ruler numbers and grid highlights are ignored; near-identical fills are merged. Raster images are decoded and analyzed with a detected/applied grid, dominant colors (or quantization into your \`palette\`), background removal and empty cells. Returns \`{ width, height, grid, palette, cells, symbolRows, background, stats }\`. Add \`includePreview: true\` to also get \`previewPng\` (a \`data:image/png;base64,...\` URL). Useful options:
  - Grid controls (pixels; omit to auto-detect): \`offsetX\`, \`offsetY\`, \`cellWidth\`, \`cellHeight\`, and \`cols\`/\`width\`, \`rows\`/\`height\` (or nest them under \`grid\`). Cell size may be fractional (e.g. \`9.64\`).
  - Sampling: \`sample: "majority"\` (area vote, default) or \`"center"\` (nearest pixel at the cell centre).
  - Colors: \`maxColors\` (default 12) or a target \`palette: [{name, hex, symbol?}]\`.
  - Background: \`background: "auto"\` (default, border color → empty), \`"none"\`, or a hex like \`"#ffffff"\`; \`backgroundTolerance\` (0–442, default 36). Transparent pixels are always empty.
  - Tile cleanup & diagnostics: pass \`snapToTile: true\` to auto-regularize repeating motifs across all detected horizontal bands (main body, checker stripes, cuffs), returned in \`diagnostics.bandTiles\`. Inspect \`diagnostics.warnings[]\` for row-range hints (\`half_cell_offset\`, \`shifted_band\`, \`tile_detected\`, \`off_grid_band\`, \`low_confidence_cells\`) and \`suggestedFlags\`.
  - Region crop: \`crop: {x, y, width, height}\` in source pixels — import just one part of a mockup (e.g. only the cap body or only the cuff).
  - Yarn swatch / gauge: \`gauge: { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? }\` (e.g. 10 × 10 cm = 21 stitches × 30 rows) converts the grid into finished centimetres; responses and instructions include \`finishedSize\`.
  \`\`\`bash
  # preview a PNG (dry run — nothing saved)
  curl -s -X POST ${base}/api/import/image -F file=@mockup.png -F maxColors=12 -F sample=majority -F includePreview=true
  # import a Stitch Fiddle SVG export directly (exact Grid layer)
  curl -s -X POST ${base}/api/charts/import -F craft=cross-stitch -F title="Purple sun" -F file=@chart.svg
  # create a finished chart in one call from a PNG
  curl -s -X POST ${base}/api/charts/import -F craft=pixel -F title="Mockup cap" -F file=@mockup.png -F maxColors=12
  \`\`\`
- **One-shot image import.** Send the same image/grid/sampling/color/background/crop fields to \`POST ${base}/api/charts/import\` with \`craft\` (and optional \`title\`) to create a finished chart whose version 1 already contains the imported artwork. Alternatively save the preview response with \`POST /api/charts\` using \`{ craft, palette, cells }\`.
- **MCP tools:** \`import_grid\` creates a chart from \`rows\` or \`cells\` in one call; \`import_image\` reads a local \`file_path\` (or \`image_base64\`; PNG/JPG/WebP/GIF/TIFF or Stitch Fiddle SVG), supports \`width\`/\`height\`/\`offset_x\`/\`offset_y\`/\`cell_width\`/\`cell_height\`/\`sample\`/\`max_colors\`/\`palette\`/\`background\`/\`crop\`, and returns a preview PNG. Call it with \`dry_run: true\` first to check the grid overlay and palette without saving, then with \`dry_run: false\` to create the chart. For multi-gauge mockups, \`import_project\` proposes parts (crops, grids, palettes, stitch counts) with \`dry_run: true\` and saves them as one project with \`dry_run: false\` (optionally passing adjusted \`parts\`); \`list_projects\`, \`get_project\` and \`edit_project\` manage projects and atomic multi-part edits.

## Projects (group charts and/or garments)

Projects are containers for related work. They can group **charts** (as composite "parts", each with its own grid, palette, cells, version history and placement box in shared project pixels) and/or **standalone Garment Studio projects**. A chart or garment belongs to at most one project. Projects can start empty or be created with existing \`chartId\`s / \`garmentIds\` with placement boxes.

Use projects for multi-gauge mockups, an outfit (sweater garment + hat chart + companion charts), or any grouping you want to organize together.

1. **Propose parts** from an image: call \`POST ${base}/api/import/image\` with \`proposeParts: true\` (multipart or JSON). Besides the usual single-grid preview it returns \`parts[]\`: horizontal sections separated by stitch-pitch shifts or phase/half-cell-offset motif bands, each with \`crop: {x,y,width,height}\`, \`grid\`, \`width\`, \`height\`, \`palette\`, \`cells\`, \`symbolRows\`, \`diagnostics\`, \`stats\` and \`confidence\`. Review/adjust crops, grids and labels before saving.
2. **Save as a project**: \`POST ${base}/api/projects\` with \`{ title, craft?, sourceWidth?, sourceHeight?, parts: [ { label, placement: {x,y,width,height}, chart: { craft?, palette?, cells?|rows?, width?, height? } } | { label, placement, chartId } ], garmentIds?: [garmentId] }\`. Inline parts are created atomically; existing charts can be attached by \`chartId\` and garments by \`garmentIds\` (each belongs to only one project). Both arrays are optional, so a project can start empty or contain only garments.
3. **Edit a part separately**: use all the normal chart endpoints/tools with the part's chart id (\`POST /api/charts/{chartId}/ops\`, render, instructions, versions…).
4. **Edit parts together (composite)**: \`POST ${base}/api/projects/{id}/ops\` with \`{ ops: [ { part: "<chartId or label>", ...chartOp }, ... ], note? }\`. Ops are validated then applied atomically across parts in one transaction; each affected part gets a new version and the project version increments.
5. **Inspect / arrange / render**:
   - \`GET ${base}/api/projects\` — summaries with per-part and total stitch counts
   - \`GET ${base}/api/projects/{id}\` — full parts (placement + charts + totals)
   - \`PATCH ${base}/api/projects/{id}\` — rename \`{ title }\`
   - \`POST ${base}/api/projects/{id}/parts\` — add a chart part; \`PATCH ${base}/api/projects/{id}/parts/{chartId}\` — relabel/move (\`{ label?, placement? }\`); \`DELETE …/parts/{chartId}\` — detach (add \`?deleteChart=1\` to delete the chart)
   - \`POST ${base}/api/projects/{id}/garments\` with \`{ garmentId }\` — attach an existing garment; \`DELETE ${base}/api/projects/{id}/garments/{garmentId}\` — detach it (the garment is kept)
   - \`DELETE ${base}/api/projects/{id}\` — delete project + part charts (add \`?keepCharts=1\` to keep charts standalone); attached garments are detached and kept
   - \`GET ${base}/api/projects/{id}/render\` — composite PNG/SVG at true physical scale (\`format\`, \`width\`, \`grid=1\`, \`labels=1\`, \`background\`, \`download=1\`)
   - \`GET ${base}/api/projects/{id}/instructions\` — written instructions for every part plus totals and finished sizes (\`format=markdown|text|json\`)
   - Project gauge: pass \`gauge: { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? }\` on \`POST /api/projects\` / \`PATCH /api/projects/{id}\` (or per-part \`gauge\` on inline charts). Parts inherit the project gauge unless they set their own; each part reports \`gauge\` and \`finishedSize\`.

## Conventions

- API/op coordinates are **1-based**: row 1, col 1 is the top-left cell. Rows go down, columns go right.
- **Printed chart numbering** (editor gutter, PNG/SVG/PDF renders, written rows) follows Stitch Fiddle: columns count right→left (column 1 is the rightmost column) and rows count bottom→top (row 1 is the bottom row). \`startCol\`/\`startRow\` set the number at that working edge.
- Colors can be referenced by palette \`id\` (e.g. \`"blue"\`), palette symbol (e.g. \`"B"\`) or hex (e.g. \`"#1e88e5"\`).
- In \`stamp\` patterns, \`.\` and spaces are transparent; other characters resolve from \`mapping\` first, then palette symbol/id/hex. Patterns are clipped at grid edges.
- A batch of ops is applied atomically: if any op fails, nothing changes. Every successful mutation increments \`version\` and stores a snapshot.
- Erase a cell with \`null\` in a \`set\` cell, or use \`clear\`.
- Knitting/crochet palette entries can carry \`stitch: { code, label?, consumes?, produces?, noStitch? }\` (e.g. \`k\` 1→1, \`yo\` 0→1, \`k2tog\` 2→1). Written instructions and \`GET /api/charts/{id}/check\` use this metadata.
- Charts accept optional \`pattern: { mode?: "flat"|"round"|"c2c", start?: "left"|"right", rowWord?: string, notes?: string }\` for written-instruction direction and C2C mode.

## Ops (\`POST /api/charts/{id}/ops\` body: \`{ "ops": [...], "note"?: string }\`)

- \`{"type":"set","cells":[[row,col,"color|null"], ...]}\`
- \`{"type":"rect","row1":1,"col1":1,"row2":5,"col2":5,"color":"blue","outline":false}\`
- \`{"type":"fill","row":3,"col":4,"color":"blue"}\` — flood fill; optional \`connectivity\` (4|8), \`mode\` ("connected"|"all"), \`matchColors\` (extra matching color ids), \`sampleAllLayers\` (visible composite boundary, target-layer write), and \`clip\` (rectangle or \`{cells:["row,col",...]}\`)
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
- \`{"type":"tileRegion","row1":1,"col1":1,"row2":4,"col2":4,"repeatCols":3,"repeatRows":2,"gapCols":0,"gapRows":0,"direction":"ltr"}\` — tile a section across/down (clipped at edges); \`direction\` is \`"ltr"\` (right, default) or \`"rtl"\` (left)
- \`{"type":"scaleRegion","row1":1,"col1":1,"row2":2,"col2":2,"factor":2}\` — double a section in place (each stitch → 2×2; canvas grows and outside content shifts). Use \`"factor":0.5\` to halve in place on the target layer (each 2×2 block → one sampled stitch, odd sides round up; leftover cells in the section are cleared to empty, chart size stays the same). Pass \`"toNewLayer":true\` to put the scaled result on a new active layer above the source and preserve the original design (double pads the canvas only if needed; halve keeps the chart size)
- \`{"type":"resize","width":30,"height":30,"offsetRow":0,"offsetCol":0}\`
- \`{"type":"paletteAdd","color":{"name":"Teal","hex":"#0d9488","stitch":{"code":"k","consumes":1,"produces":1}}}\`
- \`{"type":"paletteUpdate","id":"teal","hex":"#00bcd4","stitch":{"code":"k2tog","consumes":2,"produces":1}}\` (send \`"stitch": null\` to clear stitch metadata)
- \`{"type":"paletteRemove","id":"teal"}\`
- \`{"type":"layerAdd","name":"Details"}\` — add a blank layer on top and make it active
- \`{"type":"layerDuplicate","id":"base","name":"Base copy"}\` — duplicate a layer above itself and make the copy active
- \`{"type":"layerRename","id":"base","name":"Background"}\`
- \`{"type":"layerUpdate","id":"base","visible":false}\` — show/hide or lock/unlock (\`visible\`, \`locked\`)
- \`{"type":"layerRemove","id":"layer-2"}\` — remove a layer (the last layer cannot be removed)
- \`{"type":"layerReorder","id":"layer-2","toIndex":0}\` — reorder in the bottom-to-top stack
- \`{"type":"layerActivate","id":"layer-2"}\` — set the active layer
- \`{"type":"layerGroupCreate","name":"Face","layerIds":["layer-2","layer-3"]}\` — group layers into a named folder (\`layerIds\` defaults to the active layer; grouped layers are kept contiguous)
- \`{"type":"layerGroupRename","id":"group-1","name":"Outline"}\` — rename a layer group
- \`{"type":"layerGroupAssign","id":"group-1","layerIds":["layer-4"]}\` — move layers into an existing group
- \`{"type":"layerGroupUnassign","layerIds":["layer-2"]}\` — remove layers from their group (pass \`id\` to target one group)
- \`{"type":"layerGroupRemove","id":"group-1"}\` — dissolve a group and keep its layers

## Layers

Charts have editable layers stored bottom-to-top. \`doc.cells\` (and all renders/exports/instructions) is always the flattened composite of **visible** layers (topmost non-empty cell wins; \`-1\` is transparent). Drawing ops (\`set\`, \`clear\`, \`rect\`, \`fill\`, \`line\`, \`stamp\`, \`replaceColor\`, \`swapColors\`, \`moveRegion\`, \`flipRegion\`, \`rotateRegion\`, \`tileRegion\`) target the active layer by default — pass \`"layerId":"..."\` to pick another layer or \`"allLayers":true\` to edit every layer. \`shift\`, \`flip\`, \`resize\` and \`scaleRegion\` with \`factor: 2\` apply to all layers (plus row/column insert/remove); \`scaleRegion\` with \`factor: 0.5\` edits only the target layer and keeps the chart size; \`toNewLayer:true\` reads the target layer and writes onto a new active layer without changing existing layers; palette changes remap every layer. Locked or hidden layers reject single-layer edits. Old charts without \`layers\` are treated as a single \`base\` layer. Switch the default target without a version snapshot via \`PATCH /api/charts/{id}\` with \`{"activeLayerId":"..."}\`. Layers can be organized into folders: \`layerGroups: [{ id, name }]\` plus per-layer \`groupId\`; grouped layers stay contiguous in the stack, and \`layerAdd\` accepts an optional \`groupId\` to create a layer inside an existing group. In the editor, selecting a layer or group highlights its coloured squares on the canvas.

## REST endpoints

- \`POST /api/auth/register\` / \`POST /api/auth/login\` / \`POST /api/auth/logout\` / \`GET /api/auth/me\` — accounts and session cookie
- \`GET/POST /api/auth/api-keys\` / \`DELETE /api/auth/api-keys/{id}\` / \`POST /api/auth/api-keys/{id}/rotate\` / \`POST /api/auth/api-keys/revoke-all\` / \`GET /api/auth/api-keys/{id}/activity\` — session-only key management: create scoped keys (\`scopes\`, \`chartIds\`, \`expiresInDays\`), list metadata (prefix, scopes, expiry, last-used IP/UA), rotate, revoke, audit recent requests
- \`POST /api/auth/device/code\` / \`POST /api/auth/device/token\` — OAuth-style device pairing (\`authorization_pending\` until approved; returns short-lived access token + rotating refresh token); \`GET /api/auth/device/lookup\`, \`POST /api/auth/device/approve\`, \`POST /api/auth/device/deny\`, \`GET /api/auth/clients\`, \`DELETE /api/auth/clients/{id}\`, \`POST /api/auth/clients/revoke-all\` — session-only approval & connected-clients management
- \`GET /api/health\` — health check
- \`GET /api/crafts\` — crafts, default sizes, default palettes
- \`GET /api/charts\` — list charts (newest first)
- \`POST /api/charts\` — create \`{ title?, craft, width?, height?, palette?, cells?, rows?, mapping?, note?, gauge?, pattern? }\` (blank, cells matrix, or symbol-grid rows; \`gauge\` gives finished cm sizes; \`pattern\` sets flat/round/c2c written-instruction mode)
- \`POST /api/charts/qr\` — create a QR chart from \`{ text, contentType?, title?, craft?, errorCorrection?, moduleSize?, quietZone?, leaveLightEmpty?, darkHex?, lightHex? }\`; returns the chart plus \`qr\` metadata
- \`POST /api/charts/import\` — one-shot create from an image or Stitch Fiddle SVG (multipart \`file\` or JSON base64 \`image\`) or from \`rows\`/\`cells\`; returns a finished chart
- \`POST /api/import/image\` — preview an image / Stitch Fiddle SVG → pattern conversion without saving (grid, sampling, palette, background, crop options; \`includePreview\` adds \`previewPng\`)
- \`GET /api/charts/{id}\` — full chart (palette + cells matrix + version)
- \`PATCH /api/charts/{id}\` — rename and/or set swatch gauge / pattern settings / active layer: \`{ title?, gauge?, pattern?, activeLayerId? }\` (send \`null\` to clear gauge/pattern)
- \`DELETE /api/charts/{id}\` — move chart to trash (soft delete; requires \`delete\` scope and \`If-Match\`/\`expectedVersion\`); restore/purge via \`/api/trash/charts/{id}\`
- \`POST /api/charts/{id}/ops\` — apply an atomic batch of ops (requires \`If-Match\`/\`expectedVersion\`)
- \`PUT /api/charts/{id}/state\` — replace whole grid state (undo/redo, bulk import with \`cells\`, symbol-grid \`rows\`, or full \`layers\` + \`layerGroups\` + \`activeLayerId\`; optional \`palette\`, \`gauge\`, \`pattern\`; requires \`If-Match\`/\`expectedVersion\`)
- \`GET /api/charts/{id}/render\` — PNG, SVG, vector PDF, XLSX or DOCX (\`format=png|svg|pdf|xlsx|docx\`, \`layout=stitchfiddle\` for re-importable SVG layers, \`cellSize\`, \`cells=0\` for a legend-only key sheet, \`grid\`, \`symbols\`, \`numbers\`, \`legend\`, \`title\`, \`download\`, \`borderOpacity\` 0–1, \`borderWidth\` 0–8, \`gridOpacity\` 0–2, \`gridColor\` as \`#rrggbb\` (default \`#000000\`), \`gridContrast=1\` to auto-lighten grid lines over dark cells, \`startCol\`/\`startRow\` printed starting numbers (at the right column / bottom row), \`majorEvery\`/\`minorEvery\` grid highlight intervals, \`row1\`/\`row2\`/\`col1\`/\`col2\` to export a selected area, PDF \`pageSize=a4|letter\`, \`orientation=auto|portrait|landscape\`). Add \`pageCols\`/\`pageRows\` to split printable pages; PNG/SVG omit \`page\` to get a ZIP of pages (or pass \`page=N\` for one image); PDF returns one multi-page document (or \`page=N\` for one page). \`format=xlsx\` returns a colored Chart + Legend workbook; \`format=docx\` returns a Word pattern document with chart image, legend and written rows. Page captions keep global row/column numbers.
- \`GET /api/charts/{id}/offline\` — self-contained offline HTML export (chart + legend + written rows + interactive Make mode with \`localStorage\` progress; add \`download=1\` for an attachment); opens from \`file://\` with no server, account or network
- \`GET /api/charts/{id}/instructions\` — written instructions (\`format=markdown|text|json\`); stitch-aware for knitting/crochet, respecting \`pattern\` flat/round/c2c settings
- \`GET /api/charts/{id}/check\` — pattern check: per-row consumed/produced stitch counts, mismatches, warnings and color counts
- \`GET /api/charts/{id}/repeats\` — detect a repeating pattern on the active layer (or \`?layerId=\`): motif size, gaps, repeat grid, per-copy transform/clipped flags, pattern signature and whether it can be split (\`allowTransforms=0\` ignores mirrored/rotated copies)
- \`POST /api/charts/{id}/repeats/split\` — split a detected repeat into one layer per copy (atomically moves each copy; Copy 1 reuses the current layer; requires \`If-Match\`/\`expectedVersion\`; max 32 layers)
- \`GET /api/charts/{id}/progress\` / \`PUT /api/charts/{id}/progress\` — personal make-mode follow-along state (direction, cursor, start edge, dimming, marked cells)
- \`GET /api/charts/{id}/ascii\` — token-friendly ASCII map + legend
- \`GET /api/charts/{id}/versions\` — version snapshots (includes \`actor\` and \`source\` labels)
- \`GET /api/charts/{id}/versions/{version}/diff\` — structured cell/bbox/palette diff (\`?against=\` optional comparison version)
- \`POST /api/charts/{id}/restore/{version}\` — restore a snapshot as a new version (requires \`If-Match\` / \`?expectedVersion=\`)
- \`GET /api/charts/{id}/events\` — Server-Sent Events stream (session cookie) for chart version updates + presence; \`POST /api/charts/{id}/presence\` is an advisory presence heartbeat
- **Draft branches** — \`POST /api/charts/{id}/drafts\` create an isolated draft snapshot; \`GET /api/charts/{id}/drafts\` list; \`GET /api/drafts/{id}\` detail + diff vs current; \`GET /api/drafts/{id}/diff?against=current|base\`; \`GET /api/drafts/{id}/render\` PNG/SVG preview; \`POST /api/drafts/{id}/ops\` edit draft (requires draft \`expectedVersion\` / \`If-Match\`); \`POST /api/drafts/{id}/merge\` merge with \`{ draftVersion, chartVersion }\` (guarded; returns 409 if either moved); \`DELETE /api/drafts/{id}\` discard. Drafts never touch the live chart until merged; merging creates a new chart version with full history.
- \`GET /api/trash\` — list trashed charts/projects (in web UI: Profile → Trash at \`/profile?section=trash\`); \`POST /api/trash/charts/{id}/restore\`, \`DELETE /api/trash/charts/{id}\`, \`POST /api/trash/projects/{id}/restore\`, \`DELETE /api/trash/projects/{id}\` — restore or permanently purge
- \`POST /api/preview/render\` — stateless preview render from \`rows\`/\`cells\`/\`ops\` returning PNG/SVG/ASCII/JSON + metrics without saving anything
- \`GET /api/projects\` — list projects with chart parts, grouped garments, totals, gauge and finished sizes
- \`POST /api/projects\` — create a project from chart parts (inline or attached \`chartId\`s) and/or existing \`garmentIds\`; may be empty
- \`GET /api/projects/{id}\` / \`PATCH /api/projects/{id}\` / \`DELETE /api/projects/{id}\` — get, rename, delete (default deletes part charts; \`keepCharts=1\` detaches; garments are always kept)
- \`POST /api/projects/{id}/parts\` / \`PATCH /api/projects/{id}/parts/{chartId}\` / \`DELETE /api/projects/{id}/parts/{chartId}\` — add, relabel/move, detach chart parts
- \`POST /api/projects/{id}/garments\` / \`DELETE /api/projects/{id}/garments/{garmentId}\` — attach/detach existing garments
- \`POST /api/projects/{id}/ops\` — atomic multi-part ops (each op has a \`part\` selector: chart id or label; requires project \`If-Match\`/\`expectedVersion\`)
- \`GET /api/projects/{id}/render\` — composite PNG/SVG of all parts at true physical scale (\`format\`, \`width\`, \`grid\`, \`labels\`, \`background\`, \`download\`)
- \`GET /api/projects/{id}/instructions\` — per-part instructions + project totals (\`format=markdown|text|json\`)

## Optimistic concurrency, actors & dry-run

- **Every mutating** chart, project and garment endpoint (\`POST /api/charts/{id}/ops\`, \`PUT /api/charts/{id}/state\`, \`POST /api/charts/{id}/repeats/split\`, \`PATCH/DELETE /api/charts/{id}\`, \`POST /api/charts/{id}/restore/{v}\`, project ops/patch/parts/delete, garment update/delete) returns \`ETag: "<version>"\` and **requires** \`If-Match: "<version>"\` or \`expectedVersion\`. Missing guard → **\`428 Precondition Required\`**; stale version → **\`409 Conflict\`** with \`{ error, code: "VERSION_CONFLICT", expectedVersion, currentVersion, diff, latestMeta }\`. Re-read, rebase your change, and retry.
- Chart versions record \`actor\` (from \`X-Actor\`, body \`actor\`, or API key name / user name) and \`source\` (\`web\`, \`mcp\`, \`api\`, or \`X-Source\`).
- Pass \`coalesce: true\` on \`POST /api/charts/{id}/ops\` with a matching \`note\` to group repeated agent edits into one snapshot instead of creating 50 versions.
- Pass \`?dryRun=1\` (or \`dryRun: true\`) on \`POST /api/charts/{id}/ops\` or \`PUT /api/charts/{id}/state\` to inspect affected \`bbox\`, \`changedCellsCount\`, and color counts without modifying the chart.
- \`POST /api/charts/{id}/ai-edit\` returns \`baseVersion\`; the client applies the returned ops with a guard, so stale AI suggestions are conflict-checked rather than silently overwriting.
- Read compact views with \`GET /api/charts/{id}?format=rows|rle|ascii&fields=id,title,version,palette,rows\`.

## Garment Studio (Schema, Deterministic Fit & Exports)

- \`GET /api/garments/schema\` — published JSON Schema v2 (\`GarmentLayoutState\`), examples (\`beanie\`, \`sweater\`, \`cardigan\`, \`mittens\`), and size presets.
- **One sweater garment, orthogonal style controls:** \`garment\` is \`beanie | sweater | mittens | free\`. A cardigan is \`garment: "sweater"\` with \`sweater.frontStyle: "cardigan"\`; shoulder construction is \`sweater.construction\` (\`drop | raglan | set-in | yoke\`), neckline is \`sweater.neckline\` (\`crew | v-neck\`), bottom-edge and cuff finishes are \`sweater.hemFinish\` / \`sweater.cuffFinish\` (\`ribbed | rolled\`; roll depth uses \`rib.rows\` / \`rib.cuffRows\`), and sleeves remain \`sleeveStyle: "sleeves | sleeveless"\`. Legacy cardigan inputs (\`garment: "cardigan"\` plus a \`cardigan\` config block) are accepted and normalized to this canonical shape.
- \`GET /api/garments\` / \`POST /api/garments\` / \`GET /api/garments/{id}\` / \`PUT /api/garments/{id}\` / \`PATCH /api/garments/{id}\` / \`DELETE /api/garments/{id}\` — CRUD with \`version\` / \`ETag\` / \`If-Match\`. Add \`?strict=1\` (or \`strict: true\`) to receive structured \`{ field, message, allowed?, hint? }\` validation errors instead of silent clamping. Summaries include \`frontStyle: "pullover | cardigan | null"\` so clients can label a cardigan-front sweater.
- \`POST /api/garments/{id}/duplicate\` — duplicate a saved garment project (including layout, stripes, and motif references).
- \`POST /api/garment-studio/fit\` — deterministic fit engine (pure math, zero LLM calls, reproducible via \`seed\`). Accepts \`garment\`, \`size\` (preset id or \`{ widthCm, heightCm }\`), \`gauge\`, \`sweater: { construction, frontStyle, neckline, hemFinish, cuffFinish }\`, \`strategy\`, \`motifs\`, \`dryRun\`, and optional \`includePreview\`; legacy \`cardigan\` garment/config inputs are normalized.
- \`POST /api/garment-studio/ai-fit\` — optional AI-assisted garment placement & motif fitting (requires \`ai\` scope when API keys are used).
- \`GET /api/garments/{id}/render\` — \`format=png|svg\`, \`view=mockup|schematic|flat\`.
- \`GET /api/garments/{id}/instructions\` — assembly order, bands, yarn list, and warnings (\`format=markdown|text|json\`).
- \`GET /api/garments/{id}/export\` — yarn stitch counts, weight/meterage estimates (when \`swatchWeightG\` is set), motif placements, float report (\`format=json|csv|markdown\`).
- \`GET /api/garments/{id}/offline\` — self-contained offline HTML garment sheet (mockup + flat chart + yarn table + instructions).

## Web studio routes & keyboard shortcuts

- **Segregated homepage & studio:** Signed-out visitors see the public overview homepage (features, 52 MCP tools, REST summary); signed-in users land directly on the Studio dashboard (\`/\`) with quick **New garment** and **New chart** header actions, and can revisit the overview anytime at \`/?view=home\`.
- **Workspace URLs:** \`/charts/{id}\` (Chart Editor), \`/garments/{id}\` (standalone Garment Studio), \`/garment/{chartId}\` (fit chart to garment), \`/make/{chartId}\` (follow-along Make mode), \`/projects/{id}\` (multi-part composite studio), \`/features\` (interactive guide), \`/profile\` (identity, Agents & MCP at \`?section=agents\`, API keys, paired devices, server status & Trash at \`?section=trash\`).
- **Quick transitions & shortcuts:** Press \`?\` or \`⌘/\` in either studio for the full shortcut sheet. In Garment Studio: \`1–4\` switch Beanie / Sweater / Mittens / Free, \`E\` quick-edits selected motif pixels inline, \`⇧E\` opens the motif in the full Chart Editor, \`G\` toggles shaping guides, \`F\` toggles focus zoom loupe, \`Y\` toggles symbols, \`M\`/\`P\` toggle left/right panels (all accordions start closed). In Chart Editor: \`⌘⇧G\` jumps to Garment Studio, \`⇧G\` toggles grid lines, \`T\` toggles symbols, \`\\\` toggles Details, \`⌘S\` saves, \`⌘Z\`/\`⇧⌘Z\` undo/redo.

## MCP server (Streamable HTTP & stdio)

Remote MCP clients can connect directly over Streamable HTTP at **\`${base}/mcp\`** with \`Authorization: Bearer sg_...\` (or a session cookie):

\`\`\`json
{
  "mcpServers": {
    "stitchgrid": {
      "type": "http",
      "url": "${base}/mcp",
      "headers": { "Authorization": "Bearer sg_..." }
    }
  }
}
\`\`\`

Or run the local stdio MCP bridge against any REST instance:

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

Auth is required: create a scoped key in the web app (Profile → API keys at \`/profile?section=keys\`; default \`read+write\`, add \`delete\`/\`ai\`/\`plugins\` only if needed) and send it as \`Authorization: Bearer sg_...\` (or \`"STITCHGRID_API_KEY": "sg_..."\` for stdio). Every MCP write tool is optimistic-concurrency guarded: it accepts optional \`expected_version\`, and if omitted the MCP server reads the current version first and sends \`If-Match\`. On 409 it reports the current version/actor/diff so the agent can re-read and retry.

Claude Code one-liner (stdio) or HTTP:

\`\`\`bash
claude mcp add --transport http stitchgrid ${base}/mcp --header "Authorization: Bearer sg_..."
claude mcp add stitchgrid -e STITCHGRID_API_URL=${base} -- bun run /absolute/path/to/stitch-grid/apps/mcp/src/index.ts
\`\`\`

Or pair a device with auto-rotating short-lived tokens (no static key in config): run \`STITCHGRID_API_URL=${base} bun run pair --name "My agent"\`, approve the printed link in the web app, and the stdio MCP server reads \`~/.config/stitchgrid/credentials.json\` (override with \`STITCHGRID_CREDENTIALS_FILE\`) and refreshes tokens automatically.

**52 MCP tools** registered:
- **Charts:** \`list_crafts\`, \`create_chart\`, \`list_charts\`, \`get_chart\` (supports \`format=ascii|rows|rle|json\`), \`draw_cells\`, \`fill_region\`, \`draw_rect\`, \`draw_line\`, \`stamp_pattern\`, \`edit_chart\`, \`transform_region\`, \`preview_render\`, \`import_grid\`, \`import_image\`, \`render_chart\`, \`get_instructions\`, \`check_chart\`, \`detect_repeats\`, \`split_repeats\`, \`create_qr_chart\`, \`list_versions\`, \`get_version_diff\`, \`restore_version\`, \`delete_chart\`
- **Projects:** \`list_projects\`, \`get_project\`, \`create_project\`, \`edit_project\`, \`add_project_part\`, \`update_project_part\`, \`remove_project_part\`, \`render_project\`, \`project_instructions\`, \`import_project\`, \`delete_project\`
- **Garments:** \`get_garment_schema\`, \`list_garments\`, \`get_garment\`, \`create_garment\`, \`edit_garment\`, \`render_garment\`, \`garment_instructions\`, \`fit_chart_to_garment\`, \`delete_garment\`
- **Drafts:** \`list_drafts\`, \`create_draft\`, \`get_draft\`, \`diff_draft\`, \`edit_draft\`, \`render_draft\`, \`merge_draft\`, \`discard_draft\`
- **Prompts:** \`design-chart\`, \`design-garment\`

Recommended agent loop: create chart (or \`import_grid\` / \`import_image\`) → stamp/draw (use \`preview_render\` for dry experiments) → \`render_chart\` → \`check_chart\` → \`get_instructions\` → optionally fit onto a garment via \`fit_chart_to_garment\` → \`create_garment\` → \`render_garment\` → \`garment_instructions\`.
`;
}
