# 🧵 StitchGrid

**Design stitch charts. Let your agent do the clicking.**

StitchGrid is a cozy, local-first **pattern studio for pixel art, cross-stitch, fuse beads, diamond painting, knitting and crochet**. Draw charts by hand in a fast, thoughtful browser editor, watch them appear live on a knitted sweater or beanie, follow along in Make mode, and export print-ready charts, vector PDFs and row-by-row pattern sheets. And when you want a co-designer, any MCP-capable AI agent can build, look at, and refine charts right alongside you.

<p align="center">
  <img src="docs/screenshots/landing.png" alt="StitchGrid home page — design stitch charts, let your agent do the clicking" width="100%">
</p>

> **Draw it yourself · Preview it live · Export it ready to make · Or hand the needles to an AI agent.**

---

## ✨ Why you’ll love it

- **Six crafts, one studio** — Pixel art, cross-stitch, fuse beads, diamond painting, knitting and crochet, each with its own default size, palette and symbol/unit conventions. Knitting and crochet palette entries carry stitch metadata (code, consumes, produces, no-stitch) for craft-aware instructions and checks.
- **A real, joyful editor** — Draw, erase, fill, line, rectangle, eyedropper, pan/zoom/fit, undo/redo, autosave and rename — all with keyboard shortcuts and zero setup.
- **Selection that behaves like a design tool** — Marquee, row/column header selection, copy/cut/paste/duplicate, mirror, rotate, fill, border, crop, drag-to-move, pattern matching and a magic wand.
- **Live knit preview** — See your chart tiled across a sweater or beanie in real time, with realistic stockinette and rib-knit stitch structure.
- **Pattern sheets ready for the craft table** — Beautiful row-by-row written instructions in Markdown, plain text or JSON, complete with symbols and color legends. Knitting/crochet charts use stitch codes (k3, p2, yo, k2tog…), RS/WS row directions, in-the-round and C2C modes, plus custom pattern notes.
- **Exports for every maker** — Numbered chart PNG, high-res PNG, SVG, vector PDF print sheets (single or multi-page), colored XLSX spreadsheets, DOCX pattern documents, legend-only key sheets, selection-only exports, Markdown, plain text, JSON and share links. Shift printed starting row/column numbers and customize major/minor grid guide intervals.
- **Take a chart offline** — Export a single self-contained **offline HTML** file with the chart, color/stitch key, written pattern sheet and interactive Make mode. It makes no network requests, opens straight from `file://` on a phone or laptop, and saves progress in the browser’s local storage — no server, account or internet connection needed.
- **Install it like a desktop app (PWA)** — Open StitchGrid in Chrome, Edge or Safari on Windows, macOS or Linux and install it as a standalone app with its own window, taskbar/Dock icon, app shortcuts and cached offline shell — no separate desktop download required. Charts and projects still sync with your StitchGrid server.
- **Your history, always safe** — Every edit creates a version snapshot you can browse and restore. Undo/redo works across resizes too.
- **Smart palettes** — Add or edit colors, hex values and symbols inline, select every stitch of a color, replace or merge & drop colors across all layers, swap two colors across all layers, merge near-duplicate shades with a live preview slider, and remove unused colors in one click (protecting hidden layers).
- **Layers** — Stack editable layers (bottom→top) with add, duplicate, inline rename, up/down reorder, stitch counts, visibility, lock, **merge down**, and **flatten all/visible** controls. Move or copy a selection straight onto a new layer from the selection bar, right-click menu or Layers panel. Every layer change is undoable and versioned.
- **Pattern check** — A dedicated check drawer compares each knitting/crochet row’s consumed stitches with the previous row’s produced stitches, flags mismatches and empty rows, and shows a per-row balance table.
- **Make mode** — A focused follow-along view with row/column/diagonal cursors, start-from edge/corner, dimming strategies and strength, tap/drag cell marking, written-row panel and progress saved to the chart (synced via the API) — or grab the offline HTML copy from the header / export menu.
- **Repeat tiling** — Select a motif and tile it across and down (with optional gaps) in one undoable op, with a live footprint preview and edge-clipping warning.
- **QR code → stitch chart** — New chart panel → **QR code** encodes a website, text, email address or phone number into a scannable chart. Tune stitches per module, quiet zone, error correction and dark/light colors, preview it live, then edit it like any other chart.
- **Mockup image / Stitch Fiddle SVG → pattern** — Upload a PNG/JPG/WebP on the dashboard (or **Arrange → Import from image…** in the editor), drag to crop just one region, and let StitchGrid auto-detect the grid (columns, rows, fractional cell pitch & offset) and dominant colors. Nudge cell size/offset, pick **majority area** or **nearest center** sampling, turn the background into empty cells, preview the detected palette and quantized grid before saving. Stitch Fiddle SVG exports (with a `<g id="Grid">` cell-rect layer) are also accepted and parsed directly for exact cells/colors without rasterizing — margins, ruler numbers and grid highlights are ignored. Also available as a REST preview (`POST /api/import/image`), one-shot create (`POST /api/charts/import`) and MCP tools (`import_image`, `import_grid`).
- **Built for AI agents (when you want one)** — A 24-tool MCP server plus a REST API, with a visual feedback loop so your agent can *see* what it draws and iterate.
- **Local-first and private** — Everything lives in a SQLite file on your machine with no login gate required; no cloud, no lock-in.

