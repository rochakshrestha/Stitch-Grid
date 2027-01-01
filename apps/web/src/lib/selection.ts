import type { ChartOp, ChartRecord, PaletteColor } from '@stitchgrid/core';
import { differenceCiede2000 } from 'culori';

/** Rectangular marquee selection (rows/cols are 1-based, inclusive). */
export interface RectSelection {
  kind?: 'rect';
  row1: number;
  col1: number;
  row2: number;
  col2: number;
}

export type CellsSelectionMode = 'color' | 'similar' | 'connected' | 'pattern' | 'combined' | 'lasso' | 'brush' | 'inverted' | 'outline';

/** Pixel-set selection: cells matched by color, similarity, connected area or repeated pattern. */
export interface CellsSelection {
  kind: 'cells';
  /** 1-based "row,col" keys of the selected cells */
  cells: string[];
  mode: CellsSelectionMode;
  colorId?: string;
  colorIds?: string[];
  label?: string;
  pattern?: { width: number; height: number; matches: number };
}

export type Selection = RectSelection | CellsSelection;
export type WandMode = 'same' | 'similar' | 'connected';
export type SelectShapeMode = 'rect' | 'lasso' | 'brush';
export type SelectCombineOp = 'replace' | 'add' | 'subtract' | 'intersect';

/** Default perceptual ΔE threshold for two palette colors to count as “similar”. */
export const SIMILAR_COLOR_THRESHOLD = 40;
export const SIMILAR_COLOR_MIN = 0;
export const SIMILAR_COLOR_MAX = 100;

export function isCellsSelection(sel: Selection | null | undefined): sel is CellsSelection {
  return !!sel && (sel as CellsSelection).kind === 'cells';
}

export function isRectSelection(sel: Selection | null | undefined): sel is RectSelection {
  return !!sel && !isCellsSelection(sel);
}

export function keyOf(row: number, col: number): string {
  return `${row},${col}`;
}

export function parseKey(key: string): [number, number] {
  const comma = key.indexOf(',');
  return [Number(key.slice(0, comma)), Number(key.slice(comma + 1))];
}

/** Combine two sets of cell keys (deduplicated, order preserved). */
export function unionCellKeys(a: string[], b: string[]): string[] {
  const out = new Set(a);
  for (const k of b) out.add(k);
  return [...out];
}

/** Remove every key in `removal` from `a`. */
export function subtractCellKeys(a: string[], removal: string[]): string[] {
  const remove = new Set(removal);
  return a.filter((k) => !remove.has(k));
}

/** Keys present in both `a` and `b` (deduplicated, order of `a` preserved). */
export function intersectCellKeys(a: string[], b: string[]): string[] {
  const keep = new Set(b);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of a) {
    if (keep.has(k) && !seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

/** Expand any selection (rect or pixel-set) into deduplicated 1-based "row,col" keys. */
export function selectionToCellKeys(sel: Selection): string[] {
  if (isCellsSelection(sel)) return [...new Set(sel.cells)];
  const r1 = Math.min(sel.row1, sel.row2);
  const r2 = Math.max(sel.row1, sel.row2);
  const c1 = Math.min(sel.col1, sel.col2);
  const c2 = Math.max(sel.col1, sel.col2);
  const out: string[] = [];
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) out.push(keyOf(r, c));
  }
  return out;
}

/** Convert a key list back into a minimal RectSelection if it forms an exact solid rectangle. */
export function rectIfExactBox(keys: string[]): RectSelection | null {
  if (keys.length === 0) return null;
  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  const seen = new Set<string>();
  for (const k of keys) {
    if (seen.has(k)) continue;
    seen.add(k);
    const [r, c] = parseKey(k);
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  }
  const area = (maxR - minR + 1) * (maxC - minC + 1);
  if (area === seen.size) return { row1: minR, col1: minC, row2: maxR, col2: maxC };
  return null;
}

/**
 * Combine an existing selection (rect or irregular cells) with incoming cell keys
 * using replace, add (union), subtract, or intersect. Returns null when empty.
 */
