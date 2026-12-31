import {
  LIMITS,
  composeMotifPlacements,
  crownDecreaseSchedule,
  defaultGarmentLayout,
  gaugeMetrics,
  longestFloatInRow,
  motifHeightForWidth,
  nearestMultiple,
  planPanelGrid,
  ribStitchMultiple,
  resolveSleeveSize,
  resolveSweaterSeamMetrics,
  scaleMotifCells,
  type ChartRecord,
  type GarmentLayoutState,
  type GarmentMotifItem,
  type GarmentPresetZone,
  type GarmentStripeBand,
  type GarmentType,
  type MotifPlacementInput,
  type GarmentPartColors,
  type GarmentSleeveStyle,
  type PaletteColor,
  type SweaterConstruction,
  type SweaterEdgeFinish,
  type SweaterFrontStyle,
  type SweaterNeckline,
} from '@stitchgrid/core';

export const SWEATER_CONSTRUCTION_OPTIONS: Array<{
  id: SweaterConstruction;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: 'drop', label: 'Drop shoulder', shortLabel: 'Drop', description: 'Straight boxy sides & flat shoulder seam' },
  { id: 'raglan', label: 'Raglan sleeve', shortLabel: 'Raglan', description: 'Diagonal decrease lines from underarm to neck' },
  { id: 'set-in', label: 'Set-in sleeve', shortLabel: 'Set-in', description: 'Curved armhole scoop & sloped shoulder caps' },
  { id: 'yoke', label: 'Circular yoke', shortLabel: 'Yoke', description: 'Banded decrease rounds across upper chest' },
];

export interface GarmentSizePreset {
  id: string;
  label: string;
  widthCm: number;
  heightCm: number;
  note: string;
}

export const BEANIE_SIZE_PRESETS: GarmentSizePreset[] = [
  { id: 'toddler', label: 'Toddler', widthCm: 44, heightCm: 18, note: '1–3 yrs' },
  { id: 'child', label: 'Child', widthCm: 49, heightCm: 20, note: '4–10 yrs' },
  { id: 'adult-s', label: 'Adult S', widthCm: 52, heightCm: 21, note: 'Snug fit' },
  { id: 'adult-m', label: 'Adult M', widthCm: 54, heightCm: 22, note: 'Standard' },
  { id: 'adult-l', label: 'Adult L', widthCm: 58, heightCm: 24, note: 'Relaxed' },
];

export const SWEATER_SIZE_PRESETS: GarmentSizePreset[] = [
  { id: 'xs', label: 'XS', widthCm: 45, heightCm: 58, note: 'Front/back panel' },
  { id: 's', label: 'S', widthCm: 48, heightCm: 60, note: 'Front/back panel' },
  { id: 'm', label: 'M', widthCm: 52, heightCm: 62, note: 'Front/back panel' },
  { id: 'l', label: 'L', widthCm: 56, heightCm: 65, note: 'Front/back panel' },
  { id: 'xl', label: 'XL', widthCm: 60, heightCm: 67, note: 'Front/back panel' },
  { id: 'xxl', label: 'XXL', widthCm: 64, heightCm: 69, note: 'Front/back panel' },
];

export const SWEATER_FRONT_OPTIONS: Array<{
  id: SweaterFrontStyle;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: 'pullover', label: 'Pullover', shortLabel: 'Pullover', description: 'Closed front knitted in one piece' },
  { id: 'cardigan', label: 'Cardigan', shortLabel: 'Cardigan', description: 'Open button-front with placket and buttons' },
];

export const SWEATER_NECKLINE_OPTIONS: Array<{
  id: SweaterNeckline;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: 'crew', label: 'Crew neck', shortLabel: 'Crew', description: 'Classic rounded neckline' },
  { id: 'v-neck', label: 'V-neck', shortLabel: 'V-neck', description: 'Deeper V-shaped front neckline' },
];

export const SWEATER_EDGE_FINISH_OPTIONS: Array<{
  id: SweaterEdgeFinish;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  { id: 'ribbed', label: 'Ribbed', shortLabel: 'Ribbed', description: 'Ribbed band that draws in the edge' },
  { id: 'rolled', label: 'Rolled', shortLabel: 'Rolled', description: 'Stockinette edge that curls outward naturally' },
];

export const SLEEVE_STYLE_OPTIONS: Array<{
  id: GarmentSleeveStyle;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'sleeves',
    label: 'With sleeves',
    shortLabel: 'Sleeves',
    description: 'Adds separate sleeve panels, cuff ribbing, and sleeve size controls',
  },
  {
    id: 'sleeveless',
    label: 'Sleeveless',
    shortLabel: 'Sleeveless',
    description: 'Vest / tank body with finished armholes and no sleeve panels',
  },
];

export function isTailoredTopGarment(garment: string): boolean {
  return garment === 'sweater';
}

export function isSleevelessTop(layout: Pick<GarmentLayoutState, 'garment' | 'sleeveStyle'>): boolean {
  return isTailoredTopGarment(layout.garment) && layout.sleeveStyle === 'sleeveless';
}

export function hasTopSleeves(layout: Pick<GarmentLayoutState, 'garment' | 'sleeveStyle'>): boolean {
  return isTailoredTopGarment(layout.garment) && layout.sleeveStyle !== 'sleeveless';
}

/** Derived sleeve panel size for sweater/cardigan (flat sleeve piece, worked twice).
 *  The canvas is laid out horizontally like a real sleeve: length from cuff to armhole across
 *  the width axis, and sleeve width/circumference along the height axis. */
export function getSleeveTargetSize(layout: GarmentLayoutState): { widthCm: number; heightCm: number } {
  const { lengthCm, widthCm } = resolveSleeveSize(layout);
  return { widthCm: lengthCm, heightCm: widthCm };
}

/** Resolved flat sleeve dimensions + planned stitch/row counts for the Size panel readout. */
export function getSleevePanelInfo(layout: GarmentLayoutState): {
  lengthCm: number;
  widthCm: number;
  cols: number;
  rows: number;
  actualLengthCm: number;
  actualWidthCm: number;
} {
  const { lengthCm, widthCm } = resolveSleeveSize(layout);
  const metrics = gaugeMetrics(layout.gauge);
  try {
    const plan = planPanelGrid({ widthCm: lengthCm, heightCm: widthCm }, layout.gauge);
    return {
      lengthCm,
      widthCm,
      cols: plan.cols,
      rows: plan.rows,
      actualLengthCm: plan.actualWidthCm,
      actualWidthCm: plan.actualHeightCm,
    };
  } catch {
    const cols = Math.max(8, Math.min(200, Math.round(lengthCm * metrics.stitchesPerCm)));
    const rows = Math.max(8, Math.min(200, Math.round(widthCm * metrics.rowsPerCm)));
    return {
      lengthCm,
      widthCm,
      cols,
      rows,
      actualLengthCm: Math.round(cols * metrics.stitchWidthCm * 100) / 100,
      actualWidthCm: Math.round(rows * metrics.rowHeightCm * 100) / 100,
    };
  }
}

