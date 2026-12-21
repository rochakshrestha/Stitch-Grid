import type { ChartOp, ChartRecord, PaletteColor } from '@stitchgrid/core';

/** Rectangular marquee selection (rows/cols are 1-based, inclusive). */
export interface RectSelection {
  kind?: 'rect';
  row1: number;
  col1: number;
  row2: number;
  col2: number;
}

export type CellsSelectionMode = 'color' | 'similar' | 'connected' | 'pattern';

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

/** Max RGB distance for two palette colors to count as “similar”. */
export const SIMILAR_COLOR_THRESHOLD = 80;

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

/** The base color id plus any palette colors close to it (within `threshold` RGB distance). */
export function similarColorIds(palette: PaletteColor[], baseId: string, threshold = SIMILAR_COLOR_THRESHOLD): string[] {
  const base = palette.find((c) => c.id === baseId);
  if (!base) return [];
  const ids = [base.id];
  for (const c of palette) {
    if (c.id !== base.id && colorDistance(base.hex, c.hex) <= threshold) ids.push(c.id);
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
