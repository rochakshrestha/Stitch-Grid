import { generateInstructions } from './instructions.ts';
import { createZip } from './zip.ts';
import type { RenderOptions } from './render.ts';
import type { ChartDoc } from './types.ts';

function escXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function colName(n: number): string {
  let out = '';
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    x = Math.floor((x - 1) / 26);
  }
  return out;
}

/** Generate a valid Excel (.xlsx) workbook with Chart and Legend worksheets. */
export function renderChartXLSX(doc: ChartDoc, opts: RenderOptions = {}): Uint8Array {
  const enc = new TextEncoder();
  const showSymbols = opts.showSymbols ?? true;
  const chartRows: string[] = [];
  for (let r = 0; r < doc.height; r++) {
    const cellsXml: string[] = [];
    for (let c = 0; c < doc.width; c++) {
      const idx = doc.cells[r]?.[c] ?? -1;
      if (idx < 0 || idx >= doc.palette.length) continue;
      const color = doc.palette[idx]!;
      const ref = `${colName(c + 1)}${r + 1}`;
      const label = showSymbols ? color.symbol : '';
      cellsXml.push(`<c r="${ref}" t="inlineStr"><is><t>${escXml(label)}</t></is></c>`);
    }
    chartRows.push(`<row r="${r + 1}">${cellsXml.join('')}</row>`);
  }

  const ins = generateInstructions(doc);
  const legendRows = [
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Symbol</t></is></c><c r="B1" t="inlineStr"><is><t>Name</t></is></c><c r="C1" t="inlineStr"><is><t>Hex</t></is></c><c r="D1" t="inlineStr"><is><t>Count</t></is></c></row>',
    ...ins.colors.map(
      (c, i) =>
        `<row r="${i + 2}"><c r="A${i + 2}" t="inlineStr"><is><t>${escXml(c.symbol)}</t></is></c><c r="B${i + 2}" t="inlineStr"><is><t>${escXml(c.name)}</t></is></c><c r="C${i + 2}" t="inlineStr"><is><t>${escXml(c.hex)}</t></is></c><c r="D${i + 2}"><v>${c.count}</v></c></row>`,
    ),
  ];

  const files: Record<string, string> = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="Chart" sheetId="1" r:id="rId1"/><sheet name="Legend" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>' +
      '</Relationships>',
    'xl/worksheets/sheet1.xml':
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${chartRows.join('')}</sheetData></worksheet>`,
    'xl/worksheets/sheet2.xml':
      `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${legendRows.join('')}</sheetData></worksheet>`,
  };

  return createZip(Object.entries(files).map(([name, body]) => ({ name, data: enc.encode(body) })));
}

/** Generate a valid Word (.docx) pattern sheet containing chart metadata, legend, and written rows. */
export function renderChartDOCX(doc: ChartDoc, _opts: RenderOptions = {}): Uint8Array {
  const enc = new TextEncoder();
  const ins = generateInstructions(doc);
  const para = (text: string, bold = false) =>
    `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${escXml(text)}</w:t></w:r></w:p>`;

  const body = [
    para(doc.title, true),
    para(`Craft: ${ins.craftName} | Grid: ${doc.width}x${doc.height} | Stitches: ${ins.totalStitches}`),
    para(''),
    para('Color Legend', true),
    ...ins.colors.map((c) => para(`${c.symbol}  ${c.name} (${c.hex}) — ${c.count} stitches`)),
    para(''),
    para('Row-by-row Instructions', true),
    ...ins.rows.map((r) => para(`${r.label ?? `Row ${r.row}`}: ${r.text}`)),
  ].join('');

  const files: Record<string, string> = {
    '[Content_Types].xml':
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '</Types>',
    '_rels/.rels':
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
    'word/document.xml':
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      body +
      '<w:sectPr/></w:body></w:document>',
  };

  return createZip(Object.entries(files).map(([name, bodyXml]) => ({ name, data: enc.encode(bodyXml) })));
}