export interface SweaterSeamGuide {
  construction: SweaterConstruction;
  neckLeftCol: number;
  neckRightCol: number;
  neckDepthRows: number;
  armholeInsetCols: number;
  armholeBottomRow: number;
  /** Row index (exclusive) where circular yoke decrease shaping ends. */
  yokeBottomRow: number;
  /** Horizontal decrease-round marker row indexes inside the circular yoke. */
  yokeDecreaseRows: number[];
  /** Number of rows over which set-in shoulder caps slope downward. */
  shoulderSlopeRows: number;
  /** Max scoop inset columns for curved set-in armhole. */
  armholeCurveCols: number;
}

export type SweaterShapingZoneKind = 'neck' | 'armhole' | 'raglan' | 'shoulder' | 'yoke';

/** Left raglan diagonal X boundary (in column units, 0..cols) at a given row. */
export function raglanLeftColAtRow(row: number, sg: SweaterSeamGuide): number {
  const denom = Math.max(1, sg.armholeBottomRow);
  const t = Math.max(0, Math.min(1, row / denom));
  // Starts at neckLeftCol at row 0 and slopes out to armholeInsetCols at armholeBottomRow
  return sg.neckLeftCol * (1 - t) + sg.armholeInsetCols * t;
}

/** Right raglan diagonal X boundary (in column units, 0..cols) at a given row. */
export function raglanRightColAtRow(row: number, cols: number, sg: SweaterSeamGuide): number {
  const denom = Math.max(1, sg.armholeBottomRow);
  const t = Math.max(0, Math.min(1, row / denom));
  const rightUnderarm = cols - sg.armholeInsetCols;
  return (sg.neckRightCol + 1) * (1 - t) + rightUnderarm * t;
}

/** Curved set-in armhole left inset width (in columns) at a given row. */
export function setInArmholeInsetAtRow(row: number, sg: SweaterSeamGuide): number {
  const denom = Math.max(1, sg.armholeBottomRow);
  const t = Math.max(0, Math.min(1, row / denom));
  // Straight upper edge, scooping gently inward near the underarm base
  const curve = Math.pow(t, 2.2);
  return Math.max(1, sg.armholeInsetCols * (0.42 + 0.58 * curve));
}

/**
 * Shared hit-test for sweater shaping zones so visual guides and warnings stay 100% aligned.
 */
export function isCellInSweaterShapingZone(
  row: number,
  col: number,
  cols: number,
  sg: SweaterSeamGuide,
): SweaterShapingZoneKind | null {
  if (row < 0) return null;
  // Neckline cutout applies to all constructions
  if (row < sg.neckDepthRows && col >= sg.neckLeftCol && col <= sg.neckRightCol) {
    return 'neck';
  }
  if (sg.construction === 'raglan') {
    if (row < sg.armholeBottomRow) {
      const leftBound = raglanLeftColAtRow(row + 0.5, sg);
      const rightBound = raglanRightColAtRow(row + 0.5, cols, sg);
      if (col < leftBound || col >= rightBound) return 'raglan';
    }
    return null;
  }
  if (sg.construction === 'set-in') {
    if (row < sg.armholeBottomRow) {
      const inset = setInArmholeInsetAtRow(row + 0.5, sg);
      if (col < inset || col >= cols - inset) return 'armhole';
    }
    if (row < sg.shoulderSlopeRows) {
      const shoulderFrac = 1 - row / Math.max(1, sg.shoulderSlopeRows);
      const leftEnd = sg.neckLeftCol;
      const rightStart = sg.neckRightCol + 1;
      if (col < sg.armholeInsetCols + (leftEnd - sg.armholeInsetCols) * shoulderFrac * 0.4) return 'shoulder';
      if (col >= cols - sg.armholeInsetCols - (cols - sg.armholeInsetCols - rightStart) * shoulderFrac * 0.4) return 'shoulder';
    }
    return null;
  }
  if (sg.construction === 'yoke') {
    if (row < sg.yokeBottomRow) {
      // Flag decrease-round marker bands specifically so knitters see shaping placement
      if (sg.yokeDecreaseRows.includes(row)) return 'yoke';
    }
    return null;
  }
  // Drop shoulder: shallow straight side-armhole notch near shoulder seam
  const dropNotchRows = Math.max(2, Math.round(sg.armholeBottomRow * 0.35));
  if (row < dropNotchRows && (col < Math.max(2, Math.round(sg.armholeInsetCols * 0.65)) || col >= cols - Math.max(2, Math.round(sg.armholeInsetCols * 0.65)))) {
    return 'armhole';
  }
  return null;
}

export interface ResolvedGarmentGrid {
  cols: number;
  rows: number;
  plannedCols: number;
  plannedRows: number;
  targetWidthCm: number;
  targetHeightCm: number;
  actualWidthCm: number;
  actualHeightCm: number;
  deltaWidthCm: number;
  deltaHeightCm: number;
  stitchWidthCm: number;
  rowHeightCm: number;
  stitchesPerCm: number;
  rowsPerCm: number;
  /** Physical width / height of a single knitted stitch cell (e.g. ~0.77 for stockinette). */
  cellAspect: number;
  /** Beanie crown decrease rounds from the top (row 0 .. crownRounds - 1). */
  crownRounds: number;
  crownDecreaseRounds: number;
  /** Sweater seam/neckline/armhole safe guide metrics. */
  sweaterGuides: SweaterSeamGuide | null;
}

export type GarmentWarningKind =
  | 'clip'
  | 'seam'
  | 'rib'
  | 'float'
  | 'size-drift'
  | 'crown'
  | 'overlap'
  | 'palette';

export interface GarmentWarningFix {
  label: string;
  action:
    | { type: 'set-cols'; cols: number }
    | { type: 'set-grid'; cols: number; rows: number }
    | { type: 'scale-motif-to-fit'; motifId: string; widthStitches: number; heightRounds: number }
    | { type: 'clamp-motif'; motifId: string }
    | { type: 'move-below-crown'; motifId: string }
    | { type: 'center-motif'; motifId: string }
    | { type: 'clear-overrides' };
}

