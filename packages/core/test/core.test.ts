import { describe, expect, test } from 'bun:test';
import {
  CRAFTS,
  ChartError,
  analyzeImage,
  applyOps,
  chartToAscii,
  computeStats,
  convertGenericImage,
  createChartDoc,
  cropRgba,
  describeColor,
  detectBandTiles,
  detectGrid,
  detectRepeatingTile,
  detectShiftedBands,
  finalizePalette,
  generateInstructions,
  gridFromInput,
  instructionsToMarkdown,
  instructionsToText,
  normalizeHex,
  pageLabelOf,
  parseSvgGrid,
  parseSymbolRows,
  planPages,
  reconstructRepeatingPattern,
  refineGridFromSampleBox,
  resolveChartLayers,
  resolveColorIndex,
  type RgbaImage,
} from '../src/index.ts';
import { renderChartPNG, renderChartSVG } from '../src/render.ts';
import { renderChartPDF } from '../src/pdf.ts';

function makeDoc() {
  return createChartDoc({ id: 'test', title: 'Test', craft: 'pixel', width: 8, height: 6 });
}

describe('chart creation', () => {
  test('creates a blank chart with craft palette', () => {
    const doc = makeDoc();
    expect(doc.width).toBe(8);
    expect(doc.height).toBe(6);
    expect(doc.cells).toHaveLength(6);
    expect(doc.cells[0]).toHaveLength(8);
    expect(doc.cells.flat().every((v) => v === -1)).toBe(true);
    expect(doc.palette.length).toBe(CRAFTS.pixel.defaultPalette.length);
    expect(doc.version).toBe(1);
  });

  test('craft defaults and validation', () => {
    const chart = createChartDoc({ craft: 'cross-stitch' });
    expect(chart.width).toBe(30);
    expect(chart.cells[0]).toHaveLength(30);
    expect(() => createChartDoc({ craft: 'macrame' as never })).toThrow(ChartError);
    expect(() => createChartDoc({ craft: 'pixel', width: 0 })).toThrow(ChartError);
    expect(() => createChartDoc({ craft: 'pixel', width: 201 })).toThrow(ChartError);
    expect(() => createChartDoc({ craft: 'pixel', width: 2.5 })).toThrow(ChartError);
  });

  test('custom palette normalizes ids and symbols', () => {
    const doc = createChartDoc({
      craft: 'pixel',
      palette: [
        { name: 'Ocean Blue', hex: '#00F' },
        { name: 'Ocean Blue', hex: 'ffcc00' },
        { name: 'Ink', hex: '#111', symbol: '#' },
      ],
    });
    expect(doc.palette.map((c) => c.id)).toEqual(['ocean-blue', 'ocean-blue-2', 'ink']);
    expect(doc.palette[0]!.hex).toBe('#0000ff');
    expect(doc.palette[1]!.hex).toBe('#ffcc00');
    expect(new Set(doc.palette.map((c) => c.symbol)).size).toBe(3);
    expect(() => finalizePalette([{ name: 'A', hex: '#fff', symbol: 'X' }, { name: 'B', hex: '#000', symbol: 'X' }])).toThrow(ChartError);
    expect(() => normalizeHex('nope')).toThrow(ChartError);
  });
});

