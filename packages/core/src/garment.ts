import { ChartError } from './types.ts';
import { gaugeMetrics, normalizeGauge } from './gauge.ts';
import type { GaugeSpec } from './types.ts';
import type { RibType } from './beanie.ts';

export type GarmentType = 'beanie' | 'sweater' | 'cardigan' | 'mittens' | 'free';
export type GarmentYarnStyle = 'merino' | 'chunky' | 'mohair';
export type GarmentPresetZone = 'custom' | 'center' | 'yoke' | 'hem' | 'band' | 'pocket';
export type SweaterConstruction = 'drop' | 'raglan' | 'set-in' | 'yoke';
export type CardiganConstruction = 'drop' | 'v-neck' | 'raglan' | 'yoke';
export type GarmentSleeveStyle = 'sleeves' | 'sleeveless';
export type GarmentPanel = 'body' | 'sleeves';
export type GarmentPart = 'hem' | 'cuff' | 'neck';
export type GarmentPartColors = Record<GarmentPart, string | null>;

export interface BaseYarnSwatch {
  id: string;
  label: string;
  hex: string;
}

export const DEFAULT_BASE_YARN_SWATCHES: BaseYarnSwatch[] = [
  { id: 'cream', label: 'Natural Cream', hex: '#f2ece1' },
  { id: 'oatmeal', label: 'Oatmeal', hex: '#d8cab4' },
  { id: 'sage', label: 'Sage', hex: '#b4c2b2' },
  { id: 'slate', label: 'Slate Blue', hex: '#7a8ea3' },
  { id: 'navy', label: 'Navy', hex: '#28364b' },
  { id: 'charcoal', label: 'Charcoal', hex: '#34383e' },
];

export interface GarmentStripeBand {
  id: string;
  /** 0-based inclusive start row from top of grid. */
  startRow: number;
  /** 0-based inclusive end row from top of grid. */
  endRow: number;
  /** Fill yarn hex color (#rrggbb). */
  hex: string;
  /** Optional short label for the stripe or fill band. */
  label: string;
}

export interface GarmentMotifItem {
  id: string;
  sourceChartId: string;
  label: string;
  visible: boolean;
  locked: boolean;
  /** Top-left column on the garment grid (may be negative or past right edge for wrapping/clipping). */
  col: number;
  /** Top-left row on the garment grid (0-based; may extend outside for soft clipping). */
  row: number;
  /** Rendered width in stitches. */
  widthStitches: number;
  /** Rendered height in rounds. */
  heightRounds: number;
  /** Preserve physical source aspect ratio when scaling. */
  lockAspect: boolean;
  /** Number of horizontal repeats (1 = single motif). */
  repeatX: number;
  /** Empty stitch gap between horizontal repeats. */
  gapCols: number;
  /** Optional quick-placement zone label. */
  presetZone: GarmentPresetZone;
  /** Optional flips. */
  flipX: boolean;
  flipY: boolean;
  /** Non-destructive per-motif color overrides: source lowercase hex -> target lowercase hex or 'transparent'. */
  colorMap: Record<string, string>;
  /** Canvas panel this motif belongs to (sweater/cardigan body or sleeves). */
  panel?: GarmentPanel;
}

export interface GarmentMeasurements {
  /** Garment waist width in cm (flat width across body). */
  waistCm: number | null;
  /** Bottom hem width in cm (flat width across body). */
  bottomWidthCm: number | null;
  /** Full shoulder width across both shoulder points in cm. */
  shoulderFullWidthCm: number | null;
  /** Single shoulder seam length from neck edge to shoulder point in cm. */
  shoulderSeamCm: number | null;
  /** Ribbed cuff width (flat) in cm. */
  cuffWidthCm: number | null;
  /** Ribbed cuff height in cm. */
  cuffHeightCm: number | null;
  /** Armhole depth/opening in cm. */
  armholeCm: number | null;
  /** Neck opening width in cm. */
  neckSizeCm: number | null;
  /** Front neckline drop in cm. */
  frontDropCm: number | null;
  /** Back neckline drop in cm. */
  backDropCm: number | null;
  /** Vertical shoulder slope/drop in cm. */
  shoulderDropCm: number | null;
  /** Total garment length from high point shoulder to hem (center back) in cm. */
  centerBackLengthCm: number | null;
}

