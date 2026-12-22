import { ChartError, type FinishedSize, type GaugeSpec } from './types.ts';

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function normalizeGauge(input: unknown, label = 'gauge'): GaugeSpec | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ChartError(`${label} must be an object like { swatchWidthCm, swatchHeightCm, stitches, rows }.`);
  }
  const raw = input as Record<string, unknown>;
  const posNum = (key: string): number => {
    const v = Number(raw[key]);
    if (!Number.isFinite(v) || v <= 0 || v > 10_000) {
      throw new ChartError(`${label}.${key} must be a positive number.`);
    }
    return round2(v);
  };
  const out: GaugeSpec = {
    swatchWidthCm: posNum('swatchWidthCm'),
    swatchHeightCm: posNum('swatchHeightCm'),
    stitches: posNum('stitches'),
    rows: posNum('rows'),
  };
  if (raw.yarn !== undefined && raw.yarn !== null && String(raw.yarn).trim() !== '') {
    out.yarn = String(raw.yarn).trim().slice(0, 120);
  }
  return out;
}

export function gaugeMetrics(gauge: GaugeSpec) {
  const stitchesPerCm = gauge.stitches / gauge.swatchWidthCm;
  const rowsPerCm = gauge.rows / gauge.swatchHeightCm;
  return {
    stitchesPerCm,
    rowsPerCm,
    stitchWidthCm: 1 / stitchesPerCm,
    rowHeightCm: 1 / rowsPerCm,
  };
}

export function finishedSizeForGrid(width: number, height: number, gauge: GaugeSpec | null | undefined): FinishedSize | null {
  if (!gauge) return null;
  const m = gaugeMetrics(gauge);
  const widthCm = round2(width * m.stitchWidthCm);
  const heightCm = round2(height * m.rowHeightCm);
  return {
    widthCm,
    heightCm,
    widthMm: round2(widthCm * 10),
    heightMm: round2(heightCm * 10),
    widthIn: round2(widthCm / 2.54),
    heightIn: round2(heightCm / 2.54),
    stitchesPerCm: round2(m.stitchesPerCm),
    rowsPerCm: round2(m.rowsPerCm),
    stitchWidthCm: round2(m.stitchWidthCm),
    rowHeightCm: round2(m.rowHeightCm),
  };
}

export function describeGauge(gauge: GaugeSpec): string {
  const w = round2(gauge.swatchWidthCm);
  const h = round2(gauge.swatchHeightCm);
  const st = round2(gauge.stitches);
  const rows = round2(gauge.rows);
  return `${st} sts × ${rows} rows per ${w} × ${h} cm`;
}
