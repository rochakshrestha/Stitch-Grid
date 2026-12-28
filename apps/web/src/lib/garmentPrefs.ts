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
export type BeanieConstruction = 'cuffed' | 'slouchy' | 'watch' | 'stockinette';
export type MittenConstruction = 'fingerless' | 'classic' | 'convertible' | 'wrist-warmer';

export interface ConstructionOption<T extends string> {
  id: T;
  label: string;
  shortLabel: string;
  description: string;
}

export const BEANIE_CONSTRUCTION_OPTIONS: Array<ConstructionOption<BeanieConstruction>> = [
  { id: 'cuffed', label: 'Folded cuff', shortLabel: 'Cuffed', description: 'Turned-up double ribbed brim with classic dome & pom-pom' },
  { id: 'watch', label: 'Watch cap', shortLabel: 'Watch', description: 'Deep tall folded rib cuff with snug compact crown' },
  { id: 'slouchy', label: 'Slouchy', shortLabel: 'Slouchy', description: 'Relaxed taller crown with narrow single ribbed brim' },
  { id: 'stockinette', label: 'Single brim', shortLabel: 'Single', description: 'Clean unfolded ribbed edge with rounded dome & pom-pom' },
];

export const MITTEN_CONSTRUCTION_OPTIONS: Array<ConstructionOption<MittenConstruction>> = [
  { id: 'fingerless', label: 'Fingerless', shortLabel: 'Open', description: 'Open ribbed finger trim, thumb gusset & wrist cuff' },
  { id: 'classic', label: 'Classic mitten', shortLabel: 'Classic', description: 'Closed rounded top decreases, full thumb & ribbed cuff' },
  { id: 'convertible', label: 'Convertible', shortLabel: 'Flap', description: 'Fingerless base with fold-over ribbed mitten hood seam' },
  { id: 'wrist-warmer', label: 'Wrist warmer', shortLabel: 'Wrist', description: 'Sleek tubular cuff with subtle integrated thumb hole' },
];

export interface StoredGarmentConstructions {
  beanie: BeanieConstruction;
  mittens: MittenConstruction;
}

const CONSTRUCTIONS_KEY_PREFIX = 'stitchgrid.garment.constructions.v1.';

export function loadGarmentConstructions(studioKey: string): StoredGarmentConstructions {
  const defaults = loadGlobalUserDefaults();
  const fallback: StoredGarmentConstructions = {
    beanie: defaults.beanieConstruction,
    mittens: defaults.mittenConstruction,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(CONSTRUCTIONS_KEY_PREFIX + studioKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredGarmentConstructions>;
    const validBeanie: BeanieConstruction[] = ['cuffed', 'slouchy', 'watch', 'stockinette'];
    const validMittens: MittenConstruction[] = ['fingerless', 'classic', 'convertible', 'wrist-warmer'];
    return {
      beanie: validBeanie.includes(parsed.beanie as BeanieConstruction) ? (parsed.beanie as BeanieConstruction) : fallback.beanie,
      mittens: validMittens.includes(parsed.mittens as MittenConstruction) ? (parsed.mittens as MittenConstruction) : fallback.mittens,
    };
  } catch {
    return fallback;
  }
}

export function saveGarmentConstructions(studioKey: string, value: StoredGarmentConstructions): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CONSTRUCTIONS_KEY_PREFIX + studioKey, JSON.stringify(value));
    saveGlobalUserDefaults({
      beanieConstruction: value.beanie,
      mittenConstruction: value.mittens,
    });
  } catch {
    /* ignore storage quota errors */
  }
}

export interface StoredGarmentTrim {
  /** Contrast color for ribbed brim / hem / cuff, or null to match base yarn. */
  brimColor: string | null;
  /** Override beanie pom-pom visibility, or null to follow construction default. */
  beaniePom: boolean | null;
  /** Needle size in mm (optional). */
  needleSizeMm: number | null;
}

export interface StoredMittenOptions {
  /** Whether the mitten includes a thumb / thumb gusset / thumb slit. */
  hasThumb: boolean;
  /** 1-based row from bottom cast-on edge where the thumb slit or gusset starts (null = auto). */
  thumbStartRow: number | null;
  /** Length/height of the thumb gusset or slit in rounds/rows. */
  thumbLengthRows: number;
  /** Width of the thumb gusset in stitches. */
  thumbWidthSt: number;
  /** Optional contrast color for the thumb / thumb slit trim, or null to match base yarn. */
  thumbColor: string | null;
  /** Whether the mitten includes open fingers / fold-over finger flap. */
  hasFingers: boolean;
  /** Height of the finger trim or fold-over flap zone in rounds/rows. */
  fingerLengthRows: number;
  /** Optional contrast color for finger trim / flap, or null to match cuff/base yarn. */
  fingerColor: string | null;
}

