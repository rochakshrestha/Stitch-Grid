# 🧵 StitchGrid

**Design stitch charts. Let your agent do the clicking.**

StitchGrid is a cozy, local-first **pattern studio for pixel art, cross-stitch, fuse beads and diamond painting**. Draw charts by hand in a fast, thoughtful browser editor, watch them appear live on a knitted sweater or beanie, and export print-ready charts and row-by-row pattern sheets. And when you want a co-designer, any MCP-capable AI agent can build, look at, and refine charts right alongside you.

<p align="center">
  <img src="docs/screenshots/landing.png" alt="StitchGrid home page — design stitch charts, let your agent do the clicking" width="100%">
</p>

> **Draw it yourself · Preview it live · Export it ready to make · Or hand the needles to an AI agent.**

---

## ✨ Why you’ll love it

- **Four crafts, one studio** — Pixel art, cross-stitch, fuse beads and diamond painting, each with its own default size, color palette and symbol/unit conventions.
- **A real, joyful editor** — Draw, erase, fill, line, rectangle, eyedropper, pan/zoom/fit, undo/redo, autosave and rename — all with keyboard shortcuts and zero setup.
- **Selection that behaves like a design tool** — Marquee, row/column header selection, copy/cut/paste/duplicate, mirror, rotate, fill, border, crop, drag-to-move, pattern matching and a magic wand.
- **Live knit preview** — See your chart tiled across a sweater or beanie in real time, with realistic stockinette and rib-knit stitch structure.
- **Pattern sheets ready for the craft table** — Beautiful row-by-row written instructions in Markdown, plain text or JSON, complete with symbols and color legends.
- **Exports for every maker** — Numbered chart PNG, high-res PNG, SVG, Markdown, JSON and share links.
- **Your history, always safe** — Every edit creates a version snapshot you can browse and restore. Undo/redo works across resizes too.
- **Smart palettes** — Add or edit colors and symbols, swap colors, remove unused colors, see stitch counts, and select every stitch of a color in one click.
- **Mockup image → pattern** — Upload a PNG/JPG on the dashboard (or **Arrange → Import from image…** in the editor), drag to crop just one region, and let StitchGrid auto-detect the grid (columns, rows, fractional cell pitch & offset) and dominant colors. Nudge cell size/offset, pick **majority area** or **nearest center** sampling, turn the background into empty cells, preview the detected palette and quantized grid before saving. Also available as a REST preview (`POST /api/import/image`), one-shot create (`POST /api/charts/import`) and MCP tools (`import_image`, `import_grid`).
- **Built for AI agents (when you want one)** — An 18-tool MCP server plus a REST API, with a visual feedback loop so your agent can *see* what it draws and iterate.
- **Local-first and private** — Everything lives in a SQLite file on your machine. No accounts, no cloud, no lock-in.

---

## 🖼 A quick tour

### 🎨 The editor

![StitchGrid editor showing the Little Bluebird chart, tools, palette and live knit preview pane](docs/screenshots/editor.png)

- **Landing/dashboard** (`/`) — Pick a craft, name your chart and jump into the editor — or switch the **New chart** card to **Import from image** to upload a PNG/JPG, drag a crop region on the image, fine-tune the grid overlay, and preview the quantized grid + detected palette before creating the chart. Your charts grid shows live previews with inline delete confirm, and the “For agents” section has copyable MCP/REST setup snippets.
- **Canvas & tools** — Pan, zoom and fit a numbered grid with a quick color strip, draggable palette, title rename, undo/redo, autosave, export menu (PNG, high-res PNG, SVG, Markdown, JSON, share link) with a **Customize & split export** studio (toggle grid/numbers/symbols/legend/title, tune border darkness/thickness and grid line darkness, choose cell size, and split large charts into printable pages with per-page captions and global coordinates — multi-page downloads arrive as a ZIP), written-instructions drawer, version timeline drawer with restore, and an “agent-ready chart” card with a copyable agent prompt.
- **Import into an existing chart** — **Arrange → Import from image…** replaces the grid and palette as a new version (undoable with ⌘Z). Choose *Detect colors from image* or *Use chart’s colors* to quantize a reference into your existing palette.
- **Row & column numbers with header selection** — Numbered gutters surround the grid on all four sides with multiples of 5 and 10 emphasized, thinning to every 5th label when zoomed far out. **Click a column or row number to select that whole column/row, drag across numbers to select several, or click a corner square to select the whole chart.** It switches to Select automatically, highlights headers like a spreadsheet, and the selection supports every action in the selection bar.
- **Arrange menu** — Whole-chart mirror horizontally/vertically, rotate left/right, a **Canvas size & borders dialog** (set an exact width/height — crops or pads with empty squares — or add/remove space on any side while existing art shifts instead of being cropped; undo/redo works across size changes), and **Import from image…** to replace the chart with an image-derived grid.
- **Palette tools** — Add colors, edit colors & symbols (customize the glyph each color uses on charts), swap colors, and remove unused colors in one undoable step. Each palette row has a pointer button to select all stitches of that color (disabled at 0 stitches).

