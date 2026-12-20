# 🧵 StitchGrid

**An agent-native pattern studio** for pixel art, cross-stitch, fuse beads and diamond painting — a chart editor with a real **REST API**, an **MCP server** for AI agents, and a shared core engine underneath all three.

> Design stitch charts. Let your agent do the clicking.

Built with **Bun**, **Elysia**, **Drizzle ORM + SQLite**, **TanStack (Router, Query, Form)** and the official **Model Context Protocol SDK**.

---

## Why it’s different

Driving a canvas-only chart editor through a browser means hundreds of blind clicks. In StitchGrid every chart operation is a logical, batchable call that the web editor, the REST API and the MCP server all share:

- **Logical grid coordinates** — 1-based `(row, col)` anywhere. No screen-pixel math.
- **Batch ops** — `set` (hundreds of cells at once), `stamp` ASCII art, `fill`, `rect`, `line`, `replaceColor`, `swapColors`, `shift`, `flip`, `moveRegion`, `flipRegion`, `rotateRegion`, `resize` (with offsets), palette ops.
- **Visual feedback loop** — the MCP `render_chart` tool returns the rendered PNG back to the agent so it can *look* at what it drew and iterate.
- **Automatic versioning** — every edit/agent call creates a snapshot you can list and restore.
- **Exports** — PNG chart (numbered grid + legend), SVG, markdown/plain-text written instructions, raw JSON.

## Quick start

```bash
cd stitchgrid
bun install
bun run dev        # API :3001 + web editor :5173
```

Open **http://localhost:5173**. The landing page has the chart creator, your charts, and the MCP setup snippet.

First time? Seed two demo charts and run a live agent-style MCP demo:

```bash
bun run seed       # Little Bluebird (pixel 20×20) + Sweet Strawberry (cross-stitch 16×16)
bun run demo       # real MCP client creates "Sunset over the Hills" and renders exports/sunset-over-the-hills.png
```

Other scripts:

| Command | What it does |
| --- | --- |
| `bun run dev` | API (Elysia, `:3001`) + web (Vite, `:5173`) together |
| `bun run build` | Build the web editor into `apps/web/dist` |
| `bun run start` | Production mode: one port (`:3001`) serves the API **and** the built web app (plus `/docs`) |
| `bun run mcp` | The MCP server over stdio (this is what MCP clients launch) |
| `bun run seed` | Create demo charts through the public REST API |
| `bun run demo` | Runs a full MCP client session (create → stamp → render → instructions) |
| `bun test` | Core engine, API, MCP & web selection-helper tests (39 tests) |
| `bun run typecheck` | TypeScript check for core, API, MCP and scripts |

Environment variables:

| Variable | Default | Used by |
| --- | --- | --- |
| `PORT` | `3001` | API server |
| `STITCHGRID_DB` | `stitchgrid/data/stitchgrid.sqlite` | API (SQLite file, or `:memory:`) |
| `STITCHGRID_API_URL` | `http://localhost:3001` | MCP server, demo & seed scripts |

## Using it with an AI agent (MCP)

The MCP server (`apps/mcp`) is a thin client over the REST API, so start the API first (`bun run dev:api` or `bun run dev`).

**Claude Code**

```bash
claude mcp add stitchgrid -- bun run "/absolute/path/to/stitchgrid/apps/mcp/src/index.ts"
```

**Claude Desktop / Cursor / any MCP client**

```json
{
  "mcpServers": {
    "stitchgrid": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/stitchgrid/apps/mcp/src/index.ts"],
      "env": { "STITCHGRID_API_URL": "http://localhost:3001" }
    }
  }
}
```

The landing page → “For agents” tab generates this snippet with your machine’s real path baked in.

### MCP tools (16)

