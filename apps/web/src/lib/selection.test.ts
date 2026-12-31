import { describe, expect, test } from 'bun:test';
import { createChartDoc, applyOps, type ChartRecord } from '@stitchgrid/core';
import {
  cellsOfColorIds,
  clampMoveOffset,
  colorDistance,
  findConnectedCells,
  findDuplicateOffset,
  findPatternMatches,
  insertLineOps,
  mapCellKeys,
  perceptualColorDistance,
  planNonOverwritingMove,
  planSelectionColorSwap,
  removeLineOps,
  scaleSelectionRect,
  shiftSelectionForInsert,
  similarColorIds,
  subtractCellKeys,
  transformCellsKeys,
  unionCellKeys,
} from './selection.ts';

function doc(rows: string[]): ChartRecord {
  const base = createChartDoc({
    id: 't',
    title: 'T',
    craft: 'pixel',
    width: rows[0]!.length,
    height: rows.length,
    palette: [
      { id: 'red', name: 'Red', hex: '#e53935' },
      { id: 'pink', name: 'Pink', hex: '#ec407a' },
      { id: 'blue', name: 'Blue', hex: '#1e88e5' },
      { id: 'green', name: 'Green', hex: '#43a047' },
    ],
  });
  const map: Record<string, string> = { R: 'red', K: 'pink', B: 'blue', G: 'green' };
  const cells: Array<[number, number, string]> = [];
  rows.forEach((line, r) =>
    [...line].forEach((ch, c) => {
      if (map[ch]) cells.push([r + 1, c + 1, map[ch]!]);
    }),
  );
  const applied = applyOps(base, [{ type: 'set', cells }]);
  return { ...applied, createdAt: '', updatedAt: '' };
}

describe('duplicate offset', () => {
  test('multi-row full-width band duplicates as a full block below (not a 1-row overlap)', () => {
    // 10 rows x 6 cols, select rows 2..4 across the full width
    const off = findDuplicateOffset({ row1: 2, col1: 1, row2: 4, col2: 6 }, 6, 10);
    expect(off).toEqual({ dRow: 3, dCol: 0, adjacent: true, direction: 'below' });
    // copy region = rows 5..7 — no overlap with rows 2..4
    expect(4 + off!.dRow).toBe(7);
  });

  test('3x3 section duplicates below, right, above or left depending on space', () => {
    expect(findDuplicateOffset({ row1: 2, col1: 2, row2: 4, col2: 4 }, 10, 10)).toEqual({ dRow: 3, dCol: 0, adjacent: true, direction: 'below' });
    expect(findDuplicateOffset({ row1: 6, col1: 2, row2: 8, col2: 4 }, 10, 10)).toEqual({ dRow: 0, dCol: 3, adjacent: true, direction: 'right' });
    expect(findDuplicateOffset({ row1: 6, col1: 7, row2: 8, col2: 9 }, 10, 10)).toEqual({ dRow: -3, dCol: 0, adjacent: true, direction: 'above' });
    // 7 rows tall at the bottom-right: only the left side has room
    expect(findDuplicateOffset({ row1: 2, col1: 8, row2: 8, col2: 9 }, 10, 10)).toEqual({ dRow: 0, dCol: -2, adjacent: true, direction: 'left' });
  });

  test('falls back to an overlapping offset when nothing fits, and returns null when full', () => {
    const overlap = findDuplicateOffset({ row1: 2, col1: 2, row2: 7, col2: 7 }, 10, 10);
    expect(overlap).toEqual({ dRow: 1, dCol: 1, adjacent: false, direction: 'overlap' });
    expect(findDuplicateOffset({ row1: 1, col1: 1, row2: 10, col2: 10 }, 10, 10)).toBeNull();
  });
});

