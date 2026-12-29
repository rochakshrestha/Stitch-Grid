import { describe, expect, test } from 'bun:test';
import {
  GARMENT_LAYOUT_EXAMPLES,
  buildGarmentExport,
  chartToRleRows,
  chartToSymbolRows,
  composeGarmentCore,
  createChartDoc,
  diffChartDocs,
  dryRunChartOps,
  fitGarmentDeterministic,
  garmentExportToCsv,
  garmentInstructionsToMarkdown,
  garmentInstructionsToText,
  generateGarmentInstructions,
  renderGarmentOfflineHTML,
  renderGarmentSVG,
  validateGarmentLayoutStrict,
  type GarmentSourceChart,
} from '../src/index.ts';
import { renderGarmentPNG } from '../src/render.ts';

function sampleMotif(id = 'star-1'): GarmentSourceChart {
  return {
    id,
    title: 'Nordic Star',
    width: 5,
    height: 5,
    palette: [
      { id: 'bg', name: 'Cream', hex: '#f1e7d6', symbol: '.' },
      { id: 'fg', name: 'Navy', hex: '#28364b', symbol: '#' },
    ],
    cells: [
      [-1, -1, 1, -1, -1],
      [-1, 1, 1, 1, -1],
      [1, 1, 1, 1, 1],
      [-1, 1, 1, 1, -1],
      [-1, -1, 1, -1, -1],
    ],
  };
}

