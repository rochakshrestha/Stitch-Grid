import { computeStats } from './chart.ts';
import { describeGauge, finishedSizeForGrid, gaugeMetrics, normalizeGauge } from './gauge.ts';
import { escapeMarkdown } from './markdown.ts';
import { effectivePattern, effectiveStitch, isStitchAware, type EffectivePattern } from './pattern.ts';
import { CRAFTS } from './presets.ts';
import type { ChartDoc, CraftId, FinishedSize, GaugeSpec, StitchSpec } from './types.ts';

export interface InstructionRun {
  count: number;
  color: { id: string; name: string; hex: string; symbol: string; stitch?: StitchSpec } | null;
  /** Resolved stitch code when the chart is stitch-aware. */
  stitch?: string | null;
  /** Visual spacer that is not worked. */
  noStitch?: boolean;
}

export interface InstructionRow {
  row: number;
  runs: InstructionRun[];
  text: string;
  stitches: number;
  /** Stitches consumed from the previous row (stitch-aware charts). */
  used?: number;
  /** Stitches produced for the next row (stitch-aware charts). */
  produced?: number;
  /** used − previous row's produced (null for the first row and non-stitch-aware charts). */
  diff?: number | null;
  /** Human label, e.g. "Row 1", "Rnd 2", "Diagonal 3". */
  label?: string;
  /** Working direction for stitch-aware patterns. */
  direction?: 'ltr' | 'rtl';
  /** Right side / wrong side marker for flat knitting. */
  side?: 'RS' | 'WS' | null;
}

export interface Instructions {
  title: string;
  craft: CraftId;
  craftName: string;
  width: number;
  height: number;
  totalStitches: number;
  colorsUsed: number;
  colors: Array<{ id: string; name: string; hex: string; symbol: string; count: number; stitch?: StitchSpec }>;
  rows: InstructionRow[];
  notes: string[];
  /** Swatch/gauge used for finished size, or null when none is set. */
  gauge: GaugeSpec | null;
  /** Finished physical size derived from the grid and gauge, or null without a gauge. */
  finishedSize: FinishedSize | null;
  /** Written-pattern settings in effect. */
  pattern: EffectivePattern;
  /** True when palette entries carry stitch semantics (knitting/crochet). */
  stitchAware: boolean;
}

const CRAFT_NOTES: Record<CraftId, string[]> = {
  pixel: [
    'Each square is one pixel. Work row by row, from the bottom row upward as numbered.',
    'Empty squares are left transparent / unworked.',
  ],
  'cross-stitch': [
    'Each filled square is one full cross stitch. Empty squares are unstitched fabric.',
    'Use the symbol in each square together with the color legend to pick your floss.',
    'Rows are numbered along the left edge from the bottom up; row 1 is the bottom row.',
  ],
  'fuse-beads': [
    'Each filled square is one bead placed on the pegboard.',
    'Empty squares stay empty — do not place a bead there.',
    'Lay beads row by row, then iron according to your bead brand instructions.',
  ],
  'diamond-painting': [
    'Each filled square is one drill. Empty squares are left as blank canvas.',
    'Match the symbol in each cell to the color legend.',
    'Work in small sections; rows are numbered along the left edge from the bottom up.',
  ],
  knitting: [
    'Each filled square is one stitch; empty squares are no-stitch spacers and are not worked.',
    'Stitch codes, consumption and production come from each palette entry’s stitch settings.',
    'For flat knitting, odd rows are right side (RS) and even rows are wrong side (WS); row direction alternates.',
  ],
  crochet: [
    'Each filled square is one crochet stitch or block; empty squares are left unworked.',
    'Stitch codes, consumption and production come from each palette entry’s stitch settings.',
    'Use flat rows for standard graphgans, or switch to corner-to-corner (C2C) for diagonal blocks.',
  ],
};

function fmt(n: number): string {
  return String(Math.round(n * 100) / 100);
}

function colorInfoOf(doc: ChartDoc, v: number): InstructionRun['color'] {
  if (v < 0 || v >= doc.palette.length) return null;
  const c = doc.palette[v]!;
  return { id: c.id, name: c.name, hex: c.hex, symbol: c.symbol, ...(c.stitch ? { stitch: c.stitch } : {}) };
}

