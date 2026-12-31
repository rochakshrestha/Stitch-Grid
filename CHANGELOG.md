# Changelog

All notable changes to StitchGrid are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased] — 2026-12-29

### Added

- **Unified sweater styles: pullover and cardigan are one garment** — Garment Studio now has one
  Sweater garment with independent **Front** (`pullover` / `cardigan`), **Construction**
  (`drop` / `raglan` / `set-in` / `yoke`), **Neckline** (`crew` / `v-neck`), and **Sleeves**
  (`sleeves` / `sleeveless`) controls, so combinations such as a V-neck raglan cardigan or set-in
  cardigan work without duplicate options. Sweater bottom edges and sleeve cuffs can each use a
  **Ribbed** or **Rolled** stockinette finish (`sweater.hemFinish` / `sweater.cuffFinish`), with
  roll depth reusing `rib.rows` / `rib.cuffRows` and matching canvas badges, knit previews and
  written instructions. The published layout schema is now v2
  (`sweater.frontStyle`, `sweater.neckline`, `sweater.hemFinish`, `sweater.cuffFinish`); legacy
  `garment: "cardigan"` layouts, browser prefs, and API/fit inputs are normalized on read, and
  garment/project summaries expose `frontStyle` for cardigan labels. The chart editor's live preview and Knit preview modal replace the separate
  Cardigan tab with a Pullover/Cardigan toggle when Sweater is selected.
- **Export studio grid color, dark-cell contrast & faster live preview** — the Customize & split
  export dialog now has a manual grid line color picker and an **Auto-contrast grid lines on dark
  cells** toggle (new `gridColor` and `gridContrast` render options across SVG/PNG/PDF/Stitch Fiddle
  layouts, DOCX and `GET /api/charts/:id/render`). Live preview now requests a vector SVG instead of
  rasterizing full-resolution PNGs on the server, debounces rapid setting changes, keeps the
  previous preview visible while updating, and no longer remounts the image on every keystroke.
- **Layer groups & selected-layer canvas highlight** — layers can now be organized into named
  folders (`layerGroups: [{ id, name }]` + `layer.groupId`). New core ops `layerGroupCreate`,
  `layerGroupRename`, `layerGroupAssign`, `layerGroupUnassign` and `layerGroupRemove` keep grouped
  layers contiguous in the stack (existing reorder rejects splitting a group), `layerAdd` accepts an
  optional `groupId` to insert a blank layer into a group, and `layerDuplicate` preserves group
  membership. Groups persist through `charts.layer_groups`, snapshots/undo/redo and
  `PUT /api/charts/:id/state`, and empty groups are pruned. The editor’s Layers panel renders
  collapsible group folders with inline rename, group visibility/lock toggles and ungroup, plus a
  per-layer group menu (new group, group with layer below, move to existing group, remove from
  group). Selecting an individual layer highlights its coloured squares on the canvas (teal tint /
  outline with other squares dimmed); selecting a group highlights all visible member layers
  (lilac) and shows the active group in the status bar.
- **Double / halve a selection in place** — new `scaleRegion` core op scales a rectangular section
  inside the chart: `factor: 2` turns every stitch into a 2×2 block; `factor: 0.5` samples each 2×2
  block back to one stitch. In-place mode grows/shifts the canvas for doubling or clears leftover
  cells on the target layer for halving; `toNewLayer: true` instead writes the result to a new active
  layer (`Double selection` / `Halve selection`) and preserves all existing layers — doubling pads
  the canvas right/bottom only if needed, halving keeps the chart size. The chart editor’s selection
  toolbar and right-click menu expose **Double** and **Halve** on a new layer (with a 200×200 canvas
  guard), and the same op is available via REST ops and the MCP `transform_region` actions
  `double` / `halve`.
- **Repeating-pattern detection & split-to-layers** — `packages/core/src/repeat.ts` finds the
  smallest repeating motif on a chart layer (across and/or down, with gaps), accepting mirrored and
  rotated copies (square motifs for 90°/270°) and partially clipped copies at the chart edge. The
  editor shows a debounced automatic hint (dismissed until the pattern signature changes), a manual
  **Find repeating pattern** action (header, Layers panel, Arrange/More menus, command palette), and
  a review drawer with canvas copy outlines that splits the repeat into one layer per copy (Copy 1
  reuses the existing layer; capped at the 32-layer limit; single undoable batch). New REST endpoints
  `GET /api/charts/:id/repeats` and `POST /api/charts/:id/repeats/split`, plus MCP tools
  `detect_repeats` and `split_repeats`.
