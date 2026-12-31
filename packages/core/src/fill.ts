/** 4-way or 8-way connected flood fill. */
export type FloodFillConnectivity = 4 | 8;

/** `connected` stops at non-matching cells; `all` selects every matching cell in the grid/clip. */
export type FloodFillMode = 'connected' | 'all';

export interface FloodFillOptions<T> {
  connectivity?: FloodFillConnectivity;
  mode?: FloodFillMode;
  /** Optional mask; cells where this returns false are barriers and are never filled. */
  within?: (row: number, col: number) => boolean;
  /** Value matcher; defaults to equality with the start cell value. */
  matches?: (value: T) => boolean;
}

const NEIGHBORS_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const NEIGHBORS_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/**
 * Compute the cells matching a flood-fill region (0-based row/col tuples), without mutating the grid.
 * Shared by the core `fill` op, editor hover previews, and the garment quick-edit / demo playgrounds.
 */
export function computeFillCells<T>(
  cells: ReadonlyArray<ReadonlyArray<T>>,
  startRow: number,
  startCol: number,
  options: FloodFillOptions<T> = {},
): Array<[number, number]> {
  const height = cells.length;
  const width = cells[0]?.length ?? 0;
  if (height === 0 || width === 0) return [];
  if (startRow < 0 || startRow >= height || startCol < 0 || startCol >= width) return [];

  const connectivity = options.connectivity ?? 4;
  if (connectivity !== 4 && connectivity !== 8) {
    throw new Error(`Invalid flood-fill connectivity "${connectivity}"; expected 4 or 8.`);
  }
  const mode = options.mode ?? 'connected';
  if (mode !== 'connected' && mode !== 'all') {
    throw new Error(`Invalid flood-fill mode "${mode}"; expected "connected" or "all".`);
  }

  const within = options.within;
  const startValue = cells[startRow]![startCol] as T;
  const matches = options.matches ?? ((value: T) => value === startValue);
  if (within && !within(startRow, startCol)) return [];
  if (!matches(startValue)) return [];

  if (mode === 'all') {
    const out: Array<[number, number]> = [];
    for (let r = 0; r < height; r++) {
      const row = cells[r];
      if (!row) continue;
      for (let c = 0; c < width; c++) {
        if (within && !within(r, c)) continue;
        if (matches(row[c] as T)) out.push([r, c]);
      }
    }
    return out;
  }

  const neighbors = connectivity === 8 ? NEIGHBORS_8 : NEIGHBORS_4;
  const seen = new Uint8Array(width * height);
  const stack: Array<[number, number]> = [[startRow, startCol]];
  const out: Array<[number, number]> = [];
  while (stack.length > 0) {
    const [r, c] = stack.pop()!;
    if (r < 0 || r >= height || c < 0 || c >= width) continue;
    const k = r * width + c;
    if (seen[k]) continue;
    if (within && !within(r, c)) continue;
    if (!matches(cells[r]![c] as T)) continue;
    seen[k] = 1;
    out.push([r, c]);
    for (const [dr, dc] of neighbors) stack.push([r + dr, c + dc]);
  }
  return out;
}