---

## 🖼 A quick tour

### 🎨 The editor

![StitchGrid editor showing the Little Bluebird chart, tools, palette and live knit preview pane](docs/screenshots/editor.png)

- **Landing/dashboard** (`/`) — Pick a craft, name your chart and jump into the editor — or switch the **New chart** card to **Import from image** to upload a PNG/JPG, drag a crop region on the image, fine-tune the grid overlay, and preview the quantized grid + detected palette before creating the chart. Your charts grid shows live previews with inline delete confirm, and the “For agents” section has copyable MCP/REST setup snippets.
- **Canvas & tools** — Pan, zoom and fit a numbered grid with a quick color strip, draggable palette, title rename, undo/redo, autosave, export menu (PNG, high-res PNG, SVG, PDF, XLSX, DOCX, offline HTML, Markdown, JSON, share link) with a **Customize & split export** studio (toggle grid/numbers/symbols/legend/title, tune border darkness/thickness and grid line darkness, choose cell size, and split large charts into printable pages with per-page captions and global coordinates — multi-page downloads arrive as a ZIP), written-instructions drawer, version timeline drawer with restore, and an “agent-ready chart” card with a copyable agent prompt.
- **Import into an existing chart** — **Arrange → Import from image…** replaces the grid and palette as a new version (undoable with ⌘Z). Choose *Detect colors from image* or *Use chart’s colors* to quantize a reference into your existing palette.
- **Row & column numbers with header selection** — Numbered gutters surround the grid on all four sides with multiples of 5 and 10 emphasized, thinning to every 5th label when zoomed far out. Numbering matches Stitch Fiddle: columns count right to left and rows bottom to top (row 1 and column 1 are at the bottom-right working edge). **Click a column or row number to select that whole column/row, drag across numbers to select several, or click a corner square to select the whole chart.** It switches to Select automatically, highlights headers like a spreadsheet, and the selection supports every action in the selection bar.
- **Arrange menu** — Whole-chart mirror horizontally/vertically, rotate left/right, **Move whole chart…** (shift every cell by rows/columns in any direction, undoable), a **Canvas size & borders dialog** (set an exact width/height — crops or pads with empty squares — or add/remove space on any side while existing art shifts instead of being cropped; undo/redo works across size changes), and **Import from image…** to replace the chart with an image-derived grid.
- **Palette tools** — Add colors, edit name/hex/symbol inline in an anchored popover, swap colors, replace or merge & drop across all layers, merge near-duplicate shades with a similarity slider, and remove unused colors in one undoable step. Hover any swatch to edit or select all stitches of that color. See **[docs/FEATURES.md](docs/FEATURES.md)** for the full editor, context menu, mirror drawing and palette guide.

### ✂️ Sections, patterns and selections