export interface CardiganButtonSettings {
  /** Buttonhole length/size in cm. */
  buttonholeSizeCm: number | null;
  /** Distance between button centers in cm. */
  buttonGapCm: number | null;
  /** Distance from bottom hem to first button in cm. */
  buttonStartCm: number | null;
  /** Button placket width in cm. */
  placketWidthCm: number | null;
  /** Button placket length in cm. */
  placketLengthCm: number | null;
}

export const EMPTY_GARMENT_MEASUREMENTS: GarmentMeasurements = {
  waistCm: null,
  bottomWidthCm: null,
  shoulderFullWidthCm: null,
  shoulderSeamCm: null,
  cuffWidthCm: null,
  cuffHeightCm: null,
  armholeCm: null,
  neckSizeCm: null,
  frontDropCm: null,
  backDropCm: null,
  shoulderDropCm: null,
  centerBackLengthCm: null,
};

export const EMPTY_CARDIGAN_BUTTONS: CardiganButtonSettings = {
  buttonholeSizeCm: null,
  buttonGapCm: null,
  buttonStartCm: null,
  placketWidthCm: null,
  placketLengthCm: null,
};

export interface ResolvedGarmentMeasurements {
  waistCm: number;
  bottomWidthCm: number;
  shoulderFullWidthCm: number;
  shoulderSeamCm: number;
  cuffWidthCm: number;
  cuffHeightCm: number;
  armholeCm: number;
  neckSizeCm: number;
  frontDropCm: number;
  backDropCm: number;
  shoulderDropCm: number;
  centerBackLengthCm: number;
}

export interface ResolvedCardiganButtons {
  buttonholeSizeCm: number;
  buttonGapCm: number;
  buttonStartCm: number;
  placketWidthCm: number;
  placketLengthCm: number;
  buttonCount: number;
}

export interface GarmentLayoutState {
  garment: GarmentType;
  baseYarnHex: string;
  yarnStyle: GarmentYarnStyle;
  gauge: GaugeSpec;
  targetSize: {
    widthCm: number;
    heightCm: number;
  };
  gridOverrides: {
    cols: number | null;
    rows: number | null;
  };
  rib: {
    type: RibType;
    /** Primary/bottom rib rows (hem, brim, cuff or custom rib). */
    rows: number;
    /** Sweater/cardigan sleeve cuff rib rows. */
    cuffRows: number;
    /** Sweater/cardigan neckband rib rows. */
    neckRows: number;
  };
  beanie: {
    crownWedges: number;
    showCrownZone: boolean;
  };
  sweater: {
    construction: SweaterConstruction;
    showSeamGuides: boolean;
    neckWidthRatio: number;
    armholeDropRatio: number;
  };
  cardigan: {
    construction: CardiganConstruction;
    showSeamGuides: boolean;
    neckWidthRatio: number;
    armholeDropRatio: number;
  };
  /** Sweater/cardigan sleeve option: knitted sleeves or sleeveless vest finish. */
  sleeveStyle: GarmentSleeveStyle;
  /** Optional sweater/cardigan sleeve panel dimensions. null = derive from targetSize. */
  sleeveSize: {
    /** Sleeve length from cuff to armhole in cm. */
    lengthCm: number | null;
    /** Flat sleeve width in cm (cuff edge across the panel). */
    widthCm: number | null;
  };
  /** Optional fine-grained sweater/cardigan measurements. null = auto-derived from garment settings. */
  measurements: GarmentMeasurements;
  /** Cardigan button & placket settings. null = auto-derived. */
  cardiganButtons: CardiganButtonSettings;
  /** Separate trim/rib colors. null means "match base yarn". */
  partColors: GarmentPartColors;
  floatThreshold: number;
  wrapX: boolean;
  /** Non-destructive horizontal view shift for Beginning of Round / seam inspection (columns). */
  borShiftCols: number;
  /** Optional weight of the gauge swatch in grams for finished yarn weight estimation. */
  swatchWeightG: number | null;
  /** User-customizable list of base yarn swatches synced with the layout. */
  baseYarnSwatches: BaseYarnSwatch[];
  /** Background solid row fills / stripe bands painted underneath motifs. */
  stripes: GarmentStripeBand[];
  motifs: GarmentMotifItem[];
  selectedMotifId: string | null;
}

export interface GarmentRecord {
  id: string;
  title: string;
  state: GarmentLayoutState;
  createdAt: string;
  updatedAt: string;
}