describe('validateGarmentLayoutStrict', () => {
  test('accepts all published examples cleanly', () => {
    for (const [, example] of Object.entries(GARMENT_LAYOUT_EXAMPLES)) {
      const res = validateGarmentLayoutStrict(example);
      expect(res.ok).toBe(true);
    }
  });

  test('rejects invalid enums, hex colors, ranges, and missing sourceChartId', () => {
    const res = validateGarmentLayoutStrict({
      garment: 'cape',
      baseYarnHex: 'red',
      rib: { type: '4x4', rows: 99 },
      targetSize: { widthCm: 2, heightCm: 300 },
      floatThreshold: 20,
      motifs: [
        {
          presetZone: 'sleeve',
          colorMap: { nothex: 'nope' },
        },
      ],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    const fields = new Set(res.errors.map((e) => e.field));
    expect(fields.has('garment')).toBe(true);
    expect(fields.has('baseYarnHex')).toBe(true);
    expect(fields.has('rib.type')).toBe(true);
    expect(fields.has('rib.rows')).toBe(true);
    expect(fields.has('targetSize.widthCm')).toBe(true);
    expect(fields.has('targetSize.heightCm')).toBe(true);
    expect(fields.has('floatThreshold')).toBe(true);
    expect(fields.has('motifs[0].sourceChartId')).toBe(true);
    expect(fields.has('motifs[0].presetZone')).toBe(true);
    expect(fields.has('motifs[0].colorMap.nothex')).toBe(true);
    const garmentErr = res.errors.find((e) => e.field === 'garment');
    expect(Array.isArray(garmentErr?.allowed)).toBe(true);
  });

  test('warns on unknown top-level keys without failing', () => {
    const res = validateGarmentLayoutStrict({
      garment: 'beanie',
      gauge: { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 20, rows: 26 },
      targetSize: { widthCm: 54, heightCm: 22 },
      extraNote: 'ignored',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.warnings.length).toBeGreaterThan(0);
    }
  });
});

describe('diff and compact chart helpers', () => {
  test('encodes symbol rows and RLE rows', () => {
    const doc = createChartDoc({
      title: 'Tiny',
      craft: 'pixel',
      width: 5,
      height: 2,
      palette: [
        { id: 'a', name: 'Red', hex: '#cc0000', symbol: 'R' },
        { id: 'b', name: 'Blue', hex: '#0000cc', symbol: 'B' },
      ],
      rows: ['RRRBB', 'R...B'],
    });
    expect(chartToSymbolRows(doc)).toEqual(['RRRBB', 'R...B']);
    expect(chartToRleRows(doc)).toEqual(['3R 2B', 'R 3. B']);
  });

  test('computes diffChartDocs and dryRunChartOps without mutating original doc', () => {
    const before = createChartDoc({
      title: 'Before',
      craft: 'pixel',
      width: 6,
      height: 6,
      palette: [
        { id: 'bg', name: 'White', hex: '#ffffff', symbol: '.' },
        { id: 'ink', name: 'Ink', hex: '#111111', symbol: '#' },
      ],
    });
    const dry = dryRunChartOps(before, [
      { type: 'rect', row1: 2, col1: 2, row2: 3, col2: 4, color: 'ink', outline: false },
    ]);
    expect(dry.dryRun).toBe(true);
    expect(dry.changedCellsCount).toBe(6);
    expect(dry.affectedBbox).toEqual({ row1: 2, col1: 2, row2: 3, col2: 4 });
    // Original doc remains untouched
    expect(before.cells[1]?.[1]).toBe(-1);

    const after = {
      ...before,
      version: 2,
      cells: before.cells.map((r, ri) => r.map((v, ci) => (ri === 0 && ci === 0 ? 1 : v))),
    };
    const diff = diffChartDocs(before, after);
    expect(diff.changedCellsCount).toBe(1);
    expect(diff.bbox).toEqual({ row1: 1, col1: 1, row2: 1, col2: 1 });
    expect(diff.summary).toContain('1 cell(s) changed');
  });
});

describe('fitGarmentDeterministic', () => {
  test('is deterministic for identical seed and avoids beanie crown & snaps rib multiple', () => {
    const input = {
      garment: 'beanie' as const,
      size: 'adult-m',
      gauge: { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 26 },
      rib: { type: '2x2' as const, rows: 10 },
      snapToRibMultiple: true,
      seed: 'test-seed-42',
      motifs: [
        {
          id: 'm1',
          sourceChartId: 'star-1',
          label: 'Star',
          sourceWidth: 16,
          sourceHeight: 16,
          preferredZone: 'band' as const,
          lockAspect: true,
        },
      ],
    };
    const r1 = fitGarmentDeterministic(input);
    const r2 = fitGarmentDeterministic(input);
    expect(r1).toEqual(r2);
    expect(r1.grid.cols % 4).toBe(0);
    expect(r1.slots[0]?.avoidsCrown).toBe(true);
    expect(r1.slots[0]?.repeatX).toBeGreaterThanOrEqual(1);
    expect(r1.slots[0]?.fitsInside).toBe(true);
  });

  test('places sweater yoke motif avoiding shaping guides', () => {
    const res = fitGarmentDeterministic({
      garment: 'sweater',
      size: 'm',
      sweater: { construction: 'yoke' },
      motifs: [
        {
          sourceChartId: 'star-1',
          label: 'Yoke Star',
          sourceWidth: 12,
          sourceHeight: 10,
          preferredZone: 'yoke',
        },
      ],
    });
    expect(res.slots).toHaveLength(1);
    expect(res.layout.garment).toBe('sweater');
    expect(res.slots[0]?.row).toBeGreaterThanOrEqual(2);
  });
});

describe('garment composition, render, instructions, export, and offline HTML', () => {
  test('composes stripes + motifs, reports missing source, detects floats, and renders all formats', () => {
    const layout = structuredClone(GARMENT_LAYOUT_EXAMPLES.beanie);
    layout.gridOverrides = { cols: 24, rows: 24 };
    layout.rib = { type: '2x2', rows: 4 };
    layout.stripes = [{ id: 's1', startRow: 10, endRow: 11, hex: '#c0392b', label: 'Red stripe' }];
    layout.motifs = [
      {
        id: 'm-ok',
        sourceChartId: 'star-1',
        label: 'Star',
        visible: true,
        locked: false,
        col: 2,
        row: 12,
        widthStitches: 5,
        heightRounds: 5,
        lockAspect: true,
        repeatX: 2,
        gapCols: 8,
        presetZone: 'band',
        flipX: false,
        flipY: false,
        colorMap: {},
      },
      {
        id: 'm-miss',
        sourceChartId: 'does-not-exist',
        label: 'Missing',
        visible: true,
        locked: false,
        col: 0,
        row: 10,
        widthStitches: 4,
        heightRounds: 4,
        lockAspect: true,
        repeatX: 1,
        gapCols: 0,
        presetZone: 'custom',
        flipX: false,
        flipY: false,
        colorMap: {},
      },
    ];

    const composed = composeGarmentCore(layout, { 'star-1': sampleMotif('star-1') }, 'Nordic Beanie');
    expect(composed.missingSourceIds).toEqual(['does-not-exist']);
    expect(composed.warnings.some((w) => w.kind === 'missing-source')).toBe(true);
    expect(composed.maxFloat).toBeGreaterThan(5);
    expect(composed.warnings.some((w) => w.kind === 'float')).toBe(true);

    const mockupSvg = renderGarmentSVG(composed, layout, { view: 'mockup' });
    const schematicSvg = renderGarmentSVG(composed, layout, { view: 'schematic' });
    const flatSvg = renderGarmentSVG(composed, layout, { view: 'flat' });
    expect(mockupSvg).toContain('<svg');
    expect(schematicSvg).toContain('Schematic');
    expect(flatSvg).toContain('RIB START');

    const png = renderGarmentPNG(composed, layout, { view: 'mockup', width: 420 });
    expect(png.slice(0, 8)).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));

    const ins = generateGarmentInstructions(composed, layout, 'Nordic Beanie');
    expect(ins.assemblyOrder.length).toBeGreaterThanOrEqual(4);
    expect(garmentInstructionsToMarkdown(ins)).toContain('# Nordic Beanie');
    expect(garmentInstructionsToText(ins)).not.toContain('**');

    const exp = buildGarmentExport(composed, layout, 'Nordic Beanie');
    expect(exp.totalStitches).toBe(24 * 24);
    expect(exp.yarnList.length).toBeGreaterThanOrEqual(2);
    expect(exp.stripes).toHaveLength(1);
    const csv = garmentExportToCsv(exp);
    expect(csv).toContain('Section,Name,Hex,Stitches');
    expect(csv).toContain('Red stripe');

    const html = renderGarmentOfflineHTML(composed, layout, 'Nordic Beanie');
    expect(html).toContain('<!doctype html>');
    expect(html).not.toMatch(/<(?:script|link|img)[^>]*(?:src|href)=["']https?:\/\//i);
  });
});