export interface MotifOverflowInfo {
  motifId: string;
  label: string;
  widthStitches: number;
  heightRounds: number;
  gridCols: number;
  usableRows: number;
  /** How many stitches wider the motif itself is than the full garment width. */
  excessCols: number;
  /** How many rows taller the motif itself is than the usable stockinette height. */
  excessRows: number;
  /** True if the motif dimensions exceed the garment grid capacity itself. */
  exceedsSize: boolean;
  /** Rendered overflow beyond each grid edge (in grid cells). */
  overflowLeft: number;
  overflowRight: number;
  overflowTop: number;
  overflowBottom: number;
}

export interface GarmentWarning {
  id: string;
  kind: GarmentWarningKind;
  severity: 'warn' | 'info';
  title: string;
  detail: string;
  motifId?: string;
  rows?: number[];
  cells?: Array<[number, number]>;
  fixes: GarmentWarningFix[];
}

export interface ComposedGarmentResult {
  grid: ResolvedGarmentGrid;
  /** Synthesized ChartRecord (palette + composed cells) ready for KnitwearStage & Save as New Chart. */
  doc: ChartRecord;
  /** Flattened grid where -1 means base yarn. */
  cells: number[][];
  /** Topmost motif id per stitch cell. */
  owner: Array<Array<string | null>>;
  /** Total overlapping stitch cells across visible motifs. */
  overlapCount: number;
  /** Longest float observed in any row. */
  maxFloat: number;
  /** Rows exceeding layout.floatThreshold (0-based row indexes). */
  floatRows: Array<{ row: number; length: number; colorName: string; hex: string }>;
  /** All soft non-blocking warnings. */
  warnings: GarmentWarning[];
  /** Number of painted stitches per motif that landed inside the grid. */
  paintedCounts: Record<string, number>;
  /** Number of painted stitches clipped outside the garment edges per motif. */
  clippedCounts: Record<string, number>;
  /** Per-motif dimension & edge overflow info (for non-blocking banner + translucent excess preview). */
  overflows: MotifOverflowInfo[];
  /** True if merged motif palette exceeded 64 colors (StitchGrid chart limit). */
  paletteOverflow: boolean;
}

/** Calculate expanded grid dimensions needed to fit a motif at 1:1 size above ribbing. */
export function computeExpandedGridForMotif(
  layout: GarmentLayoutState,
  grid: ResolvedGarmentGrid,
  motifW: number,
  motifH: number,
): {
  cols: number;
  rows: number;
  widthCm: number;
  heightCm: number;
  capped: boolean;
} {
  const neededRows = Math.max(8, motifH + Math.max(0, layout.rib.rows));
  const neededCols = Math.max(8, motifW);
  const cols = Math.min(200, Math.max(grid.cols, neededCols));
  const rows = Math.min(200, Math.max(grid.rows, neededRows));
  return {
    cols,
    rows,
    widthCm: round2(cols * grid.stitchWidthCm),
    heightCm: round2(rows * grid.rowHeightCm),
    capped: neededCols > 200 || neededRows > 200,
  };
}

/** Calculate aspect-preserving dimensions that fit a motif inside the available grid. */
export function computeScaledToFit(
  srcW: number,
  srcH: number,
  maxW: number,
  maxH: number,
  cellAspect: number,
): { widthStitches: number; heightRounds: number } {
  const safeMaxW = Math.max(2, Math.floor(maxW));
  const safeMaxH = Math.max(2, Math.floor(maxH));
  const srcAspect = Math.max(1, srcW) / Math.max(1, srcH);
  let w = Math.max(2, Math.min(srcW, safeMaxW));
  let h = Math.max(2, motifHeightForWidth(w, srcAspect, cellAspect));
  if (h > safeMaxH) {
    const ratio = safeMaxH / h;
    h = safeMaxH;
    w = Math.max(2, Math.min(safeMaxW, Math.round(w * ratio)));
  }
  return { widthStitches: w, heightRounds: h };
}