export interface GarmentSummary {
  id: string;
  title: string;
  garment: GarmentType;
  baseYarnHex: string;
  widthCm: number;
  heightCm: number;
  motifCount: number;
  stripeCount: number;
  createdAt: string;
  updatedAt: string;
}

const VALID_GARMENTS: GarmentType[] = ['beanie', 'sweater', 'cardigan', 'mittens', 'free'];

const VALID_YARN_STYLES: GarmentYarnStyle[] = ['merino', 'chunky', 'mohair'];
const VALID_ZONES: GarmentPresetZone[] = ['custom', 'center', 'yoke', 'hem', 'band', 'pocket'];
const VALID_RIBS: RibType[] = ['1x1', '2x2', '3x2'];
const VALID_CONSTRUCTIONS: SweaterConstruction[] = ['drop', 'raglan', 'set-in', 'yoke'];
const VALID_CARDIGAN_CONSTRUCTIONS: CardiganConstruction[] = ['drop', 'v-neck', 'raglan', 'yoke'];
const VALID_SLEEVE_STYLES: GarmentSleeveStyle[] = ['sleeves', 'sleeveless'];

export const DEFAULT_GARMENT_GAUGE: GaugeSpec = {
  swatchWidthCm: 10,
  swatchHeightCm: 10,
  stitches: 20,
  rows: 26,
  yarn: 'DK / Worsted wool',
};

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  return Math.round(clampNumber(value, fallback, min, max));
}

function safeHex(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(trimmed) ? trimmed : fallback;
}

function normalizeGarmentType(value: unknown): GarmentType {
  return (VALID_GARMENTS as string[]).includes(String(value)) ? (value as GarmentType) : 'beanie';
}

function normalizeSwatchWeight(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(Math.min(2000, n) * 10) / 10;
}

function normalizeBaseYarnSwatches(value: unknown): BaseYarnSwatch[] {
  if (!Array.isArray(value) || value.length === 0) {
    return DEFAULT_BASE_YARN_SWATCHES.map((s) => ({ ...s }));
  }
  const clean: BaseYarnSwatch[] = [];
  for (let i = 0; i < value.length && clean.length < 32; i++) {
    const item = value[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.hex !== 'string') continue;
    const trimmed = obj.hex.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(trimmed)) continue;
    if (clean.some((c) => c.hex === trimmed)) continue;
    const label =
      typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 32) : trimmed.toUpperCase();
    const id =
      typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 48) : `y-${trimmed.slice(1)}`;
    clean.push({ id, label, hex: trimmed });
  }
  return clean.length > 0 ? clean : DEFAULT_BASE_YARN_SWATCHES.map((s) => ({ ...s }));
}

export function defaultGarmentLayout(opts?: {
  garment?: GarmentType;
  gauge?: GaugeSpec | null;
}): GarmentLayoutState {
  const garment: GarmentType = normalizeGarmentType(opts?.garment);
  const gauge = opts?.gauge ? (normalizeGauge(opts.gauge) ?? DEFAULT_GARMENT_GAUGE) : DEFAULT_GARMENT_GAUGE;
  const targetSize =
    garment === 'beanie'
      ? { widthCm: 54, heightCm: 22 }
      : garment === 'sweater' || garment === 'cardigan'
        ? { widthCm: 52, heightCm: 62 }
        : garment === 'mittens'
          ? { widthCm: 21, heightCm: 21 }
          : { widthCm: 40, heightCm: 40 };
  const rib =
    garment === 'beanie'
      ? { type: '2x2' as const, rows: 10, cuffRows: 0, neckRows: 0 }
      : garment === 'sweater' || garment === 'cardigan'
        ? { type: '1x1' as const, rows: 12, cuffRows: 10, neckRows: 4 }
        : garment === 'mittens'
          ? { type: '1x1' as const, rows: 8, cuffRows: 8, neckRows: 0 }
          : { type: '1x1' as const, rows: 0, cuffRows: 0, neckRows: 0 };
  return {
    garment,
    baseYarnHex: '#f1e7d6',
    yarnStyle: 'merino',
    gauge: { ...gauge },
    targetSize,
    gridOverrides: { cols: null, rows: null },
    rib,
    beanie: { crownWedges: 8, showCrownZone: true },
    sweater: { construction: 'drop', showSeamGuides: true, neckWidthRatio: 0.34, armholeDropRatio: 0.34 },
    cardigan: { construction: 'drop', showSeamGuides: true, neckWidthRatio: 0.34, armholeDropRatio: 0.34 },
    sleeveStyle: 'sleeves',
    sleeveSize: { lengthCm: null, widthCm: null },
    measurements: { ...EMPTY_GARMENT_MEASUREMENTS },
    cardiganButtons: { ...EMPTY_CARDIGAN_BUTTONS },
    partColors: { hem: null, cuff: null, neck: null },
    floatThreshold: 5,
    wrapX: garment === 'beanie' || garment === 'mittens',
    borShiftCols: 0,
    swatchWeightG: null,
    baseYarnSwatches: DEFAULT_BASE_YARN_SWATCHES.map((s) => ({ ...s })),
    stripes: [],
    motifs: [],
    selectedMotifId: null,
  };
}

