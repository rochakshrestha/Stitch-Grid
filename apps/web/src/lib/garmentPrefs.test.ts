import { describe, expect, test } from 'bun:test';
import { createChartDoc } from '@stitchgrid/core';
import { estimateGarmentYarnWeight } from './garmentPrefs.ts';

const doc = createChartDoc({
  id: 'test-chart',
  title: 'Test swatch',
  craft: 'knitting',
  width: 4,
  height: 4,
  palette: [
    { id: 'bg', name: 'Cream', hex: '#f1e7d6', symbol: '.' },
    { id: 'fg', name: 'Navy', hex: '#28364b', symbol: '#' },
  ],
  rows: ['....', '.##.', '.##.', '....'],
});

const base = {
  swatchWidthCm: 10,
  swatchHeightCm: 10,
  swatchWeightG: 10,
  actualWidthCm: 52,
  actualHeightCm: 62,
  doc,
};

describe('estimateGarmentYarnWeight', () => {
  test('uses the sweater front style to distinguish pullover and cardigan estimates', () => {
    const pullover = estimateGarmentYarnWeight({
      ...base,
      garmentMode: 'sweater',
      sleeveStyle: 'sleeves',
      sweaterFrontStyle: 'pullover',
    });
    const cardigan = estimateGarmentYarnWeight({
      ...base,
      garmentMode: 'sweater',
      sleeveStyle: 'sleeves',
      sweaterFrontStyle: 'cardigan',
    });

    expect(pullover).not.toBeNull();
    expect(cardigan).not.toBeNull();
    expect(pullover!.multiplierNote).toContain('Full sweater');
    expect(cardigan!.multiplierNote).toContain('Full cardigan');
    expect(cardigan!.totalGrams).toBeGreaterThan(pullover!.totalGrams);
  });

  test('sleeveless cardigan uses front bands instead of sleeve panels', () => {
    const sleeved = estimateGarmentYarnWeight({
      ...base,
      garmentMode: 'sweater',
      sleeveStyle: 'sleeves',
      sweaterFrontStyle: 'cardigan',
    });
    const sleeveless = estimateGarmentYarnWeight({
      ...base,
      garmentMode: 'sweater',
      sleeveStyle: 'sleeveless',
      sweaterFrontStyle: 'cardigan',
    });

    expect(sleeveless!.totalGrams).toBeLessThan(sleeved!.totalGrams);
    expect(sleeveless!.multiplierNote).toContain('Sleeveless cardigan');
  });
});