export function makeMotifId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function makeStripeId(): string {
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function resolveGarmentGrid(layout: GarmentLayoutState): ResolvedGarmentGrid {
  const metrics = gaugeMetrics(layout.gauge);
  let plan;
  try {
    plan = planPanelGrid(layout.targetSize, layout.gauge);
  } catch {
    const safeCols = Math.max(8, Math.min(200, Math.round(layout.targetSize.widthCm * metrics.stitchesPerCm)));
    const safeRows = Math.max(8, Math.min(200, Math.round(layout.targetSize.heightCm * metrics.rowsPerCm)));
    plan = {
      targetWidthCm: layout.targetSize.widthCm,
      targetHeightCm: layout.targetSize.heightCm,
      cols: safeCols,
      rows: safeRows,
      actualWidthCm: round2(safeCols * metrics.stitchWidthCm),
      actualHeightCm: round2(safeRows * metrics.rowHeightCm),
      stitchesPerCm: metrics.stitchesPerCm,
      rowsPerCm: metrics.rowsPerCm,
      stitchWidthCm: metrics.stitchWidthCm,
      rowHeightCm: metrics.rowHeightCm,
      cellAspect: metrics.stitchWidthCm / metrics.rowHeightCm,
    };
  }

  const cols = Math.max(8, Math.min(200, layout.gridOverrides.cols ?? plan.cols));
  const rows = Math.max(8, Math.min(200, layout.gridOverrides.rows ?? plan.rows));
  const actualWidthCm = round2(cols * metrics.stitchWidthCm);
  const actualHeightCm = round2(rows * metrics.rowHeightCm);

  const crown =
    layout.garment === 'beanie'
      ? crownDecreaseSchedule(cols, layout.beanie.crownWedges)
      : { decreaseRounds: 0, totalRounds: 0 };

  const isTop = isTailoredTopGarment(layout.garment);
  const sweaterGuides: SweaterSeamGuide | null = isTop
    ? resolveSweaterSeamMetrics(layout, cols, rows)
    : null;

  return {
    cols,
    rows,
    plannedCols: plan.cols,
    plannedRows: plan.rows,
    targetWidthCm: layout.targetSize.widthCm,
    targetHeightCm: layout.targetSize.heightCm,
    actualWidthCm,
    actualHeightCm,
    deltaWidthCm: round2(actualWidthCm - layout.targetSize.widthCm),
    deltaHeightCm: round2(actualHeightCm - layout.targetSize.heightCm),
    stitchWidthCm: metrics.stitchWidthCm,
    rowHeightCm: metrics.rowHeightCm,
    stitchesPerCm: metrics.stitchesPerCm,
    rowsPerCm: metrics.rowsPerCm,
    cellAspect: Math.max(0.45, Math.min(1.6, metrics.stitchWidthCm / metrics.rowHeightCm)),
    crownRounds: Math.min(rows, crown.totalRounds),
    crownDecreaseRounds: crown.decreaseRounds,
    sweaterGuides,
  };
}

function flipCells(cells: number[][], flipX: boolean, flipY: boolean): number[][] {
  if (!flipX && !flipY) return cells;
  const rows = flipY ? [...cells].reverse() : cells;
  return flipX ? rows.map((r) => [...r].reverse()) : rows;
}

/** Build the scaled single-repeat cell matrix for a motif item in source palette indexes. */
export function buildScaledMotifCells(motif: GarmentMotifItem, source: ChartRecord): number[][] {
  const scaled = scaleMotifCells(source.cells, motif.widthStitches, motif.heightRounds);
  return flipCells(scaled, motif.flipX, motif.flipY);
}

/** Create a starter GarmentLayoutState centered around the active chart at native 1:1 size (never silently shrinks). */
export function seedInitialGarmentLayout(sourceDoc: ChartRecord, garment: GarmentType = 'beanie'): GarmentLayoutState {
  const base = defaultGarmentLayout({ garment, gauge: sourceDoc.gauge ?? null });
  const grid = resolveGarmentGrid(base);
  const initialW = Math.max(1, sourceDoc.width);
  const initialH = Math.max(1, sourceDoc.height);
  const usableBottom = Math.max(1, grid.rows - base.rib.rows);
  const usableTop = garment === 'beanie' ? Math.min(Math.max(0, usableBottom - initialH), grid.crownRounds + 1) : 0;
  const centeredRow =
    initialH <= usableBottom
      ? Math.max(0, Math.round((Math.max(0, usableTop) + Math.max(0, usableBottom - initialH)) / 2))
      : Math.max(0, Math.round((usableBottom - initialH) / 2));
  const centeredCol = Math.round((grid.cols - initialW) / 2);

  const motif: GarmentMotifItem = {
    id: makeMotifId(),
    sourceChartId: sourceDoc.id,
    label: sourceDoc.title,
    visible: true,
    locked: false,
    col: centeredCol,
    row: centeredRow,
    widthStitches: initialW,
    heightRounds: initialH,
    lockAspect: true,
    repeatX: 1,
    gapCols: 2,
    presetZone: 'center',
    flipX: false,
    flipY: false,
    colorMap: {},
  };

  return {
    ...base,
    motifs: [motif],
    selectedMotifId: motif.id,
  };
}

/** Snap a motif into one of the quick preset zones (Center, Yoke, Hem, Band, Pocket). */
export function computePresetZone(
  motif: GarmentMotifItem,
  zone: GarmentPresetZone,
  layout: GarmentLayoutState,
  grid: ResolvedGarmentGrid,
): Partial<GarmentMotifItem> {
  const usableBottom = Math.max(motif.heightRounds, grid.rows - layout.rib.rows);
  const safeTop = layout.garment === 'beanie' ? Math.min(Math.max(0, usableBottom - motif.heightRounds), grid.crownRounds + 1) : 2;

  if (zone === 'center') {
    return {
      col: Math.round((grid.cols - motif.widthStitches) / 2),
      row: Math.max(0, Math.round((safeTop + usableBottom - motif.heightRounds) / 2)),
      repeatX: 1,
      presetZone: 'center',
    };
  }
  if (zone === 'hem') {
    const hemRow = Math.max(0, usableBottom - motif.heightRounds - 1);
    const repeatCount = Math.max(1, Math.floor(grid.cols / Math.max(1, motif.widthStitches + motif.gapCols)));
    return {
      col: 0,
      row: hemRow,
      repeatX: layout.garment === 'beanie' || layout.wrapX ? repeatCount : 1,
      presetZone: 'hem',
    };
  }
  if (zone === 'band') {
    const bandRow = Math.max(0, Math.round((safeTop + usableBottom - motif.heightRounds) / 2));
    const step = Math.max(1, motif.widthStitches + motif.gapCols);
    const repeatCount = Math.max(1, Math.min(24, Math.floor(grid.cols / step)));
    return {
      col: 0,
      row: bandRow,
      repeatX: repeatCount,
      presetZone: 'band',
    };
  }
  if (zone === 'yoke') {
    const yokeRow =
      layout.garment === 'beanie'
        ? Math.max(0, Math.min(usableBottom - motif.heightRounds, grid.crownRounds + 1))
        : Math.max(2, Math.round(grid.rows * 0.14));
    const step = Math.max(1, motif.widthStitches + motif.gapCols);
    const repeatCount = Math.max(1, Math.min(24, Math.floor(grid.cols / step)));
    return {
      col: 0,
      row: yokeRow,
      repeatX: repeatCount,
      presetZone: 'yoke',
    };
  }
  if (zone === 'pocket') {
    if (isTailoredTopGarment(layout.garment)) {
      return {
        col: Math.round(grid.cols * 0.66 - motif.widthStitches / 2),
        row: Math.round(grid.rows * 0.28 - motif.heightRounds / 2),
        repeatX: 1,
        presetZone: 'pocket',
      };
    }
    return {
      col: Math.round((grid.cols - motif.widthStitches) / 2),
      row: Math.max(0, usableBottom - motif.heightRounds - 2),
      repeatX: 1,
      presetZone: 'pocket',
    };
  }
  return { presetZone: 'custom' };
}

function clampMotifToBounds(motif: GarmentMotifItem, layout: GarmentLayoutState, grid: ResolvedGarmentGrid): { col: number; row: number } {
  const usableBottom = Math.max(1, grid.rows - layout.rib.rows);
  const minRow = layout.garment === 'beanie' ? Math.min(grid.crownRounds, Math.max(0, usableBottom - motif.heightRounds)) : 0;
  const maxRow = Math.max(minRow, usableBottom - motif.heightRounds);
  const maxCol = Math.max(0, grid.cols - motif.widthStitches);
  return {
    col: layout.wrapX ? motif.col : Math.max(0, Math.min(maxCol, motif.col)),
    row: Math.max(minRow, Math.min(maxRow, motif.row)),
  };
}

export function applyWarningFix(
  layout: GarmentLayoutState,
  grid: ResolvedGarmentGrid,
  fix: GarmentWarningFix,
): GarmentLayoutState {
  const a = fix.action;
  if (a.type === 'set-cols') {
    return {
      ...layout,
      gridOverrides: { ...layout.gridOverrides, cols: a.cols },
    };
  }
  if (a.type === 'set-grid') {
    return {
      ...layout,
      gridOverrides: { cols: a.cols, rows: a.rows },
    };
  }
  if (a.type === 'scale-motif-to-fit') {
    const usableBottom = Math.max(1, grid.rows - layout.rib.rows);
    return {
      ...layout,
      motifs: layout.motifs.map((m) =>
        m.id === a.motifId
          ? {
              ...m,
              widthStitches: a.widthStitches,
              heightRounds: a.heightRounds,
              col: Math.round((grid.cols - a.widthStitches) / 2),
              row: Math.max(0, Math.round((usableBottom - a.heightRounds) / 2)),
              presetZone: 'custom',
            }
          : m,
      ),
    };
  }
  if (a.type === 'clear-overrides') {
    return {
      ...layout,
      gridOverrides: { cols: null, rows: null },
    };
  }
  if (a.type === 'center-motif') {
    return {
      ...layout,
      motifs: layout.motifs.map((m) =>
        m.id === a.motifId
          ? { ...m, col: Math.round((grid.cols - m.widthStitches) / 2), presetZone: 'custom' }
          : m,
      ),
    };
  }
  if (a.type === 'move-below-crown') {
    const targetRow = Math.max(0, Math.min(grid.rows - 1, grid.crownRounds));
    return {
      ...layout,
      motifs: layout.motifs.map((m) => (m.id === a.motifId ? { ...m, row: targetRow, presetZone: 'custom' } : m)),
    };
  }
  if (a.type === 'clamp-motif') {
    return {
      ...layout,
      motifs: layout.motifs.map((m) => {
        if (m.id !== a.motifId) return m;
        const clamped = clampMotifToBounds(m, layout, grid);
        return { ...m, ...clamped, presetZone: 'custom' };
      }),
    };
  }
  return layout;
}

const SYMBOLS = '●▲■◆★♦♣♠♥○△□◇☆+×=/\\*#%&@ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function uniqueSymbol(preferred: string, used: Set<string>): string {
  if (preferred && !used.has(preferred)) {
    used.add(preferred);
    return preferred;
  }
  for (const ch of SYMBOLS) {
    if (!used.has(ch)) {
      used.add(ch);
      return ch;
    }
  }
  return '?';
}