/** Resolve sweater/cardigan sleeve dimensions in cm, deriving defaults from body target size. */
export function resolveSleeveSize(layout: Pick<GarmentLayoutState, 'targetSize' | 'sleeveSize'>): {
  lengthCm: number;
  widthCm: number;
} {
  const fallbackLength = Math.max(22, Math.round(Math.max(layout.targetSize.heightCm * 0.72, 22) * 10) / 10);
  const fallbackWidth = Math.max(12, Math.round(Math.max(layout.targetSize.widthCm * 0.42, 12) * 10) / 10);
  const customLength = layout.sleeveSize?.lengthCm;
  const customWidth = layout.sleeveSize?.widthCm;
  const lengthCm = typeof customLength === 'number' && Number.isFinite(customLength)
    ? Math.max(5, Math.min(200, Math.round(customLength * 10) / 10))
    : Math.min(200, fallbackLength);
  const widthCm = typeof customWidth === 'number' && Number.isFinite(customWidth)
    ? Math.max(5, Math.min(200, Math.round(customWidth * 10) / 10))
    : Math.min(200, fallbackWidth);
  return { lengthCm, widthCm };
}

function normalizeSleeveSize(raw: unknown): { lengthCm: number | null; widthCm: number | null } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { lengthCm: null, widthCm: null };
  }
  const obj = raw as Record<string, unknown>;
  const norm = (value: unknown): number | null => {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return Math.round(Math.max(5, Math.min(200, n)) * 10) / 10;
  };
  return { lengthCm: norm(obj.lengthCm), widthCm: norm(obj.widthCm) };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function clampCm(n: number, min = 0, max = 200): number {
  return round1(Math.max(min, Math.min(max, n)));
}

function normalizeMeasurementOverrides<T extends object>(raw: unknown, keys: readonly (keyof T)[]): T {
  const out: Record<string, number | null> = {};
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  for (const key of keys) {
    const value = src[String(key)];
    if (value === null || value === undefined || value === '') {
      out[String(key)] = null;
    } else {
      const n = Number(value);
      out[String(key)] = Number.isFinite(n) ? clampCm(n) : null;
    }
  }
  return out as T;
}

const MEASUREMENT_KEYS = [
  'waistCm',
  'bottomWidthCm',
  'shoulderFullWidthCm',
  'shoulderSeamCm',
  'cuffWidthCm',
  'cuffHeightCm',
  'armholeCm',
  'neckSizeCm',
  'frontDropCm',
  'backDropCm',
  'shoulderDropCm',
  'centerBackLengthCm',
] as const;

const CARDIGAN_BUTTON_KEYS = [
  'buttonholeSizeCm',
  'buttonGapCm',
  'buttonStartCm',
  'placketWidthCm',
  'placketLengthCm',
] as const;