| Tool | Purpose |
| --- | --- |
| `list_crafts` | Crafts, default sizes, default palettes |
| `create_chart` | New blank chart (craft, size, optional custom palette) → returns id |
| `list_charts` / `get_chart` | Browse charts / read a chart as a compact ASCII map + legend |
| `draw_cells` | Set or erase individual cells (batch objects `{row, col, color}`) |
| `fill_region` | Flood fill a connected area |
| `draw_rect` / `draw_line` | Rectangle (filled/outline) / Bresenham line |
| `stamp_pattern` | Paste ASCII pixel art with char→color mapping (clipped at edges) |
| `edit_chart` | Power tool: raw ops batch (`clear`, `replaceColor`, `swapColors`, `shift`, `flip`, `moveRegion`, `flipRegion`, `rotateRegion`, `resize` with offsets, palette ops, …) |
| `transform_region` | Section actions in one call: `copy` / `move` (with `dRow`,`dCol` offset), `mirror-horizontal`, `mirror-vertical`, `rotate-right`, `rotate-left`, `delete`, `fill` |
| `render_chart` | **Returns the PNG to the agent** (+ optional `saveTo` path) — the see-what-you-draw loop |
| `get_instructions` | Row-by-row pattern sheet (markdown / text / JSON) |
| `list_versions` / `restore_version` | Version timeline and restore |
| `delete_chart` | Remove a chart (destructive) |

There is also a ready-made MCP **prompt** `design-chart` that walks an agent through the full workflow.

Colors can be referenced by palette id (`"blue"`), symbol (`"B"`) or hex (`"#1e88e5"`).

### Example agent session

```
create_chart { title: "Sunset over the Hills", craft: "pixel", width: 16, height: 16 }   → id: uwdqh-bssvs
stamp_pattern { id, row: 3, col: 1, pattern: ["OOOO…", …], mapping: { O: "orange", Y: "yellow", … } }
draw_cells { id, cells: [{ row: 5, col: 12, color: "black" }, …] }
render_chart { id, cellSize: 28, title: true, legend: true, saveTo: "exports/sunset.png" }  → image returned to agent
get_instructions { id, format: "markdown" }
```

## REST API

Interactive docs (Scalar, generated from OpenAPI 3): **http://localhost:3001/docs** · OpenAPI JSON: `/docs/json`.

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

### Ops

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

### Quick curl tour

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

## Web editor

