# StitchGrid — Developer Reference

This is the technical companion to the [main README](../README.md): the REST API, ops reference, architecture, data model and tests.

- [REST API](#rest-api)
- [Ops](#ops)
- [Quick curl tour](#quick-curl-tour)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Tests](#tests)

## REST API

Interactive docs (Scalar, generated from OpenAPI 3): **http://localhost:3001/docs** · OpenAPI JSON: `/docs/json`.

AI-agent quickstart: **http://localhost:3001/llms.txt** (alias `/agent.md`) — one Markdown file with the base URL, REST quick start, conventions, ops, MCP config and endpoint list.

| Method & path | Description |
| --- | --- |
| `GET /api/health` | Health check |
| `GET /api/crafts` | Craft definitions + default palettes |
| `GET /api/charts` | List charts (newest first) |
| `POST /api/charts` | Create `{ title?, craft, width?, height?, palette?, cells?, rows?, mapping?, note? }` — blank, cells matrix, or symbol-grid rows |
| `POST /api/charts/import` | One-shot create from an image (multipart `file` or JSON base64 `image`) or from `rows`/`cells` → finished chart (v1 includes artwork) |
| `POST /api/import/image` | Preview an image → pattern conversion without saving: returns `{ width, height, grid, palette, cells, symbolRows, background, stats, previewPng? }` |
| `GET /api/charts/:id` | Full chart: palette + `cells` matrix + version |
| `PATCH /api/charts/:id` | Rename (`{ title }`) |
| `DELETE /api/charts/:id` | Delete chart + history |
| `POST /api/charts/:id/ops` | Apply a batch of ops atomically `{ ops, note? }` → new version |
| `PUT /api/charts/:id/state` | Replace `cells` or symbol-grid `rows` (+ optional `palette`, `width`, `height`, `note`) — used by undo/redo and bulk import |
| `GET /api/charts/:id/render` | PNG or SVG preview/chart (`format`, `cellSize`, `grid`, `symbols`, `numbers`, `legend`, `title`, `download`) |
| `GET /api/charts/:id/instructions` | Written instructions (`format=markdown\|text\|json`) |
| `GET /api/charts/:id/ascii` | Token-friendly ASCII map + legend |
| `GET /api/charts/:id/versions` | Version snapshots |
| `POST /api/charts/:id/restore/:version` | Restore a snapshot as a new version |

## Ops

All coordinates are **1-based**; rectangles clamp to the grid, `set` cells must be in bounds. A batch is atomic.

```jsonc
// POST /api/charts/:id/ops
{
  "note": "draw the wing",
  "ops": [
    { "type": "set", "cells": [[5, 8, "purple"], [5, 9, "purple"], [6, 9, null]] },
    { "type": "rect", "row1": 3, "col1": 3, "row2": 6, "col2": 8, "color": "blue", "outline": false },
    { "type": "fill", "row": 10, "col": 10, "color": "yellow" },
    { "type": "line", "row1": 1, "col1": 1, "row2": 1, "col2": 20, "color": "green" },
    { "type": "clear", "row1": 1, "col1": 1, "row2": 2, "col2": 4 },
    { "type": "stamp", "row": 4, "col": 5, "pattern": ["x.x", ".x.", "xxx"], "mapping": { "x": "red" } },
    { "type": "replaceColor", "from": "red", "to": "pink" },
    { "type": "swapColors", "a": "red", "b": "blue" },
    { "type": "shift", "dRow": 1, "dCol": 0 },
    { "type": "flip", "axis": "horizontal" },
    { "type": "moveRegion", "row1": 8, "col1": 5, "row2": 13, "col2": 9, "dRow": 0, "dCol": 4, "copy": false },
    { "type": "flipRegion", "row1": 8, "col1": 5, "row2": 13, "col2": 9, "axis": "horizontal" },
    { "type": "rotateRegion", "row1": 8, "col1": 5, "row2": 13, "col2": 9, "direction": "cw" },
    { "type": "resize", "width": 30, "height": 30, "offsetRow": 0, "offsetCol": 0 },
    { "type": "paletteAdd", "color": { "name": "Teal", "hex": "#0d9488" } },
    { "type": "paletteUpdate", "id": "teal", "hex": "#00bcd4" },
    { "type": "paletteRemove", "id": "teal" }
  ]
}
```

`stamp`: `.` and space are transparent; other chars resolve from `mapping` first, then palette symbol/id/hex. Patterns are clipped at grid edges.

## Bulk import & image → pattern

### Grid import (symbol rows or cells matrix)

`POST /api/charts`, `POST /api/charts/import` and `PUT /api/charts/:id/state` all accept either:

- `cells`: a `rows × cols` numeric matrix (`-1` = empty, otherwise a palette index), or
- `rows` (alias `symbolRows`): an array of equal-length strings, one per grid row, e.g. `["DDTT..", "DDTT..", ".DD..."]`. Characters resolve from `mapping` first, then palette symbols (or palette ids); `.` and space are empty. Rows must all have the same width. Width/height are inferred from the grid when omitted (and must match if supplied).

```bash
curl -s -X POST http://localhost:3001/api/charts/import -H 'content-type: application/json' -d '{
  "title": "Mug",
  "craft": "pixel",
  "palette": [{"name":"Tan","hex":"#d2a679","symbol":"T"},{"name":"Brown","hex":"#5b3a29","symbol":"D"}],
  "rows": ["DD..DD", "DTTTTD", "DDDDDD"]
}'
```

### Image import

Both `POST /api/import/image` (dry-run preview) and `POST /api/charts/import` (one-shot create) accept either `multipart/form-data` with a `file` field (PNG/JPG/WebP/GIF/TIFF) or a JSON body with `image` (base64 string or `data:image/...;base64,...` URL).

| Field | Meaning |
| --- | --- |
| `offsetX`, `offsetY` | Grid top-left in source pixels (fractional / negative allowed; relative to `crop`). Omit to auto-detect. |
| `cellWidth`, `cellHeight` | Cell pitch in source pixels (fractional allowed, e.g. `9.64`). Omit to auto-detect. |
| `cols` / `width`, `rows` / `height` | Chart columns / rows. For image grids, when `cols`/`rows` are supplied without `cellWidth`/`cellHeight`, cells are sized to fit the image/crop. |
| `sample` | `"majority"` (default — every pixel in the cell votes, ties at half-covered cells stay empty) or `"center"` (nearest pixel at the cell centre). |
| `maxColors` | Maximum detected colors when no palette is given (default 12, max 64). Detected palettes are pruned to used colors and ordered by stitch count. |
| `palette` | Target palette `[{name?, hex, symbol?}]` or hex strings; image is quantized into it and ids/names/symbols are preserved (unused colors stay in the palette). |
| `background` | `"auto"` (default — dominant border color becomes empty cells), `"none"` (keep background as stitches), or a hex color. Transparent pixels are always empty. |
| `backgroundTolerance` | RGB distance tolerance for background matching (0–442, default 36). |
| `alphaThreshold` | Alpha below this counts as transparent (default 16). |
| `crop` | `{ x, y, width, height }` pixel rectangle to import only one region of a mockup; grid offsets are relative to the crop. |
| `includePreview` | On `/api/import/image` only: adds `previewPng` (`data:image/png;base64,...`) to the JSON response. |
| `title`, `craft`, `note` | Used by `/api/charts/import` when creating the chart. |

Core logic lives in `packages/core/src/import.ts` (`detectGrid`, `analyzeImage`, `cropRgba`, `describeColor`, `gridFromInput`) and is shared by the web UI (browser canvas decode), REST API (`apps/api/src/image-import.ts`, `sharp` decode) and MCP. Grid detection estimates pitch via edge-profile autocorrelation, refines it with a comb score and aligns phase so fractional pitches stay locked across the whole image.

The web dashboard has a **Draw from scratch / Import from image** tab on the New chart card, and the editor's **Arrange → Import from image…** dialog can replace an existing chart (versioned + undoable, with an option to quantize into the chart's existing palette).

## Quick curl tour

```bash
# create
curl -s -X POST http://localhost:3001/api/charts -H 'content-type: application/json' \
  -d '{"title":"Sunset fox","craft":"cross-stitch","width":24,"height":24}'

# draw
curl -s -X POST http://localhost:3001/api/charts/<id>/ops -H 'content-type: application/json' \
  -d '{"ops":[{"type":"stamp","row":2,"col":2,"pattern":[".RR.","RRRR","RRRR",".RR."],"mapping":{"R":"red"}}]}'

# look at it
open "http://localhost:3001/api/charts/<id>/render?cellSize=32&title=1"

# pattern sheet
curl -s "http://localhost:3001/api/charts/<id>/instructions?format=markdown"
```

## Architecture

```
stitchgrid/
├── packages/core          # Shared pure engine (no I/O)
│   ├── chart.ts           #   types, presets, createChartDoc (incl. cells/rows), applyOps, stats, ASCII map, parseSymbolRows
│   ├── import.ts          #   image helpers: grid detection, palette/background analysis, cell sampling, crop
│   ├── instructions.ts    #   run-length row instructions + markdown/text formats
│   ├── render.ts          #   SVG renderer + PNG rasterizer (@resvg/resvg-js)
│   └── presets.ts         #   crafts + palettes
├── apps/api               # Elysia REST API + OpenAPI/Scalar docs
│   ├── src/app.ts         #   routes, validation, error mapping, web static serving
│   ├── src/charts.ts      #   service layer (CRUD, ops, versions, restore)
│   ├── src/image-import.ts#   request parsing (JSON/multipart/base64) + sharp image decode
│   └── src/db/            #   Drizzle schema + bun:sqlite client
├── apps/mcp               # MCP server (stdio) — thin client over the REST API
│   ├── src/server.ts      #   18 tools (incl. import_grid, import_image) + design-chart prompt
│   ├── src/api.ts         #   API client
│   └── scripts/demo-agent.ts
├── apps/web               # TanStack Router + Query + Form, Vite, Tailwind v4
│   ├── src/routes/        #   `/` dashboard, `/charts/$chartId` editor
│   ├── src/components/    #   create panel, ImageImportStudio, chart cards, MCP setup, editor parts
│   └── src/lib/           #   API client, utils
├── scripts/               # dev runner, seed demo, (demo agent lives in apps/mcp)
├── data/                  # SQLite database (gitignored)
└── exports/               # PNGs saved by render_chart saveTo
```

## Data model

A chart is `{ id, title, craft, width, height, palette[{id,name,hex,symbol}], cells[rows][cols] }` where each cell is `-1` (empty) or an index into `palette`; `version` increments on every mutation, and `chart_versions` stores a full JSON snapshot per version. Tables are created automatically on first start.

**Why one core library?** The editor applies ops optimistically with `@stitchgrid/core`’s `applyOps`, the API validates and applies the exact same `applyOps` inside a SQLite transaction, and MCP goes through the API. One source of truth for behavior, error messages and rendering.

## Tests

```bash
bun test
```

- `packages/core/test/core.test.ts` — creation, validation, every op (including `moveRegion`, `flipRegion`, `rotateRegion` overlap/clip cases, `resize` offsets/crop, `swapColors`), palette consistency, stats, ASCII, instructions, SVG/PNG render, symbol-grid parsing, grid detection (incl. fractional pitch), sampling modes, palette/background analysis.
- `apps/api/test/api.test.ts` — HTTP lifecycle against an in-memory DB (create, ops, atomic failures, render PNG magic bytes, instructions, versions/restore, state replace incl. new dimensions, region ops, resize + swapColors, delete, validation), one-shot grid/image import, multipart image upload + preview PNG, symbol-row state replace, import error paths.
- `apps/mcp/test/mcp.test.ts` — spawns the real MCP server over stdio against a test API and exercises tools (including `transform_region` copy/mirror/rotate/fill/delete, `import_grid`, `import_image` dry-run + create), image content, prompts and error paths.
- `apps/web/src/lib/selection.test.ts` — unit tests for duplicate placement (adjacent below/right/above/left, overlap fallback, no-room), similar-color distance, connected shape, pattern matching and pixel-mask transforms.
