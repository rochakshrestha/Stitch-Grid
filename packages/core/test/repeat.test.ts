import { describe, expect, test } from 'bun:test';
import {
  applyOps,
  createChartDoc,
  createEmptyCells,
  detectRepeatsInChart,
  detectRepeatsInCells,
  planRepeatSplit,
  repeatCopyLayerName,
  resolveChartLayers,
  type PaletteInputColor,
} from '../src/index.ts';

const PALETTE: PaletteInputColor[] = [
  { id: 'a', name: 'A', hex: '#111111', symbol: 'A' },
  { id: 'b', name: 'B', hex: '#22aa22', symbol: 'B' },
  { id: 'c', name: 'C', hex: '#cc3333', symbol: 'C' },
  { id: 'd', name: 'D', hex: '#3355cc', symbol: 'D' },
];

function fromRows(rows: string[], opts: { width?: number; height?: number } = {}) {
  return createChartDoc({
    title: 'Repeat test',
    craft: 'pixel',
    width: opts.width ?? rows[0]!.length,
    height: opts.height ?? rows.length,
    palette: PALETTE,
    rows,
  });
}

function gridFromSpec(spec: string[][]): number[][] {
  const color = new Map(PALETTE.map((c, i) => [c.id!, i]));
  return spec.map((row) => row.map((ch) => (ch === '.' ? -1 : color.get(ch)!)));
}