- **Device-code pairing (OAuth-style) & auto-rotating tokens** — `POST /api/auth/device/code`
  returns `device_code`, `user_code` (`XXXX-XXXX`) and `verification_uri_complete` (`/?pair=CODE`).
  Polling `POST /api/auth/device/token` returns `authorization_pending` until a signed-in user
  approves the code, then issues a **1-hour access token** (stored as a client-linked `api_keys`
  row) plus a **single-use 30-day refresh token**. Refreshing rotates both tokens; the previous
  access and refresh tokens stop working immediately. New tables: `connected_clients`,
  `device_codes`, `device_refresh_tokens`; `api_keys` gains `client_id`, `chart_ids`.
- **Connected clients approval UI** — `DevicePairDialog` opens automatically from `/?pair=CODE`:
  shows requesting client/version, lets the user grant a subset of requested scopes (with chart
  limits), and approve or deny. New **Account settings → Clients** tab lists paired clients
  (scopes, chart allowlist, paired date, last active, access prefix/rotation expiry, last IP/UA)
  with per-client **Disconnect** and **Disconnect all**.
- **Pairing CLI & MCP credential auto-refresh** — New `bun run pair` (`scripts/pair-device.ts`,
  options `--name`, `--scopes`, `--chart`, `--no-wait`) drives the device flow and saves
  credentials to `~/.config/stitchgrid/credentials.json` (mode `600`; override with
  `STITCHGRID_CREDENTIALS_FILE`). The MCP server (`apps/mcp/src/api.ts`) reads this file when
  `STITCHGRID_API_KEY` is unset, refreshes the short-lived access token before expiry or on a
  `401`, and persists the rotated refresh token. `POST /api/auth/device/{lookup,approve,deny}`,
  `GET /api/auth/clients`, `DELETE /api/auth/clients/{id}` and `POST /api/auth/clients/revoke-all`
  are session-only.
- **Per-chart scoped tokens** — API keys and paired device clients accept an optional `chartIds`
  allowlist. Scoped tokens only list/read/edit/render/draft/delete allowed charts (and projects
  whose parts are all allowed or whose project id is listed); creating charts/imports/projects
  and Garment Studio access are blocked with `403 API_KEY_CHART_SCOPE_REQUIRED`. Account settings
  key form has a chart checklist; `bun run pair --chart <id>` sets it for paired clients.
- **Draft branches & visual merge workflow** — New `chart_drafts` table and `apps/api/src/drafts.ts`:
  - `POST /api/charts/{id}/drafts` creates an isolated snapshot (current or `fromVersion`).
  - `GET /api/charts/{id}/drafts` lists summaries; `GET /api/drafts/{id}` returns draft + diff vs
    current; `GET /api/drafts/{id}/diff?against=current|base` returns a structured diff;
    `GET /api/drafts/{id}/render` renders PNG/SVG previews.
  - `POST /api/drafts/{id}/ops` applies chart ops to the draft (draft `expectedVersion` /
    `If-Match` required); the live chart is untouched.
  - `POST /api/drafts/{id}/merge` requires `{ draftVersion, chartVersion }`; replaces the chart
    with the reviewed draft as a new saved version (history/attribution preserved). If the chart
    or draft moved, returns `409` with latest version metadata. `DELETE /api/drafts/{id}` discards.
  - Editor header **Draft branches** button opens `DraftReviewDrawer`: live-polling list,
    side-by-side **Current chart** vs **Draft** renders, diff summary, changed-cell count/bbox,
    color deltas, sample changed cells, stale-chart warning, Merge and Discard actions.
  - New MCP tools (8): `list_drafts`, `create_draft`, `get_draft`, `diff_draft`, `edit_draft`,
    `render_draft`, `merge_draft`, `discard_draft`.
