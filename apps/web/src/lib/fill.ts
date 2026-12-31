import {
  computeFillCells,
  flattenLayers,
  resolveChartLayers,
  type ChartOp,
  type ChartRecord,
  type FillClip,
} from '@stitchgrid/core';
import { isCellsSelection, selectionBounds, similarColorIds, type Selection } from '@/lib/selection';

export type FillBoundary = 'visible' | 'active';
export type FillConnectivity = 4 | 8;
export type FillMode = 'connected' | 'all';

export interface FillSettings {
  /** Read fill boundaries from the visible composite (default) or only the active layer. */
  boundary: FillBoundary;
  connectivity: FillConnectivity;
  mode: FillMode;
  /** Perceptual color similarity threshold; 0 matches the exact palette color only. */
  tolerance: number;
}

export const DEFAULT_FILL_SETTINGS: FillSettings = {
  boundary: 'visible',
  connectivity: 4,
  mode: 'connected',
  tolerance: 0,
};

export interface FillTarget {
  row: number;
  col: number;
}

export type FillNoopReason = 'outside-selection' | 'already-filled' | 'empty' | null;

export interface FillPlan {
  ops: ChartOp[];
  /** Union of the fill cells (0-based row/col) across all targets, for hover previews. */
  previewCells: Array<[number, number]>;
  noopReason: FillNoopReason;
}

/** Mirror a fill click target across the enabled symmetry axes, deduplicated. */
export function mirroredFillTargets(
  row: number,
  col: number,
  width: number,
  height: number,
  symmetry: { horizontal: boolean; vertical: boolean },
): FillTarget[] {
  const out: FillTarget[] = [{ row, col }];
  const seen = new Set<string>([`${row},${col}`]);
  const push = (r: number, c: number) => {
    if (r < 1 || r > height || c < 1 || c > width) return;
    const key = `${r},${c}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ row: r, col: c });
  };
  if (symmetry.horizontal) push(row, width - col + 1);
  if (symmetry.vertical) push(height - row + 1, col);
  if (symmetry.horizontal && symmetry.vertical) push(height - row + 1, width - col + 1);
  return out;
}

/**
 * Plan a single fill batch that matches the editor preview, click handler and context menu.
 * Fills read boundaries from the visible composite (or active layer) and always write to the active layer.
 */
export function planFill(
  doc: ChartRecord,
  activeLayerId: string | undefined,
  targets: FillTarget[],
  colorId: string,
  selection: Selection | null,
  settings: FillSettings = DEFAULT_FILL_SETTINGS,
): FillPlan {
  const empty: FillPlan = { ops: [], previewCells: [], noopReason: 'empty' };
  if (targets.length === 0) return empty;
  const resolved = resolveChartLayers(doc);
  const active =
    resolved.layers.find((layer) => layer.id === activeLayerId) ??
    resolved.layers[resolved.layers.length - 1];
  if (!active) return empty;
  const targetIdx = doc.palette.findIndex((color) => color.id === colorId);
  if (targetIdx < 0) return empty;

  const sourceCells =
    settings.boundary === 'visible'
      ? flattenLayers(resolved.layers, doc.width, doc.height)
      : active.cells;

  let clip: FillClip | undefined;
  let within: ((row: number, col: number) => boolean) | undefined;
  if (selection) {
    if (isCellsSelection(selection)) {
      const keys = new Set(selection.cells);
      clip = { cells: selection.cells };
      within = (row, col) => keys.has(`${row + 1},${col + 1}`);
    } else {
      const bounds = selectionBounds(selection);
      if (bounds) {
        clip = bounds;
        within = (row, col) =>
          row + 1 >= bounds.row1 &&
          row + 1 <= bounds.row2 &&
          col + 1 >= bounds.col1 &&
          col + 1 <= bounds.col2;
      }
    }
  }

  const ops: ChartOp[] = [];
  const preview = new Map<string, [number, number]>();
  let outsideSelection = false;
  let alreadyFilled = false;

  for (const target of targets) {
    if (target.row < 1 || target.row > doc.height || target.col < 1 || target.col > doc.width) continue;
    const startRow = target.row - 1;
    const startCol = target.col - 1;
    if (within && !within(startRow, startCol)) {
      outsideSelection = true;
      continue;
    }
    const startValue = sourceCells[startRow]?.[startCol] ?? -1;
    if (startValue === targetIdx) {
      alreadyFilled = true;
      continue;
    }

    let matches: (value: number) => boolean;
    let matchColors: string[] | undefined;
    if (startValue < 0) {
      matches = (value) => value < 0;
    } else {
      const base = doc.palette[startValue];
      if (!base) continue;
      const colorIds =
        settings.tolerance > 0 ? similarColorIds(doc.palette, base.id, settings.tolerance) : [base.id];
      const idxSet = new Set<number>();
      for (const id of colorIds) {
        const idx = doc.palette.findIndex((color) => color.id === id);
        if (idx >= 0) idxSet.add(idx);
      }
      matches = (value) => idxSet.has(value);
      if (colorIds.length > 1) matchColors = colorIds;
    }

    const region = computeFillCells(sourceCells, startRow, startCol, {
      connectivity: settings.connectivity,
      mode: settings.mode,
      matches,
      ...(within ? { within } : {}),
    });
    if (region.length === 0) continue;
    const changesTargetLayer = region.some(([r, c]) => active.cells[r]?.[c] !== targetIdx);
    if (!changesTargetLayer) {
      alreadyFilled = true;
      continue;
    }

    ops.push({
      type: 'fill',
      row: target.row,
      col: target.col,
      color: colorId,
      layerId: active.id,
      ...(settings.boundary === 'visible' ? { sampleAllLayers: true } : {}),
      ...(settings.connectivity === 8 ? { connectivity: 8 } : {}),
      ...(settings.mode === 'all' ? { mode: 'all' } : {}),
      ...(matchColors ? { matchColors } : {}),
      ...(clip ? { clip } : {}),
    });
    for (const [r, c] of region) preview.set(`${r},${c}`, [r, c]);
  }

  if (ops.length === 0) {
    return {
      ops: [],
      previewCells: [],
      noopReason: outsideSelection ? 'outside-selection' : alreadyFilled ? 'already-filled' : 'empty',
    };
  }
  return { ops, previewCells: [...preview.values()], noopReason: null };
}