describe('repeat pattern detection', () => {
  test('detects a horizontal repeat of a 2x2 motif', () => {
    const doc = fromRows(['ABABAB', 'CDCDCD']);
    const res = detectRepeatsInChart(doc);
    expect(res.match).not.toBeNull();
    const m = res.match!;
    expect(m.motifRows).toBe(2);
    expect(m.motifCols).toBe(2);
    expect(m.gapRows).toBe(0);
    expect(m.gapCols).toBe(0);
    expect(m.repeatCols).toBe(3);
    expect(m.repeatRows).toBe(1);
    expect(m.directions).toEqual(['horizontal']);
    expect(m.copies.map((c) => [c.row1, c.col1, c.transform, c.clipped])).toEqual([
      [1, 1, 'identity', false],
      [1, 3, 'identity', false],
      [1, 5, 'identity', false],
    ]);
    expect(m.hasTransforms).toBe(false);
    expect(res.splittable).toBe(true);
  });

  test('detects a vertical repeat and a 2D repeat with gaps', () => {
    const doc = fromRows(['AB..AB..AB', 'CD..CD..CD', '..........', 'AB..AB..AB', 'CD..CD..CD']);
    const res = detectRepeatsInChart(doc);
    const m = res.match!;
    expect(m).not.toBeNull();
    expect(m.motifRows).toBe(2);
    expect(m.motifCols).toBe(2);
    expect(m.gapRows).toBe(1);
    expect(m.gapCols).toBe(2);
    expect(m.repeatCols).toBe(3);
    expect(m.repeatRows).toBe(2);
    expect(m.directions).toEqual(['horizontal', 'vertical']);
    expect(m.copies).toHaveLength(6);
  });

  test('accepts a partially clipped copy at the chart edge and marks it', () => {
    // One full 2x2 motif followed by half (one column) of the next copy.
    const doc = fromRows(['ABA', 'CDC']);
    const res = detectRepeatsInChart(doc);
    const m = res.match!;
    expect(m).not.toBeNull();
    expect(m.motifCols).toBe(2);
    expect(m.repeatCols).toBe(2);
    expect(m.copies[1]).toMatchObject({ col1: 3, col2: 3, cols: 1, clipped: true });
    expect(m.hasClipped).toBe(true);
  });

  test('rejects a clipped sliver smaller than the minimum partial fraction', () => {
    const cells = createEmptyCells(5, 4);
    // A 4x4 motif with no smaller period, plus only one visible column at the right edge.
    const motif = [
      [0, 1, 2, 3],
      [3, 0, 1, 2],
      [2, 3, 0, 1],
      [1, 2, 3, 0],
    ];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) cells[r]![c] = motif[r]![c]!;
    for (let r = 0; r < 4; r++) cells[r]![4] = motif[r]![0]!;
    const res = detectRepeatsInCells(cells, 5, 4, { minPartialFraction: 0.5, allowTransforms: false });
    expect(res).toBeNull();
  });

  test('detects mirrored copies and reports the transform', () => {
    // ABC + CBA (the second copy is mirrored left↔right).
    const res = detectRepeatsInCells(gridFromSpec([['a', 'b', 'c', 'c', 'b', 'a']]), 6, 1);
    expect(res).not.toBeNull();
    expect(res!.motifCols).toBe(3);
    expect(res!.copies).toHaveLength(2);
    expect(res!.copies[1]!.transform).toBe('mirror-h');
    expect(res!.hasTransforms).toBe(true);
  });

  test('detects rotated copies for square motifs and reports the transform', () => {
    // 2x2 [[a,b],[c,d]] then clockwise rotation [[c,a],[d,b]].
    const cells = gridFromSpec([
      ['a', 'b', 'c', 'a'],
      ['c', 'd', 'd', 'b'],
    ]);
    const res = detectRepeatsInCells(cells, 4, 2);
    expect(res).not.toBeNull();
    expect(res!.motifRows).toBe(2);
    expect(res!.motifCols).toBe(2);
    expect(res!.copies).toHaveLength(2);
    expect(res!.copies[1]!.transform).toBe('rotate-90');
  });

  test('detects mixed identity + mirrored copies in a 2D grid', () => {
    const cells = gridFromSpec([
      ['a', 'b', 'b', 'a'],
      ['c', 'd', 'd', 'c'],
      ['c', 'd', 'd', 'c'],
      ['a', 'b', 'b', 'a'],
    ]);
    const res = detectRepeatsInCells(cells, 4, 4);
    expect(res).not.toBeNull();
    expect(res!.motifRows).toBe(2);
    expect(res!.motifCols).toBe(2);
    expect(res!.copies).toHaveLength(4);
    expect(res!.copies.map((c) => c.transform)).toEqual(['identity', 'mirror-h', 'mirror-v', 'rotate-180']);
  });

  test('does not flag a solid single-color rectangle or blank layer', () => {
    const solid = createEmptyCells(8, 4);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) solid[r]![c] = 0;
    expect(detectRepeatsInCells(solid, 8, 4)).toBeNull();
    expect(detectRepeatsInCells(createEmptyCells(8, 4), 8, 4)).toBeNull();
  });

  test('returns null for a non-repeating drawing', () => {
    const doc = fromRows(['AB..C', '.D.A.', 'C..BD', '..A..']);
    expect(detectRepeatsInChart(doc).match).toBeNull();
  });

  test('detection scope is the active layer, not the composite', () => {
    const doc = fromRows(['ABABAB', 'CDCDCD']);
    // Put a second unrelated layer above with an opaque colour block.
    const withLayer = applyOps(doc, [
      { type: 'layerAdd', id: 'top', name: 'Top' },
      { type: 'rect', row1: 1, col1: 1, row2: 2, col2: 6, color: 'c' },
    ]);
    const activeResult = detectRepeatsInChart(withLayer);
    expect(activeResult.layerId).toBe('top');
    expect(activeResult.match).toBeNull();
    const layerResult = detectRepeatsInChart(withLayer, { layerId: 'base' });
    expect(layerResult.layerId).toBe('base');
    expect(layerResult.match).not.toBeNull();
    expect(layerResult.match!.repeatCols).toBe(3);
  });

  test('signature changes when the pattern changes', () => {
    const a = detectRepeatsInChart(fromRows(['ABABAB', 'CDCDCD']))!.match!;
    const b = detectRepeatsInChart(fromRows(['ABABAB', 'CDCDCD']))!.match!;
    expect(a.signature).toBe(b.signature);
    // Change the motif colour while keeping the same repeat geometry.
    const d = createChartDoc({
      title: 'sig',
      craft: 'pixel',
      width: 6,
      height: 2,
      palette: PALETTE,
      rows: ['ABABAB', 'CDCDCD'],
    });
    const changed = applyOps(d, [{ type: 'rect', row1: 2, col1: 1, row2: 2, col2: 6, color: 'a' }]);
    // Different cells means a different detected pattern (or no match).
    expect(detectRepeatsInChart(changed)!.match?.signature).not.toBe(a.signature);
  });
});