### ✂️ Sections, patterns and selections

- **Section selection tool** — Pick `Select` and drag a marquee over any rectangular section. A compact **icon-only** action bar offers **Copy, Cut, Paste, Duplicate, Delete, Mirror H, Mirror V, Rotate L, Rotate R, Fill, Border, Crop, Matches, Deselect** — hover any icon for its tooltip and shortcut. The `W × H` and `r1 c1 → r2 c2` readout sits unobtrusively in the bottom status bar, and a layout toggle switches the bar between a horizontal strip and a vertical column docked at the top-right of the canvas (remembered in localStorage). The pixel-set toolbar uses the same icon-only style and orientation toggle.
- **Move, nudge and paste** — Drag inside a selection to move it with a live ghost preview, nudge with the arrow keys (Shift = 5 cells), or paste a copied section with a click-to-place ghost preview. **Border** draws a 1-cell outline around the section in the current color; **Crop** crops the whole chart down to it. Everything is a single versioned, undoable op.
- **Duplicate** places a **complete, non-overlapping copy** of the whole selection directly **below**, otherwise **right**, **above**, or **left** (wherever there is room), selects the new copy, and lets you drag to fine-tune. Multi-row bands or full-width rows become a separate copy rather than an overlapping shift. If the chart is too full it falls back to a small overlapping offset with a hint to drag it away; if the selection fills the chart it tells you there is no room.
- **Pattern matches** — With a rectangular selection active, press **Matches**: the editor finds every exact copy of that motif across the chart (colors *and* empty cells must match) and turns all matched cells into a pixel-set selection (e.g. `Pattern 3×3 · 4 matches`). From there you can **Fill** every copy, **Delete**, **Crop** to their bounds, drag/arrow-move the whole set, or **Deselect**.
- **Magic wand — select similar color** (`W`) — Pick `wand` in the left toolbar and choose a mode above the canvas:
  - **Same color** — every stitch using the clicked palette color
  - **Similar colors** — the clicked color plus palette colors within a close RGB distance (e.g. Red also grabs Pink)
  - **Connected shape** — only the 4-connected blob of same-colored stitches you clicked

  The pixel-set toolbar offers **Add similar / Exact only**, **Mirror H / V**, **Rotate L / R** (inside the selection’s bounding box), **Fill**, **Crop**, **Delete** and **Deselect**. Drag any selected cell to move just those stitches with a live preview, nudge with arrow keys, or press `⌫` to delete. Selected stitches are outlined while everything else dims, and row/column headers light up for their bounds.

### 🧶 See it before you make it

![Knit preview modal showing Little Bluebird knitted across a sweater, with sweater/beanie toggle and SVG download](docs/screenshots/knit-preview.png)

- **Live knit preview** — A docked **Live preview** pane sits beside the canvas and shows your chart tiled across a knitted **Sweater** or **Beanie** in real time. It updates on every committed edit *and even mid-stroke while you drag* draw/erase strokes and line/rectangle shapes (the status dot switches to “Painting live…” until you release). Toggle garments in the pane, expand to the full **Knit preview** modal, or show/hide the pane with the eye button in the header (remembered in localStorage).
- **Realistic knit structure** — The mockup is rendered from actual stitch sprites instead of flat squares: every chart square becomes a **stockinette V-stitch** (two shaded yarn legs with dark groove outlines, highlights and a tiny top notch), and empty squares are knitted in the base yarn so the fabric is continuous. Cuffs, hem, brim and collar use a **rib-knit** texture with alternating raised knit columns and recessed purl columns with horizontal bumps. Fabric shading gradients add volume on top. Tiles are generated on a canvas at high resolution (per-color sprites) so they stay crisp when zoomed.
- **Preview zoom & pan** — The live preview **starts zoomed in (2.1×) on the chest motif** so you can see the knit structure right away. Both the live pane and the full modal have overlay controls: **− / +** zoom (1×–6×), a live zoom readout, a reset-to-fit button, **double-click to zoom toward the cursor**, and **drag to pan** while zoomed (double-click again at max zoom resets).
- **Knit preview modal** — The shirt icon in the editor header opens the large mockup view (default 1.5× zoom) with the same realistic stockinette/rib rendering. Switch Sweater/Beanie, zoom/pan, and download the mockup as SVG (the bitmap stitch tiles are embedded as data URLs).

### 📋 Pattern sheets ready for the craft table

![Written instructions drawer for Sweet Strawberry showing the color legend and row-by-row stitch instructions](docs/screenshots/instructions.png)

