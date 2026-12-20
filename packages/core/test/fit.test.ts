import { describe, expect, test } from 'bun:test';
import { fitGridToPanel, planPanelGrid, resampleGrid } from '../src/fit.ts';

const MERINO = { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30, yarn: 'Merino 4-ply' };

describe('knit panel fitting', () => {
  test('plans stitch counts and actual finished size from target cm + gauge', () => {
    const plan = planPanelGrid({ widthCm: 46, heightCm: 56 }, MERINO);
    expect(plan.cols).toBe(97); // 46 * 2.1 = 96.6
    expect(plan.rows).toBe(168); // 56 * 3 = 168
    expect(plan.actualWidthCm).toBeCloseTo(97 / 2.1, 1);
    expect(plan.actualHeightCm).toBeCloseTo(56, 1);
    // A stitch is physically wider than a row is tall with this gauge.
    expect(plan.cellAspect).toBeGreaterThan(1);
    expect(() => planPanelGrid({ widthCm: 400, heightCm: 400 }, MERINO)).toThrow(/prototype limit/);
    expect(() => planPanelGrid({ widthCm: 0, heightCm: 10 }, MERINO)).toThrow(/positive/);
  });

  test('contain preserves physical proportions and centers the artwork', () => {
    // 4x4 solid square source, target 10x10 cells, cellAspect 1.5 -> content ratio 1/1.5.
    const src = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    const out = resampleGrid(src, 10, 10, { mode: 'contain', sourceAspect: 1, cellAspect: 1.5, background: -1 });
    expect(out.content).toEqual({ col: 1, row: 0, cols: 7, rows: 10 });
    // Margins stay empty; content is filled with the source color.
    expect(out.cells[0]![0]).toBe(-1);
    expect(out.cells[0]![1]).toBe(0);
    expect(out.cells[5]![5]).toBe(0);
    expect(out.cells[0]![8]).toBe(-1);
  });

  test('gauge-aware contain keeps a square motif square in physical cm', () => {
    const plan = planPanelGrid({ widthCm: 40, heightCm: 40 }, MERINO);
    const src = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
    const out = fitGridToPanel(src, plan, { mode: 'contain', sourceAspect: 1 });
    expect(out.content).not.toBeNull();
    const { cols, rows } = out.content!;
    const physicalWidth = cols * plan.stitchWidthCm;
    const physicalHeight = rows * plan.rowHeightCm;
    expect(Math.abs(physicalWidth - physicalHeight)).toBeLessThan(0.6);
    // More rows than columns are needed to look square on a 21-stitch / 30-row gauge.
    expect(rows).toBeGreaterThan(cols);
  });

  test('stretch fills the target and only emits palette indexes from the source', () => {
    const src = [
      [0, 1],
      [2, 0],
    ];
    const out = resampleGrid(src, 4, 4, { mode: 'stretch' });
    expect(out.content).toEqual({ col: 0, row: 0, cols: 4, rows: 4 });
    expect(out.cells).toHaveLength(4);
    expect(out.cells[0]).toEqual([0, 0, 1, 1]);
    expect(out.cells[2]).toEqual([2, 2, 0, 0]);
    for (const row of out.cells) for (const v of row) expect([0, 1, 2]).toContain(v);
  });

  test('tile repeats the motif across and down the panel', () => {
    // 2x2 motif with a single marker cell, repeated 2x2 times over an 8x8 panel.
    const src = [
      [1, -1],
      [-1, -1],
    ];
    const out = resampleGrid(src, 8, 8, { mode: 'tile', repeatX: 2, repeatY: 2 });
    expect(out.repeats).toEqual({ x: 2, y: 2 });
    let markers = 0;
    for (const row of out.cells) for (const v of row) if (v === 1) markers++;
    // Each marker occupies a 2x2 block in the 8x8 panel; 4 repeats = 16 marker cells.
    expect(markers).toBe(16);
    expect(out.cells[0]![0]).toBe(1);
    expect(out.cells[4]![4]).toBe(1);
  });

  test('validates target dimensions and modes', () => {
    expect(() => resampleGrid([[0]], 0, 4)).toThrow(/Target width/);
    expect(() => resampleGrid([[0]], 4, 4, { mode: 'nope' as never })).toThrow(/fit mode/);
    expect(() => resampleGrid([], 4, 4)).toThrow(/Source grid/);
  });
});
