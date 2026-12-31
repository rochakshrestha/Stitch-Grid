# StitchGrid — Recent Features & Editor Guide

This page documents every feature added in the recent editor, palette, layering, and mobile/tablet polish updates. Every editing action below runs through StitchGrid's shared operation engine, so changes are **versioned and undoable** with `⌘Z` / `Ctrl+Z`.

---

## Quick overview

| Area | What’s new |
| --- | --- |
| **Installable desktop app (PWA)** | **Install desktop app** / **Install app** buttons, standalone window, taskbar/Dock icon, app shortcuts, offline shell and platform-specific install help. |
| **Local-first studio** | Opens directly into the workspace without a login gate or account creation screen. |
| **Editor toolbar & View menu** | Decluttered header clusters, grouped left tool rail with zoom `%` Fit readout, `SlidersHorizontal` View options menu, and a mobile `More` menu. |
| **Canvas context menu** | Right-click any cell or active selection for viewport-clamped, shortcut-annotated actions. |
| **Selection → new layer** | **Move** or **Copy** selected stitches straight onto a new layer from the selection bar, right-click menu, or Layers panel. |
| **Palette & color cleanup** | Inline edit popover (name, hex, symbol), Replace / Merge & drop, Swap across all layers, Merge near-duplicate shades, and one-click Remove unused colors. |
| **Layer management** | Inline rename, up/down reordering, per-layer stitch counts, **Merge down**, and **Flatten all / visible** layers. |
| **Mirror symmetry drawing** | Live L↔R, T↕B, and 4-way symmetry across Draw, Erase, Fill, Line, and Rectangle with dashed center axes and ghost previews. |
| **Row & column guide** | Subtle hover crosshair band and highlighted gutter row/column numbers (toggleable in View options). |
| **Mobile & tablet polish** | Tablet palette rail (`sm+`), responsive rAF-batched touch drawing, one-finger **Pan** mode, always-visible active tool & gesture hint strip, 36px mobile palette swatches, details drawer backdrop, and overflow menu. |
| **Upgraded Make mode** | Row/column/diagonal cursors, start edge, dimming & brightness slider, Stitch Fiddle gutters, zoom/fit, tap-or-drag marking, live written row readout, shortcuts (`?`), inline reset confirm, and Offline HTML download. |
| **Expanded knit preview placements** | Adds **Hem**, **Yoke**, and **Pocket** (left-chest crest / compact beanie emblem) alongside **Motif**, **Repeat**, and **Band** in both the live pane and modal. |
| **Home chart search & craft filter** | Instant search by chart title or craft, craft filter chips with live counts, and sort by Recent, Name A–Z, Most stitches, or Largest grid. |
| **Quick actions (`⌘K`) & layer guard** | Searchable command palette & chart switcher, floating locked/hidden layer warning with one-click **Unlock** / **Show**, named **Undo/Redo** tooltips & toasts, and an upgraded interactive status bar. |

---

## 1. Local single-user studio (no login required)

- **What it does:** Removes the login and account-creation gate from the API and web editor so the app opens straight into your local studio profile (`usr_local`).
- **Why it matters:** No blocked sign-up or sign-in screens when running locally — open the editor and start charting immediately.

---

## 2. Redesigned editor toolbar & header

- **Decluttered header bar:** Groups controls into clean clusters instead of a flat row of icons:
  - **Left:** Back arrow, brand mark, editable chart title stacked over quiet inline metadata (craft, dimensions, active layer, finished size, and save status).
  - **History cluster:** Undo, Redo, and Version history.
  - **Inspect & preview cluster:** Instructions, Pattern check, Live preview (wide screens), Knit preview, Keyboard shortcuts, and Chart details panel toggle.
- **Distinct icons:** View options uses `SlidersHorizontal`, and Arrange uses `FlipHorizontal2` so toolbar icons no longer collide with Layers or Preview controls.
- **Mutual menu dismissal:** Opening View, Arrange, Export, Mobile `More`, or the canvas context menu closes the others; `Esc` and `?` dismiss open popovers cleanly.
- **Mobile `More` overflow menu (`< 640px`):** Exposes Make mode, Instructions, Pattern check, Knit preview, History, Details panel, whole-chart Arrange actions, Shortcuts, Grid lines, Mirror draw L↔R & T↕B, and Zoom − / Fit% / +.

