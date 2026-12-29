# Changelog

All notable changes to StitchGrid are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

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
