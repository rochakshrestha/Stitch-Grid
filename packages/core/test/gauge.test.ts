import { describe, expect, test } from 'bun:test';
import { createChartDoc, applyOps } from '../src/chart.ts';
import { describeGauge, finishedSizeForGrid, gaugeMetrics, normalizeGauge } from '../src/gauge.ts';
import { generateInstructions, instructionsToMarkdown, instructionsToText } from '../src/instructions.ts';
import { projectStats, type ProjectDoc } from '../src/project.ts';

const MERINO = { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30, yarn: 'Merino 4-ply' };

describe('gauge / swatch math', () => {
  test('normalizes a swatch and defaults dimensions to 10 x 10 cm', () => {
    expect(normalizeGauge(MERINO)).toEqual(MERINO);
    expect(normalizeGauge({ stitches: 18, rows: 24 })).toEqual({ swatchWidthCm: 10, swatchHeightCm: 10, stitches: 18, rows: 24 });
    expect(normalizeGauge(null)).toBeNull();
    expect(normalizeGauge(undefined)).toBeNull();
    expect(normalizeGauge({ swatchWidth: 12, swatchHeight: 8, stitchCount: 20, rowCount: 28 })).toEqual({
      swatchWidthCm: 12,
      swatchHeightCm: 8,
      stitches: 20,
      rows: 28,
    });
    expect(() => normalizeGauge({ stitches: 0, rows: 30 })).toThrow(/stitches/);
    expect(() => normalizeGauge({ rows: 30 })).toThrow(/stitches/);
    expect(() => normalizeGauge('10x10')).toThrow(/gauge must be an object/);
  });

  test('derives gauge metrics and finished size from the design grid', () => {
    const g = normalizeGauge(MERINO)!;
    const m = gaugeMetrics(g);
    expect(m.stitchesPerCm).toBeCloseTo(2.1, 4);
    expect(m.rowsPerCm).toBeCloseTo(3, 4);
    expect(m.stitchWidthCm).toBeCloseTo(10 / 21, 3);
    expect(m.rowHeightCm).toBeCloseTo(1 / 3, 3);

    const size = finishedSizeForGrid(50, 56, g)!;
    expect(size.widthCm).toBeCloseTo((50 * 10) / 21, 2);
    expect(size.heightCm).toBeCloseTo((56 * 10) / 30, 2);
    expect(size.widthMm).toBeCloseTo(size.widthCm * 10, 1);
    expect(size.widthIn).toBeCloseTo(size.widthCm / 2.54, 2);
    expect(finishedSizeForGrid(50, 56, null)).toBeNull();
    expect(describeGauge(g)).toBe('10 × 10 cm swatch = 21 stitches × 30 rows');
  });

  test('charts keep their gauge through ops and include finished size in instructions', () => {
    const doc = createChartDoc({
      title: 'Cap',
      craft: 'pixel',
      width: 50,
      height: 56,
      palette: [{ name: 'Cream', hex: '#f0eadc', symbol: 'C' }],
      gauge: normalizeGauge(MERINO),
    });
    const edited = applyOps(doc, [{ type: 'set', cells: [[1, 1, 'cream']] }]);
    expect(edited.gauge).toEqual(MERINO);

    const ins = generateInstructions(edited);
    expect(ins.gauge).toEqual(MERINO);
    expect(ins.finishedSize!.widthCm).toBeCloseTo((50 * 10) / 21, 2);
    expect(ins.finishedSize!.heightCm).toBeCloseTo((56 * 10) / 30, 2);
    const md = instructionsToMarkdown(ins);
    expect(md).toContain('**Finished size:**');
    expect(md).toContain('23.81 × 18.66 cm');
    expect(md).toContain('Merino 4-ply');
    expect(md).toContain('2.1 stitches/cm');
    const txt = instructionsToText(ins);
    expect(txt).toContain('Finished size: 23.81 x 18.66 cm');
  });
});

describe('project gauge inheritance', () => {
  test('parts inherit the project swatch unless they have their own', () => {
    const cap = createChartDoc({
      id: 'cap',
      title: 'Cap',
      craft: 'pixel',
      width: 20,
      height: 20,
      palette: [{ name: 'Cream', hex: '#f0eadc', symbol: 'C' }],
    });
    const cuff = createChartDoc({
      id: 'cuff',
      title: 'Cuff',
      craft: 'pixel',
      width: 30,
      height: 10,
      palette: [{ name: 'Cream', hex: '#f0eadc', symbol: 'C' }],
      gauge: { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 25, rows: 20 },
    });
    const project: ProjectDoc = {
      id: 'proj-gauge',
      title: 'Beanie',
      craft: 'pixel',
      sourceWidth: 100,
      sourceHeight: 100,
      gauge: normalizeGauge(MERINO),
      parts: [
        { chart: cap, label: 'Cap', x: 0, y: 0, width: 40, height: 40, order: 0 },
        { chart: cuff, label: 'Cuff', x: 0, y: 45, width: 60, height: 20, order: 1 },
      ],
    };
    const stats = projectStats(project);
    const capStats = stats.parts.find((p) => p.label === 'Cap')!;
    const cuffStats = stats.parts.find((p) => p.label === 'Cuff')!;
    expect(capStats.gauge).toEqual(MERINO);
    expect(capStats.finishedSize!.widthCm).toBeCloseTo((20 * 10) / 21, 2);
    expect(capStats.finishedSize!.heightCm).toBeCloseTo((20 * 10) / 30, 2);
    // Cuff overrides with its own denser swatch.
    expect(cuffStats.gauge!.stitches).toBe(25);
    expect(cuffStats.finishedSize!.widthCm).toBeCloseTo((30 * 10) / 25, 2);
    expect(cuffStats.finishedSize!.heightCm).toBeCloseTo((10 * 10) / 20, 2);
  });
});