/** Resolve sweater/cardigan measurements in cm, deriving defaults from body, gauge, rib & construction. */
export function resolveGarmentMeasurements(layout: GarmentLayoutState): ResolvedGarmentMeasurements {
  const metrics = gaugeMetrics(layout.gauge);
  const width = layout.targetSize.widthCm;
  const height = layout.targetSize.heightCm;
  const bodyWidth = layout.wrapX ? width / 2 : width;
  const top = layout.garment === 'cardigan' ? layout.cardigan : layout.sweater;
  const construction = top.construction;
  const neckSizeAuto = clampCm(Math.max(6, bodyWidth * top.neckWidthRatio));
  const shoulderFactor =
    construction === 'drop' ? 1 : construction === 'raglan' ? 0.78 : construction === 'yoke' ? 0.84 : 0.82;
  const shoulderFullAuto = clampCm(Math.max(10, bodyWidth * shoulderFactor));
  const shoulderSeamAuto = clampCm(Math.max(2, (shoulderFullAuto - neckSizeAuto) / 2));
  const sleeve = resolveSleeveSize(layout);
  const cuffWidthAuto = layout.sleeveStyle === 'sleeveless' ? 0 : clampCm(Math.max(6, sleeve.widthCm * 0.78));
  const cuffHeightAuto =
    layout.sleeveStyle === 'sleeveless' ? 0 : clampCm(Math.max(0, layout.rib.cuffRows * metrics.rowHeightCm));
  const armholeAuto = clampCm(Math.max(8, height * top.armholeDropRatio));
  const frontDropAuto = clampCm(
    Math.max(2, construction === 'v-neck' ? height * 0.26 : height * 0.11),
  );
  const backDropAuto = clampCm(Math.max(1.5, height * 0.045));
  const shoulderDropAuto = clampCm(
    construction === 'raglan' || construction === 'yoke' ? 0 : Math.max(1, height * 0.045),
  );
  const centerBackAuto = clampCm(height);
  const overrides = normalizeMeasurementOverrides<GarmentMeasurements>(layout.measurements, MEASUREMENT_KEYS);

  const pick = (key: keyof GarmentMeasurements, auto: number): number => {
    const custom = overrides[key];
    return typeof custom === 'number' && Number.isFinite(custom) ? custom : auto;
  };

  return {
    waistCm: pick('waistCm', clampCm(bodyWidth)),
    bottomWidthCm: pick('bottomWidthCm', clampCm(bodyWidth)),
    shoulderFullWidthCm: pick('shoulderFullWidthCm', shoulderFullAuto),
    shoulderSeamCm: pick('shoulderSeamCm', shoulderSeamAuto),
    cuffWidthCm: pick('cuffWidthCm', cuffWidthAuto),
    cuffHeightCm: pick('cuffHeightCm', cuffHeightAuto),
    armholeCm: pick('armholeCm', armholeAuto),
    neckSizeCm: pick('neckSizeCm', neckSizeAuto),
    frontDropCm: pick('frontDropCm', frontDropAuto),
    backDropCm: pick('backDropCm', backDropAuto),
    shoulderDropCm: pick('shoulderDropCm', shoulderDropAuto),
    centerBackLengthCm: pick('centerBackLengthCm', centerBackAuto),
  };
}

/** Resolve cardigan button hole, gap, start point, placket size and computed button count. */
export function resolveCardiganButtons(layout: GarmentLayoutState): ResolvedCardiganButtons {
  const metrics = gaugeMetrics(layout.gauge);
  const height = layout.targetSize.heightCm;
  const hemRibCm = Math.max(0, layout.rib.rows * metrics.rowHeightCm);
  const placketLengthAuto = clampCm(Math.max(10, height - hemRibCm));
  const placketWidthAuto = 3;
  const buttonStartAuto = 3;
  const buttonholeAuto = 1.8;
  const gapAuto = Math.max(2, round1((placketLengthAuto - buttonStartAuto - 2) / 5));
  const overrides = normalizeMeasurementOverrides<CardiganButtonSettings>(layout.cardiganButtons, CARDIGAN_BUTTON_KEYS);
  const pick = (key: keyof CardiganButtonSettings, auto: number): number => {
    const custom = overrides[key];
    return typeof custom === 'number' && Number.isFinite(custom) ? custom : auto;
  };
  const placketLengthCm = pick('placketLengthCm', placketLengthAuto);
  const buttonStartCm = pick('buttonStartCm', buttonStartAuto);
  const buttonGapCm = pick('buttonGapCm', gapAuto);
  const span = Math.max(0, placketLengthCm - buttonStartCm);
  const buttonCount = Math.max(1, Math.min(24, Math.floor(span / Math.max(0.5, buttonGapCm)) + 1));
  return {
    buttonholeSizeCm: pick('buttonholeSizeCm', buttonholeAuto),
    buttonGapCm,
    buttonStartCm,
    placketWidthCm: pick('placketWidthCm', placketWidthAuto),
    placketLengthCm,
    buttonCount,
  };
}

