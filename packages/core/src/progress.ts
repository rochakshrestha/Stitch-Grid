import { ChartError } from './types.ts';
import type { ChartProgress, MakeDimMode, MakeDirection } from './types.ts';

const DIRECTIONS: MakeDirection[] = ['row', 'column', 'diagonal'];
const DIM_MODES: MakeDimMode[] = ['done', 'todo', 'except-current', 'none'];

export function defaultProgress(maxCursor = 1): ChartProgress {
  return {
    direction: 'row',
    cursor: 1,
    start: 'start',
    dim: 'except-current',
    brightness: 0.45,
    done: [],
  };
}

/**
 * Validate/normalize personal progress for a chart. `maxCursor` is the largest valid cursor
 * for the active direction (rows, columns or diagonals, depending on chart dimensions).
 */
export function normalizeProgress(input: unknown, maxCursorFor: (direction: MakeDirection) => number): ChartProgress {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ChartError('progress must be an object with direction, cursor and done cells.');
  }
  const raw = input as Record<string, unknown>;
  const direction = (DIRECTIONS as string[]).includes(String(raw.direction)) ? (raw.direction as MakeDirection) : 'row';
  const start = raw.start === 'end' ? 'end' : 'start';
  const dim = (DIM_MODES as string[]).includes(String(raw.dim)) ? (raw.dim as MakeDimMode) : 'except-current';
  const maxCursor = Math.max(1, Math.floor(maxCursorFor(direction)));
  let cursor = Number.isFinite(Number(raw.cursor)) ? Math.floor(Number(raw.cursor)) : 1;
  cursor = Math.max(1, Math.min(maxCursor, cursor));
  let brightness = Number.isFinite(Number(raw.brightness)) ? Number(raw.brightness) : 0.45;
  brightness = Math.max(0.15, Math.min(0.75, brightness));
  const done = new Set<string>();
  if (Array.isArray(raw.done)) {
    for (const entry of raw.done) {
      if (typeof entry !== 'string') continue;
      const m = /^(\d+),(\d+)$/.exec(entry);
      if (m) done.add(`${Number(m[1])},${Number(m[2])}`);
      if (done.size >= 100000) break;
    }
  }
  return { direction, cursor, start, dim, brightness, done: [...done] };
}

/** Largest cursor value for a direction on a width × height chart. */
export function maxCursorForGrid(width: number, height: number, direction: MakeDirection): number {
  if (direction === 'row') return Math.max(1, height);
  if (direction === 'column') return Math.max(1, width);
  return Math.max(1, width + height - 1);
}
