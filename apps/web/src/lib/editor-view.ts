export type GridContrast = 'subtle' | 'standard' | 'dark' | 'darker' | 'darkest';
export type NumberMode = 'auto' | 'all' | 'alternate' | 'every5' | 'every10' | 'hidden';

export interface EditorViewOptions {
  showGrid: boolean;
  /** Highlight the hovered row and column across the canvas. */
  showCrosshair: boolean;
  gridContrast: GridContrast;
  showColumnNumbers: boolean;
  showRowNumbers: boolean;
  showColBottom: boolean;
  showRowRight: boolean;
  /** True counts columns right-to-left (knitting default); false counts left-to-right. */
  colRtl: boolean;
  /** True counts rows bottom-to-top (knitting default); false counts top-to-bottom. */
  rowBottomToTop: boolean;
  numberMode: NumberMode;
  /** Number shown above the first chart column / beside the first chart row. */
  startCol: number;
  startRow: number;
}

export const DEFAULT_EDITOR_VIEW_OPTIONS: EditorViewOptions = {
  showGrid: true,
  showCrosshair: true,
  gridContrast: 'standard',
  showColumnNumbers: true,
  showRowNumbers: true,
  showColBottom: true,
  showRowRight: true,
  colRtl: true,
  rowBottomToTop: true,
  numberMode: 'auto',
  startCol: 1,
  startRow: 1,
};

export interface GridContrastStyle {
  label: string;
  hint: string;
  minorOpacity: number;
  midOpacity: number;
  majorOpacity: number;
  minorWidth: number;
  midWidth: number;
  majorWidth: number;
}

export const GRID_CONTRAST_STYLES: Record<GridContrast, GridContrastStyle> = {
  subtle: {
    label: 'Subtle',
    hint: 'Very light single-stitch lines',
    minorOpacity: 0.035,
    midOpacity: 0.1,
    majorOpacity: 0.24,
    minorWidth: 0.4,
    midWidth: 0.65,
    majorWidth: 1.1,
  },
  standard: {
    label: 'Standard',
    hint: 'Light single-stitch lines with 5×5 and 10×10 guides',
    minorOpacity: 0.08,
    midOpacity: 0.2,
    majorOpacity: 0.42,
    minorWidth: 0.5,
    midWidth: 0.8,
    majorWidth: 1.35,
  },
  dark: {
    label: 'Dark',
    hint: 'Dark single-stitch lines, darker 5×5, darkest 10×10',
    minorOpacity: 0.24,
    midOpacity: 0.46,
    majorOpacity: 0.68,
    minorWidth: 0.65,
    midWidth: 1,
    majorWidth: 1.65,
  },
  darker: {
    label: 'Darker',
    hint: 'Strong single-stitch lines, stronger 5×5 and 10×10 guides',
    minorOpacity: 0.38,
    midOpacity: 0.64,
    majorOpacity: 0.86,
    minorWidth: 0.8,
    midWidth: 1.25,
    majorWidth: 2,
  },
  darkest: {
    label: 'Darkest',
    hint: 'Maximum contrast with bold 5×5 and 10×10 guides',
    minorOpacity: 0.56,
    midOpacity: 0.8,
    majorOpacity: 1,
    minorWidth: 1,
    midWidth: 1.5,
    majorWidth: 2.35,
  },
};

export const GRID_CONTRAST_ORDER: GridContrast[] = ['subtle', 'standard', 'dark', 'darker', 'darkest'];

export const NUMBER_MODE_LABELS: Record<NumberMode, string> = {
  auto: 'Auto (zoom based)',
  all: 'Every stitch / row',
  alternate: 'Alternate (every 2nd)',
  every5: 'Every 5th',
  every10: 'Every 10th',
  hidden: 'Hidden',
};

export const NUMBER_MODE_ORDER: NumberMode[] = ['auto', 'all', 'alternate', 'every5', 'every10', 'hidden'];

const STORAGE_KEY = 'stitchgrid:editor-view';

function clampStart(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(-999, Math.min(9999, Math.trunc(n)));
}

function sanitizeViewOptions(value: unknown): EditorViewOptions {
  const raw = value && typeof value === 'object' ? (value as Partial<EditorViewOptions>) : {};
  const rawContrast = raw.gridContrast as string | undefined;
  const legacyContrast = rawContrast === 'strong' ? 'dark' : rawContrast;
  const gridContrast =
    typeof legacyContrast === 'string' && legacyContrast in GRID_CONTRAST_STYLES
      ? (legacyContrast as GridContrast)
      : DEFAULT_EDITOR_VIEW_OPTIONS.gridContrast;
  const rawNumberMode = raw.numberMode as string | undefined;
  const legacyNumberMode =
    rawNumberMode === 'fives' ? 'every5' : rawNumberMode === 'tens' ? 'every10' : rawNumberMode;
  const numberMode =
    typeof legacyNumberMode === 'string' && legacyNumberMode in NUMBER_MODE_LABELS
      ? (legacyNumberMode as NumberMode)
      : DEFAULT_EDITOR_VIEW_OPTIONS.numberMode;
  return {
    showGrid: raw.showGrid !== false,
    showCrosshair: raw.showCrosshair !== false,
    gridContrast,
    showColumnNumbers: raw.showColumnNumbers !== false,
    showRowNumbers: raw.showRowNumbers !== false,
    showColBottom: raw.showColBottom !== false,
    showRowRight: raw.showRowRight !== false,
    colRtl: raw.colRtl !== false,
    rowBottomToTop: raw.rowBottomToTop !== false,
    numberMode,
    startCol: clampStart(raw.startCol, DEFAULT_EDITOR_VIEW_OPTIONS.startCol),
    startRow: clampStart(raw.startRow, DEFAULT_EDITOR_VIEW_OPTIONS.startRow),
  };
}

export function loadEditorViewOptions(): EditorViewOptions {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EDITOR_VIEW_OPTIONS };
    return sanitizeViewOptions(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_EDITOR_VIEW_OPTIONS };
  }
}

export function saveEditorViewOptions(options: EditorViewOptions): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(options));
  } catch {
    /* local preferences are best-effort */
  }
}

/** Resolve which internal grid indices should show labels for the chosen numbering mode. */
export function numberIndexesForMode(
  count: number,
  mode: NumberMode,
  cellSize: number,
  start = 1,
  reverse = true,
): number[] {
  const resolved = mode === 'auto' ? (cellSize >= 14 ? 'all' : 'every5') : mode;
  if (resolved === 'hidden') return [];
  const out: number[] = [];
  for (let n = 1; n <= count; n++) {
    const label = reverse ? start + count - n : start + n - 1;
    if (resolved === 'all') out.push(n);
    else if (resolved === 'alternate') {
      if (label % 2 === 1) out.push(n);
    } else if (resolved === 'every5') {
      if (label % 5 === 0) out.push(n);
    } else if (resolved === 'every10') {
      if (label % 10 === 0) out.push(n);
    }
  }
  return out;
}