export interface ResolvedSweaterSeamMetrics {
  construction: SweaterConstruction | CardiganConstruction;
  neckLeftCol: number;
  neckRightCol: number;
  neckDepthRows: number;
  armholeInsetCols: number;
  armholeBottomRow: number;
  yokeBottomRow: number;
  yokeDecreaseRows: number[];
  shoulderSlopeRows: number;
  armholeCurveCols: number;
}

/**
 * Resolve sweater/cardigan seam guide geometry in grid cells from the detailed
 * measurements so neck size, armhole, front/back drop, shoulder width/drop and
 * sleeve-related settings all stay consistent between the grid and previews.
 */
export function resolveSweaterSeamMetrics(
  layout: GarmentLayoutState,
  cols: number,
  rows: number,
): ResolvedSweaterSeamMetrics {
  const metrics = gaugeMetrics(layout.gauge);
  const top = layout.garment === 'cardigan' ? layout.cardigan : layout.sweater;
  const construction = top.construction ?? 'drop';
  const m = resolveGarmentMeasurements(layout);
  const neckCols = Math.max(2, Math.min(cols * 0.8, m.neckSizeCm * metrics.stitchesPerCm));
  const neckLeftCol = Math.max(0, Math.round((cols - neckCols) / 2));
  const neckRightCol = Math.max(neckLeftCol, Math.round((cols + neckCols) / 2) - 1);
  const neckDepthRows = Math.max(
    2,
    Math.min(Math.round(rows * 0.6), Math.round(Math.max(m.frontDropCm, m.backDropCm) * metrics.rowsPerCm)),
  );
  const armholeBottomRow = Math.max(
    4,
    Math.min(Math.round(rows * 0.75), Math.round(m.armholeCm * metrics.rowsPerCm)),
  );
  const yokeBottomRow = Math.max(
    6,
    Math.round(rows * Math.min(0.45, Math.max(0.24, top.armholeDropRatio))),
  );
  const yokeDecreaseRows = [
    Math.max(1, Math.round(yokeBottomRow * 0.25)),
    Math.max(2, Math.round(yokeBottomRow * 0.52)),
    Math.max(3, Math.round(yokeBottomRow * 0.78)),
  ].filter((v, idx, arr) => v < yokeBottomRow && arr.indexOf(v) === idx);
  const shoulderSt = m.shoulderFullWidthCm * metrics.stitchesPerCm;
  const minInset =
    construction === 'raglan'
      ? Math.max(2, Math.round(cols * 0.06))
      : construction === 'set-in'
        ? Math.max(3, Math.round(cols * 0.11))
        : Math.max(2, Math.round(cols * 0.07));
  const armholeInsetCols = Math.max(
    minInset,
    Math.min(Math.round(cols * 0.35), Math.round((cols - shoulderSt) / 2)),
  );
  const shoulderSlopeRows = Math.max(1, Math.round(m.shoulderDropCm * metrics.rowsPerCm));
  return {
    construction,
    neckLeftCol,
    neckRightCol,
    neckDepthRows,
    armholeInsetCols,
    armholeBottomRow,
    yokeBottomRow,
    yokeDecreaseRows,
    shoulderSlopeRows,
    armholeCurveCols: armholeInsetCols,
  };
}

function normalizeColorMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  const entries = Object.entries(raw as Record<string, unknown>);
  let count = 0;
  for (const [k, v] of entries) {
    if (count >= 32) break;
    const key = k.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(key)) continue;
    if (typeof v !== 'string') continue;
    const val = v.trim().toLowerCase();
    if (val === 'transparent' || /^#[0-9a-f]{6}$/.test(val)) {
      if (val !== key) {
        out[key] = val;
        count++;
      }
    }
  }
  return out;
}

function normalizeStripes(raw: unknown): GarmentStripeBand[] {
  if (!Array.isArray(raw)) return [];
  const out: GarmentStripeBand[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.length && out.length < 48; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const hex = safeHex(obj.hex, '');
    if (!hex) continue;
    const r1 = clampInt(obj.startRow, 0, 0, 300);
    const r2 = clampInt(obj.endRow, r1, 0, 300);
    const startRow = Math.min(r1, r2);
    const endRow = Math.max(r1, r2);
    let id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : `stripe-${i + 1}`;
    let suffix = 2;
    while (seen.has(id)) id = `${id}-${suffix++}`;
    seen.add(id);
    const label = typeof obj.label === 'string' ? obj.label.trim().slice(0, 40) : '';
    out.push({ id, startRow, endRow, hex, label });
  }
  return out;
}