describe('color & pattern helpers', () => {
  test('similar colors use perceptual distance and a tunable threshold', () => {
    const d = doc(['......']);
    // RGB distance stays available; similarity uses CIEDE2000 ΔE instead.
    expect(colorDistance('#e53935', '#ec407a')).toBeLessThan(80);
    expect(perceptualColorDistance('#e53935', '#ec407a')).toBeGreaterThan(15);
    expect(perceptualColorDistance('#e53935', '#ec407a')).toBeLessThan(20);
    expect(perceptualColorDistance('#e53935', '#1e88e5')).toBeGreaterThan(40);
    expect(similarColorIds(d.palette, 'red')).toEqual(['red', 'pink']);
    expect(similarColorIds(d.palette, 'red', 15)).toEqual(['red']);
    expect(similarColorIds(d.palette, 'red', 0)).toEqual(['red']);
    expect(similarColorIds(d.palette, 'blue')).toEqual(['blue']);
    expect(cellsOfColorIds(d, ['blue'])).toEqual([]);
  });

  test('pixel-set union and subtraction preserve keys and deduplicate', () => {
    expect(unionCellKeys(['1,1', '1,2'], ['1,2', '2,1'])).toEqual(['1,1', '1,2', '2,1']);
    expect(subtractCellKeys(['1,1', '1,2', '2,1'], ['1,2', '9,9'])).toEqual(['1,1', '2,1']);
    expect(subtractCellKeys(['1,1'], ['1,1'])).toEqual([]);
  });

  test('selection color swap only swaps matching colors inside the selection', () => {
    // R=0 K=1 B=2 G=3; swap red(0) ↔ blue(2)
    const grid = [
      [0, 2, 0, 2],
      [2, 1, 0, 3],
      [0, 2, 3, 0],
    ];
    // Rect selection rows 1..2, cols 1..3: swaps inside, leaves (1,4), (3,*) untouched.
    const rect = planSelectionColorSwap(grid, { row1: 1, col1: 1, row2: 2, col2: 3 }, 0, 2);
    expect([...rect.entries()].sort()).toEqual([
      ['1,1', 2],
      ['1,2', 0],
      ['1,3', 2],
      ['2,1', 0],
      ['2,3', 2],
    ]);
    // Handles reversed bounds as well.
    expect([...planSelectionColorSwap(grid, { row1: 2, col1: 3, row2: 1, col2: 1 }, 0, 2).entries()].sort()).toEqual(
      [...rect.entries()].sort(),
    );
    // Pixel-set selection: only selected keys, ignoring unrelated colors and out-of-bounds keys.
    const cells = planSelectionColorSwap(
      grid,
      { kind: 'cells', cells: ['2,2', '2,1', '2,4', '9,9'], mode: 'combined' },
      0,
      2,
    );
    expect([...cells.entries()]).toEqual([['2,1', 0]]);
    // No matching cells or same color → empty plan.
    expect(planSelectionColorSwap(grid, { kind: 'cells', cells: ['1,3'], mode: 'color' }, 2, 3).size).toBe(0);
    expect(planSelectionColorSwap(grid, { row1: 1, col1: 1, row2: 1, col2: 1 }, 0, 0).size).toBe(0);
  });

  test('connected region only includes the contiguous blob', () => {
    const d = doc(['BBBB..', '.BB...', '....BB', '......']);
    const res = findConnectedCells(d, 1, 1)!;
    expect(res.colorId).toBe('blue');
    expect(res.cells.sort()).toEqual(['1,1', '1,2', '1,3', '1,4', '2,2', '2,3']);
  });

  test('pattern matches finds every exact copy (including empty cells)', () => {
    const d = doc([
      'RB....',
      'BR....',
      '......',
      '..RB..',
      '..BR..',
      'RB....',
      'BR....',
    ]);
    const res = findPatternMatches(d, { row1: 1, col1: 1, row2: 2, col2: 2 });
    expect(res.matches).toBe(3);
    expect(res.cells).toHaveLength(12);
    // partial breaks are not matches
    const d2 = doc(['RB..', 'B...', 'RB..', 'BR..']);
    expect(findPatternMatches(d2, { row1: 1, col1: 1, row2: 2, col2: 2 }).matches).toBe(1);
  });

  test('pixel-mask transforms map keys inside bounds and clip at edges', () => {
    // L-shape: (1,1),(1,2),(2,1)
    const keys = ['1,1', '1,2', '2,1'];
    expect(transformCellsKeys(keys, 'mirror-h', 6, 6).sort()).toEqual(['1,1', '1,2', '2,2']);
    expect(transformCellsKeys(keys, 'mirror-v', 6, 6).sort()).toEqual(['1,1', '2,1', '2,2']);
    expect(transformCellsKeys(keys, 'rotate-cw', 6, 6).sort()).toEqual(['1,1', '1,2', '2,2']);
    const moved = mapCellKeys(keys, 'move', 4, 4, 0, 1);
    expect(moved).toEqual([
      { from: '1,1', to: '1,2' },
      { from: '1,2', to: '1,3' },
      { from: '2,1', to: '2,2' },
    ]);
    // move off the grid → to: null
    expect(mapCellKeys(['1,4'], 'move', 4, 4, 0, 1)).toEqual([{ from: '1,4', to: null }]);
  });
});

