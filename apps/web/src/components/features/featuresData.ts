export type CategoryId =
  | 'all'
  | 'editor'
  | 'drawing'
  | 'selection'
  | 'palette'
  | 'layers'
  | 'mobile';

export type SandboxTab =
  | 'symmetry'
  | 'context'
  | 'selection-layer'
  | 'wand'
  | 'palette'
  | 'layers'
  | 'view'
  | 'responsive';

export type MethodMode = 'Pointer' | 'Menu' | 'Keyboard' | 'Mobile';

export interface FeatureMethod {
  mode: MethodMode;
  title: string;
  steps: string;
}

export interface FeatureEntry {
  id: string;
  category: Exclude<CategoryId, 'all'>;
  number: string;
  title: string;
  summary: string;
  where: string[];
  methods: FeatureMethod[];
  safetyNote: string;
  sandboxTab?: SandboxTab;
}

export interface ShortcutEntry {
  id: string;
  group: 'Tools' | 'Selection' | 'View' | 'History';
  keys: string[];
  label: string;
  detail: string;
  matchCodes?: string[];
}

export const CATEGORIES: Array<{ id: CategoryId; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'drawing', label: 'Drawing & symmetry' },
  { id: 'selection', label: 'Selection & menu' },
  { id: 'palette', label: 'Palette' },
  { id: 'layers', label: 'Layers' },
  { id: 'editor', label: 'Editor & view' },
  { id: 'mobile', label: 'Mobile & tablet' },
];

