import { describe, expect, test } from 'bun:test';
import {
  GARMENT_LAYOUT_EXAMPLES,
  buildGarmentExport,
  chartToRleRows,
  chartToSymbolRows,
  composeGarmentCore,
  createChartDoc,
  defaultGarmentLayout,
  diffChartDocs,
  dryRunChartOps,
  fitGarmentDeterministic,
  garmentExportToCsv,
  garmentInstructionsToMarkdown,
  garmentInstructionsToText,
  generateGarmentInstructions,
  normalizeGarmentLayout,
  renderGarmentOfflineHTML,
  renderGarmentSVG,
  resolveCardiganButtons,
  resolveGarmentMeasurements,
  resolveSleeveSize,
  resolveSweaterSeamMetrics,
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

describe('sleeve options & sleeve size', () => {
  test('strict schema accepts sleeveStyle/sleeveSize and rejects invalid values', () => {
    const ok = validateGarmentLayoutStrict({
      garment: 'sweater',
      sleeveStyle: 'sleeveless',
      sleeveSize: { lengthCm: 46, widthCm: 22 },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.state.sleeveStyle).toBe('sleeveless');
      expect(ok.state.sleeveSize).toEqual({ lengthCm: 46, widthCm: 22 });
    }

    const bad = validateGarmentLayoutStrict({
      garment: 'cardigan',
      sleeveStyle: 'cap',
      sleeveSize: { lengthCm: 2, widthCm: 500 },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      const fields = new Set(bad.errors.map((e) => e.field));
      expect(fields.has('sleeveStyle')).toBe(true);
      expect(fields.has('sleeveSize.lengthCm')).toBe(true);
      expect(fields.has('sleeveSize.widthCm')).toBe(true);
    }
  });

  test('normalizes defaults and resolves custom sleeve dimensions', () => {
    const layout = defaultGarmentLayout({ garment: 'cardigan' });
    expect(layout.sleeveStyle).toBe('sleeves');
    expect(layout.sleeveSize).toEqual({ lengthCm: null, widthCm: null });
    const auto = resolveSleeveSize(layout);
    expect(auto.lengthCm).toBeGreaterThan(22);
    expect(auto.widthCm).toBeGreaterThan(12);

    const custom = resolveSleeveSize({
      targetSize: { widthCm: 52, heightCm: 62 },
      sleeveSize: { lengthCm: 48, widthCm: 24 },
    });
    expect(custom).toEqual({ lengthCm: 48, widthCm: 24 });
  });

  test('deterministic fit preserves sleeve style and emits sleeveless instructions', () => {
    const res = fitGarmentDeterministic({
      garment: 'sweater',
      sleeveStyle: 'sleeveless',
      sleeveSize: { lengthCm: 44, widthCm: 21 },
      motifs: [],
    });
    expect(res.layout.sleeveStyle).toBe('sleeveless');
    expect(res.layout.sleeveSize).toEqual({ lengthCm: 44, widthCm: 21 });

    const sources = { 'star-1': sampleMotif() };
    res.layout.gridOverrides = { cols: 24, rows: 24 };
    res.layout.rib = { type: '1x1', rows: 4, cuffRows: 6, neckRows: 3 };
    const composed = composeGarmentCore(res.layout, sources, 'Sleeveless sweater');
    const ins = generateGarmentInstructions(composed, res.layout, 'Sleeveless sweater');
    const sections = ins.assemblyOrder.map((step) => step.section);
    expect(sections).toContain('Sleeveless armholes');
    expect(sections).not.toContain('Sleeves (make 2)');

    const withSleeves = { ...res.layout, sleeveStyle: 'sleeves' as const };
    const composedSleeved = composeGarmentCore(withSleeves, sources, 'Sweater');
    const insSleeved = generateGarmentInstructions(composedSleeved, withSleeves, 'Sweater');
    const sleevedSections = insSleeved.assemblyOrder.map((step) => step.section);
    expect(sleevedSections).toContain('Sleeves (make 2)');
    expect(sleevedSections).not.toContain('Sleeveless armholes');
    expect(insSleeved.assemblyOrder.find((s) => s.section === 'Sleeves (make 2)')?.text).toContain('44 cm');
  });
});

describe('garment measurements & cardigan buttons', () => {
  test('strict schema accepts measurement groups and rejects out-of-range values', () => {
    const ok = validateGarmentLayoutStrict({
      garment: 'cardigan',
      measurements: { waistCm: 50, centerBackLengthCm: 64, frontDropCm: 10 },
      cardiganButtons: { buttonholeSizeCm: 2, buttonGapCm: 8, buttonStartCm: 3, placketWidthCm: 3, placketLengthCm: 55 },
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.state.measurements.waistCm).toBe(50);
      expect(ok.state.cardiganButtons.buttonGapCm).toBe(8);
    }
    const bad = validateGarmentLayoutStrict({
      garment: 'sweater',
      measurements: { waistCm: -1 },
      cardiganButtons: { buttonGapCm: 999 },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      const fields = new Set(bad.errors.map((e) => e.field));
      expect(fields.has('measurements.waistCm')).toBe(true);
      expect(fields.has('cardiganButtons.buttonGapCm')).toBe(true);
    }
  });

  test('resolves auto measurements and honours overrides', () => {
    const layout = defaultGarmentLayout({ garment: 'sweater' });
    const auto = resolveGarmentMeasurements(layout);
    expect(auto.centerBackLengthCm).toBe(62);
    expect(auto.waistCm).toBe(52);
    expect(auto.shoulderFullWidthCm).toBeGreaterThan(30);
    expect(auto.neckSizeCm).toBeGreaterThan(10);
    expect(auto.cuffWidthCm).toBeGreaterThan(0);

    const custom = {
      ...layout,
      measurements: { ...layout.measurements, waistCm: 48, shoulderFullWidthCm: 44, centerBackLengthCm: 66 },
    };
    const resolved = resolveGarmentMeasurements(custom);
    expect(resolved.waistCm).toBe(48);
    expect(resolved.shoulderFullWidthCm).toBe(44);
    expect(resolved.centerBackLengthCm).toBe(66);

    const sleeveless = { ...layout, sleeveStyle: 'sleeveless' as const };
    expect(resolveGarmentMeasurements(sleeveless).cuffWidthCm).toBe(0);
  });

  test('seam guide geometry reflects measurement overrides for grid shaping', () => {
    const layout = defaultGarmentLayout({ garment: 'sweater' });
    const base = resolveSweaterSeamMetrics(layout, 104, 160);
    const custom = {
      ...layout,
      measurements: {
        ...layout.measurements,
        neckSizeCm: 30,
        frontDropCm: 20,
        backDropCm: 5,
        shoulderFullWidthCm: 38,
        shoulderDropCm: 10,
        armholeCm: 30,
      },
    };
    const next = resolveSweaterSeamMetrics(custom, 104, 160);
    expect(next.neckRightCol - next.neckLeftCol).toBeGreaterThan(base.neckRightCol - base.neckLeftCol);
    expect(next.neckDepthRows).toBeGreaterThan(base.neckDepthRows);
    expect(next.armholeBottomRow).toBeGreaterThan(base.armholeBottomRow);
    expect(next.shoulderSlopeRows).toBeGreaterThan(base.shoulderSlopeRows);
    expect(next.armholeInsetCols).toBeGreaterThan(base.armholeInsetCols);
  });

  test('resolves cardigan button count and emits measurements in instructions', () => {
    const layout = defaultGarmentLayout({ garment: 'cardigan' });
    const buttons = resolveCardiganButtons(layout);
    expect(buttons.buttonCount).toBeGreaterThanOrEqual(4);
    expect(buttons.placketWidthCm).toBe(3);
    expect(buttons.buttonGapCm).toBeGreaterThan(2);

    const custom = {
      ...layout,
      cardiganButtons: {
        buttonholeSizeCm: 2,
        buttonGapCm: 10,
        buttonStartCm: 5,
        placketWidthCm: 3.5,
        placketLengthCm: 55,
      },
    };
    const b2 = resolveCardiganButtons(custom);
    expect(b2.buttonCount).toBe(6);
    expect(b2.placketWidthCm).toBe(3.5);

    const composed = composeGarmentCore(custom, {}, 'Cardigan');
    const ins = generateGarmentInstructions(composed, custom, 'Cardigan');
    expect(ins.cardiganButtons?.buttonCount).toBe(6);
    expect(ins.assemblyOrder.some((step) => step.section === 'Measurements')).toBe(true);
    expect(ins.assemblyOrder.some((step) => step.section === 'Cardigan band & buttons')).toBe(true);
    const md = garmentInstructionsToMarkdown(ins);
    expect(md).toContain('Body measurements');
    expect(md).toContain('Cardigan buttons & placket');
  });
});

describe('unified sweater construction, front style & legacy cardigan migration', () => {
  test('defaults to a pullover sweater and treats legacy cardigan input as a cardigan-front sweater', () => {
    const base = defaultGarmentLayout({ garment: 'sweater' });
    expect(base.garment).toBe('sweater');
    expect(base.sweater).toMatchObject({ construction: 'drop', frontStyle: 'pullover', neckline: 'crew' });
    expect('cardigan' in base).toBe(false);

    const cardigan = defaultGarmentLayout({ garment: 'cardigan' });
    expect(cardigan.garment).toBe('sweater');
    expect(cardigan.sweater.frontStyle).toBe('cardigan');
  });

  test('normalizes legacy cardigan raglan and v-neck layouts into canonical sweater state', () => {
    const legacyRaglan = normalizeGarmentLayout({
      garment: 'cardigan',
      targetSize: { widthCm: 52, heightCm: 62 },
      sweater: { construction: 'yoke', showSeamGuides: true, neckWidthRatio: 0.34, armholeDropRatio: 0.34 },
      cardigan: { construction: 'raglan', showSeamGuides: false, neckWidthRatio: 0.42, armholeDropRatio: 0.4 },
      cardiganButtons: { buttonGapCm: 9 },
      wrapX: false,
    });
    expect(legacyRaglan.garment).toBe('sweater');
    expect(legacyRaglan.sweater).toMatchObject({
      frontStyle: 'cardigan',
      construction: 'raglan',
      neckline: 'crew',
      showSeamGuides: false,
      neckWidthRatio: 0.42,
      armholeDropRatio: 0.4,
    });
    expect('cardigan' in legacyRaglan).toBe(false);
    expect(legacyRaglan.cardiganButtons.buttonGapCm).toBe(9);

    const legacyVNeck = normalizeGarmentLayout({
      garment: 'cardigan',
      targetSize: { widthCm: 52, heightCm: 62 },
      sweater: { construction: 'yoke', showSeamGuides: true, neckWidthRatio: 0.34, armholeDropRatio: 0.34 },
      cardigan: { construction: 'v-neck', showSeamGuides: true, neckWidthRatio: 0.34, armholeDropRatio: 0.34 },
    });
    expect(legacyVNeck.sweater).toMatchObject({ frontStyle: 'cardigan', construction: 'drop', neckline: 'v-neck' });
    expect(resolveGarmentMeasurements(legacyVNeck).frontDropCm).toBeGreaterThan(
      resolveGarmentMeasurements(legacyRaglan).frontDropCm,
    );
  });

  test('strict schema validates orthogonal controls and still accepts legacy cardigan aliases', () => {
    const canonical = validateGarmentLayoutStrict({
      garment: 'sweater',
      sweater: { construction: 'set-in', frontStyle: 'cardigan', neckline: 'v-neck' },
    });
    expect(canonical.ok).toBe(true);
    if (canonical.ok) {
      expect(canonical.state.sweater).toMatchObject({
        construction: 'set-in',
        frontStyle: 'cardigan',
        neckline: 'v-neck',
      });
    }

    const legacy = validateGarmentLayoutStrict({
      garment: 'cardigan',
      cardigan: { construction: 'v-neck' },
    });
    expect(legacy.ok).toBe(true);
    if (legacy.ok) {
      expect(legacy.state.garment).toBe('sweater');
      expect(legacy.state.sweater).toMatchObject({ frontStyle: 'cardigan', neckline: 'v-neck', construction: 'drop' });
    }

    const bad = validateGarmentLayoutStrict({
      garment: 'sweater',
      sweater: { frontStyle: 'zip', neckline: 'scoop' },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      const fields = new Set(bad.errors.map((e) => e.field));
      expect(fields.has('sweater.frontStyle')).toBe(true);
      expect(fields.has('sweater.neckline')).toBe(true);
    }
  });

  test('fit, instructions, and buttons support set-in cardigan combinations and legacy cardigan inputs', () => {
    const legacy = fitGarmentDeterministic({
      garment: 'cardigan',
      cardigan: { construction: 'v-neck' },
      motifs: [],
    });
    expect(legacy.layout.garment).toBe('sweater');
    expect(legacy.layout.sweater).toMatchObject({ frontStyle: 'cardigan', neckline: 'v-neck', construction: 'drop' });

    const fitted = fitGarmentDeterministic({
      garment: 'sweater',
      sweater: { frontStyle: 'cardigan', construction: 'set-in', neckline: 'crew' },
      motifs: [],
    });
    expect(fitted.layout.sweater).toMatchObject({
      frontStyle: 'cardigan',
      construction: 'set-in',
      neckline: 'crew',
    });
    expect(resolveSweaterSeamMetrics(fitted.layout, 104, 160).construction).toBe('set-in');

    const composed = composeGarmentCore(fitted.layout, {}, 'Set-in cardigan');
    const ins = generateGarmentInstructions(composed, fitted.layout, 'Set-in cardigan');
    expect(ins.frontStyle).toBe('cardigan');
    expect(ins.neckline).toBe('crew');
    expect(ins.cardiganButtons).not.toBeNull();
    expect(ins.assemblyOrder.some((step) => step.section === 'Cardigan band & buttons')).toBe(true);
    const md = garmentInstructionsToMarkdown(ins);
    expect(md).toContain('- **Garment:** cardigan');
    expect(md).toContain('Cardigan buttons & placket');
  });

  test('supports rolled bottom-edge and cuff finishes with matching instructions', () => {
    const base = defaultGarmentLayout({ garment: 'sweater' });
    expect(base.sweater).toMatchObject({ hemFinish: 'ribbed', cuffFinish: 'ribbed' });

    const bad = validateGarmentLayoutStrict({
      garment: 'sweater',
      sweater: { hemFinish: 'frayed', cuffFinish: 'raw' },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      const fields = new Set(bad.errors.map((e) => e.field));
      expect(fields.has('sweater.hemFinish')).toBe(true);
      expect(fields.has('sweater.cuffFinish')).toBe(true);
    }

    const fitted = fitGarmentDeterministic({
      garment: 'sweater',
      sweater: { frontStyle: 'cardigan', hemFinish: 'rolled', cuffFinish: 'rolled' },
      motifs: [],
    });
    expect(fitted.layout.sweater).toMatchObject({
      frontStyle: 'cardigan',
      hemFinish: 'rolled',
      cuffFinish: 'rolled',
    });

    const composed = composeGarmentCore(fitted.layout, {}, 'Rolled cardigan');
    const ins = generateGarmentInstructions(composed, fitted.layout, 'Rolled cardigan');
    expect(ins.hemFinish).toBe('rolled');
    expect(ins.cuffFinish).toBe('rolled');
    const hemStep = ins.assemblyOrder.find((step) => step.section === 'Bottom edge');
    expect(hemStep?.text).toContain('stockinette');
    expect(hemStep?.text).toContain('curl naturally');
    expect(ins.assemblyOrder.some((step) => step.section === 'Ribbing')).toBe(false);
    expect(ins.assemblyOrder.find((step) => step.section === 'Sleeves (make 2)')?.text).toContain('rolled cuffs');

    const md = garmentInstructionsToMarkdown(ins);
    expect(md).toContain('- **Edge finishes:** bottom rolled · cuffs rolled');
    expect(md).not.toContain('beginning with 10 rows of 1×1 cuff ribbing');

    const ribbed = fitGarmentDeterministic({ garment: 'sweater', motifs: [] });
    const ribbedIns = generateGarmentInstructions(
      composeGarmentCore(ribbed.layout, {}, 'Ribbed sweater'),
      ribbed.layout,
      'Ribbed sweater',
    );
    expect(ribbedIns.hemFinish).toBe('ribbed');
    expect(ribbedIns.cuffFinish).toBe('ribbed');
    expect(ribbedIns.assemblyOrder.some((step) => step.section === 'Ribbing')).toBe(true);
    expect(garmentInstructionsToMarkdown(ribbedIns)).not.toContain('Edge finishes');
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
    layout.rib = { type: '2x2', rows: 4, cuffRows: 0, neckRows: 0 };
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