- **Trash (soft delete)** — Charts and projects gain `deleted_at`; `DELETE /api/charts/{id}` and
  `DELETE /api/projects/{id}` move items to trash instead of destroying version history. New
  endpoints: `GET /api/trash`, `POST /api/trash/charts/{id}/restore`,
  `DELETE /api/trash/charts/{id}`, `POST /api/trash/projects/{id}/restore`,
  `DELETE /api/trash/projects/{id}`. Dashboard header adds a **Trash** dialog with Restore and
  Delete forever. Project delete still supports `keepCharts=1`.
- **Live updates & advisory presence** — `GET /api/charts/{id}/events` is a Server-Sent Events
  stream (cookie session) emitting `hello`, `chart` and `presence` events; `POST
  /api/charts/{id}/presence` is a heartbeat with TTL. The web editor auto-refreshes when another
  client saves a newer version (while idle) and shows a “N here” presence indicator.
- **API key activity log, expiry, rotation & rate limiting** — `api_keys` gains `scopes`,
  `chart_ids`, `expires_at`, `last_used_ip`, `last_used_user_agent`; new `api_key_activities`
  table. Session-only endpoints: `POST /api/auth/api-keys/{id}/rotate`,
  `POST /api/auth/api-keys/revoke-all`, `GET /api/auth/api-keys/{id}/activity`. Per-key sliding
  rate limit (`STITCHGRID_API_KEY_RATE_LIMIT`, default 240/min, `429` + `Retry-After`), default
  90-day expiry, max 20 regular keys/user. Settings UI gained scope checkboxes, chart allowlist,
  expiry picker, rotate, revoke all and activity viewer.

### Security

- **API key scopes & lifecycle** — Scopes: `read`, `write`, `delete`, `ai`, `plugins`. New keys
  default to `read + write`, 90-day expiry (0/`null` = never). `delete` is required for all
  `DELETE` endpoints; `ai` for `/api/charts/{id}/ai-edit` and `/api/garment-studio/ai-fit`;
  `plugins` for plugin management/calls. Legacy keys with `NULL` scopes retain all non-admin
  scopes for backward compatibility.
- **Session-only security operations** — API keys and paired access tokens can no longer manage
  API keys, manage connected clients, look up/approve/deny pairing requests, or change passwords.
  Password changes and password resets revoke sessions, API keys and connected clients.
- **Server-side concurrency protection** — All mutating chart, project, garment and draft
  endpoints require optimistic concurrency (`If-Match` / `expectedVersion`): missing guard →
  `428 PRECONDITION_REQUIRED`; stale guard → `409 VERSION_CONFLICT` with `{ expectedVersion,
  currentVersion, diff, latestMeta }`. Conditional updates use compare-and-swap (`WHERE version
  = expected` with zero-row detection). Editing a part chart through `/api/charts/{id}/ops`
  also bumps its project's version so project-level guards catch it.
- **Web editor conflict handling** — The editor sends version guards on ops, state replace,
  metadata patches, restores and AI edits; local versions are optimistically advanced; writes
  are serialized through a queue with generation tracking; a conflict banner shows who changed
  the chart and offers **Re-apply my change on latest**. AI chart edit suggestions are now
  previewed (summary/changes + Apply/Discard) and return `baseVersion`; stale suggestions are
  flagged. Garment and project saves are serialized to avoid self-induced 409s.
- **MCP write safety** — The MCP client automatically fetches the current version and sends
  `If-Match` for guarded writes (unless `expected_version` is supplied), retries/surfaces `409`
  with current version/actor/diff instructions, and reports missing-scope errors with guidance.
  `expected_version` was added to chart/project/garment write tools; drafts auto-guard too.
- **Safer deletes** — Chart/project deletion is soft delete (trash) before permanent purge;
  deleting a project trashes part charts by default (history retained) unless `keepCharts=1`.

### Changed

- **API contract** — Every mutating chart/project/garment/draft call now needs a version guard
  (`If-Match: "<version>"`, `?expectedVersion=`, or body `expectedVersion`); read endpoints emit
  `ETag: "<version>"`. `DELETE` responses for charts/projects include `trashed: true`. Creating
  drafts/AI suggestions returns version metadata. `POST /api/charts/{id}/ai-edit` now includes
  `baseVersion`.