export const FEATURES: FeatureEntry[] = [
  {
    id: 'mirror-symmetry',
    category: 'drawing',
    number: '01',
    title: 'Live mirror symmetry drawing',
    summary:
      'Paint left-to-right, top-to-bottom, or 4-way at once with dashed center axes and mirrored ghost outlines under your cursor.',
    where: ['Left tool rail', 'Mobile More menu', 'Status bar'],
    sandboxTab: 'symmetry',
    methods: [
      {
        mode: 'Pointer',
        title: 'Toggle from the left tool rail',
        steps: 'Click L↔R for horizontal reflection, T↕B for vertical reflection, or both together for 4-way mandalas and stars.',
      },
      {
        mode: 'Menu',
        title: 'Check active mode while painting',
        steps: 'Dashed teal axes appear on the canvas, mirrored ghost squares follow your pointer, and the bottom status bar shows Mirror L↔R, Mirror T↕B, or 4-way mirror.',
      },
      {
        mode: 'Keyboard',
        title: 'Combine with drawing tools',
        steps: 'Press B (Draw), E (Erase), G (Fill), L (Line), or R (Rectangle) — all five paint symmetrically live.',
      },
      {
        mode: 'Mobile',
        title: 'Toggle on phones',
        steps: 'Open the ⋯ More menu in the top header and tap Mirror draw L↔R or T↕B.',
      },
    ],
    safetyNote: 'Every mirrored drag commits as one undoable step (⌘Z).',
  },
  {
    id: 'crosshair-guide',
    category: 'drawing',
    number: '02',
    title: 'Row & column crosshair guide',
    summary:
      'Highlights the hovered cell’s row and column band along with its matching ruler numbers so tracking long charts stays effortless.',
    where: ['Canvas (on by default)', 'View options menu'],
    sandboxTab: 'symmetry',
    methods: [
      {
        mode: 'Pointer',
        title: 'Hover any stitch square',
        steps: 'A soft teal band follows your row and column while the matching bottom-to-top and right-to-left gutter numbers highlight.',
      },
      {
        mode: 'Menu',
        title: 'Toggle on or off',
        steps: 'Click the sliders icon (View options) in the header and flip Row & column guide.',
      },
      {
        mode: 'Pointer',
        title: 'Auto-pauses during moves',
        steps: 'Automatically hides while placing a paste preview or drag-moving a selection so the canvas stays calm.',
      },
    ],
    safetyNote: 'Preference saves automatically in localStorage.',
  },
  {
    id: 'context-menu',
    category: 'selection',
    number: '03',
    title: 'Right-click canvas context menu',
    summary:
      'A viewport-clamped floating menu tailored to what you clicked — rectangular selection, magic wand set, or any single stitch cell.',
    where: ['Right-click anywhere on the canvas'],
    sandboxTab: 'context',
    methods: [
      {
        mode: 'Pointer',
        title: 'Right-click a rectangular selection',
        steps: 'Jump straight to Move/Copy to new layer, Copy, Cut, Duplicate, Paste, Mirror H/V, Rotate L/R, Fill, Border, Repeat & tile, Double or Halve section, Matching patterns, Crop, or Delete.',
      },
      {
        mode: 'Pointer',
        title: 'Right-click a magic-wand selection',
        steps: 'Switch between Exact color and Similar colors, Move/Copy to new layer, Mirror, Rotate, Fill, Crop, or Delete only those cells.',
      },
      {
        mode: 'Menu',
        title: 'Right-click any single cell',
        steps: 'Pick its color, Select all of that color, Fill the area, Paste or Paste to new layer, Insert a blank row/column, Add a blank layer, or Fit to screen.',
      },
      {
        mode: 'Keyboard',
        title: 'Instant dismissal',
        steps: 'Closes whenever you press Esc, click outside, scroll, or resize the browser window.',
      },
    ],
    safetyNote: 'Every action respects the active layer and stays fully undoable.',
  },
  {
    id: 'selection-to-layer',
    category: 'selection',
    number: '04',
    title: 'New layer from selected squares',
    summary:
      'Lift or duplicate selected stitches onto their own layer without overwriting what sits underneath.',
    where: ['Selection toolbar', 'Right-click menu', 'Layers panel'],
    sandboxTab: 'selection-layer',
    methods: [
      {
        mode: 'Pointer',
        title: 'Selection toolbar buttons',
        steps: 'With squares selected, click Move to layer (lifts stitches off the active layer) or Copy to layer (keeps the original intact). Distinct icons separate Paste new, Move, and Copy.',
      },
      {
        mode: 'Menu',
        title: 'Right-click context menu',
        steps: 'Right-click inside the active selection and pick Move to new layer or Copy to new layer under Layers.',
      },
      {
        mode: 'Menu',
        title: 'Inside the Layers panel',
        steps: 'Whenever squares are selected, a highlighted card appears right in the Layers panel with one-click Move and Copy buttons.',
      },
    ],
    safetyNote: 'If copying from a blank active layer, StitchGrid automatically falls back to the flattened visible chart.',
  },
  {
    id: 'palette-edit-swap',
    category: 'palette',
    number: '05',
    title: 'Inline color edit, replace & swap',
    summary:
      'Edit swatch name, hex, and symbol right beside the clicked swatch — plus Replace, Merge & drop, and Swap across all layers.',
    where: ['Palette rail (vertical tablet/desktop, horizontal phone)'],
    sandboxTab: 'palette',
    methods: [
      {
        mode: 'Pointer',
        title: 'Open the swatch popover',
        steps: 'Click the active swatch a second time, or hover any swatch on the rail and press the small pencil button.',
      },
      {
        mode: 'Pointer',
        title: 'Edit name, hex, symbol & stitch settings',
        steps: 'Use the native color picker or type #rgb / #rrggbb. Single-character symbols check for duplicates. Expand Stitch metadata (open automatically for knitting & crochet) to set code, uses, makes, and no-stitch spacer flags using one-click presets.',
      },
      {
        mode: 'Menu',
        title: 'Replace vs. Merge & drop',
        steps: 'Replace recolors stitches across all layers and keeps the swatch. Merge & drop recolors across all layers and removes the source swatch in one step.',
      },
      {
        mode: 'Pointer',
        title: 'Swap two colors or select all',
        steps: 'Pick another swatch to exchange stitches across all layers, or press Select all to highlight every visible stitch of that color.',
      },
    ],
    safetyNote: 'Removing a single color reports the exact cleared stitch count and preserves at least 1 palette swatch.',
  },
  {
    id: 'palette-cleanup',
    category: 'palette',
    number: '06',
    title: 'Merge similar shades & remove unused',
    summary:
      'Tidy messy palettes quickly with a live RGB similarity slider and one-click unused color removal that protects hidden layers.',
    where: ['Sticky footer of the palette rail', 'Mobile palette bar'],
    sandboxTab: 'palette',
    methods: [
      {
        mode: 'Pointer',
        title: 'Merge near-duplicate shades',
        steps: 'Click the Merge button, slide the threshold (5–60, default 22), preview every cluster (highest stitch-count color wins), and confirm.',
      },
      {
        mode: 'Pointer',
        title: 'One-click remove unused',
        steps: 'A live badge shows how many colors have 0 stitches across all layers. Click the trash icon to clear them in one batch.',
      },
      {
        mode: 'Pointer',
        title: 'Add a new swatch',
        steps: 'Click + at the bottom of the palette rail (or end of the mobile bar) to open the anchored Add color popover.',
      },
    ],
    safetyNote: 'Unused detection scans ALL layers — including hidden and covered layers — so nothing on hidden layers disappears.',
  },
  {
    id: 'layers-upgrades',
    category: 'layers',
    number: '07',
    title: 'Inline rename, reorder, merge down & flatten',
    summary:
      'Direct control over layer stacking, naming, stitch counts, safer merging, and undoable flattening.',
    where: ['Chart details panel → Layers'],
    sandboxTab: 'layers',
    methods: [
      {
        mode: 'Pointer',
        title: 'Inline rename',
        steps: 'Double-click any layer name or click its pencil button. Press Enter or click away to save, or Esc to cancel.',
      },
      {
        mode: 'Pointer',
        title: 'Reorder up / down',
        steps: 'Use the ▲ / ▼ arrows beside each layer to bring it forward or push it behind. Live stitch counts sit right beside every name.',
      },
      {
        mode: 'Menu',
        title: 'Merge down safely',
        steps: 'Click Merge down on any layer above the bottom to fold its visible stitches into the layer directly beneath. Locked or hidden targets safely block with a clear notice.',
      },
      {
        mode: 'Pointer',
        title: 'Flatten all or visible layers',
        steps: 'When 2+ layers exist, click Flatten all layers (or Flatten visible (N hidden)) to composite into a fresh unlocked Base layer.',
      },
    ],
    safetyNote: 'Flatten creates a fresh Base layer first so locked or hidden layers never block it — and ⌘Z restores everything.',
  },
  {
    id: 'toolbar-header',
    category: 'editor',
    number: '08',
    title: 'Focused editor header & footer controls',
    summary:
      'A calm header with a distinctive Back pill, Undo/Redo right beside the chart title, and a full-width footer housing View, Zoom, More tools, and keyboard shortcuts with smooth spring transitions.',
    where: ['Top editor header', 'Bottom editor footer', 'Mobile More menu'],
    sandboxTab: 'view',
    methods: [
      {
        mode: 'Pointer',
        title: 'Back pill, rename & history',
        steps: 'A labeled Back pill clearly separates navigation from Undo/Redo placed right after the chart title. Click the title to rename inline above quiet chart metadata.',
      },
      {
        mode: 'Pointer',
        title: 'Footer View, Zoom & More menus',
        steps: 'Grid, numbering, symbols, zoom stepping/fit, and Inspect/History/Drafts/Knit preview live neatly in the bottom footer with smooth CSS spring popovers.',
      },
      {
        mode: 'Keyboard',
        title: 'Mutual popover dismissal',
        steps: 'Opening View, Arrange, Export, More, or the context menu automatically closes the others. Esc and ? dismiss cleanly.',
      },
    ],
    safetyNote: 'Arrange uses mirror arrows and View uses sliders so toolbar icons stay unmistakable.',
  },
  {
    id: 'view-options',
    category: 'editor',
    number: '09',
    title: 'View options menu',
    summary:
      'Accessible toggle switches for grid lines, crosshair guide, contrast, symbols, row/column numbers, and selection toolbar behavior.',
    where: ['Footer View button (spring popover)'],
    sandboxTab: 'view',
    methods: [
      {
        mode: 'Menu',
        title: 'Canvas display & numbers',
        steps: 'Switch Grid lines, Row & column guide, Grid contrast (Subtle / Standard / Strong), Symbols, Row/Column numbers, and Density (Auto / All / Every 5 / Every 10).',
      },
      {
        mode: 'Menu',
        title: 'Selection bar layout',
        steps: 'Pin the selection bar directly beneath the header and toggle between labelled and icon-only buttons.',
      },
      {
        mode: 'Mobile',
        title: 'Full-width mobile sheet',
        steps: 'On narrow screens the View options popover spans cleanly across the viewport with a click-away backdrop.',
      },
    ],
    safetyNote: 'Every setting persists across refreshes in localStorage.',
  },
  {
    id: 'tool-rail',
    category: 'editor',
    number: '10',
    title: 'Resizable & collapsible sidebars + palette',
    summary:
      'Drag to resize left and right panels, toggle the tool labels rail with smooth CSS slide transitions, and view stitch counts neatly at the top-left corner of every color swatch.',
    where: ['Left tool rail', 'Palette rail', 'Right details panel'],
    sandboxTab: 'wand',
    methods: [
      {
        mode: 'Pointer',
        title: 'Smooth toggle & drag resize',
        steps: 'Toggle the left tool-labels rail or right details panel with eased slide motion, and drag either divider handle to customize panel width.',
      },
      {
        mode: 'Pointer',
        title: 'Compact top-left swatch counts',
        steps: 'Palette usage counts sit at the top-left of each swatch to save vertical space (fading cleanly on hover for the edit button), with zero horizontal scroll clutter.',
      },
      {
        mode: 'Keyboard',
        title: 'Zero-mouse switching',
        steps: 'Tap B, E, G, L, R, I, S, or W for tools, \\ to toggle Details, and + / − / 0 for zoom.',
      },
    ],
    safetyNote: 'Panel widths persist automatically across sessions.',
  },
  {
    id: 'local-studio',
    category: 'editor',
    number: '11',
    title: 'Local single-user studio',
    summary:
      'Opens straight into your StitchGrid workspace without any login gate, password screen, or sign-up blocker.',
    where: ['Entire app & local API'],
    methods: [
      {
        mode: 'Pointer',
        title: 'Instant access',
        steps: 'Launch the app and start creating, importing, or editing charts immediately under your local studio profile.',
      },
      {
        mode: 'Pointer',
        title: 'Autosave & history',
        steps: 'Every edit writes straight to your local SQLite database with version snapshots you can restore anytime.',
      },
    ],
    safetyNote: 'All data stays local in SQLite — no cloud lock-in.',
  },
  {
    id: 'mobile-tablet',
    category: 'mobile',
    number: '12',
    title: 'Mobile touch, Pan mode & active tool strip',
    summary:
      'Responsive frame-batched touch drawing, one-finger Pan mode, always-visible active tool & gesture hint strip, larger swatch targets, and full mobile More menu.',
    where: ['Tablets (640px+)', 'Phones (< 640px)'],
    sandboxTab: 'responsive',
    methods: [
      {
        mode: 'Mobile',
        title: 'Always-visible active tool & hint strip',
        steps: 'Shows the active tool icon, name, paint color dot, and concise touch hint (or a locked-layer warning) right above the bottom tool row — plus a crisp active dot on the selected icon.',
      },
      {
        mode: 'Mobile',
        title: 'One-finger Pan mode & pinch zoom',
        steps: 'Tap Pan on the active tool strip to drag around the grid with one finger without accidentally painting stitches. Two-finger pinch zooms and pans at any time.',
      },
      {
        mode: 'Mobile',
        title: 'Smoother touch strokes & roomier swatches',
        steps: 'Touch strokes batch via requestAnimationFrame with coalesced move sampling, clear stuck hover outlines when lifting a finger, and pair with 36px horizontal palette swatches.',
      },
      {
        mode: 'Mobile',
        title: 'Tablet rails, Live preview & Make mode',
        steps: 'On tablets (640px+), the vertical palette rail uses 36px touch swatches, Quick actions stays in the header, the left rail includes 1-finger Pan, and the status bar shows your active tool badge. On landscape tablets (1024px+), Live preview and Chart details swap cleanly to keep the grid roomy. In Make mode, the written panel starts tucked away below 1024px with a Scroll mode toggle for easy zoomed-in panning.',
      },
    ],
    safetyNote: 'Picking any drawing tool automatically exits Pan mode, and hover tooltips stay off on touch-only screens so they never stick.',
  },
  {
    id: 'command-palette-safety',
    category: 'editor',
    number: '13',
    title: 'Quick actions (⌘K), layer guard & named Undo',
    summary:
      'Search every tool, view toggle, export, or chart from one keyboard command palette, guard against drawing on locked/hidden layers, and see exact action names in Undo/Redo.',
    where: ['Header Actions ⌘K button', 'Canvas top banner', 'Bottom status bar'],
    sandboxTab: 'view',
    methods: [
      {
        mode: 'Keyboard',
        title: 'Open Quick actions & chart switcher',
        steps: 'Press ⌘K (Ctrl+K) or click Actions ⌘K in the header (or top of mobile ⋯ menu) to filter tools, exports, previews, Undo/Redo, and jump between your saved charts.',
      },
      {
        mode: 'Pointer',
        title: 'Locked & hidden layer safety banner',
        steps: 'Whenever the active layer is locked or hidden, a floating warning banner appears above the canvas with one-click Unlock and Show buttons.',
      },
      {
        mode: 'Pointer',
        title: 'Named Undo/Redo & upgraded status bar',
        steps: 'Undo/Redo tooltips and notices name the exact action (e.g. Undo: Fill · ⌘Z). The status bar shows a live hover color chip, clickable active layer pill, and click-to-fit zoom readout.',
      },
    ],
    safetyNote: 'Single-key shortcuts pause cleanly while Quick actions is open.',
  },
  {
    id: 'make-mode',
    category: 'editor',
    number: '14',
    title: 'Upgraded Make mode follow-along',
    summary:
      'Track rows, columns, or diagonals with custom start edge, dimming & brightness slider, Stitch Fiddle gutters, tap-or-drag marking, live written readout, and offline HTML export.',
    where: ['Header Make mode button', '/make/<chartId>'],
    methods: [
      {
        mode: 'Pointer',
        title: 'Directions, dimming & drag marking',
        steps: 'Pick Row, Column, or Diagonal cursors, choose the starting edge/corner, tune Dim brightness (15%–75%), and tap or drag stitches to mark them done in one saved batch.',
      },
      {
        mode: 'Menu',
        title: 'Live written row panel & Offline HTML',
        steps: 'Read run-length chunks with clickable color spotlighting, RS/WS badges, stitch balance counts, nearby row previews, inline-confirmed progress reset, and Offline HTML download.',
      },
      {
        mode: 'Keyboard',
        title: 'Hands-free shortcuts',
        steps: 'Use ↑/→/Space for next line, ↓/← previous line, M/Enter toggle line done, +/−/0 zoom & fit, S symbols, I written panel, and ? for the shortcut sheet.',
      },
    ],
    safetyNote: 'Progress syncs to your chart automatically and never uses browser confirm popups.',
  },
  {
    id: 'knit-placements-home',
    category: 'editor',
    number: '15',
    title: '6 knit preview placements & chart filtering',
    summary:
      'Preview designs across Motif, Repeat, Band, Hem, Yoke, and Pocket on sweater or beanie mockups — and filter/sort your home dashboard charts instantly.',
    where: ['Live preview pane', 'Knit preview modal', 'Home Your charts grid'],
    methods: [
      {
        mode: 'Pointer',
        title: 'Six sweater & beanie placements',
        steps: 'Switch between Motif, Repeat, Band, Hem (above ribbed hem/brim), Yoke (chest/dome & sleeves), and Pocket (left-chest crest / compact beanie emblem) in both the live pane and modal.',
      },
      {
        mode: 'Pointer',
        title: 'Instant home chart search, filter & sort',
        steps: 'Filter Your charts by title or craft, tap craft chips with live counts, and sort by Recent first, Name A–Z, Most stitches, or Largest grid.',
      },
    ],
    safetyNote: 'Chosen knit placement and garment persist across editor sessions in localStorage.',
  },
  {
    id: 'garment-studio-overhaul',
    category: 'editor',
    number: '16',
    title: 'Garment Studio & quick motif transitions',
    summary:
      'Create standalone Beanie, Sweater, Mittens, or Free Size garments with smooth collapsible sidebars, closed-by-default accordions, footer controls, quick motif pixel edits (E), and instant jump to Chart Editor (⇧E).',
    where: ['Nav → New garment', '/garments/<id>', '/garment/<chartId>'],
    methods: [
      {
        mode: 'Pointer',
        title: 'Clean collapsible studio layout',
        steps: 'Both sidebars slide open/closed smoothly and drag-resize freely. All accordions — including Motifs and Live knit preview — start closed so the garment canvas stays front and center.',
      },
      {
        mode: 'Pointer',
        title: 'Footer controls & spring View menu',
        steps: 'Focus zoom, shaping Guides, Symbols, View numbering (with spring open/close), Zoom stepping/fit, and Keyboard shortcuts live along the full-width footer matching the Chart Editor.',
      },
      {
        mode: 'Keyboard',
        title: 'Quick edit & jump to Chart Editor',
        steps: 'Select any motif and press E to quick-edit its pixels inline, ⇧E (or double-click) to open it in the full Chart Editor, and ⌘⇧G inside the Chart Editor to jump back to Garment Studio.',
      },
    ],
    safetyNote: 'Non-destructive color swaps and stripe bands never alter your original motif charts.',
  },
  {
    id: 'profile-trash-homepage',
    category: 'editor',
    number: '17',
    title: 'Segregated homepage & Trash in Profile',
    summary:
      'A dedicated public homepage introduces features, all 52 MCP tools, and REST API endpoints — keeping the logged-in studio focused on your garments, projects, and charts, with recoverable Trash tucked inside Profile.',
    where: ['/?view=home (Public homepage)', '/ (Studio)', '/profile?section=agents', '/profile?section=trash'],
    methods: [
      {
        mode: 'Pointer',
        title: 'New garment right in the top nav',
        steps: 'Launch a Beanie, Sweater, Mittens, or Free Size garment from anywhere via the New garment button next to New chart in the top navigation bar.',
      },
      {
        mode: 'Pointer',
        title: 'Recover or purge deleted items in Profile',
        steps: 'Open Profile → Trash to review deleted charts and projects, restore them in one click, or permanently delete them with inline confirmation.',
      },
    ],
    safetyNote: 'No destructive browser confirm dialogs — permanent purges confirm cleanly inline.',
  },
];