function uniqueId(preferred: string, used: Set<string>): string {
  const clean = (preferred || 'color').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'color';
  if (!used.has(clean)) {
    used.add(clean);
    return clean;
  }
  let i = 2;
  while (used.has(`${clean}-${i}`)) i++;
  const next = `${clean}-${i}`;
  used.add(next);
  return next;
}

/** Compose all visible motifs onto the garment stitch grid and run all non-blocking checks. */
export function composeGarmentStudio(
  layout: GarmentLayoutState,
  primaryDoc: ChartRecord,
  sourcesById: Record<string, ChartRecord>,
): ComposedGarmentResult {
  const grid = resolveGarmentGrid(layout);
  const { cols, rows } = grid;

  // Build merged palette (index 0 is base yarn for clean Save-as-New-Chart & float checks)
  const usedIds = new Set<string>();
  const usedSymbols = new Set<string>();
  const hexToIdx = new Map<string, number>();
  const mergedPalette: PaletteColor[] = [];
  let paletteOverflow = false;

  const baseHex = layout.baseYarnHex.toLowerCase();
  const baseColor: PaletteColor = {
    id: uniqueId('base-yarn', usedIds),
    name: 'Base yarn',
    hex: baseHex,
    symbol: uniqueSymbol('·', usedSymbols),
  };
  mergedPalette.push(baseColor);
  hexToIdx.set(baseHex, 0);

  const ensureColor = (color: PaletteColor): number => {
    const h = color.hex.toLowerCase();
    const existing = hexToIdx.get(h);
    if (existing !== undefined) return existing;
    if (mergedPalette.length >= LIMITS.maxPalette) {
      paletteOverflow = true;
      // Map to closest existing palette color so preview still works seamlessly
      let best = 0;
      let bestDist = Infinity;
      const r0 = parseInt(h.slice(1, 3), 16);
      const g0 = parseInt(h.slice(3, 5), 16);
      const b0 = parseInt(h.slice(5, 7), 16);
      for (let i = 0; i < mergedPalette.length; i++) {
        const ch = mergedPalette[i]!.hex;
        const dr = r0 - parseInt(ch.slice(1, 3), 16);
        const dg = g0 - parseInt(ch.slice(3, 5), 16);
        const db = b0 - parseInt(ch.slice(5, 7), 16);
        const d = dr * dr + dg * dg + db * db;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      return best;
    }
    const idx = mergedPalette.length;
    mergedPalette.push({
      id: uniqueId(color.id || color.name, usedIds),
      name: color.name,
      hex: h,
      symbol: uniqueSymbol(color.symbol, usedSymbols),
      ...(color.stitch ? { stitch: color.stitch } : {}),
    });
    hexToIdx.set(h, idx);
    return idx;
  };

  // Prepare placements in source-expanded order
  const placements: MotifPlacementInput[] = [];
  const clippedCounts: Record<string, number> = {};
  const seamCrossings: Array<{
    motifId: string;
    label: string;
    count: number;
    cells: Array<[number, number]>;
    zones: Set<SweaterShapingZoneKind>;
  }> = [];
  const crownOverlaps: Array<{ motifId: string; label: string; count: number; cells: Array<[number, number]> }> = [];
  const borWraps: Array<{ motifId: string; label: string }> = [];

  const ribStartRow = Math.max(0, rows - layout.rib.rows);
  const usableRows = Math.max(1, rows - layout.rib.rows);
  const overflows: MotifOverflowInfo[] = [];

  for (const motif of layout.motifs) {
    if (!motif.visible) continue;
    const source = sourcesById[motif.sourceChartId] ?? (motif.sourceChartId === primaryDoc.id ? primaryDoc : null);
    if (!source) continue;

    const colorMap = motif.colorMap ?? {};
    const remap = source.palette.map((c) => {
      const srcHex = c.hex.toLowerCase();
      const mapped = colorMap[srcHex];
      if (mapped === 'transparent') return -1;
      if (mapped && /^#[0-9a-f]{6}$/.test(mapped)) {
        return ensureColor({
          id: `${c.id || 'c'}-${mapped.slice(1)}`,
          name: mapped.toUpperCase(),
          hex: mapped,
          symbol: c.symbol,
          ...(c.stitch ? { stitch: c.stitch } : {}),
        });
      }
      return ensureColor(c);
    });
    const rawScaled = buildScaledMotifCells(motif, source);
    const remapped = rawScaled.map((r) => r.map((v) => (v >= 0 && v < remap.length ? remap[v]! : -1)));

    let clipped = 0;
    let crossesBor = false;
    const seamCells: Array<[number, number]> = [];
    const seamZones = new Set<SweaterShapingZoneKind>();
    const crownCells: Array<[number, number]> = [];
    const step = motif.widthStitches + motif.gapCols;

    for (let rep = 0; rep < Math.max(1, motif.repeatX); rep++) {
      const startCol = motif.col + rep * step;
      if (layout.wrapX) {
        const normStart = ((Math.round(startCol) % cols) + cols) % cols;
        if (normStart > 0 && normStart + motif.widthStitches > cols) {
          crossesBor = true;
        }
      }
      placements.push({
        id: motif.id,
        col: startCol,
        row: motif.row,
        cells: remapped,
      });

      for (let mr = 0; mr < remapped.length; mr++) {
        const targetR = Math.round(motif.row) + mr;
        const mRow = remapped[mr]!;
        for (let mc = 0; mc < mRow.length; mc++) {
          if ((mRow[mc] ?? -1) < 0) continue;
          const rawC = Math.round(startCol) + mc;

          // Edge clipping check
          const outTop = targetR < 0;
          const outBottom = targetR >= rows;
          const outRib = layout.rib.rows > 0 && targetR >= ribStartRow && targetR < rows;
          const outSide = !layout.wrapX && (rawC < 0 || rawC >= cols);
          if (outTop || outBottom || outSide || outRib) {
            clipped++;
          }

          if (targetR >= 0 && targetR < rows) {
            const cIn = layout.wrapX ? ((rawC % cols) + cols) % cols : rawC;
            if (cIn >= 0 && cIn < cols) {
              // Beanie crown decrease overlap check
              if (layout.garment === 'beanie' && grid.crownRounds > 0 && targetR < grid.crownRounds) {
                crownCells.push([targetR, cIn]);
              }
              // Sweater neckline / armhole / raglan / set-in / yoke shaping overlap check
              if (layout.garment === 'sweater' && grid.sweaterGuides) {
                const zone = isCellInSweaterShapingZone(targetR, cIn, cols, grid.sweaterGuides);
                if (zone) {
                  seamCells.push([targetR, cIn]);
                  seamZones.add(zone);
                }
              }
            }
          }
        }
      }
    }

    clippedCounts[motif.id] = clipped;
    const excessCols = Math.max(0, motif.widthStitches - cols);
    const excessRows = Math.max(0, motif.heightRounds - usableRows);
    const overflowTop = Math.max(0, -Math.round(motif.row));
    const overflowBottom = Math.max(0, Math.round(motif.row) + motif.heightRounds - rows);
    const overflowLeft = layout.wrapX ? 0 : Math.max(0, -Math.round(motif.col));
    const overflowRight = layout.wrapX
      ? excessCols
      : Math.max(0, Math.round(motif.col) + motif.widthStitches - cols);
    if (excessCols > 0 || excessRows > 0 || overflowTop > 0 || overflowBottom > 0 || overflowLeft > 0 || overflowRight > 0) {
      overflows.push({
        motifId: motif.id,
        label: motif.label,
        widthStitches: motif.widthStitches,
        heightRounds: motif.heightRounds,
        gridCols: cols,
        usableRows,
        excessCols,
        excessRows,
        exceedsSize: excessCols > 0 || excessRows > 0,
        overflowLeft,
        overflowRight,
        overflowTop,
        overflowBottom,
      });
    }
    if (crossesBor) {
      borWraps.push({ motifId: motif.id, label: motif.label });
    }
    if (seamCells.length > 0) {
      seamCrossings.push({ motifId: motif.id, label: motif.label, count: seamCells.length, cells: seamCells.slice(0, 80), zones: seamZones });
    }
    if (crownCells.length > 0) {
      crownOverlaps.push({ motifId: motif.id, label: motif.label, count: crownCells.length, cells: crownCells.slice(0, 60) });
    }
  }

  // Fill base grid with index 0 (base yarn), then paint background stripes/row fills underneath motifs
  const baseCells: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
  for (const stripe of layout.stripes ?? []) {
    const rStart = Math.max(0, Math.min(rows - 1, Math.round(Math.min(stripe.startRow, stripe.endRow))));
    const rEnd = Math.max(0, Math.min(rows - 1, Math.round(Math.max(stripe.startRow, stripe.endRow))));
    const hex = stripe.hex.toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(hex)) continue;
    const stripeIdx = ensureColor({
      id: `stripe-${hex.slice(1)}`,
      name: stripe.label?.trim() || `Stripe ${hex.toUpperCase()}`,
      hex,
      symbol: '',
    });
    for (let r = rStart; r <= rEnd; r++) {
      baseCells[r]!.fill(stripeIdx);
    }
  }
  const comp = composeMotifPlacements(baseCells, placements, { wrapX: layout.wrapX });

  // Build warnings list (always non-blocking!)
  const warnings: GarmentWarning[] = [];

  // 1. Ribbing stitch multiple warning
  const ribMultiple = ribStitchMultiple(layout.rib.type);
  if (cols % ribMultiple !== 0) {
    const low = Math.max(ribMultiple, Math.floor(cols / ribMultiple) * ribMultiple);
    const high = Math.ceil(cols / ribMultiple) * ribMultiple;
    const ribLabel = layout.rib.type.replace('x', '×');
    warnings.push({
      id: 'rib-multiple',
      kind: 'rib',
      severity: 'warn',
      title: `Cast-on is ${cols} st (off from ${ribLabel} rib)`,
      detail: `${ribLabel} ribbing works cleanly in multiples of ${ribMultiple}. Off by ${cols % ribMultiple} stitch${cols % ribMultiple === 1 ? '' : 'es'} — fine if you adjust during the transition round.`,
      fixes: [
        ...(low !== cols ? [{ label: `Use ${low} st`, action: { type: 'set-cols' as const, cols: low } }] : []),
        ...(high !== cols ? [{ label: `Use ${high} st`, action: { type: 'set-cols' as const, cols: high } }] : []),
      ],
    });
  }

  // 2. Finished size drift warning (> 0.5 cm off target or manual grid override out of sync with gauge)
  const wDrift = Math.abs(grid.deltaWidthCm);
  const hDrift = Math.abs(grid.deltaHeightCm);
  const hasManualGridOverride = layout.gridOverrides.cols !== null || layout.gridOverrides.rows !== null;
  const gridOutOfSync = hasManualGridOverride && (grid.cols !== grid.plannedCols || grid.rows !== grid.plannedRows);
  if (wDrift > 0.5 || hDrift > 0.5 || gridOutOfSync) {
    const signW = grid.deltaWidthCm > 0 ? '+' : '';
    const signH = grid.deltaHeightCm > 0 ? '+' : '';
    warnings.push({
      id: 'size-drift',
      kind: 'size-drift',
      severity: wDrift > 2 || hDrift > 2 || gridOutOfSync ? 'warn' : 'info',
      title: gridOutOfSync
        ? `Grid is out of sync with gauge (${grid.cols}×${grid.rows} vs ${grid.plannedCols}×${grid.plannedRows} st)`
        : `Finished size is ${grid.actualWidthCm} × ${grid.actualHeightCm} cm`,
      detail: gridOutOfSync
        ? `Manual stitch/row counts are locked, so changing gauge updates finished cm (${grid.actualWidthCm}×${grid.actualHeightCm} cm vs ${grid.targetWidthCm}×${grid.targetHeightCm} cm target).`
        : `Target is ${grid.targetWidthCm} × ${grid.targetHeightCm} cm (${signW}${grid.deltaWidthCm} cm W, ${signH}${grid.deltaHeightCm} cm H). Usually fine with gentle blocking.`,
      fixes: hasManualGridOverride
        ? [{ label: 'Sync to gauge', action: { type: 'clear-overrides' } }]
        : [],
    });
  }

  // 3. Edge / rib clipping warnings (offer explicit Expand Grid & Scale to Fit when motif exceeds garment size)
  for (const motif of layout.motifs) {
    if (!motif.visible) continue;
    const clipped = clippedCounts[motif.id] ?? 0;
    const ov = overflows.find((o) => o.motifId === motif.id);
    if (clipped > 0 || ov?.exceedsSize) {
      const fixes: GarmentWarningFix[] = [];
      if (ov?.exceedsSize) {
        const exp = computeExpandedGridForMotif(layout, grid, motif.widthStitches, motif.heightRounds);
        fixes.push({
          label: `Expand grid (${exp.cols}×${exp.rows})`,
          action: { type: 'set-grid', cols: exp.cols, rows: exp.rows },
        });
        const fit = computeScaledToFit(motif.widthStitches, motif.heightRounds, cols, usableRows, grid.cellAspect);
        fixes.push({
          label: `Scale motif (${fit.widthStitches}×${fit.heightRounds})`,
          action: { type: 'scale-motif-to-fit', motifId: motif.id, ...fit },
        });
      } else {
        fixes.push({ label: 'Fit inside', action: { type: 'clamp-motif', motifId: motif.id } });
      }
      const title = ov?.exceedsSize
        ? `“${motif.label}” is larger than this garment (${motif.widthStitches}×${motif.heightRounds} vs ${cols}×${usableRows})`
        : `“${motif.label}” clips ${clipped} stitch${clipped === 1 ? '' : 'es'}`;
      const detail = ov?.exceedsSize
        ? 'Motif is kept at full size with excess stitches shown transparently outside the boundary.'
        : `Part of this motif extends past the ${layout.wrapX ? 'top, bottom, or ribbed brim' : 'garment panel edge or ribbed hem'}.`;
      warnings.push({
        id: `clip-${motif.id}`,
        kind: 'clip',
        severity: 'warn',
        title,
        detail,
        motifId: motif.id,
        fixes,
      });
    }
  }

  // 4. Sweater construction-specific shaping zone crossings
  for (const sc of seamCrossings) {
    const zones = sc.zones;
    let title = `“${sc.label}” enters shaping zone (${sc.count} st)`;
    let detail = 'Stitches cross the shaping guide zone — double-check if shaping will trim part of the motif.';
    if (zones.has('raglan')) {
      title = `“${sc.label}” crosses raglan sleeve line (${sc.count} st)`;
      detail = 'Part of this motif runs outside the diagonal raglan decreases into the sleeve cap.';
    } else if (zones.has('yoke')) {
      title = `“${sc.label}” sits in yoke decrease band (${sc.count} st)`;
      detail = 'Colorwork spanning circular yoke decrease rounds can distort unless spaced between decrease rounds.';
    } else if (zones.has('armhole') && layout.sweater.construction === 'set-in') {
      title = `“${sc.label}” crosses set-in armhole curve (${sc.count} st)`;
      detail = 'Stitches extend past the curved set-in armhole shaping.';
    } else if (zones.has('shoulder')) {
      title = `“${sc.label}” reaches shoulder slope (${sc.count} st)`;
      detail = 'Motif touches the sloped shoulder seam shaping.';
    } else if (zones.has('neck')) {
      title = `“${sc.label}” enters neckline cutout (${sc.count} st)`;
      detail = 'Stitches sit inside the neckline bind-off zone.';
    }
    warnings.push({
      id: `seam-${sc.motifId}`,
      kind: 'seam',
      severity: zones.has('raglan') || zones.has('neck') ? 'warn' : 'info',
      title,
      detail,
      motifId: sc.motifId,
      cells: sc.cells,
      fixes: [{ label: 'Center motif', action: { type: 'center-motif', motifId: sc.motifId } }],
    });
  }

  // 4b. Beginning-of-Round (BOR) seam wrap notice (non-blocking orientation hint)
  for (const bw of borWraps) {
    warnings.push({
      id: `bor-${bw.motifId}`,
      kind: 'seam',
      severity: 'info',
      title: `“${bw.label}” wraps across BOR seam`,
      detail: 'This motif splits between the last column and column 1 (back seam / jog line). Use Shift BOR to inspect the seam in the center.',
      motifId: bw.motifId,
      fixes: [{ label: 'Center motif', action: { type: 'center-motif', motifId: bw.motifId } }],
    });
  }

  // 5. Beanie crown decrease overlap warnings
  for (const co of crownOverlaps) {
    warnings.push({
      id: `crown-${co.motifId}`,
      kind: 'crown',
      severity: 'warn',
      title: `“${co.label}” overlaps crown decreases (${co.count} st)`,
      detail: `Top ${grid.crownRounds} rounds taper toward the crown apex across ${layout.beanie.crownWedges} wedges.`,
      motifId: co.motifId,
      cells: co.cells,
      fixes: [{ label: 'Shift below crown', action: { type: 'move-below-crown', motifId: co.motifId } }],
    });
  }

  // 6. Motif overlap warning
  const overlapCount = comp.overlaps.reduce((sum, o) => sum + o.count, 0);
  if (comp.overlaps.length > 0) {
    warnings.push({
      id: 'motif-overlap',
      kind: 'overlap',
      severity: 'info',
      title: `${overlapCount} overlapping stitch${overlapCount === 1 ? '' : 'es'} between motifs`,
      detail: 'Topmost motif in the stack wins where motifs overlap. Reorder motifs to swap which sits in front.',
      fixes: [],
    });
  }

  // 7. Long stranded colorwork floats
  const floatRows: Array<{ row: number; length: number; colorName: string; hex: string }> = [];
  let maxFloat = 0;
  for (let r = 0; r < rows; r++) {
    const rowArr = comp.cells[r]!;
    const present = new Set<number>();
    for (const v of rowArr) if (v >= 0) present.add(v);
    if (present.size < 2) continue;
    let worstLen = 0;
    let worstColor = 0;
    for (const colorIdx of present) {
      const f = layout.wrapX
        ? longestFloatInRow(rowArr, colorIdx)
        : (() => {
            // Flat panel float: longest interior gap between first and last stitch of this color
            const first = rowArr.indexOf(colorIdx);
            const last = rowArr.lastIndexOf(colorIdx);
            if (first < 0 || last <= first) return 0;
            let best = 0;
            let run = 0;
            for (let c = first + 1; c < last; c++) {
              if (rowArr[c] === colorIdx) {
                best = Math.max(best, run);
                run = 0;
              } else {
                run++;
              }
            }
            return Math.max(best, run);
          })();
      if (f > worstLen) {
        worstLen = f;
        worstColor = colorIdx;
      }
    }
    if (worstLen > maxFloat) maxFloat = worstLen;
    if (worstLen > layout.floatThreshold) {
      const pc = mergedPalette[worstColor] ?? baseColor;
      floatRows.push({ row: r, length: worstLen, colorName: pc.name, hex: pc.hex });
    }
  }
  if (floatRows.length > 0) {
    const worst = [...floatRows].sort((a, b) => b.length - a.length)[0]!;
    const rowLabels = floatRows
      .slice(0, 5)
      .map((fr) => rows - fr.row)
      .join(', ');
    warnings.push({
      id: 'long-floats',
      kind: 'float',
      severity: 'warn',
      title: `${floatRows.length} row${floatRows.length === 1 ? '' : 's'} with floats > ${layout.floatThreshold} st (max ${worst.length})`,
      detail: `Catch floats every few stitches on rows ${rowLabels}${floatRows.length > 5 ? '…' : ''} to keep the fabric from snagging.`,
      rows: floatRows.map((fr) => fr.row),
      fixes: [],
    });
  }

  // 8. Palette overflow warning (> 64 colors)
  if (paletteOverflow) {
    warnings.push({
      id: 'palette-overflow',
      kind: 'palette',
      severity: 'warn',
      title: 'Combined palette exceeds 64 colors',
      detail: 'Extra colors are matched to the nearest existing yarn color so you can still save as a chart.',
      fixes: [],
    });
  }

  const now = new Date().toISOString();
  const doc: ChartRecord = {
    id: `garment-preview-${primaryDoc.id}`,
    title: `${primaryDoc.title} (${layout.garment})`,
    craft: 'knitting',
    width: cols,
    height: rows,
    palette: mergedPalette,
    cells: comp.cells,
    version: primaryDoc.version,
    gauge: layout.gauge,
    pattern: {
      mode: layout.garment === 'beanie' || layout.garment === 'mittens' ? 'round' : 'flat',
      start: 'right',
      rowWord: layout.garment === 'beanie' || layout.garment === 'mittens' ? 'Rnd' : 'Row',
    },
    createdAt: now,
    updatedAt: now,
  };

  return {
    grid,
    doc,
    cells: comp.cells,
    owner: comp.owner,
    overlapCount,
    maxFloat,
    floatRows,
    warnings,
    paintedCounts: comp.paintedCounts,
    clippedCounts,
    overflows,
    paletteOverflow,
  };
}

