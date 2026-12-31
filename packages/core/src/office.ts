import { computeStats } from './chart.ts';
import { generateInstructions } from './instructions.ts';
import { CRAFTS } from './presets.ts';
import { renderChartPNG, type RenderOptions } from './render.ts';
import { createZip, type ZipEntry } from './zip.ts';
import type { ChartDoc } from './types.ts';

function escXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function colName(index: number): string {
  let n = index;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out || 'A';
}

function rgbHex(hex: string): string {
  const clean = hex.replace('#', '').toLowerCase();
  return `FF${clean.toUpperCase()}`;
}

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const n = parseInt(m[1]!, 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

function pngSize(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 24) return { width: 1200, height: 800 };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/* ------------------------------------------------------------------ */
/* XLSX — spreadsheet of colored, symbol-labeled cells + legend sheet  */
/* ------------------------------------------------------------------ */

export interface XlsxRenderOptions extends RenderOptions {
  /** Show palette symbols inside cells (default: craft dependent). */
  showSymbols?: boolean;
}

/**
 * Render a chart as an Excel workbook (.xlsx): a colored cell sheet with symbols
 * (each palette entry has its own cell fill / contrast font) and a Legend sheet.
 */
export function renderChartXLSX(doc: ChartDoc, opts: XlsxRenderOptions = {}): Uint8Array {
  const stats = computeStats(doc);
  const showSymbols = opts.showSymbols ?? CRAFTS[doc.craft].showSymbols;
  const palette = doc.palette;
  const colorStyleStart = 2;
  const headerStyle = colorStyleStart + palette.length;
  const totalXfs = headerStyle + 1;

  const accent = palette.length > 0 ? palette[0]!.hex : '#22736c';

  // Fonts: 0 default, 1 white bold (dark fills), 2 ink bold (light fills), 3 legend header bold
  const fonts =
    `<fonts count="4">` +
    `<font><sz val="10"/><color rgb="FF1D2B2F"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="9"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="9"/><color rgb="FF1D2B2F"/><name val="Calibri"/></font>` +
    `<font><b/><sz val="11"/><color rgb="FF1D2B2F"/><name val="Calibri"/></font>` +
    `</fonts>`;

  const fills =
    `<fills count="${palette.length + 2}">` +
    `<fill><patternFill patternType="none"/></fill>` +
    `<fill><patternFill patternType="gray125"/></fill>` +
    palette
      .map(
        (c) =>
          `<fill><patternFill patternType="solid"><fgColor rgb="${rgbHex(c.hex)}"/><bgColor indexed="64"/></patternFill></fill>`,
      )
      .join('') +
    `</fills>`;

  const thin = `<left style="thin"><color rgb="FFD9D2C3"/></left><right style="thin"><color rgb="FFD9D2C3"/></right><top style="thin"><color rgb="FFD9D2C3"/></top><bottom style="thin"><color rgb="FFD9D2C3"/></bottom><diagonal/>`;
  const borders = `<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${thin}</border></borders>`;

  const xfs: string[] = [];
  xfs.push(`<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>`);
  xfs.push(
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`,
  );
  palette.forEach((color, i) => {
    const fontId = luminance(color.hex) > 0.62 ? 2 : 1;
    xfs.push(
      `<xf numFmtId="0" fontId="${fontId}" fillId="${i + 2}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>`,
    );
  });
  xfs.push(
    `<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>`,
  );

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    fonts +
    fills +
    borders +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="${totalXfs}">${xfs.join('')}</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `<dxfs count="0"/>` +
    `<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>` +
    `</styleSheet>`;

  const rowsXml: string[] = [];
  for (let r = 0; r < doc.height; r++) {
    const cells: string[] = [];
    for (let c = 0; c < doc.width; c++) {
      const v = doc.cells[r]?.[c] ?? -1;
      if (v < 0 || v >= palette.length) continue;
      const color = palette[v]!;
      const ref = `${colName(c + 1)}${r + 1}`;
      const style = colorStyleStart + v;
      if (showSymbols) {
        cells.push(`<c r="${ref}" s="${style}" t="inlineStr"><is><t>${escXml(color.symbol)}</t></is></c>`);
      } else {
        cells.push(`<c r="${ref}" s="${style}"/>`);
      }
    }
    rowsXml.push(`<row r="${r + 1}" ht="18" customHeight="1">${cells.join('')}</row>`);
  }
  const lastCol = colName(Math.max(1, doc.width));
  const sheet1Xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>` +
    `<dimension ref="A1:${lastCol}${Math.max(1, doc.height)}"/>` +
    `<sheetViews><sheetView showGridLines="${opts.showGrid === false ? '0' : '1'}" workbookViewId="0"/></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="18"/>` +
    `<cols><col min="1" max="${Math.max(1, doc.width)}" width="3.6" customWidth="1"/></cols>` +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    `<pageMargins left="0.35" right="0.35" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>` +
    `<pageSetup orientation="${doc.width > doc.height ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="1"/>` +
    `</worksheet>`;

  const legendRows: string[] = [];
  const headers = ['Symbol', 'Color', 'Hex', 'Stitch', 'Count'];
  legendRows.push(
    `<row r="1">${headers
      .map((h, i) => `<c r="${colName(i + 1)}1" s="${headerStyle}" t="inlineStr"><is><t>${escXml(h)}</t></is></c>`)
      .join('')}</row>`,
  );
  const usedColors = stats.palette.filter((c) => c.count > 0);
  usedColors.forEach((color, idx) => {
    const r = idx + 2;
    const colorIdx = palette.findIndex((p) => p.id === color.id);
    const symbolStyle = colorIdx >= 0 ? colorStyleStart + colorIdx : 1;
    const stitch = color.stitch ? `${color.stitch.code}${color.stitch.noStitch ? ' (no stitch)' : ` (${color.stitch.consumes ?? 1}→${color.stitch.produces ?? 1})`}` : '';
    const vals: Array<{ text: string; style: number }> = [
      { text: color.symbol, style: symbolStyle },
      { text: color.name, style: 0 },
      { text: color.hex, style: 0 },
      { text: stitch, style: 0 },
      { text: String(color.count), style: 0 },
    ];
    legendRows.push(
      `<row r="${r}">${vals
        .map((v, i) => `<c r="${colName(i + 1)}${r}" s="${v.style}" t="inlineStr"><is><t>${escXml(v.text)}</t></is></c>`)
        .join('')}</row>`,
    );
  });
  const sheet2Xml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="A1:E${Math.max(1, usedColors.length + 1)}"/>` +
    `<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews>` +
    `<cols><col min="1" max="1" width="8" customWidth="1"/><col min="2" max="2" width="22" customWidth="1"/><col min="3" max="3" width="11" customWidth="1"/><col min="4" max="4" width="22" customWidth="1"/><col min="5" max="5" width="9" customWidth="1"/></cols>` +
    `<sheetData>${legendRows.join('')}</sheetData>` +
    `</worksheet>`;

  const workbookXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<bookViews><workbookView/></bookViews>` +
    `<sheets><sheet name="Chart" sheetId="1" r:id="rId1"/><sheet name="Legend" sheetId="2" r:id="rId2"/></sheets>` +
    `</workbook>`;

  const workbookRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
    `</Relationships>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
    `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
    `</Types>`;

  void accent;
  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: utf8(contentTypes) },
    { name: '_rels/.rels', data: utf8(rootRels) },
    { name: 'xl/workbook.xml', data: utf8(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: utf8(workbookRels) },
    { name: 'xl/styles.xml', data: utf8(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: utf8(sheet1Xml) },
    { name: 'xl/worksheets/sheet2.xml', data: utf8(sheet2Xml) },
  ];
  return createZip(entries);
}