function normalizeMotif(raw: unknown, index: number): GarmentMotifItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : `motif-${index + 1}`;
  const sourceChartId = typeof obj.sourceChartId === 'string' && obj.sourceChartId.trim() ? obj.sourceChartId.trim().slice(0, 128) : '';
  if (!sourceChartId) return null;
  const label = typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 80) : `Motif ${index + 1}`;
  const presetZone = (VALID_ZONES as string[]).includes(String(obj.presetZone))
    ? (obj.presetZone as GarmentPresetZone)
    : 'custom';
  return {
    id,
    sourceChartId,
    label,
    visible: obj.visible !== false,
    locked: obj.locked === true,
    col: clampInt(obj.col, 0, -500, 500),
    row: clampInt(obj.row, 0, -500, 500),
    widthStitches: clampInt(obj.widthStitches, 16, 1, 300),
    heightRounds: clampInt(obj.heightRounds, 16, 1, 300),
    lockAspect: obj.lockAspect !== false,
    repeatX: clampInt(obj.repeatX, 1, 1, 24),
    gapCols: clampInt(obj.gapCols, 0, 0, 100),
    presetZone,
    flipX: obj.flipX === true,
    flipY: obj.flipY === true,
    colorMap: normalizeColorMap(obj.colorMap),
    panel: obj.panel === 'sleeves' ? 'sleeves' : 'body',
  };
}

/**
 * Validate and normalize a saved garment studio layout.
 * Clamps numeric ranges gently rather than blocking practical off-by-a-few-stitch edits.
 */