/** Proportional lengths for individual fingers relative to the full flap/finger height. */
export const MITTEN_FINGER_RATIOS: Array<{ id: 'index' | 'middle' | 'ring' | 'pinky'; label: string; ratio: number }> = [
  { id: 'index', label: 'Index', ratio: 0.92 },
  { id: 'middle', label: 'Middle', ratio: 1.0 },
  { id: 'ring', label: 'Ring', ratio: 0.94 },
  { id: 'pinky', label: 'Pinky', ratio: 0.74 },
];

export function defaultMittenOptionsForConstruction(
  construction: MittenConstruction,
): StoredMittenOptions {
  if (construction === 'classic') {
    return {
      hasThumb: true,
      thumbStartRow: null,
      thumbLengthRows: 12,
      thumbWidthSt: 10,
      thumbColor: null,
      hasFingers: false,
      fingerLengthRows: 8,
      fingerColor: null,
    };
  }
  if (construction === 'convertible') {
    return {
      hasThumb: true,
      thumbStartRow: null,
      thumbLengthRows: 10,
      thumbWidthSt: 9,
      thumbColor: null,
      hasFingers: true,
      fingerLengthRows: 14,
      fingerColor: null,
    };
  }
  if (construction === 'wrist-warmer') {
    return {
      hasThumb: true,
      thumbStartRow: null,
      thumbLengthRows: 10,
      thumbWidthSt: 4,
      thumbColor: null,
      hasFingers: false,
      fingerLengthRows: 5,
      fingerColor: null,
    };
  }
  // fingerless
  return {
    hasThumb: true,
    thumbStartRow: null,
    thumbLengthRows: 10,
    thumbWidthSt: 9,
    thumbColor: null,
    hasFingers: true,
    fingerLengthRows: 6,
    fingerColor: null,
  };
}

const TRIM_KEY_PREFIX = 'stitchgrid.garment.trim.v1.';
const MITTEN_OPTS_KEY_PREFIX = 'stitchgrid.garment.mittenOpts.v1.';
const PANEL_PREFS_KEY = 'stitchgrid.garment.panelPrefs.v1';
const MODE_PREFS_KEY_PREFIX = 'stitchgrid.garment.modePrefs.v1.';
const GLOBAL_DEFAULTS_KEY = 'stitchgrid.garment.userDefaults.v1';

export interface StoredPanelPrefs {
  leftGauge: boolean;
  leftSize: boolean;
  leftDetails: boolean;
  leftPresets: boolean;
  leftMotifs: boolean;
  leftStripes: boolean;
  rightPreview: boolean;
  rightAiFit: boolean;
  rightChecks: boolean;
  rightYarn: boolean;
}

export const DEFAULT_PANEL_PREFS: StoredPanelPrefs = {
  leftGauge: false,
  leftSize: false,
  leftDetails: false,
  leftPresets: false,
  leftMotifs: false,
  leftStripes: false,
  rightPreview: true,
  rightAiFit: false,
  rightChecks: false,
  rightYarn: false,
};

export interface StoredGarmentModePref {
  widthCm?: number;
  heightCm?: number;
  ribType?: '1x1' | '2x2' | '3x2';
  ribRows?: number;
  wrapX?: boolean;
  brimColor?: string | null;
}

export interface StoredGlobalUserDefaults {
  needleSizeMm: number | null;
  beanieConstruction: BeanieConstruction;
  mittenConstruction: MittenConstruction;
  beaniePom: boolean | null;
  brimColor: string | null;
}

function sanitizeNeedleMm(v: unknown): number | null {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0.5 || n > 30) return null;
  return Math.round(n * 100) / 100;
}

export function loadGlobalUserDefaults(): StoredGlobalUserDefaults {
  const fallback: StoredGlobalUserDefaults = {
    needleSizeMm: null,
    beanieConstruction: 'cuffed',
    mittenConstruction: 'fingerless',
    beaniePom: null,
    brimColor: null,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(GLOBAL_DEFAULTS_KEY);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<StoredGlobalUserDefaults>;
    const validBeanie: BeanieConstruction[] = ['cuffed', 'slouchy', 'watch', 'stockinette'];
    const validMittens: MittenConstruction[] = ['fingerless', 'classic', 'convertible', 'wrist-warmer'];
    return {
      needleSizeMm: sanitizeNeedleMm(p.needleSizeMm),
      beanieConstruction: validBeanie.includes(p.beanieConstruction as BeanieConstruction)
        ? (p.beanieConstruction as BeanieConstruction)
        : 'cuffed',
      mittenConstruction: validMittens.includes(p.mittenConstruction as MittenConstruction)
        ? (p.mittenConstruction as MittenConstruction)
        : 'fingerless',
      beaniePom: typeof p.beaniePom === 'boolean' ? p.beaniePom : null,
      brimColor: isHex(p.brimColor) ? p.brimColor.toLowerCase() : null,
    };
  } catch {
    return fallback;
  }
}

