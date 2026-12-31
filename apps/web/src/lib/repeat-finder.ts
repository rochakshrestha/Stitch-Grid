import {
  LIMITS,
  detectRepeatsInChart,
  generateLayerId,
  planRepeatSplit,
  repeatCopyLayerName,
  resolveChartLayers,
  type ChartDoc,
  type ChartLayer,
  type ChartOp,
  type RepeatCopy,
  type RepeatDetectionResult,
  type RepeatMatch,
  type RepeatTransform,
} from '@stitchgrid/core';

export type RepeatCandidateKind = 'exact' | 'brick' | 'half-drop' | 'band' | 'symmetry' | 'scattered' | 'near';

export interface RepeatMismatch {
  row: number;
  col: number;
}

export interface RepeatCandidate {
  id: string;
  kind: RepeatCandidateKind;
  label: string;
  summary: string;
  match: RepeatMatch;
  /** Similarity ratio in [0..1] (1 for exact/brick/half-drop/scattered). */
  similarity: number;
  /** Differing cells (1-based chart coords) for near-exact / imperfect matches. */
  mismatches: RepeatMismatch[];
  /** Non-zero shift per alternating row (brick) or col (half-drop). */
  shiftRows: number;
  shiftCols: number;
  /** Phase alignment offset in columns (used when left edge cuts mid-motif). */
  phaseCol: number;
  /** If background color was ignored during scan, its palette index. */
  backgroundColorIndex: number | null;
  /** True when produced directly by core detectRepeatsInChart (compatible with planRepeatSplit). */
  isCore: boolean;
  /** True if splitting can run right now with the chart's layer budget & lock/visibility state. */
  splittable: boolean;
  splitReason: string | null;
  /** True if splitting keeps a separate background/base layer (needs +1 layer slot). */
  preservesBackgroundLayer: boolean;
  /** True if splitting leaves untouched rows/cells outside the candidate region on the original layer. */
  preservesOutsideCells: boolean;
}

export interface FindRepeatOptions {
  layerId?: string;
  /** Search only inside this 1-based inclusive rectangle when provided. */
  bounds?: { row1: number; col1: number; row2: number; col2: number } | null;
  /** Allow mirrored / rotated copies (default true). */
  allowTransforms?: boolean;
  /** Minimum visible fraction of a clipped edge copy (default 0.5). */
  minPartialFraction?: number;
  /** Mask out a dominant solid background color filling ≥35% of the region. */
  ignoreBackground?: boolean;
  /** Minimum similarity in [0.75..1]. Values < 1 enable near-match typo detection. */
  minSimilarity?: number;
  /** Maximum copies per candidate (default 128 for UI sanity, core uses 512). */
  maxCopies?: number;
}

export interface RepeatLayerSummary {
  id: string;
  name: string;
  locked: boolean;
  visible: boolean;
  hasRepeat: boolean;
  bestKind: RepeatCandidateKind | null;
  copyCount: number;
}

export interface FindRepeatsReport {
  layerId: string;
  layerName: string;
  activeLayerId: string;
  layerCount: number;
  maxLayers: number;
  backgroundColorIndex: number | null;
  backgroundColorName: string | null;
  backgroundColorHex: string | null;
  candidates: RepeatCandidate[];
}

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