export function combineSelectionKeys(
  prev: Selection | null,
  incoming: string[],
  op: SelectCombineOp,
  meta?: { mode?: CellsSelectionMode; label?: string },
): Selection | null {
  const uniqueIncoming = [...new Set(incoming)];
  const effectiveOp: SelectCombineOp = !prev ? (op === 'subtract' ? 'subtract' : 'replace') : op;

  if (effectiveOp === 'replace') {
    if (uniqueIncoming.length === 0) return null;
    return {
      kind: 'cells',
      cells: uniqueIncoming,
      mode: meta?.mode ?? 'combined',
      label: meta?.label,
    };
  }

  if (!prev) return null;
  const baseKeys = selectionToCellKeys(prev);
  let nextKeys: string[];
  if (effectiveOp === 'add') nextKeys = unionCellKeys(baseKeys, uniqueIncoming);
  else if (effectiveOp === 'subtract') nextKeys = subtractCellKeys(baseKeys, uniqueIncoming);
  else nextKeys = intersectCellKeys(baseKeys, uniqueIncoming);

  if (nextKeys.length === 0) return null;
  const exact = rectIfExactBox(nextKeys);
  if (exact && !isCellsSelection(prev) && effectiveOp !== 'subtract') return exact;
  return {
    kind: 'cells',
    cells: nextKeys,
    mode: 'combined',
    colorId: isCellsSelection(prev) ? prev.colorId : undefined,
    colorIds: isCellsSelection(prev) ? prev.colorIds : undefined,
    label: meta?.label ?? (isCellsSelection(prev) ? prev.label : 'Custom selection'),
  };
}

/**
 * Rasterize a freeform polygon lasso (1-based cell coordinates) into all covered cells.
 * Includes every boundary cell crossed by polygon edges plus cells whose center lies inside.
 */
export function rasterizePolygonCells(
  points: Array<{ row: number; col: number }>,
  docWidth: number,
  docHeight: number,
): string[] {
  if (points.length === 0) return [];
  const inside = (r: number, c: number) => r >= 1 && r <= docHeight && c >= 1 && c <= docWidth;
  const out = new Set<string>();

  const addLine = (r0: number, c0: number, r1: number, c1: number) => {
    let dr = Math.abs(r1 - r0);
    let dc = Math.abs(c1 - c0);
    const sr = r0 < r1 ? 1 : -1;
    const sc = c0 < c1 ? 1 : -1;
    let err = dc - dr;
    let r = r0;
    let c = c0;
    while (true) {
      if (inside(r, c)) out.add(keyOf(r, c));
      if (r === r1 && c === c1) break;
      const e2 = 2 * err;
      if (e2 > -dr) {
        err -= dr;
        c += sc;
      }
      if (e2 < dc) {
        err += dc;
        r += sr;
      }
    }
  };

  // Deduplicate consecutive identical points.
  const pts: Array<{ row: number; col: number }> = [];
  for (const p of points) {
    const prev = pts[pts.length - 1];
    if (!prev || prev.row !== p.row || prev.col !== p.col) pts.push(p);
  }
  if (pts.length === 1) {
    if (inside(pts[0]!.row, pts[0]!.col)) out.add(keyOf(pts[0]!.row, pts[0]!.col));
    return [...out];
  }

  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    if (a.row < minR) minR = a.row;
    if (a.row > maxR) maxR = a.row;
    if (a.col < minC) minC = a.col;
    if (a.col > maxC) maxC = a.col;
    addLine(a.row, a.col, b.row, b.col);
  }

  if (pts.length >= 3) {
    const rLo = Math.max(1, minR);
    const rHi = Math.min(docHeight, maxR);
    const cLo = Math.max(1, minC);
    const cHi = Math.min(docWidth, maxC);
    for (let r = rLo; r <= rHi; r++) {
      for (let c = cLo; c <= cHi; c++) {
        const k = keyOf(r, c);
        if (out.has(k)) continue;
        // Ray-casting at cell center (r, c) against polygon vertices.
        let hit = false;
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
          const ri = pts[i]!.row;
          const ci = pts[i]!.col;
          const rj = pts[j]!.row;
          const cj = pts[j]!.col;
          const crosses = (ri > r) !== (rj > r) && c < ((cj - ci) * (r - ri)) / (rj - ri) + ci;
          if (crosses) hit = !hit;
        }
        if (hit) out.add(k);
      }
    }
  }

  return [...out];
}

/** Invert a selection against the entire chart (returns null if the entire chart was selected). */
export function invertSelectionCells(sel: Selection, docWidth: number, docHeight: number): Selection | null {
  const excluded = new Set(selectionToCellKeys(sel));
  const out: string[] = [];
  for (let r = 1; r <= docHeight; r++) {
    for (let c = 1; c <= docWidth; c++) {
      const k = keyOf(r, c);
      if (!excluded.has(k)) out.push(k);
    }
  }
  if (out.length === 0) return null;
  const exact = rectIfExactBox(out);
  if (exact) return exact;
  return { kind: 'cells', cells: out, mode: 'inverted', label: 'Inverted selection' };
}