- **Section selection tool** — Pick `Select` and drag a marquee over any rectangular section. A compact **icon-only** action bar offers **Copy, Cut, Paste, Duplicate, Delete, Mirror H, Mirror V, Rotate L, Rotate R, Fill, Border, Crop, Matches, Deselect** — hover any icon for its tooltip and shortcut. The `W × H` and `r1 c1 → r2 c2` readout sits unobtrusively in the bottom status bar, and a layout toggle switches the bar between a horizontal strip and a vertical column docked at the top-right of the canvas (remembered in localStorage). The contextual selection toolbar can be pinned to the header, switches between labelled and icon-only buttons (with instant tooltips when labels are hidden), includes one-click **Add row** / **Add column** insertions, and has a horizontal/vertical orientation toggle.
- **Move, nudge and paste** — Drag inside a selection to move it with a live ghost preview (selections can cross the grid edge without losing stitches; drop clips to the grid), nudge with the arrow keys (Shift = 5 cells), or paste a copied section with a click-to-place ghost preview. **Paste new** and **New layer** move selected stitches onto their own layer without overwriting what is below. **Border** draws a 1-cell outline around the section in the current color; **Crop** crops the whole chart down to it. Everything is a single versioned, undoable op.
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
- **Share links** — Every chart has an unguessable URL within your studio.

---

## 🆕 Features & how to use them

Everything below works in the browser editor with full undo/redo (`⌘Z` / `Ctrl+Z`) and automatic versioning. For deeper details, see **[docs/FEATURES.md](docs/FEATURES.md)**.

