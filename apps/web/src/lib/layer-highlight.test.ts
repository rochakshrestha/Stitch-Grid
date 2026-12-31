import { describe, expect, test } from 'bun:test';
import { applyOps, createChartDoc, type ChartRecord } from '@stitchgrid/core';
import { buildLayerHighlight, LAYER_HIGHLIGHT_BLINK_PERIOD_MS, LAYER_HIGHLIGHT_DURATION_MS, layerHighlightBlink } from './layer-highlight.ts';

function makeChart(): ChartRecord {
  const base = createChartDoc({ id: 't', title: 'T', craft: 'pixel', width: 4, height: 3 });
  const doc = applyOps(base, [
    { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'red']] },
    { type: 'layerAdd', id: 'top', name: 'Top' },
    { type: 'set', cells: [[1, 1, 'blue'], [2, 3, 'blue']] },
    { type: 'layerAdd', id: 'extra', name: 'Extra' },
    { type: 'set', cells: [[3, 4, 'green']] },
    { type: 'layerGroupCreate', id: 'g1', name: 'Details', layerIds: ['top', 'extra'] },
    { type: 'layerActivate', id: 'base' },
  ]);
  return { ...doc, createdAt: '', updatedAt: '' };
}

describe('layer highlight scope', () => {
  test('individual layer highlights only its own coloured cells', () => {
    const doc = makeChart();
    const highlight = buildLayerHighlight(doc, 'top')!;
    expect(highlight.kind).toBe('layer');
    expect(highlight.label).toBe('Top');
    expect(highlight.cells.sort()).toEqual(['1,1', '2,3']);
    expect(highlight.count).toBe(2);
  });

  test('group selection highlights the union of its member layers', () => {
    const doc = makeChart();
    const highlight = buildLayerHighlight(doc, 'base', 'g1')!;
    expect(highlight.kind).toBe('group');
    expect(highlight.label).toBe('Details');
    expect(highlight.cells.sort()).toEqual(['1,1', '2,3', '3,4']);
    expect(highlight.count).toBe(3);
  });

  test('hidden layers are excluded and stale ids fall back to the active layer', () => {
    const doc = makeChart();
    const hidden = applyOps(doc, [{ type: 'layerUpdate', id: 'top', visible: false }]);
    const group = buildLayerHighlight({ ...hidden, createdAt: '', updatedAt: '' }, 'base', 'g1')!;
    expect(group.cells).toEqual(['3,4']);
    const fallback = buildLayerHighlight(doc, 'missing', 'gone')!;
    expect(fallback.kind).toBe('layer');
    expect(fallback.label).toBe('Base');
    expect(fallback.cells.sort()).toEqual(['1,1', '1,2']);
  });

  test('highlight lasts 5 seconds and blinks smoothly', () => {
    expect(LAYER_HIGHLIGHT_DURATION_MS).toBe(5000);
    expect(layerHighlightBlink(0)).toBeCloseTo(1);
    expect(layerHighlightBlink(LAYER_HIGHLIGHT_BLINK_PERIOD_MS / 2)).toBeCloseTo(0.35);
    expect(layerHighlightBlink(LAYER_HIGHLIGHT_BLINK_PERIOD_MS)).toBeCloseTo(1);
  });
});
