import { ChartError } from './types.ts';
import { normalizeGauge } from './gauge.ts';
import type { GaugeSpec } from './types.ts';
import type { RibType } from './beanie.ts';

export type GarmentType = 'beanie' | 'sweater' | 'mittens' | 'free';
export type GarmentYarnStyle = 'merino' | 'chunky' | 'mohair';
export type GarmentPresetZone = 'custom' | 'center' | 'yoke' | 'hem' | 'band' | 'pocket';
export type SweaterConstruction = 'drop' | 'raglan' | 'set-in' | 'yoke';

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
    rows: number;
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

const VALID_GARMENTS: GarmentType[] = ['beanie', 'sweater', 'mittens', 'free'];

const VALID_YARN_STYLES: GarmentYarnStyle[] = ['merino', 'chunky', 'mohair'];
const VALID_ZONES: GarmentPresetZone[] = ['custom', 'center', 'yoke', 'hem', 'band', 'pocket'];
const VALID_RIBS: RibType[] = ['1x1', '2x2', '3x2'];
const VALID_CONSTRUCTIONS: SweaterConstruction[] = ['drop', 'raglan', 'set-in', 'yoke'];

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
      : garment === 'sweater'
        ? { widthCm: 52, heightCm: 62 }
        : garment === 'mittens'
          ? { widthCm: 21, heightCm: 21 }
          : { widthCm: 40, heightCm: 40 };
  const rib =
    garment === 'beanie'
      ? { type: '2x2' as const, rows: 10 }
      : garment === 'sweater'
        ? { type: '1x1' as const, rows: 12 }
        : garment === 'mittens'
          ? { type: '1x1' as const, rows: 8 }
          : { type: '1x1' as const, rows: 0 };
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