function groupRuns(indices: number[], doc: ChartDoc, stitchAware: boolean): InstructionRun[] {
  const runs: InstructionRun[] = [];
  for (const v of indices) {
    const color = colorInfoOf(doc, v);
    const last = runs[runs.length - 1];
    const same = last && (last.color?.id ?? null) === (color?.id ?? null);
    if (same) {
      last.count += 1;
      continue;
    }
    if (color && stitchAware) {
      const st = effectiveStitch(doc.palette[v]!);
      runs.push({ count: 1, color, stitch: st.noStitch ? null : st.code, ...(st.noStitch ? { noStitch: true } : {}) });
    } else {
      runs.push({ count: 1, color });
    }
  }
  return runs;
}

function legacyRowText(runs: InstructionRun[]): string {
  return runs
    .map((run) => (run.color ? `${run.count} ${run.color.name} (${run.color.symbol})` : `${run.count} empty`))
    .join(', ');
}

function stitchRunText(run: InstructionRun): string | null {
  if (!run.color || run.noStitch) return null;
  const dst = run.color.stitch;
  const st = dst ? effectiveStitch({ ...run.color, stitch: dst }) : null;
  const code = run.stitch ?? st?.code ?? run.color.symbol;
  if (run.count === 1) return code;
  return code.includes(' ') ? `${code} ×${run.count}` : `${code}${run.count}`;
}

function stitchRowText(runs: InstructionRun[]): string {
  const parts = runs.map(stitchRunText).filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(', ') : '—';
}

function rowCounts(runs: InstructionRun[], doc: ChartDoc, stitchAware: boolean): { used: number; produced: number } {
  if (!stitchAware) {
    const stitches = runs.reduce((sum, run) => sum + (run.color ? run.count : 0), 0);
    return { used: stitches, produced: stitches };
  }
  let used = 0;
  let produced = 0;
  for (const run of runs) {
    if (!run.color || run.noStitch) continue;
    const st = effectiveStitch(run.color);
    used += st.consumes * run.count;
    produced += st.produces * run.count;
  }
  return { used, produced };
}

function buildRow(
  rowNumber: number,
  indices: number[],
  doc: ChartDoc,
  stitchAware: boolean,
  opts: { reverse?: boolean; label: string; side?: 'RS' | 'WS' | null; direction?: 'ltr' | 'rtl' } = { label: `Row ${rowNumber}` },
): InstructionRow {
  let runs = groupRuns(indices, doc, stitchAware);
  if (opts.reverse) runs = [...runs].reverse();
  const stitches = indices.reduce((sum, v) => sum + (v >= 0 && v < doc.palette.length ? 1 : 0), 0);
  const counts = rowCounts(runs, doc, stitchAware);
  const text = stitchAware ? stitchRowText(runs) : legacyRowText(runs);
  return {
    row: rowNumber,
    runs,
    text,
    stitches,
    ...(stitchAware
      ? {
          used: counts.used,
          produced: counts.produced,
          label: opts.label,
          direction: opts.direction ?? 'ltr',
          side: opts.side ?? null,
        }
      : {}),
  };
}

function generateC2CRows(doc: ChartDoc, pattern: EffectivePattern, stitchAware: boolean): InstructionRow[] {
  const rows: InstructionRow[] = [];
  const maxDiag = doc.width + doc.height - 1;
  const firstRtl = pattern.start === 'right';
  for (let d = 1; d <= maxDiag; d++) {
    const cells: Array<{ r: number; c: number }> = [];
    for (let r = 1; r <= doc.height; r++) {
      const c = d + 1 - r;
      if (c >= 1 && c <= doc.width) cells.push({ r, c });
    }
    cells.sort((a, b) => a.r - b.r);
    const rtl = firstRtl ? d % 2 === 1 : d % 2 === 0;
    if (rtl) cells.reverse();
    const indices = cells.map(({ r, c }) => doc.cells[r - 1]?.[c - 1] ?? -1);
    rows.push(
      buildRow(d, indices, doc, stitchAware, {
        label: `${pattern.rowWord} ${d}`,
        direction: rtl ? 'rtl' : 'ltr',
      }),
    );
  }
  return rows;
}

