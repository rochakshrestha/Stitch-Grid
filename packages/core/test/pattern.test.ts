import { describe, expect, test } from 'bun:test';
import {
  CRAFTS,
  applyOps,
  checkPattern,
  createChartDoc,
  createQrChartDoc,
  generateQrMatrix,
  defaultProgress,
  effectivePattern,
  generateInstructions,
  instructionsToMarkdown,
  instructionsToText,
  maxCursorForGrid,
  normalizeGauge,
  normalizeProgress,
  renderChartPDF,
  usesStitchSemantics,
  type PaletteInputColor,
} from '../src/index.ts';
import { renderChartSVG } from '../src/render.ts';
import { renderChartDOCX, renderChartXLSX } from '../src/office.ts';

const KNIT_PALETTE: PaletteInputColor[] = [
  { id: 'knit', name: 'Knit', hex: '#f6e7c8', symbol: 'K', stitch: { code: 'k', label: 'knit', consumes: 1, produces: 1 } },
  { id: 'purl', name: 'Purl', hex: '#b9c4bd', symbol: 'P', stitch: { code: 'p', label: 'purl', consumes: 1, produces: 1 } },
  { id: 'yo', name: 'Yarn over', hex: '#f9a825', symbol: 'O', stitch: { code: 'yo', label: 'yarn over', consumes: 0, produces: 1 } },
  { id: 'k2tog', name: 'K2tog', hex: '#e0603c', symbol: '/', stitch: { code: 'k2tog', label: 'knit 2 together', consumes: 2, produces: 1 } },
  { id: 'empty', name: 'No stitch', hex: '#efe6d4', symbol: '.', stitch: { code: '-', consumes: 0, produces: 0, noStitch: true } },
];

function knitDoc() {
  return createChartDoc({
    id: 'knit',
    title: 'Knit sample',
    craft: 'knitting',
    width: 4,
    height: 3,
    palette: KNIT_PALETTE,
    rows: ['KKP.', 'KO/.', 'KKK.'],
  });
}

describe('knitting & crochet foundation', () => {
  test('new crafts exist with stitch-aware default palettes', () => {
    expect(usesStitchSemantics('knitting')).toBe(true);
    expect(usesStitchSemantics('crochet')).toBe(true);
    expect(usesStitchSemantics('pixel')).toBe(false);
    const knit = createChartDoc({ craft: 'knitting' });
    expect(knit.width).toBe(30);
    expect(knit.palette.find((c) => c.id === 'knit')!.stitch?.code).toBe('k');
    expect(knit.palette.find((c) => c.id === 'k2tog')!.stitch).toMatchObject({ consumes: 2, produces: 1 });
    expect(knit.palette.find((c) => c.id === 'no-stitch')!.stitch?.noStitch).toBe(true);
    const crochet = createChartDoc({ craft: 'crochet' });
    expect(crochet.palette.find((c) => c.id === 'single-crochet')!.stitch?.code).toBe('sc');
    expect(CRAFTS.crochet.showSymbols).toBe(true);
    expect(() =>
      createChartDoc({ craft: 'knitting', palette: [{ name: 'Bad', hex: '#fff', stitch: { code: '' } }] }),
    ).toThrow(/code is required/);
  });

  test('custom palette keeps normalized stitch metadata', () => {
    const doc = createChartDoc({ craft: 'knitting', palette: KNIT_PALETTE, width: 2, height: 1 });
    expect(doc.palette[0]!.stitch).toEqual({ code: 'k', label: 'knit', consumes: 1, produces: 1 });
    expect(doc.palette[2]!.stitch).toEqual({ code: 'yo', label: 'yarn over', consumes: 0, produces: 1 });
    const updated = applyOps(doc, [
      { type: 'paletteUpdate', id: 'knit', stitch: { code: 'k', label: 'knit st', consumes: 1, produces: 1 } },
      { type: 'paletteUpdate', id: 'purl', stitch: null },
    ]);
    expect(updated.palette[0]!.stitch).toEqual({ code: 'k', label: 'knit st', consumes: 1, produces: 1 });
    expect(updated.palette[1]!.stitch).toBeUndefined();
  });

  test('pattern settings normalize, persist through ops and resolve defaults', () => {
    const doc = createChartDoc({ craft: 'knitting', pattern: { mode: 'round', start: 'right', rowWord: 'Rnd', notes: 'in the round' } });
    expect(doc.pattern).toEqual({ mode: 'round', start: 'right', rowWord: 'Rnd', notes: 'in the round' });
    expect(effectivePattern(doc)).toEqual({ mode: 'round', start: 'right', rowWord: 'Rnd', notes: 'in the round' });
    const after = applyOps(doc, [{ type: 'set', cells: [[1, 1, 'knit']] }]);
    expect(after.pattern).toEqual(doc.pattern);
    expect(effectivePattern({ craft: 'crochet', pattern: null })).toEqual({ mode: 'flat', start: 'left', rowWord: 'Row', notes: null });
    expect(effectivePattern({ craft: 'knitting', pattern: { mode: 'round' } }).rowWord).toBe('Rnd');
    expect(() => createChartDoc({ craft: 'knitting', pattern: { mode: 'sideways' } as never })).toThrow(/mode/);
  });
});