/* ------------------------------------------------------------------ */
/* DOCX — printable pattern document with chart image + instructions   */
/* ------------------------------------------------------------------ */

export interface DocxRenderOptions extends RenderOptions {
  includeInstructions?: boolean;
}

function wordRun(text: string, opts: { bold?: boolean; size?: number; color?: string; mono?: boolean } = {}): string {
  const props: string[] = [];
  if (opts.bold) props.push('<w:b/>');
  if (opts.size) props.push(`<w:sz w:val="${Math.round(opts.size * 2)}"/><w:szCs w:val="${Math.round(opts.size * 2)}"/>`);
  if (opts.color) props.push(`<w:color w:val="${opts.color}"/>`);
  if (opts.mono) props.push('<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/>');
  const rPr = props.length > 0 ? `<w:rPr>${props.join('')}</w:rPr>` : '';
  return `<w:r>${rPr}<w:t xml:space="preserve">${escXml(text)}</w:t></w:r>`;
}

function wordParagraph(runs: string[], opts: { style?: string; spacingAfter?: number; keepNext?: boolean } = {}): string {
  const pPr: string[] = [];
  if (opts.style) pPr.push(`<w:pStyle w:val="${opts.style}"/>`);
  if (opts.keepNext) pPr.push('<w:keepNext/>');
  if (opts.spacingAfter !== undefined) pPr.push(`<w:spacing w:after="${opts.spacingAfter}"/>`);
  return `<w:p>${pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : ''}${runs.join('')}</w:p>`;
}