describe('non-overwriting selection moves', () => {
  test('moves selected cells into empty space and preserves existing colors', () => {
    // row: R . B . — move R right by 1 into empty cell
    let plan = planNonOverwritingMove([[0, -1, 2, -1]], 4, 1, { kind: 'cells', cells: ['1,1'], mode: 'color' }, 0, 1);
    expect([...plan.changes.entries()].sort()).toEqual([
      ['1,1', -1],
      ['1,2', 0],
    ]);
    expect(plan.selection).toMatchObject({ kind: 'cells', cells: ['1,2'] });

    // Moving onto the existing B is blocked: R stays put, B is untouched and erased nowhere.
    plan = planNonOverwritingMove([[0, -1, 2, -1]], 4, 1, { kind: 'cells', cells: ['1,1'], mode: 'color' }, 0, 2);
    expect(plan.changes.size).toBe(0);
    expect(plan.selection).toMatchObject({ kind: 'cells', cells: ['1,1'] });
  });

  test('rect move does not overwrite a neighboring existing stitch', () => {
    // R R B . — select cols 1..2 and move right by 1; B blocks the shift.
    const plan = planNonOverwritingMove([[0, 0, 2, -1]], 4, 1, { row1: 1, col1: 1, row2: 1, col2: 2 }, 0, 1);
    expect(plan.changes.size).toBe(0);
    expect(plan.selectedKeys.sort()).toEqual(['1,1', '1,2']);
  });

  test('copy mode duplicates selected cells and leaves the originals in place', () => {
    const plan = planNonOverwritingMove(
      [[0, -1, 2, -1]],
      4,
      1,
      { kind: 'cells', cells: ['1,1'], mode: 'color' },
      0,
      1,
      true,
    );
    expect([...plan.changes.entries()]).toEqual([['1,2', 0]]);
    expect(plan.selection).toMatchObject({ kind: 'cells', cells: ['1,2'] });
  });
});

describe('clamp move offset', () => {
  test('scaleSelectionRect doubles and halves around the selection origin (ceil for odd sides)', () => {
    const sel = { row1: 2, col1: 3, row2: 3, col2: 5 }; // 2 rows × 3 cols
    expect(scaleSelectionRect(sel, 2)).toEqual({ row1: 2, col1: 3, row2: 5, col2: 8 });
    expect(scaleSelectionRect(sel, 0.5)).toEqual({ row1: 2, col1: 3, row2: 2, col2: 4 });
    expect(scaleSelectionRect({ row1: 1, col1: 1, row2: 4, col2: 4 }, 0.5)).toEqual({ row1: 1, col1: 1, row2: 2, col2: 2 });
  });

  test('keeps a rectangular selection inside the grid edges', () => {
    const rect = { row1: 2, col1: 2, row2: 3, col2: 4 };
    expect(clampMoveOffset(rect, 5, 5, -9, 0)).toEqual({ dRow: -1, dCol: 0 });
    expect(clampMoveOffset(rect, 5, 5, 9, 9)).toEqual({ dRow: 2, dCol: 1 });
    expect(clampMoveOffset(rect, 5, 5, 1, -1)).toEqual({ dRow: 1, dCol: -1 });
  });

  test('uses the bounding box of a pixel-set selection', () => {
    const cells = { kind: 'cells' as const, cells: ['1,1', '2,4'], mode: 'color' as const };
    expect(clampMoveOffset(cells, 4, 4, -1, 0)).toEqual({ dRow: 0, dCol: 0 });
    expect(clampMoveOffset(cells, 4, 4, 1, 1)).toEqual({ dRow: 1, dCol: 0 });
    expect(clampMoveOffset(cells, 4, 4, 5, 5)).toEqual({ dRow: 2, dCol: 0 });
  });
});