describe('QR code charts', () => {
  test('encodes content into modules and builds a chart with quiet zone + module scale', () => {
    const matrix = generateQrMatrix('https://example.com', { contentType: 'url', errorCorrection: 'M' });
    expect(matrix.size).toBeGreaterThanOrEqual(21);
    expect(matrix.version).toBeGreaterThanOrEqual(1);
    expect(matrix.modules).toHaveLength(matrix.size);
    expect((matrix.size - 17) % 4).toBe(0);
    expect(matrix.modules.flat().some(Boolean)).toBe(true);

    const result = createQrChartDoc({ text: 'https://example.com', contentType: 'url', moduleSize: 2, quietZone: 3, errorCorrection: 'M', craft: 'cross-stitch' });
    expect(result.width).toBe((matrix.size + 6) * 2);
    expect(result.width).toBe(result.height);
    expect(result.doc.craft).toBe('cross-stitch');
    expect(result.doc.palette.map((c) => c.hex)).toEqual(['#ffffff', '#111111']);
    // quiet zone is light
    expect(result.doc.cells[0]![0]).toBe(0);
    // finder pattern dark module appears near top-left of the QR area
    const offset = 3 * 2;
    expect(result.doc.cells[offset]![offset]).toBe(1);

    const emptyLight = createQrChartDoc({ text: 'HELLO', quietZone: 0, leaveLightEmpty: true });
    const lightCell = emptyLight.matrix.modules.flatMap((row, r) => row.map((dark, c) => ({ dark, r, c }))).find((m) => !m.dark)!;
    expect(emptyLight.doc.cells[lightCell.r]![lightCell.c]).toBe(-1);
  });

  test('validates content, prefixes and chart size limits', () => {
    expect(generateQrMatrix('hello@example.com', { contentType: 'email' }).size).toBeGreaterThan(0);
    expect(generateQrMatrix('+1 555 010 1234', { contentType: 'phone' }).size).toBeGreaterThan(0);
    expect(() => generateQrMatrix('', {})).toThrow(/empty/);
    expect(() => generateQrMatrix('not-an-email', { contentType: 'email' })).toThrow(/valid email/);
    expect(() => createQrChartDoc({ text: 'x'.repeat(1500), errorCorrection: 'H', moduleSize: 4 })).toThrow(/limit|too long|could not encode/i);
    expect(createQrChartDoc({ text: 'SHORT', title: 'My QR' }).doc.title).toBe('My QR');
  });
});

