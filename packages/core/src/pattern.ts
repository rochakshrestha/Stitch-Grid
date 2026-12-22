import type { ChartDoc, PaletteColor, PatternMode, StitchSpec } from './types.ts';

export interface EffectivePattern {
  mode: PatternMode;
  start: 'left' | 'right';
  rowWord: string;
  notes?: string;
}

export interface EffectiveStitch {
  code: string;
  label: string;
  consumes: number;
  produces: number;
  noStitch: boolean;
}

export interface PatternCheckIssue {
  severity: 'error' | 'warning' | 'info';
  row?: number;
  label?: string;
  code: string;
  message: string;
}

export interface PatternCheckRowSummary {
  row: number;
  label: string;
  stitches: number;
  used: number;
  produced: number;
  diff: number | null;
  colors: number;
}

export interface PatternCheckResult {
  ok: boolean;
  craft: string;
  stitchAware: boolean;
  mode: PatternMode;
  errorCount: number;
  warningCount: number;
  issues: PatternCheckIssue[];
  rows: PatternCheckRowSummary[];
}

export function effectivePattern(doc: Pick<ChartDoc, 'craft' | 'pattern'>): EffectivePattern {
  const p = doc.pattern ?? {};
  const mode: PatternMode = p.mode === 'round' || p.mode === 'c2c' || p.mode === 'flat' ? p.mode : 'flat';
  const start: 'left' | 'right' = p.start === 'left' || p.start === 'right' ? p.start : doc.craft === 'knitting' ? 'right' : 'left';
  const rowWord = (p.rowWord?.trim() || (mode === 'round' ? 'Rnd' : mode === 'c2c' ? 'Diagonal' : 'Row')).slice(0, 24);
  return { mode, start, rowWord, ...(p.notes ? { notes: p.notes } : {}) };
}

export function effectiveStitch(color: Pick<PaletteColor, 'name' | 'symbol' | 'stitch'> | { name: string; symbol: string; stitch?: StitchSpec }): EffectiveStitch {
  const st = color.stitch;
  if (!st) {
    return { code: color.symbol, label: color.name, consumes: 1, produces: 1, noStitch: false };
  }
  return {
    code: st.code,
    label: st.label ?? color.name,
    consumes: st.noStitch ? 0 : (st.consumes ?? 1),
    produces: st.noStitch ? 0 : (st.produces ?? 1),
    noStitch: Boolean(st.noStitch),
  };
}

export function isStitchAware(doc: Pick<ChartDoc, 'craft' | 'palette'>): boolean {
  if (doc.craft === 'knitting' || doc.craft === 'crochet') return true;
  return doc.palette.some((c) => Boolean(c.stitch));
}

export function checkPattern(doc: ChartDoc): PatternCheckResult {
  const pattern = effectivePattern(doc);
  const stitchAware = isStitchAware(doc);
  const issues: PatternCheckIssue[] = [];
  const rows: PatternCheckRowSummary[] = [];
  let prevProduced: number | null = null;

  for (let i = 0; i < doc.height; i++) {
    const rIdx = doc.height - 1 - i;
    const rowNum = i + 1;
    const label = `${pattern.rowWord} ${rowNum}`;
    const cells = doc.cells[rIdx] ?? [];
    let stitches = 0;
    let used = 0;
    let produced = 0;
    const colorSet = new Set<number>();

    for (const v of cells) {
      if (v < 0 || v >= doc.palette.length) continue;
      const color = doc.palette[v]!;
      colorSet.add(v);
      stitches += 1;
      if (stitchAware) {
        const st = effectiveStitch(color);
        if (!st.noStitch) {
          used += st.consumes;
          produced += st.produces;
        }
      } else {
        used += 1;
        produced += 1;
      }
    }

    const diff = stitchAware && prevProduced !== null ? used - prevProduced : null;
    rows.push({ row: rowNum, label, stitches, used, produced, diff, colors: colorSet.size });

    if (stitches === 0) {
      issues.push({ severity: 'warning', row: rowNum, label, code: 'empty-row', message: `${label} has no worked stitches.` });
    }
    if (stitchAware && diff !== null && Math.abs(diff) > 0.001) {
      issues.push({
        severity: 'error',
        row: rowNum,
        label,
        code: 'stitch-mismatch',
        message: `${label} consumes ${used} stitches, but the previous row produced ${prevProduced}.`,
      });
    }
    if (stitchAware && colorSet.size > 3) {
      issues.push({
        severity: 'info',
        row: rowNum,
        label,
        code: 'many-colors',
        message: `${label} uses ${colorSet.size} colors — consider floats or stranded tension.`,
      });
    }
    if (stitchAware) prevProduced = produced;
  }

  const errorCount = issues.filter((x) => x.severity === 'error').length;
  const warningCount = issues.filter((x) => x.severity === 'warning').length;
  return {
    ok: errorCount === 0,
    craft: doc.craft,
    stitchAware,
    mode: pattern.mode,
    errorCount,
    warningCount,
    issues,
    rows,
  };
}
