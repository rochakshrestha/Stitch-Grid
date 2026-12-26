import { ChartError } from './types.ts';
import { normalizeGauge } from './gauge.ts';
import type { GaugeSpec } from './types.ts';
import type { RibType } from './beanie.ts';

export type GarmentType = 'beanie' | 'sweater';
export type GarmentYarnStyle = 'merino' | 'chunky' | 'mohair';
export type GarmentPresetZone = 'custom' | 'center' | 'yoke' | 'hem' | 'band' | 'pocket';
export type SweaterConstruction = 'drop' | 'raglan' | 'set-in' | 'yoke';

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
  motifs: GarmentMotifItem[];
  selectedMotifId: string | null;
}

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

export function defaultGarmentLayout(opts?: {
  garment?: GarmentType;
  gauge?: GaugeSpec | null;
}): GarmentLayoutState {
  const garment: GarmentType = opts?.garment === 'sweater' ? 'sweater' : 'beanie';
  const gauge = opts?.gauge ? (normalizeGauge(opts.gauge) ?? DEFAULT_GARMENT_GAUGE) : DEFAULT_GARMENT_GAUGE;
  return {
    garment,
    baseYarnHex: '#f1e7d6',
    yarnStyle: 'merino',
    gauge: { ...gauge },
    targetSize: garment === 'beanie' ? { widthCm: 54, heightCm: 22 } : { widthCm: 52, heightCm: 62 },
    gridOverrides: { cols: null, rows: null },
    rib: { type: garment === 'beanie' ? '2x2' : '1x1', rows: garment === 'beanie' ? 10 : 12 },
    beanie: { crownWedges: 8, showCrownZone: true },
    sweater: { construction: 'drop', showSeamGuides: true, neckWidthRatio: 0.34, armholeDropRatio: 0.34 },
    floatThreshold: 5,
    wrapX: garment === 'beanie',
    borShiftCols: 0,
    motifs: [],
    selectedMotifId: null,
  };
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
  const garment: GarmentType = raw.garment === 'sweater' ? 'sweater' : 'beanie';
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
    wrapX: typeof raw.wrapX === 'boolean' ? raw.wrapX : garment === 'beanie',
    borShiftCols: clampInt(raw.borShiftCols, 0, -300, 300),
    motifs,
    selectedMotifId,
  };
}