describe('ops', () => {
  test('set, rect, clear, line, fill', () => {
    let doc = makeDoc();
    doc = applyOps(doc, [{ type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue'], [2, 1, null]] }]);
    expect(doc.cells[0]![0]).toBe(0);
    expect(doc.cells[0]![1]).toBe(4);
    expect(doc.cells[1]![0]).toBe(-1);

    doc = applyOps(doc, [{ type: 'rect', row1: 3, col1: 3, row2: 5, col2: 6, color: 'green' }]);
    expect(doc.cells[2]![2]).toBe(3);
    expect(doc.cells[4]![5]).toBe(3);
    expect(doc.cells[2]![6]).toBe(-1);

    doc = applyOps(doc, [{ type: 'rect', row1: 3, col1: 3, row2: 5, col2: 6, color: 'yellow', outline: true }]);
    expect(doc.cells[3]![4]).toBe(3); // untouched interior stays green

    doc = applyOps(doc, [{ type: 'line', row1: 1, col1: 1, row2: 1, col2: 8, color: 'purple' }]);
    expect(doc.cells[0]!.every((v) => v === 5)).toBe(true);

    doc = applyOps(doc, [{ type: 'clear', row1: 1, col1: 1, row2: 1, col2: 3 }]);
    expect(doc.cells[0]!.slice(0, 3)).toEqual([-1, -1, -1]);

    // flood fill empty region in row 6 (all empty, width 8)
    doc = applyOps(doc, [{ type: 'fill', row: 6, col: 1, color: 'blue' }]);
    expect(doc.cells[5]!.every((v) => v === 4)).toBe(true);
    // the connected empty pocket on the left also fills, but the green/yellow block does not
    expect(doc.cells[4]![0]).toBe(4);
    expect(doc.cells[3]![4]).toBe(3);
    expect(doc.cells[2]![2]).toBe(2);
  });

  test('fill options: visible-layer boundary, all matching, connectivity, tolerance and clip', () => {
    const palette = [
      { id: 'red', name: 'Red', hex: '#e53935' },
      { id: 'pink', name: 'Pink', hex: '#ec407a' },
      { id: 'blue', name: 'Blue', hex: '#1e88e5' },
      { id: 'green', name: 'Green', hex: '#43a047' },
    ];
    // Visible ring on Base, active empty Top layer: filling the centre must stay bounded by the ring.
    let layered = createChartDoc({ id: 'fill-layers', title: 'Fill layers', craft: 'pixel', width: 5, height: 5, palette });
    layered = applyOps(layered, [
      {
        type: 'set',
        cells: [
          [2, 2, 'red'], [2, 3, 'red'], [2, 4, 'red'],
          [3, 2, 'red'], [3, 4, 'red'],
          [4, 2, 'red'], [4, 3, 'red'], [4, 4, 'red'],
        ],
      },
      { type: 'layerAdd', id: 'top', name: 'Top' },
      { type: 'fill', row: 3, col: 3, color: 'blue', sampleAllLayers: true },
    ]);
    const top = layered.layers!.find((l) => l.id === 'top')!.cells;
    const base = layered.layers!.find((l) => l.id === 'base')!.cells;
    expect(top[2]![2]).toBe(2); // blue at centre only
    expect(top.flat().filter((v) => v >= 0)).toHaveLength(1);
    expect(base[2]![2]).toBe(-1); // base untouched
    expect(base[1]![1]).toBe(0);

    // Global replace + similar palette match.
    let single = createChartDoc({ id: 'fill-opts', title: 'Fill opts', craft: 'pixel', width: 4, height: 2, palette });
    single = applyOps(single, [
      {
        type: 'set',
        cells: [
          [1, 1, 'red'], [1, 4, 'pink'],
          [2, 2, 'green'], [2, 3, 'green'], [2, 4, 'green'],
        ],
      },
      { type: 'fill', row: 1, col: 1, color: 'blue', mode: 'all', matchColors: ['red', 'pink'] },
    ]);
    expect(single.cells[0]![0]).toBe(2);
    expect(single.cells[0]![3]).toBe(2); // disconnected pink also matched
    expect(single.cells[1]![1]).toBe(3);

    // 4-way vs 8-way connectivity on a diagonal.
    let diagonal = createChartDoc({ id: 'fill-8', title: 'Fill 8', craft: 'pixel', width: 3, height: 3, palette });
    diagonal = applyOps(diagonal, [
      { type: 'set', cells: [[1, 1, 'red'], [2, 2, 'red'], [3, 3, 'red'], [1, 2, 'green']] },
      { type: 'fill', row: 1, col: 1, color: 'blue', connectivity: 8 },
    ]);
    expect(diagonal.cells[1]![1]).toBe(2);
    expect(diagonal.cells[2]![2]).toBe(2);
    expect(diagonal.cells[0]![1]).toBe(3);

    // Selection clipping: rectangle and cell-key masks stop the flood.
    let clipped = createChartDoc({ id: 'fill-clip', title: 'Fill clip', craft: 'pixel', width: 4, height: 4, palette });
    clipped = applyOps(clipped, [
      { type: 'fill', row: 1, col: 1, color: 'blue', clip: { row1: 1, col1: 1, row2: 2, col2: 2 } },
    ]);
    expect(clipped.cells.flat().filter((v) => v === 2)).toHaveLength(4);
    clipped = applyOps(clipped, [
      { type: 'fill', row: 1, col: 1, color: 'green', clip: { cells: ['1,1', '1,2', '9,9'] } },
    ]);
    expect(clipped.cells[0]![0]).toBe(3);
    expect(clipped.cells[0]![1]).toBe(3);
    expect(clipped.cells[1]![0]).toBe(2);

    // Invalid option validation.
    expect(() =>
      applyOps(single, [{ type: 'fill', row: 1, col: 1, color: 'red', connectivity: 6 as never }]),
    ).toThrow(/connectivity/);
    expect(() =>
      applyOps(single, [{ type: 'fill', row: 1, col: 1, color: 'red', clip: { cells: ['bad'] } }]),
    ).toThrow(/clip cell/);
  });

  test('set is strict about bounds, shapes are clamped', () => {
    const doc = makeDoc();
    expect(() => applyOps(doc, [{ type: 'set', cells: [[7, 1, 'red']] }])).toThrow(/outside/);
    expect(() => applyOps(doc, [{ type: 'fill', row: 0, col: 1, color: 'red' }])).toThrow(ChartError);
    expect(() => applyOps(doc, [{ type: 'clear', row1: 10, col1: 10, row2: 12, col2: 12 }])).toThrow(ChartError);
    expect(() => applyOps(doc, [{ type: 'set', cells: [[1, 1, 'chartreuse']] }])).toThrow(/Unknown color/);
  });

  test('stamp with mapping and symbol patterns', () => {
    const doc = makeDoc();
    const out = applyOps(doc, [
      {
        type: 'stamp',
        row: 2,
        col: 3,
        pattern: ['x.x', '.x.', 'xxx'],
        mapping: { x: 'red' },
      },
      { type: 'stamp', row: 1, col: 6, pattern: ['B.', '.B'], mapping: { B: 'blue' } },
    ]);
    expect(out.cells[1]![2]).toBe(0);
    expect(out.cells[1]![3]).toBe(-1);
    expect(out.cells[2]![3]).toBe(0);
    expect(out.cells[3]![2]).toBe(0);
    expect(out.cells[0]![5]).toBe(4);
    expect(out.cells[1]![6]).toBe(4);
    // clips at the right edge without throwing
    const clipped = applyOps(doc, [{ type: 'stamp', row: 1, col: 7, pattern: ['RRRR'], mapping: { R: 'red' } }]);
    expect(clipped.cells[0]![6]).toBe(0);
    expect(clipped.cells[0]![7]).toBe(0);
    expect(() => applyOps(doc, [{ type: 'stamp', row: 1, col: 1, pattern: ['?'], mapping: {} }])).toThrow(/does not match/);
  });

  test('replaceColor, shift, flip, resize', () => {
    let doc = makeDoc();
    doc = applyOps(doc, [
      { type: 'set', cells: [[1, 1, 'red'], [6, 8, 'blue']] },
      { type: 'replaceColor', from: 'red', to: 'green' },
      { type: 'shift', dRow: 0, dCol: 1 },
      { type: 'flip', axis: 'horizontal' },
    ]);
    // (1,1) red -> green -> (1,2) -> flip -> (1,7)
    expect(doc.cells[0]![6]).toBe(3);
    // (6,8) blue -> shifted off -> gone
    expect(doc.cells.flat().filter((v) => v === 4)).toHaveLength(0);

    const resized = applyOps(doc, [{ type: 'resize', width: 4, height: 3 }]);
    expect(resized.width).toBe(4);
    expect(resized.height).toBe(3);
    expect(resized.cells).toHaveLength(3);
    expect(resized.cells[0]).toHaveLength(4);
  });

  test('palette ops keep cells consistent', () => {
    const doc = makeDoc();
    let out = applyOps(doc, [
      { type: 'paletteAdd', color: { name: 'Teal', hex: '#009688' } },
      { type: 'set', cells: [[1, 1, 'teal'], [1, 2, 'red']] },
      { type: 'paletteUpdate', id: 'teal', hex: '#00bcd4' },
    ]);
    const tealIdx = out.palette.findIndex((c) => c.id === 'teal');
    expect(tealIdx).toBeGreaterThan(-1);
    expect(out.palette[tealIdx]!.hex).toBe('#00bcd4');
    expect(out.cells[0]![0]).toBe(tealIdx);

    // removing an earlier color shifts indices down and clears its cells
    out = applyOps(out, [{ type: 'paletteRemove', id: 'red' }]);
    const newTeal = out.palette.findIndex((c) => c.id === 'teal');
    expect(newTeal).toBe(tealIdx - 1);
    expect(out.cells[0]![0]).toBe(newTeal);

    const single = createChartDoc({ craft: 'pixel', palette: [{ name: 'Only', hex: '#fff' }] });
    expect(() => applyOps(single, [{ type: 'paletteRemove', id: 'only' }])).toThrow(/at least one/);
  });

  test('moveRegion moves, overlaps and copies with clipping', () => {
    const doc = makeDoc(); // 8x6, red=0 orange=1 yellow=2 green=3 blue=4 purple=5
    let out = applyOps(doc, [
      { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue'], [2, 1, 'green']] },
      { type: 'moveRegion', row1: 1, col1: 1, row2: 2, col2: 3, dRow: 2, dCol: 2 },
    ]);
    expect(out.cells[0]![0]).toBe(-1);
    expect(out.cells[0]![1]).toBe(-1);
    expect(out.cells[1]![0]).toBe(-1);
    expect(out.cells[2]![2]).toBe(0); // red at (3,3)
    expect(out.cells[2]![3]).toBe(4); // blue at (3,4)
    expect(out.cells[3]![2]).toBe(3); // green at (4,3)

    // overlapping move: row 3 [R B Y .] shifted one column right → [. R B Y]
    const row = applyOps(doc, [
      { type: 'set', cells: [[3, 1, 'red'], [3, 2, 'blue'], [3, 3, 'yellow']] },
      { type: 'moveRegion', row1: 3, col1: 1, row2: 3, col2: 4, dRow: 0, dCol: 1 },
    ]);
    expect(row.cells[2]!.slice(0, 5)).toEqual([-1, 0, 4, 2, -1]);

    // copy leaves the source intact and clips at the right edge
    const copied = applyOps(doc, [
      { type: 'set', cells: [[3, 7, 'red'], [3, 8, 'blue']] },
      { type: 'moveRegion', row1: 3, col1: 7, row2: 3, col2: 8, dRow: 2, dCol: 0, copy: true },
    ]);
    expect(copied.cells[2]![6]).toBe(0);
    expect(copied.cells[2]![7]).toBe(4);
    expect(copied.cells[4]![6]).toBe(0);
    expect(copied.cells[4]![7]).toBe(4);

    const clipped = applyOps(doc, [
      { type: 'set', cells: [[3, 7, 'red'], [3, 8, 'blue']] },
      { type: 'moveRegion', row1: 3, col1: 7, row2: 3, col2: 8, dRow: -1, dCol: 1 },
    ]);
    // red lands on (2,8); blue would land on col 9 → dropped
    expect(clipped.cells.flat().filter((v) => v >= 0)).toHaveLength(1);
    expect(clipped.cells[1]![7]).toBe(0);
    const partial = applyOps(doc, [
      { type: 'set', cells: [[3, 7, 'red'], [3, 8, 'blue']] },
      { type: 'moveRegion', row1: 3, col1: 7, row2: 3, col2: 8, dRow: 1, dCol: 0 },
    ]);
    // only one row fits below
    expect(partial.cells[3]![6]).toBe(0);
    expect(partial.cells[3]![7]).toBe(4);
  });

  test('flipRegion mirrors inside the region only', () => {
    const doc = makeDoc();
    const base = applyOps(doc, [
      {
        type: 'set',
        cells: [[1, 1, 'red'], [1, 2, 'blue'], [2, 1, 'green'], [3, 3, 'yellow'], [1, 4, 'purple']],
      },
    ]);
    const h = applyOps(base, [{ type: 'flipRegion', row1: 1, col1: 1, row2: 3, col2: 3, axis: 'horizontal' }]);
    expect(h.cells[0]![0]).toBe(-1);
    expect(h.cells[0]![1]).toBe(4);
    expect(h.cells[0]![2]).toBe(0);
    expect(h.cells[1]![2]).toBe(3);
    expect(h.cells[2]![0]).toBe(2);
    expect(h.cells[0]![3]).toBe(5); // outside region untouched

    const v = applyOps(base, [{ type: 'flipRegion', row1: 1, col1: 1, row2: 3, col2: 3, axis: 'vertical' }]);
    expect(v.cells[2]![0]).toBe(0); // red moved to bottom
    expect(v.cells[0]![0]).toBe(-1);
    expect(v.cells[0]![2]).toBe(2); // yellow moved to top
    expect(v.cells[1]![0]).toBe(3); // green stayed in the middle row
    expect(() => applyOps(base, [{ type: 'flipRegion', row1: 1, col1: 1, row2: 2, col2: 2, axis: 'diagonal' as never }])).toThrow(ChartError);
  });

  test('scaleRegion doubles a section in place, grows the chart and shifts outside cells', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 5, height: 4 });
    const base = applyOps(doc, [
      {
        type: 'set',
        cells: [
          [1, 1, 'red'], [1, 2, 'red'], [2, 1, 'red'],
          [1, 4, 'blue'], [1, 5, 'blue'], [2, 4, 'blue'], [2, 5, 'blue'],
          [3, 5, 'yellow'], [4, 5, 'yellow'],
          [4, 1, 'green'], [4, 2, 'green'],
        ],
      },
    ]);
    const out = applyOps(base, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 2, col2: 2, factor: 2 }]);
    expect(out.width).toBe(7);
    expect(out.height).toBe(6);
    expect(out.cells[0]).toEqual([0, 0, 0, 0, -1, 4, 4]);
    expect(out.cells[1]).toEqual([0, 0, 0, 0, -1, 4, 4]);
    expect(out.cells[2]).toEqual([0, 0, -1, -1, -1, -1, -1]);
    expect(out.cells[3]).toEqual([0, 0, -1, -1, -1, -1, -1]);
    expect(out.cells[4]).toEqual([-1, -1, -1, -1, -1, -1, 2]);
    expect(out.cells[5]).toEqual([3, 3, -1, -1, -1, -1, 2]);

    // Halving the doubled section keeps the 7×6 chart: the top-left 2×2 is restored, the rest of the
    // selected 4×4 section is cleared to empty, and outside cells stay where they are.
    const back = applyOps(out, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 4, col2: 4, factor: 0.5 }]);
    expect(back.width).toBe(7);
    expect(back.height).toBe(6);
    expect(back.cells[0]).toEqual([0, 0, -1, -1, -1, 4, 4]);
    expect(back.cells[1]).toEqual([0, -1, -1, -1, -1, 4, 4]);
    expect(back.cells[2]).toEqual([-1, -1, -1, -1, -1, -1, -1]);
    expect(back.cells[3]).toEqual([-1, -1, -1, -1, -1, -1, -1]);
    expect(back.cells[4]).toEqual([-1, -1, -1, -1, -1, -1, 2]);
    expect(back.cells[5]).toEqual([3, 3, -1, -1, -1, -1, 2]);
  });

  test('scaleRegion halves in place: samples the block, clears leftovers and keeps the chart size', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 5, height: 4 });
    const base = applyOps(doc, [
      { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'green'], [1, 3, 'blue'], [3, 5, 'yellow']] },
    ]);
    const out = applyOps(base, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 2, col2: 3, factor: 0.5 }]);
    // 3×2 → 2×1 at the top-left; no rows/columns are removed and outside cells stay put.
    expect(out.width).toBe(5);
    expect(out.height).toBe(4);
    expect(out.cells[0]).toEqual([0, 4, -1, -1, -1]);
    expect(out.cells[1]).toEqual([-1, -1, -1, -1, -1]);
    expect(out.cells[2]).toEqual([-1, -1, -1, -1, 2]);
    expect(out.cells[3]).toEqual([-1, -1, -1, -1, -1]);
    // The dropped green stitch at (1,2) is gone.
    expect(out.cells.flat()).not.toContain(3);
  });

  test('scaleRegion doubles every layer and validates factor, bounds and max size', () => {
    const layered = applyOps(makeDoc(), [
      { type: 'layerAdd', id: 'top', name: 'Top' },
      { type: 'set', cells: [[1, 1, 'blue']] },
    ]);
    const scaled = applyOps(layered, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 1, col2: 1, factor: 2 }]);
    expect(scaled.width).toBe(9);
    expect(scaled.height).toBe(7);
    expect(scaled.layers!.find((l) => l.id === 'top')!.cells[0]!.slice(0, 2)).toEqual([4, 4]);
    expect(scaled.layers!.find((l) => l.id === 'base')!.cells[0]).toHaveLength(9);

    expect(() => applyOps(makeDoc(), [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 1, col2: 1, factor: 3 as never }])).toThrow(/factor/);
    expect(() => applyOps(makeDoc(), [{ type: 'scaleRegion', row1: 9, col1: 1, row2: 10, col2: 1, factor: 2 }])).toThrow(ChartError);
    const wide = createChartDoc({ craft: 'pixel', width: 150, height: 4 });
    expect(() => applyOps(wide, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 1, col2: 100, factor: 2 }])).toThrow(/200/);
  });

  test('scaleRegion toNewLayer doubles onto a new active layer and preserves existing layers', () => {
    const base = applyOps(createChartDoc({ craft: 'pixel', width: 5, height: 4 }), [
      { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'red'], [2, 1, 'red'], [4, 5, 'blue']] },
    ]);
    const baseBefore = base.layers![0]!.cells.map((row) => [...row]);
    const out = applyOps(base, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 2, col2: 2, factor: 2, toNewLayer: true }]);
    expect(out.width).toBe(5);
    expect(out.height).toBe(4);
    expect(out.layers).toHaveLength(2);
    expect(out.layers![0]!.cells).toEqual(baseBefore);
    const added = out.layers!.find((l) => l.id === out.activeLayerId)!;
    expect(added.name).toBe('Double selection');
    expect(added.cells[0]).toEqual([0, 0, 0, 0, -1]);
    expect(added.cells[1]).toEqual([0, 0, 0, 0, -1]);
    expect(added.cells[2]).toEqual([0, 0, -1, -1, -1]);
    expect(added.cells[3]).toEqual([0, 0, -1, -1, -1]);
    // Original blue stitch stays on the base layer and remains visible to the right of the new layer.
    expect(out.layers![0]!.cells[3]![4]).toBe(4);
    expect(out.cells[3]![4]).toBe(4);

    // Doubling near the bottom-right edge pads the canvas right/bottom without moving existing content.
    const edge = applyOps(createChartDoc({ craft: 'pixel', width: 5, height: 4 }), [
      { type: 'set', cells: [[4, 5, 'blue'], [3, 4, 'red'], [4, 4, 'green']] },
    ]);
    const padded = applyOps(edge, [{ type: 'scaleRegion', row1: 3, col1: 4, row2: 4, col2: 5, factor: 2, toNewLayer: true }]);
    expect(padded.width).toBe(7);
    expect(padded.height).toBe(6);
    expect(padded.layers![0]!.cells[3]![4]).toBe(4); // original coordinates preserved
    const edgeLayer = padded.layers!.find((l) => l.id === padded.activeLayerId)!;
    expect(edgeLayer.cells).toHaveLength(6);
    expect(edgeLayer.cells[2]![3]).toBe(0); // red doubles at rows 3–4, cols 4–5
    expect(edgeLayer.cells[3]![4]).toBe(0);
    expect(edgeLayer.cells[4]![3]).toBe(3); // green doubles at rows 5–6, cols 4–5
    expect(edgeLayer.cells[5]![4]).toBe(3);
  });

  test('scaleRegion toNewLayer halves onto a new layer without clearing the source or other layers', () => {
    const layered = applyOps(makeDoc(), [
      { type: 'set', cells: [[1, 1, 'red'], [2, 2, 'green']] },
      { type: 'layerAdd', id: 'top', name: 'Top' },
      { type: 'set', cells: [[1, 1, 'blue'], [1, 2, 'blue'], [2, 1, 'blue'], [2, 2, 'blue'], [1, 3, 'yellow']] },
    ]);
    const baseBefore = layered.layers!.find((l) => l.id === 'base')!.cells.map((row) => [...row]);
    const topBefore = layered.layers!.find((l) => l.id === 'top')!.cells.map((row) => [...row]);
    const out = applyOps(layered, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 2, col2: 3, factor: 0.5, toNewLayer: true }]);
    expect(out.width).toBe(8);
    expect(out.height).toBe(6);
    expect(out.layers).toHaveLength(3);
    expect(out.layers!.find((l) => l.id === 'base')!.cells).toEqual(baseBefore);
    expect(out.layers!.find((l) => l.id === 'top')!.cells).toEqual(topBefore);
    const added = out.layers!.find((l) => l.id === out.activeLayerId)!;
    expect(added.name).toBe('Halve selection');
    expect(added.cells[0]!.slice(0, 4)).toEqual([4, 2, -1, -1]); // blue + yellow samples
    expect(added.cells[1]!.slice(0, 4)).toEqual([-1, -1, -1, -1]); // no leftover clearing; new layer only has result
  });

  test('scaleRegion halving edits only the target layer and leaves other layers untouched', () => {
    const layered = applyOps(makeDoc(), [
      { type: 'set', cells: [[1, 1, 'red'], [2, 2, 'green']] },
      { type: 'layerAdd', id: 'top', name: 'Top' },
      { type: 'set', cells: [[1, 1, 'blue'], [1, 2, 'blue'], [2, 1, 'blue'], [2, 2, 'blue'], [1, 3, 'yellow']] },
    ]);
    const baseBefore = layered.layers!.find((l) => l.id === 'base')!.cells.map((row) => [...row]);
    const out = applyOps(layered, [{ type: 'scaleRegion', row1: 1, col1: 1, row2: 2, col2: 3, factor: 0.5 }]);
    expect(out.width).toBe(8);
    expect(out.height).toBe(6);
    expect(out.layers!.find((l) => l.id === 'base')!.cells).toEqual(baseBefore);
    const top = out.layers!.find((l) => l.id === 'top')!.cells;
    expect(top[0]!.slice(0, 4)).toEqual([4, 2, -1, -1]);
    expect(top[1]!.slice(0, 4)).toEqual([-1, -1, -1, -1]);
    // The cleared top-left cell reveals the untouched base layer below it.
    expect(out.cells[1]![1]).toBe(3);
  });

  test('rotateRegion rotates cw/ccw, preserves data over 4 turns and clips at edges', () => {
    const doc = makeDoc(); // 8x6
    const base = applyOps(doc, [
      { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue'], [1, 3, 'yellow'], [2, 1, 'green'], [2, 3, 'purple']] },
    ]);
    const cw = applyOps(base, [{ type: 'rotateRegion', row1: 1, col1: 1, row2: 2, col2: 3, direction: 'cw' }]);
    // 2x3 → 3x2: [G R / . B / P Y]
    expect(cw.cells[0]!.slice(0, 3)).toEqual([3, 0, -1]);
    expect(cw.cells[1]!.slice(0, 3)).toEqual([-1, 4, -1]);
    expect(cw.cells[2]!.slice(0, 3)).toEqual([5, 2, -1]);

    const ccw = applyOps(base, [{ type: 'rotateRegion', row1: 1, col1: 1, row2: 2, col2: 3, direction: 'ccw' }]);
    // 2x3 → 3x2: [Y P / B . / R G]
    expect(ccw.cells[0]!.slice(0, 3)).toEqual([2, 5, -1]);
    expect(ccw.cells[1]!.slice(0, 3)).toEqual([4, -1, -1]);
    expect(ccw.cells[2]!.slice(0, 3)).toEqual([0, 3, -1]);

    let round = base;
    let rh = 2;
    let rw = 3;
    for (let i = 0; i < 4; i++) {
      round = applyOps(round, [{ type: 'rotateRegion', row1: 1, col1: 1, row2: rh, col2: rw, direction: 'cw' }]);
      [rh, rw] = [rw, rh];
    }
    expect(round.cells).toEqual(base.cells);

    // 2x3 block at bottom-right: cw rotation becomes 3x2 and rows are clipped
    const edge = applyOps(doc, [
      { type: 'set', cells: [[5, 4, 'red'], [5, 6, 'yellow'], [6, 4, 'green']] },
      { type: 'rotateRegion', row1: 5, col1: 4, row2: 6, col2: 6, direction: 'cw' },
    ]);
    expect(edge.cells[4]![3]).toBe(3); // green → (5,4)
    expect(edge.cells[4]![4]).toBe(0); // red → (5,5)
    expect(edge.cells[5]![3]).toBe(-1); // empty row dropped/kept as empty
    expect(edge.cells.flat().filter((v) => v >= 0)).toHaveLength(2); // yellow's new position is off-grid
    expect(() => applyOps(base, [{ type: 'rotateRegion', row1: 1, col1: 1, row2: 2, col2: 2, direction: 'upside-down' as never }])).toThrow(ChartError);
  });

  test('resize with offsets adds/removes space and crops', () => {
    const doc = makeDoc(); // 8x6
    const base = applyOps(doc, [{ type: 'set', cells: [[1, 1, 'red'], [6, 8, 'blue'], [2, 3, 'green']] }]);

    // add 2 columns on the left → old (1,1) becomes (1,3)
    const left = applyOps(base, [{ type: 'resize', width: 10, height: 6, offsetCol: 2 }]);
    expect(left.width).toBe(10);
    expect(left.cells[0]![2]).toBe(0);
    expect(left.cells[0]![0]).toBe(-1);
    expect(left.cells[5]![9]).toBe(4);

    // add 1 row above → old content moves down one row
    const above = applyOps(base, [{ type: 'resize', width: 8, height: 7, offsetRow: 1 }]);
    expect(above.cells[1]![0]).toBe(0);
    expect(above.cells[0]!.every((v) => v === -1)).toBe(true);

    // remove the top row and left column → 7x5 with offsets -1,-1
    const cropped = applyOps(base, [{ type: 'resize', width: 7, height: 5, offsetRow: -1, offsetCol: -1 }]);
    expect(cropped.width).toBe(7);
    expect(cropped.height).toBe(5);
    expect(cropped.cells[0]![1]).toBe(3); // green was (2,3) → (1,2)
    expect(cropped.cells[4]![6]).toBe(4); // blue was (6,8) → (5,7)
    expect(cropped.cells[0]![0]).toBe(-1); // red was cropped away

    // crop to a selection: rows 2..6, cols 3..8 → 6x5
    const selCrop = applyOps(base, [{ type: 'resize', width: 6, height: 5, offsetRow: -1, offsetCol: -2 }]);
    expect(selCrop.cells[0]![0]).toBe(3); // green at new (1,1)
    expect(selCrop.cells[4]![5]).toBe(4); // blue at new (5,6)

    // pad on both sides at once
    const padded = applyOps(base, [{ type: 'resize', width: 10, height: 8, offsetRow: 1, offsetCol: 1 }]);
    expect(padded.cells[1]![1]).toBe(0);
    expect(padded.cells[6]![8]).toBe(4);
    expect(padded.cells[0]!.every((v) => v === -1)).toBe(true);
  });

  test('swapColors swaps cell assignments of two palette colors', () => {
    const doc = makeDoc();
    const out = applyOps(doc, [
      { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue'], [1, 3, 'green'], [2, 1, 'blue']] },
      { type: 'swapColors', a: 'red', b: 'blue' },
    ]);
    // palette pixel: red=0 green=3 blue=4
    expect(out.cells[0]!.slice(0, 3)).toEqual([4, 0, 3]);
    expect(out.cells[1]![0]).toBe(0);
    const same = applyOps(out, [{ type: 'swapColors', a: 'red', b: 'red' }]);
    expect(same.cells).toEqual(out.cells);
    expect(() => applyOps(doc, [{ type: 'swapColors', a: 'red', b: 'nope' }])).toThrow(ChartError);
  });

  test('input doc is not mutated and unknown ops fail', () => {
    const doc = makeDoc();
    const copy = JSON.stringify(doc);
    applyOps(doc, [{ type: 'set', cells: [[1, 1, 'red']] }]);
    expect(JSON.stringify(doc)).toBe(copy);
    expect(() => applyOps(doc, [{ type: 'sparkle' } as never])).toThrow(/Unknown op type/);
    expect(() => applyOps(doc, 'nope' as never)).toThrow(ChartError);
  });
});

