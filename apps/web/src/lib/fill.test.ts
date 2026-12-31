import { describe, expect, test } from 'bun:test';
import { applyOps, createChartDoc, type ChartRecord } from '@stitchgrid/core';
import { DEFAULT_FILL_SETTINGS, mirroredFillTargets, planFill, type FillSettings } from './fill.ts';

const palette = [
  { id: 'red', name: 'Red', hex: '#e53935' },
  { id: 'pink', name: 'Pink', hex: '#ec407a' },
  { id: 'blue', name: 'Blue', hex: '#1e88e5' },
  { id: 'green', name: 'Green', hex: '#43a047' },
];

function chart(rows: string[]): ChartRecord {
  const base = createChartDoc({
    id: 'f',
    title: 'F',
    craft: 'pixel',
    width: rows[0]!.length,
    height: rows.length,
    palette,
  });
  const map: Record<string, string> = { R: 'red', K: 'pink', B: 'blue', G: 'green' };
  const cells: Array<[number, number, string]> = [];
  rows.forEach((line, r) =>
    [...line].forEach((ch, c) => {
      if (map[ch]) cells.push([r + 1, c + 1, map[ch]!]);
    }),
  );
  return { ...applyOps(base, [{ type: 'set', cells }]), createdAt: '', updatedAt: '' };
}

function applyPlan(doc: ChartRecord, ops: ReturnType<typeof planFill>['ops']): ChartRecord {
  return { ...applyOps(doc, ops), createdAt: '', updatedAt: '' };
}

describe('fill planner', () => {
  test('uses visible-layer boundaries and writes into the active layer', () => {
    const base = chart([
      '.....',
      '.RRR.',
      '.R.R.',
      '.RRR.',
      '.....',
    ]);
    const layered = applyOps(base, [{ type: 'layerAdd', id: 'top', name: 'Top' }]);
    const doc: ChartRecord = { ...layered, createdAt: '', updatedAt: '' };
    const plan = planFill(doc, 'top', [{ row: 3, col: 3 }], 'blue', null, DEFAULT_FILL_SETTINGS);
    expect(plan.ops).toHaveLength(1);
    expect(plan.ops[0]).toMatchObject({ type: 'fill', row: 3, col: 3, sampleAllLayers: true, layerId: 'top' });
    expect(plan.previewCells).toEqual([[2, 2]]);
    const out = applyPlan(doc, plan.ops);
    const top = out.layers!.find((l) => l.id === 'top')!.cells;
    expect(top.flat().filter((v) => v >= 0)).toHaveLength(1);
    expect(top[2]![2]).toBe(2);
    // Base ring is untouched; composite only changed at the centre.
    expect(out.layers!.find((l) => l.id === 'base')!.cells[2]![2]).toBe(-1);
    expect(out.cells[2]![2]).toBe(2);
  });

  test('clips fills to rectangle and pixel-set selections', () => {
    const doc = chart(['....', '....', '....', '....']);
    const rectPlan = planFill(doc, undefined, [{ row: 1, col: 1 }], 'blue', { row1: 1, col1: 1, row2: 2, col2: 2 });
    expect(rectPlan.previewCells).toHaveLength(4);
    expect(rectPlan.ops[0]).toMatchObject({ clip: { row1: 1, col1: 1, row2: 2, col2: 2 } });
    const rectOut = applyPlan(doc, rectPlan.ops);
    expect(rectOut.cells.flat().filter((v) => v === 2)).toHaveLength(4);

    const cellsPlan = planFill(
      doc,
      undefined,
      [{ row: 1, col: 1 }],
      'blue',
      { kind: 'cells', cells: ['1,1', '1,2', '3,4'], mode: 'combined' },
    );
    expect(cellsPlan.previewCells).toEqual([[0, 0], [0, 1]]);
    const outside = planFill(
      doc,
      undefined,
      [{ row: 4, col: 4 }],
      'blue',
      { row1: 1, col1: 1, row2: 2, col2: 2 },
    );
    expect(outside.ops).toHaveLength(0);
    expect(outside.noopReason).toBe('outside-selection');
  });

  test('supports tolerance, all-matching mode and symmetry targets', () => {
    const doc = chart([
      'R..K',
      '....',
      '....',
      '....',
    ]);
    const settings: FillSettings = { ...DEFAULT_FILL_SETTINGS, mode: 'all', tolerance: 40 };
    const plan = planFill(doc, undefined, [{ row: 1, col: 1 }], 'blue', null, settings);
    expect(plan.ops[0]).toMatchObject({ mode: 'all', matchColors: ['red', 'pink'] });
    expect(plan.previewCells).toEqual([[0, 0], [0, 3]]);
    const out = applyPlan(doc, plan.ops);
    expect(out.cells[0]![0]).toBe(2);
    expect(out.cells[0]![3]).toBe(2);

    expect(mirroredFillTargets(2, 1, 4, 4, { horizontal: true, vertical: true })).toEqual([
      { row: 2, col: 1 },
      { row: 2, col: 4 },
      { row: 3, col: 1 },
      { row: 3, col: 4 },
    ]);
  });

  test('reports no-ops when the cell already matches and keeps 8-way connectivity', () => {
    const doc = chart(['RB..', '.R..', '..R.']);
    const already = planFill(doc, undefined, [{ row: 1, col: 1 }], 'red', null);
    expect(already.ops).toHaveLength(0);
    expect(already.noopReason).toBe('already-filled');

    const settings: FillSettings = { boundary: 'active', connectivity: 8, mode: 'connected', tolerance: 0 };
    const plan = planFill(doc, undefined, [{ row: 1, col: 1 }], 'green', null, settings);
    expect(plan.ops[0]).toMatchObject({ connectivity: 8 });
    expect(plan.previewCells).toEqual([[0, 0], [1, 1], [2, 2]]);
    const out = applyPlan(doc, plan.ops);
    expect(out.cells[1]![1]).toBe(3);
    expect(out.cells[0]![1]).toBe(2); // blue diagonal neighbor untouched
  });
});
