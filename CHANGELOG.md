# Changelog

All notable changes to StitchGrid are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased] — 2026-12-29

### Added

- **Image import workspace** — The “Import from image” flow now opens wide and centered when its
  tab is active, with the settings panel hidden by default (toggleable via **Show fields**), so
  the source and quantized previews get the available horizontal and vertical space.
- **Side-by-side previews with solo mode** — Source image and quantized preview render at equal
  width/height, and each section has a top-right **Source only** / **Quantized only** toggle to
  expand that preview full-width and hide the other. Quantized previews now draw inner grid
  lines, an outer border and row/column numbers so the output matches the final chart.
- **Image clarity** — New 0–100 control (default 35% in the UI, `clarity` in the API) merges
  subtle gradients and near-identical shades before quantization, reducing noisy extra colors in
  photos and shaded mockups. Available in both standard grid and generic image modes.
- **Multi-cell measure area** — Drag a box over a large repeated block and enter how many columns
  and rows it spans to calibrate cell pitch, with optional edge snapping. The selected box can be
  moved/resized directly via drag and 8 handles, constrained to the current crop.
- **Floating measure zoom** — The zoom loupe shows the selected area plus surrounding pattern
  context, stays visible after selection, can be dragged anywhere on the page (including outside
  the source section) and hidden by double-clicking its header or using its close button; selecting
  or adjusting a measure box brings it back automatically.
- **Repeating pattern loops** — Automatic repeat detection reports the detected tile size, repeat
  counts and match confidence for both grid and photo imports. **Loop repeating pattern** rebuilds
  each repeat from a majority-vote tile to clean mis-sampled cells while preserving the silhouette;
  horizontal-only and vertical-only loops are supported alongside full 2D repeats.
- **Palette merge/delete** — Palette preview entries can be merged into another color or deleted
  (clearing those cells), with a **Reset colors** action. Quantized preview, stats and the final
  imported chart update immediately.
- **API support** — `/api/import/image` accepts `clarity`, documents it in import field help, and
  runs repeating-tile detection diagnostics for all import modes.

### Changed

- Image-mode create section widens to `max-w-[1800px]` and centers on the dashboard; other create
  tabs stay at `max-w-6xl`. The editor image-import dialog uses the full available viewport width.
- The multi-part project importer now clears the selected part and cancels active drags on **Esc**,
  blurring focused inputs first.

### Fixed

- **Snapped measure boxes no longer shrink the grid** — Lattice offsets are normalized to
  `(-pitch, 0]` and row/column coverage rounds outward with `ceil`, so a snapped grid fully covers
  the selected crop area instead of leaving an inset grid.
- **Crisper zoomed previews** — Source canvas backing resolution scales with display zoom and DPR
  (capped at 4096 px) so grid overlays and handles stay sharp when zoomed; quantized preview
  backing resolution was increased for clearer grid lines and numbering.
- **Faster initial loads** — Hashed production assets now serve with gzip compression and a
  one-year immutable cache header, cutting the main JS transfer from ~509 KB to ~164 KB and CSS
  from ~134 KB to ~20 KB while making repeat visits load from browser cache.

### Tests

- Added core coverage for clarity merging, multi-cell sample-box snapping/coverage, and
  horizontal, vertical and 2D repeating-tile detection/reconstruction.

## [Unreleased] — 2026-12-21

### Added

- **Main sync check** — Demo changelog entry (2026-12-29) to verify Google AI Studio can fetch
  the latest `main` branch from GitHub.
- **Offline chart export** — Single self-contained HTML files (`GET /api/charts/:id/offline`)
  embedding the chart grid, legend/stitch key, written pattern sheet and interactive Make mode.
  Files make no network requests, work from `file://`, and save progress in browser
  `localStorage`. Accessible from the editor Export menu and Make mode header.
- **Knitting and crochet crafts** — Craft presets, stitch metadata on palette entries
  (code, consumes, produces, no-stitch), stitch-aware written instructions with RS/WS
  directions, flat/round/C2C modes and custom pattern notes.
- **Gauge and finished size** — Swatch gauge inputs across charts, projects and instructions
  convert grid dimensions into finished centimetres/inches.
- **Make mode** — Dedicated follow-along route with row/column/diagonal cursors, start-from
  edge/corner, dimming strategies, tap/drag cell marking, pattern-sheet panel and progress
  synced through the API with local fallback.
- **Pattern check** — Per-row consumed/produced stitch balance table, mismatch and empty-row
  warnings in the editor, REST (`GET /api/charts/:id/check`) and MCP (`check_chart`).
- **Repeat tiling** — Undoable `tileRegion` op and dialog to tile a selection across and down
  with optional gaps and a live footprint preview.
- **QR code → chart** — Dashboard flow, `POST /api/charts/qr` and `create_qr_chart` MCP tool
  with error correction, module sizing, quiet zone and color controls.
- **Accounts and API keys** — Local users, sessions and API keys in SQLite, login/register/
  logout UI, rate limiting, per-user chart and project ownership, and bearer-key auth for MCP.
- **Expanded exports** — Vector PDF (single and multi-page), colored XLSX workbooks and DOCX
  pattern documents; export studio controls for borders, grid emphasis, numbering offsets and
  guide intervals, selection/slice exports, legend-only sheets and printable page splitting.
- **Multi-part projects** — Independent charts with placement boxes for mixed-gauge mockups,
  composite rendering/instructions, atomic multi-part ops, gauge inheritance and matching
  REST/MCP tooling.
- **Editor and palette improvements** — Pin/label/orientation options for the selection toolbar,
  editor view menu options, stitch metadata editing in the palette, and resizable pattern-sheet
  layouts.
- **Expanded MCP toolset** — 24 tools including QR creation, pattern check, project management
  and image/project imports, plus updated `/llms.txt` agent guide.
- **Task playbooks** — `docs/PLAYBOOKS.md` with checklists for fixes, features, refactors, UI,
  persistence and docs changes.

### Changed

- Data routes now require authentication; all charts and projects are scoped to their owner.
- Printed chart numbering follows Stitch Fiddle ordering (columns right→left, rows bottom→top)
  across editor gutters, renders and written rows.
- Rewrote the README to cover all six crafts, Make mode, richer exports and the new agent tools.
- Expanded API documentation, OpenAPI schemas and `/llms.txt` endpoint/ops references.

### Fixed

- Active direction button label in the offline HTML Make mode remains legible when selected.

### Security

- Passwords hashed with `Bun.password`; session tokens and API keys stored as SHA-256 hashes.
- Session cookie is `HttpOnly`, `SameSite=Lax`, and `Secure` by default in production.
- User-controlled chart content is safely escaped in the standalone offline HTML export.