export const SHORTCUTS: ShortcutEntry[] = [
  { id: 'draw', group: 'Tools', keys: ['B'], label: 'Draw tool', detail: 'Paint stitches in the active color', matchCodes: ['KeyB'] },
  { id: 'erase', group: 'Tools', keys: ['E'], label: 'Erase tool', detail: 'Clear stitches to empty squares on the active layer', matchCodes: ['KeyE'] },
  { id: 'select', group: 'Tools', keys: ['S'], label: 'Select tool', detail: 'Drag selected sections or cells to move them; hold Alt/Option while dragging to copy without overwriting', matchCodes: ['KeyS'] },
  { id: 'wand', group: 'Tools', keys: ['W'], label: 'Magic wand', detail: 'Select same color, similar shades, or connected shape', matchCodes: ['KeyW'] },
  { id: 'fill', group: 'Tools', keys: ['G'], label: 'Fill bucket', detail: 'Flood-fill a connected area (supports mirror symmetry)', matchCodes: ['KeyG'] },
  { id: 'line', group: 'Tools', keys: ['L'], label: 'Line tool', detail: 'Draw crisp pixel lines (supports mirror symmetry)', matchCodes: ['KeyL'] },
  { id: 'rect', group: 'Tools', keys: ['R'], label: 'Rectangle tool', detail: 'Draw rectangles (supports mirror symmetry)', matchCodes: ['KeyR'] },
  { id: 'pick', group: 'Tools', keys: ['I'], label: 'Pick color', detail: 'Sample a color from the canvas (Alt/Option-click also works)', matchCodes: ['KeyI'] },
  { id: 'prev-next', group: 'Tools', keys: ['[', ']'], label: 'Cycle palette colors', detail: 'Step to the previous or next color swatch', matchCodes: ['BracketLeft', 'BracketRight'] },
  { id: 'copy', group: 'Selection', keys: ['⌘', 'C'], label: 'Copy selection', detail: 'Copy selected stitches to the editor clipboard', matchCodes: ['KeyC'] },
  { id: 'cut', group: 'Selection', keys: ['⌘', 'X'], label: 'Cut selection', detail: 'Copy and clear selected stitches from the active layer', matchCodes: ['KeyX'] },
  { id: 'paste', group: 'Selection', keys: ['⌘', 'V'], label: 'Paste selection', detail: 'Enter click-to-place ghost preview paste mode', matchCodes: ['KeyV'] },
  { id: 'dup', group: 'Selection', keys: ['⌘', 'D'], label: 'Duplicate selection', detail: 'Place a non-overlapping copy beside the original', matchCodes: ['KeyD'] },
  { id: 'flip-h', group: 'Selection', keys: ['H'], label: 'Mirror horizontally', detail: 'Flip the active selection left-to-right', matchCodes: ['KeyH'] },
  { id: 'flip-v', group: 'Selection', keys: ['V'], label: 'Mirror vertically', detail: 'Flip the active selection top-to-bottom', matchCodes: ['KeyV'] },
  { id: 'nudge', group: 'Selection', keys: ['↑', '↓', '←', '→'], label: 'Nudge selection', detail: 'Move by 1 cell (hold Shift to move 5 cells)', matchCodes: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] },
  { id: 'delete', group: 'Selection', keys: ['⌫'], label: 'Delete selection', detail: 'Clear selected stitches, rows, or columns', matchCodes: ['Backspace', 'Delete'] },
  { id: 'zoom', group: 'View', keys: ['+', '−'], label: 'Zoom in / out', detail: 'Step cell size larger or smaller', matchCodes: ['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract'] },
  { id: 'fit', group: 'View', keys: ['0'], label: 'Fit to screen', detail: 'Reset zoom so the whole chart fills the viewport', matchCodes: ['Digit0', 'Numpad0'] },
  { id: 'grid-toggle', group: 'View', keys: ['⇧', 'G'], label: 'Toggle grid lines', detail: 'Show or hide chart grid lines cleanly', matchCodes: ['KeyG'] },
  { id: 'symbols-toggle', group: 'View', keys: ['T'], label: 'Toggle stitch symbols', detail: 'Show or hide palette symbols inside cells', matchCodes: ['KeyT'] },
  { id: 'details-toggle', group: 'View', keys: ['\\'], label: 'Toggle details panel', detail: 'Slide the right inspector panel open or closed', matchCodes: ['Backslash'] },
  { id: 'garment-jump', group: 'View', keys: ['⌘', '⇧', 'G'], label: 'Open Garment Studio', detail: 'Jump directly between Chart Editor and Garment Studio', matchCodes: ['KeyG'] },
  { id: 'motif-quick-edit', group: 'Tools', keys: ['E'], label: 'Quick-edit motif (Garment)', detail: 'Edit selected motif pixels inline inside Garment Studio', matchCodes: ['KeyE'] },
  { id: 'motif-open-chart', group: 'View', keys: ['⇧', 'E'], label: 'Edit motif in Chart Editor', detail: 'Open the selected garment motif inside the full Chart Editor', matchCodes: ['KeyE'] },
  { id: 'garment-guides', group: 'View', keys: ['G'], label: 'Shaping guides (Garment)', detail: 'Toggle crown, armhole, and rib guides on the garment grid', matchCodes: ['KeyG'] },
  { id: 'garment-focus', group: 'View', keys: ['F'], label: 'Focus zoom loupe (Garment)', detail: 'Toggle the magnified stitch loupe in Garment Studio', matchCodes: ['KeyF'] },
  { id: 'cmd-k', group: 'View', keys: ['⌘', 'K'], label: 'Quick actions & chart switcher', detail: 'Search tools, exports, Undo/Redo, and saved charts', matchCodes: ['KeyK'] },
  { id: 'help', group: 'View', keys: ['?', '⌘ /'], label: 'Shortcut sheet', detail: 'Open the shortcut cheat sheet inside Chart Editor or Garment Studio', matchCodes: ['Slash'] },
  { id: 'esc', group: 'View', keys: ['Esc'], label: 'Cancel / Deselect', detail: 'Dismiss menus and popovers or clear the active selection', matchCodes: ['Escape'] },
  { id: 'save', group: 'History', keys: ['⌘', 'S'], label: 'Save chart / garment', detail: 'Save changes immediately in either studio', matchCodes: ['KeyS'] },
  { id: 'undo', group: 'History', keys: ['⌘', 'Z'], label: 'Undo', detail: 'Revert edits, merges, layer actions, or resizes (shows action name)', matchCodes: ['KeyZ'] },
  { id: 'redo', group: 'History', keys: ['⇧', '⌘', 'Z'], label: 'Redo', detail: 'Re-apply the last undone operation batch (shows action name)', matchCodes: ['KeyZ'] },
];
