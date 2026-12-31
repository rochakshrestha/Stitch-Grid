import { LIMITS, ChartError, type ChartDoc, type ChartLayer } from './types.ts';
import { generateLayerId, resolveChartLayers, type ChartOp } from './chart.ts';

/**
 * Symmetries allowed when matching a repeated copy against the motif.
 * Non-square motifs can only use the four orientation-preserving-size transforms
 * (identity, mirror-h, mirror-v, rotate-180); square motifs also allow 90°/270° rotations.
 */
export type RepeatTransform =
  | 'identity'
  | 'mirror-h'
  | 'mirror-v'
  | 'rotate-180'
  | 'rotate-90'
  | 'rotate-270'
  | 'mirror-rotate-90'
  | 'mirror-rotate-270';

export const REPEAT_TRANSFORM_LABELS: Record<RepeatTransform, string> = {
  identity: 'original',
  'mirror-h': 'mirrored left↔right',
  'mirror-v': 'mirrored top↔bottom',
  'rotate-180': 'rotated 180°',
  'rotate-90': 'rotated 90° clockwise',
  'rotate-270': 'rotated 90° counter-clockwise',
  'mirror-rotate-90': 'mirrored & rotated 90°',
  'mirror-rotate-270': 'mirrored & rotated 90° the other way',
};

const BASE_TRANSFORMS: RepeatTransform[] = ['identity', 'mirror-h', 'mirror-v', 'rotate-180'];
const SQUARE_TRANSFORMS: RepeatTransform[] = [
  'identity',
  'mirror-h',
  'mirror-v',
  'rotate-180',
  'rotate-90',
  'rotate-270',
  'mirror-rotate-90',
  'mirror-rotate-270',
];

export interface RepeatCopy {
  /** 1-based copy number in reading order (top-to-bottom, left-to-right). */
  index: number;
  /** 1-based top-left anchor of the copy's motif slot. */
  row: number;
  col: number;
  /** Visible motif extent (clipped by the grid edge for partial copies). */
  rows: number;
  cols: number;
  /** 1-based inclusive bounds of the visible copy. */
  row1: number;
  col1: number;
  row2: number;
  col2: number;
  transform: RepeatTransform;
  /** True when the chart edge cuts this copy off. */
  clipped: boolean;
  /** Non-empty stitch cells in this copy. */
  stitches: number;
}

export interface RepeatMatch {
  /** Layer the match was found on (set by detectRepeatsInChart). */
  layerId?: string;
  /** 1-based inclusive bounds of all content in the repeat. */
  row1: number;
  col1: number;
  row2: number;
  col2: number;
  motifRows: number;
  motifCols: number;
  gapRows: number;
  gapCols: number;
  repeatRows: number;
  repeatCols: number;
  copies: RepeatCopy[];
  hasTransforms: boolean;
  hasClipped: boolean;
  /** Axes with more than one copy: 'horizontal' (left↔right) and/or 'vertical' (top↔bottom). */
  directions: Array<'horizontal' | 'vertical'>;
  /** Stable hash of the detected pattern; changes whenever the pattern changes. */
  signature: string;
}

export interface RepeatDetectionResult {
  layerId: string;
  layerName: string;
  activeLayerId: string;
  match: RepeatMatch | null;
  splittable: boolean;
  splitReason: string | null;
  layerCount: number;
  maxLayers: number;
}

export interface DetectRepeatsOptions {
  /** Also accept mirrored / rotated copies (default true). */
  allowTransforms?: boolean;
  /** Minimum visible fraction of a clipped copy (default 0.5). */
  minPartialFraction?: number;
  /** Skip candidates whose copy count exceeds this (default 512). */
  maxCopies?: number;
}

export interface RepeatCopyLayer {
  copyIndex: number;
  layerId: string;
  name: string;
  reused: boolean;
}

export type RepeatSplitPlan =
  | { ok: true; ops: ChartOp[]; copyLayers: RepeatCopyLayer[]; layerCount: number }
  | { ok: false; reason: string };

/**
 * Source coordinate of output cell (r, c) after applying `t` to an h×w matrix.
 * Only square matrices support the 90°/270° transforms.
 */
function sourceCoord(
  t: RepeatTransform,
  r: number,
  c: number,
  h: number,
  w: number,
): [number, number] {
  switch (t) {
    case 'identity':
      return [r, c];
    case 'mirror-h':
      return [r, w - 1 - c];
    case 'mirror-v':
      return [h - 1 - r, c];
    case 'rotate-180':
      return [h - 1 - r, w - 1 - c];
    case 'rotate-90':
      return [h - 1 - c, r];
    case 'rotate-270':
      return [c, w - 1 - r];
    case 'mirror-rotate-90':
      return [h - 1 - c, w - 1 - r];
    case 'mirror-rotate-270':
      return [c, r];
  }
}

