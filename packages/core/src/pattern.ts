import { CRAFTS, usesStitchSemantics } from './presets.ts';
import type { ChartDoc, CraftId, PaletteColor, PatternMode, PatternSettings, StitchSpec } from './types.ts';

export interface EffectivePattern {
  mode: PatternMode;
  start: 'left' | 'right';
  rowWord: string;
  notes: string | null;
}

export interface EffectiveStitch {
  code: string;
  label: string;
  consumes: number;
  produces: number;
  noStitch: boolean;
}

/** Resolved written-pattern settings for a chart. */
export function effectivePattern(doc: Pick<ChartDoc, 'craft' | 'pattern'>): EffectivePattern {
  const raw = doc.pattern ?? {};
  const mode: PatternMode = raw.mode ?? 'flat';
  const start = raw.start ?? 'left';
  const rowWord = raw.rowWord?.trim() || (mode === 'round' ? 'Rnd' : 'Row');
  return { mode, start, rowWord, notes: raw.notes?.trim() || null };
}

/** Resolved stitch semantics for a palette entry, with sensible fallbacks for colored charts. */
export function effectiveStitch(color: PaletteColor): EffectiveStitch {
  const spec: StitchSpec | undefined = color.stitch;
  if (spec) {
    return {
      code: spec.code,
      label: spec.label?.trim() || color.name,
      consumes: spec.noStitch ? 0 : (spec.consumes ?? 1),
      produces: spec.noStitch ? 0 : (spec.produces ?? 1),
      noStitch: Boolean(spec.noStitch),
    };
  }
  const fallbackCode = color.symbol.trim() || color.id;
  return { code: fallbackCode, label: color.name, consumes: 1, produces: 1, noStitch: false };
}

export function paletteHasStitchMetadata(doc: Pick<ChartDoc, 'palette'>): boolean {
  return doc.palette.some((c) => c.stitch !== undefined);
}

export function isStitchAware(doc: Pick<ChartDoc, 'craft' | 'palette'>): boolean {
  return usesStitchSemantics(doc.craft) || paletteHasStitchMetadata(doc);
}

export type PatternIssueSeverity = 'error' | 'warning' | 'info';

export interface PatternIssue {
  severity: PatternIssueSeverity;
  code: string;
  row?: number;
  message: string;
}

export interface PatternCheckRow {
  row: number;
  /** Number of filled cells in the row (including no-stitch spacers). */
  stitches: number;
  /** Worked stitches consumed from the previous row, from stitch metadata. */
  used: number;
  /** Worked stitches produced for the next row. */
  produced: number;
  /** Value the previous row produced (null for row 1). */
  expected: number | null;
  /** used − expected (null for row 1). */
  diff: number | null;
  colorsUsed: number;
  empty: number;
  issues: string[];
}

export interface PatternCheckResult {
  craft: CraftId;
  craftName: string;
  /** True when this craft has stitch semantics (knitting/crochet). */
  applicable: boolean;
  /** True when at least one palette entry carries stitch metadata. */
  stitchAware: boolean;
  ok: boolean;
  errorCount: number;
  warningCount: number;
  issues: PatternIssue[];
  rows: PatternCheckRow[];
  summary: {
    rows: number;
    stitches: number;
    colorsUsed: number;
    maxColorsInRow: number;
    rowWord: string;
    mode: PatternMode;
  };
}

/**
 * Check a chart for stitch-count errors and craft hygiene issues.
 *
 * For knitting/crochet (and any chart whose palette defines stitch metadata) each row's
 * consumed stitch count is compared with the previous row's produced count, accounting for
 * increases, decreases, yarn overs and no-stitch spacers. For other crafts the check still
 * reports row stats and empty-row warnings.
 */
export function checkPattern(doc: ChartDoc): PatternCheckResult {
  const stitchAware = isStitchAware(doc);
  const applicable = stitchAware;
  const pattern = effectivePattern(doc);
  const issues: PatternIssue[] = [];
  const rows: PatternCheckRow[] = [];
  const colorUsage = new Set<number>();
  let totalStitches = 0;
  let anyStitches = false;
  let previousProduced: number | null = null;

  // Check rows in working order from the bottom row up (row 1 = bottom, Stitch Fiddle numbering).
  for (let step = 0; step < doc.height; step++) {
    const r = doc.height - 1 - step;
    const rowNumber = step + 1;
    const rowCells = doc.cells[r] ?? [];
    let used = 0;
    let produced = 0;
    let stitches = 0;
    let empty = 0;
    const colors = new Set<number>();
    for (let c = 0; c < doc.width; c++) {
      const v = rowCells[c] ?? -1;
      if (v < 0 || v >= doc.palette.length) {
        empty++;
        continue;
      }
      stitches++;
      totalStitches++;
      anyStitches = true;
      colors.add(v);
      colorUsage.add(v);
      if (stitchAware) {
        const st = effectiveStitch(doc.palette[v]!);
        if (!st.noStitch) {
          used += st.consumes;
          produced += st.produces;
        }
      } else {
        used += 1;
        produced += 1;
      }
    }
    const rowIssues: string[] = [];
    const expected = step === 0 ? null : previousProduced;
    const diff = expected === null ? null : used - expected;
    if (applicable && diff !== null && diff !== 0) {
      const sign = diff > 0 ? '+' : '';
      const message = `Row ${rowNumber} uses ${used} stitches, but row ${step} produced ${expected} (${sign}${diff}).`;
      issues.push({ severity: 'error', code: 'stitch-mismatch', row: rowNumber, message });
      rowIssues.push(message);
    }
    if (applicable && step > 0 && colors.size > 2) {
      const message = `Row ${rowNumber} uses ${colors.size} palette entries — colorwork rows are usually two colors.`;
      issues.push({ severity: 'warning', code: 'many-colors', row: rowNumber, message });
      rowIssues.push(message);
    }
    rows.push({
      row: rowNumber,
      stitches,
      used,
      produced,
      expected,
      diff,
      colorsUsed: colors.size,
      empty,
      issues: rowIssues,
    });
    previousProduced = produced;
  }

  if (anyStitches) {
    for (const row of rows) {
      if (row.stitches === 0) {
        issues.push({ severity: 'warning', code: 'empty-row', row: row.row, message: `Row ${row.row} has no stitches.` });
        row.issues.push(`Row ${row.row} has no stitches.`);
      }
    }
  } else {
    issues.push({ severity: 'info', code: 'blank-chart', message: 'This chart is still blank — draw some stitches to check it.' });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return {
    craft: doc.craft,
    craftName: CRAFTS[doc.craft].name,
    applicable,
    stitchAware,
    ok: errorCount === 0,
    errorCount,
    warningCount,
    issues,
    rows,
    summary: {
      rows: doc.height,
      stitches: totalStitches,
      colorsUsed: colorUsage.size,
      maxColorsInRow: rows.reduce((max, row) => Math.max(max, row.colorsUsed), 0),
      rowWord: pattern.rowWord,
      mode: pattern.mode,
    },
  };
}