/** Expand a selection outward by 1 stitch (4-connected). */
export function growSelectionCells(sel: Selection, docWidth: number, docHeight: number): Selection {
  if (!isCellsSelection(sel)) {
    const b = selectionBounds(sel);
    if (!b) return sel;
    return {
      row1: Math.max(1, b.row1 - 1),
      col1: Math.max(1, b.col1 - 1),
      row2: Math.min(docHeight, b.row2 + 1),
      col2: Math.min(docWidth, b.col2 + 1),
    };
  }
  const out = new Set(sel.cells);
  for (const k of sel.cells) {
    const [r, c] = parseKey(k);
    if (r > 1) out.add(keyOf(r - 1, c));
    if (r < docHeight) out.add(keyOf(r + 1, c));
    if (c > 1) out.add(keyOf(r, c - 1));
    if (c < docWidth) out.add(keyOf(r, c + 1));
  }
  return {
    kind: 'cells',
    cells: [...out],
    mode: 'combined',
    label: sel.label,
  };
}

/** Shrink a selection inward by 1 stitch (drops boundary cells missing a 4-connected neighbor). */
export function shrinkSelectionCells(sel: Selection, docWidth: number, docHeight: number): Selection | null {
  if (!isCellsSelection(sel)) {
    const b = selectionBounds(sel);
    if (!b) return null;
    if (b.row2 - b.row1 < 2 || b.col2 - b.col1 < 2) return null;
    return {
      row1: b.row1 + 1,
      col1: b.col1 + 1,
      row2: b.row2 - 1,
      col2: b.col2 - 1,
    };
  }
  const set = new Set(sel.cells);
  const kept: string[] = [];
  for (const k of set) {
    const [r, c] = parseKey(k);
    if (r <= 1 || r >= docHeight || c <= 1 || c >= docWidth) continue;
    if (
      set.has(keyOf(r - 1, c)) &&
      set.has(keyOf(r + 1, c)) &&
      set.has(keyOf(r, c - 1)) &&
      set.has(keyOf(r, c + 1))
    ) {
      kept.push(k);
    }
  }
  if (kept.length === 0) return null;
  return {
    kind: 'cells',
    cells: kept,
    mode: 'combined',
    label: sel.label,
  };
}

/**
 * Keep only the 1-stitch perimeter/outline of a selection (cells touching an
 * unselected cell or the chart edge in 4 directions).
 */
export function selectionOutlineCells(sel: Selection, docWidth: number, docHeight: number): Selection | null {
  const keys = selectionToCellKeys(sel);
  const set = new Set<string>();
  for (const k of keys) {
    const [r, c] = parseKey(k);
    if (r >= 1 && r <= docHeight && c >= 1 && c <= docWidth) set.add(k);
  }
  if (set.size === 0) return null;
  const outline: string[] = [];
  for (const k of set) {
    const [r, c] = parseKey(k);
    if (
      r === 1 ||
      r === docHeight ||
      c === 1 ||
      c === docWidth ||
      !set.has(keyOf(r - 1, c)) ||
      !set.has(keyOf(r + 1, c)) ||
      !set.has(keyOf(r, c - 1)) ||
      !set.has(keyOf(r, c + 1))
    ) {
      outline.push(k);
    }
  }
  if (outline.length === 0) return null;
  const exact = rectIfExactBox(outline);
  if (exact) return exact;
  return {
    kind: 'cells',
    cells: outline,
    mode: 'outline',
    colorId: isCellsSelection(sel) ? sel.colorId : undefined,
    colorIds: isCellsSelection(sel) ? sel.colorIds : undefined,
    label: 'Selection outline',
  };
}

/** Fill enclosed holes inside an irregular selection (flood-fills outside its bounding box). */
export function fillSelectionHoles(sel: Selection, docWidth: number, docHeight: number): Selection {
  const b = selectionBounds(sel);
  if (!b || !isCellsSelection(sel)) return sel;
  const r1 = Math.max(1, b.row1);
  const r2 = Math.min(docHeight, b.row2);
  const c1 = Math.max(1, b.col1);
  const c2 = Math.min(docWidth, b.col2);
  const selected = new Set(sel.cells);
  const outside = new Set<string>();
  const stack: Array<[number, number]> = [];

  const pushIfOpen = (r: number, c: number) => {
    const k = keyOf(r, c);
    if (!selected.has(k) && !outside.has(k)) {
      outside.add(k);
      stack.push([r, c]);
    }
  };

  for (let c = c1; c <= c2; c++) {
    pushIfOpen(r1, c);
    pushIfOpen(r2, c);
  }
  for (let r = r1; r <= r2; r++) {
    pushIfOpen(r, c1);
    pushIfOpen(r, c2);
  }

  while (stack.length) {
    const [r, c] = stack.pop()!;
    if (r > r1) pushIfOpen(r - 1, c);
    if (r < r2) pushIfOpen(r + 1, c);
    if (c > c1) pushIfOpen(r, c - 1);
    if (c < c2) pushIfOpen(r, c + 1);
  }

  const out: string[] = [];
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const k = keyOf(r, c);
      if (selected.has(k) || !outside.has(k)) out.push(k);
    }
  }
  const exact = rectIfExactBox(out);
  if (exact) return exact;
  return { kind: 'cells', cells: out, mode: sel.mode, colorId: sel.colorId, colorIds: sel.colorIds, label: sel.label };
}

