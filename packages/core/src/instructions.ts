import { computeStats } from './chart.ts';
import { describeGauge, finishedSizeForGrid, gaugeMetrics, normalizeGauge } from './gauge.ts';
import { CRAFTS } from './presets.ts';
import type { ChartDoc, CraftId, FinishedSize, GaugeSpec } from './types.ts';

export interface InstructionRun {
  count: number;
  color: { id: string; name: string; hex: string; symbol: string } | null;
}

export interface InstructionRow {
  row: number;
  runs: InstructionRun[];
  text: string;
  stitches: number;
}

export interface Instructions {
  title: string;
  craft: CraftId;
  craftName: string;
  width: number;
  height: number;
  totalStitches: number;
  colorsUsed: number;
  colors: Array<{ id: string; name: string; hex: string; symbol: string; count: number }>;
  rows: InstructionRow[];
  notes: string[];
  /** Swatch/gauge used for finished size, or null when none is set. */
  gauge: GaugeSpec | null;
  /** Finished physical size derived from the grid and gauge, or null without a gauge. */
  finishedSize: FinishedSize | null;
}

const CRAFT_NOTES: Record<CraftId, string[]> = {
  pixel: [
    'Each square is one pixel. Work row by row, top to bottom.',
    'Empty squares are left transparent / unworked.',
  ],
  'cross-stitch': [
    'Each filled square is one full cross stitch. Empty squares are unstitched fabric.',
    'Use the symbol in each square together with the color legend to pick your floss.',
    'Work row by row, top to bottom; rows are numbered along the left edge.',
  ],
  'fuse-beads': [
    'Each filled square is one bead placed on the pegboard.',
    'Empty squares stay empty — do not place a bead there.',
    'Lay beads row by row, then iron according to your bead brand instructions.',
  ],
  'diamond-painting': [
    'Each filled square is one drill. Empty squares are left as blank canvas.',
    'Match the symbol in each cell to the color legend.',
    'Work in small sections; rows are numbered along the left edge.',
  ],
};

/** Row-by-row, run-length encoded instructions plus a palette legend. */
export function generateInstructions(doc: ChartDoc): Instructions {
  const stats = computeStats(doc);
  const gauge = normalizeGauge(doc.gauge ?? null);
  const finishedSize = finishedSizeForGrid(doc.width, doc.height, gauge);
  const rows: InstructionRow[] = doc.cells.map((row, r) => {
    const runs: InstructionRun[] = [];
    let stitches = 0;
    for (const v of row) {
      const colorInfo = v >= 0 && v < doc.palette.length ? doc.palette[v]! : null;
      if (colorInfo) stitches++;
      const last = runs[runs.length - 1];
      const same = last && (last.color?.id ?? null) === (colorInfo?.id ?? null);
      if (same) last.count += 1;
      else runs.push({ count: 1, color: colorInfo ? { ...colorInfo } : null });
    }
    const text = runs
      .map((run) => (run.color ? `${run.count} ${run.color.name} (${run.color.symbol})` : `${run.count} empty`))
      .join(', ');
    return { row: r + 1, runs, text, stitches };
  });
  return {
    title: doc.title,
    craft: doc.craft,
    craftName: CRAFTS[doc.craft].name,
    width: doc.width,
    height: doc.height,
    totalStitches: stats.totalStitches,
    colorsUsed: stats.colorsUsed,
    colors: stats.palette
      .filter((c) => c.count > 0)
      .map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol, count: c.count })),
    rows,
    notes: CRAFT_NOTES[doc.craft],
    gauge,
    finishedSize,
  };
}

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function finishedSizeLines(ins: Instructions): string[] {
  if (!ins.gauge || !ins.finishedSize) return [];
  const m = gaugeMetrics(ins.gauge);
  const yarn = ins.gauge.yarn ? ` · yarn: ${ins.gauge.yarn}` : '';
  const g = ins.gauge;
  return [
    `**Finished size:** ${fmt(ins.finishedSize.widthCm)} × ${fmt(ins.finishedSize.heightCm)} cm (${ins.width} × ${ins.height} grid)  `,
    `**Swatch gauge:** ${describeGauge(g)}${yarn} — ${fmt(m.stitchesPerCm)} stitches/cm · ${fmt(m.rowsPerCm)} rows/cm`,
  ];
}

export function instructionsToMarkdown(ins: Instructions): string {
  const out: string[] = [];
  out.push(`# ${ins.title}`);
  out.push('');
  out.push(`**Craft:** ${ins.craftName}  `);
  out.push(`**Grid:** ${ins.width} × ${ins.height}  `);
  out.push(`**Stitches / pieces:** ${ins.totalStitches}  `);
  out.push(`**Colors used:** ${ins.colorsUsed}`);
  const sizeLines = finishedSizeLines(ins);
  if (sizeLines.length) {
    out.push('');
    out.push(...sizeLines);
  }
  out.push('');
  if (ins.notes.length) {
    out.push('## Notes');
    for (const n of ins.notes) out.push(`- ${n}`);
    out.push('');
  }
  out.push('## Color legend');
  out.push('');
  out.push('| Symbol | Color | Hex | Count |');
  out.push('| --- | --- | --- | ---: |');
  for (const c of ins.colors) out.push(`| ${c.symbol} | ${c.name} | ${c.hex} | ${c.count} |`);
  out.push('');
  out.push('## Row-by-row instructions');
  out.push('');
  out.push('Runs are listed left → right. "empty" means leave the square unworked.');
  out.push('');
  out.push('```text');
  for (const row of ins.rows) out.push(`Row ${String(row.row).padStart(String(ins.height).length, ' ')}: ${row.text}`);
  out.push('```');
  return out.join('\n');
}

export function instructionsToText(ins: Instructions): string {
  const out: string[] = [];
  out.push(`${ins.title} — ${ins.craftName} — ${ins.width}x${ins.height}`);
  out.push(`Pieces: ${ins.totalStitches} · Colors used: ${ins.colorsUsed}`);
  if (ins.gauge && ins.finishedSize) {
    const m = gaugeMetrics(ins.gauge);
    out.push(
      `Finished size: ${fmt(ins.finishedSize.widthCm)} x ${fmt(ins.finishedSize.heightCm)} cm (${describeGauge(ins.gauge)}${ins.gauge.yarn ? `, yarn: ${ins.gauge.yarn}` : ''} — ${fmt(m.stitchesPerCm)} st/cm, ${fmt(m.rowsPerCm)} rows/cm)`,
    );
  }
  out.push('');
  out.push('Color legend:');
  for (const c of ins.colors) out.push(`  ${c.symbol}  ${c.name} ${c.hex} — ${c.count}`);
  out.push('');
  for (const n of ins.notes) out.push(`Note: ${n}`);
  out.push('');
  out.push('Rows (left → right):');
  for (const row of ins.rows) out.push(`Row ${row.row}: ${row.text}`);
  return out.join('\n');
}
