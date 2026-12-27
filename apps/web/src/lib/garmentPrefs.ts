import {
  DEFAULT_BASE_YARN_SWATCHES,
  type BaseYarnSwatch,
  type ChartRecord,
  type GarmentType,
} from '@stitchgrid/core';

export type StudioGarmentMode = GarmentType;
export type { BaseYarnSwatch };
export const DEFAULT_BASE_YARNS: BaseYarnSwatch[] = DEFAULT_BASE_YARN_SWATCHES;

export interface ChartStudioMeta {
  /** Legacy browser-stored garment mode (migrated into GarmentLayoutState.garment in DB). */
  garmentMode: StudioGarmentMode | null;
  /** Legacy browser-stored swatch weight (migrated into GarmentLayoutState.swatchWeightG in DB). */
  swatchWeightG: number | null;
}

const BASE_YARNS_KEY = 'stitchgrid.garment.baseYarns.v1';
const META_KEY_PREFIX = 'stitchgrid.garment.meta.v1.';

function isHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim());
}

export function loadBaseYarns(): BaseYarnSwatch[] {
  if (typeof window === 'undefined') return DEFAULT_BASE_YARNS;
  try {
    const raw = window.localStorage.getItem(BASE_YARNS_KEY);
    if (!raw) return DEFAULT_BASE_YARNS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_BASE_YARNS;
    const clean: BaseYarnSwatch[] = [];
    for (const item of parsed) {
      if (item && typeof item === 'object' && isHex((item as BaseYarnSwatch).hex)) {
        const hex = (item as BaseYarnSwatch).hex.toLowerCase();
        const label =
          typeof (item as BaseYarnSwatch).label === 'string' && (item as BaseYarnSwatch).label.trim()
            ? (item as BaseYarnSwatch).label.trim().slice(0, 32)
            : hex.toUpperCase();
        const id =
          typeof (item as BaseYarnSwatch).id === 'string' && (item as BaseYarnSwatch).id.trim()
            ? (item as BaseYarnSwatch).id.trim().slice(0, 40)
            : `y-${hex.slice(1)}`;
        if (!clean.some((c) => c.hex.toLowerCase() === hex)) {
          clean.push({ id, label, hex });
        }
      }
    }
    return clean.length > 0 ? clean : DEFAULT_BASE_YARNS;
  } catch {
    return DEFAULT_BASE_YARNS;
  }
}

export function saveBaseYarns(swatches: BaseYarnSwatch[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BASE_YARNS_KEY, JSON.stringify(swatches));
  } catch {
    /* ignore storage quota errors */
  }
}

export function loadChartStudioMeta(chartId: string): ChartStudioMeta {
  if (typeof window === 'undefined') return { garmentMode: null, swatchWeightG: null };
  try {
    const raw = window.localStorage.getItem(META_KEY_PREFIX + chartId);
    if (!raw) return { garmentMode: null, swatchWeightG: null };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const validModes: StudioGarmentMode[] = ['beanie', 'sweater', 'mittens', 'free'];
    const garmentMode = validModes.includes(parsed.garmentMode as StudioGarmentMode)
      ? (parsed.garmentMode as StudioGarmentMode)
      : null;
    const sw = Number(parsed.swatchWeightG);
    const swatchWeightG = Number.isFinite(sw) && sw > 0 && sw <= 2000 ? Math.round(sw * 10) / 10 : null;
    return { garmentMode, swatchWeightG };
  } catch {
    return { garmentMode: null, swatchWeightG: null };
  }
}

export function saveChartStudioMeta(chartId: string, meta: ChartStudioMeta): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(META_KEY_PREFIX + chartId, JSON.stringify(meta));
  } catch {
    /* ignore storage quota errors */
  }
}

export interface ColorWeightEstimate {
  id: string;
  name: string;
  hex: string;
  stitches: number;
  sharePct: number;
  grams: number;
}

export interface YarnWeightEstimate {
  totalGrams: number;
  panelGrams: number;
  multiplierNote: string;
  colors: ColorWeightEstimate[];
}

export interface SizePreset {
  id: string;
  label: string;
  widthCm: number;
  heightCm: number;
  note: string;
}

export const MITTEN_SIZE_PRESETS: SizePreset[] = [
  { id: 'xs', label: 'Youth / XS', widthCm: 17, heightCm: 18, note: 'Single hand circumference × length' },
  { id: 's', label: 'S', widthCm: 19, heightCm: 19, note: 'Slim adult hand' },
  { id: 'm', label: 'M', widthCm: 21, heightCm: 21, note: 'Standard adult hand' },
  { id: 'l', label: 'L', widthCm: 23, heightCm: 22.5, note: 'Larger adult hand' },
];

/**
 * Estimate finished garment yarn weight (grams) from the user's gauge swatch weight & dimensions,
 * plus per-color stitch share from the composed garment grid.
 */
export function estimateGarmentYarnWeight(opts: {
  garmentMode: StudioGarmentMode;
  swatchWidthCm: number;
  swatchHeightCm: number;
  swatchWeightG: number | null;
  actualWidthCm: number;
  actualHeightCm: number;
  doc: ChartRecord;
}): YarnWeightEstimate | null {
  const { garmentMode, swatchWidthCm, swatchHeightCm, swatchWeightG, actualWidthCm, actualHeightCm, doc } = opts;
  if (!swatchWeightG || swatchWeightG <= 0 || swatchWidthCm <= 0 || swatchHeightCm <= 0) return null;

  const swatchArea = swatchWidthCm * swatchHeightCm;
  const gramsPerCm2 = swatchWeightG / swatchArea;
  const panelArea = Math.max(1, actualWidthCm * actualHeightCm);
  const panelGrams = panelArea * gramsPerCm2;

  let multiplier = 1;
  let multiplierNote = 'Single custom panel';
  if (garmentMode === 'beanie') {
    multiplier = 1.08;
    multiplierNote = 'Beanie tube (+8% crown & brim)';
  } else if (garmentMode === 'sweater') {
    multiplier = 2.95;
    multiplierNote = 'Full sweater (front, back & sleeves)';
  } else if (garmentMode === 'mittens') {
    multiplier = 2.24;
    multiplierNote = 'Pair of mittens (+thumb gussets)';
  }

  const totalGrams = Math.max(1, Math.round(panelGrams * multiplier));

  const counts = new Array<number>(doc.palette.length).fill(0);
  let totalStitches = 0;
  for (const row of doc.cells) {
    for (const v of row) {
      if (v >= 0 && v < counts.length) {
        counts[v] = (counts[v] ?? 0) + 1;
        totalStitches++;
      }
    }
  }

  const colors: ColorWeightEstimate[] = [];
  for (let i = 0; i < doc.palette.length; i++) {
    const c = doc.palette[i]!;
    const st = counts[i] ?? 0;
    if (st <= 0) continue;
    const share = totalStitches > 0 ? st / totalStitches : 0;
    colors.push({
      id: c.id,
      name: c.name,
      hex: c.hex,
      stitches: st,
      sharePct: Math.round(share * 1000) / 10,
      grams: Math.max(1, Math.round(totalGrams * share)),
    });
  }
  colors.sort((a, b) => b.stitches - a.stitches);

  return {
    totalGrams,
    panelGrams: Math.max(1, Math.round(panelGrams)),
    multiplierNote,
    colors,
  };
}