/** Row-by-row, run-length encoded instructions plus a palette legend. */
export function generateInstructions(doc: ChartDoc): Instructions {
  const stats = computeStats(doc);
  const gauge = normalizeGauge(doc.gauge ?? null);
  const finishedSize = finishedSizeForGrid(doc.width, doc.height, gauge);
  const pattern = effectivePattern(doc);
  const stitchAware = isStitchAware(doc);
  const firstRtl = pattern.start === 'right';

  let rows: InstructionRow[];
  if (stitchAware && pattern.mode === 'c2c') {
    rows = generateC2CRows(doc, pattern, stitchAware);
  } else {
    // Rows are numbered from the bottom up (Stitch Fiddle convention): row 1 is the bottom row.
    rows = doc.cells
      .map((row, r) => ({ row, internalRow: r + 1 }))
      .reverse()
      .map(({ row, internalRow }) => {
        const rowNumber = doc.height - internalRow + 1;
        let rtl = false;
        let side: 'RS' | 'WS' | null = null;
        if (stitchAware) {
          if (pattern.mode === 'flat') {
            rtl = firstRtl ? rowNumber % 2 === 1 : rowNumber % 2 === 0;
            side = doc.craft === 'knitting' ? (rowNumber % 2 === 1 ? 'RS' : 'WS') : null;
          } else if (pattern.mode === 'round') {
            rtl = pattern.start === 'right';
            side = doc.craft === 'knitting' ? 'RS' : null;
          }
        }
        return buildRow(rowNumber, row, doc, stitchAware, {
          reverse: rtl,
          label: `${pattern.rowWord} ${rowNumber}`,
          side,
          direction: rtl ? 'rtl' : 'ltr',
        });
      });
  }

  const notes = [...CRAFT_NOTES[doc.craft]];
  if (stitchAware) {
    notes.push('Stitch keys, consumption and production are editable in the palette — use them to keep increases and decreases balanced.');
  }
  if (pattern.notes) notes.push(pattern.notes);

  let previousProduced: number | null = null;
  for (const row of rows) {
    if (row.produced === undefined) continue;
    row.diff = previousProduced === null ? null : (row.used ?? 0) - previousProduced;
    previousProduced = row.produced;
  }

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
      .map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol, count: c.count, ...(c.stitch ? { stitch: c.stitch } : {}) })),
    rows,
    notes,
    gauge,
    finishedSize,
    pattern,
    stitchAware,
  };
}

function finishedSizeLines(ins: Instructions): string[] {
  if (!ins.gauge || !ins.finishedSize) return [];
  const m = gaugeMetrics(ins.gauge);
  const yarn = ins.gauge.yarn ? ` · yarn: ${escapeMarkdown(ins.gauge.yarn)}` : '';
  const g = ins.gauge;
  return [
    `**Finished size:** ${fmt(ins.finishedSize.widthCm)} × ${fmt(ins.finishedSize.heightCm)} cm (${ins.width} × ${ins.height} grid)  `,
    `**Swatch gauge:** ${escapeMarkdown(describeGauge(g))}${yarn} — ${fmt(m.stitchesPerCm)} stitches/cm · ${fmt(m.rowsPerCm)} rows/cm`,
  ];
}

function arrow(direction?: 'ltr' | 'rtl'): string {
  if (!direction) return '';
  return direction === 'rtl' ? '←' : '→';
}

function rowMarkdownLine(ins: Instructions, row: InstructionRow): string {
  if (!ins.stitchAware) return `${row.label?.replace(/\s*\d+$/, '') ?? 'Row'} ${String(row.row).padStart(String(ins.height).length, ' ')}: ${row.text}`;
  const meta: string[] = [];
  if (row.side) meta.push(row.side);
  if (row.direction) meta.push(arrow(row.direction));
  const metaText = meta.length > 0 ? ` (${meta.join(', ')})` : '';
  const label = row.label ?? `${ins.pattern.rowWord} ${row.row}`;
  const counts = row.produced !== undefined ? ` (${row.used ?? row.produced} used → ${row.produced} sts)` : '';
  return `${label}${metaText}: ${row.text}${counts}`;
}