- **Written instructions drawer** — A row-by-row pattern sheet in **Markdown**, **Plain text** or **JSON**, with a color/symbol legend and run-length stitch counts (e.g. `2 Red · 1 White · 8 Red`). Copy the Markdown or download it.
- **Runs for every maker** — Cross-stitch and diamond-painting charts automatically show symbols so they stay readable on paper; numbered PNG charts include the grid and legend, and high-res PNGs are ready for printing.
- **Share links** — Every chart has an unguessable URL you can share with a crafty friend.

---

## 🚀 Quick start

You’ll need [Bun](https://bun.sh).

```bash
bun install
bun run dev        # API :3001 + web editor :5173
```

Open **http://localhost:5173** — you’ll land in the studio with the chart creator, your charts and the agent setup section.

First time? Seed two demo charts and run a live agent-style MCP demo:

```bash
bun run seed       # Little Bluebird (pixel 20×20) + Sweet Strawberry (cross-stitch 16×16)
bun run demo       # real MCP client creates "Sunset over the Hills" and renders exports/sunset-over-the-hills.png
```

| Command | What it does |
| --- | --- |
| `bun run dev` | API (Elysia, `:3001`) + web editor (Vite, `:5173`) together |
| `bun run build` | Build the web editor into `apps/web/dist` |
| `bun run start` | Production mode: one port (`:3001`) serves the API **and** the built web app (plus `/docs`) |
| `bun run mcp` | The MCP server over stdio (this is what MCP clients launch) |
| `bun run seed` | Create demo charts through the public REST API |
| `bun run demo` | Run a full MCP client session (create → stamp → render → instructions) |
| `bun test` | Core engine, API, MCP & web selection-helper tests |
| `bun run typecheck` | TypeScript check for core, API, MCP and scripts |

Configuration lives in three optional environment variables: `PORT` (default `3001`), `STITCHGRID_DB` (default `stitchgrid/data/stitchgrid.sqlite`, or `:memory:`) and `STITCHGRID_API_URL` (default `http://localhost:3001`, used by MCP and scripts).

---

## 🤖 Design with an AI agent

The MCP server in `apps/mcp` is a thin client over the REST API, so start the API first (`bun run dev` or `bun run dev:api`).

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

### How the agent loop works

Driving a canvas-only chart editor through a browser means hundreds of blind clicks. In StitchGrid every chart operation is a logical, batchable call shared by the web editor, REST API and MCP server:

- **Logical grid coordinates** — 1-based `(row, col)` anywhere. No screen-pixel math.
- **Batch ops** — `set` hundreds of cells at once, `stamp` ASCII art, `fill`, `rect`, `line`, `replaceColor`, `swapColors`, `shift`, `flip`, region move/flip/rotate, `resize` with offsets, palette ops and more.
- **Bulk & image import** — `POST /api/charts` and `POST /api/charts/import` accept a full `cells` matrix or symbol-grid `rows` like `["DDTT..", "DDTT..", ".DD..."]` (no numeric indexing needed). `POST /api/import/image` previews a PNG/JPG → pattern conversion and `POST /api/charts/import` creates it in one call; MCP exposes `import_grid` and `import_image`.
- **Visual feedback loop** — the MCP `render_chart` tool returns the rendered PNG back to the agent so it can *look* at what it drew and iterate on proportions, eyes and outlines.
- **Automatic versioning** — every edit or agent call creates a snapshot you can list and restore.
- **One shared core** — the editor, API and MCP all use the same engine, so behavior, error messages and rendering are identical.

There is also a ready-made MCP **prompt**, `design-chart`, that walks an agent through the full workflow. Colors can be referenced by palette id (`"blue"`), symbol (`"B"`) or hex (`"#1e88e5"`).

<details>
<summary><strong>All 18 MCP tools</strong></summary>

| Tool | Purpose |
| --- | --- |
| `list_crafts` | Crafts, default sizes, default palettes |
| `create_chart` | New blank chart (craft, size, optional custom palette) → returns id |
| `import_grid` | One-shot create from symbol-grid `rows` (e.g. `["DDTT..", "DDTT.."]`) or a numeric `cells` matrix, with optional palette + mapping |
| `import_image` | Import a PNG/JPG from a local `file_path` (or base64): auto-detects grid/palette/background, or tune `width`/`height`/`offset_x`/`offset_y`/`cell_width`/`cell_height`/`sample`/`max_colors`/`palette`/`background`/`crop`; `dry_run` previews without saving |
| `list_charts` / `get_chart` | Browse charts / read a chart as a compact ASCII map + legend |
| `draw_cells` | Set or erase individual cells (batch objects `{row, col, color}`) |
| `fill_region` | Flood fill a connected area |
| `draw_rect` / `draw_line` | Rectangle (filled/outline) / Bresenham line |
| `stamp_pattern` | Paste ASCII pixel art with char→color mapping (clipped at edges) |
| `edit_chart` | Power tool: raw ops batch (`clear`, `replaceColor`, `swapColors`, `shift`, `flip`, `moveRegion`, `flipRegion`, `rotateRegion`, `resize` with offsets, palette ops, …) |
| `transform_region` | Section actions in one call: `copy` / `move` (with `dRow`,`dCol` offset), `mirror-horizontal`, `mirror-vertical`, `rotate-right`, `rotate-left`, `delete`, `fill` |
| `render_chart` | **Returns the PNG to the agent** (+ optional `saveTo` path) — the see-what-you-draw loop |
| `get_instructions` | Row-by-row pattern sheet (Markdown / text / JSON) |
| `list_versions` / `restore_version` | Version timeline and restore |
| `delete_chart` | Remove a chart (destructive) |

</details>

### Example agent session

```
create_chart { title: "Sunset over the Hills", craft: "pixel", width: 16, height: 16 }   → id: uwdqh-bssvs
stamp_pattern { id, row: 3, col: 1, pattern: ["OOOO…", …], mapping: { O: "orange", Y: "yellow", … } }
draw_cells { id, cells: [{ row: 5, col: 12, color: "black" }, …] }
render_chart { id, cellSize: 28, title: true, legend: true, saveTo: "exports/sunset.png" }  → image returned to agent
get_instructions { id, format: "markdown" }
```

Importing existing artwork instead:

```
import_grid { title: "Mug", craft: "pixel", palette: [{ name: "Brown", hex: "#5b3a29", symbol: "D" }, …], rows: ["DD..DD", "DTTTTD", "DDDDDD"] }   → id
import_image { file_path: "mockups/cap.png", craft: "pixel", dry_run: true }   → preview PNG + ASCII + palette
import_image { file_path: "mockups/cap.png", craft: "pixel", title: "Cap", width: 50, sample: "majority" }   → created chart + preview PNG
```

---

## ⌨️ Keyboard shortcuts

| Action | Shortcut |
| --- | --- |
| Draw · Erase · Select · Wand · Fill · Line · Rect · Pick color | `B` · `E` · `S` · `W` · `G` · `L` · `R` · `I` (Alt-click also picks color) |
| Zoom in / out / Fit to screen | `+` / `-` / `0` |
| Undo / Redo | `⌘Z` / `⇧⌘Z` |
| Rectangular selection: Copy · Cut · Paste · Duplicate | `⌘C` · `⌘X` · `⌘V` · `⌘D` |
| Rectangular selection: Delete · Move · Mirror | `⌫` · arrows (Shift = 5 cells) · `H` / `V` |
| Color/pattern selection: Delete · Move · Mirror | `⌫` · arrows · `H` / `V` |
| Cancel / Deselect | `Esc` |

---

## 🛠 Under the hood

Built with **Bun**, **Elysia**, **Drizzle ORM + SQLite**, **TanStack (Router, Query, Form)**, **Vite + Tailwind v4** and the official **Model Context Protocol SDK**.

- **Interactive API docs** (Scalar, generated from OpenAPI 3): `http://localhost:3001/docs` · OpenAPI JSON: `/docs/json`
- **AI-agent quickstart**: `http://localhost:3001/llms.txt` (alias `/agent.md`) — one Markdown file with the base URL, REST quick start, conventions, ops, MCP config and endpoint list
- **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** — full REST API reference, ops reference, curl tour, architecture map, data model and test suite details

---

## 🧭 Known limitations & roadmap ideas

- Single-user local studio: no auth/accounts yet (charts are shareable by unguessable id). Add API keys/OAuth before exposing publicly.
- Editors ops cover grid crafts; craft-specific semantics for crochet/knitting (stitch types, increases/decreases, round instructions) are future work.
- Multi-zone / multi-density charts (e.g. a 50-column cap body and an 80-column cuff in one chart) are not supported natively yet — import regions separately (crop + 1×1 grid) or resample the finer region. Dithering on image import is not offered (cell colors are quantized without dithering).
- MCP is stdio only; a hosted Streamable-HTTP MCP endpoint could sit on top of the same tools.
- No DB migrations yet — schema is bootstrapped with `CREATE TABLE IF NOT EXISTS`; switch to `drizzle-kit` migrations when the schema evolves.
- PDF export isn’t implemented; use the high-res PNG chart for printing.
- Not yet implemented: multi-region “Select more”, layers / background image, “Download selection”, “Paste as new chart”, “Stamp” selection-as-brush, yarn/thread product matching (Supplies), and symbol category pickers (numbers / letters / arrows).
- Ideas for later: a public/community chart gallery (popular charts, creators, publishing), more garments (cardigan, mittens, socks) with pattern placement options on the knit preview, and a companion mobile-friendly view.
