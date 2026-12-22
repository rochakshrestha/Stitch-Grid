import { ChartError, type ChartProgress, type MakeDimMode, type MakeDirection } from './types.ts';

export function defaultProgress(): ChartProgress {
  return {
    direction: 'row',
    cursor: 1,
    start: 'start',
    dim: 'except-current',
    brightness: 0.45,
    done: [],
  };
}

export function maxCursorForGrid(width: number, height: number, direction: MakeDirection): number {
  if (direction === 'column') return Math.max(1, width);
  if (direction === 'diagonal') return Math.max(1, width + height - 1);
  return Math.max(1, height);
}

export function normalizeProgress(
  input: unknown,
  getMaxCursor: (direction: MakeDirection) => number = () => 200,
): ChartProgress {
  if (input === undefined || input === null) return defaultProgress();
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ChartError('Progress state must be an object.');
  }
  const raw = input as Record<string, unknown>;
  const direction: MakeDirection =
    raw.direction === 'column' || raw.direction === 'diagonal' || raw.direction === 'row' ? raw.direction : 'row';
  const start: 'start' | 'end' = raw.start === 'end' ? 'end' : 'start';
  const dim: MakeDimMode =
    raw.dim === 'done' || raw.dim === 'todo' || raw.dim === 'except-current' || raw.dim === 'none'
      ? raw.dim
      : 'except-current';
  const maxCursor = Math.max(1, getMaxCursor(direction));
  const rawCursor = Number(raw.cursor);
  const cursor = Number.isFinite(rawCursor) ? Math.max(1, Math.min(maxCursor, Math.round(rawCursor))) : 1;
  const rawBrightness = Number(raw.brightness);
  const brightness = Number.isFinite(rawBrightness) ? Math.max(0.15, Math.min(0.75, rawBrightness)) : 0.45;
  const done = Array.isArray(raw.done)
    ? Array.from(new Set(raw.done.filter((x): x is string => typeof x === 'string' && /^\d+,\d+$/.test(x)))).slice(0, 40_000)
    : [];
  return { direction, cursor, start, dim, brightness, done };
}