export function instructionsToMarkdown(ins: Instructions): string {
  const out: string[] = [];
  out.push(`# ${escapeMarkdown(ins.title)}`);
  out.push('');
  out.push(`**Craft:** ${escapeMarkdown(ins.craftName)}  `);
  out.push(`**Grid:** ${ins.width} × ${ins.height}  `);
  out.push(`**Stitches / pieces:** ${ins.totalStitches}  `);
  out.push(`**Colors used:** ${ins.colorsUsed}`);
  if (ins.stitchAware) {
    out.push(`**Pattern mode:** ${escapeMarkdown(ins.pattern.mode)} · start ${escapeMarkdown(ins.pattern.start)}  `);
    out.push(`**Row word:** ${escapeMarkdown(ins.pattern.rowWord)}`);
  }
  const sizeLines = finishedSizeLines(ins);
  if (sizeLines.length) {
    out.push('');
    out.push(...sizeLines);
  }
  out.push('');
  if (ins.notes.length) {
    out.push('## Notes');
    for (const n of ins.notes) out.push(`- ${escapeMarkdown(n)}`);
    out.push('');
  }
  if (ins.stitchAware) {
    out.push('## Stitch key');
    out.push('');
    out.push('| Symbol | Stitch | Code | Color | Hex | Count |');
    out.push('| --- | --- | --- | --- | --- | ---: |');
    for (const c of ins.colors) {
      const st = effectiveStitch({ ...c, name: c.name });
      const label = c.stitch?.label ?? st.label;
      out.push(
        `| ${escapeMarkdown(c.symbol)} | ${escapeMarkdown(label)}${st.noStitch ? ' (no stitch)' : ''} | ${escapeMarkdown(st.code)} | ${escapeMarkdown(c.name)} | ${escapeMarkdown(c.hex)} | ${c.count} |`,
      );
    }
    out.push('');
  } else {
    out.push('## Color legend');
    out.push('');
    out.push('| Symbol | Color | Hex | Count |');
    out.push('| --- | --- | --- | ---: |');
    for (const c of ins.colors) out.push(`| ${escapeMarkdown(c.symbol)} | ${escapeMarkdown(c.name)} | ${escapeMarkdown(c.hex)} | ${c.count} |`);
    out.push('');
  }
  out.push('## Row-by-row instructions');
  out.push('');
  if (ins.stitchAware) {
    out.push(
      ins.pattern.mode === 'c2c'
        ? 'Diagonal blocks are listed in working order. Empty / no-stitch squares are skipped.'
        : 'Rows are listed in working order; `→` works left to right and `←` works right to left.',
    );
  } else {
    out.push('Runs are listed left → right. "empty" means leave the square unworked.');
  }
  out.push('');
  out.push('```text');
  for (const row of ins.rows) {
    const line = ins.stitchAware
      ? rowMarkdownLine(ins, row)
      : `Row ${String(row.row).padStart(String(ins.height).length, ' ')}: ${row.text}`;
    out.push(line.replace(/`/g, "'").replace(/[\r\n]+/g, ' '));
  }
  out.push('```');
  return out.join('\n');
}

export function instructionsToText(ins: Instructions): string {
  const out: string[] = [];
  out.push(`${ins.title} — ${ins.craftName} — ${ins.width}x${ins.height}`);
  out.push(`Pieces: ${ins.totalStitches} · Colors used: ${ins.colorsUsed}`);
  if (ins.stitchAware) out.push(`Pattern: ${ins.pattern.mode}, start ${ins.pattern.start}, ${ins.pattern.rowWord}s`);
  if (ins.gauge && ins.finishedSize) {
    const m = gaugeMetrics(ins.gauge);
    out.push(
      `Finished size: ${fmt(ins.finishedSize.widthCm)} x ${fmt(ins.finishedSize.heightCm)} cm (${describeGauge(ins.gauge)}${ins.gauge.yarn ? `, yarn: ${ins.gauge.yarn}` : ''} — ${fmt(m.stitchesPerCm)} st/cm, ${fmt(m.rowsPerCm)} rows/cm)`,
    );
  }
  out.push('');
  if (ins.stitchAware) {
    out.push('Stitch key:');
    for (const c of ins.colors) {
      const st = effectiveStitch({ ...c, name: c.name });
      out.push(`  ${c.symbol}  ${st.code}  ${c.stitch?.label ?? st.label}  ${c.name} ${c.hex} — ${c.count}`);
    }
  } else {
    out.push('Color legend:');
    for (const c of ins.colors) out.push(`  ${c.symbol}  ${c.name} ${c.hex} — ${c.count}`);
  }
  out.push('');
  for (const n of ins.notes) out.push(`Note: ${n}`);
  out.push('');
  if (ins.stitchAware) {
    out.push(ins.pattern.mode === 'c2c' ? 'Diagonals (working order):' : 'Rows (working order):');
    for (const row of ins.rows) out.push(rowMarkdownLine(ins, row).replace(/\*\*/g, ''));
  } else {
    out.push('Rows (left → right):');
    for (const row of ins.rows) out.push(`Row ${row.row}: ${row.text}`);
  }
  return out.join('\n');
}