function transformsFor(mh: number, mw: number, allowTransforms: boolean): RepeatTransform[] {
  if (!allowTransforms) return ['identity'];
  return mh === mw ? SQUARE_TRANSFORMS : BASE_TRANSFORMS;
}

interface CandidateSpec {
  px: number;
  py: number;
}

function sortCandidates(out: CandidateSpec[]): CandidateSpec[] {
  return out.sort((a, b) => a.px * a.py - b.px * b.py || a.px - b.px || a.py - b.py);
}

function enumerateAllCandidates(width: number, height: number): CandidateSpec[] {
  const out: CandidateSpec[] = [];
  // Horizontal-only: repeat across, one row of copies (py = height).
  for (let px = 2; px < width; px++) out.push({ px, py: height });
  // Vertical-only: repeat down, one column of copies (px = width).
  for (let py = 2; py < height; py++) out.push({ px: width, py });
  // Both axes. Skip pitch 1 to avoid splitting identical rows/columns into one-cell layers.
  for (let py = 2; py < height; py++) {
    for (let px = 2; px < width; px++) out.push({ px, py });
  }
  return sortCandidates(out);
}

/** All horizontal pitches that exactly tile every row of the cropped grid. */
function exactHorizontalPeriods(grid: number[][], width: number, height: number): number[] {
  const out: number[] = [];
  for (let px = 2; px < width; px++) {
    let ok = true;
    for (let r = 0; r < height && ok; r++) {
      const row = grid[r]!;
      for (let c = px; c < width; c++) {
        if (row[c] !== row[c - px]) {
          ok = false;
          break;
        }
      }
    }
    if (ok) out.push(px);
  }
  return out;
}

/** All vertical pitches that exactly tile every column of the cropped grid. */
function exactVerticalPeriods(grid: number[][], width: number, height: number): number[] {
  const out: number[] = [];
  for (let py = 2; py < height; py++) {
    let ok = true;
    for (let r = py; r < height && ok; r++) {
      const row = grid[r]!;
      const prev = grid[r - py]!;
      for (let c = 0; c < width; c++) {
        if (row[c] !== prev[c]) {
          ok = false;
          break;
        }
      }
    }
    if (ok) out.push(py);
  }
  return out;
}

function enumerateExactCandidates(grid: number[][], width: number, height: number): CandidateSpec[] {
  const hPeriods = exactHorizontalPeriods(grid, width, height);
  const vPeriods = exactVerticalPeriods(grid, width, height);
  if (hPeriods.length === 0 && vPeriods.length === 0) return [];
  const out: CandidateSpec[] = [];
  for (const px of hPeriods) out.push({ px, py: height });
  for (const py of vPeriods) out.push({ px: width, py });
  for (const py of vPeriods) for (const px of hPeriods) out.push({ px, py });
  return sortCandidates(out);
}