describe('tileRegion op', () => {
  test('tiles a motif across and down with optional gaps and clipping', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 7, height: 5 });
    const out = applyOps(doc, [
      { type: 'set', cells: [[1, 1, 'red'], [1, 2, 'blue'], [2, 1, 'green']] },
      { type: 'tileRegion', row1: 1, col1: 1, row2: 2, col2: 2, repeatCols: 3, repeatRows: 2, gapCols: 1, gapRows: 0 },
    ]);
    // horizontal copies at col 4 and clipped col 7
    expect(out.cells[0]![0]).toBe(0);
    expect(out.cells[0]![3]).toBe(0);
    expect(out.cells[0]![4]).toBe(4);
    expect(out.cells[0]![6]).toBe(0);
    // vertical copy starts row 3
    expect(out.cells[2]![0]).toBe(0);
    expect(out.cells[3]![0]).toBe(3);
    expect(out.cells[3]![1]).toBe(-1);
    // invalid repeat counts
    expect(() => applyOps(doc, [{ type: 'tileRegion', row1: 1, col1: 1, row2: 1, col2: 1, repeatCols: 0 }])).toThrow(/1 to 100/);
  });

  test('tiles a motif right-to-left when direction is rtl', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 7, height: 3 });
    const red = doc.palette.findIndex((c) => c.id === 'red');
    const blue = doc.palette.findIndex((c) => c.id === 'blue');
    const green = doc.palette.findIndex((c) => c.id === 'green');
    const out = applyOps(doc, [
      { type: 'set', cells: [[1, 6, 'red'], [1, 7, 'blue'], [2, 7, 'green']] },
      { type: 'tileRegion', row1: 1, col1: 6, row2: 2, col2: 7, repeatCols: 3, repeatRows: 1, gapCols: 1, direction: 'rtl' },
    ]);
    // original at cols 6-7, copy at cols 3-4, clipped copy at cols 1-2
    expect(out.cells[0]![5]).toBe(red);
    expect(out.cells[0]![6]).toBe(blue);
    expect(out.cells[0]![2]).toBe(red);
    expect(out.cells[0]![3]).toBe(blue);
    // third copy starts at column 0 and clips, leaving its right-hand blue column visible
    expect(out.cells[0]![0]).toBe(blue);
    expect(out.cells[1]![6]).toBe(green);
    expect(() =>
      applyOps(doc, [
        {
          type: 'tileRegion',
          row1: 1,
          col1: 1,
          row2: 1,
          col2: 1,
          direction: 'sideways' as 'ltr',
        },
      ]),
    ).toThrow(/direction/);
  });
});

describe('stitch-aware written instructions', () => {
  test('flat rows alternate direction and count consumed/produced stitches', () => {
    const doc = knitDoc();
    const ins = generateInstructions(doc);
    expect(ins.stitchAware).toBe(true);
    expect(ins.pattern.mode).toBe('flat');
    expect(ins.rows).toHaveLength(3);
    // Row 1 is the bottom row: K K K . -> k3 (worked left->right, RS)
    expect(ins.rows[0]).toMatchObject({ side: 'RS', direction: 'ltr', used: 3, produced: 3, diff: null, text: 'k3' });
    // Row 2: K O / . -> worked right->left on WS: k2tog, yo, k => used 3, produced 3
    expect(ins.rows[1]).toMatchObject({ side: 'WS', direction: 'rtl', used: 3, produced: 3, diff: 0, text: 'k2tog, yo, k' });
    // Row 3 is the top row: K K P . -> k2, p (worked left->right, RS)
    expect(ins.rows[2]).toMatchObject({ side: 'RS', direction: 'ltr', used: 3, produced: 3, diff: 0, text: 'k2, p' });
    const md = instructionsToMarkdown(ins);
    expect(md).toContain('## Stitch key');
    expect(md).toContain('Row 1 (RS, →): k3 (3 used → 3 sts)');
    expect(md).toContain('Row 2 (WS, ←): k2tog, yo, k (3 used → 3 sts)');
    expect(md).toContain('Row 3 (RS, →): k2, p (3 used → 3 sts)');
    const txt = instructionsToText(ins);
    expect(txt).toContain('Row 2 (WS, ←): k2tog, yo, k (3 used → 3 sts)');
  });

  test('round mode stays in one direction and c2c uses diagonals', () => {
    const round = createChartDoc({
      craft: 'knitting',
      width: 3,
      height: 2,
      palette: KNIT_PALETTE,
      rows: ['KKK', 'PPP'],
      pattern: { mode: 'round' },
    });
    const rIns = generateInstructions(round);
    expect(rIns.pattern.rowWord).toBe('Rnd');
    expect(rIns.rows[0]).toMatchObject({ side: 'RS', direction: 'ltr', text: 'p3' });
    expect(rIns.rows[1]).toMatchObject({ side: 'RS', direction: 'ltr', text: 'k3' });

    const c2c = createChartDoc({
      craft: 'crochet',
      width: 2,
      height: 2,
      palette: KNIT_PALETTE,
      rows: ['KK', 'KP'],
      pattern: { mode: 'c2c' },
    });
    const cIns = generateInstructions(c2c);
    expect(cIns.rows).toHaveLength(3); // 2 + 2 - 1 diagonals
    expect(cIns.rows[0]!.text).toBe('k');
    expect(cIns.rows[2]!.text).toBe('p');
  });

  test('pixel instructions remain unchanged', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 4, height: 1, rows: ['..RB'] });
    const ins = generateInstructions(doc);
    expect(ins.stitchAware).toBe(false);
    expect(ins.rows[0]!.text).toBe('2 empty, 1 Red (R), 1 Blue (B)');
    expect(instructionsToMarkdown(ins)).toContain('| R | Red | #e53935 | 1 |');
  });
});

