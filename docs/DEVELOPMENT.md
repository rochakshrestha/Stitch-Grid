# StitchGrid — Developer Reference

This is the technical companion to the [main README](../README.md): the REST API, ops reference, architecture, data model and tests.

- [REST API](#rest-api)
- [Ops](#ops)
- [Quick curl tour](#quick-curl-tour)
- [Architecture](#architecture)
- [Data model](#data-model)
- [Auth & ownership](#auth--ownership)
- [Tests](#tests)
- [Feature branches & PRs](#feature-branches--prs)
- [Task playbooks](PLAYBOOKS.md)

## REST API

Interactive docs (Scalar, generated from OpenAPI 3): **http://localhost:3001/docs** · OpenAPI JSON: `/docs/json`.

AI-agent quickstart: **http://localhost:3001/llms.txt** (alias `/agent.md`) — one Markdown file with the base URL, REST quick start, conventions, ops, MCP config and endpoint list.

| Method & path | Description |
| --- | --- |
| `GET /api/health` | Health check |
| `GET /api/crafts` | Craft definitions + default palettes |
| `GET /api/charts` | List charts (newest first) |
| `POST /api/charts` | Create `{ title?, craft, width?, height?, palette?, cells?, rows?, mapping?, note?, gauge?, pattern? }` — blank, cells matrix, or symbol-grid rows |
| `POST /api/charts/qr` | Create a chart from a QR code (`text`, `contentType?`, `errorCorrection?`, `moduleSize?`, `quietZone?`, `craft?`, `leaveLightEmpty?`, `darkHex?`, `lightHex?`) |
| `POST /api/charts/import` | One-shot create from an image / Stitch Fiddle SVG (multipart `file` or JSON base64 `image`) or from `rows`/`cells` → finished chart (v1 includes artwork) |
| `POST /api/import/image` | Preview an image / Stitch Fiddle SVG → pattern conversion without saving: returns `{ width, height, grid, palette, cells, symbolRows, background, stats, previewPng? }` |
| `GET /api/charts/:id` | Full chart: palette + `cells` matrix + version |
| `PATCH /api/charts/:id` | Update metadata (`{ title?, gauge?, pattern? }`) |
| `DELETE /api/charts/:id` | Delete chart + history |
| `POST /api/charts/:id/ops` | Apply a batch of ops atomically `{ ops, note? }` → new version (see Ops; includes layer ops) |
| `PUT /api/charts/:id/state` | Replace `cells`, symbol-grid `rows`, or full `layers` (+ `activeLayerId`; optional `palette`, `width`, `height`, `note`) — used by undo/redo and bulk import |
| `GET /api/charts/:id/render` | PNG, SVG, vector PDF, XLSX or DOCX (`format=png|svg|pdf|xlsx|docx`, `cellSize`, `cells=0` legend-only, `grid`, `symbols`, `numbers`, `legend`, `title`, `borderOpacity`/`borderWidth`/`gridOpacity`/`gridColor`/`gridContrast`, `startCol`/`startRow`, `majorEvery`/`minorEvery`, `row1`/`row2`/`col1`/`col2` slice, `pageCols`/`pageRows`/`page`/`pageSize`/`orientation`, `download`). Printed numbers match Stitch Fiddle: columns right→left, rows bottom→top; `startCol`/`startRow` anchor at the rightmost column / bottom row. Op coordinates stay top-left based. |
| `GET /api/charts/:id/offline` | Self-contained offline HTML export: full chart, legend/stitch key, written rows and interactive Make mode whose progress saves in browser `localStorage` (no network requests; `download=1` sends it as an attachment). Includes the owner's current make progress as the initial state. |
| `GET /api/charts/:id/instructions` | Written instructions (`format=markdown\|text\|json`) — stitch-aware for knitting/crochet and flat/round/c2c patterns |
| `GET /api/charts/:id/check` | Pattern check: per-row consumed/produced stitch counts, mismatches and warnings |
| `GET /api/charts/:id/progress` / `PUT` | Personal make-mode follow-along state (cursor, direction, dimming, marked cells) |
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
    { "type": "fill", "row": 10, "col": 10, "color": "yellow" }, // optional: connectivity 4|8, mode "connected"|"all", matchColors [...], sampleAllLayers, clip rect/cells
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
    { "type": "tileRegion", "row1": 1, "col1": 1, "row2": 4, "col2": 4, "repeatCols": 3, "repeatRows": 2, "gapCols": 0, "gapRows": 0 },
    { "type": "scaleRegion", "row1": 1, "col1": 1, "row2": 2, "col2": 2, "factor": 2 },
    { "type": "resize", "width": 30, "height": 30, "offsetRow": 0, "offsetCol": 0 },
    { "type": "paletteAdd", "color": { "name": "Teal", "hex": "#0d9488", "stitch": { "code": "k", "consumes": 1, "produces": 1 } } },
    { "type": "paletteUpdate", "id": "teal", "hex": "#00bcd4", "stitch": { "code": "k2tog", "consumes": 2, "produces": 1 } },
    { "type": "paletteRemove", "id": "teal" },
    { "type": "layerAdd", "name": "Details" },
    { "type": "layerDuplicate", "id": "base" },
    { "type": "layerRename", "id": "base", "name": "Background" },
    { "type": "layerUpdate", "id": "base", "visible": false, "locked": true },
    { "type": "layerRemove", "id": "layer-2" },
    { "type": "layerReorder", "id": "layer-2", "toIndex": 0 },
    { "type": "layerActivate", "id": "base" },
    { "type": "layerGroupCreate", "name": "Face", "layerIds": ["base", "layer-2"] },
    { "type": "layerGroupRename", "id": "group-1", "name": "Head" },
    { "type": "layerGroupAssign", "id": "group-1", "layerIds": ["layer-3"] },
    { "type": "layerGroupUnassign", "layerIds": ["base"] },
    { "type": "layerGroupRemove", "id": "group-1" }
  ]
}
```

`stamp`: `.` and space are transparent; other chars resolve from `mapping` first, then palette symbol/id/hex. Patterns are clipped at grid edges. `tileRegion` copies a section `repeatCols` × `repeatRows` times (including the original) with optional gaps and optional `direction: "ltr" | "rtl"` (default `ltr`), clipped at the grid edge. `scaleRegion` scales a section in place: `factor: 2` doubles it on every layer (each stitch → 2×2, canvas grows, content right/below shifts); `factor: 0.5` halves it on the target layer only (default active layer, honors `layerId` / `allLayers`), sampling each 2×2 block to one stitch, clearing leftover cells inside the section to empty, and keeping the chart size unchanged so other layers are not shifted or cropped. With the editor’s `toNewLayer: true`, the scaled result is written to a new active layer above the source (`Double selection` / `Halve selection`) and all existing layers are preserved: double pads the canvas right/bottom only if the result would exceed it, halve keeps the chart size. Knitting/crochet palette entries carry optional `stitch: { code, label?, consumes?, produces?, noStitch? }`; charts carry optional `pattern: { mode?: flat|round|c2c, start?, rowWord?, notes? }`.

**Layers:** charts carry `layers: [{ id, name, visible, locked, groupId?, cells }]` bottom-to-top and `activeLayerId`; `cells` is always the flattened visible composite (topmost non-empty cell wins, `-1` is transparent). Drawing ops target the active layer by default, or pass `layerId` / `allLayers: true`. `shift`, `flip`, `resize`, `scaleRegion` factor 2 and row/column edits affect every layer; `scaleRegion` factor 0.5 edits only the target layer and leaves the chart size unchanged; `toNewLayer: true` preserves existing layers and creates a new active layer for the scaled result; palette changes remap every layer. Locked/hidden layers reject single-layer edits. Old charts without `layers` resolve as one `base` layer. `PATCH /api/charts/:id` accepts `activeLayerId` without creating a version; `PUT /api/charts/:id/state` accepts `layers` + `layerGroups` + `activeLayerId` for undo/redo snapshots.

**Layer groups:** charts may carry `layerGroups: [{ id, name }]` (stored in `charts.layer_groups`), with layers referencing groups through `groupId`. Grouped layers are kept contiguous in the stack (group ops reorder selected layers to their topmost position; `layerReorder` refuses to split a group). Ops: `layerGroupCreate` (`id?`, `name?`, `layerIds?`), `layerGroupRename`, `layerGroupAssign`, `layerGroupUnassign`, `layerGroupRemove`; `layerAdd` accepts `groupId` to insert a new layer inside that folder, and `layerDuplicate` keeps the source's group. Empty groups are pruned automatically. In the editor, clicking a layer highlights its coloured cells on the canvas; clicking a group header highlights the union of its visible member layers and also activates its topmost layer for drawing.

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

Both `POST /api/import/image` (dry-run preview) and `POST /api/charts/import` (one-shot create) accept either `multipart/form-data` with a `file` field (PNG/JPG/WebP/GIF/TIFF or Stitch Fiddle SVG) or a JSON body with `image` (base64 string or `data:image/...;base64,...` URL). Stitch Fiddle SVGs with a `<g id="Grid">` cell-rect layer are parsed directly by `parseSvgGrid` in `packages/core/src/svg-import.ts` — no rasterization, so margins, rulers and grid highlights never interfere; near-identical fills are merged by RGB tolerance and missing/`fill="none"` cells stay empty. `GET /api/charts/:id/render?format=svg&layout=stitchfiddle` emits the same layered layout (`Grid` rects + highlights + ruler numbers) for lossless round-tripping, alongside the standard styled SVG sheet.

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

Core logic lives in `packages/core/src/import.ts` (`detectGrid`, `analyzeImage`, `cropRgba`, `describeColor`, `gridFromInput`) plus `packages/core/src/svg-import.ts` (`parseSvgGrid`, `looksLikeSvgText`) and is shared by the web UI (browser canvas decode + direct SVG parse), REST API (`apps/api/src/image-import.ts`, `sharp` decode) and MCP. Grid detection estimates pitch via edge-profile autocorrelation, refines it with a comb score and aligns phase so fractional pitches stay locked across the whole image.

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

# take it offline — one self-contained HTML file (no server / network needed to use it)
curl -s "http://localhost:3001/api/charts/<id>/offline?download=1" -o chart-offline.html
```

## Architecture

```
stitchgrid/
├── packages/core          # Shared pure engine (no I/O)
│   ├── chart.ts           #   types, presets, createChartDoc (incl. cells/rows), applyOps, stats, ASCII map, parseSymbolRows
│   ├── pattern.ts         #   stitch metadata resolution, effective pattern settings, checkPattern (row stitch balances)
│   ├── progress.ts        #   make-mode progress validation/normalization
│   ├── qr.ts              #   QR code matrix generator + QR → ChartDoc conversion (qrcode-generator)
│   ├── import.ts          #   image helpers: grid detection, palette/background analysis, cell sampling, crop
│   ├── instructions.ts    #   run-length / stitch-aware written instructions + markdown/text formats
│   ├── render.ts          #   SVG renderer + PNG rasterizer (@resvg/resvg-js)
│   ├── pdf.ts             #   dependency-free vector PDF renderer (single & multi-page, legend-only, slices)
│   ├── office.ts          #   dependency-free XLSX & DOCX exports (colored workbook, chart + instructions document)
│   ├── zip.ts             #   dependency-free ZIP writer shared by API ZIP downloads and office exports
│   ├── offline.ts         #   single-file offline HTML export (embedded chart/instructions + local Make mode)
│   └── presets.ts         #   crafts + palettes
├── apps/api               # Elysia REST API + OpenAPI/Scalar docs
│   ├── src/app.ts         #   routes, validation, error mapping, web static serving
│   ├── src/charts.ts      #   service layer (CRUD, ops, versions, restore)
│   ├── src/image-import.ts#   request parsing (JSON/multipart/base64) + sharp image decode
│   ├── src/auth.ts        #   users/sessions/API keys, password hashing, request auth, rate limiting
│   └── src/db/            #   Drizzle schema + bun:sqlite client (+ bootstrap migrations)
├── apps/mcp               # MCP server (stdio) — thin client over the REST API
│   ├── src/server.ts      #   52 tools (incl. import_grid, import_image, check_chart, detect_repeats, split_repeats, create_qr_chart) + design-chart prompt
│   ├── src/api.ts         #   API client
│   └── scripts/demo-agent.ts
├── apps/web               # TanStack Router + Query + Form, Vite, Tailwind v4
│   ├── src/routes/        #   `/` dashboard, `/charts/$chartId` editor, `/make/$chartId` make mode, prototype routes
│   ├── src/components/    #   create panel, ImageImportStudio, chart cards, MCP setup, editor parts
│   └── src/lib/           #   API client, utils, selection helpers, make-mode helpers
├── scripts/               # dev runner, seed demo, (demo agent lives in apps/mcp)
├── data/                  # SQLite database (gitignored)
└── exports/               # PNGs saved by render_chart saveTo
```

## Data model

A chart is `{ id, title, craft, width, height, palette[{id,name,hex,symbol}], cells[rows][cols], layers?, activeLayerId? }` where each cell is `-1` (empty/transparent) or an index into `palette`, `layers` stores editable layers bottom-to-top, and `cells` is the cached flattened composite of visible layers. `version` increments on every mutation, and `chart_versions` stores a full JSON snapshot per version (including layers). Tables are created automatically on first start, with lightweight `ALTER TABLE` additions for `layers` / `active_layer_id` on existing databases.

**Why one core library?** The editor applies ops optimistically with `@stitchgrid/core`’s `applyOps`, the API validates and applies the exact same `applyOps` inside a SQLite transaction, and MCP goes through the API. One source of truth for behavior, error messages and rendering.

## Auth & ownership

Auth is **compulsory**: every `/api/*` data route requires a session cookie or API bearer key. There is no unauthenticated local mode. Public routes stay open: `/api/health`, `/api/crafts`, `/api/auth/*` (register/login/logout/me, while `/api/auth/api-keys` requires auth), `/docs`, `/llms.txt` and the static web app.

- **Tables:** `users` (email normalized lowercase + `password_hash`), `sessions` (stores SHA-256 token hashes + `expires_at`), `api_keys` (stores key hash + display prefix, scopes JSON, `expires_at`, last-used IP/UA; full key returned only once), `api_key_activities` (audit trail per key), and nullable `owner_id` on `charts` and `projects`. Charts/projects use soft delete (`deleted_at`) and live in `/api/trash` until purged.
- **Passwords & sessions:** `Bun.password.hash/verify`; session cookie `stitchgrid_session` is `HttpOnly; SameSite=Lax`, `Secure` by default in production, 30-day default lifetime (`STITCHGRID_SESSION_DAYS`). Logout deletes the session row.
- **Routes:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` (returns `{ authEnabled, allowSignup, passwordResetEmailEnabled, user }`), session-only `GET/POST /api/auth/api-keys`, `POST /api/auth/api-keys/:id/rotate`, `POST /api/auth/api-keys/revoke-all`, `GET /api/auth/api-keys/:id/activity`, `DELETE /api/auth/api-keys/:id`.
- **API key scopes:** `read`, `write`, `delete`, `ai`, `plugins` (default `read+write`, default 90-day expiry; legacy keys without scopes keep full non-admin scopes). Optional `chartIds` allowlist limits a key to specific charts/projects. Keys cannot manage keys/clients or change passwords; per-key rate limit `STITCHGRID_API_KEY_RATE_LIMIT` (default 240/min).
- **Device pairing:** `device_codes` + `connected_clients` + `device_refresh_tokens` tables implement an OAuth-style device-code flow: `POST /api/auth/device/code` → approve at `/?pair=CODE` (Account settings → Clients) → `POST /api/auth/device/token` returns a 1-hour access token (an `api_keys` row linked to the client) plus a rotating refresh token (30 days). Refreshing rotates both tokens and invalidates the previous access token; disconnecting a client deletes its keys/refresh tokens. `scripts/pair-device.ts` (`bun run pair`) drives this and writes `~/.config/stitchgrid/credentials.json` (`STITCHGRID_CREDENTIALS_FILE` overrides); the MCP server auto-refreshes on expiry/401. Access TTL constants live in `auth.ts` (`DEVICE_ACCESS_TTL_SECONDS`, `DEVICE_REFRESH_TTL_DAYS`).
- **Draft branches:** `chart_drafts` table + `apps/api/src/drafts.ts` implement isolated agent branches: create from current/older version, edit with draft version guards, diff/render previews, merge (guarded by `draftVersion` + `chartVersion`, creates a new chart version with history), discard. Web UI: editor header → branch icon opens `DraftReviewDrawer` (side-by-side current vs draft preview + diff + merge/discard). MCP exposes `list_drafts`, `create_draft`, `get_draft`, `diff_draft`, `edit_draft`, `render_draft`, `merge_draft`, `discard_draft`.
- **Rate limits:** in-memory per-IP fixed window for register/login (10 login / 20 register attempts per 15 min) and per-key sliding window for API keys; resets on process restart.
- **Scoping:** every list/get/mutate query is filtered by the authenticated user's id; another user's chart/project returns 404. Attaching another user's chart to a project is rejected. `owner_id` is nullable only for rows from databases created before auth existed; those legacy unowned rows are not visible and can be assigned to a user with a manual SQL `UPDATE` if needed.
- **MCP:** set `STITCHGRID_API_KEY` on the MCP server to send `Authorization: Bearer <key>` with every REST call. The MCP client auto-guards writes with `If-Match` (fetching the current version if `expected_version` is omitted) and reports 409 conflict metadata.
- **Concurrency:** all chart/project/garment mutations require `If-Match` / `expectedVersion` (428 if missing, 409 with diff + latestMeta on mismatch). The web editor sends the guard, shows a conflict banner with retry-on-latest, and subscribes to `GET /api/charts/:id/events` (SSE) for live updates/presence.

## Tests

```bash
bun test
```

- `packages/core/test/core.test.ts` — creation, validation, every op (including `moveRegion`, `flipRegion`, `rotateRegion` overlap/clip cases, `resize` offsets/crop, `swapColors`), palette consistency, stats, ASCII, instructions, SVG/PNG render, symbol-grid parsing, grid detection (incl. fractional pitch), sampling modes, palette/background analysis.
- `packages/core/test/offline.test.ts` — self-contained offline HTML export: embedded payload/chart/instructions, no external requests, safe escaping of script-breaking titles, inline script syntax and optional initial progress.
- `apps/api/test/api.test.ts` — HTTP lifecycle against an in-memory DB (create, ops, atomic failures, render PNG magic bytes, instructions, offline HTML export, versions/restore, state replace incl. new dimensions, region ops, resize + swapColors, delete, validation), one-shot grid/image import, multipart image upload + preview PNG, symbol-row state replace, import error paths.
- `apps/api/test/auth.test.ts` — auth gating, register/login/logout, cookie flags, session invalidation, per-user chart/project isolation, API key create/use/revoke and login rate limiting.
- `apps/mcp/test/mcp.test.ts` — spawns the real MCP server over stdio against a test API and exercises tools (including `transform_region` copy/mirror/rotate/fill/delete, `import_grid`, `import_image` dry-run + create), image content, prompts and error paths.
- `apps/web/src/lib/selection.test.ts` — unit tests for duplicate placement (adjacent below/right/above/left, overlap fallback, no-room), similar-color distance, connected shape, pattern matching and pixel-mask transforms.

## Feature branches & PRs

Work on features in short-lived branches off `main` — `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>` — and merge through a PR so each change is reviewable and traceable.

- Track each feature with an issue (use the "Feature" issue template) and link it from the PR (`Closes #N`).
- Fill in the PR template (`.github/pull_request_template.md`): summary, layers touched, verification commands actually run, and docs/agent-surface updates.
- Follow the matching checklist in [Task playbooks](PLAYBOOKS.md) and meet its "Done means" bar before requesting review.
- Keep unrelated changes on separate branches; split broad work into focused PRs.