---

## 3. View options menu

Open via the **sliders icon** (`SlidersHorizontal`) in the editor header. On mobile it slides cleanly across the viewport with a click-away backdrop.

| Control | What it does |
| --- | --- |
| **Grid lines** | Show or hide the chart grid overlay. |
| **Row & column guide** | Toggle the live crosshair tint and highlighted row/column numbers while hovering cells. |
| **Grid contrast** | Switch between `Subtle`, `Standard`, and `Strong` line weights/opacity. |
| **Symbols** | Show or hide per-color chart symbols inside cells. |
| **Row / Column numbers** | Independently toggle row and column ruler gutters. |
| **Number density** | Switch gutter labels between `Auto`, `All`, `Every 5`, and `Every 10`. |
| **Pin selection bar** | Dock the contextual selection toolbar below the header (scrolls horizontally on mobile without clipping tooltips on desktop). |
| **Show text labels** | Switch the selection toolbar between labelled buttons and compact icon-only mode. |

All View options are persisted in `localStorage`.

---

## 4. Left tool rail upgrades

Available on tablet and desktop (`sm` and up), sized compactly so it fits comfortably on shorter laptop viewports without clipping:

1. **Active color swatch chip:** Shows the currently selected yarn/color; clicking it switches straight back to the **Draw** (`B`) tool.
2. **Painting tools:** Grouped separately from selection tools (`Draw`, `Erase`, `Fill`, `Line`, `Rect`, `Eyedropper`).
3. **Selection tools:** `Select` (`S`) and `Wand` (`W`) grouped together.
4. **Live mirror toggles:** One-click left↔right and top↕bottom symmetry buttons.
5. **Bottom canvas controls:** `Grid lines`, `Symbols`, `Zoom in` (`+`), clickable **live zoom `%` readout** (resets to **Fit to screen** `0`), and `Zoom out` (`−`).

---

## 5. Right-click canvas context menu

Right-click anywhere on the canvas to open a viewport-clamped floating menu with shortcut hints, section headers, and click-away / `Esc` / scroll / resize dismissal.

### When a rectangular selection is active
- **Layers:** Move to new layer, Copy to new layer
- **Clipboard:** Copy (`⌘C`), Cut (`⌘X`), Duplicate (`⌘D`), Paste (`⌘V`), Paste to new layer
- **Transforms:** Mirror horizontally (`H`), Mirror vertically (`V`), Rotate left / Rotate right (when square/rotatable)
- **Region actions:** Fill with active color, Outline border with active color, Repeat & tile…, Select matching patterns, Crop chart to selection
- **Cleanup:** Delete selection / row(s) / column(s) (`⌫`), Deselect (`Esc`)

### When a pixel-set / magic-wand selection is active
- **Layers:** Move to new layer, Copy to new layer
- **Clipboard:** Copy (`⌘C`), Cut (`⌘X`), Duplicate (`⌘D`), Paste (`⌘V`), Paste to new layer
- **Wand refinement:** Exact color only / Add similar colors (for color/similar selections)
- **Transforms:** Mirror horizontally (`H`), Mirror vertically (`V`), Rotate left / Rotate right (non-pattern selections)
- **Region actions:** Fill with active color, Crop chart to cells
- **Cleanup:** Delete selected cells (`⌫`), Deselect (`Esc`)

### When no selection is active (right-click a cell)
- Pick clicked color (when non-empty)
- Select all stitches of clicked color (when non-empty)
- Fill area with active color
- Paste (`⌘V`) / Paste to new layer
- Insert blank row above / Insert blank column left (up to 200×200)
- Add blank layer
- Fit chart to screen (`0`)

---

## 6. Selection toolbar & creating layers from selections

- **Size / cell readout:** Shows the active rectangular dimensions (`W×H`) or selected cell count directly in the selection bar.
- **Distinct layer & paste icons:**
  - `ClipboardPlus` for **Paste new**
  - `Layers` for **Move to layer**
  - `SquareStack` for **Copy to layer**
- **Move vs. Copy to new layer:**
  - **Move to new layer** lifts the selected stitches off the active layer onto a newly created `Layer N`. If the active layer is empty inside the selection, a helpful notice points you toward **Copy to new layer**.
  - **Copy to new layer** duplicates the selected stitches from the active layer — or falls back to the flattened visible chart if the active layer is blank there — onto a new `Layer N`.
  - Both actions are available from the **selection toolbar**, the **right-click context menu**, and the **Layers panel** whenever a selection is active.

