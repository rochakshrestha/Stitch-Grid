export type GridContrast = 'subtle' | 'standard' | 'strong';
export type NumberMode = 'auto' | 'all' | 'fives' | 'tens';

export interface EditorViewOptions {
  showGrid: boolean;
  showCrosshair: boolean;
  gridContrast: GridContrast;
  showRowNumbers: boolean;
  showColumnNumbers: boolean;
  numberMode: NumberMode;
  startRow: number;
  startCol: number;
}

export const DEFAULT_EDITOR_VIEW_OPTIONS: EditorViewOptions = {
  showGrid: true,
  showCrosshair: true,
  gridContrast: 'standard',
  showRowNumbers: true,
  showColumnNumbers: true,
  numberMode: 'auto',
  startRow: 1,
  startCol: 1,
};

export interface GridContrastStyle {
  minorWidth: number;
  midWidth: number;
  majorWidth: number;
  minorOpacity: number;
  midOpacity: number;
  majorOpacity: number;
}

export const GRID_CONTRAST_STYLES: Record<GridContrast, GridContrastStyle> = {
  subtle: {
    minorWidth: 0.5,
    midWidth: 0.85,
    majorWidth: 1.2,
    minorOpacity: 0.08,
    midOpacity: 0.18,
    majorOpacity: 0.32,
  },
  standard: {
    minorWidth: 0.65,
    midWidth: 1.0,
    majorWidth: 1.45,
    minorOpacity: 0.14,
    midOpacity: 0.3,
    majorOpacity: 0.5,
  },
  strong: {
    minorWidth: 0.85,
    midWidth: 1.25,
    majorWidth: 1.8,
    minorOpacity: 0.25,
    midOpacity: 0.45,
    majorOpacity: 0.72,
  },
};

const STORAGE_KEY = 'stitchgrid.editor.view';

export function loadEditorViewOptions(): EditorViewOptions {
  if (typeof window === 'undefined') return DEFAULT_EDITOR_VIEW_OPTIONS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_EDITOR_VIEW_OPTIONS;
    const parsed = JSON.parse(raw) as Partial<EditorViewOptions>;
    return {
      ...DEFAULT_EDITOR_VIEW_OPTIONS,
      ...parsed,
      startRow: Number.isFinite(Number(parsed.startRow)) ? Math.round(Number(parsed.startRow)) : 1,
      startCol: Number.isFinite(Number(parsed.startCol)) ? Math.round(Number(parsed.startCol)) : 1,
    };
  } catch {
    return DEFAULT_EDITOR_VIEW_OPTIONS;
  }
}

export function saveEditorViewOptions(opts: EditorViewOptions): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(opts));
  } catch {
    /* ignore storage errors */
  }
}

export function numberIndexesForMode(count: number, mode: NumberMode, cellSize: number, start = 1): number[] {
  const step = mode === 'all' ? 1 : mode === 'fives' ? 5 : mode === 'tens' ? 10 : cellSize >= 16 ? 1 : cellSize >= 9 ? 5 : 10;
  const out: number[] = [];
  for (let i = 1; i <= count; i++) {
    const labelNum = start + (count - i);
    if (step === 1 || i === 1 || i === count || labelNum % step === 0) out.push(i);
  }
  return out;
}