describe('stats, ascii, instructions', () => {
  test('stats and ascii map', () => {
    let doc = makeDoc();
    doc = applyOps(doc, [{ type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue'], [2, 2, 'blue']] }]);
    const stats = computeStats(doc);
    expect(stats.totalCells).toBe(48);
    expect(stats.filledCells).toBe(3);
    expect(stats.colorsUsed).toBe(2);
    expect(stats.palette.find((c) => c.id === 'blue')!.count).toBe(2);
    const ascii = chartToAscii(doc);
    expect(ascii).toContain('RB......');
    expect(ascii).toContain('.B......');
    expect(ascii).toContain('Legend:');
  });

  test('instructions include runs, legend and notes', () => {
    let doc = makeDoc();
    // Row 1 is the bottom row (Stitch Fiddle numbering), which is internal row 6 of this 8x6 grid.
    doc = applyOps(doc, [{ type: 'set', cells: [[6, 3, 'red'], [6, 4, 'red'], [6, 5, 'blue']] }]);
    const ins = generateInstructions(doc);
    expect(ins.totalStitches).toBe(3);
    expect(ins.rows[0]!.text).toBe('2 empty, 2 Red (R), 1 Blue (B), 3 empty');
    expect(ins.rows[0]!.stitches).toBe(3);
    const md = instructionsToMarkdown(ins);
    expect(md).toContain('# Test');
    expect(md).toContain('| R | Red | #e53935 | 2 |');
    const txt = instructionsToText(ins);
    expect(txt).toContain('Row 1: 2 empty, 2 Red (R), 1 Blue (B), 3 empty');
  });
});

describe('rendering', () => {
  test('svg and png render', () => {
    let doc = makeDoc();
    doc = applyOps(doc, [
      { type: 'rect', row1: 2, col1: 2, row2: 4, col2: 5, color: 'blue' },
      { type: 'set', cells: [[3, 3, 'yellow']] },
    ]);
    const svg = renderChartSVG(doc, { cellSize: 20, showTitle: true });
    expect(svg).toContain('<svg');
    expect(svg).toContain('#1e88e5');
    expect(svg).toContain('Test');
    const png = renderChartPNG(doc, { cellSize: 20 });
    expect(png[0]).toBe(0x89);
    expect(png[1]).toBe(0x50);
    expect(png[2]).toBe(0x4e);
    expect(png[3]).toBe(0x47);
    expect(png.length).toBeGreaterThan(500);
  });

  test('page planning and split rendering keep global coordinates', () => {
    const layout = planPages(8, 6, 5, 4);
    expect(layout.colPages).toBe(2);
    expect(layout.rowPages).toBe(2);
    expect(layout.totalPages).toBe(4);
    expect(layout.pages[0]).toMatchObject({ page: 1, rowStart: 1, rowEnd: 4, colStart: 1, colEnd: 5 });
    expect(layout.pages[3]).toMatchObject({ page: 4, rowStart: 5, rowEnd: 6, colStart: 6, colEnd: 8 });
    expect(pageLabelOf(layout.pages[3]!, { width: 8, height: 6 })).toBe('Page 4 of 4 · Rows 1–2 · Cols 1–3');

    let doc = makeDoc();
    doc = applyOps(doc, [{ type: 'set', cells: [[6, 8, 'blue']] }]);
    const page = layout.pages[3]!;
    const svg = renderChartSVG(doc, {
      cellSize: 20,
      showTitle: true,
      slice: { rowStart: page.rowStart, rowEnd: page.rowEnd, colStart: page.colStart, colEnd: page.colEnd },
      pageLabel: pageLabelOf(page, { width: 8, height: 6 }),
    });
    expect(svg).toContain('Page 4 of 4 · Rows 1–2 · Cols 1–3');
    expect(svg).toContain('>2</text>');
    expect(svg).toContain('>3</text>');
    expect(svg).toContain('#1e88e5');
    expect(svg).toContain('Blue · 1');
  });

  test('border and grid render options are customizable', () => {
    const doc = makeDoc();
    const light = renderChartSVG(doc, { borderOpacity: 0.1, borderWidth: 1, gridOpacity: 0 });
    expect(light).not.toContain('<line');
    expect(light).toContain('stroke-opacity="0.1" stroke-width="1"');

    const bold = renderChartSVG(doc, { borderOpacity: 1, borderWidth: 4, gridOpacity: 2 });
    expect(bold).toContain('<line');
    expect(bold).toContain('stroke-opacity="1" stroke-width="4"');
  });

  test('custom grid color and auto-contrast over dark cells', () => {
    const doc = createChartDoc({
      craft: 'pixel',
      width: 4,
      height: 2,
      palette: [
        { id: 'ink', name: 'Ink', hex: '#111111', symbol: 'I' },
        { id: 'paper', name: 'Paper', hex: '#ffffff', symbol: 'P' },
      ],
      rows: ['IIPP', 'IIPP'],
    });
    const colored = renderChartSVG(doc, { gridColor: '#ff3366', gridOpacity: 1, showLegend: false, showNumbers: false });
    expect(colored).toContain('stroke="#ff3366"');
    expect(colored).not.toContain('stroke="#ffffff"');

    const contrast = renderChartSVG(doc, { gridColor: '#ff3366', gridContrast: true, gridOpacity: 1, showLegend: false, showNumbers: false });
    // Vertical line inside the dark region switches to white; the horizontal split uses both.
    expect(contrast).toContain('stroke="#ffffff"');
    expect(contrast).toContain('stroke="#ff3366"');
    // Light grid segments get an opacity boost for legibility.
    expect(contrast).toContain('stroke-opacity="0.12"');
    // Default black grid on the same chart also auto-switches to white over the dark half.
    const auto = renderChartSVG(doc, { gridContrast: true, gridOpacity: 1, showLegend: false, showNumbers: false });
    expect(auto).toContain('stroke="#ffffff"');
    expect(auto).toContain('stroke="#000000"');
    // Stitch Fiddle layout passes manual/contrast grid colors through per cell.
    const fiddle = renderChartSVG(doc, { layout: 'stitchfiddle', gridColor: '#ff3366', gridContrast: true });
    expect(fiddle).toContain('stroke="#ff3366"');
    expect(fiddle).toContain('stroke="#ffffff"');
    // PDF accepts the same options without breaking.
    expect(renderChartPDF(doc, { gridColor: '#ff3366', gridContrast: true }).length).toBeGreaterThan(400);
  });
});

describe('image import helpers', () => {
  function makeImage(width: number, height: number, painter: (cx: number, cy: number, x: number, y: number) => number[]): RgbaImage {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const [r, g, b, a = 255] = painter(x, y, x, y);
        data[i] = r!;
        data[i + 1] = g!;
        data[i + 2] = b!;
        data[i + 3] = a!;
      }
    }
    return { width, height, data };
  }

  test('createChartDoc supports cells matrix and symbol-grid rows', () => {
    const fromRows = createChartDoc({
      craft: 'pixel',
      palette: [
        { name: 'Tan', hex: '#d2a679', symbol: 'T' },
        { name: 'Brown', hex: '#5b3a29', symbol: 'D' },
      ],
      rows: ['DD..', 'DTTD', '.TT.'],
    });
    expect(fromRows.width).toBe(4);
    expect(fromRows.height).toBe(3);
    expect(fromRows.cells[0]).toEqual([1, 1, -1, -1]);
    expect(fromRows.cells[1]).toEqual([1, 0, 0, 1]);
    expect(fromRows.palette.map((c) => c.symbol)).toEqual(['T', 'D']);

    const fromCells = createChartDoc({ craft: 'pixel', width: 2, height: 2, cells: [[0, -1], [-1, 4]] });
    expect(fromCells.cells[1]).toEqual([-1, 4]);

    // mapping can reference palette ids or hex, and can make chars empty.
    const mapped = createChartDoc({ craft: 'pixel', rows: ['xA', 'A.'], mapping: { x: 'red', A: null } });
    expect(mapped.cells[0]).toEqual([0, -1]);
    expect(mapped.cells[1]).toEqual([-1, -1]);
  });

  test('symbol grids reject ragged rows, bad symbols and mismatched dimensions', () => {
    const palette = finalizePalette([{ name: 'Red', hex: '#ff0000', symbol: 'R' }]);
    expect(() => parseSymbolRows(['RR', 'R'], palette)).toThrow(/row 2 has 1 columns/);
    expect(() => parseSymbolRows(['RZ'], palette)).toThrow(/row 1, col 2/);
    expect(() => parseSymbolRows([], palette)).toThrow(/non-empty/);
    expect(() => createChartDoc({ craft: 'pixel', rows: ['RRR'], width: 2 })).toThrow(/Symbol grid is 3x1/);
    expect(() => createChartDoc({ craft: 'pixel', rows: ['RR'], cells: [[0]] })).toThrow(/not both/);
    expect(() => createChartDoc({ craft: 'pixel', cells: [[0, 99]] })).toThrow(/not valid/);
    expect(() => createChartDoc({ craft: 'pixel', cells: [[0, 1], [0]] })).toThrow(/cells row 2 must have exactly 2 columns/);
  });

  test('detectGrid finds fractional pitch, offsets and clean pixel grids', () => {
    const pitch = 482 / 50;
    const img = makeImage(482, 300, (x, y) => {
      const cx = Math.floor(x / pitch);
      const cy = Math.floor(y / pitch);
      if (cx >= 10 && cx < 40 && cy >= 5 && cy < 25) {
        if ((cx + cy) % 3 === 0) return [200, 50, 50];
        return cx % 2 === 0 ? [40, 90, 160] : [230, 200, 100];
      }
      return [245, 240, 230];
    });
    const grid = detectGrid(img);
    expect(grid.cols).toBe(50);
    expect(grid.rows).toBe(31);
    expect(grid.cellWidth).toBeCloseTo(pitch, 1);
    expect(grid.cellHeight).toBeCloseTo(pitch, 1);
    expect(grid.offsetX).toBeLessThan(1.5);
    expect(grid.offsetY).toBeLessThan(1.5);

    const clean = makeImage(64, 42, (x, y) => {
      const cx = Math.floor(x / 10);
      const cy = Math.floor(y / 10);
      if (cx >= 1 && cx <= 5 && cy >= 1 && cy <= 3) return (cx + cy) % 2 === 0 ? [255, 0, 0] : [0, 200, 0];
      return [255, 255, 255];
    });
    const cleanGrid = detectGrid(clean);
    expect(cleanGrid).toMatchObject({ cols: 6, rows: 4, offsetX: 0, offsetY: 0 });
    expect(cleanGrid.cellWidth).toBeCloseTo(10, 1);
    expect(cleanGrid.cellHeight).toBeCloseTo(10, 1);
  });

  test('clarity merges subtle gradients in grid and generic imports', () => {
    const grid = { offsetX: 0, offsetY: 0, cellWidth: 10, cellHeight: 10, cols: 4, rows: 4 };
    const gradientGrid = makeImage(40, 40, (x, y) => {
      const cell = (Math.floor(x / 10) + Math.floor(y / 10)) % 2;
      return cell === 0 ? [210, 60, 50] : [240, 85, 75];
    });
    const sharp = analyzeImage(gradientGrid, { grid, sample: 'center', maxColors: 4, background: 'none', clarity: 0 });
    const cleaned = analyzeImage(gradientGrid, { grid, sample: 'center', maxColors: 4, background: 'none', clarity: 100 });
    expect(sharp.palette.length).toBe(2);
    expect(cleaned.palette.length).toBe(1);

    const gradientPhoto = makeImage(20, 20, (x) => (x < 10 ? [100, 120, 140] : [116, 132, 150]));
    const genericSharp = convertGenericImage(gradientPhoto, { targetWidth: 4, targetHeight: 4, maxColors: 6, background: 'none', clarity: 0 });
    const genericCleaned = convertGenericImage(gradientPhoto, { targetWidth: 4, targetHeight: 4, maxColors: 6, background: 'none', clarity: 100 });
    expect(genericSharp.palette.length).toBe(2);
    expect(genericCleaned.palette.length).toBe(1);
  });

  test('clarity collapses smooth shading gradients while preserving crisp accents and distinct hues', () => {
    // 40x40 image: smooth blue shading gradient across X + crisp ~1.5% red motif dot.
    const shadedWithAccent = makeImage(40, 40, (x, y) => {
      if (x >= 30 && x < 34 && y >= 17 && y < 23) return [225, 36, 48];
      const t = x / 39;
      return [
        Math.round(28 + t * 90),
        Math.round(62 + t * 95),
        Math.round(135 + t * 95),
      ];
    });
    const grid = { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: 40, rows: 40 };
    const gridRaw = analyzeImage(shadedWithAccent, { grid, sample: 'center', maxColors: 10, background: 'none', clarity: 0 });
    const gridSmooth = analyzeImage(shadedWithAccent, { grid, sample: 'center', maxColors: 10, background: 'none', clarity: 85 });
    expect(gridSmooth.palette.length).toBeLessThan(gridRaw.palette.length);
    expect(gridSmooth.palette.some((c) => {
      const n = Number.parseInt(c.hex.slice(1), 16);
      const r = (n >> 16) & 255;
      const b = n & 255;
      return r > 180 && b < 80;
    })).toBe(true);

    const genericRaw = convertGenericImage(shadedWithAccent, { targetWidth: 40, targetHeight: 40, maxColors: 10, background: 'none', clarity: 0 });
    const genericSmooth = convertGenericImage(shadedWithAccent, { targetWidth: 40, targetHeight: 40, maxColors: 10, background: 'none', clarity: 85 });
    expect(genericSmooth.palette.length).toBeLessThan(genericRaw.palette.length);
    expect(genericSmooth.palette.some((c) => {
      const n = Number.parseInt(c.hex.slice(1), 16);
      const r = (n >> 16) & 255;
      const b = n & 255;
      return r > 180 && b < 80;
    })).toBe(true);

    // Multi-hue gradient (red -> yellow -> blue) must not collapse distinct hues into one muddy color at clarity 100.
    const rainbow = makeImage(36, 12, (x) => {
      const t = x / 35;
      if (t < 0.5) {
        const u = t * 2;
        return [230, Math.round(50 + u * 165), Math.round(60 + u * 10)];
      }
      const u = (t - 0.5) * 2;
      return [Math.round(230 - u * 185), Math.round(215 - u * 105), Math.round(70 + u * 145)];
    });
    const rainbowClean = convertGenericImage(rainbow, { targetWidth: 18, targetHeight: 6, maxColors: 8, background: 'none', clarity: 100 });
    expect(rainbowClean.palette.length).toBeGreaterThanOrEqual(3);
  });

  test('refineGridFromSampleBox derives cell pitch from a multi-cell reference box', () => {
    const img = makeImage(100, 80, (x, y) => ((Math.floor(x / 10) + Math.floor(y / 10)) % 2 === 0 ? [255, 0, 0] : [0, 0, 255]));
    const fromArea = refineGridFromSampleBox(img, { x: 20, y: 30, width: 40, height: 20 }, { snap: false, cols: 4, rows: 2 });
    expect(fromArea.snapped).toBe(false);
    expect(fromArea.grid.cellWidth).toBeCloseTo(10, 5);
    expect(fromArea.grid.cellHeight).toBeCloseTo(10, 5);
    expect(fromArea.grid.cols).toBe(10);
    expect(fromArea.grid.rows).toBe(8);
    expect(fromArea.grid.offsetX).toBe(0);
    expect(fromArea.grid.offsetY).toBe(0);

    // 40px wide box over 3 columns => 13.333px cells.
    const thirds = refineGridFromSampleBox(img, { x: 0, y: 0, width: 40, height: 40 }, { snap: false, cols: 3, rows: 4 });
    expect(thirds.grid.cellWidth).toBeCloseTo(40 / 3, 4);
    expect(thirds.grid.cellHeight).toBeCloseTo(10, 4);
  });

  test('analyzeImage detects palette, removes background and samples cells', () => {
    const img = makeImage(80, 40, (x, y) => {
      const cx = Math.floor(x / 10);
      const cy = Math.floor(y / 10);
      if (cx >= 1 && cx <= 5 && cy >= 1 && cy <= 3) return (cx + cy) % 2 === 0 ? [210, 60, 50] : [40, 80, 170];
      return [250, 250, 250];
    });
    const result = analyzeImage(img, { maxColors: 4, sample: 'majority' });
    expect(result.width).toBe(8);
    expect(result.height).toBe(4);
    expect(result.background).toBe('#fafafa');
    expect(result.palette.map((c) => c.hex)).toContain('#d23c32');
    expect(result.palette.map((c) => c.hex)).toContain('#2850aa');
    expect(result.stats.filledCells).toBe(15);
    expect(result.symbolRows[0]).toBe('........');
    expect(result.cells[1]![1]).toBeGreaterThanOrEqual(0);
    expect(result.cells[0]![0]).toBe(-1);
    expect(result.stats.colorCounts.reduce((a, b) => a + b, 0)).toBe(15);

    // Keep background => whole grid filled, background becomes a palette color.
    const kept = analyzeImage(img, { maxColors: 4, background: 'none' });
    expect(kept.stats.filledCells).toBe(32);
    expect(kept.background).toBeNull();

    // Transparent pixels are always empty; explicit crop shifts the analysis region.
    const crop = analyzeImage(
      makeImage(40, 20, (x) => (x < 20 ? [255, 0, 0, 255] : [0, 0, 0, 0])),
      { crop: { x: 20, y: 0, width: 20, height: 20 }, sample: 'center' },
    );
    expect(crop.stats.filledCells).toBe(0);
  });

  test('analyzeImage supports center vs majority sampling, target palettes and custom background', () => {
    // Each 10px cell is 60% red, 40% blue (left half-ish) so center hits red while majority also red;
    // build a cell that is 40% red near the center and 60% blue around edges to differentiate.
    const img = makeImage(40, 40, (x, y) => {
      const lx = x % 10;
      const ly = y % 10;
      // Center 3x3 is red, the surrounding 91 pixels are blue.
      if (lx >= 4 && lx <= 6 && ly >= 4 && ly <= 6) return [255, 0, 0];
      return [0, 0, 255];
    });
    const center = analyzeImage(img, { grid: { offsetX: 0, offsetY: 0, cellWidth: 10, cellHeight: 10, cols: 4, rows: 4 }, sample: 'center', maxColors: 2, background: 'none' });
    const majority = analyzeImage(img, { grid: { offsetX: 0, offsetY: 0, cellWidth: 10, cellHeight: 10, cols: 4, rows: 4 }, sample: 'majority', maxColors: 2, background: 'none' });
    const red = (a: typeof center) => a.palette.findIndex((c) => c.hex === '#ff0000');
    const blue = (a: typeof center) => a.palette.findIndex((c) => c.hex === '#0000ff');
    expect(center.cells[0]![0]).toBe(red(center));
    expect(majority.cells[0]![0]).toBe(blue(majority));

    // Quantize into a fixed target palette, preserving ids/symbols/names and unused colors.
    const targetPalette = [
      { id: 'crimson', name: 'Crimson', hex: '#ff0000', symbol: 'C' },
      { id: 'navy', name: 'Navy', hex: '#0000ff', symbol: 'N' },
      { id: 'unused', name: 'Unused', hex: '#00ff00', symbol: 'U' },
    ];
    const gridSpec = { offsetX: 0, offsetY: 0, cellWidth: 10, cellHeight: 10, cols: 4, rows: 4 };
    const quantized = analyzeImage(img, { grid: gridSpec, sample: 'center', palette: targetPalette, background: '#0000ff', backgroundTolerance: 30 });
    expect(quantized.palette.map((c) => c.id)).toEqual(['crimson', 'navy', 'unused']);
    expect(quantized.background).toBe('#0000ff');
    // Centers are red, so they survive even when the surrounding blue is removed as background.
    expect(quantized.cells[0]![0]).toBe(0);
    // With majority sampling the blue background dominates every cell and they all become empty.
    const majorityBg = analyzeImage(img, { grid: gridSpec, sample: 'majority', palette: targetPalette, background: '#0000ff', backgroundTolerance: 30 });
    expect(majorityBg.cells[0]![0]).toBe(-1);
    expect(majorityBg.stats.filledCells).toBe(0);

    // convert color naming and crop/grid alias helpers
    expect(describeColor('#ffffff')).toBe('White');
    expect(describeColor('#d23c32')).toBe('Red');
    expect(gridFromInput({ width: 50, height: 20, offsetX: 1 })).toEqual({ cols: 50, rows: 20, offsetX: 1 });
    const cropped = cropRgba(img, { x: 10, y: 10, width: 20, height: 10 });
    expect(cropped.width).toBe(20);
    expect(cropped.height).toBe(10);
  });

  test('parseSvgGrid reads Stitch Fiddle Grid rects directly and merges near-identical fills', () => {
    const svg = `<?xml version="1.0" encoding="utf-8" ?>
      <svg xmlns="http://www.w3.org/2000/svg" width="230" height="134" viewBox="0 0 230 134">
        <title>Purple sun test</title>
        <g id="Grid">
          <rect x="50" y="33.344" width="50" height="33.344" fill="#a114f0" stroke="#dddddd"/>
          <rect x="100" y="33.344" width="50" height="33.344" fill="#9900ff" stroke="#dddddd"/>
          <rect x="150" y="33.344" width="50" height="33.344" fill="#a114f0" stroke="#dddddd"/>
          <rect x="50" y="66.688" width="50" height="33.344" fill="#f8e642" stroke="#dddddd"/>
          <rect x="100" y="66.688" width="50" height="33.344" fill="none" stroke="#dddddd"/>
          <rect x="150" y="66.688" width="50" height="33.344" fill="#fae743" stroke="#dddddd"/>
        </g>
        <g id="Grid_line_highlights"><line x1="50" y1="66.688" x2="200" y2="66.688" stroke="#000000"/></g>
        <g id="Ruler_numbers"><text x="75" y="20">3</text><text x="75" y="120">2</text></g>
      </svg>`;
    const result = parseSvgGrid(svg);
    expect(result.width).toBe(3);
    expect(result.height).toBe(2);
    expect(result.title).toBe('Purple sun test');
    expect(result.grid).toEqual({ offsetX: 50, offsetY: 33.344, cellWidth: 50, cellHeight: 33.344, cols: 3, rows: 2 });
    expect(result.palette.map((c) => c.hex)).toEqual(['#a114f0', '#f8e642']);
    expect(result.stats).toMatchObject({ totalCells: 6, filledCells: 5, emptyCells: 1, colorsUsed: 2 });
    expect(result.cells[0]).toEqual([0, 0, 0]);
    expect(result.cells[1]).toEqual([1, -1, 1]);
    expect(result.symbolRows).toHaveLength(2);
    expect(result.background).toBeNull();

    // Quantize into a target palette + reject non-grid SVG.
    const quantized = parseSvgGrid(svg, { palette: [{ name: 'Ink', hex: '#000000' }, { name: 'Gold', hex: '#ffcc00' }] });
    expect(quantized.palette.map((c) => c.id)).toEqual(['ink', 'gold']);
    expect(quantized.cells[0]).toEqual([0, 0, 0]);
    expect(quantized.cells[1]).toEqual([1, -1, 1]);
    expect(() => parseSvgGrid('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>')).toThrow(/Grid/);
  });

  test('Stitch Fiddle-layout SVG export round-trips through parseSvgGrid', () => {
    const doc = makeDoc();
    doc.title = 'Round <trip>';
    doc.cells[0]![0] = 0;
    doc.cells[0]![2] = 4;
    doc.cells[5]![7] = 2;
    const svg = renderChartSVG(doc, { layout: 'stitchfiddle', cellSize: 32 });
    expect(svg).toContain('<g id="Grid">');
    expect(svg).toContain('<g id="Ruler_numbers">');
    expect(svg).toContain('fill="none"');
    const parsed = parseSvgGrid(svg);
    expect(parsed.width).toBe(8);
    expect(parsed.height).toBe(6);
    expect(parsed.title).toBe('Round <trip>');
    expect(new Set(parsed.palette.map((c) => c.hex))).toEqual(new Set(['#e53935', '#1e88e5', '#fdd835']));
    for (let r = 0; r < doc.height; r++) {
      for (let c = 0; c < doc.width; c++) {
        const expected = doc.cells[r]![c]!;
        const actual = parsed.cells[r]![c]!;
        expect(actual < 0 ? null : parsed.palette[actual]!.hex).toBe(expected < 0 ? null : doc.palette[expected]!.hex);
      }
    }
  });
});

describe('layers', () => {
  test('charts start with a Base layer and drawing targets the active layer', () => {
    const doc = makeDoc();
    expect(doc.layers).toHaveLength(1);
    expect(doc.activeLayerId).toBe('base');
    expect(doc.layers![0]).toMatchObject({ id: 'base', name: 'Base', visible: true, locked: false });

    const out = applyOps(doc, [
      { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'red']] },
      { type: 'layerAdd', id: 'detail', name: 'Detail' },
      { type: 'set', cells: [[1, 1, 'blue']] },
    ]);
    expect(out.activeLayerId).toBe('detail');
    expect(out.layers).toHaveLength(2);
    expect(out.layers![0]!.cells[0]![0]).toBe(0); // red kept on Base
    expect(out.layers![0]!.cells[0]![1]).toBe(0);
    expect(out.layers![1]!.cells[0]![0]).toBe(4); // blue on Detail
    // composite: top non-empty cell wins, transparent top falls through to Base
    expect(out.cells[0]![0]).toBe(4);
    expect(out.cells[0]![1]).toBe(0);
  });

  test('visibility and reorder drive the flattened composite', () => {
    const withLayers = applyOps(makeDoc(), [
      { type: 'layerAdd', id: 'top', name: 'Top' },
      { type: 'set', cells: [[1, 1, 'blue']] },
      { type: 'layerAdd', id: 'mid', name: 'Mid' },
      { type: 'set', cells: [[1, 1, 'green']] },
    ]);
    expect(withLayers.cells[0]![0]).toBe(3); // mid is above top because added later
    const hidden = applyOps(withLayers, [{ type: 'layerUpdate', id: 'mid', visible: false }]);
    expect(hidden.cells[0]![0]).toBe(4); // falls through to top
    const reordered = applyOps(hidden, [
      { type: 'layerUpdate', id: 'mid', visible: true },
      { type: 'layerReorder', id: 'mid', toIndex: 0 },
    ]);
    expect(reordered.layers!.map((l) => l.id)).toEqual(['mid', 'base', 'top']);
    expect(reordered.cells[0]![0]).toBe(4); // top now above mid
  });

  test('locked and hidden layers reject edits, allLayers bypasses targeting', () => {
    const base = applyOps(makeDoc(), [
      { type: 'layerAdd', id: 'top', name: 'Top' },
      { type: 'set', cells: [[1, 1, 'blue']] },
      { type: 'layerUpdate', id: 'top', locked: true },
    ]);
    expect(() => applyOps(base, [{ type: 'set', cells: [[1, 2, 'red']] }])).toThrow(/locked/);
    expect(() => applyOps(base, [{ type: 'set', layerId: 'base', cells: [[1, 2, 'red']] }])).not.toThrow();
    const unlocked = applyOps(base, [{ type: 'layerUpdate', id: 'top', locked: false }]);
    const hidden = applyOps(unlocked, [{ type: 'layerUpdate', id: 'top', visible: false }]);
    expect(() => applyOps(hidden, [{ type: 'set', layerId: 'top', cells: [[1, 2, 'red']] }])).toThrow(/hidden/);
    // allLayers moves both Base and Top
    const both = applyOps(unlocked, [
      { type: 'set', layerId: 'base', cells: [[2, 2, 'red']] },
      { type: 'moveRegion', row1: 1, col1: 1, row2: 2, col2: 2, dRow: 1, dCol: 1, allLayers: true },
    ]);
    expect(both.layers!.find((l) => l.id === 'base')!.cells[2]![2]).toBe(0);
    expect(both.layers!.find((l) => l.id === 'top')!.cells[1]![1]).toBe(4);
    expect(both.cells[1]![1]).toBe(4);
    expect(both.cells[2]![2]).toBe(0);
  });

  test('canvas ops, palette removal and layer lifecycle apply consistently', () => {
    const doc = applyOps(makeDoc(), [
      { type: 'set', cells: [[1, 1, 'red']] },
      { type: 'layerDuplicate', id: 'base', name: 'Copy' },
      { type: 'set', cells: [[1, 2, 'blue']] },
    ]);
    expect(doc.layers).toHaveLength(2);
    expect(doc.activeLayerId).toBe(doc.layers![1]!.id);
    expect(doc.layers!.map((l) => l.name)).toEqual(['Base', 'Copy']);

    const shifted = applyOps(doc, [{ type: 'shift', dRow: 1, dCol: 1 }]);
    expect(shifted.layers![0]!.cells[1]![1]).toBe(0);
    expect(shifted.layers![1]!.cells[1]![2]).toBe(4);

    const resized = applyOps(shifted, [{ type: 'resize', width: 4, height: 3 }]);
    expect(resized.layers!.every((l) => l.cells.length === 3 && l.cells[0]!.length === 4)).toBe(true);

    const removedColor = applyOps(resized, [{ type: 'paletteRemove', id: 'red' }]);
    expect(removedColor.layers![0]!.cells[1]![1]).toBe(-1); // red cells cleared
    expect(removedColor.layers![1]!.cells[1]![2]).toBe(3); // blue index shifted down
    expect(removedColor.cells[1]![2]).toBe(3);

    const renamed = applyOps(doc, [{ type: 'layerRename', id: 'base', name: 'Background' }]);
    expect(renamed.layers![0]!.name).toBe('Background');

    const activated = applyOps(renamed, [{ type: 'layerActivate', id: 'base' }]);
    expect(activated.activeLayerId).toBe('base');

    const removed = applyOps(activated, [{ type: 'layerRemove', id: doc.layers![1]!.id }]);
    expect(removed.layers).toHaveLength(1);
    expect(removed.activeLayerId).toBe('base');
    expect(() => applyOps(removed, [{ type: 'layerRemove', id: 'base' }])).toThrow(/at least one layer/);
  });

  test('old charts without layers are treated as a single Base layer', () => {
    const legacy = { ...makeDoc() };
    delete legacy.layers;
    delete legacy.activeLayerId;
    const out = applyOps(legacy, [{ type: 'set', cells: [[1, 1, 'red']] }, { type: 'layerAdd', name: 'Top' }]);
    expect(out.layers).toHaveLength(2);
    expect(out.layers![0]!.id).toBe('base');
    expect(out.layers![0]!.cells[0]![0]).toBe(0);
    expect(out.activeLayerId).toBe(out.layers![1]!.id);
  });

  test('layers can be grouped, reassigned, renamed and ungrouped while staying contiguous', () => {
    const layered = applyOps(makeDoc(), [
      { type: 'layerAdd', id: 'a', name: 'A' },
      { type: 'layerAdd', id: 'b', name: 'B' },
      { type: 'layerAdd', id: 'c', name: 'C' },
      { type: 'layerGroupCreate', id: 'g', name: 'Letters', layerIds: ['a', 'c'] },
    ]);
    expect(layered.layerGroups).toEqual([{ id: 'g', name: 'Letters' }]);
    expect(layered.layers!.map((l) => l.id)).toEqual(['base', 'b', 'a', 'c']);
    expect(layered.layers!.find((l) => l.id === 'a')!.groupId).toBe('g');
    expect(layered.layers!.find((l) => l.id === 'c')!.groupId).toBe('g');
    expect(layered.layers!.find((l) => l.id === 'b')!.groupId).toBeUndefined();

    const assigned = applyOps(layered, [{ type: 'layerGroupAssign', id: 'g', layerIds: ['b'] }]);
    expect(assigned.layers!.map((l) => l.id)).toEqual(['base', 'b', 'a', 'c']);
    expect(assigned.layers!.find((l) => l.id === 'b')!.groupId).toBe('g');

    const added = applyOps(assigned, [{ type: 'layerAdd', id: 'd', name: 'D', groupId: 'g' }]);
    expect(added.layers!.map((l) => l.id)).toEqual(['base', 'b', 'a', 'c', 'd']);
    expect(added.layers!.find((l) => l.id === 'd')!.groupId).toBe('g');
    expect(added.activeLayerId).toBe('d');

    const duplicated = applyOps(added, [{ type: 'layerDuplicate', id: 'a' }]);
    expect(duplicated.layers!.find((l) => l.name === 'A copy')!.groupId).toBe('g');
    expect(duplicated.layers!.map((l) => l.id)).toEqual(['base', 'b', 'a', duplicated.activeLayerId!, 'c', 'd']);

    const renamed = applyOps(duplicated, [{ type: 'layerGroupRename', id: 'g', name: 'Type' }]);
    expect(renamed.layerGroups).toEqual([{ id: 'g', name: 'Type' }]);

    const unassigned = applyOps(renamed, [{ type: 'layerGroupUnassign', layerIds: ['b'] }]);
    expect(unassigned.layers!.find((l) => l.id === 'b')!.groupId).toBeUndefined();
    expect(unassigned.layerGroups).toEqual([{ id: 'g', name: 'Type' }]);

    const removed = applyOps(unassigned, [{ type: 'layerGroupRemove', id: 'g' }]);
    expect(removed.layerGroups).toBeUndefined();
    expect(removed.layers!.every((l) => !l.groupId)).toBe(true);

    // Ungrouping the last member via layer removal cleans up the group definition.
    const solo = applyOps(layered, [{ type: 'layerRemove', id: 'a' }, { type: 'layerRemove', id: 'c' }]);
    expect(solo.layerGroups).toBeUndefined();
    expect(solo.layers!.every((l) => l.groupId === undefined)).toBe(true);
  });

  test('layer group ops validate ids, preserve reorder boundaries and survive state resolution', () => {
    const layered = applyOps(makeDoc(), [
      { type: 'layerAdd', id: 'a', name: 'A' },
      { type: 'layerAdd', id: 'b', name: 'B' },
      { type: 'layerGroupCreate', id: 'g', name: 'Pair', layerIds: ['a', 'b'] },
    ]);
    expect(() => applyOps(layered, [{ type: 'layerGroupCreate', name: 'Again', layerIds: ['missing'] }])).toThrow(/Unknown layer/);
    expect(() => applyOps(layered, [{ type: 'layerGroupRename', id: 'nope', name: 'X' }])).toThrow(/Unknown layer group/);
    expect(() => applyOps(layered, [{ type: 'layerGroupAssign', id: 'g', layerIds: [] }])).toThrow(/non-empty/);
    expect(() => applyOps(layered, [{ type: 'layerAdd', groupId: 'nope' }])).toThrow(/Unknown layer group/);
    expect(() => applyOps(layered, [{ type: 'layerReorder', id: 'a', toIndex: 0 }])).toThrow(/split group/);

    const resolved = resolveChartLayers({
      cells: layered.cells,
      layers: layered.layers,
      layerGroups: layered.layerGroups,
      activeLayerId: 'a',
    });
    expect(resolved.layerGroups).toEqual([{ id: 'g', name: 'Pair' }]);
    expect(resolved.layers.find((l) => l.id === 'a')!.groupId).toBe('g');
    // Dangling references and empty group definitions are dropped safely.
    const cleaned = resolveChartLayers({
      cells: layered.cells,
      layers: layered.layers!.map((l) => ({ ...l, groupId: l.id === 'a' ? 'ghost' : undefined })),
      layerGroups: [{ id: 'g', name: 'Pair' }, { id: 'empty', name: 'Empty' }],
    });
    expect(cleaned.layerGroups).toEqual([]);
    expect(cleaned.layers.every((l) => l.groupId === undefined)).toBe(true);
  });
});