- **Landing/dashboard** (`/`) — craft cards + create chart form (TanStack Form), your charts grid with live previews and inline delete confirm, agent setup section with copyable MCP/REST snippets.
- **Editor** (`/charts/:chartId`) — canvas grid with pan/zoom/fit, tools (draw, erase, select, fill, line, rect, eyedropper + Alt-click), quick color strip, palette panel (add/edit/remove colors, stitch counts), title rename, undo/redo, autosave, export menu (PNG, high-res PNG, SVG, markdown, JSON, share link), written-instructions drawer, version timeline drawer with restore, and an “agent-ready chart” card with a copyable agent prompt.
- **Row & column numbers with header selection** — every chart shows numbered gutters on all four sides (top, bottom, left, right) around the grid, with multiples of 5 and 10 emphasized. When zoomed far out the labels thin to every 5th square so they stay readable. **Click a column number to select that whole column, click a row number to select that whole row, drag across numbers to select several columns/rows at once, or click a corner square to select the whole chart.** It works from any tool (switches to Select automatically), highlights the selected headers like a spreadsheet, and the resulting selection supports every action in the selection bar (copy, cut, delete, mirror, rotate, fill, border, crop, arrow-key move…).
- **Section selection tool** — pick `Select` and drag a marquee over any rectangular section. A compact **icon-only** action bar appears offering **Copy, Cut, Paste, Duplicate, Delete, Mirror H, Mirror V, Rotate L, Rotate R, Fill, Border, Crop, Matches, Deselect** (hover any icon for its tooltip + shortcut). The `W × H` size and `r1 c1 → r2 c2` readout is no longer in the bar — it sits unobtrusively in the bottom status bar (e.g. `Selection · 20 × 2 · r15 c1 → r16 c20`). A layout toggle at the end of the bar switches it between a **horizontal strip** and a **vertical column** docked at the top-right of the canvas (remembered in localStorage); the pixel-set toolbar uses the same icon-only style and orientation toggle. Drag inside the selection to **move** it (live ghost preview), nudge with the **arrow keys** (Shift = 5 cells), or paste a copied section with a click-to-place ghost preview. **Border** draws a 1-cell outline around the section in the current color; **Crop** crops the whole chart down to the selected section. Everything is a single versioned, undoable op.
- **Duplicate** places a **complete, non-overlapping copy** of the whole selection directly **below**, otherwise to the **right**, **above**, or **left** (wherever there is room), selects the new copy, and lets you drag it to fine-tune. This means duplicating a multi-row band or a full-width row selection creates an entire separate copy — not an overlapping shift that looks like only one row was added. If the chart is too full for a separate copy it falls back to a small overlapping offset with a hint to drag it away, and if the selection fills the whole chart it tells you there is no room.
- **Pattern matches** (select possible patterns) — with a rectangular selection active, press **Matches** in the selection bar: the editor searches the whole chart for every exact copy of that motif (colors *and* empty cells must match) and turns all matched cells into a pixel-set selection (e.g. `Pattern 3×3 · 4 matches`). From there you can **Fill** every copy with the current color, **Delete** them, **Crop** to their bounds, drag/arrow-move the whole set, or **Deselect**.
- **Magic wand — select similar color** (`W`) — pick `wand` in the left toolbar; a mode strip above the canvas offers three ways to select stitches by clicking a cell:
  - **Same color** — every stitch using the clicked palette color
  - **Similar colors** — the clicked color plus palette colors within a close RGB distance (e.g. Red also grabs Pink)
  - **Connected shape** — only the 4-connected blob of same-colored stitches you clicked (like a classic magic wand)
  
  The pixel-set toolbar then offers **Add similar / Exact only** (toggle similar shades for a color selection), **Mirror H / V**, **Rotate L / R** (inside the selection’s bounding box), **Fill** with the current color, **Crop** to the selection bounds, **Delete**, **Deselect**. Drag any selected cell to **move just those stitches** (with live preview) or nudge with arrow keys; `⌫` deletes them. Selected stitches are outlined while everything else dims, and row/column headers light up for their bounds.
- **Select all stitches from the palette** — every palette row in the right panel has a pointer-icon button that selects all stitches of that color at once (disabled when the color has 0 stitches).
- **Live knit preview** — a docked **Live preview** pane sits beside the canvas and shows your chart tiled across a knitted **Sweater** or **Beanie** in real time. It updates on every committed edit *and even mid-stroke while you drag* draw/erase strokes and line/rectangle shapes (the status dot switches to “Painting live…” until you release). Toggle garments (sweater/beanie) right in the pane, expand to the full **Knit preview** modal (garment choice stays in sync, with SVG download), or hide/show the pane with the eye button in the header (the choice is remembered in localStorage).
- **Realistic knit structure** — the mockup is rendered from actual stitch sprites instead of flat squares: every chart square becomes a **stockinette V-stitch** (two shaded yarn legs with dark groove outlines, highlights and a tiny top notch), and empty squares are knitted in the base yarn so the fabric is continuous. Cuffs, hem, brim and collar use a **rib-knit** texture with alternating raised knit columns (V stitches) and recessed purl columns with horizontal bumps. Fabric shading gradients add volume on top. Tiles are generated on a canvas at high resolution (per-color sprites) so they stay crisp when zoomed.
- **Preview zoom & pan** — the live preview **starts zoomed in (2.1×) on the chest motif** so you can see the knit structure right away. Both the live pane and the full Knit preview modal have overlay controls: **− / +** zoom (1×–6×), a live `2.1×` readout, a reset-to-fit button, **double-click to zoom toward the cursor**, and **drag to pan** while zoomed (double-click again at max zoom resets).
- **Knit preview modal** — the shirt icon in the editor header opens the large mockup view (default 1.5× zoom) with the same realistic stockinette/rib knit rendering. Switch Sweater/Beanie, zoom/pan, and download the mockup as SVG (the bitmap stitch tiles are embedded as data URLs).
- **Arrange menu** (header) — whole-chart **Mirror horizontally / Mirror vertically / Rotate left / Rotate right**, plus **Canvas size & borders…** (see below).
- **Canvas size & borders dialog** — set an exact chart width/height (crops right/bottom or pads with empty squares), or add/remove space on any side: *Add / Remove N columns left/right*, *Add / Remove N rows above/below/top/bottom* (existing art shifts instead of being cropped). Undo/redo works across size changes.
- **Palette tools** (right panel) — **Add color**, edit colors & symbols (customize the glyph each color uses on charts), **Swap colors** (exchange every stitch of two colors), and **Remove unused** (drops palette colors with 0 stitches in one undoable step).
- **Keyboard shortcuts**: `B` draw · `E` erase · `S` select · `W` wand (select color) · `G` fill · `L` line · `R` rect · `I` pick color · `+`/`-` zoom · `0` fit · `⌘Z`/`⇧⌘Z` undo/redo · with a rectangular selection: `⌘C` copy · `⌘X` cut · `⌘V` paste · `⌘D` duplicate · `⌫` delete · arrows move · `H`/`V` mirror · `Esc` cancel/deselect · with a color/pattern selection: `⌫` delete · arrows move · `H`/`V` mirror · `Esc` deselect.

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