/** Collect all unique lowercase yarn hex colors currently used across base yarn, stripes, and motifs. */
export function collectGarmentColors(
  layout: GarmentLayoutState,
  primaryDoc: ChartRecord,
  sourcesById: Record<string, ChartRecord>,
): string[] {
  const seen = new Set<string>();
  const add = (hex: string | undefined) => {
    if (!hex) return;
    const h = hex.toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(h)) seen.add(h);
  };
  add(layout.baseYarnHex);
  if (layout.partColors) {
    add(layout.partColors.hem ?? undefined);
    add(layout.partColors.cuff ?? undefined);
    add(layout.partColors.neck ?? undefined);
  }
  for (const s of layout.stripes ?? []) {
    add(s.hex);
  }
  for (const m of layout.motifs) {
    const src = sourcesById[m.sourceChartId] ?? (m.sourceChartId === primaryDoc.id ? primaryDoc : null);
    if (!src) continue;
    const cmap = m.colorMap ?? {};
    for (const c of src.palette) {
      const srcHex = c.hex.toLowerCase();
      const mapped = cmap[srcHex];
      if (mapped === 'transparent') continue;
      add(mapped ?? srcHex);
    }
  }
  return Array.from(seen);
}

/**
 * Swap a color across the entire garment in one undoable state change:
 * baseYarnHex, every stripe band, and every motif's non-destructive colorMap.
 */