describe('checkPattern', () => {
  test('balanced knitting chart passes and mismatch is reported per row', () => {
    const ok = checkPattern(knitDoc());
    expect(ok.applicable).toBe(true);
    expect(ok.ok).toBe(true);
    expect(ok.rows[0]).toMatchObject({ used: 3, produced: 3, expected: null, diff: null });
    expect(ok.rows[1]).toMatchObject({ used: 3, produced: 3, expected: 3, diff: 0 });
    expect(ok.rows[2]).toMatchObject({ used: 3, produced: 3, expected: 3, diff: 0 });

    const bad = createChartDoc({
      craft: 'knitting',
      width: 4,
      height: 3,
      palette: KNIT_PALETTE,
      rows: ['KKK.', 'KKKK', 'KKK.'],
    });
    const res = checkPattern(bad);
    expect(res.ok).toBe(false);
    expect(res.errorCount).toBeGreaterThanOrEqual(1);
    const issue = res.issues.find((i) => i.code === 'stitch-mismatch' && i.row === 2);
    expect(issue?.message).toContain('Row 2 uses 4 stitches, but row 1 produced 3 (+1)');
    expect(res.rows[1]).toMatchObject({ used: 4, expected: 3, diff: 1 });
    const badIns = generateInstructions(bad);
    expect(badIns.rows[1]).toMatchObject({ used: 4, produced: 4, diff: 1 });
  });

  test('non-stitch craft reports stats and warnings without stitch errors', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 3, height: 2, rows: ['RR.', '...'] });
    const res = checkPattern(doc);
    expect(res.applicable).toBe(false);
    expect(res.ok).toBe(true);
    expect(res.issues.some((i) => i.code === 'empty-row' && i.row === 1)).toBe(true);
  });
});

describe('progress normalization', () => {
  test('clamps cursor, brightness and dedupes marks', () => {
    const p = normalizeProgress(
      { direction: 'column', cursor: 99, start: 'end', dim: 'done', brightness: 5, done: ['1,1', '1,1', 'bad', '2,3'] },
      (d) => maxCursorForGrid(4, 3, d),
    );
    expect(p).toEqual({ direction: 'column', cursor: 4, start: 'end', dim: 'done', brightness: 0.75, done: ['1,1', '2,3'] });
    expect(defaultProgress()).toMatchObject({ direction: 'row', cursor: 1, dim: 'except-current' });
    expect(normalizeProgress({ direction: 'nope', cursor: -5, brightness: 0, done: [] }, (d) => maxCursorForGrid(4, 3, d)).cursor).toBe(1);
    expect(() => normalizeProgress('nope', () => 1)).toThrow();
  });
});