export function normalizeGarmentLayout(input: unknown): GarmentLayoutState {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ChartError('garment layout must be an object.');
  }
  const raw = input as Record<string, unknown>;
  const garment: GarmentType = normalizeGarmentType(raw.garment);
  const base = defaultGarmentLayout({ garment });

  const yarnStyle: GarmentYarnStyle = (VALID_YARN_STYLES as string[]).includes(String(raw.yarnStyle))
    ? (raw.yarnStyle as GarmentYarnStyle)
    : base.yarnStyle;

  let gauge = base.gauge;
  if (raw.gauge && typeof raw.gauge === 'object') {
    try {
      gauge = normalizeGauge(raw.gauge) ?? base.gauge;
    } catch {
      gauge = base.gauge;
    }
  }

  const tsRaw = (raw.targetSize && typeof raw.targetSize === 'object' ? raw.targetSize : {}) as Record<string, unknown>;
  const targetSize = {
    widthCm: Math.round(clampNumber(tsRaw.widthCm, base.targetSize.widthCm, 5, 200) * 10) / 10,
    heightCm: Math.round(clampNumber(tsRaw.heightCm, base.targetSize.heightCm, 5, 200) * 10) / 10,
  };

  const ovRaw = (raw.gridOverrides && typeof raw.gridOverrides === 'object' ? raw.gridOverrides : {}) as Record<string, unknown>;
  const gridOverrides = {
    cols: ovRaw.cols == null ? null : clampInt(ovRaw.cols, 40, 8, 300),
    rows: ovRaw.rows == null ? null : clampInt(ovRaw.rows, 40, 8, 300),
  };

  const ribRaw = (raw.rib && typeof raw.rib === 'object' ? raw.rib : {}) as Record<string, unknown>;
  const rib = {
    type: (VALID_RIBS as string[]).includes(String(ribRaw.type)) ? (ribRaw.type as RibType) : base.rib.type,
    rows: clampInt(ribRaw.rows, base.rib.rows, 0, 60),
    cuffRows: clampInt(ribRaw.cuffRows, base.rib.cuffRows, 0, 60),
    neckRows: clampInt(ribRaw.neckRows, base.rib.neckRows, 0, 60),
  };

  const beanieRaw = (raw.beanie && typeof raw.beanie === 'object' ? raw.beanie : {}) as Record<string, unknown>;
  const beanie = {
    crownWedges: clampInt(beanieRaw.crownWedges, base.beanie.crownWedges, 4, 16),
    showCrownZone: beanieRaw.showCrownZone !== false,
  };

  const sweaterRaw = (raw.sweater && typeof raw.sweater === 'object' ? raw.sweater : {}) as Record<string, unknown>;
  const construction: SweaterConstruction = (VALID_CONSTRUCTIONS as string[]).includes(String(sweaterRaw.construction))
    ? (sweaterRaw.construction as SweaterConstruction)
    : base.sweater.construction;
  const sweater = {
    construction,
    showSeamGuides: sweaterRaw.showSeamGuides !== false,
    neckWidthRatio: Math.round(clampNumber(sweaterRaw.neckWidthRatio, base.sweater.neckWidthRatio, 0.15, 0.6) * 100) / 100,
    armholeDropRatio: Math.round(clampNumber(sweaterRaw.armholeDropRatio, base.sweater.armholeDropRatio, 0.15, 0.55) * 100) / 100,
  };

  const cardiganRaw = (raw.cardigan && typeof raw.cardigan === 'object' ? raw.cardigan : {}) as Record<string, unknown>;
  const cardiganConstruction: CardiganConstruction = (VALID_CARDIGAN_CONSTRUCTIONS as string[]).includes(
    String(cardiganRaw.construction),
  )
    ? (cardiganRaw.construction as CardiganConstruction)
    : base.cardigan.construction;
  const cardigan = {
    construction: cardiganConstruction,
    showSeamGuides: cardiganRaw.showSeamGuides !== false,
    neckWidthRatio: Math.round(clampNumber(cardiganRaw.neckWidthRatio, base.cardigan.neckWidthRatio, 0.15, 0.6) * 100) / 100,
    armholeDropRatio: Math.round(clampNumber(cardiganRaw.armholeDropRatio, base.cardigan.armholeDropRatio, 0.15, 0.55) * 100) / 100,
  };

  const sleeveStyle: GarmentSleeveStyle = (VALID_SLEEVE_STYLES as string[]).includes(String(raw.sleeveStyle))
    ? (raw.sleeveStyle as GarmentSleeveStyle)
    : base.sleeveStyle;
  const sleeveSize = normalizeSleeveSize(raw.sleeveSize);
  const measurements = normalizeMeasurementOverrides<GarmentMeasurements>(raw.measurements, MEASUREMENT_KEYS);
  const cardiganButtons = normalizeMeasurementOverrides<CardiganButtonSettings>(raw.cardiganButtons, CARDIGAN_BUTTON_KEYS);

  const partColorsRaw = (raw.partColors && typeof raw.partColors === 'object' ? raw.partColors : {}) as Record<string, unknown>;
  const partColors: GarmentPartColors = {
    hem: partColorsRaw.hem == null ? null : safeHex(partColorsRaw.hem, '') || null,
    cuff: partColorsRaw.cuff == null ? null : safeHex(partColorsRaw.cuff, '') || null,
    neck: partColorsRaw.neck == null ? null : safeHex(partColorsRaw.neck, '') || null,
  };

  const motifs: GarmentMotifItem[] = [];
  if (Array.isArray(raw.motifs)) {
    const seen = new Set<string>();
    for (let i = 0; i < raw.motifs.length && motifs.length < 24; i++) {
      const m = normalizeMotif(raw.motifs[i], i);
      if (!m) continue;
      let id = m.id;
      let suffix = 2;
      while (seen.has(id)) {
        id = `${m.id}-${suffix++}`;
      }
      seen.add(id);
      motifs.push({ ...m, id });
    }
  }

  const selectedRaw = typeof raw.selectedMotifId === 'string' ? raw.selectedMotifId : null;
  const selectedMotifId = selectedRaw && motifs.some((m) => m.id === selectedRaw) ? selectedRaw : (motifs[0]?.id ?? null);

  return {
    garment,
    baseYarnHex: safeHex(raw.baseYarnHex, base.baseYarnHex),
    yarnStyle,
    gauge,
    targetSize,
    gridOverrides,
    rib,
    beanie,
    sweater,
    cardigan,
    sleeveStyle,
    sleeveSize,
    measurements,
    cardiganButtons,
    partColors,
    floatThreshold: clampInt(raw.floatThreshold, base.floatThreshold, 3, 15),
    wrapX: typeof raw.wrapX === 'boolean' ? raw.wrapX : garment === 'beanie' || garment === 'mittens',
    borShiftCols: clampInt(raw.borShiftCols, 0, -300, 300),
    swatchWeightG: normalizeSwatchWeight(raw.swatchWeightG),
    baseYarnSwatches: normalizeBaseYarnSwatches(raw.baseYarnSwatches),
    stripes: normalizeStripes(raw.stripes),
    motifs,
    selectedMotifId,
  };
}
