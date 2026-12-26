import { ChartError } from './types.ts';
import type { FinishedSize, GaugeSpec } from './types.ts';

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function positive(value: unknown, label: string): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) {
    throw new ChartError(`gauge.${label} must be a positive number (got ${JSON.stringify(value)}).`);
  }
  return round(n, 4);
}

function resolveValue(obj: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null && obj[key] !== '') return obj[key];
  }
  return undefined;
}

/**
 * Validate and normalize a swatch/gauge specification.
 * Swatch dimensions default to 10 × 10 cm when omitted. Returns null for null/undefined/empty input.
 */
export function normalizeGauge(input: unknown): GaugeSpec | null {
  if (input === undefined || input === null || input === '') return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ChartError(
      'gauge must be an object like { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30 } or null.',
    );
  }
  const obj = input as Record<string, unknown>;
  const swatchWidthRaw = resolveValue(obj, ['swatchWidthCm', 'swatchWidth', 'widthCm']);
  const swatchHeightRaw = resolveValue(obj, ['swatchHeightCm', 'swatchHeight', 'heightCm']);
  const stitchesRaw = resolveValue(obj, ['stitches', 'stitchCount']);
  const rowsRaw = resolveValue(obj, ['rows', 'rowCount']);
  const swatchWidthCm = swatchWidthRaw === undefined ? 10 : positive(swatchWidthRaw, 'swatchWidthCm');
  const swatchHeightCm = swatchHeightRaw === undefined ? 10 : positive(swatchHeightRaw, 'swatchHeightCm');
  if (swatchWidthCm > 1000 || swatchHeightCm > 1000) {
    throw new ChartError('gauge swatch dimensions are too large (max 1000 cm).');
  }
  if (stitchesRaw === undefined) throw new ChartError('gauge.stitches is required — count the stitches across the swatch.');
  if (rowsRaw === undefined) throw new ChartError('gauge.rows is required — count the rows over the swatch height.');
  const stitches = positive(stitchesRaw, 'stitches');
  const rows = positive(rowsRaw, 'rows');
  const yarnRaw = obj.yarn ?? obj.yarnName;
  const yarn = typeof yarnRaw === 'string' ? yarnRaw.trim().slice(0, 60) : '';
  return {
    swatchWidthCm,
    swatchHeightCm,
    stitches,
    rows,
    ...(yarn ? { yarn } : {}),
  };
}

export interface GaugeMetrics {
  /** Stitches per centimetre, horizontally. */
  stitchesPerCm: number;
  /** Rows per centimetre, vertically. */
  rowsPerCm: number;
  /** Physical width of one stitch in centimetres. */
  stitchWidthCm: number;
  /** Physical height of one row in centimetres. */
  rowHeightCm: number;
}

export function gaugeMetrics(gauge: GaugeSpec): GaugeMetrics {
  const g = normalizeGauge(gauge)!;
  return {
    stitchesPerCm: round(g.stitches / g.swatchWidthCm, 4),
    rowsPerCm: round(g.rows / g.swatchHeightCm, 4),
    stitchWidthCm: round(g.swatchWidthCm / g.stitches, 4),
    rowHeightCm: round(g.swatchHeightCm / g.rows, 4),
  };
}

/**
 * Finished physical size of a grid with `width` columns and `height` rows at the swatch gauge.
 * Returns null when no gauge is supplied.
 */
export function finishedSizeForGrid(width: number, height: number, gauge: GaugeSpec | null | undefined): FinishedSize | null {
  if (!gauge) return null;
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new ChartError('Finished size needs a positive grid width and height.');
  }
  const g = normalizeGauge(gauge)!;
  const metrics = gaugeMetrics(g);
  const widthCm = round(width * metrics.stitchWidthCm, 4);
  const heightCm = round(height * metrics.rowHeightCm, 4);
  return {
    widthCm,
    heightCm,
    widthMm: round(widthCm * 10, 2),
    heightMm: round(heightCm * 10, 2),
    widthIn: round(widthCm / 2.54, 3),
    heightIn: round(heightCm / 2.54, 3),
    stitchesPerCm: metrics.stitchesPerCm,
    rowsPerCm: metrics.rowsPerCm,
    stitchWidthCm: metrics.stitchWidthCm,
    rowHeightCm: metrics.rowHeightCm,
  };
}

function fmt(n: number): string {
  return String(round(n, 2));
}

/** Human-readable swatch summary, e.g. "10 × 10 cm swatch = 21 stitches × 30 rows". */
export function describeGauge(gauge: GaugeSpec): string {
  const g = normalizeGauge(gauge)!;
  return `${fmt(g.swatchWidthCm)} × ${fmt(g.swatchHeightCm)} cm swatch = ${fmt(g.stitches)} stitches × ${fmt(g.rows)} rows`;
}