/**
 * Keep only filled (non-empty) stitches inside the given selection (or across the whole layer
 * when `sel` is null/omitted). Returns null when no filled stitches remain.
 */
export function nonEmptyCellsSelection(
  cells: number[][],
  docWidth: number,
  docHeight: number,
  sel?: Selection | null,
): CellsSelection | null {
  const keys = sel ? selectionToCellKeys(sel) : null;
  const out: string[] = [];
  if (keys) {
    for (const k of keys) {
      const [r, c] = parseKey(k);
      if (r < 1 || r > docHeight || c < 1 || c > docWidth) continue;
      if ((cells[r - 1]?.[c - 1] ?? -1) >= 0) out.push(k);
    }
  } else {
    for (let r = 1; r <= docHeight; r++) {
      const row = cells[r - 1];
      if (!row) continue;
      for (let c = 1; c <= docWidth; c++) {
        if ((row[c - 1] ?? -1) >= 0) out.push(keyOf(r, c));
      }
    }
  }
  if (out.length === 0) return null;
  return {
    kind: 'cells',
    cells: out,
    mode: sel && isCellsSelection(sel) ? sel.mode : 'combined',
    label: sel ? 'Filled stitches' : 'All stitches',
  };
}

/**
 * Keep only empty cells inside the given selection (or across the whole layer
 * when `sel` is null/omitted). Returns null when no empty cells match.
 */
export function emptyCellsSelection(
  cells: number[][],
  docWidth: number,
  docHeight: number,
  sel?: Selection | null,
): CellsSelection | null {
  const keys = sel ? selectionToCellKeys(sel) : null;
  const out: string[] = [];
  if (keys) {
    for (const k of keys) {
      const [r, c] = parseKey(k);
      if (r < 1 || r > docHeight || c < 1 || c > docWidth) continue;
      if ((cells[r - 1]?.[c - 1] ?? -1) < 0) out.push(k);
    }
  } else {
    for (let r = 1; r <= docHeight; r++) {
      const row = cells[r - 1];
      for (let c = 1; c <= docWidth; c++) {
        if ((row?.[c - 1] ?? -1) < 0) out.push(keyOf(r, c));
      }
    }
  }
  if (out.length === 0) return null;
  return {
    kind: 'cells',
    cells: out,
    mode: 'combined',
    label: sel ? 'Empty in selection' : 'All empty cells',
  };
}

/**
 * Ops that insert `count` blank rows above / columns left of the 1-based internal line `at`.
 * Passing `at = height + 1` (rows) or `at = width + 1` (cols) appends the new lines at the end.
 */
export function insertLineOps(
  axis: 'row' | 'col',
  width: number,
  height: number,
  at: number,
  count: number = 1,
): ChartOp[] {
  if (axis === 'row') {
    const ops: ChartOp[] = [{ type: 'resize', width, height: height + count }];
    if (at <= height) {
      ops.push({ type: 'moveRegion', row1: at, col1: 1, row2: height, col2: width, dRow: count, dCol: 0, allLayers: true });
    }
    return ops;
  }
  const ops: ChartOp[] = [{ type: 'resize', width: width + count, height }];
  if (at <= width) {
    ops.push({ type: 'moveRegion', row1: 1, col1: at, row2: height, col2: width, dRow: 0, dCol: count, allLayers: true });
  }
  return ops;
}

/**
 * Ops that remove the 1-based inclusive line range `from..to` and shrink the grid by that many
 * rows / columns. Lines below / right of the removed range shift toward the origin.
 */
export function removeLineOps(
  axis: 'row' | 'col',
  width: number,
  height: number,
  from: number,
  to: number = from,
): ChartOp[] {
  const count = to - from + 1;
  if (count < 1 || from < 1 || (axis === 'row' ? to > height : to > width)) {
    throw new Error(`Invalid ${axis} range ${from}..${to} for a ${width}x${height} chart.`);
  }
  if (axis === 'row') {
    const ops: ChartOp[] = [];
    if (to < height) {
      ops.push({ type: 'moveRegion', row1: to + 1, col1: 1, row2: height, col2: width, dRow: -count, dCol: 0, allLayers: true });
    }
    ops.push({ type: 'resize', width, height: height - count });
    return ops;
  }
  const ops: ChartOp[] = [];
  if (to < width) {
    ops.push({ type: 'moveRegion', row1: 1, col1: to + 1, row2: height, col2: width, dRow: 0, dCol: -count, allLayers: true });
  }
  ops.push({ type: 'resize', width: width - count, height });
  return ops;
}

