import { finishedSizeForGrid, normalizeGauge, type FinishedSize, type GaugeSpec } from '@stitchgrid/core';

export interface GaugeDraft {
  enabled: boolean;
  swatchWidthCm: string;
  swatchHeightCm: string;
  stitches: string;
  rows: string;
  yarn: string;
}

export function gaugeDraftFromGauge(gauge: GaugeSpec | null | undefined): GaugeDraft {
  if (!gauge) {
    return { enabled: false, swatchWidthCm: '10', swatchHeightCm: '10', stitches: '', rows: '', yarn: '' };
  }
  return {
    enabled: true,
    swatchWidthCm: String(gauge.swatchWidthCm),
    swatchHeightCm: String(gauge.swatchHeightCm),
    stitches: String(gauge.stitches),
    rows: String(gauge.rows),
    yarn: gauge.yarn ?? '',
  };
}

/** Parse a draft into a valid gauge spec, or null when disabled/incomplete/invalid. */
export function parseGaugeDraft(draft: GaugeDraft): GaugeSpec | null {
  if (!draft.enabled) return null;
  const swatchWidthCm = Number(draft.swatchWidthCm);
  const swatchHeightCm = Number(draft.swatchHeightCm);
  const stitches = Number(draft.stitches);
  const rows = Number(draft.rows);
  if (
    draft.swatchWidthCm.trim() === '' ||
    draft.swatchHeightCm.trim() === '' ||
    draft.stitches.trim() === '' ||
    draft.rows.trim() === '' ||
    !Number.isFinite(swatchWidthCm) ||
    !Number.isFinite(swatchHeightCm) ||
    !Number.isFinite(stitches) ||
    !Number.isFinite(rows) ||
    swatchWidthCm <= 0 ||
    swatchHeightCm <= 0 ||
    stitches <= 0 ||
    rows <= 0
  ) {
    return null;
  }
  try {
    return normalizeGauge({
      swatchWidthCm,
      swatchHeightCm,
      stitches,
      rows,
      yarn: draft.yarn.trim() || undefined,
    });
  } catch {
    return null;
  }
}

export function gaugeDraftError(draft: GaugeDraft): string | null {
  if (!draft.enabled) return null;
  if (parseGaugeDraft(draft)) return null;
  if (draft.stitches.trim() === '' || draft.rows.trim() === '') {
    return 'Enter the stitches and rows you counted on your swatch.';
  }
  if (draft.swatchWidthCm.trim() === '' || draft.swatchHeightCm.trim() === '') {
    return 'Enter the swatch width and height in cm (for example 10 × 10).';
  }
  return 'Use positive numbers for the swatch size, stitches and rows.';
}

export function formatCm(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function formatFinishedSize(size: FinishedSize): string {
  return `${formatCm(size.widthCm)} × ${formatCm(size.heightCm)} cm`;
}

export function finishedSizeFromGaugeDraft(draft: GaugeDraft, cols: number, rows: number): FinishedSize | null {
  const gauge = parseGaugeDraft(draft);
  if (!gauge || cols <= 0 || rows <= 0) return null;
  return finishedSizeForGrid(cols, rows, gauge);
}