- **MCP server** — Existing write tools keep working with no agent changes (auto `If-Match`);
  `draw_cells`, `fill_region`, `draw_rect`, `draw_line`, `stamp_pattern`, `edit_chart`,
  `transform_region`, project/garment/delete tools accept optional `expected_version`. Delete
  tools/comments now describe trash semantics and require a key with the `delete` scope.
- **Web settings** — Account settings now has tabs Profile / Password / API keys / Clients /
  Status. API key creation includes scope checkboxes, optional chart allowlist and expiry; key
  rows show scopes, chart count, expiry, last IP/UA, rotate, activity and revoke.
- **Database migrations** — Bootstrapping stays migration-free: new tables are created with
  `CREATE TABLE IF NOT EXISTS` in `db/client.ts`; new columns are added on existing local DBs
  with `ensureColumn(...)` (`api_keys.scopes/chart_ids/client_id/expires_at/last_used_ip/last_used_user_agent`,
  `charts.deleted_at`, `projects.deleted_at`). Fresh schema lives in `apps/api/src/db/schema.ts`.
- **New env vars** — `STITCHGRID_API_KEY_RATE_LIMIT` (default `240` req/min per key),
  `STITCHGRID_CREDENTIALS_FILE` (optional MCP/CLI credentials path, default
  `~/.config/stitchgrid/credentials.json`). New `bun run pair` script in `package.json`.
- **Docs/agent guide** — `apps/api/src/agent-guide.ts` (`/llms.txt`, `/agent.md`), `README.md`,
  `docs/DEVELOPMENT.md` and `docs/DEPLOYMENT.md` updated with scopes, device pairing, chart
  allowlists, mandatory version guards, conflict handling, drafts and trash endpoints.
- **New files** — `apps/api/src/drafts.ts`, `apps/web/src/components/DevicePairDialog.tsx`,
  `apps/web/src/components/editor/DraftReviewDrawer.tsx`, `scripts/pair-device.ts`.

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
- Added API coverage for scoped API keys (read/write/delete/ai/plugins), expiry, rotation,
  revoke-all, session-only key management, per-key activity, rate limiting, per-chart `chartIds`
  scoping, mandatory `If-Match` guards (`428`/`409` + diff), soft-delete/trash restore/purge,
  SSE hello/presence, device-code pairing (pending/approve/deny/expired/exchange/refresh/revoke),
  and draft branches (create/edit/diff/render/merge conflict/merge success/discard).
- Added MCP coverage for conflict reporting, scope enforcement, and draft tools
  (`create_draft` → `edit_draft` → `diff_draft` → `render_draft` → `merge_draft`).
- Full suite: **178 tests passing** (`bun test`), plus `bun run typecheck` and `bun run build`.

### Notes for AI agents / maintainers (2026-12-29)

- **Never write mutations without a version guard.** Read the chart/draft (`ETag` / `version`)
  first, send `If-Match` (or `expectedVersion`), and on `409` re-read + rebase rather than
  retrying blindly. MCP wraps this automatically; REST callers must do it explicitly.
- **Key defaults matter.** Session-created keys default to `read + write` with 90-day expiry and
  are shown once. `delete`, `ai`, `plugins` must be granted explicitly. Keys/clients cannot
  manage keys/clients — use the zone/session routes for that.
- **Paired clients use auto-rotating credentials.** `bun run pair` stores credentials; the MCP
  server refreshes them and rewrites the file. Never copy access/refresh tokens into tracked
  files or logs.
- **Agents proposing larger edits should use draft branches** (`create_draft` → `edit_draft` →
  `diff_draft`/`render_draft` → `merge_draft`), not destructive whole-chart `PUT /state` on the
  live chart. Merge replaces the chart with the reviewed draft as a new version guarded by both
  `draftVersion` and `chartVersion`; history keeps prior versions.
- **Deletes are soft deletes** (trash); permanent deletion is only via `/api/trash/...` and needs
  the `delete` scope. Deleting a project trashes its part charts unless `keepCharts=1`.
- **Before deploying:** `bun run typecheck && bun test && bun run build`; existing SQLite files
  auto-add new columns/tables on startup.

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