export function saveGlobalUserDefaults(patch: Partial<StoredGlobalUserDefaults>): void {
  if (typeof window === 'undefined') return;
  try {
    const next = { ...loadGlobalUserDefaults(), ...patch };
    window.localStorage.setItem(GLOBAL_DEFAULTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota errors */
  }
}

export function loadGarmentTrim(studioKey: string): StoredGarmentTrim {
  const defaults = loadGlobalUserDefaults();
  const fallback: StoredGarmentTrim = {
    brimColor: defaults.brimColor,
    beaniePom: defaults.beaniePom,
    needleSizeMm: defaults.needleSizeMm,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(TRIM_KEY_PREFIX + studioKey);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<StoredGarmentTrim>;
    return {
      brimColor: parsed.brimColor === null ? null : isHex(parsed.brimColor) ? parsed.brimColor.toLowerCase() : fallback.brimColor,
      beaniePom: typeof parsed.beaniePom === 'boolean' ? parsed.beaniePom : parsed.beaniePom === null ? null : fallback.beaniePom,
      needleSizeMm: parsed.needleSizeMm === null ? null : sanitizeNeedleMm(parsed.needleSizeMm) ?? fallback.needleSizeMm,
    };
  } catch {
    return fallback;
  }
}

export function saveGarmentTrim(studioKey: string, value: StoredGarmentTrim): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TRIM_KEY_PREFIX + studioKey, JSON.stringify(value));
    saveGlobalUserDefaults({
      needleSizeMm: value.needleSizeMm,
      beaniePom: value.beaniePom,
      brimColor: value.brimColor,
    });
  } catch {
    /* ignore storage quota errors */
  }
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function loadMittenOptions(
  studioKey: string,
  construction: MittenConstruction,
): StoredMittenOptions {
  const fallback = defaultMittenOptionsForConstruction(construction);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(MITTEN_OPTS_KEY_PREFIX + studioKey);
    if (!raw) return fallback;
    const p = JSON.parse(raw) as Partial<StoredMittenOptions>;
    const startRaw = p.thumbStartRow;
    const thumbStartRow =
      startRaw === null
        ? null
        : typeof startRaw === 'number' && Number.isFinite(startRaw)
          ? Math.max(1, Math.min(200, Math.round(startRaw)))
          : fallback.thumbStartRow;
    return {
      hasThumb: typeof p.hasThumb === 'boolean' ? p.hasThumb : fallback.hasThumb,
      thumbStartRow,
      thumbLengthRows: clampInt(p.thumbLengthRows, 2, 40, fallback.thumbLengthRows),
      thumbWidthSt: clampInt(p.thumbWidthSt, 2, 32, fallback.thumbWidthSt),
      thumbColor: p.thumbColor === null ? null : isHex(p.thumbColor) ? p.thumbColor.toLowerCase() : fallback.thumbColor,
      hasFingers: typeof p.hasFingers === 'boolean' ? p.hasFingers : fallback.hasFingers,
      fingerLengthRows: clampInt(p.fingerLengthRows, 2, 40, fallback.fingerLengthRows),
      fingerColor: p.fingerColor === null ? null : isHex(p.fingerColor) ? p.fingerColor.toLowerCase() : fallback.fingerColor,
    };
  } catch {
    return fallback;
  }
}

export function saveMittenOptions(studioKey: string, value: StoredMittenOptions): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MITTEN_OPTS_KEY_PREFIX + studioKey, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}

export function loadPanelPrefs(): StoredPanelPrefs {
  if (typeof window === 'undefined') return DEFAULT_PANEL_PREFS;
  try {
    const raw = window.localStorage.getItem(PANEL_PREFS_KEY);
    if (!raw) return DEFAULT_PANEL_PREFS;
    const p = JSON.parse(raw) as Partial<StoredPanelPrefs>;
    return {
      leftGauge: Boolean(p.leftGauge),
      leftSize: Boolean(p.leftSize),
      leftDetails: Boolean(p.leftDetails),
      leftPresets: Boolean(p.leftPresets),
      leftMotifs: Boolean(p.leftMotifs),
      leftStripes: Boolean(p.leftStripes),
      rightPreview: Boolean(p.rightPreview),
      rightAiFit: Boolean(p.rightAiFit),
      rightChecks: Boolean(p.rightChecks),
      rightYarn: Boolean(p.rightYarn),
    };
  } catch {
    return DEFAULT_PANEL_PREFS;
  }
}

export function savePanelPrefs(patch: Partial<StoredPanelPrefs>): void {
  if (typeof window === 'undefined') return;
  try {
    const next = { ...loadPanelPrefs(), ...patch };
    window.localStorage.setItem(PANEL_PREFS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage quota errors */
  }
}

export function loadGarmentModePrefs(studioKey: string): Partial<Record<StudioGarmentMode, StoredGarmentModePref>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MODE_PREFS_KEY_PREFIX + studioKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredGarmentModePref>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveGarmentModePref(
  studioKey: string,
  mode: StudioGarmentMode,
  pref: StoredGarmentModePref,
): void {
  if (typeof window === 'undefined') return;
  try {
    const all = loadGarmentModePrefs(studioKey);
    all[mode] = { ...all[mode], ...pref };
    window.localStorage.setItem(MODE_PREFS_KEY_PREFIX + studioKey, JSON.stringify(all));
  } catch {
    /* ignore storage quota errors */
  }
}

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