**Data model** — a chart is `{ id, title, craft, width, height, palette[{id,name,hex,symbol}], cells[rows][cols] }` where each cell is `-1` (empty) or an index into `palette`; `version` increments on every mutation, and `chart_versions` stores a full JSON snapshot per version. Tables are created automatically on first start.

**Why one core library?** The editor applies ops optimistically with `@stitchgrid/core`’s `applyOps`, the API validates and applies the exact same `applyOps` inside a SQLite transaction, and MCP goes through the API. One source of truth for behavior, error messages and rendering.

## Tests

```bash
bun test
```

- `packages/core/test/core.test.ts` — creation, validation, every op (including `moveRegion`, `flipRegion`, `rotateRegion` overlap/clip cases, `resize` offsets/crop, `swapColors`), palette consistency, stats, ASCII, instructions, SVG/PNG render.
- `apps/api/test/api.test.ts` — HTTP lifecycle against an in-memory DB (create, ops, atomic failures, render PNG magic bytes, instructions, versions/restore, state replace incl. new dimensions, region ops, resize + swapColors, delete, validation).
- `apps/mcp/test/mcp.test.ts` — spawns the real MCP server over stdio against a test API and exercises tools (including `transform_region` copy/mirror/rotate/fill/delete), image content, prompts and error paths.
- `apps/web/src/lib/selection.test.ts` — unit tests for duplicate placement (adjacent below/right/above/left, overlap fallback, no-room), similar-color distance, connected shape, pattern matching and pixel-mask transforms.

## Known limitations / roadmap ideas

- Single-user local studio: no auth/accounts yet (charts are shareable by unguessable id). Add API keys/OAuth before exposing publicly.
- Editors ops cover grid crafts; craft-specific semantics for crochet/knitting (stitch types, increases/decreases, round instructions) are future work.
- Image → pattern import (downscale + palette quantization + dithering) is not built yet.
- MCP is stdio only; a hosted Streamable-HTTP MCP endpoint could sit on top of the same tools.
- No DB migrations yet — schema is bootstrapped with `CREATE TABLE IF NOT EXISTS`; switch to `drizzle-kit` migrations when the schema evolves.
- PDF export isn’t implemented; use the high-res PNG chart for printing.
- Not yet implemented: multi-region “Select more”, layers / background image, “Download selection”, “Paste as new chart”, “Stamp” selection-as-brush, yarn/thread product matching (Supplies), and symbol category pickers (numbers / letters / arrows).
- Ideas for later: a public/community chart gallery (popular charts, creators, publishing), more garments (cardigan, mittens, socks) with pattern placement options on the knit preview, and a companion mobile-friendly view.