/** Render a chart as a Word document (.docx): chart image, legend and written rows. */
export function renderChartDOCX(doc: ChartDoc, opts: DocxRenderOptions = {}): Uint8Array {
  const ins = generateInstructions(doc);
  const includeInstructions = opts.includeInstructions !== false;
  const showSymbols = opts.showSymbols ?? CRAFTS[doc.craft].showSymbols;
  const pngOpts: RenderOptions = {
    cellSize: Math.max(8, Math.min(opts.cellSize ?? 22, Math.floor(2200 / Math.max(doc.width, doc.height)))),
    showGrid: opts.showGrid,
    showCells: opts.showCells,
    showSymbols,
    showNumbers: opts.showNumbers,
    showLegend: opts.showLegend,
    showTitle: opts.showTitle,
    borderOpacity: opts.borderOpacity,
    borderWidth: opts.borderWidth,
    gridOpacity: opts.gridOpacity,
    gridColor: opts.gridColor,
    gridContrast: opts.gridContrast,
    startCol: opts.startCol,
    startRow: opts.startRow,
    majorEvery: opts.majorEvery,
    minorEvery: opts.minorEvery,
  };
  const png = renderChartPNG(doc, pngOpts);
  const size = pngSize(png);
  const emuPerPx = 9525;
  const maxCx = 5943600; // 6.5 in
  const maxCy = 6858000; // 7.5 in
  const scale = Math.min(1, maxCx / (size.width * emuPerPx), maxCy / (size.height * emuPerPx));
  const cx = Math.max(1, Math.round(size.width * emuPerPx * scale));
  const cy = Math.max(1, Math.round(size.height * emuPerPx * scale));

  const body: string[] = [];
  body.push(wordParagraph([wordRun(doc.title, { bold: true, size: 18 })], { style: 'Title', spacingAfter: 60 }));
  const metaBits = [ins.craftName, `${doc.width} × ${doc.height}`, `${ins.totalStitches} stitches`, `${ins.colorsUsed} colors`];
  if (ins.finishedSize) metaBits.push(`${Math.round(ins.finishedSize.widthCm * 100) / 100} × ${Math.round(ins.finishedSize.heightCm * 100) / 100} cm`);
  body.push(wordParagraph([wordRun(metaBits.join(' · '), { size: 10, color: '5D7075' })], { spacingAfter: 120 }));

  const drawing =
    `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing>` +
    `<wp:inline distT="0" distB="0" distL="0" distR="0" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">` +
    `<wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="1" name="Chart"/>` +
    `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
    `<pic:nvPicPr><pic:cNvPr id="0" name="chart.png"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    `</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  body.push(drawing);

  if (includeInstructions) {
    body.push(wordParagraph([`<w:r><w:br w:type="page"/></w:r>`], { spacingAfter: 0 }));
    if (ins.notes.length > 0) {
      body.push(wordParagraph([wordRun('Notes', { bold: true, size: 13 })], { spacingAfter: 60, keepNext: true }));
      for (const note of ins.notes) body.push(wordParagraph([wordRun(`• ${note}`, { size: 10 })], { spacingAfter: 30 }));
    }
    body.push(wordParagraph([wordRun(ins.stitchAware ? 'Stitch key' : 'Color legend', { bold: true, size: 13 })], { spacingAfter: 60, keepNext: true }));
    for (const color of ins.colors) {
      const stitch = color.stitch ? ` · ${color.stitch.code}${color.stitch.noStitch ? ' (no stitch)' : ` (${color.stitch.consumes ?? 1}→${color.stitch.produces ?? 1})`}` : '';
      body.push(wordParagraph([wordRun(`${color.symbol}  ${color.name} (${color.hex})${stitch} — ${color.count}`, { size: 10, mono: true })], { spacingAfter: 20 }));
    }
    body.push(wordParagraph([wordRun('Written rows', { bold: true, size: 13 })], { spacingAfter: 60, keepNext: true }));
    for (const row of ins.rows) {
      if (ins.stitchAware) {
        const meta: string[] = [];
        if (row.side) meta.push(row.side);
        if (row.direction) meta.push(row.direction === 'rtl' ? '←' : '→');
        const label = `${row.label ?? `${ins.pattern.rowWord} ${row.row}`}${meta.length > 0 ? ` (${meta.join(', ')})` : ''}: `;
        const counts = row.produced !== undefined ? ` (${row.used ?? row.produced} used → ${row.produced} sts)` : '';
        body.push(wordParagraph([wordRun(label, { bold: true, size: 10 }), wordRun(`${row.text}${counts}`, { size: 10 })], { spacingAfter: 20 }));
      } else {
        body.push(wordParagraph([wordRun(`Row ${row.row}: `, { bold: true, size: 10 }), wordRun(row.text, { size: 10 })], { spacingAfter: 20 }));
      }
    }
  }

  const documentXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    `<w:body>${body.join('')}` +
    `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>` +
    `</w:body></w:document>`;

  const stylesXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">` +
    `<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="60" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
    `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>` +
    `<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>` +
    `</w:styles>`;

  const documentRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/chart.png"/>` +
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    `</Relationships>`;

  const rootRels =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>` +
    `</Relationships>`;

  const contentTypes =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
    `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
    `<Default Extension="xml" ContentType="application/xml"/>` +
    `<Default Extension="png" ContentType="image/png"/>` +
    `<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>` +
    `<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>` +
    `</Types>`;

  const entries: ZipEntry[] = [
    { name: '[Content_Types].xml', data: utf8(contentTypes) },
    { name: '_rels/.rels', data: utf8(rootRels) },
    { name: 'word/document.xml', data: utf8(documentXml) },
    { name: 'word/_rels/document.xml.rels', data: utf8(documentRels) },
    { name: 'word/styles.xml', data: utf8(stylesXml) },
    { name: 'word/media/chart.png', data: png },
  ];
  return createZip(entries);
}