/** Keep the same artwork selected after inserting rows above / columns left of it. */
export function shiftSelectionForInsert(sel: Selection, axis: 'row' | 'col', count: number = 1): Selection {
  const dRow = axis === 'row' ? count : 0;
  const dCol = axis === 'col' ? count : 0;
  if (isCellsSelection(sel)) {
    return {
      ...sel,
      cells: sel.cells.map((k) => {
        const [r, c] = parseKey(k);
        return keyOf(r + dRow, c + dCol);
      }),
    };
  }
  return {
    ...sel,
    row1: sel.row1 + dRow,
    row2: sel.row2 + dRow,
    col1: sel.col1 + dCol,
    col2: sel.col2 + dCol,
  };
}

/** Bounding box of any selection (null when empty). */
export function selectionBounds(sel: Selection): RectSelection | null {
  if (isCellsSelection(sel)) {
    if (sel.cells.length === 0) return null;
    let minR = Infinity;
    let maxR = -Infinity;
    let minC = Infinity;
    let maxC = -Infinity;
    for (const k of sel.cells) {
      const [r, c] = parseKey(k);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
    return { row1: minR, col1: minC, row2: maxR, col2: maxC };
  }
  return {
    row1: Math.min(sel.row1, sel.row2),
    col1: Math.min(sel.col1, sel.col2),
    row2: Math.max(sel.row1, sel.row2),
    col2: Math.max(sel.col1, sel.col2),
  };
}

/** Keep a rectangular selection over its artwork after a `scaleRegion` op (factor 2 doubles, 0.5 halves). */
export function scaleSelectionRect(sel: RectSelection, factor: 2 | 0.5): RectSelection {
  const row1 = Math.min(sel.row1, sel.row2);
  const row2 = Math.max(sel.row1, sel.row2);
  const col1 = Math.min(sel.col1, sel.col2);
  const col2 = Math.max(sel.col1, sel.col2);
  const w = col2 - col1 + 1;
  const h = row2 - row1 + 1;
  const outW = factor === 2 ? w * 2 : Math.ceil(w / 2);
  const outH = factor === 2 ? h * 2 : Math.ceil(h / 2);
  return { ...sel, row1, col1, row2: row1 + outH - 1, col2: col1 + outW - 1 };
}

/** Clamp a move offset so every selected cell stays inside the chart instead of clipping at an edge. */
export function clampMoveOffset(
  sel: Selection,
  docWidth: number,
  docHeight: number,
  dRow: number,
  dCol: number,
): { dRow: number; dCol: number } {
  const bounds = selectionBounds(sel);
  if (!bounds) return { dRow: 0, dCol: 0 };
  return {
    dRow: Math.max(1 - bounds.row1, Math.min(docHeight - bounds.row2, dRow)),
    dCol: Math.max(1 - bounds.col1, Math.min(docWidth - bounds.col2, dCol)),
  };
}

export interface SelectionMovePlan {
  /** 1-based cell key → new palette index (>= 0) or -1 to clear. */
  changes: Map<string, number>;
  /** Keys occupied by the selection after the move (moved cells + cells kept because their destination was occupied). */
  selectedKeys: string[];
  /** Next selection, or null when nothing remains inside the chart. */
  selection: Selection | null;
}

/**
 * Plan a selection move that never overwrites existing stitches outside the selection.
 * Destination cells already holding another color stay untouched; selected cells that would
 * land on them remain in their original position instead of being dropped or overwriting.
 */
export function planNonOverwritingMove(
  cells: number[][],
  docWidth: number,
  docHeight: number,
  sel: Selection,
  dRow: number,
  dCol: number,
  copy = false,
): SelectionMovePlan {
  const changes = new Map<string, number>();
  const empty: SelectionMovePlan = { changes, selectedKeys: [], selection: null };
  if (dRow === 0 && dCol === 0) {
    const keys = isCellsSelection(sel)
      ? [...sel.cells]
      : (() => {
          const b = selectionBounds(sel);
          if (!b) return [];
          const out: string[] = [];
          for (let r = b.row1; r <= b.row2; r++) for (let c = b.col1; c <= b.col2; c++) out.push(keyOf(r, c));
          return out;
        })();
    return { changes, selectedKeys: keys, selection: sel };
  }

  const sourceKeys: string[] = isCellsSelection(sel)
    ? [...new Set(sel.cells)]
    : (() => {
        const b = selectionBounds(sel);
        if (!b) return [];
        const out: string[] = [];
        for (let r = b.row1; r <= b.row2; r++) for (let c = b.col1; c <= b.col2; c++) out.push(keyOf(r, c));
        return out;
      })();
  if (sourceKeys.length === 0) return empty;

  const at = (r: number, c: number): number => {
    if (r < 1 || r > docHeight || c < 1 || c > docWidth) return -1;
    return cells[r - 1]?.[c - 1] ?? -1;
  };
  const sourceSet = new Set(sourceKeys);
  const destOf = (key: string): { key: string; row: number; col: number; inside: boolean } => {
    const [r, c] = parseKey(key);
    const row = r + dRow;
    const col = c + dCol;
    const inside = row >= 1 && row <= docHeight && col >= 1 && col <= docWidth;
    return { key: keyOf(row, col), row, col, inside };
  };

  // Copy mode leaves every source stitch in place and only writes into empty destination cells.
  if (copy) {
    const nextKeys: string[] = [];
    for (const key of sourceKeys) {
      const [r, c] = parseKey(key);
      const idx = at(r, c);
      if (idx < 0) continue;
      const dest = destOf(key);
      if (!dest.inside) continue;
      if (at(dest.row, dest.col) >= 0) continue;
      changes.set(dest.key, idx);
      nextKeys.push(dest.key);
    }
    if (nextKeys.length === 0) return { changes, selectedKeys: sourceKeys, selection: sel };
    if (isCellsSelection(sel)) {
      return { changes, selectedKeys: nextKeys, selection: { ...sel, cells: nextKeys } };
    }
    let minR = Infinity;
    let maxR = -Infinity;
    let minC = Infinity;
    let maxC = -Infinity;
    for (const key of nextKeys) {
      const [r, c] = parseKey(key);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
    return {
      changes,
      selectedKeys: nextKeys,
      selection: { row1: minR, col1: minC, row2: maxR, col2: maxC },
    };
  }

  // A colored source is blocked when its destination is off-grid, already holds a stitch
  // outside the selection, or belongs to another blocked source that has to stay put.
  const blocked = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    const blockedWithContent = new Set<string>();
    for (const key of blocked) {
      const [r, c] = parseKey(key);
      if (at(r, c) >= 0) blockedWithContent.add(key);
    }
    for (const key of sourceKeys) {
      if (blocked.has(key)) continue;
      const [r, c] = parseKey(key);
      if (at(r, c) < 0) continue;
      const dest = destOf(key);
      if (
        !dest.inside ||
        (at(dest.row, dest.col) >= 0 && !sourceSet.has(dest.key)) ||
        blockedWithContent.has(dest.key)
      ) {
        blocked.add(key);
        changed = true;
      }
    }
  }

  const clears = new Set<string>();
  const writes = new Map<string, number>();
  const nextKeys: string[] = [];
  for (const key of sourceKeys) {
    const [r, c] = parseKey(key);
    const idx = at(r, c);
    if (blocked.has(key)) {
      nextKeys.push(key);
      continue;
    }
    const dest = destOf(key);
    if (!dest.inside) {
      if (idx >= 0) clears.add(key);
      continue;
    }
    if (idx >= 0) {
      if (dest.key !== key) clears.add(key);
      writes.set(dest.key, idx);
    }
    if (!isCellsSelection(sel)) nextKeys.push(dest.key);
    else nextKeys.push(dest.key);
  }

  for (const key of clears) changes.set(key, -1);
  for (const [key, idx] of writes) changes.set(key, idx);

  const uniqueKeys = [...new Set(nextKeys)];
  if (uniqueKeys.length === 0) return empty;

  if (isCellsSelection(sel)) {
    return {
      changes,
      selectedKeys: uniqueKeys,
      selection: { ...sel, cells: uniqueKeys },
    };
  }

  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  for (const key of uniqueKeys) {
    const [r, c] = parseKey(key);
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  }
  return {
    changes,
    selectedKeys: uniqueKeys,
    selection: { row1: minR, col1: minC, row2: maxR, col2: maxC },
  };
}

function rgbOfHex(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return [0, 0, 0];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Euclidean distance in RGB space (0 = identical). */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = rgbOfHex(a);
  const [r2, g2, b2] = rgbOfHex(b);
  return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
}

const ciede2000 = differenceCiede2000();

/** Perceptual CIEDE2000 ΔE distance (0 = identical; modern replacement for CIE76). */
export function perceptualColorDistance(a: string, b: string): number {
  const distance = ciede2000(a, b);
  return Number.isFinite(distance) ? distance : 0;
}

/**
 * The base color id plus any palette colors perceptually close to it (CIEDE2000 ΔE ≤ threshold).
 * `threshold` is clamped to 0–100; 0 selects only the exact base color.
 */
export function similarColorIds(palette: PaletteColor[], baseId: string, threshold = SIMILAR_COLOR_THRESHOLD): string[] {
  const base = palette.find((c) => c.id === baseId);
  if (!base) return [];
  const limit = Math.max(SIMILAR_COLOR_MIN, Math.min(SIMILAR_COLOR_MAX, threshold));
  const ids = [base.id];
  if (limit <= 0) return ids;
  for (const c of palette) {
    if (c.id !== base.id && perceptualColorDistance(base.hex, c.hex) <= limit) ids.push(c.id);
  }
  return ids;
}

/** All cells whose palette color is one of `colorIds`. */
export function cellsOfColorIds(doc: ChartRecord, colorIds: string[]): string[] {
  const wanted = new Set(colorIds);
  const idxSet = new Set<number>();
  doc.palette.forEach((c, i) => {
    if (wanted.has(c.id)) idxSet.add(i);
  });
  const out: string[] = [];
  for (let r = 0; r < doc.height; r++) {
    for (let c = 0; c < doc.width; c++) {
      const v = doc.cells[r]?.[c] ?? -1;
      if (v >= 0 && idxSet.has(v)) out.push(keyOf(r + 1, c + 1));
    }
  }
  return out;
}

/**
 * Plan an A↔B swap restricted to the cells in `sel`.
 * `cells` is the active layer's palette-index grid. Returns selected 1-based cell keys
 * mapped to the palette index they should receive; cells of other colors are ignored.
 */
export function planSelectionColorSwap(
  cells: number[][],
  sel: Selection,
  aIdx: number,
  bIdx: number,
): Map<string, number> {
  const changes = new Map<string, number>();
  if (aIdx === bIdx || aIdx < 0 || bIdx < 0) return changes;
  const keys: string[] = isCellsSelection(sel)
    ? sel.cells
    : (() => {
        const bounds = selectionBounds(sel);
        if (!bounds) return [];
        const out: string[] = [];
        for (let r = bounds.row1; r <= bounds.row2; r++) {
          for (let c = bounds.col1; c <= bounds.col2; c++) out.push(keyOf(r, c));
        }
        return out;
      })();
  for (const key of keys) {
    const [r, c] = parseKey(key);
    const idx = cells[r - 1]?.[c - 1] ?? -1;
    if (idx === aIdx) changes.set(key, bIdx);
    else if (idx === bIdx) changes.set(key, aIdx);
  }
  return changes;
}

/** 4-connected region of the same palette color around (row, col). */
export function findConnectedCells(doc: ChartRecord, row: number, col: number): { cells: string[]; colorId: string } | null {
  const idx = doc.cells[row - 1]?.[col - 1] ?? -1;
  if (idx < 0 || idx >= doc.palette.length) return null;
  const color = doc.palette[idx]!;
  const seen = new Set<string>();
  const stack: Array<[number, number]> = [[row, col]];
  while (stack.length) {
    const [r, c] = stack.pop()!;
    if (r < 1 || r > doc.height || c < 1 || c > doc.width) continue;
    const k = keyOf(r, c);
    if (seen.has(k)) continue;
    if (doc.cells[r - 1]![c - 1] !== idx) continue;
    seen.add(k);
    stack.push([r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]);
  }
  return { cells: [...seen], colorId: color.id };
}

/** Find every exact occurrence of the pattern inside `rect` (colors + empty cells must match). */
export function findPatternMatches(
  doc: ChartRecord,
  rect: { row1: number; col1: number; row2: number; col2: number },
): { matches: number; cells: string[]; rects: Array<{ row1: number; col1: number; row2: number; col2: number }> } {
  const r1 = Math.min(rect.row1, rect.row2);
  const r2 = Math.max(rect.row1, rect.row2);
  const c1 = Math.min(rect.col1, rect.col2);
  const c2 = Math.max(rect.col1, rect.col2);
  const ph = r2 - r1 + 1;
  const pw = c2 - c1 + 1;
  const pattern: number[][] = [];
  let filled = 0;
  for (let r = r1; r <= r2; r++) {
    const row: number[] = [];
    for (let c = c1; c <= c2; c++) {
      const v = doc.cells[r - 1]?.[c - 1] ?? -1;
      row.push(v);
      if (v >= 0) filled++;
    }
    pattern.push(row);
  }
  if (filled === 0) return { matches: 0, cells: [], rects: [] };

  const rects: Array<{ row1: number; col1: number; row2: number; col2: number }> = [];
  const cellSet = new Set<string>();
  for (let r0 = 1; r0 + ph - 1 <= doc.height; r0++) {
    for (let c0 = 1; c0 + pw - 1 <= doc.width; c0++) {
      let ok = true;
      for (let i = 0; i < ph && ok; i++) {
        for (let j = 0; j < pw; j++) {
          if ((doc.cells[r0 - 1 + i]?.[c0 - 1 + j] ?? -1) !== pattern[i]![j]) {
            ok = false;
            break;
          }
        }
      }
      if (!ok) continue;
      rects.push({ row1: r0, col1: c0, row2: r0 + ph - 1, col2: c0 + pw - 1 });
      for (let i = 0; i < ph; i++) {
        for (let j = 0; j < pw; j++) {
          if (pattern[i]![j]! >= 0) cellSet.add(keyOf(r0 + i, c0 + j));
        }
      }
    }
  }
  return { matches: rects.length, cells: [...cellSet], rects };
}

export type CellsTransform = 'mirror-h' | 'mirror-v' | 'rotate-cw' | 'rotate-ccw' | 'move';

/**
 * Map each selected cell key through a pixel-mask transform (keeps the from → to pairing).
 * Mirror / rotate happen inside the mask’s bounding box; `to` is null when the result leaves the grid.
 */
export function mapCellKeys(
  keys: string[],
  action: CellsTransform,
  docWidth: number,
  docHeight: number,
  dRow = 0,
  dCol = 0,
): Array<{ from: string; to: string | null }> {
  if (keys.length === 0) return [];
  const pts = keys.map(parseKey);
  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  for (const [r, c] of pts) {
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
    if (c < minC) minC = c;
    if (c > maxC) maxC = c;
  }
  const pairs: Array<{ from: string; to: string | null }> = [];
  for (let i = 0; i < pts.length; i++) {
    const [r, c] = pts[i]!;
    let nr = r;
    let nc = c;
    switch (action) {
      case 'mirror-h':
        nc = minC + maxC - c;
        break;
      case 'mirror-v':
        nr = minR + maxR - r;
        break;
      case 'rotate-cw':
        nr = minR + (c - minC);
        nc = minC + (maxR - r);
        break;
      case 'rotate-ccw':
        nr = minR + (maxC - c);
        nc = minC + (r - minR);
        break;
      case 'move':
        nr = r + dRow;
        nc = c + dCol;
        break;
    }
    const inside = nr >= 1 && nr <= docHeight && nc >= 1 && nc <= docWidth;
    pairs.push({ from: keys[i]!, to: inside ? keyOf(nr, nc) : null });
  }
  return pairs;
}

/**
 * Where to place a duplicate of a rectangular section.
 * Prefers a non-overlapping copy directly below, right, above or left of the original
 * (so duplicating a multi-row band creates a full separate copy, not an overlapping shift).
 * Falls back to a small 1-cell offset only when no adjacent space fits.
 */
export function findDuplicateOffset(
  sel: RectSelection,
  docWidth: number,
  docHeight: number,
): { dRow: number; dCol: number; adjacent: boolean; direction: 'below' | 'right' | 'above' | 'left' | 'overlap' } | null {
  const r1 = Math.min(sel.row1, sel.row2);
  const r2 = Math.max(sel.row1, sel.row2);
  const c1 = Math.min(sel.col1, sel.col2);
  const c2 = Math.max(sel.col1, sel.col2);
  const h = r2 - r1 + 1;
  const w = c2 - c1 + 1;
  if (r2 + h <= docHeight) return { dRow: h, dCol: 0, adjacent: true, direction: 'below' };
  if (c2 + w <= docWidth) return { dRow: 0, dCol: w, adjacent: true, direction: 'right' };
  if (r1 - h >= 1) return { dRow: -h, dCol: 0, adjacent: true, direction: 'above' };
  if (c1 - w >= 1) return { dRow: 0, dCol: -w, adjacent: true, direction: 'left' };
  // No room for a separate copy — small overlapping offset so it can be dragged away.
  if (r2 + 1 <= docHeight && c2 + 1 <= docWidth) return { dRow: 1, dCol: 1, adjacent: false, direction: 'overlap' };
  if (r2 + 1 <= docHeight) return { dRow: 1, dCol: 0, adjacent: false, direction: 'overlap' };
  if (c2 + 1 <= docWidth) return { dRow: 0, dCol: 1, adjacent: false, direction: 'overlap' };
  if (r1 - 1 >= 1) return { dRow: -1, dCol: 0, adjacent: false, direction: 'overlap' };
  if (c1 - 1 >= 1) return { dRow: 0, dCol: -1, adjacent: false, direction: 'overlap' };
  return null;
}

/** Transform a set of cell keys as a pixel mask (result keys only, clipped to the grid). */
export function transformCellsKeys(
  keys: string[],
  action: CellsTransform,
  docWidth: number,
  docHeight: number,
  dRow = 0,
  dCol = 0,
): string[] {
  const out = new Set<string>();
  for (const p of mapCellKeys(keys, action, docWidth, docHeight, dRow, dCol)) {
    if (p.to) out.add(p.to);
  }
  return [...out];
}
