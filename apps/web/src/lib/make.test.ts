import { describe, expect, test } from 'bun:test';
import { cellOnCursorLine, lineIndexForCell, markedCount, maxCursorFor, shouldDimCell } from './make.ts';

describe('make mode helpers', () => {
  test('max cursor per direction', () => {
    expect(maxCursorFor(8, 6, 'row')).toBe(6);
    expect(maxCursorFor(8, 6, 'column')).toBe(8);
    expect(maxCursorFor(8, 6, 'diagonal')).toBe(13);
  });

  test('row/column lines count from the chosen start edge', () => {
    expect(lineIndexForCell(1, 1, 8, 6, 'row', 'start')).toBe(1);
    expect(lineIndexForCell(1, 1, 8, 6, 'row', 'end')).toBe(6);
    expect(lineIndexForCell(6, 8, 8, 6, 'row', 'end')).toBe(1);
    expect(lineIndexForCell(1, 1, 8, 6, 'column', 'end')).toBe(8);
    expect(cellOnCursorLine(3, 4, 8, 6, 'row', 'start', 3)).toBe(true);
    expect(cellOnCursorLine(2, 4, 8, 6, 'row', 'start', 3)).toBe(false);
  });

  test('diagonals count from top-left or bottom-right', () => {
    // 3x2 grid: diagonals top-left 1..4
    expect(lineIndexForCell(1, 1, 3, 2, 'diagonal', 'start')).toBe(1);
    expect(lineIndexForCell(1, 2, 3, 2, 'diagonal', 'start')).toBe(2);
    expect(lineIndexForCell(2, 3, 3, 2, 'diagonal', 'start')).toBe(4);
    expect(lineIndexForCell(2, 3, 3, 2, 'diagonal', 'end')).toBe(1);
    expect(lineIndexForCell(1, 1, 3, 2, 'diagonal', 'end')).toBe(4);
    expect(cellOnCursorLine(1, 2, 3, 2, 'diagonal', 'start', 2)).toBe(true);
    expect(cellOnCursorLine(2, 1, 3, 2, 'diagonal', 'start', 2)).toBe(true);
  });

  test('dim strategies map lines relative to cursor', () => {
    // row 2 of 4, start from top, cursor row 3
    expect(shouldDimCell(2, 1, 4, 4, 'row', 'start', 3, 'none')).toBe(false);
    expect(shouldDimCell(2, 1, 4, 4, 'row', 'start', 3, 'done')).toBe(true);
    expect(shouldDimCell(3, 1, 4, 4, 'row', 'start', 3, 'done')).toBe(false);
    expect(shouldDimCell(4, 1, 4, 4, 'row', 'start', 3, 'todo')).toBe(true);
    expect(shouldDimCell(3, 1, 4, 4, 'row', 'start', 3, 'except-current')).toBe(false);
    expect(shouldDimCell(2, 1, 4, 4, 'row', 'start', 3, 'except-current')).toBe(true);
  });

  test('markedCount ignores empty / malformed keys', () => {
    const doc = {
      id: 'x',
      title: 'x',
      craft: 'pixel' as const,
      width: 2,
      height: 2,
      palette: [],
      cells: [
        [0, -1],
        [-1, 0],
      ],
      version: 1,
    };
    expect(markedCount(doc, ['1,1', '1,2', '2,2', 'bad', '9,9'])).toBe(2);
  });
});