describe('insert row / column', () => {
  test('inserts a blank row above the chosen line and shifts existing cells down', () => {
    const base = doc(['RB', 'GR']);
    const inserted = applyOps(base, insertLineOps('row', base.width, base.height, 1));
    expect(inserted.height).toBe(3);
    // New blank line at internal row 1; old row 1 becomes row 2, old row 2 becomes row 3.
    expect(inserted.cells[0]).toEqual([-1, -1]);
    expect(inserted.cells[1]).toEqual(base.cells[0]);
    expect(inserted.cells[2]).toEqual(base.cells[1]);

    const atBottom = applyOps(base, insertLineOps('row', base.width, base.height, 2));
    expect(atBottom.cells[0]).toEqual(base.cells[0]);
    expect(atBottom.cells[1]).toEqual([-1, -1]);
    expect(atBottom.cells[2]).toEqual(base.cells[1]);
  });

  test('inserts as many blank lines as requested and shifts the selection by that count', () => {
    const base = doc(['RB', 'GR']);
    const rows = applyOps(base, insertLineOps('row', base.width, base.height, 2, 2));
    expect(rows.height).toBe(4);
    expect(rows.cells.slice(0, 1)).toEqual([base.cells[0]]);
    expect(rows.cells.slice(1, 3)).toEqual([
      [-1, -1],
      [-1, -1],
    ]);
    expect(rows.cells[3]).toEqual(base.cells[1]);

    const cols = applyOps(base, insertLineOps('col', base.width, base.height, 1, 3));
    expect(cols.width).toBe(5);
    expect(cols.cells[0]).toEqual([-1, -1, -1, 0, 2]);
    expect(cols.cells[1]).toEqual([-1, -1, -1, 3, 0]);

    expect(shiftSelectionForInsert({ row1: 2, col1: 1, row2: 4, col2: 2 }, 'row', 3)).toMatchObject({
      row1: 5,
      row2: 7,
      col1: 1,
      col2: 2,
    });
    expect(shiftSelectionForInsert({ kind: 'cells', mode: 'color', cells: ['1,2'] }, 'col', 2)).toMatchObject({
      cells: ['1,4'],
    });
  });

  test('inserts a blank column left of the chosen line and shifts cells right', () => {
    const base = doc(['RB', 'GR']);
    const inserted = applyOps(base, insertLineOps('col', base.width, base.height, 2));
    expect(inserted.width).toBe(3);
    expect(inserted.cells[0]).toEqual([0, -1, 2]);
    expect(inserted.cells[1]).toEqual([3, -1, 0]);

    expect(shiftSelectionForInsert({ row1: 1, col1: 2, row2: 2, col2: 2 }, 'col')).toMatchObject({ row1: 1, col1: 3, row2: 2, col2: 3 });
    expect(shiftSelectionForInsert({ kind: 'cells', mode: 'color', cells: ['1,2', '2,2'] }, 'row')).toMatchObject({ cells: ['2,2', '3,2'] });
  });
});

describe('remove row / column', () => {
  test('removes a middle row, shifts lower rows up and shrinks the height', () => {
    const base = doc(['RB', 'GR', 'BB']);
    const removed = applyOps(base, removeLineOps('row', base.width, base.height, 2));
    expect(removed.width).toBe(2);
    expect(removed.height).toBe(2);
    expect(removed.cells).toEqual([base.cells[0], base.cells[2]]);
  });

  test('removes top, bottom and multiple rows', () => {
    const base = doc(['RB', 'GR', 'BB', 'RG']);
    const top = applyOps(base, removeLineOps('row', base.width, base.height, 1));
    expect(top.height).toBe(3);
    expect(top.cells).toEqual(base.cells.slice(1));

    const bottom = applyOps(base, removeLineOps('row', base.width, base.height, 4));
    expect(bottom.height).toBe(3);
    expect(bottom.cells).toEqual(base.cells.slice(0, 3));

    const middleTwo = applyOps(base, removeLineOps('row', base.width, base.height, 2, 3));
    expect(middleTwo.height).toBe(2);
    expect(middleTwo.cells).toEqual([base.cells[0], base.cells[3]]);
  });

  test('removes columns and shrinks the width', () => {
    const base = doc(['RBG', 'GRB']);
    const middle = applyOps(base, removeLineOps('col', base.width, base.height, 2));
    expect(middle.width).toBe(2);
    expect(middle.height).toBe(2);
    expect(middle.cells).toEqual([
      [0, 3],
      [3, 2],
    ]);

    const firstTwo = applyOps(base, removeLineOps('col', base.width, base.height, 1, 2));
    expect(firstTwo.width).toBe(1);
    expect(firstTwo.cells).toEqual([[3], [2]]);

    const last = applyOps(base, removeLineOps('col', base.width, base.height, 3));
    expect(last.width).toBe(2);
    expect(last.cells).toEqual([
      [0, 2],
      [3, 0],
    ]);
  });

  test('insertLineOps appends at the end when at is past the last line', () => {
    const base = doc(['RB', 'GR']);
    // at = col2 + 1 for a selection ending on the last column, and explicit past-the-end inserts.
    const cols = applyOps(base, insertLineOps('col', base.width, base.height, base.width + 1, 2));
    expect(cols.width).toBe(4);
    expect(cols.cells).toEqual([
      [0, 2, -1, -1],
      [3, 0, -1, -1],
    ]);

    const rows = applyOps(base, insertLineOps('row', base.width, base.height, base.height + 1, 2));
    expect(rows.height).toBe(4);
    expect(rows.cells).toEqual([base.cells[0], base.cells[1], [-1, -1], [-1, -1]]);
  });

  test('keeps a new line blank round-trip with insertLineOps', () => {
    const base = doc(['RB', 'GR']);
    const inserted = applyOps(base, insertLineOps('row', base.width, base.height, 2));
    const removed = applyOps(inserted, removeLineOps('row', inserted.width, inserted.height, 2));
    expect(removed.width).toBe(base.width);
    expect(removed.height).toBe(base.height);
    expect(removed.cells).toEqual(base.cells);
  });
});