| Feature | What it does | How to use it |
| --- | --- | --- |
| **No-login local studio** | Opens straight into your workspace with no sign-up or login screen. | Launch the app and start creating or editing charts right away (`usr_local`). |
| **Installable desktop app (PWA)** | Adds an **Install desktop app** / **Install app** button, standalone window, taskbar/Dock icon, app shortcuts and an offline app shell. | Click **Install desktop app** on the home page (or **Install app** in the studio/profile header), or use your browser’s install menu — see below. |
| **Redesigned toolbar & View menu** | Decluttered header clusters, quiet metadata, toggle switches for grid/guide/symbols/numbers/selection bar, and a mobile `More` menu. | Click the **sliders icon** in the header for View options; on phones (`< 640px`), tap **⋯** (`More`) for extra tools and zoom controls. |
| **Compact left tool rail** | Active color chip, grouped painting vs. selection vs. mirror tools, Grid & Symbols toggles, and a live zoom `%` readout. | Click the **color chip** to jump back to Draw (`B`), or click the **zoom `%`** readout to Fit to screen (`0`). |
| **Right-click context menu** | Viewport-clamped menu with shortcut hints tailored to your selection or clicked cell. | **Right-click** any cell or selection to copy, cut, flip, rotate, fill, border, repeat, insert a row/col, pick/select color, or send to a new layer. |
| **Move / Copy selection to layer** | Lifts or duplicates selected stitches onto a brand-new `Layer N` (falls back to the flattened visible chart when copying from a blank active layer). | Select squares, then choose **Move to layer** or **Copy to layer** from the selection bar, right-click menu, or Layers panel. |
| **Inline color edit, stitch settings & swap** | Edit name, hex, 1-char symbol, **knitting/crochet stitch metadata** (`code`, `uses`, `makes`, `no-stitch` with presets), replace/merge across all layers, or swap two colors. | Click the **active swatch** again (or hover **pencil icon**). Quick yarn presets sit inside **Add color (`+`)**. |
| **Merge near-duplicate shades** | Groups close colors around the most-used shade with a live preview slider (`5–60`). | Click the **Merge** button at the bottom of the palette rail, adjust the threshold slider, and confirm. |
| **Remove unused colors** | Deletes unused colors in one click while checking **all layers** (including hidden/covered) so nothing on hidden layers is lost. | Click the badged **trash icon** at the bottom of the palette rail (or on mobile's palette bar). |
| **Inline layer rename & reorder** | Rename layers in place, reorder them front/back, and see live per-layer stitch counts (`empty` when 0). | **Double-click** a layer name (or click its pencil) and press `Enter` to save; use **▲ / ▼** to reorder. |
| **Merge down & Flatten** | Combine a layer into the one directly below, or flatten all/visible layers into a fresh `Base` layer safely. | Click **Merge down** on any layer above the bottom, or **Flatten all layers** / **Flatten visible (N hidden)** at the bottom of the Layers panel. |
| **Mirror symmetry drawing** | Live **L↔R**, **T↕B**, or **4-way** symmetry with dashed center axes and ghost hover outlines across Draw, Erase, Fill, Line, and Rect. | Toggle the **L↔R** and/or **T↕B** mirror buttons on the left tool rail (or in the mobile `More` menu). |
| **Row & column crosshair guide** | Soft teal hover band and highlighted ruler numbers make tracking rows and columns effortless. | On by default; toggle in **View options → Row & column guide**. |
| **Mobile touch, Pan mode & active tool strip** | Smoother frame-batched touch drawing with coalesced moves, one-finger **Pan** mode, always-visible active tool & gesture hint strip, 36px mobile swatches, tablet palette rail (`640px+`), and details drawer backdrop. | On phones, tap **Pan** beside the active tool badge to drag around without drawing; two-finger pinch zooms anytime. |
| **Quick actions (`⌘K`), layer guard & named Undo** | Searchable command palette & chart switcher, floating locked/hidden layer warning with one-click **Unlock** / **Show**, named **Undo/Redo** tooltips & toasts, and interactive status bar (live color chip, layer pill, click-to-fit readout). | Press **⌘K** (or **Ctrl+K**) or click **Actions ⌘K** in the editor header (or top of the mobile **⋯** menu). |
| **Upgraded Make mode** | Row/column/diagonal cursors, start edge, dimming & brightness slider, numbered gutters, zoom/fit, tap-or-drag marking, live written row readout, shortcuts (`?`), and Offline HTML download. | Open any chart and click **Make mode** (or visit `/make/<id>`). |
| **6 knit preview placements** | **Motif**, **Repeat**, **Band**, **Hem**, **Yoke**, and **Pocket** (left-chest crest / compact beanie emblem) synced across live pane and modal. | Pick any layout under **Placement** / **Layout** in the Live preview pane or Knit preview modal. |
| **Home chart search & craft filter** | Instant search by title or craft, craft filter chips with live counts, and sort by Recent, Name A–Z, Most stitches, or Largest grid. | Use the toolbar right above **Your charts** on the home page. |
| **Interactive `/features` guide** | Color-coded in-app handbook with **8 live hands-on demos**, searchable explorer, and a live keyboard shortcut tester. | Open **Features** from the home nav bar, **View options → Feature guide**, or the mobile **⋯** menu. |
| **Clean home navigation** | Single-line 3-zone header (`Projects`, `Charts`, `Features`, `Agents`, `API docs`, and `New chart`). | Navigate cleanly on any screen width; `Beanie design` lives in the mobile menu and footer. |

---

## 🚀 Quick start

You’ll need [Bun](https://bun.sh).

```bash
bun install
bun run dev        # API :3001 + web editor :5173
```

Open **http://localhost:5173** — you’ll land straight in the studio with the chart creator, your charts and the agent setup section (no sign-in required in local single-user mode).

First time? Seed two demo charts and run a live agent-style MCP demo (both need `STITCHGRID_API_KEY`, or seed can log in with `STITCHGRID_EMAIL` + `STITCHGRID_PASSWORD`):

```bash
STITCHGRID_API_KEY=sg_... bun run seed   # Little Bluebird (pixel 20×20) + Sweet Strawberry (cross-stitch 16×16)
STITCHGRID_API_KEY=sg_... bun run demo   # real MCP client creates "Sunset over the Hills" and renders exports/sunset-over-the-hills.png
```

| Command | What it does |
| --- | --- |
| `bun run dev` | API (Elysia, `:3001`) + web editor (Vite, `:5173`) together |
| `bun run build` | Build the web editor into `apps/web/dist` (including the PWA manifest, icons and generated `sw.js`) |
| `bun run start` | Production mode: one port (`:3001`) serves the API **and** the built web app (plus `/docs`) |
| `bun run mcp` | The MCP server over stdio (this is what MCP clients launch) |
| `bun run pair` | Device-code pairing flow; saves auto-refreshing credentials for MCP |
| `bun run seed` | Create demo charts through the public REST API |
| `bun run demo` | Run a full MCP client session (create → stamp → render → instructions) |
| `bun test` | Core engine, API, MCP & web selection-helper tests |
| `bun run typecheck` | TypeScript check for core, API, MCP and scripts |

Configuration lives in optional environment variables: `PORT` (default `3001`), `STITCHGRID_DB` (default `stitchgrid/data/stitchgrid.sqlite`, or `:memory:`), `STITCHGRID_API_URL` (default `http://localhost:3001`, used by MCP and scripts), `STITCHGRID_SESSION_DAYS` (default `30`) and `STITCHGRID_COOKIE_SECURE` (defaults to on when `NODE_ENV=production`). Accounts are required for `/api/*` data routes; charts and projects are scoped per user.

---

## 💻 Install as a desktop app (PWA)

StitchGrid is an installable **Progressive Web App**. Installing gives it its own window, taskbar/Dock icon, Start menu/Launchpad entry, jump-list shortcuts and an offline app shell — with no Electron download or code signing. The install buttons live on the landing hero, the studio workspace header, the profile header and the mobile menus, and hide automatically when StitchGrid is already running as an installed app.

- **Chrome / Edge (Windows, macOS, Linux):** click **Install desktop app** (or **Install app** in the studio), or use the install icon in the address bar. From the browser menu: Chrome → **Cast, save, and share → Install page as app**; Edge → **Apps → Install this site as an app**.
- **Safari on macOS Sonoma (17) or later:** **File → Add to Dock…**.
- **iPhone / iPad:** open in Safari → **Share → Add to Home Screen**.
- **Other browsers:** the install button explains which browser to use (Firefox desktop does not install PWAs).

**How it works**

- `apps/web/public/manifest.webmanifest` declares the standalone display mode, theme/background colors, 192/512 + maskable icons and app shortcuts (`Open studio`, `Feature guide`).
- `bun run build` generates `/sw.js` with a content-hash cache version and precaches every emitted JS/CSS/font asset, icon, the manifest and `/`. Navigations are network-first with a cached-shell fallback; static assets are cache-first.
- The service worker **never intercepts or caches** `/api/*`, `/docs`, `/mcp`, `/llms.txt`, `/agent.md` or non-GET requests, so signed-in chart data, session cookies and API responses always come straight from the network.
- The production API (`bun run start` / Docker image) serves `/manifest.webmanifest`, `/sw.js` and `/icons/*` alongside the SPA shell.

> **Requirements:** installability needs **HTTPS** (or `http://localhost` / `http://127.0.0.1`) because browsers only register service workers in a secure context. An installed app still talks to your StitchGrid server for charts, garments, projects and AI features, so keep the server running or reachable. If it is unreachable, the cached shell opens to a branded offline screen with a **Try again** button; individual charts can still be taken fully offline via **Offline HTML** export.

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

Register/sign in through the web app to get a session cookie, create a scoped API key in **Account settings → API keys** (default `read + write`, optional expiry/scopes/chart allowlist; keys cannot manage keys), and set it on the MCP server as `STITCHGRID_API_KEY` — the MCP client sends it as `Authorization: Bearer <key>`. Or use **device pairing** (`bun run pair --name "My agent"`, approve the printed `?pair=` link in the browser) to store auto-rotating short-lived credentials in `~/.config/stitchgrid/credentials.json` (no static key in the MCP config); manage/disconnect paired clients in **Account settings → Clients**. Every chart/project/garment mutation requires an optimistic-concurrency guard (`If-Match` / `expectedVersion`): missing → `428`, stale → `409` with diff, so user and agent edits don't silently overwrite each other.

### How the agent loop works

Driving a canvas-only chart editor through a browser means hundreds of blind clicks. In StitchGrid every chart operation is a logical, batchable call shared by the web editor, REST API and MCP server:

- **Logical grid coordinates** — 1-based `(row, col)` anywhere. No screen-pixel math.
- **Batch ops** — `set` hundreds of cells at once, `stamp` ASCII art, `fill`, `rect`, `line`, `replaceColor`, `swapColors`, `shift`, `flip`, region move/flip/rotate, `resize` with offsets, palette ops and more.
- **Bulk, image & SVG import** — `POST /api/charts` and `POST /api/charts/import` accept a full `cells` matrix or symbol-grid `rows` like `["DDTT..", "DDTT..", ".DD..."]` (no numeric indexing needed). `POST /api/import/image` previews a PNG/JPG/Stitch Fiddle SVG → pattern conversion and `POST /api/charts/import` creates it in one call; MCP exposes `import_grid` and `import_image`. SVG export (`format=svg`) includes a standard print layout plus `layout=stitchfiddle` for layered `<g id="Grid">` rects that re-import losslessly.
- **Visual feedback loop** — the MCP `render_chart` tool returns the rendered PNG back to the agent so it can *look* at what it drew and iterate on proportions, eyes and outlines.
- **Automatic versioning** — every edit or agent call creates a snapshot you can list and restore.
- **One shared core** — the editor, API and MCP all use the same engine, so behavior, error messages and rendering are identical.

There is also a ready-made MCP **prompt**, `design-chart`, that walks an agent through the full workflow. Colors can be referenced by palette id (`"blue"`), symbol (`"B"`) or hex (`"#1e88e5"`).

<details>
<summary><strong>All 24 MCP tools</strong></summary>

| Tool | Purpose |
| --- | --- |
| `list_crafts` | Crafts, default sizes, default palettes |
| `create_chart` | New blank chart (craft, size, optional custom palette) → returns id |
| `create_qr_chart` | QR code chart from text, URL, email or phone → returns id + QR metadata |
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
| `check_chart` | Stitch-count / pattern check with per-row balances |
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
| Previous / next palette color | `[` / `]` |
| Zoom in / out / Fit to screen | `+` / `-` / `0` (also Ctrl/⌘ + `+` / `-` / `0`, like browser zoom) |
| Undo / Redo | `⌘Z` / `⇧⌘Z` |
| Rectangular selection: Copy · Cut · Paste · Duplicate | `⌘C` · `⌘X` · `⌘V` · `⌘D` |
| Rectangular selection: Delete · Move · Mirror | `⌫` · arrows (Shift = 5 cells) · `H` / `V` |
| Color/pattern selection: Delete · Move · Mirror | `⌫` · arrows · `H` / `V` |
| Cancel / Deselect | `Esc` |
| Open the shortcut cheat sheet | `?` or the keyboard button in the header (editor, Make mode and project workspace) |
| Trackpad / pointer navigation | Two-finger scroll pans · pinch or `Ctrl/⌘ + scroll` zooms at the pointer · `Space + drag` or middle-button drag pans with a mouse |

---

## 🛠 Under the hood

Built with **Bun**, **Elysia**, **Drizzle ORM + SQLite**, **TanStack (Router, Query, Form)**, **Vite + Tailwind v4** and the official **Model Context Protocol SDK**.

- **Interactive API docs** (Scalar, generated from OpenAPI 3): `http://localhost:3001/docs` · OpenAPI JSON: `/docs/json`
- **AI-agent quickstart**: `http://localhost:3001/llms.txt` (alias `/agent.md`) — one Markdown file with the base URL, REST quick start, conventions, ops, MCP config and endpoint list
- **[docs/FEATURES.md](docs/FEATURES.md)** — complete guide to the editor toolbar, View options, context menu, palette cleanup tools, layering upgrades, mirror symmetry drawing, crosshair guide and mobile/tablet polish
- **[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)** — full REST API reference, ops reference, curl tour, architecture map, data model and test suite details
- **[docs/PLAYBOOKS.md](docs/PLAYBOOKS.md)** — short task playbooks for bug fixes, features, refactors, UI changes, persistence changes and docs updates

---

## 🧭 Known limitations & roadmap ideas

- Local single-user mode is active (the login gate is disabled and edits save to the local studio profile `usr_local`).
- Editor ops cover grid crafts; free-form crochet symbol charts and special cross-stitch stitches (half/quarter/knot) are future work. Dithering on image import is not offered (cell colors are quantized without dithering).
- MCP is stdio only; a hosted Streamable-HTTP MCP endpoint could sit on top of the same tools.
- No DB migrations yet — schema is bootstrapped with `CREATE TABLE IF NOT EXISTS`; switch to `drizzle-kit` migrations when the schema evolves.
- Not yet implemented: background-image/reference layers with opacity, layer groups (merge-down and flatten are implemented), “Paste as new chart”, yarn/thread product matching (Supplies), and EPS/ODT exports (PNG, SVG, PDF, XLSX and DOCX are supported).
- Ideas for later: a public/community chart gallery (popular charts, creators, publishing), more garments (cardigan, mittens, socks) with pattern placement options on the knit preview, and an upgraded mobile-focused Make mode.