describe('repeat split planning', () => {
  test('creates one layer per copy, reuses the active layer, and preserves the composite', () => {
    const doc = fromRows(['ABABAB', 'CDCDCD']);
    const detection = detectRepeatsInChart(doc);
    const match = detection.match!;
    const plan = planRepeatSplit(doc, match);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.copyLayers).toHaveLength(3);
    expect(plan.copyLayers[0]).toMatchObject({ copyIndex: 1, layerId: 'base', name: 'Copy 1', reused: true });
    expect(plan.copyLayers[1]).toMatchObject({ copyIndex: 2, name: 'Copy 2' });
    expect(plan.layerCount).toBe(3);
    // layerRename + clear + set + 2*(layerAdd + set) + layerActivate
    expect(plan.ops.filter((o) => o.type === 'layerAdd')).toHaveLength(2);

    const after = applyOps(doc, plan.ops);
    const resolved = resolveChartLayers(after);
    expect(resolved.layers).toHaveLength(3);
    expect(resolved.activeLayerId).toBe('base');
    expect(resolved.layers.map((l) => l.name)).toEqual(['Copy 1', 'Copy 2', 'Copy 3']);
    expect(after.cells).toEqual(doc.cells);
    for (const layer of resolved.layers) {
      const filled = layer.cells.flat().filter((v) => v >= 0);
      expect(filled).toHaveLength(4);
    }
    // No repeat remains on the active layer after splitting.
    expect(detectRepeatsInChart(after, { layerId: 'base' }).match).toBeNull();
  });

  test('places transformed copies on their own layers with transform labels', () => {
    const cells = gridFromSpec([
      ['a', 'b', 'c', 'a'],
      ['c', 'd', 'd', 'b'],
    ]);
    const doc = createChartDoc({
      title: 'Mirror + rotate',
      craft: 'pixel',
      width: 4,
      height: 2,
      palette: PALETTE,
      cells,
    });
    const match = detectRepeatsInChart(doc).match!;
    expect(match.copies[1]!.transform).toBe('rotate-90');
    expect(repeatCopyLayerName(match.copies[1]!)).toContain('rotated 90°');
    const plan = planRepeatSplit(doc, match);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const after = applyOps(doc, plan.ops);
    expect(after.cells).toEqual(doc.cells);
    const layers = resolveChartLayers(after).layers;
    expect(layers).toHaveLength(2);
    expect(layers[1]!.name).toContain('rotated 90°');
    expect(layers[0]!.cells.flat().filter((v) => v >= 0)).toHaveLength(4);
    expect(layers[1]!.cells.flat().filter((v) => v >= 0)).toHaveLength(4);
  });

  test('partial clipped copies only move their visible cells', () => {
    const doc = fromRows(['ABA', 'CDC']);
    const match = detectRepeatsInChart(doc).match!;
    const plan = planRepeatSplit(doc, match);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const after = applyOps(doc, plan.ops);
    expect(after.cells).toEqual(doc.cells);
    const layers = resolveChartLayers(after).layers;
    expect(layers).toHaveLength(2);
    expect(layers[0]!.cells.flat().filter((v) => v >= 0)).toHaveLength(4);
    expect(layers[1]!.cells.flat().filter((v) => v >= 0)).toHaveLength(2);
  });

  test('respects the 32-layer limit and layer lock/visibility', () => {
    // 40 horizontal copies already need 40 layers.
    const row = 'AB'.repeat(40);
    const doc = fromRows([row, row.replace(/A/g, 'C').replace(/B/g, 'D')]);
    const detection = detectRepeatsInChart(doc);
    expect(detection.match).not.toBeNull();
    expect(detection.splittable).toBe(false);
    expect(detection.splitReason).toContain('32');
    const plan = planRepeatSplit(doc, detection.match!);
    expect(plan.ok).toBe(false);

    const small = fromRows(['ABABAB', 'CDCDCD']);
    const locked = applyOps(small, [{ type: 'layerUpdate', id: 'base', locked: true }]);
    const lockedRes = detectRepeatsInChart(locked);
    expect(lockedRes.match).not.toBeNull();
    expect(lockedRes.splittable).toBe(false);
    expect(lockedRes.splitReason).toContain('locked');
    const hidden = applyOps(small, [{ type: 'layerUpdate', id: 'base', visible: false }]);
    expect(detectRepeatsInChart(hidden).splittable).toBe(false);
  });
});