describe('repeating pattern detection', () => {
  const motif = [
    [0, 1, 2, 3],
    [1, 2, 3, 0],
    [2, 3, 0, 1],
    [3, 0, 1, 2],
  ];

  test('detects a 2D looped motif and repairs stray disagreements', () => {
    const cells = Array.from({ length: 16 }, (_, r) => Array.from({ length: 24 }, (_, c) => motif[r % 4]![c % 4]!));
    cells[5]![7] = (cells[5]![7]! + 1) % 4;
    cells[10]![13] = (cells[10]![13]! + 1) % 4;
    const detected = detectRepeatingTile(cells);
    expect(detected?.periodX).toBe(4);
    expect(detected?.periodY).toBe(4);
    const rebuilt = reconstructRepeatingPattern(cells);
    expect(rebuilt.applied).toBe(true);
    expect(rebuilt.changedCells).toBe(2);
    expect(rebuilt.cells[5]![7]).toBe(motif[1]![3]);
    expect(rebuilt.cells[10]![13]).toBe(motif[2]![1]);
  });

  test('detects a horizontally only looped border band', () => {
    const rows = [
      [0, 1, 1, 2, 0],
      [1, 2, 0, 0, 2],
      [2, 0, 2, 1, 1],
      [0, 2, 1, 0, 2],
      [1, 1, 0, 2, 0],
      [2, 2, 1, 1, 1],
      [0, 0, 2, 1, 2],
      [1, 2, 2, 0, 1],
      [2, 1, 0, 2, 2],
      [0, 2, 0, 1, 0],
    ];
    const cells = Array.from({ length: rows.length }, (_, r) => Array.from({ length: 20 }, (_, c) => rows[r]![c % 5]!));
    cells[2]![7] = (cells[2]![7]! + 1) % 3;
    const detected = detectRepeatingTile(cells);
    expect(detected?.periodX).toBe(5);
    const rebuilt = reconstructRepeatingPattern(cells);
    expect(rebuilt.applied).toBe(true);
    expect(rebuilt.cells[2]![7]).toBe(rows[2]![2]);
  });

  test('detects a vertically only looped side panel', () => {
    const rows = [
      [0, 1, 2, 0, 1, 2, 0, 1, 2, 0],
      [2, 0, 1, 2, 0, 1, 2, 0, 1, 2],
      [1, 2, 0, 1, 2, 0, 1, 2, 0, 1],
      [0, 1, 1, 2, 0, 2, 2, 1, 1, 0],
    ];
    const cells = Array.from({ length: 16 }, (_, r) => Array.from({ length: 10 }, (_, c) => rows[r % 4]![c]!));
    cells[9]![4] = (cells[9]![4]! + 1) % 3;
    const detected = detectRepeatingTile(cells);
    expect(detected?.periodY).toBe(4);
    const rebuilt = reconstructRepeatingPattern(cells);
    expect(rebuilt.applied).toBe(true);
    expect(rebuilt.cells[9]![4]).toBe(rows[1]![4]);
  });

  test('extends primary tile across body, detects short checker stripes and sparse-background cuff without spurious period', () => {
    const W = 40;
    // Rows 0..31 (32 rows): 8x8 repeating body pattern with outer crown -1 margins in top rows
    const bodyTile = Array.from({ length: 8 }, (_, r) =>
      Array.from({ length: 8 }, (__, c) => ((r === c || r + c === 7) ? 1 : 0)),
    );
    const cells: number[][] = [];
    for (let r = 0; r < 32; r++) {
      const margin = r < 3 ? (3 - r) * 3 : 0;
      const row = Array.from({ length: W }, (_, c) =>
        c < margin || c >= W - margin ? -1 : bodyTile[r % 8]![c % 8]!,
      );
      cells.push(row);
    }
    // Inject stray noise in body rows (including rows 26..30 which are past 72% of 45 rows)
    cells[10]![15] = 2;
    cells[28]![20] = 2;

    // Rows 32..34 (3 rows): checker stripe band
    for (let r = 0; r < 3; r++) {
      cells.push(Array.from({ length: W }, (_, c) => ((r + c) % 2 === 0 ? 1 : 2)));
    }
    cells[33]![17] = 0;

    // Rows 35..44 (10 rows): sparse cuff band with -1 background and period-13 V motif
    const vTile = [
      '.............',
      '.3.........3.',
      '..3.......3..',
      '...3.....3...',
      '....3...3....',
      '.....3.3.....',
      '......3......',
      '.............',
      '.2.........2.',
      '.............',
    ];
    for (let r = 0; r < 10; r++) {
      cells.push(
        Array.from({ length: W }, (_, c) => {
          const ch = vTile[r]![c % 13]!;
          return ch === '.' ? -1 : Number(ch);
        }),
      );
    }
    // Add a stray speck inside the cuff
    cells[37]![18] = 2;

    const sampleBands = [
      {
        startRow: 32,
        endRow: 35,
        y0: 32 * 12,
        y1: 35 * 12,
        offsetX: 0,
        offsetY: 0,
        cellWidth: 12,
        cellHeight: 12,
        isShifted: false,
        shiftX: 0,
        shiftY: 0,
      },
      {
        startRow: 35,
        endRow: 45,
        y0: 35 * 12,
        y1: 45 * 12,
        offsetX: 6,
        offsetY: 0,
        cellWidth: 12,
        cellHeight: 12,
        isShifted: true,
        shiftX: 6,
        shiftY: 0,
      },
    ];
    const bandTiles = detectBandTiles(cells, { bands: sampleBands });
    expect(bandTiles.length).toBeGreaterThanOrEqual(2);
    const bodyBand = bandTiles.find((b) => b.startRow === 0);
    expect(bodyBand).toBeTruthy();
    expect(bodyBand!.endRow).toBeGreaterThanOrEqual(31);
    expect(bodyBand!.periodX).toBe(8);
    expect(bodyBand!.periodY).toBe(8);

    const cuffBand = bandTiles.find((b) => b.startRow >= 35 && b.endRow <= 44);
    expect(cuffBand).toBeTruthy();
    expect(cuffBand!.periodX).toBe(13);

    const rebuilt = reconstructRepeatingPattern(cells, { bands: sampleBands });
    expect(rebuilt.applied).toBe(true);
    expect(rebuilt.cells[28]![20]).toBe(bodyTile[28 % 8]![20 % 8]);
    expect(rebuilt.cells[33]![17]).toBe(1);
    expect(rebuilt.cells[37]![18]).toBe(-1);
  });

  test('detectShiftedBands preserves consistent positive phase for half-cell offset motifs', () => {
    const cols = 16;
    const rows = 10;
    const cw = 12;
    const ch = 12;
    const data = new Uint8ClampedArray(cols * cw * rows * ch * 4);
    const fillRect = (x0: number, y0: number, w: number, h: number, r: number, g: number, b: number) => {
      for (let y = Math.max(0, y0); y < Math.min(rows * ch, y0 + h); y++) {
        for (let x = Math.max(0, x0); x < Math.min(cols * cw, x0 + w); x++) {
          const i = (y * cols * cw + x) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
    };
    // White background with light gray grid lines on standard grid, plus a 2-row pink band offset by +0.5*cw
    fillRect(0, 0, cols * cw, rows * ch, 240, 240, 240);
    for (let r = 0; r < rows; r++) {
      const shifted = r === 6 || r === 7;
      const offset = shifted ? Math.round(cw * 0.5) : 0;
      for (let c = 0; c < cols; c++) {
        const x = c * cw + offset;
        const y = r * ch;
        const fill = shifted ? (c % 2 === 0 ? [220, 90, 140] : [35, 50, 80]) : ((r + c) % 2 === 0 ? [35, 50, 80] : [180, 200, 180]);
        fillRect(x + 1, y + 1, cw - 2, ch - 2, fill[0]!, fill[1]!, fill[2]!);
        // Dark cell edge
        fillRect(x, y, 1, ch, 20, 20, 20);
      }
      fillRect(0, r * ch, cols * cw, 1, 20, 20, 20);
    }

    const bands = detectShiftedBands(
      { width: cols * cw, height: rows * ch, data },
      { offsetX: 0, offsetY: 0, cellWidth: cw, cellHeight: ch, cols, rows },
    );
    expect(bands.length).toBeGreaterThanOrEqual(1);
    const pinkBand = bands.find((b) => b.startRow <= 6 && b.endRow >= 8 && b.isShifted);
    expect(pinkBand).toBeTruthy();
    expect(pinkBand!.shiftX).toBeGreaterThan(cw * 0.25);
  });
});