function sourceCoord(t: RepeatTransform, r: number, c: number, h: number, w: number): [number, number] {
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

function transformsFor(h: number, w: number, allowTransforms: boolean): RepeatTransform[] {
  if (!allowTransforms) return ['identity'];
  return h === w ? SQUARE_TRANSFORMS : BASE_TRANSFORMS;
}

function fnv1a(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function buildSplitStatus(
  layers: ChartLayer[],
  layer: ChartLayer,
  copyCount: number,
  preservesBackgroundLayer: boolean,
): { splittable: boolean; splitReason: string | null } {
  if (layer.locked) {
    return { splittable: false, splitReason: `Layer "${layer.name}" is locked. Unlock it before splitting.` };
  }
  if (!layer.visible) {
    return { splittable: false, splitReason: `Layer "${layer.name}" is hidden. Show it before splitting.` };
  }
  const extraLayers = preservesBackgroundLayer ? copyCount : copyCount - 1;
  const needed = layers.length + extraLayers;
  if (needed > LIMITS.maxLayers) {
    return {
      splittable: false,
      splitReason: `Splitting ${copyCount} copies needs ${needed} layers, but a chart can have at most ${LIMITS.maxLayers} (${layers.length} currently).`,
    };
  }
  return { splittable: true, splitReason: null };
}

/** Detect a dominant solid color that likely acts as a background fill inside bounds. */
export function detectDominantBackground(
  cells: number[][],
  row1: number,
  col1: number,
  row2: number,
  col2: number,
): number | null {
  const counts = new Map<number, number>();
  let total = 0;
  let edgeTotal = 0;
  const edgeCounts = new Map<number, number>();
  for (let r = row1; r <= row2; r++) {
    const row = cells[r - 1];
    for (let c = col1; c <= col2; c++) {
      const v = row?.[c - 1] ?? -1;
      if (v < 0) continue;
      total++;
      counts.set(v, (counts.get(v) ?? 0) + 1);
      if (r === row1 || r === row2 || c === col1 || c === col2) {
        edgeTotal++;
        edgeCounts.set(v, (edgeCounts.get(v) ?? 0) + 1);
      }
    }
  }
  if (total < 16 || counts.size < 2) return null;
  let bestColor = -1;
  let bestCount = 0;
  for (const [color, count] of counts) {
    if (count > bestCount) {
      bestColor = color;
      bestCount = count;
    }
  }
  if (bestColor < 0) return null;
  const frac = bestCount / total;
  const edgeFrac = edgeTotal > 0 ? (edgeCounts.get(bestColor) ?? 0) / edgeTotal : 0;
  if (frac >= 0.45 || (frac >= 0.32 && edgeFrac >= 0.5)) return bestColor;
  return null;
}

interface CroppedRegion {
  grid: number[][];
  W: number;
  H: number;
  /** 0-based top-left in the full chart cells matrix. */
  top: number;
  left: number;
  right: number;
  bottom: number;
}

function cropRegion(
  cells: number[][],
  width: number,
  height: number,
  bounds: { row1: number; col1: number; row2: number; col2: number },
  bgIndex: number | null,
): CroppedRegion | null {
  const r1 = Math.max(1, Math.min(height, bounds.row1));
  const c1 = Math.max(1, Math.min(width, bounds.col1));
  const r2 = Math.max(r1, Math.min(height, bounds.row2));
  const c2 = Math.max(c1, Math.min(width, bounds.col2));

  let top = -1;
  let left = c2;
  let right = -1;
  let bottom = -1;
  const distinct = new Set<number>();

  for (let r = r1 - 1; r < r2; r++) {
    const row = cells[r];
    if (!row) continue;
    for (let c = c1 - 1; c < c2; c++) {
      const raw = row[c] ?? -1;
      const v = raw === bgIndex ? -1 : raw;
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

  if (distinct.size < 2) {
    let hasHole = false;
    for (let r = 0; r < H && !hasHole; r++) {
      for (let c = 0; c < W; c++) {
        const raw = cells[top + r]?.[left + c] ?? -1;
        if ((raw === bgIndex ? -1 : raw) < 0) {
          hasHole = true;
          break;
        }
      }
    }
    if (!hasHole) return null;
  }

  const grid: number[][] = [];
  for (let r = 0; r < H; r++) {
    const src = cells[top + r];
    const row = new Array<number>(W);
    for (let c = 0; c < W; c++) {
      const raw = src?.[left + c] ?? -1;
      row[c] = raw === bgIndex ? -1 : raw;
    }
    grid.push(row);
  }
  return { grid, W, H, top, left, right, bottom };
}

function exactHorizontalPeriods(grid: number[][], W: number, H: number): number[] {
  const out: number[] = [];
  for (let px = 2; px < W; px++) {
    let ok = true;
    for (let r = 0; r < H && ok; r++) {
      const row = grid[r]!;
      for (let c = px; c < W; c++) {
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

function exactVerticalPeriods(grid: number[][], W: number, H: number): number[] {
  const out: number[] = [];
  for (let py = 2; py < H; py++) {
    let ok = true;
    for (let r = py; r < H && ok; r++) {
      const row = grid[r]!;
      const prev = grid[r - py]!;
      for (let c = 0; c < W; c++) {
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

function evaluateGridCandidate(
  region: CroppedRegion,
  layerId: string,
  px: number,
  py: number,
  allowTransforms: boolean,
  minPartialFraction: number,
  maxCopies: number,
): RepeatMatch | null {
  const { grid, W, H, top, left, right, bottom } = region;
  const slotH = Math.min(py, H);
  const slotW = Math.min(px, W);
  let mh = 0;
  let mw = 0;
  for (let r = 0; r < slotH; r++) {
    const row = grid[r]!;
    for (let c = slotW - 1; c >= 0; c--) {
      if (row[c]! >= 0) {
        mh = r + 1;
        if (c + 1 > mw) mw = c + 1;
        break;
      }
    }
  }
  if (mh === 0 || mw === 0) return null;
  const cols = Math.ceil(W / px);
  const rows = Math.ceil(H / py);
  const total = cols * rows;
  if (total < 2 || total > maxCopies) return null;
  const transforms = transformsFor(mh, mw, allowTransforms);

  const copies: RepeatCopy[] = [];
  let hasTransforms = false;
  let hasClipped = false;
  let idx = 0;

  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const sr = i * py;
      const sc = j * px;
      const visH = Math.min(mh, H - sr);
      const visW = Math.min(mw, W - sc);
      if (visH <= 0 || visW <= 0) return null;
      const clipped = visH < mh || visW < mw;
      if (clipped && (visH * visW) / (mh * mw) < minPartialFraction) return null;

      let matched: RepeatTransform | null = i === 0 && j === 0 ? 'identity' : null;
      if (!matched) {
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
      }
      if (!matched) return null;

      // Ensure gap cells in this slot are empty.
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

      let stitches = 0;
      for (let r = 0; r < visH; r++) {
        const grow = grid[sr + r]!;
        for (let c = 0; c < visW; c++) if (grow[sc + c]! >= 0) stitches++;
      }
      if (stitches === 0) return null;

      idx++;
      if (matched !== 'identity') hasTransforms = true;
      if (clipped) hasClipped = true;
      copies.push({
        index: idx,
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

  const directions: Array<'horizontal' | 'vertical'> = [];
  if (cols > 1) directions.push('horizontal');
  if (rows > 1) directions.push('vertical');

  const sig = fnv1a(`${layerId}:grid:${top},${left},${bottom},${right}:${mh}x${mw}:${px}x${py}:${copies.map((c) => c.transform).join(',')}`);
  return {
    layerId,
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
    signature: sig,
  };
}

/** Detect staggered brick (alternating row horizontal shift) and half-drop (alternating col vertical shift) repeats. */
function findStaggeredCandidates(
  region: CroppedRegion,
  layerId: string,
  minPartialFraction: number,
  maxCopies: number,
): Array<{ match: RepeatMatch; kind: 'brick' | 'half-drop'; shiftRows: number; shiftCols: number }> {
  const { grid, W, H, top, left, right, bottom } = region;
  const out: Array<{ match: RepeatMatch; kind: 'brick' | 'half-drop'; shiftRows: number; shiftCols: number }> = [];

  // Brick repeats: alternating rows shifted right by sx = floor(px / 2)
  const brickMaxPx = Math.min(Math.floor(W / 1.5), 40);
  const brickMaxPy = Math.min(Math.floor(H / 2), 40);
  let brickFound = 0;
  for (let py = 2; py <= brickMaxPy && brickFound < 2; py++) {
    // Check that even rows match row 0..py-1 with some horizontal period px
    for (let px = 4; px <= brickMaxPx && brickFound < 2; px++) {
      // Quick reject: odd row band must NOT already match without shift (that's a regular grid)
      let sameUnshifted = true;
      for (let r = 0; r < Math.min(py, H - py) && sameUnshifted; r++) {
        for (let c = 0; c < Math.min(px, W); c++) {
          if (grid[py + r]![c] !== grid[r]![c]) {
            sameUnshifted = false;
            break;
          }
        }
      }
      if (sameUnshifted) continue;

      const sx = Math.floor(px / 2);
      // Verify shifted slots against tight motif in slot (0,0)
      let mh = 0;
      let mw = 0;
      for (let r = 0; r < py; r++) {
        for (let c = px - 1; c >= 0; c--) {
          if (grid[r]![c]! >= 0) {
            mh = r + 1;
            if (c + 1 > mw) mw = c + 1;
            break;
          }
        }
      }
      if (mh < 2 || mw < 2) continue;

      // Test brick shift sx across every row and column slot
      const rows = Math.ceil(H / py);
      if (rows < 2) continue;
      let ok = true;
      const copies: RepeatCopy[] = [];
      let hasClipped = false;
      let idx = 0;

      for (let i = 0; i < rows && ok; i++) {
        const sr = i * py;
        const shift = i % 2 === 1 ? sx : 0;
        const startCol = shift === 0 ? 0 : shift - px;
        for (let sc = startCol; sc < W && ok; sc += px) {
          const visCol1 = Math.max(0, sc);
          const visCol2 = Math.min(W, sc + mw);
          const visRow2 = Math.min(H, sr + mh);
          if (visCol2 <= visCol1 || visRow2 <= sr) continue;

          // Check slot cells (motif + trailing gap)
          const slotColEnd = Math.min(W, sc + px);
          const slotRowEnd = Math.min(H, sr + py);
          let stitches = 0;
          for (let r = sr; r < slotRowEnd && ok; r++) {
            const mr = r - sr;
            const grow = grid[r]!;
            for (let c = Math.max(0, sc); c < slotColEnd; c++) {
              const mc = c - sc;
              const expected = mr < mh && mc < mw ? grid[mr]![mc]! : -1;
              if (grow[c] !== expected) {
                ok = false;
                break;
              }
              if (grow[c]! >= 0) stitches++;
            }
          }
          if (!ok || stitches === 0) continue;

          const visW = visCol2 - visCol1;
          const visH = visRow2 - sr;
          const clipped = visW < mw || visH < mh;
          if (clipped && (visW * visH) / (mw * mh) < minPartialFraction) {
            ok = false;
            break;
          }
          if (clipped) hasClipped = true;
          idx++;
          copies.push({
            index: idx,
            row: top + sr + 1,
            col: left + visCol1 + 1,
            rows: visH,
            cols: visW,
            row1: top + sr + 1,
            col1: left + visCol1 + 1,
            row2: top + visRow2,
            col2: left + visCol2,
            transform: 'identity',
            clipped,
            stitches,
          });
        }
      }

      if (ok && copies.length >= 3 && copies.length <= maxCopies) {
        const match: RepeatMatch = {
          layerId,
          row1: top + 1,
          col1: left + 1,
          row2: bottom + 1,
          col2: right + 1,
          motifRows: mh,
          motifCols: mw,
          gapRows: py - mh,
          gapCols: px - mw,
          repeatRows: rows,
          repeatCols: Math.ceil(W / px),
          copies,
          hasTransforms: false,
          hasClipped,
          directions: ['horizontal', 'vertical'],
          signature: fnv1a(`${layerId}:brick:${top},${left},${mh}x${mw}:${px}x${py}:${sx}`),
        };
        out.push({ match, kind: 'brick', shiftRows: 0, shiftCols: sx });
        brickFound++;
      }
    }
  }

  // Half-drop repeats: alternating columns shifted down by sy = floor(py / 2)
  const hdMaxPx = Math.min(Math.floor(W / 2), 40);
  const hdMaxPy = Math.min(Math.floor(H / 1.5), 40);
  let hdFound = 0;
  for (let px = 2; px <= hdMaxPx && hdFound < 2; px++) {
    for (let py = 4; py <= hdMaxPy && hdFound < 2; py++) {
      let sameUnshifted = true;
      for (let r = 0; r < Math.min(py, H) && sameUnshifted; r++) {
        for (let c = 0; c < Math.min(px, W - px); c++) {
          if (grid[r]![px + c] !== grid[r]![c]) {
            sameUnshifted = false;
            break;
          }
        }
      }
      if (sameUnshifted) continue;

      const sy = Math.floor(py / 2);
      let mh = 0;
      let mw = 0;
      for (let r = 0; r < py; r++) {
        for (let c = px - 1; c >= 0; c--) {
          if (grid[r]![c]! >= 0) {
            mh = r + 1;
            if (c + 1 > mw) mw = c + 1;
            break;
          }
        }
      }
      if (mh < 2 || mw < 2) continue;

      const cols = Math.ceil(W / px);
      if (cols < 2) continue;
      let ok = true;
      const copies: RepeatCopy[] = [];
      let hasClipped = false;
      let idx = 0;

      for (let j = 0; j < cols && ok; j++) {
        const sc = j * px;
        const shift = j % 2 === 1 ? sy : 0;
        const startRow = shift === 0 ? 0 : shift - py;
        for (let sr = startRow; sr < H && ok; sr += py) {
          const visRow1 = Math.max(0, sr);
          const visRow2 = Math.min(H, sr + mh);
          const visCol2 = Math.min(W, sc + mw);
          if (visRow2 <= visRow1 || visCol2 <= sc) continue;

          const slotRowEnd = Math.min(H, sr + py);
          const slotColEnd = Math.min(W, sc + px);
          let stitches = 0;
          for (let r = Math.max(0, sr); r < slotRowEnd && ok; r++) {
            const mr = r - sr;
            const grow = grid[r]!;
            for (let c = sc; c < slotColEnd; c++) {
              const mc = c - sc;
              const expected = mr < mh && mc < mw ? grid[mr]![mc]! : -1;
              if (grow[c] !== expected) {
                ok = false;
                break;
              }
              if (grow[c]! >= 0) stitches++;
            }
          }
          if (!ok || stitches === 0) continue;

          const visW = visCol2 - sc;
          const visH = visRow2 - visRow1;
          const clipped = visW < mw || visH < mh;
          if (clipped && (visW * visH) / (mw * mh) < minPartialFraction) {
            ok = false;
            break;
          }
          if (clipped) hasClipped = true;
          idx++;
          copies.push({
            index: idx,
            row: top + visRow1 + 1,
            col: left + sc + 1,
            rows: visH,
            cols: visW,
            row1: top + visRow1 + 1,
            col1: left + sc + 1,
            row2: top + visRow2,
            col2: left + visCol2,
            transform: 'identity',
            clipped,
            stitches,
          });
        }
      }

      if (ok && copies.length >= 3 && copies.length <= maxCopies) {
        // Sort reading order
        copies.sort((a, b) => a.row1 - b.row1 || a.col1 - b.col1);
        copies.forEach((c, i) => {
          c.index = i + 1;
        });
        const match: RepeatMatch = {
          layerId,
          row1: top + 1,
          col1: left + 1,
          row2: bottom + 1,
          col2: right + 1,
          motifRows: mh,
          motifCols: mw,
          gapRows: py - mh,
          gapCols: px - mw,
          repeatRows: Math.ceil(H / py),
          repeatCols: cols,
          copies,
          hasTransforms: false,
          hasClipped,
          directions: ['horizontal', 'vertical'],
          signature: fnv1a(`${layerId}:half-drop:${top},${left},${mh}x${mw}:${px}x${py}:${sy}`),
        };
        out.push({ match, kind: 'half-drop', shiftRows: sy, shiftCols: 0 });
        hdFound++;
      }
    }
  }

  return out;
}

/** Find free-placed identical (or mirrored/rotated) connected components anywhere in the region. */
function findScatteredCandidates(
  region: CroppedRegion,
  layerId: string,
  allowTransforms: boolean,
  maxCopies: number,
): RepeatMatch[] {
  const { grid, W, H, top, left } = region;
  const visited = new Uint8Array(W * H);

  interface Component {
    r1: number;
    c1: number;
    r2: number;
    c2: number;
    h: number;
    w: number;
    stitches: number;
    pixels: Array<[number, number, number]>; // relative r, c, colorIdx
  }

  const comps: Component[] = [];
  const stack: number[] = [];
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const idx = r * W + c;
      if (visited[idx] || grid[r]![c]! < 0) continue;
      visited[idx] = 1;
      stack.push(idx);
      let r1 = r;
      let c1 = c;
      let r2 = r;
      let c2 = c;
      const absPixels: Array<[number, number, number]> = [];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        const cr = Math.floor(cur / W);
        const cc = cur % W;
        const val = grid[cr]![cc]!;
        absPixels.push([cr, cc, val]);
        if (cr < r1) r1 = cr;
        if (cr > r2) r2 = cr;
        if (cc < c1) c1 = cc;
        if (cc > c2) c2 = cc;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = cr + dr;
            const nc = cc + dc;
            if (nr < 0 || nr >= H || nc < 0 || nc >= W) continue;
            const nIdx = nr * W + nc;
            if (!visited[nIdx] && grid[nr]![nc]! >= 0) {
              visited[nIdx] = 1;
              stack.push(nIdx);
            }
          }
        }
      }
      if (absPixels.length < 2) continue;
      const h = r2 - r1 + 1;
      const w = c2 - c1 + 1;
      const pixels: Array<[number, number, number]> = absPixels.map(([pr, pc, v]) => [pr - r1, pc - c1, v]);
      comps.push({ r1, c1, r2, c2, h, w, stitches: pixels.length, pixels });
      if (comps.length >= 160) break;
    }
    if (comps.length >= 160) break;
  }

  if (comps.length < 2) return [];

  const toMatrix = (comp: Component): number[][] => {
    const m = Array.from({ length: comp.h }, () => new Array<number>(comp.w).fill(-1));
    for (const [r, c, v] of comp.pixels) m[r]![c] = v;
    return m;
  };

  const buckets = new Map<string, Component[]>();
  for (const comp of comps) {
    const minD = Math.min(comp.h, comp.w);
    const maxD = Math.max(comp.h, comp.w);
    const key = `${minD}x${maxD}:${comp.stitches}`;
    const list = buckets.get(key);
    if (list) list.push(comp);
    else buckets.set(key, [comp]);
  }

  const bestGroups: Array<{ score: number; match: RepeatMatch }> = [];

  for (const group of buckets.values()) {
    if (group.length < 2) continue;
    const used = new Set<number>();
    for (let i = 0; i < group.length; i++) {
      if (used.has(i)) continue;
      const ref = group[i]!;
      const refMat = toMatrix(ref);
      const transforms = transformsFor(ref.h, ref.w, allowTransforms);
      const matched: Array<{ comp: Component; transform: RepeatTransform }> = [{ comp: ref, transform: 'identity' }];
      used.add(i);

      for (let j = i + 1; j < group.length; j++) {
        if (used.has(j)) continue;
        const cand = group[j]!;
        if (cand.h !== ref.h || cand.w !== ref.w) continue;
        const candMat = toMatrix(cand);
        let hit: RepeatTransform | null = null;
        for (const t of transforms) {
          let ok = true;
          for (let r = 0; r < ref.h && ok; r++) {
            for (let c = 0; c < ref.w; c++) {
              const [tr, tc] = sourceCoord(t, r, c, ref.h, ref.w);
              if (candMat[r]![c] !== refMat[tr]![tc]) {
                ok = false;
                break;
              }
            }
          }
          if (ok) {
            hit = t;
            break;
          }
        }
        if (hit) {
          matched.push({ comp: cand, transform: hit });
          used.add(j);
        }
      }

      if (matched.length >= 2 && matched.length <= maxCopies) {
        matched.sort((a, b) => a.comp.r1 - b.comp.r1 || a.comp.c1 - b.comp.c1);
        const copies: RepeatCopy[] = matched.map((m, idx) => ({
          index: idx + 1,
          row: top + m.comp.r1 + 1,
          col: left + m.comp.c1 + 1,
          rows: m.comp.h,
          cols: m.comp.w,
          row1: top + m.comp.r1 + 1,
          col1: left + m.comp.c1 + 1,
          row2: top + m.comp.r2 + 1,
          col2: left + m.comp.c2 + 1,
          transform: m.transform,
          clipped: false,
          stitches: m.comp.stitches,
        }));
        let rMin = copies[0]!.row1;
        let cMin = copies[0]!.col1;
        let rMax = copies[0]!.row2;
        let cMax = copies[0]!.col2;
        for (const c of copies) {
          if (c.row1 < rMin) rMin = c.row1;
          if (c.col1 < cMin) cMin = c.col1;
          if (c.row2 > rMax) rMax = c.row2;
          if (c.col2 > cMax) cMax = c.col2;
        }
        const match: RepeatMatch = {
          layerId,
          row1: rMin,
          col1: cMin,
          row2: rMax,
          col2: cMax,
          motifRows: ref.h,
          motifCols: ref.w,
          gapRows: 0,
          gapCols: 0,
          repeatRows: 1,
          repeatCols: copies.length,
          copies,
          hasTransforms: matched.some((m) => m.transform !== 'identity'),
          hasClipped: false,
          directions: ['horizontal'],
          signature: fnv1a(`${layerId}:scattered:${copies.map((c) => `${c.row1},${c.col1},${c.transform}`).join(';')}`),
        };
        bestGroups.push({ score: matched.length * ref.stitches, match });
      }
    }
  }

  bestGroups.sort((a, b) => b.score - a.score);
  return bestGroups.slice(0, 2).map((g) => g.match);
}

/** Find near-exact grid repeats (typo / 1-stitch mistake finder). */
function findNearGridCandidates(
  region: CroppedRegion,
  layerId: string,
  allowTransforms: boolean,
  minPartialFraction: number,
  minSimilarity: number,
  maxCopies: number,
): Array<{ match: RepeatMatch; similarity: number; mismatches: RepeatMismatch[] }> {
  const { grid, W, H, top, left, right, bottom } = region;

  // Score horizontal/vertical pitches using a relaxed pre-filter so gap cells or small motifs aren't skipped before full-slot scoring.
  const prefilterSim = Math.max(0.55, minSimilarity - 0.15);
  const hScores: Array<{ px: number; sim: number }> = [];
  for (let px = 2; px < W; px++) {
    let total = 0;
    let same = 0;
    for (let r = 0; r < H; r++) {
      const row = grid[r]!;
      for (let c = px; c < W; c++) {
        total++;
        if (row[c] === row[c - px]) same++;
      }
    }
    const sim = total > 0 ? same / total : 0;
    if (sim >= prefilterSim) hScores.push({ px, sim });
  }
  hScores.sort((a, b) => b.sim - a.sim || a.px - b.px);

  const vScores: Array<{ py: number; sim: number }> = [];
  for (let py = 2; py < H; py++) {
    let total = 0;
    let same = 0;
    for (let r = py; r < H; r++) {
      const row = grid[r]!;
      const prev = grid[r - py]!;
      for (let c = 0; c < W; c++) {
        total++;
        if (row[c] === prev[c]) same++;
      }
    }
    const sim = total > 0 ? same / total : 0;
    if (sim >= prefilterSim) vScores.push({ py, sim });
  }
  vScores.sort((a, b) => b.sim - a.sim || a.py - b.py);

  const specs: Array<{ px: number; py: number }> = [];
  for (const h of hScores.slice(0, 4)) specs.push({ px: h.px, py: H });
  for (const v of vScores.slice(0, 4)) specs.push({ px: W, py: v.py });
  for (const h of hScores.slice(0, 3)) {
    for (const v of vScores.slice(0, 3)) specs.push({ px: h.px, py: v.py });
  }

  const out: Array<{ match: RepeatMatch; similarity: number; mismatches: RepeatMismatch[] }> = [];
  for (const { px, py } of specs) {
    const slotH = Math.min(py, H);
    const slotW = Math.min(px, W);
    let mh = 0;
    let mw = 0;
    for (let r = 0; r < slotH; r++) {
      for (let c = slotW - 1; c >= 0; c--) {
        if (grid[r]![c]! >= 0) {
          mh = r + 1;
          if (c + 1 > mw) mw = c + 1;
          break;
        }
      }
    }
    if (mh === 0 || mw === 0) continue;
    const cols = Math.ceil(W / px);
    const rows = Math.ceil(H / py);
    if (cols * rows < 2 || cols * rows > maxCopies) continue;
    const transforms = transformsFor(mh, mw, allowTransforms);

    const copies: RepeatCopy[] = [];
    const mismatches: RepeatMismatch[] = [];
    let compared = 0;
    let totalDiff = 0;
    let hasTransforms = false;
    let hasClipped = false;
    let valid = true;
    let idx = 0;

    for (let i = 0; i < rows && valid; i++) {
      for (let j = 0; j < cols && valid; j++) {
        const sr = i * py;
        const sc = j * px;
        const visH = Math.min(mh, H - sr);
        const visW = Math.min(mw, W - sc);
        const clipped = visH < mh || visW < mw;
        if (clipped && (visH * visW) / (mh * mw) < minPartialFraction) {
          valid = false;
          break;
        }

        const visSlotH = Math.min(py, H - sr);
        const visSlotW = Math.min(px, W - sc);

        let bestT: RepeatTransform = 'identity';
        let bestDiffs: RepeatMismatch[] = [];
        let bestDiffCount = Number.POSITIVE_INFINITY;

        if (i === 0 && j === 0) {
          bestDiffCount = 0;
        } else {
          for (const t of transforms) {
            let diffCount = 0;
            const diffs: RepeatMismatch[] = [];
            for (let r = 0; r < visSlotH; r++) {
              const grow = grid[sr + r]!;
              for (let c = 0; c < visSlotW; c++) {
                let expected = -1;
                if (r < visH && c < visW) {
                  const [tr, tc] = sourceCoord(t, r, c, mh, mw);
                  expected = grid[tr]![tc]!;
                }
                if (grow[sc + c] !== expected) {
                  diffCount++;
                  if (diffs.length < 24) diffs.push({ row: top + sr + r + 1, col: left + sc + c + 1 });
                }
              }
            }
            if (diffCount < bestDiffCount) {
              bestDiffCount = diffCount;
              bestT = t;
              bestDiffs = diffs;
              if (diffCount === 0) break;
            }
          }
          compared += visSlotH * visSlotW;
          totalDiff += bestDiffCount;
          for (const d of bestDiffs) if (mismatches.length < 64) mismatches.push(d);
        }

        let stitches = 0;
        for (let r = 0; r < visH; r++) {
          for (let c = 0; c < visW; c++) if (grid[sr + r]![sc + c]! >= 0) stitches++;
        }
        if (stitches === 0) {
          valid = false;
          break;
        }

        idx++;
        if (bestT !== 'identity') hasTransforms = true;
        if (clipped) hasClipped = true;
        copies.push({
          index: idx,
          row: top + sr + 1,
          col: left + sc + 1,
          rows: visH,
          cols: visW,
          row1: top + sr + 1,
          col1: left + sc + 1,
          row2: top + sr + visH,
          col2: left + sc + visW,
          transform: bestT,
          clipped,
          stitches,
        });
      }
    }

    if (!valid || compared === 0 || totalDiff === 0) continue;
    const similarity = 1 - totalDiff / compared;
    if (similarity < minSimilarity) continue;

    const directions: Array<'horizontal' | 'vertical'> = [];
    if (cols > 1) directions.push('horizontal');
    if (rows > 1) directions.push('vertical');

    const match: RepeatMatch = {
      layerId,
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
      signature: fnv1a(`${layerId}:near:${top},${left}:${mh}x${mw}:${px}x${py}:${totalDiff}`),
    };
    out.push({ match, similarity, mismatches });
  }

  out.sort((a, b) => b.similarity - a.similarity || a.match.motifRows * a.match.motifCols - b.match.motifRows * b.match.motifCols);
  return out.slice(0, 3);
}

/**
 * Choose a phase offset `phi` in [0..px-1] that cuts cleanly between motifs
 * (minimizing horizontal color transitions and foreground pixels along slice boundaries).
 */
function chooseBestPhase(
  grid: number[][],
  rStart: number,
  rEnd: number,
  W: number,
  px: number,
  bgIndex: number | null,
): number {
  let bestPhi = 0;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let phi = 0; phi < px; phi++) {
    let score = 0;
    for (let c = phi; c < W; c += px) {
      for (let r = rStart; r <= rEnd; r++) {
        const row = grid[r]!;
        const cur = row[c]!;
        const prev = c > 0 ? row[c - 1]! : cur;
        if (cur !== prev) score += 4;
        if (cur >= 0 && cur !== bgIndex) score += 1;
      }
    }
    if (score < bestScore) {
      bestScore = score;
      bestPhi = phi;
    }
  }
  return bestPhi;
}

interface BandCandidateResult {
  match: RepeatMatch;
  similarity: number;
  mismatches: RepeatMismatch[];
  phaseCol: number;
  label: string;
}

/**
 * Automatically segment a composite chart (e.g. a double-cuff beanie with cuff,
 * divider strip, and rounded body/crown) into distinct horizontally repeating bands.
 * Compares only filled pairs so rounded/tapered crown edges still match cleanly.
 */
function findHorizontalBands(
  region: CroppedRegion,
  layerId: string,
  minPartialFraction: number,
  maxCopies: number,
  minSimilarity: number,
  bgIndex: number | null,
): BandCandidateResult[] {
  const { grid, W, H, top, left } = region;
  if (H < 2 || W < 4) return [];

  const bandThreshold = minSimilarity < 1 ? Math.max(0.75, minSimilarity) : 0.9;
  const maxPx = Math.min(48, Math.floor(W / 2));
  if (maxPx < 2) return [];

  // For each row, identify uniform rows (dividers/solid borders) and its smallest strong horizontal period.
  const isUniform = new Array<boolean>(H).fill(false);
  const rowBestPx = new Int16Array(H).fill(0);
  const rowPeriodSim: Array<Map<number, number>> = [];

  for (let r = 0; r < H; r++) {
    const row = grid[r]!;
    let firstFilled = -1;
    let lastFilled = -1;
    const colors = new Set<number>();
    for (let c = 0; c < W; c++) {
      const v = row[c]!;
      if (v >= 0) {
        if (firstFilled < 0) firstFilled = c;
        lastFilled = c;
        colors.add(v);
      }
    }
    const simMap = new Map<number, number>();
    rowPeriodSim.push(simMap);
    if (firstFilled < 0 || lastFilled - firstFilled < 3) continue;
    if (colors.size <= 1) {
      isUniform[r] = true;
      continue;
    }

    const filledSpan = lastFilled - firstFilled + 1;
    const minPairs = Math.max(4, Math.floor(filledSpan * 0.35));

    let bestPx = 0;
    let bestSim = 0;
    for (let px = 2; px <= maxPx; px++) {
      let pairs = 0;
      let same = 0;
      for (let c = firstFilled + px; c <= lastFilled; c++) {
        const a = row[c]!;
        const b = row[c - px]!;
        if (a < 0 || b < 0) continue;
        pairs++;
        if (a === b) same++;
      }
      if (pairs < minPairs) continue;
      const sim = same / pairs;
      if (sim >= bandThreshold) {
        simMap.set(px, sim);
        // Prefer the smallest period that clears near-exact (>= 0.96), else highest sim.
        if (bestPx === 0) {
          bestPx = px;
          bestSim = sim;
        } else if (sim >= 0.96 && bestSim < 0.96) {
          bestPx = px;
          bestSim = sim;
        } else if (sim > bestSim + 0.08 && bestSim < 0.95) {
          bestPx = px;
          bestSim = sim;
        }
      }
    }
    rowBestPx[r] = bestPx;
  }

  // Group contiguous rows sharing a common period px (allowing 1-row uniform borders inside a band).
  interface RawBand {
    r1: number;
    r2: number;
    px: number;
  }
  const rawBands: RawBand[] = [];
  let r = 0;
  while (r < H) {
    const px = rowBestPx[r]!;
    if (px <= 0) {
      r++;
      continue;
    }
    let end = r;
    while (end + 1 < H) {
      const next = end + 1;
      if (rowBestPx[next] === px || (rowPeriodSim[next]!.get(px) ?? 0) >= bandThreshold) {
        end = next;
        continue;
      }
      // Allow a 1-row uniform seam line inside the band if the row right after matches the same px.
      if (isUniform[next] && next + 1 < H && (rowBestPx[next + 1] === px || (rowPeriodSim[next + 1]!.get(px) ?? 0) >= bandThreshold)) {
        end = next + 1;
        continue;
      }
      break;
    }
    if (end - r + 1 >= 2) {
      rawBands.push({ r1: r, r2: end, px });
    }
    r = end + 1;
  }

  // Also check if a single uniform border row directly above/below a band should stay merged or excluded (exclude to keep bands crisp).
  if (rawBands.length === 0) return [];

  // Prefer non-trivial bands (at least 2 rows, at least 1.5 repeats across) and avoid duplicating the whole layer exactly.
  const results: BandCandidateResult[] = [];
  for (const band of rawBands) {
    const { r1, r2, px } = band;
    const bandH = r2 - r1 + 1;
    // Skip if this single band covers literally the entire height when we already check whole-layer exact grids.
    if (bandH === H && rawBands.length === 1) {
      // Still allow if mid-motif phase alignment or shaped-edge matching is needed!
    }
    // Find horizontal filled bounds inside this band.
    let bc1 = W;
    let bc2 = -1;
    for (let rr = r1; rr <= r2; rr++) {
      const row = grid[rr]!;
      for (let c = 0; c < W; c++) {
        if (row[c]! >= 0) {
          if (c < bc1) bc1 = c;
          if (c > bc2) bc2 = c;
        }
      }
    }
    if (bc2 - bc1 + 1 < px + 2) continue;

    // Pick phase offset that cuts cleanly between motifs (handles left-edge clipped starts).
    const relW = bc2 - bc1 + 1;
    const bandGrid = grid.slice(r1, r2 + 1).map((row) => row.slice(bc1, bc2 + 1));
    const phaseCol = chooseBestPhase(bandGrid, 0, bandH - 1, relW, px, bgIndex);

    // Build slice intervals from left to right using phaseCol.
    const slices: Array<{ c1: number; c2: number }> = [];
    if (phaseCol > 0) slices.push({ c1: 0, c2: phaseCol - 1 });
    for (let sc = phaseCol; sc < relW; sc += px) {
      slices.push({ c1: sc, c2: Math.min(relW - 1, sc + px - 1) });
    }
    if (slices.length < 2 || slices.length > maxCopies) continue;

    // Build canonical reference template using the mode (majority color) at each (r, mod-col) position
    // so a red annotation line or clipped edge copy never corrupts the reference motif!
    const ref: number[][] = Array.from({ length: bandH }, () => new Array<number>(px).fill(-1));
    for (let rr = 0; rr < bandH; rr++) {
      const row = bandGrid[rr]!;
      for (let mc = 0; mc < px; mc++) {
        const counts = new Map<number, number>();
        for (let sc = phaseCol + mc; sc < relW; sc += px) {
          const v = row[sc]!;
          if (v >= 0) counts.set(v, (counts.get(v) ?? 0) + 1);
        }
        // Also sample left clipped slice if any
        if (phaseCol > 0) {
          const leftCol = phaseCol - px + mc;
          if (leftCol >= 0) {
            const v = row[leftCol]!;
            if (v >= 0) counts.set(v, (counts.get(v) ?? 0) + 1);
          }
        }
        let bestV = -1;
        let bestCount = 0;
        for (const [v, cnt] of counts) {
          if (cnt > bestCount) {
            bestV = v;
            bestCount = cnt;
          }
        }
        ref[rr]![mc] = bestV;
      }
    }

    const copies: RepeatCopy[] = [];
    const mismatches: RepeatMismatch[] = [];
    let compared = 0;
    let totalDiff = 0;
    let hasClipped = false;

    for (let si = 0; si < slices.length; si++) {
      const sl = slices[si]!;
      const visW = sl.c2 - sl.c1 + 1;
      const isLeftClipped = si === 0 && phaseCol > 0;
      const isRightClipped = sl.c2 === relW - 1 && visW < px;
      const clipped = isLeftClipped || isRightClipped;

      // Skip tiny edge slivers below minPartialFraction only if there are already >= 2 good copies.
      if (clipped && visW / px < minPartialFraction && slices.length > 2) {
        continue;
      }

      let stitches = 0;
      for (let rr = 0; rr < bandH; rr++) {
        const row = bandGrid[rr]!;
        for (let c = sl.c1; c <= sl.c2; c++) {
          const actual = row[c]!;
          if (actual < 0) continue; // ignore shaped crown corners outside silhouette
          stitches++;
          const mc = isLeftClipped ? px - visW + (c - sl.c1) : c - sl.c1;
          const expected = ref[rr]![mc]!;
          compared++;
          if (expected >= 0 && actual !== expected) {
            totalDiff++;
            if (mismatches.length < 64) {
              mismatches.push({ row: top + r1 + rr + 1, col: left + bc1 + c + 1 });
            }
          }
        }
      }
      if (stitches === 0) continue;
      if (clipped) hasClipped = true;
      copies.push({
        index: copies.length + 1,
        row: top + r1 + 1,
        col: left + bc1 + sl.c1 + 1,
        rows: bandH,
        cols: visW,
        row1: top + r1 + 1,
        col1: left + bc1 + sl.c1 + 1,
        row2: top + r2 + 1,
        col2: left + bc1 + sl.c2 + 1,
        transform: 'identity',
        clipped,
        stitches,
      });
    }

    if (copies.length < 2 || compared === 0) continue;
    const similarity = 1 - totalDiff / compared;
    if (similarity < bandThreshold) continue;

    const absR1 = top + r1 + 1;
    const absR2 = top + r2 + 1;
    const absC1 = left + bc1 + 1;
    const absC2 = left + bc2 + 1;

    const match: RepeatMatch = {
      layerId,
      row1: absR1,
      col1: absC1,
      row2: absR2,
      col2: absC2,
      motifRows: bandH,
      motifCols: px,
      gapRows: 0,
      gapCols: 0,
      repeatRows: 1,
      repeatCols: copies.length,
      copies,
      hasTransforms: false,
      hasClipped,
      directions: ['horizontal'],
      signature: fnv1a(`${layerId}:band:${absR1}-${absR2}:${absC1}-${absC2}:${px}:${phaseCol}:${totalDiff}`),
    };

    const label =
      rawBands.length > 1
        ? `Band · rows ${absR1}–${absR2}`
        : phaseCol > 0
          ? 'Aligned horizontal band'
          : 'Horizontal band';

    results.push({ match, similarity, mismatches, phaseCol, label });
  }

  return results.slice(0, 6);
}

/**
 * Detect left↔right vertical mirror symmetry across the chart or shaped crown body.
 * Tolerates empty corners outside rounded/tapered beanie silhouettes.
 */
function findVerticalSymmetry(
  region: CroppedRegion,
  layerId: string,
  minSimilarity: number,
): BandCandidateResult | null {
  const { grid, W, H, top, left, bottom, right } = region;
  if (W < 6 || H < 4) return null;

  const threshold = minSimilarity < 1 ? Math.max(0.8, minSimilarity) : 0.93;
  let best: { axis: number; odd: boolean; sim: number; mismatches: RepeatMismatch[]; compared: number } | null = null;

  const center = Math.floor(W / 2);
  for (let delta = -2; delta <= 2; delta++) {
    // Even seam between col `axis` and `axis + 1`
    for (const odd of [false, true]) {
      const axis = center + delta;
      if (axis < 2 || axis >= W - 2) continue;
      let compared = 0;
      let diff = 0;
      const mismatches: RepeatMismatch[] = [];
      for (let r = 0; r < H; r++) {
        const row = grid[r]!;
        const maxOffset = odd ? Math.min(axis, W - 1 - axis) : Math.min(axis + 1, W - 1 - axis);
        for (let k = odd ? 1 : 0; k < maxOffset; k++) {
          const lc = odd ? axis - k : axis - k;
          const rc = odd ? axis + k : axis + 1 + k;
          const a = row[lc]!;
          const b = row[rc]!;
          if (a < 0 && b < 0) continue;
          compared++;
          if (a !== b) {
            diff++;
            if (mismatches.length < 64) {
              mismatches.push({ row: top + r + 1, col: left + rc + 1 });
            }
          }
        }
      }
      if (compared < 12) continue;
      const sim = 1 - diff / compared;
      if (sim >= threshold && (!best || sim > best.sim)) {
        best = { axis, odd, sim, mismatches, compared };
      }
    }
  }

  if (!best) return null;
  const leftEnd = best.odd ? best.axis - 1 : best.axis;
  const rightStart = best.axis + 1;
  if (leftEnd < 1 || rightStart >= W - 1) return null;

  const countFilled = (c1: number, c2: number) => {
    let n = 0;
    for (let r = 0; r < H; r++) {
      for (let c = c1; c <= c2; c++) if (grid[r]![c]! >= 0) n++;
    }
    return n;
  };

  const leftStitches = countFilled(0, leftEnd);
  const rightStitches = countFilled(rightStart, W - 1);
  if (leftStitches < 6 || rightStitches < 6) return null;

  const copies: RepeatCopy[] = [
    {
      index: 1,
      row: top + 1,
      col: left + 1,
      rows: H,
      cols: leftEnd + 1,
      row1: top + 1,
      col1: left + 1,
      row2: bottom + 1,
      col2: left + leftEnd + 1,
      transform: 'identity',
      clipped: false,
      stitches: leftStitches,
    },
    {
      index: 2,
      row: top + 1,
      col: left + rightStart + 1,
      rows: H,
      cols: W - rightStart,
      row1: top + 1,
      col1: left + rightStart + 1,
      row2: bottom + 1,
      col2: right + 1,
      transform: 'mirror-h',
      clipped: false,
      stitches: rightStitches,
    },
  ];

  const match: RepeatMatch = {
    layerId,
    row1: top + 1,
    col1: left + 1,
    row2: bottom + 1,
    col2: right + 1,
    motifRows: H,
    motifCols: leftEnd + 1,
    gapRows: 0,
    gapCols: best.odd ? 1 : 0,
    repeatRows: 1,
    repeatCols: 2,
    copies,
    hasTransforms: true,
    hasClipped: false,
    directions: ['horizontal'],
    signature: fnv1a(`${layerId}:sym:${top},${left}:${bottom},${right}:${best.axis}:${best.odd}:${best.mismatches.length}`),
  };

  return {
    match,
    similarity: best.sim,
    mismatches: best.mismatches,
    phaseCol: left + best.axis + 1,
    label: best.sim === 1 ? 'Mirror symmetry (L↔R)' : 'Near mirror symmetry (L↔R)',
  };
}

function describeGridLabel(m: RepeatMatch): string {
  if (m.hasTransforms) return 'Mirrored / rotated repeat';
  if (m.repeatCols > 1 && m.repeatRows > 1) return 'Grid repeat';
  if (m.repeatCols > 1) return 'Horizontal band';
  return 'Vertical repeat';
}

function describeSummary(
  m: RepeatMatch,
  kind: RepeatCandidateKind,
  similarity: number,
  shiftRows: number,
  shiftCols: number,
  phaseCol: number,
): string {
  const base = `${m.motifCols}×${m.motifRows} motif · ${m.copies.length} copies`;
  const simSuffix = similarity < 1 ? ` · ${Math.round(similarity * 100)}% match` : '';
  if (kind === 'brick') return `${base} · shift ${shiftCols} col`;
  if (kind === 'half-drop') return `${base} · drop ${shiftRows} row`;
  if (kind === 'band') return `${base}${phaseCol > 0 ? ' · aligned' : ''}${simSuffix}`;
  if (kind === 'symmetry') return `axis col ${phaseCol} · 2 mirrored halves${simSuffix}`;
  if (kind === 'scattered') return `${base} · free-placed`;
  if (kind === 'near') return `${base}${simSuffix}`;
  return base;
}

/** Quick scan across all layers so the drawer can show which layers contain repeating patterns. */
export function summarizeLayerRepeats(doc: ChartDoc, allowTransforms = true): RepeatLayerSummary[] {
  const resolved = resolveChartLayers(doc);
  return resolved.layers.map((layer) => {
    try {
      const core = detectRepeatsInChart(doc, { layerId: layer.id, allowTransforms });
      if (core.match) {
        return {
          id: layer.id,
          name: layer.name,
          locked: layer.locked,
          visible: layer.visible,
          hasRepeat: true,
          bestKind: 'exact' as const,
          copyCount: core.match.copies.length,
        };
      }
      const region = cropRegion(layer.cells, doc.width, doc.height, { row1: 1, col1: 1, row2: doc.height, col2: doc.width }, null);
      if (region) {
        const stag = findStaggeredCandidates(region, layer.id, 0.5, 128);
        if (stag[0]) {
          return {
            id: layer.id,
            name: layer.name,
            locked: layer.locked,
            visible: layer.visible,
            hasRepeat: true,
            bestKind: stag[0].kind,
            copyCount: stag[0].match.copies.length,
          };
        }
        const scat = findScatteredCandidates(region, layer.id, allowTransforms, 128);
        if (scat[0]) {
          return {
            id: layer.id,
            name: layer.name,
            locked: layer.locked,
            visible: layer.visible,
            hasRepeat: true,
            bestKind: 'scattered' as const,
            copyCount: scat[0].copies.length,
          };
        }
        const bands = findHorizontalBands(region, layer.id, 0.5, 128, 1, null);
        if (bands[0]) {
          return {
            id: layer.id,
            name: layer.name,
            locked: layer.locked,
            visible: layer.visible,
            hasRepeat: true,
            bestKind: 'band' as const,
            copyCount: bands.length,
          };
        }
        const sym = findVerticalSymmetry(region, layer.id, 1);
        if (sym) {
          return {
            id: layer.id,
            name: layer.name,
            locked: layer.locked,
            visible: layer.visible,
            hasRepeat: true,
            bestKind: 'symmetry' as const,
            copyCount: 2,
          };
        }
      }
    } catch {
      /* ignore layer errors */
    }
    return {
      id: layer.id,
      name: layer.name,
      locked: layer.locked,
      visible: layer.visible,
      hasRepeat: false,
      bestKind: null,
      copyCount: 0,
    };
  });
}

/** Check if any filled cell on `layer` falls outside the given candidate's copy boxes. */
function hasCellsOutsideCopies(layer: ChartLayer, match: RepeatMatch, bgIndex: number | null): boolean {
  const height = layer.cells.length;
  const width = layer.cells[0]?.length ?? 0;
  for (let r = 1; r <= height; r++) {
    const row = layer.cells[r - 1];
    if (!row) continue;
    for (let c = 1; c <= width; c++) {
      const idx = row[c - 1] ?? -1;
      if (idx < 0 || idx === bgIndex) continue;
      let inside = false;
      for (const copy of match.copies) {
        if (r >= copy.row1 && r <= copy.row2 && c >= copy.col1 && c <= copy.col2) {
          inside = true;
          break;
        }
      }
      if (!inside) return true;
    }
  }
  return false;
}

/**
 * Enhanced multi-candidate repeating pattern finder built on top of core `detectRepeatsInChart`.
 * Finds exact & mirrored/rotated grids, alternate repeat sizes, staggered brick & half-drop
 * layouts, automatically segmented horizontal bands (cuff/divider/body with left-edge phase
 * alignment & crown clipping tolerance), vertical mirror symmetry, free-placed identical motifs,
 * and near-exact repeats (typo finder).
 */
export function findRepeatCandidates(doc: ChartDoc, opts: FindRepeatOptions = {}): FindRepeatsReport {
  const resolved = resolveChartLayers(doc);
  const requested = opts.layerId?.trim();
  const layer = (requested ? resolved.layers.find((l) => l.id === requested) : null)
    ?? resolved.layers.find((l) => l.id === resolved.activeLayerId)
    ?? resolved.layers[0]!;
  const allowTransforms = opts.allowTransforms !== false;
  const minPartialFraction = Math.min(1, Math.max(0.1, opts.minPartialFraction ?? 0.5));
  const minSimilarity = Math.min(1, Math.max(0.7, opts.minSimilarity ?? 1));
  const maxCopies = Math.max(2, opts.maxCopies ?? 128);

  const bounds = opts.bounds ?? { row1: 1, col1: 1, row2: doc.height, col2: doc.width };
  const isFullLayer =
    bounds.row1 <= 1 && bounds.col1 <= 1 && bounds.row2 >= doc.height && bounds.col2 >= doc.width;

  const detectedBg = detectDominantBackground(
    layer.cells,
    Math.max(1, bounds.row1),
    Math.max(1, bounds.col1),
    Math.min(doc.height, bounds.row2),
    Math.min(doc.width, bounds.col2),
  );
  const bgColor = detectedBg != null ? doc.palette[detectedBg] ?? null : null;
  const activeBg = opts.ignoreBackground ? detectedBg : null;

  const candidates: RepeatCandidate[] = [];
  const seenKeys = new Set<string>();

  const pushCandidate = (
    kind: RepeatCandidateKind,
    label: string,
    match: RepeatMatch,
    opts2: {
      similarity?: number;
      mismatches?: RepeatMismatch[];
      shiftRows?: number;
      shiftCols?: number;
      phaseCol?: number;
      isCore?: boolean;
    } = {},
  ) => {
    const similarity = opts2.similarity ?? 1;
    const shiftRows = opts2.shiftRows ?? 0;
    const shiftCols = opts2.shiftCols ?? 0;
    const phaseCol = opts2.phaseCol ?? 0;
    const dedupKey = `${kind}:${match.row1}-${match.row2}:${match.motifRows}x${match.motifCols}:${match.repeatRows}x${match.repeatCols}:${match.gapRows},${match.gapCols}:${shiftRows},${shiftCols}:${match.copies.length}`;
    if (seenKeys.has(dedupKey)) return;
    seenKeys.add(dedupKey);

    const hasOutside = kind === 'band' || kind === 'symmetry' ? hasCellsOutsideCopies(layer, match, activeBg) : false;
    const preservesBase = activeBg !== null || hasOutside;
    const status = buildSplitStatus(resolved.layers, layer, match.copies.length, preservesBase);
    candidates.push({
      id: `${kind}-${candidates.length}-${match.signature.slice(0, 6)}`,
      kind,
      label,
      summary: describeSummary(match, kind, similarity, shiftRows, shiftCols, phaseCol),
      match,
      similarity,
      mismatches: opts2.mismatches ?? [],
      shiftRows,
      shiftCols,
      phaseCol,
      backgroundColorIndex: activeBg,
      isCore: Boolean(opts2.isCore) && activeBg === null && !hasOutside,
      splittable: status.splittable,
      splitReason: status.splitReason,
      preservesBackgroundLayer: preservesBase,
      preservesOutsideCells: hasOutside,
    });
  };

  // 1. Core exact / transform detection when scanning full layer without background masking.
  if (isFullLayer && activeBg === null) {
    try {
      const core = detectRepeatsInChart(doc, {
        layerId: layer.id,
        allowTransforms,
        minPartialFraction,
        maxCopies,
      });
      if (core.match) {
        pushCandidate('exact', describeGridLabel(core.match), core.match, { isCore: true });
      }
    } catch {
      /* ignore */
    }
  }

  const region = cropRegion(layer.cells, doc.width, doc.height, bounds, activeBg);
  if (region) {
    // 2. Alternate exact grid periods (smaller tiles, horizontal bands, vertical columns, larger grouped motifs).
    const hPeriods = exactHorizontalPeriods(region.grid, region.W, region.H);
    const vPeriods = exactVerticalPeriods(region.grid, region.W, region.H);
    const gridSpecs: Array<{ px: number; py: number }> = [];
    for (const px of hPeriods.slice(0, 4)) gridSpecs.push({ px, py: region.H });
    for (const py of vPeriods.slice(0, 4)) gridSpecs.push({ px: region.W, py });
    for (const py of vPeriods.slice(0, 3)) {
      for (const px of hPeriods.slice(0, 3)) gridSpecs.push({ px, py });
    }
    gridSpecs.sort((a, b) => a.px * a.py - b.px * b.py || a.px - b.px);
    for (const spec of gridSpecs) {
      if (candidates.length >= 6) break;
      const m = evaluateGridCandidate(region, layer.id, spec.px, spec.py, allowTransforms, minPartialFraction, maxCopies);
      if (m) pushCandidate('exact', describeGridLabel(m), m, { isCore: false });
    }

    // 3. Staggered brick & half-drop repeats.
    for (const stag of findStaggeredCandidates(region, layer.id, minPartialFraction, maxCopies)) {
      pushCandidate(
        stag.kind,
        stag.kind === 'brick' ? 'Brick repeat (shifted rows)' : 'Half-drop repeat (shifted cols)',
        stag.match,
        { shiftRows: stag.shiftRows, shiftCols: stag.shiftCols },
      );
    }

    // 4. Scattered / free-placed identical motifs (connected components).
    for (const scat of findScatteredCandidates(region, layer.id, allowTransforms, maxCopies)) {
      pushCandidate('scattered', scat.hasTransforms ? 'Free-placed motifs (mirrored/rotated)' : 'Free-placed identical motifs', scat);
    }

    // 5. Automatic horizontal bands (cuff, divider strip, rounded crown/body) with phase alignment.
    for (const band of findHorizontalBands(region, layer.id, minPartialFraction, maxCopies, minSimilarity, activeBg)) {
      // Skip a band that duplicates an already-found exact full-region horizontal band with phase 0.
      const dupExact = candidates.some(
        (c) =>
          c.kind === 'exact' &&
          c.match.row1 === band.match.row1 &&
          c.match.row2 === band.match.row2 &&
          c.match.motifCols === band.match.motifCols &&
          band.phaseCol === 0 &&
          band.mismatches.length === 0,
      );
      if (dupExact) continue;
      pushCandidate('band', band.label, band.match, {
        similarity: band.similarity,
        mismatches: band.mismatches,
        phaseCol: band.phaseCol,
      });
    }

    // 6. Vertical left↔right mirror symmetry (great for shaped beanie crowns & Nordic motifs).
    if (allowTransforms) {
      const sym = findVerticalSymmetry(region, layer.id, minSimilarity);
      if (sym) {
        pushCandidate('symmetry', sym.label, sym.match, {
          similarity: sym.similarity,
          mismatches: sym.mismatches,
          phaseCol: sym.phaseCol,
        });
      }
    }

    // 7. Near-exact matches (typo finder) when user lowers similarity threshold.
    if (minSimilarity < 1) {
      for (const near of findNearGridCandidates(region, layer.id, allowTransforms, minPartialFraction, minSimilarity, maxCopies)) {
        pushCandidate('near', 'Near repeat (check mismatches)', near.match, {
          similarity: near.similarity,
          mismatches: near.mismatches,
        });
      }
    }
  }

  return {
    layerId: layer.id,
    layerName: layer.name,
    activeLayerId: resolved.activeLayerId,
    layerCount: resolved.layers.length,
    maxLayers: LIMITS.maxLayers,
    backgroundColorIndex: detectedBg,
    backgroundColorName: bgColor?.name ?? null,
    backgroundColorHex: bgColor?.hex ?? null,
    candidates,
  };
}

/** Convert a RepeatCandidate into a RepeatDetectionResult for backwards compatibility. */
export function candidateToDetection(report: FindRepeatsReport, candidate: RepeatCandidate | null): RepeatDetectionResult {
  return {
    layerId: report.layerId,
    layerName: report.layerName,
    activeLayerId: report.activeLayerId,
    match: candidate?.match ?? null,
    splittable: candidate?.splittable ?? false,
    splitReason: candidate?.splitReason ?? null,
    layerCount: report.layerCount,
    maxLayers: report.maxLayers,
  };
}

/**
 * Plan atomic ChartOp[] to split any RepeatCandidate into one layer per copy.
 * Only clears cells actually belonging to each copy, so background/stray stitches stay intact.
 */
export function planCandidateSplit(
  doc: ChartDoc,
  candidate: RepeatCandidate,
  layerId: string,
): { ok: true; ops: ChartOp[]; copyCount: number } | { ok: false; reason: string } {
  const m = candidate.match;
  if (m.copies.length < 2) return { ok: false, reason: 'Need at least two copies to split into separate layers.' };

  if (candidate.isCore && candidate.backgroundColorIndex === null) {
    const core = planRepeatSplit(doc, m, { layerId });
    if (!core.ok) return { ok: false, reason: core.reason };
    return { ok: true, ops: core.ops, copyCount: m.copies.length };
  }

  const resolved = resolveChartLayers(doc);
  const layer = resolved.layers.find((l) => l.id === layerId);
  if (!layer) return { ok: false, reason: `Layer "${layerId}" was not found.` };

  const preservesBase = candidate.preservesBackgroundLayer || candidate.preservesOutsideCells;
  const status = buildSplitStatus(resolved.layers, layer, m.copies.length, preservesBase);
  if (!status.splittable) return { ok: false, reason: status.splitReason ?? 'Cannot split right now.' };

  const bgIdx = candidate.backgroundColorIndex;
  const cellsForCopy = (copy: RepeatCopy): Array<[number, number, string]> => {
    const out: Array<[number, number, string]> = [];
    for (let r = copy.row1; r <= copy.row2; r++) {
      const row = layer.cells[r - 1];
      if (!row) continue;
      for (let c = copy.col1; c <= copy.col2; c++) {
        const idx = row[c - 1] ?? -1;
        if (idx < 0 || idx === bgIdx || idx >= doc.palette.length) continue;
        const colorId = doc.palette[idx]?.id;
        if (colorId) out.push([r, c, colorId]);
      }
    }
    return out;
  };

  const ops: ChartOp[] = [];
  const usedIds = new Set(resolved.layers.map((l) => l.id));

  // Clear only the exact copy cells so unrelated stitches, other bands, or background cells are preserved!
  const clearCoords = new Set<string>();
  const clearList: Array<[number, number, null]> = [];
  for (const copy of m.copies) {
    for (const [r, c] of cellsForCopy(copy)) {
      const key = `${r},${c}`;
      if (clearCoords.has(key)) continue;
      clearCoords.add(key);
      clearList.push([r, c, null]);
    }
  }

  if (preservesBase) {
    // Keep the original layer intact with remaining bands/background cells, and add Copy 1..N above it.
    if (bgIdx !== null && !candidate.preservesOutsideCells) {
      const bgName = `${layer.name} (bg)`;
      if (layer.name !== bgName) ops.push({ type: 'layerRename', id: layer.id, name: bgName });
    }
    if (clearList.length > 0) ops.push({ type: 'set', layerId: layer.id, cells: clearList });
    let firstLayerId = layer.id;
    for (const copy of m.copies) {
      const id = generateLayerId(usedIds);
      usedIds.add(id);
      if (copy.index === 1) firstLayerId = id;
      ops.push({ type: 'layerAdd', id, name: repeatCopyLayerName(copy) });
      const copyCells = cellsForCopy(copy);
      if (copyCells.length > 0) ops.push({ type: 'set', layerId: id, cells: copyCells });
    }
    ops.push({ type: 'layerActivate', id: firstLayerId });
  } else {
    // Reuse original layer for Copy 1, add layers for Copy 2..N.
    const first = m.copies[0]!;
    const firstName = repeatCopyLayerName(first);
    if (layer.name !== firstName) ops.push({ type: 'layerRename', id: layer.id, name: firstName });
    if (clearList.length > 0) ops.push({ type: 'set', layerId: layer.id, cells: clearList });
    const firstCells = cellsForCopy(first);
    if (firstCells.length > 0) ops.push({ type: 'set', layerId: layer.id, cells: firstCells });
    for (let i = 1; i < m.copies.length; i++) {
      const copy = m.copies[i]!;
      const id = generateLayerId(usedIds);
      usedIds.add(id);
      ops.push({ type: 'layerAdd', id, name: repeatCopyLayerName(copy) });
      const copyCells = cellsForCopy(copy);
      if (copyCells.length > 0) ops.push({ type: 'set', layerId: id, cells: copyCells });
    }
    ops.push({ type: 'layerActivate', id: layer.id });
  }

  return { ok: true, ops, copyCount: m.copies.length };
}
