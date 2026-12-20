import { describe, expect, test } from 'bun:test';
import {
  CRAFTS,
  ChartError,
  applyOps,
  chartToAscii,
  computeStats,
  createChartDoc,
  finalizePalette,
  generateInstructions,
  instructionsToMarkdown,
  instructionsToText,
  normalizeHex,
  resolveColorIndex,
} from '../src/index.ts';
import { renderChartPNG, renderChartSVG } from '../src/render.ts';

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
    expect(() => createChartDoc({ craft: 'knitting' as never })).toThrow(ChartError);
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
    doc = applyOps(doc, [{ type: 'set', cells: [[1, 3, 'red'], [1, 4, 'red'], [1, 5, 'blue']] }]);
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
});
