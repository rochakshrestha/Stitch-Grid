import type { ChartDoc, MakeDimMode, MakeDirection } from '@stitchgrid/core';

export function maxCursorFor(width: number, height: number, direction: MakeDirection): number {
  if (direction === 'row') return Math.max(1, height);
  if (direction === 'column') return Math.max(1, width);
  return Math.max(1, width + height - 1);
}

/** 1-based line number for a cell, counted from the chosen starting edge/corner. */
export function lineIndexForCell(
  row: number,
  col: number,
  width: number,
  height: number,
  direction: MakeDirection,
  start: 'start' | 'end',
): number {
  if (direction === 'row') return start === 'start' ? row : height - row + 1;
  if (direction === 'column') return start === 'start' ? col : width - col + 1;
  return start === 'start' ? row + col - 1 : height + width - row - col + 1;
}

export function cellOnCursorLine(
  row: number,
  col: number,
  width: number,
  height: number,
  direction: MakeDirection,
  start: 'start' | 'end',
  cursor: number,
): boolean {
  return lineIndexForCell(row, col, width, height, direction, start) === cursor;
}

/** Whether a cell should be dimmed by the chosen make-mode dim strategy. */
export function shouldDimCell(
  row: number,
  col: number,
  width: number,
  height: number,
  direction: MakeDirection,
  start: 'start' | 'end',
  cursor: number,
  dim: MakeDimMode,
): boolean {
  if (dim === 'none') return false;
  const line = lineIndexForCell(row, col, width, height, direction, start);
  if (dim === 'except-current') return line !== cursor;
  if (dim === 'done') return line < cursor;
  return line > cursor;
}

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function cursorLabel(direction: MakeDirection, cursor: number, start: 'start' | 'end'): string {
  const from = direction === 'row' ? (start === 'start' ? 'top' : 'bottom') : direction === 'column' ? (start === 'start' ? 'left' : 'right') : start === 'start' ? 'top-left' : 'bottom-right';
  const noun = direction === 'row' ? 'Row' : direction === 'column' ? 'Column' : 'Diagonal';
  return `${noun} ${cursor} · from ${from}`;
}

export function markedCount(doc: ChartDoc, done: Iterable<string>): number {
  let count = 0;
  for (const key of done) {
    const m = /^(\d+),(\d+)$/.exec(key);
    if (!m) continue;
    const r = Number(m[1]) - 1;
    const c = Number(m[2]) - 1;
    const v = doc.cells[r]?.[c] ?? -1;
    if (v >= 0) count++;
  }
  return count;
}