---

## 7. Palette & color cleanup tools

The palette rail is now always visible on tablets (`sm`–`md`, `58px–66px` wide) as well as desktop, with matching quick actions on mobile's horizontal palette bar.

### Swatch display & quick actions
- Each swatch displays its **symbol** (with automatic light/dark contrast text).
- Unused colors (0 stitches across **all** layers) show a subtle dashed outline.
- Live **stitch count** appears beneath each swatch on the vertical rail.
- Hovering a swatch reveals quick buttons to **Edit** (`Pencil`) or **Select all stitches** of that color (`MousePointer2`).

### Color edit popover
Click the **active swatch** again (or click any swatch's pencil button) to open an anchored popover next to the swatch:

| Action | Behavior |
| --- | --- |
| **Edit name, hex & symbol** | Inline fields with color picker + hex input (accepts `#rgb` or `#rrggbb`) and 1-character symbol validation that prevents duplicate symbols. |
| **Select all** | Selects every visible stitch of that color on the canvas. |
| **Replace** | Recolors all stitches of this color into a chosen target color across **all layers**, while keeping the swatch. |
| **Merge & drop** | Recolors all stitches into the target color across **all layers** and removes the source swatch in one undoable batch. |
| **Swap stitches** | Exchanges stitch assignments between two colors across **all layers**. |
| **Remove color** | Deletes the swatch and reports the exact number of cleared stitches (always preserves at least 1 palette color). |

### Sticky palette footer tools
- **Add color (`+`):** Opens an anchored popover with name, native color picker, hex input, and **6 quick yarn color presets** (`Cream`, `Charcoal`, `Teal`, `Coral`, `Mustard`, `Sage`).
- **Inline stitch metadata & craft presets:** Inside any swatch's Edit popover (auto-expanded for **knitting** and **crochet** charts, toggleable on all other crafts), configure stitch `code`, `uses` (consumes), `makes` (produces), and `no-stitch` spacer flag — with one-click knitting (`k`, `p`, `yo`, `k2tog`, `ssk`, `sl`, `no stitch`) and crochet (`sc`, `dc`, `ch`, `inc`, `dec`, `sl st`, `no stitch`) presets plus a **Clear** button. Swatch tooltips show the stitch code and balance (`e.g. k2tog 2→1`).
- **Merge similar shades:** Compares palette colors with RGB distance using an adjustable similarity slider (`5–60`, default `22`). Greedily groups near-duplicates around the **most-used color** in each cluster, shows a live preview of every merge group and total stitch count, and applies all replacements + removals across all layers in a single undoable batch.
- **Remove unused colors:** Shows a live count badge and removes every unused color in one click. Unused detection checks **all layers (including hidden and covered layers)** so colors on hidden layers are never accidentally deleted.

---

## 8. Layering upgrades

Located in the **Layers** section of the Chart details panel:

- **Inline rename:** Double-click a layer name or click its pencil button. Press `Enter` or blur to save (`layerRename`), `Esc` to cancel.
- **Up / down reordering:** `ChevronUp` and `ChevronDown` controls reorder layers visually (top row = front-most layer).
- **Per-layer stitch counts:** Displays the stitch count next to each layer name (or `empty` when 0).
- **New layer from selection:** When squares are selected, a highlighted card appears right inside the Layers panel with **Move** and **Copy** buttons.
- **Merge down:** `ArrowDownToLine` on every layer above the bottom composites its visible stitches onto the layer directly below, deletes the upper layer, and activates the lower layer in one undoable step. If the target layer is **locked** or **hidden**, Merge down safely blocks the action and tells you why.
- **Flatten all / visible layers:** At the bottom of the panel whenever there are 2+ layers. Creates a fresh unlocked, visible `Base` layer first (so locked or hidden layers never block flattening), composites visible layers into it, removes old layers, and keeps everything undoable (`⌘Z`). If hidden layers exist, the button explicitly reads **Flatten visible (N hidden)**.

---

## 9. Live mirror symmetry drawing

Toggle **Mirror draw L↔R** and/or **Mirror draw T↕B** from the left tool rail (or the mobile `More` menu). Combine both for **4-way mirror symmetry**.

- **Supported tools:** `Draw`, `Erase`, `Fill`, `Line`, and `Rectangle`.
- **Visual guides:** Dashed teal center axes mark active mirror lines, mirrored ghost outlines appear under the cursor as you hover, and the bottom status bar shows the active mode (`Mirror L↔R`, `Mirror T↕B`, or `4-way mirror`).
- **Live preview & undo:** Mirroring updates live while dragging and commits as a single undoable operation batch.

---

## 10. Row & column crosshair guide

Enabled by default and toggleable under **View options → Row & column guide**:

- Highlights the hovered cell's full row and column with a subtle teal band.
- Lights up the corresponding row and column numbers in the numbered gutters.
- Automatically pauses during paste placement and drag-moving a selection so the canvas stays uncluttered.

---

## 11. Mobile & tablet touch UX and layout polish

- **Active tool & gesture hint strip (`< 640px`):** A compact `aria-live="polite"` bar right above the mobile tool row always displays the active tool icon, name, paint color dot (when using Draw/Fill/Line/Rect), and a concise touch hint (or **`Layer locked · tap Unlock above`** if locked). The active button also carries a subtle ring and indicator dot so tool selection is unmistakable.
- **One-finger Pan mode:** Tap **Pan** inside the mobile active tool strip to drag around the grid with one finger without accidentally painting stitches. Picking any drawing tool automatically exits Pan mode, and two-finger pinch zooms/pans at any time.
- **Smoother touch responsiveness:** Canvas strokes batch redraws via `requestAnimationFrame`, avoid React re-renders during drags, sample coalesced pointer events (`getCoalescedEvents`) for gap-free swipes, clear stuck hover outlines when lifting a finger, and add `touch-manipulation` across mobile controls.
- **Roomier mobile swatches & tablet rail:** Horizontal mobile palette swatches and actions are enlarged to `36px` (`h-9 w-9`) with symbols visible inside every swatch. The vertical palette rail stays visible from `sm` (`640px+`) upward for tablets.
- **Details drawer & overflow menu:** Below `lg`, the right **Chart details** panel gets a roomier tablet width (`344px`), a larger `36px` close button, and a click-away backdrop. Zoom, Grid lines, Quick actions, and Mirror toggles live cleanly in the mobile `More` (`⋯`) menu.
- **Dedicated tablet ergonomics (`640px–1279px`):** Quick actions (`Search` / `⌘K`) stays accessible on portrait tablets, the left vertical tool rail includes the **Pan** (`Hand`) toggle with fixed right-opening tooltips (and touch-safe hover suppression so tooltips never stick), the status bar displays the active tool badge & hint from `sm+`, and on landscape tablets (`1024px–1279px`) **Live preview** and **Chart details** swap cleanly so the grid stays generous. In **Make mode**, the written panel defaults closed below `1024px` (with a click-away backdrop) and adds a **Scroll / Mark** toggle plus larger touch bar buttons.

---

## 12. Interactive in-app Features guide (`/features`)

A modern, color-coded guide built right inside StitchGrid — reachable from the home navigation bar, the editor's **View options** menu, and the mobile **More** menu.

- **8 hands-on live demos** with **Prev / Next** tour arrows and category color coding: **Symmetry & guide**, **Right-click menu**, **Selection → layer**, **Magic wand & fill**, **Palette cleanup**, **Layer stack**, **View & rulers**, and **Mobile & tablet**.
- **Master-detail feature explorer** with instant search, category count tabs, trigger-mode tabs (`Pointer`, `Menu`, `Keyboard`, `Mobile`), and **Try it live** links on every feature.
- **Deep forest Keyboard Shortcuts Lab** with group filters and a live **Test keys live** listener that spotlights matching shortcuts as you press keys.

---

## 13. Clean home navigation & chart filtering

Streamlined the home page header (`apps/web/src/routes/index.tsx`) to a crisp single-line layout: **Brand** · `Projects`, `Charts`, `Features`, `Agents`, `API docs` · **`New chart →`**, with `Beanie design` preserved cleanly in the mobile menu and footer.

In **Your charts**, a responsive toolbar adds instant title/craft search (with clear button), craft filter chips with live counts, sort order (`Recent first`, `Name A–Z`, `Most stitches`, `Largest grid`), and a one-click empty-filter reset.

---

## 14. Upgraded Make mode (`/make/$chartId`)

A focused follow-along screen designed for hands-free crafting on desktop, tablet, or phone:

- **Full direction & dimming controls:** Switch between **Row**, **Column**, and **Diagonal** cursors, pick the working **Start edge** (`Bottom ↑` / `Top ↓`, `Right ←` / `Left →`, `Bottom-right ↖` / `Top-left ↘`), choose a **Dimming mode** (`Focus active`, `Dim done`, `Dim todo`, `No dim`), and dial **Dim brightness** (`15%–75%`).
- **Grid navigation & marking:** Numbered Stitch Fiddle gutters (highlighted on the active line), zoom `−`/`+`/Fit, symbol toggle, tap **or drag** to mark cells done (saved in one batched request), and a floating **Prev / Mark line done / Clear line / Next** bar.
- **Live written instructions panel:** Uses `generateInstructions(doc)` to display run-length color/stitch chunks (clickable to spotlight a color on the grid), `RS`/`WS` side & working direction arrow, stitch balance counts, per-color line progress, and nearby row previews.
- **Keyboard shortcuts & offline copy:** `↑`/`→`/`Space` next line, `↓`/`←` previous line, `M`/`Enter` toggle line done, `+`/`−`/`0` zoom & fit, `S` symbols, `I` written panel, `?` shortcuts cheat sheet, inline-confirmed **Reset all progress**, and direct **Offline HTML** download.

---

## 15. Expanded knit preview placements

Both the docked **Live preview** pane and the full **Knit preview** modal now share **6 garment placements**:

| Placement | Sweater | Beanie |
| --- | --- | --- |
| **Motif** | Centered motif surrounded by base wool | Centered crown motif |
| **Repeat** | All-over tiled pattern across body and sleeves | All-over tiled crown |
| **Band** | Horizontal chest band | Horizontal crown band |
| **Hem** | Border band right above the ribbed hem (and cuffs/sleeves) | Border band right above the folded ribbed brim |
| **Yoke** | Upper yoke band across chest and sleeves | Upper dome yoke band |
| **Pocket** | Small left-chest crest motif | Compact lower-front emblem |

---

## 16. Studio UX upgrades: Quick actions (`⌘K`), layer guard, named Undo/Redo & status bar

- **Quick actions & chart switcher (`⌘K` / `Ctrl+K`):** Open from the header **Actions `⌘K`** button, the shortcut key, or the top of the mobile `⋯` menu. Search and jump with keyboard arrows to any tool, view toggle, preview, export, Undo/Redo, or any other saved chart in your studio.
- **Locked / hidden active layer safety banner:** When your active layer is locked or hidden, a floating status banner appears above the canvas with one-click **Unlock** / **Show** actions so edits never feel mysteriously ignored.
- **Named Undo & Redo:** Every snapshot carries its action label (for example `Undo: Fill · ⌘Z` and `Redo: Mirror horizontal · ⇧⌘Z`), shown in button tooltips, accessible labels, and toast notices (`Undid …` / `Redid …`).
- **Upgraded bottom status bar:** Displays a live hover color swatch chip beside the cell coordinates, a clickable active layer pill (highlighted in coral/butter when locked/hidden and opening Chart details), and a click-to-fit `{cellSize}px` readout.

---

## 17. Install as a desktop app (PWA)

StitchGrid can be installed as a Progressive Web App on Windows, macOS, Linux, iPhone and iPad. Installed copies open in their own window with a taskbar/Dock icon, app shortcuts and a cached offline shell.

- **Install entry points:** the landing hero (**Install desktop app**), studio workspace header (**Install app**), profile header, and desktop/mobile menus. Buttons hide automatically when running in standalone mode.
- **Native prompt on Chromium:** `beforeinstallprompt` is captured before React renders; clicking an install button opens the browser’s install dialog. If the prompt is unavailable, a dialog shows step-by-step instructions for Chrome, Edge, Safari’s **File → Add to Dock**, iOS **Share → Add to Home Screen**, or recommends a supported browser on Firefox.
- **Manifest & icons:** `apps/web/public/manifest.webmanifest` sets `display: standalone`, theme/background colors, 192/512 `any` and `maskable` icons, and shortcuts for **Open studio** (`/?view=studio`) and **Feature guide** (`/features`).
- **Generated service worker:** `apps/web/pwa/sw-template.js` + `apps/web/pwa/vite-plugin-pwa-sw.ts` emit `/sw.js` during `bun run build` with a deterministic content-hash cache version and complete precache list. Navigations are network-first with a cached-shell fallback; static assets are cache-first.
- **Privacy boundary:** `/api/*`, `/docs`, `/mcp`, `/llms.txt`, `/agent.md` and non-GET requests bypass the service worker entirely — chart data and sessions are never cached.
- **Offline UX:** if the server/network is unreachable, the cached shell opens to “The studio is offline” with a retry button (and auto-retries when the browser comes back online). Locally it still hints `bun run dev`; remote installs show a connection/server hint instead.

---

## Where these features live

| File | Role |
| --- | --- |
| `apps/web/src/routes/charts.$chartId.tsx` | Editor header, left tool rail, mobile `More` menu, active tool & Pan strip, locked/hidden layer guard banner, named Undo/Redo, upgraded status bar, context menu wiring, mirror state |
| `apps/web/src/components/editor/CommandPalette.tsx` | Searchable `⌘K` Quick actions & chart switcher modal |
| `apps/web/src/routes/make.$chartId.tsx` | Upgraded Make mode with direction/start/dim/brightness controls, gutters, zoom/fit, tap-or-drag marking, live written row readout, shortcuts, and Offline HTML download |
| `apps/web/src/routes/features.tsx` | Color-coded interactive `/features` guide page with 8 live demos, explorer, and key-listening shortcuts lab |
| `apps/web/src/components/features/FeaturePlaygrounds.tsx` | Live Symmetry & guide, Right-click menu, Palette cleanup, and Layer stack sandboxes |
| `apps/web/src/components/features/MorePlaygrounds.tsx` | Live Selection → layer, Magic wand & fill, View & rulers, and Mobile & tablet preview sandboxes |
| `apps/web/src/components/features/featuresData.ts` | Feature guide catalog (15 entries) and categorized keyboard shortcut metadata |
| `apps/web/src/routes/index.tsx` | Streamlined home navigation plus **Your charts** search, craft filter chips, and sort controls |
| `apps/web/src/lib/knitTile.ts` | Shared `KnitPlacement` union and `KNIT_PLACEMENT_OPTIONS` (`motif`, `repeat`, `band`, `hem`, `yoke`, `pocket`) |
| `apps/web/src/lib/knitGarment.ts` | Sweater & beanie mockup placement rendering for all 6 layouts |
| `apps/web/src/components/editor/CanvasContextMenu.tsx` | Viewport-clamped right-click floating menu component |
| `apps/web/src/components/editor/EditorViewMenu.tsx` | `SlidersHorizontal` view options popover with accessible toggle switches and Feature guide link |
| `apps/web/src/components/editor/EditorCanvas.tsx` | Crosshair highlight, mirror symmetry axes/ghosts/live ops, cell right-click reporting, rAF-batched coalesced touch drawing |
| `apps/web/src/components/editor/PaletteRail.tsx` | Tablet-visible swatch rail, 36px mobile swatches, edit/add/dedupe popovers, stitch metadata & craft presets, yarn presets, all-layer counts, replace/merge/swap/unused cleanup |
| `apps/web/src/components/editor/LayersPanel.tsx` | Inline rename, up/down reorder, stitch counts, selection-to-layer card, Merge down, Flatten |
| `apps/web/src/lib/editor-view.ts` | Persisted `EditorViewOptions` (including `showCrosshair`) |
| `apps/web/src/styles.css` | `.toolbar-group`, `.icon-btn`, and `focus-visible` ring styles |
| `apps/web/public/manifest.webmanifest` + `apps/web/public/icons/` | PWA manifest, any/maskable 192–512 icons and Apple touch icon |
| `apps/web/pwa/sw-template.js` + `apps/web/pwa/vite-plugin-pwa-sw.ts` | Build-time `/sw.js` generator and precache template (app shell only; API/docs bypass) |
| `apps/web/src/lib/pwa.ts` + `apps/web/src/components/InstallAppButton.tsx` | Install lifecycle store, platform detection, native prompt helper, instruction dialog and service-worker registration |
| `apps/api/src/app.ts` (static serving) | Serves `/manifest.webmanifest`, `/sw.js` and `/icons/*` in single-port production mode |
