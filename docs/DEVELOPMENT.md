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
| `POST /api/charts` | Create `{ title?, craft, width?, height?, palette? }` |
| `GET /api/charts/:id` | Full chart: palette + `cells` matrix + version |
| `PATCH /api/charts/:id` | Rename (`{ title }`) |
| `DELETE /api/charts/:id` | Delete chart + history |
| `POST /api/charts/:id/ops` | Apply a batch of ops atomically `{ ops, note? }` → new version |
| `PUT /api/charts/:id/state` | Replace `cells` (+ optional `palette`) — used by undo/redo |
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
│   ├── chart.ts           #   types, presets, createChartDoc, applyOps, stats, ASCII map
│   ├── instructions.ts    #   run-length row instructions + markdown/text formats
│   ├── render.ts          #   SVG renderer + PNG rasterizer (@resvg/resvg-js)
│   └── presets.ts         #   crafts + palettes
├── apps/api               # Elysia REST API + OpenAPI/Scalar docs
│   ├── src/app.ts         #   routes, validation, error mapping, web static serving
│   ├── src/charts.ts      #   service layer (CRUD, ops, versions, restore)
│   └── src/db/            #   Drizzle schema + bun:sqlite client
├── apps/mcp               # MCP server (stdio) — thin client over the REST API
│   ├── src/server.ts      #   16 tools + design-chart prompt
│   ├── src/api.ts         #   API client
│   └── scripts/demo-agent.ts
├── apps/web               # TanStack Router + Query + Form, Vite, Tailwind v4
│   ├── src/routes/        #   `/` dashboard, `/charts/$chartId` editor
│   ├── src/components/    #   create panel, chart cards, MCP setup, editor parts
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

- `packages/core/test/core.test.ts` — creation, validation, every op (including `moveRegion`, `flipRegion`, `rotateRegion` overlap/clip cases, `resize` offsets/crop, `swapColors`), palette consistency, stats, ASCII, instructions, SVG/PNG render.
- `apps/api/test/api.test.ts` — HTTP lifecycle against an in-memory DB (create, ops, atomic failures, render PNG magic bytes, instructions, versions/restore, state replace incl. new dimensions, region ops, resize + swapColors, delete, validation).
- `apps/mcp/test/mcp.test.ts` — spawns the real MCP server over stdio against a test API and exercises tools (including `transform_region` copy/mirror/rotate/fill/delete), image content, prompts and error paths.
- `apps/web/src/lib/selection.test.ts` — unit tests for duplicate placement (adjacent below/right/above/left, overlap fallback, no-room), similar-color distance, connected shape, pattern matching and pixel-mask transforms.