export function swapGarmentColor(
  layout: GarmentLayoutState,
  primaryDoc: ChartRecord,
  sourcesById: Record<string, ChartRecord>,
  fromHex: string,
  toHex: string,
): GarmentLayoutState {
  const from = fromHex.toLowerCase();
  const to = toHex.toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(from) || !/^#[0-9a-f]{6}$/.test(to) || from === to) return layout;

  const nextBaseYarnHex = layout.baseYarnHex.toLowerCase() === from ? to : layout.baseYarnHex;
  const nextStripes: GarmentStripeBand[] = (layout.stripes ?? []).map((s) =>
    s.hex.toLowerCase() === from ? { ...s, hex: to } : s,
  );
  const nextMotifs = layout.motifs.map((m) => {
    const src = sourcesById[m.sourceChartId] ?? (m.sourceChartId === primaryDoc.id ? primaryDoc : null);
    const prevMap = m.colorMap ?? {};
    let changed = false;
    const nextMap: Record<string, string> = { ...prevMap };

    // Remap any existing colorMap target that points to `from`
    for (const [k, v] of Object.entries(prevMap)) {
      if (v.toLowerCase() === from) {
        if (k.toLowerCase() === to) {
          delete nextMap[k];
        } else {
          nextMap[k] = to;
        }
        changed = true;
      }
    }

    // If a source palette color equals `from` and isn't already mapped elsewhere (or transparent), map it to `to`
    if (src) {
      for (const c of src.palette) {
        const srcHex = c.hex.toLowerCase();
        if (srcHex === from && !(srcHex in prevMap)) {
          nextMap[srcHex] = to;
          changed = true;
        }
      }
    }

    return changed ? { ...m, colorMap: nextMap } : m;
  });

  const prevPartColors: GarmentPartColors = layout.partColors ?? { hem: null, cuff: null, neck: null };
  const remapPart = (hex: string | null): string | null =>
    hex && hex.toLowerCase() === from ? to : hex;
  const nextPartColors: GarmentPartColors = {
    hem: remapPart(prevPartColors.hem),
    cuff: remapPart(prevPartColors.cuff),
    neck: remapPart(prevPartColors.neck),
  };

  return {
    ...layout,
    baseYarnHex: nextBaseYarnHex,
    partColors: nextPartColors,
    stripes: nextStripes,
    motifs: nextMotifs,
  };
}

export { nearestMultiple, ribStitchMultiple };