describe('PDF and legend-only rendering', () => {
  test('vector PDF renders single and multi-page documents', () => {
    const doc = knitDoc();
    const single = renderChartPDF(doc, { showTitle: true, showSymbols: true, cellSize: 22 });
    const text = new TextDecoder().decode(single);
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('/Type /Catalog');
    expect(text).toContain('/Count 1');
    expect(text).toContain('Knit sample');
    expect(text).toContain('Knit');
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);

    const multi = renderChartPDF(doc, { pageCols: 2, pageRows: 2, showTitle: true });
    const mText = new TextDecoder().decode(multi);
    expect(mText).toContain('/Count 4');
    expect((mText.match(/\/Type \/Page\b/g) ?? []).length).toBe(4);
    expect(mText).toContain('Page 1 of 4');
  });

  test('office exports produce valid ZIP packages with chart content', () => {
    const doc = knitDoc();
    const xlsx = renderChartXLSX(doc, { showSymbols: true });
    expect(Array.from(xlsx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const xlsxText = new TextDecoder().decode(xlsx);
    expect(xlsxText).toContain('[Content_Types].xml');
    expect(xlsxText).toContain('xl/workbook.xml');
    expect(xlsxText).toContain('xl/styles.xml');
    expect(xlsxText).toContain('xl/worksheets/sheet1.xml');
    expect(xlsxText).toContain('xl/worksheets/sheet2.xml');
    expect(xlsxText).toContain('Knit');

    const docx = renderChartDOCX(doc, { showTitle: true });
    expect(Array.from(docx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const docxText = new TextDecoder().decode(docx);
    expect(docxText).toContain('word/document.xml');
    expect(docxText).toContain('word/media/chart.png');
    expect(docxText).toContain('Knit sample');
    expect(docxText).toContain('Stitch key');
    expect(docxText).toContain('k2tog, yo, k');
  });

  test('printed grid numbers run right-to-left and bottom-to-top (Stitch Fiddle order)', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 3, height: 2, palette: [{ name: 'Red', hex: '#ff0000', symbol: 'R' }] });
    const svg = renderChartSVG(doc, { cellSize: 20, showNumbers: true, showLegend: false, showSymbols: false });
    // Column headers are drawn above the grid (y=32): left-to-right labels are 3, 2, 1.
    const colLabels = [...svg.matchAll(/<text x="([^"]+)" y="32"[^>]*>([^<]+)<\/text>/g)]
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map((m) => m[2]);
    expect(colLabels).toEqual(['3', '2', '1']);
    // Row headers share x=31 (left gutter): top-to-bottom labels are 2, 1.
    const rowLabels = [...svg.matchAll(/<text x="31" y="([^"]+)"[^>]*>([^<]+)<\/text>/g)]
      .sort((a, b) => Number(a[1]) - Number(b[1]))
      .map((m) => m[2]);
    expect(rowLabels).toEqual(['2', '1']);
  });

  test('custom start numbers and grid highlight intervals', () => {
    const doc = createChartDoc({ craft: 'pixel', width: 12, height: 12, palette: [{ name: 'Red', hex: '#ff0000', symbol: 'R' }], rows: Array.from({ length: 12 }, () => 'R'.repeat(12)) });
    const svg = renderChartSVG(doc, { startCol: 5, startRow: -2, majorEvery: 4, minorEvery: 2, showNumbers: true, gridOpacity: 1 });
    expect(svg).toContain('>5</text>');
    expect(svg).toContain('>16</text>');
    expect(svg).toContain('>-2</text>');
    expect(svg).toContain('>9</text>');
    // 12x12 with majorEvery=4 → 2 vertical + 2 horizontal bold guide lines
    expect((svg.match(/stroke-opacity="0.42"/g) ?? []).length).toBe(4);
    const pdf = renderChartPDF(doc, { startCol: 3, startRow: 4, majorEvery: 3, minorEvery: 0 });
    const pdfText = new TextDecoder().decode(pdf);
    expect(pdfText).toContain('(3)');
    expect(pdfText).toContain('(4)');
  });

  test('legend-only SVG omits cells and grid', () => {
    const doc = knitDoc();
    const full = renderChartSVG(doc, { showCells: true });
    const legendOnly = renderChartSVG(doc, { showCells: false, showTitle: true });
    expect(full).toContain('fill="#fbfaf7"');
    expect(legendOnly).not.toContain('fill="#fbfaf7"');
    expect(legendOnly).not.toContain('<line');
    expect(legendOnly).toContain('Knit');
    expect(legendOnly).toContain('Knit sample');
    expect(renderChartPDF(doc, { showCells: false }).length).toBeGreaterThan(400);
  });
});

void normalizeGauge;