function cellHash(cells: number[][], width: number, height: number): string {
  // FNV-1a over all cells of the active layer.
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h ^= n & 0xff;
    h = Math.imul(h, 0x01000193);
    h ^= (n >> 8) & 0xff;
    h = Math.imul(h, 0x01000193);
  };
  mix(width);
  mix(height);
  for (let r = 0; r < height; r++) {
    const row = cells[r];
    for (let c = 0; c < width; c++) mix(row?.[c] ?? -1);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function geometrySignature(match: Omit<RepeatMatch, 'signature'>, cellsHash: string): string {
  const transforms = match.copies.map((c) => c.transform).join(',');
  const key = `${match.layerId ?? ''}:${cellsHash}:${match.row1},${match.col1},${match.row2},${match.col2}:` +
    `${match.motifRows}x${match.motifCols}:${match.gapRows},${match.gapCols}:` +
    `${match.repeatRows}x${match.repeatCols}:${transforms}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Find the smallest repeating motif in a cells matrix (active layer).
 *
 * Coordinates in the returned match/copies are 1-based. The motif is found from the
 * top-left of the non-empty content bounds; copies may be mirrored or rotated (square
 * motifs for 90°/270°) and a copy clipped by the right/bottom edge is accepted when at
 * least `minPartialFraction` of the motif is visible.
 */
export function detectRepeatsInCells(
  cells: number[][],
  width: number,
  height: number,
  opts: DetectRepeatsOptions = {},
): RepeatMatch | null {
  const allowTransforms = opts.allowTransforms !== false;
  const minPartialFraction = Math.min(1, Math.max(0.01, opts.minPartialFraction ?? 0.5));
  const maxCopies = Math.max(2, opts.maxCopies ?? 512);

  // Content bounding box.
  let top = -1;
  let left = width;
  let right = -1;
  let bottom = -1;
  const distinct = new Set<number>();
  for (let r = 0; r < height; r++) {
    const row = cells[r];
    if (!row) continue;
    for (let c = 0; c < width; c++) {
      const v = row[c] ?? -1;
      if (v < 0) continue;
      distinct.add(v);
      if (top < 0) top = r;
      if (r > bottom) bottom = r;
      if (c < left) left = c;
      if (c > right) right = c;
    }
  }
  if (top < 0 || right < 0) return null;
  const H = bottom - top + 1;
  const W = right - left + 1;
  if (W < 2 && H < 2) return null;

  // A solid single-color rectangle has no internal pattern to split.
  if (distinct.size < 2) {
    let hasHole = false;
    for (let r = 0; r < H && !hasHole; r++) {
      for (let c = 0; c < W; c++) {
        if ((cells[top + r]?.[left + c] ?? -1) < 0) {
          hasHole = true;
          break;
        }
      }
    }
    if (!hasHole) return null;
  }

  // Crop to content bounds (relative 0-based grid).
  const grid: number[][] = [];
  for (let r = 0; r < H; r++) {
    const src = cells[top + r];
    const row = new Array<number>(W);
    for (let c = 0; c < W; c++) row[c] = src?.[left + c] ?? -1;
    grid.push(row);
  }

  // For each row, the right-most non-empty column at or before c (lets us find the
  // tight first-slot motif bounds in O(slotH) instead of O(slotH * slotW)).
  const lastColAtOrBefore: Int16Array[] = [];
  for (let r = 0; r < H; r++) {
    const arr = new Int16Array(W);
    let last = -1;
    const row = grid[r]!;
    for (let c = 0; c < W; c++) {
      if (row[c]! >= 0) last = c;
      arr[c] = last;
    }
    lastColAtOrBefore.push(arr);
  }

  const tryCandidate = (spec: CandidateSpec, allowTransformsPass: boolean): RepeatMatch | null => {
    const { px, py } = spec;
    const slotH = Math.min(py, H);
    const slotW = Math.min(px, W);
    // Trim trailing empty rows/cols of the first slot to recover the tight motif bounds.
    let mh = 0;
    let mw = 0;
    for (let r = 0; r < slotH; r++) {
      const lc = lastColAtOrBefore[r]![slotW - 1]!;
      if (lc >= 0) {
        mh = r + 1;
        if (lc + 1 > mw) mw = lc + 1;
      }
    }
    if (mh === 0 || mw === 0) return null;
    // Template content must fill its tight bounds (no intentional empty leading row/col).
    const transforms = transformsFor(mh, mw, allowTransformsPass);
    const cols = Math.ceil(W / px);
    const rows = Math.ceil(H / py);
    const total = cols * rows;
    if (total < 2 || total > maxCopies) return null;

    const copies: RepeatCopy[] = [];
    let hasTransforms = false;
    let hasClipped = false;
    let copyNo = 0;

    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const sr = i * py;
        const sc = j * px;
        const visH = Math.min(mh, H - sr);
        const visW = Math.min(mw, W - sc);
        if (visH <= 0 || visW <= 0) return null;
        const clipped = visH < mh || visW < mw;
        if (clipped) {
          const fraction = (visH * visW) / (mh * mw);
          if (fraction < minPartialFraction) return null;
        }
        // The first slot is the motif itself; no need to re-compare it.
        if (i === 0 && j === 0) {
          if (mh === 0 || mw === 0) return null;
          copyNo++;
          copies.push({
            index: copyNo,
            row: top + 1,
            col: left + 1,
            rows: mh,
            cols: mw,
            row1: top + 1,
            col1: left + 1,
            row2: top + mh,
            col2: left + mw,
            transform: 'identity',
            clipped: false,
            stitches: 0,
          });
          continue;
        }

        let matched: RepeatTransform | null = null;
        for (const t of transforms) {
          let ok = true;
          for (let r = 0; r < visH && ok; r++) {
            const grow = grid[sr + r]!;
            for (let c = 0; c < visW; c++) {
              const [tr, tc] = sourceCoord(t, r, c, mh, mw);
              if (grow[sc + c] !== grid[tr]![tc]) {
                ok = false;
                break;
              }
            }
          }
          if (ok) {
            matched = t;
            break;
          }
        }
        if (!matched) return null;

        // Everything inside the visible slot outside the motif must be empty (gap cells too).
        const visSlotH = Math.min(py, H - sr);
        const visSlotW = Math.min(px, W - sc);
        for (let r = 0; r < visSlotH; r++) {
          const grow = grid[sr + r]!;
          for (let c = 0; c < visSlotW; c++) {
            let expected = -1;
            if (r < visH && c < visW) {
              const [tr, tc] = sourceCoord(matched, r, c, mh, mw);
              expected = grid[tr]![tc]!;
            }
            if (grow[sc + c] !== expected) return null;
          }
        }

        // Count non-empty cells in this visible copy.
        let stitches = 0;
        for (let r = 0; r < visH; r++) {
          const grow = grid[sr + r]!;
          for (let c = 0; c < visW; c++) if (grow[sc + c]! >= 0) stitches++;
        }
        if (stitches === 0) return null;

        copyNo++;
        if (matched !== 'identity') hasTransforms = true;
        if (clipped) hasClipped = true;
        copies.push({
          index: copyNo,
          row: top + sr + 1,
          col: left + sc + 1,
          rows: visH,
          cols: visW,
          row1: top + sr + 1,
          col1: left + sc + 1,
          row2: top + sr + visH,
          col2: left + sc + visW,
          transform: matched,
          clipped,
          stitches,
        });
      }
    }
    if (copies.length < 2) return null;
    let firstStitches = 0;
    for (let r = 0; r < mh; r++) {
      const grow = grid[r]!;
      for (let c = 0; c < mw; c++) if (grow[c]! >= 0) firstStitches++;
    }
    copies[0]!.stitches = firstStitches;

    const directions: Array<'horizontal' | 'vertical'> = [];
    if (cols > 1) directions.push('horizontal');
    if (rows > 1) directions.push('vertical');

    const match: Omit<RepeatMatch, 'signature'> = {
      row1: top + 1,
      col1: left + 1,
      row2: bottom + 1,
      col2: right + 1,
      motifRows: mh,
      motifCols: mw,
      gapRows: rows > 1 ? py - mh : 0,
      gapCols: cols > 1 ? px - mw : 0,
      repeatRows: rows,
      repeatCols: cols,
      copies,
      hasTransforms,
      hasClipped,
      directions,
    };
    return { ...match, signature: geometrySignature(match, cellHash(cells, width, height)) };
  };

  // Prefer exact (identity) tiling first, then allow mirrored/rotated copies.
  for (const spec of enumerateExactCandidates(grid, W, H)) {
    const found = tryCandidate(spec, false);
    if (found) return found;
  }
  if (!allowTransforms) return null;
  for (const spec of enumerateAllCandidates(W, H)) {
    const found = tryCandidate(spec, true);
    if (found && found.hasTransforms) return found;
  }
  return null;
}

function resolveTargetLayer(
  doc: Pick<ChartDoc, 'cells' | 'layers' | 'activeLayerId'>,
  layerId?: string,
): { layers: ChartLayer[]; activeLayerId: string; layer: ChartLayer } {
  const resolved = resolveChartLayers(doc);
  const id = layerId && layerId.trim() ? layerId.trim() : resolved.activeLayerId;
  const layer = resolved.layers.find((l) => l.id === id);
  if (!layer) {
    throw new ChartError(
      `Unknown layer "${id}". Available layers: ${resolved.layers.map((l) => `${l.id} ("${l.name}")`).join(', ')}.`,
    );
  }
  return { layers: resolved.layers, activeLayerId: resolved.activeLayerId, layer };
}

function splitBlocker(
  layers: ChartLayer[],
  layer: ChartLayer,
  copies: number,
): string | null {
  if (layer.locked) return `Layer "${layer.name}" is locked. Unlock it before splitting the repeat.`;
  if (!layer.visible) return `Layer "${layer.name}" is hidden. Show it before splitting the repeat.`;
  const needed = layers.length + copies - 1;
  if (needed > LIMITS.maxLayers) {
    return (
      `Splitting ${copies} copies needs ${needed} layers, but a chart can have at most ${LIMITS.maxLayers} ` +
      `layers (${layers.length} currently).`
    );
  }
  return null;
}

/** Detect repeats on a chart's active layer (or an explicit layerId). */
export function detectRepeatsInChart(
  doc: ChartDoc,
  opts: DetectRepeatsOptions & { layerId?: string } = {},
): RepeatDetectionResult {
  const { layers, activeLayerId, layer } = resolveTargetLayer(doc, opts.layerId);
  const raw = detectRepeatsInCells(layer.cells, doc.width, doc.height, opts);
  let match: RepeatMatch | null = null;
  if (raw) {
    match = {
      ...raw,
      layerId: layer.id,
      signature: geometrySignature({ ...raw, layerId: layer.id }, raw.signature),
    };
  }
  const reason = match ? splitBlocker(layers, layer, match.copies.length) : null;
  return {
    layerId: layer.id,
    layerName: layer.name,
    activeLayerId,
    match,
    splittable: Boolean(match) && reason === null,
    splitReason: reason,
    layerCount: layers.length,
    maxLayers: LIMITS.maxLayers,
  };
}

function shortTransformLabel(t: RepeatTransform): string {
  switch (t) {
    case 'identity':
      return '';
    case 'mirror-h':
      return 'mirrored H';
    case 'mirror-v':
      return 'mirrored V';
    case 'rotate-180':
      return 'rotated 180°';
    case 'rotate-90':
      return 'rotated 90°';
    case 'rotate-270':
      return 'rotated 270°';
    case 'mirror-rotate-90':
      return 'mirrored + rotated 90°';
    case 'mirror-rotate-270':
      return 'mirrored + rotated 270°';
  }
}

export function repeatCopyLayerName(copy: Pick<RepeatCopy, 'index' | 'transform'>): string {
  const label = shortTransformLabel(copy.transform);
  return label ? `Copy ${copy.index} (${label})` : `Copy ${copy.index}`;
}

/**
 * Plan the atomic ops that split a detected repeat into one layer per copy.
 * The layer holding the repeat is reused for Copy 1, so N copies add N−1 layers.
 */
export function planRepeatSplit(doc: ChartDoc, match: RepeatMatch, opts: { layerId?: string } = {}): RepeatSplitPlan {
  if (match.copies.length < 2) return { ok: false, reason: 'Need at least two copies to split into separate layers.' };
  let resolved: ReturnType<typeof resolveTargetLayer>;
  try {
    resolved = resolveTargetLayer(doc, opts.layerId ?? match.layerId);
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
  const { layers, layer } = resolved;
  const blocker = splitBlocker(layers, layer, match.copies.length);
  if (blocker) return { ok: false, reason: blocker };

  const ops: ChartOp[] = [];
  const copyLayers: RepeatCopyLayer[] = [];
  const usedIds = new Set(layers.map((l) => l.id));

  const cellsForCopy = (copy: RepeatCopy): Array<[number, number, string]> => {
    const out: Array<[number, number, string]> = [];
    for (let r = copy.row1; r <= copy.row2; r++) {
      const row = layer.cells[r - 1];
      if (!row) continue;
      for (let c = copy.col1; c <= copy.col2; c++) {
        const idx = row[c - 1] ?? -1;
        if (idx < 0 || idx >= doc.palette.length) continue;
        const colorId = doc.palette[idx]?.id;
        if (colorId) out.push([r, c, colorId]);
      }
    }
    return out;
  };

  const first = match.copies[0]!;
  const firstName = repeatCopyLayerName(first);
  if (layer.name !== firstName) ops.push({ type: 'layerRename', id: layer.id, name: firstName });
  ops.push({
    type: 'clear',
    row1: match.row1,
    col1: match.col1,
    row2: match.row2,
    col2: match.col2,
    layerId: layer.id,
  });
  const firstCells = cellsForCopy(first);
  if (firstCells.length > 0) ops.push({ type: 'set', layerId: layer.id, cells: firstCells });
  copyLayers.push({ copyIndex: first.index, layerId: layer.id, name: firstName, reused: true });

  for (let i = 1; i < match.copies.length; i++) {
    const copy = match.copies[i]!;
    const id = generateLayerId(usedIds);
    usedIds.add(id);
    const name = repeatCopyLayerName(copy);
    ops.push({ type: 'layerAdd', id, name });
    const cells = cellsForCopy(copy);
    if (cells.length > 0) ops.push({ type: 'set', layerId: id, cells });
    copyLayers.push({ copyIndex: copy.index, layerId: id, name, reused: false });
  }
  ops.push({ type: 'layerActivate', id: layer.id });

  return { ok: true, ops, copyLayers, layerCount: layers.length + match.copies.length - 1 };
}
