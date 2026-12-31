import {
  composeMotifPlacements,
  crownDecreaseSchedule,
  longestFloatInRow,
  motifHeightForWidth,
  nearestMultiple,
  ribStitchMultiple,
  scaleMotifCells,
  type MotifPlacementInput,
} from './beanie.ts';
import { planPanelGrid } from './fit.ts';
import {
  DEFAULT_GARMENT_GAUGE,
  defaultGarmentLayout,
  garmentDisplayName,
  isCardiganLayout,
  normalizeGarmentLayout,
  resolveCardiganButtons,
  resolveGarmentMeasurements,
  resolveSleeveSize,
  resolveSweaterSeamMetrics,
  type CardiganButtonSettings,
  type GarmentLayoutState,
  type GarmentMeasurements,
  type GarmentMotifItem,
  type GarmentPresetZone,
  type GarmentSleeveStyle,
  type GarmentType,
  type GarmentTypeInput,
  type SweaterConstruction,
  type SweaterEdgeFinish,
  type SweaterFrontStyle,
  type SweaterNeckline,
  type SweaterOptions,
} from './garment.ts';
import { gaugeMetrics, normalizeGauge } from './gauge.ts';
import { escapeMarkdown } from './markdown.ts';
import type { RibType } from './beanie.ts';
import { LIMITS, type ChartDoc, type GaugeSpec, type PaletteColor } from './types.ts';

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

export const MITTEN_SIZE_PRESETS: GarmentSizePreset[] = [
  { id: 'child', label: 'Child', widthCm: 16, heightCm: 16, note: '4–10 yrs' },
  { id: 'adult-s', label: 'Adult S', widthCm: 19, heightCm: 19, note: 'Narrow hand' },
  { id: 'adult-m', label: 'Adult M', widthCm: 21, heightCm: 21, note: 'Standard' },
  { id: 'adult-l', label: 'Adult L', widthCm: 23, heightCm: 23, note: 'Large hand' },
];

export const GARMENT_SIZE_PRESETS: Record<GarmentType, GarmentSizePreset[]> = {
  beanie: BEANIE_SIZE_PRESETS,
  sweater: SWEATER_SIZE_PRESETS,
  mittens: MITTEN_SIZE_PRESETS,
  free: [
    { id: 'small', label: 'Small', widthCm: 25, heightCm: 25, note: 'Square swatch/panel' },
    { id: 'medium', label: 'Medium', widthCm: 40, heightCm: 40, note: 'Standard panel' },
    { id: 'large', label: 'Large', widthCm: 60, heightCm: 60, note: 'Throw/large panel' },
  ],
};

export interface SweaterSeamGuide {
  construction: SweaterConstruction;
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

export type SweaterShapingZoneKind = 'neck' | 'armhole' | 'raglan' | 'shoulder' | 'yoke';

export function raglanLeftColAtRowCore(row: number, sg: SweaterSeamGuide): number {
  const denom = Math.max(1, sg.armholeBottomRow);
  const t = Math.max(0, Math.min(1, row / denom));
  return sg.neckLeftCol * (1 - t) + sg.armholeInsetCols * t;
}

export function raglanRightColAtRowCore(row: number, cols: number, sg: SweaterSeamGuide): number {
  const denom = Math.max(1, sg.armholeBottomRow);
  const t = Math.max(0, Math.min(1, row / denom));
  const rightUnderarm = cols - sg.armholeInsetCols;
  return (sg.neckRightCol + 1) * (1 - t) + rightUnderarm * t;
}

export function setInArmholeInsetAtRowCore(row: number, sg: SweaterSeamGuide): number {
  const denom = Math.max(1, sg.armholeBottomRow);
  const t = Math.max(0, Math.min(1, row / denom));
  const curve = Math.pow(t, 2.2);
  return Math.max(1, sg.armholeInsetCols * (0.42 + 0.58 * curve));
}

export function isCellInSweaterShapingZoneCore(
  row: number,
  col: number,
  cols: number,
  sg: SweaterSeamGuide,
): SweaterShapingZoneKind | null {
  if (row < 0) return null;
  if (row < sg.neckDepthRows && col >= sg.neckLeftCol && col <= sg.neckRightCol) {
    return 'neck';
  }
  if (sg.construction === 'raglan') {
    if (row < sg.armholeBottomRow) {
      const leftBound = raglanLeftColAtRowCore(row + 0.5, sg);
      const rightBound = raglanRightColAtRowCore(row + 0.5, cols, sg);
      if (col < leftBound || col >= rightBound) return 'raglan';
    }
    return null;
  }
  if (sg.construction === 'set-in') {
    if (row < sg.armholeBottomRow) {
      const inset = setInArmholeInsetAtRowCore(row + 0.5, sg);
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
    if (row < sg.yokeBottomRow && sg.yokeDecreaseRows.includes(row)) {
      return 'yoke';
    }
    return null;
  }
  const dropNotchRows = Math.max(2, Math.round(sg.armholeBottomRow * 0.35));
  if (
    row < dropNotchRows &&
    (col < Math.max(2, Math.round(sg.armholeInsetCols * 0.65)) || col >= cols - Math.max(2, Math.round(sg.armholeInsetCols * 0.65)))
  ) {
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
  cellAspect: number;
  ribStartRow: number;
  usableRows: number;
  crownRounds: number;
  crownDecreaseRounds: number;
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
  | 'palette'
  | 'missing-source';

export interface GarmentWarning {
  id: string;
  kind: GarmentWarningKind;
  severity: 'warn' | 'info';
  title: string;
  detail: string;
  motifId?: string;
  rows?: number[];
  hint?: string;
}

export interface GarmentSourceChart {
  id: string;
  title: string;
  width: number;
  height: number;
  palette: PaletteColor[];
  cells: number[][];
}

export interface GarmentFloatRow {
  /** 0-based row index from top. */
  row: number;
  /** 1-based working row number from bottom. */
  workingRow: number;
  length: number;
  colorName: string;
  hex: string;
}

export interface ComposedGarmentCore {
  title: string;
  grid: ResolvedGarmentGrid;
  doc: ChartDoc;
  cells: number[][];
  owner: Array<Array<string | null>>;
  overlapCount: number;
  maxFloat: number;
  floatRows: GarmentFloatRow[];
  warnings: GarmentWarning[];
  paintedCounts: Record<string, number>;
  clippedCounts: Record<string, number>;
  missingSourceIds: string[];
  paletteOverflow: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function resolveGarmentGridCore(layout: GarmentLayoutState): ResolvedGarmentGrid {
  const metrics = gaugeMetrics(layout.gauge);
  let plan;
  try {
    plan = planPanelGrid(layout.targetSize, layout.gauge);
  } catch {
    const safeCols = Math.max(8, Math.min(LIMITS.maxSide, Math.round(layout.targetSize.widthCm * metrics.stitchesPerCm)));
    const safeRows = Math.max(8, Math.min(LIMITS.maxSide, Math.round(layout.targetSize.heightCm * metrics.rowsPerCm)));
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

  const cols = Math.max(8, Math.min(LIMITS.maxSide, layout.gridOverrides.cols ?? plan.cols));
  const rows = Math.max(8, Math.min(LIMITS.maxSide, layout.gridOverrides.rows ?? plan.rows));
  const actualWidthCm = round2(cols * metrics.stitchWidthCm);
  const actualHeightCm = round2(rows * metrics.rowHeightCm);
  const ribRows = Math.max(0, Math.min(rows - 1, layout.rib.rows));
  const ribStartRow = Math.max(0, rows - ribRows);
  const usableRows = Math.max(1, rows - ribRows);

  const crown =
    layout.garment === 'beanie'
      ? crownDecreaseSchedule(cols, layout.beanie.crownWedges)
      : { decreaseRounds: 0, totalRounds: 0 };

  const isTop = layout.garment === 'sweater';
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
    ribStartRow,
    usableRows,
    crownRounds: Math.min(rows, crown.totalRounds),
    crownDecreaseRounds: crown.decreaseRounds,
    sweaterGuides,
  };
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

function flipCells(cells: number[][], flipX: boolean, flipY: boolean): number[][] {
  if (!flipX && !flipY) return cells;
  const rows = flipY ? [...cells].reverse() : cells;
  return flipX ? rows.map((r) => [...r].reverse()) : rows;
}

/** Compose a GarmentLayoutState against source chart data purely on the server or in tests. */
export function composeGarmentCore(
  layout: GarmentLayoutState,
  sourcesById: Record<string, GarmentSourceChart>,
  title = 'Garment',
): ComposedGarmentCore {
  const grid = resolveGarmentGridCore(layout);
  const { cols, rows } = grid;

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

  const placements: MotifPlacementInput[] = [];
  const clippedCounts: Record<string, number> = {};
  const missingSourceIds: string[] = [];
  const warnings: GarmentWarning[] = [];

  for (const motif of layout.motifs) {
    if (!motif.visible) continue;
    const source = sourcesById[motif.sourceChartId];
    if (!source) {
      missingSourceIds.push(motif.sourceChartId);
      warnings.push({
        id: `missing-source-${motif.id}`,
        kind: 'missing-source',
        severity: 'warn',
        title: `Source chart "${motif.sourceChartId}" not found for motif "${motif.label}"`,
        detail: 'The motif was skipped when rendering this garment.',
        motifId: motif.id,
        hint: 'Check that the source chart exists and belongs to the current user.',
      });
      continue;
    }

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

    const scaled = scaleMotifCells(source.cells, motif.widthStitches, motif.heightRounds);
    const flipped = flipCells(scaled, motif.flipX, motif.flipY);
    const remapped = flipped.map((r) => r.map((v) => (v >= 0 && v < remap.length ? remap[v]! : -1)));

    let clipped = 0;
    let crownCells = 0;
    let seamCells = 0;
    const seamZones = new Set<SweaterShapingZoneKind>();
    let crossesBor = false;
    const step = motif.widthStitches + motif.gapCols;

    for (let rep = 0; rep < Math.max(1, motif.repeatX); rep++) {
      const startCol = motif.col + rep * step;
      if (layout.wrapX) {
        const normStart = ((Math.round(startCol) % cols) + cols) % cols;
        if (normStart > 0 && normStart + motif.widthStitches > cols) crossesBor = true;
      }
      placements.push({ id: motif.id, col: startCol, row: motif.row, cells: remapped });

      for (let mr = 0; mr < remapped.length; mr++) {
        const targetR = Math.round(motif.row) + mr;
        const mRow = remapped[mr]!;
        for (let mc = 0; mc < mRow.length; mc++) {
          if ((mRow[mc] ?? -1) < 0) continue;
          const rawC = Math.round(startCol) + mc;
          const outTop = targetR < 0;
          const outBottom = targetR >= rows;
          const outRib = layout.rib.rows > 0 && targetR >= grid.ribStartRow && targetR < rows;
          const outSide = !layout.wrapX && (rawC < 0 || rawC >= cols);
          if (outTop || outBottom || outSide || outRib) clipped++;

          if (targetR >= 0 && targetR < rows) {
            const cIn = layout.wrapX ? ((rawC % cols) + cols) % cols : rawC;
            if (cIn >= 0 && cIn < cols) {
              if (layout.garment === 'beanie' && grid.crownRounds > 0 && targetR < grid.crownRounds) {
                crownCells++;
              }
              if (layout.garment === 'sweater' && grid.sweaterGuides) {
                const z = isCellInSweaterShapingZoneCore(targetR, cIn, cols, grid.sweaterGuides);
                if (z) {
                  seamCells++;
                  seamZones.add(z);
                }
              }
            }
          }
        }
      }
    }

    clippedCounts[motif.id] = clipped;
    if (clipped > 0) {
      warnings.push({
        id: `clip-${motif.id}`,
        kind: 'clip',
        severity: 'warn',
        title: `“${motif.label}” clips ${clipped} stitch${clipped === 1 ? '' : 'es'}`,
        detail: 'Part of this motif extends past the panel edge, top, bottom, or ribbed brim.',
        motifId: motif.id,
        hint: 'Scale the motif down or shift it into the usable stockinette zone.',
      });
    }
    if (crownCells > 0) {
      warnings.push({
        id: `crown-${motif.id}`,
        kind: 'crown',
        severity: 'warn',
        title: `“${motif.label}” overlaps crown decreases (${crownCells} st)`,
        detail: `Top ${grid.crownRounds} rounds taper across ${layout.beanie.crownWedges} wedges.`,
        motifId: motif.id,
        hint: `Move row >= ${grid.crownRounds}.`,
      });
    }
    if (seamCells > 0) {
      warnings.push({
        id: `seam-${motif.id}`,
        kind: 'seam',
        severity: seamZones.has('raglan') || seamZones.has('neck') ? 'warn' : 'info',
        title: `“${motif.label}” enters sweater shaping zone (${seamCells} st: ${[...seamZones].join(', ')})`,
        detail: 'Stitches cross neckline, raglan, armhole, shoulder, or yoke decrease shaping.',
        motifId: motif.id,
      });
    }
    if (crossesBor) {
      warnings.push({
        id: `bor-${motif.id}`,
        kind: 'seam',
        severity: 'info',
        title: `“${motif.label}” wraps across BOR seam`,
        detail: 'Motif splits between the last column and column 1.',
        motifId: motif.id,
      });
    }
  }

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
    for (let r = rStart; r <= rEnd; r++) baseCells[r]!.fill(stripeIdx);
  }

  const comp = composeMotifPlacements(baseCells, placements, { wrapX: layout.wrapX });

  // Ribbing multiple check
  const ribMultiple = ribStitchMultiple(layout.rib.type);
  if (cols % ribMultiple !== 0) {
    warnings.push({
      id: 'rib-multiple',
      kind: 'rib',
      severity: 'warn',
      title: `Cast-on is ${cols} st (off from ${layout.rib.type.replace('x', '×')} rib)`,
      detail: `Works cleanly in multiples of ${ribMultiple}.`,
      hint: `Try ${nearestMultiple(cols, ribMultiple)} stitches.`,
    });
  }

  // Size drift check
  if (Math.abs(grid.deltaWidthCm) > 0.5 || Math.abs(grid.deltaHeightCm) > 0.5) {
    warnings.push({
      id: 'size-drift',
      kind: 'size-drift',
      severity: Math.abs(grid.deltaWidthCm) > 2 || Math.abs(grid.deltaHeightCm) > 2 ? 'warn' : 'info',
      title: `Finished size is ${grid.actualWidthCm} × ${grid.actualHeightCm} cm`,
      detail: `Target is ${grid.targetWidthCm} × ${grid.targetHeightCm} cm (${grid.deltaWidthCm >= 0 ? '+' : ''}${grid.deltaWidthCm} cm W, ${grid.deltaHeightCm >= 0 ? '+' : ''}${grid.deltaHeightCm} cm H).`,
    });
  }

  // Overlap check
  const overlapCount = comp.overlaps.reduce((sum, o) => sum + o.count, 0);
  if (overlapCount > 0) {
    warnings.push({
      id: 'motif-overlap',
      kind: 'overlap',
      severity: 'info',
      title: `${overlapCount} overlapping stitch${overlapCount === 1 ? '' : 'es'} between motifs`,
      detail: 'Later motifs in the array paint over earlier motifs.',
    });
  }

  // Float check
  const floatRows: GarmentFloatRow[] = [];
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
      floatRows.push({
        row: r,
        workingRow: rows - r,
        length: worstLen,
        colorName: pc.name,
        hex: pc.hex,
      });
    }
  }
  if (floatRows.length > 0) {
    const worst = [...floatRows].sort((a, b) => b.length - a.length)[0]!;
    warnings.push({
      id: 'long-floats',
      kind: 'float',
      severity: 'warn',
      title: `${floatRows.length} row${floatRows.length === 1 ? '' : 's'} with floats > ${layout.floatThreshold} st (max ${worst.length})`,
      detail: `Trap floats every ${layout.floatThreshold} stitches on working rows ${floatRows
        .slice(0, 5)
        .map((fr) => fr.workingRow)
        .join(', ')}.`,
      rows: floatRows.map((fr) => fr.row),
    });
  }

  if (paletteOverflow) {
    warnings.push({
      id: 'palette-overflow',
      kind: 'palette',
      severity: 'warn',
      title: `Combined palette exceeded ${LIMITS.maxPalette} colors`,
      detail: 'Extra colors were snapped to the nearest existing yarn color.',
    });
  }

  const doc: ChartDoc = {
    id: 'garment-preview',
    title,
    craft: 'knitting',
    width: cols,
    height: rows,
    palette: mergedPalette,
    cells: comp.cells,
    version: 1,
    gauge: layout.gauge,
    pattern: {
      mode: layout.garment === 'beanie' || layout.garment === 'mittens' ? 'round' : 'flat',
      start: 'right',
      rowWord: layout.garment === 'beanie' || layout.garment === 'mittens' ? 'Rnd' : 'Row',
    },
  };

  return {
    title,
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
    missingSourceIds,
    paletteOverflow,
  };
}

// ---------------------------------------------------------------------------
// Deterministic Garment Fit Engine
// ---------------------------------------------------------------------------

export interface FitMotifInput {
  id?: string;
  sourceChartId?: string;
  label?: string;
  sourceWidth: number;
  sourceHeight: number;
  preferredZone?: GarmentPresetZone;
  repeatX?: number;
  gapCols?: number;
  lockAspect?: boolean;
  flipX?: boolean;
  flipY?: boolean;
  colorMap?: Record<string, string>;
}

export interface DeterministicFitInput {
  garment?: GarmentTypeInput;
  /** Either a preset id (e.g. "adult-m", "m") or explicit cm dimensions. */
  size?: string | { widthCm: number; heightCm: number };
  gauge?: GaugeSpec | null;
  /** Optional starting layout to refine (legacy cardigan layouts are normalized automatically). */
  layout?: Partial<GarmentLayoutState>;
  strategy?: 'auto' | 'center' | 'yoke' | 'hem' | 'band' | 'pocket';
  rib?: { type?: RibType; rows?: number };
  beanie?: { crownWedges?: number; showCrownZone?: boolean };
  sweater?: {
    construction?: SweaterConstruction;
    frontStyle?: SweaterFrontStyle;
    neckline?: SweaterNeckline;
    hemFinish?: SweaterEdgeFinish;
    cuffFinish?: SweaterEdgeFinish;
    showSeamGuides?: boolean;
    neckWidthRatio?: number;
    armholeDropRatio?: number;
  };
  /** @deprecated Legacy cardigan input; use garment "sweater" with a cardigan-front `sweater` config. */
  cardigan?: {
    construction?: SweaterConstruction | 'v-neck';
    showSeamGuides?: boolean;
    neckWidthRatio?: number;
    armholeDropRatio?: number;
  };
  sleeveStyle?: GarmentSleeveStyle;
  sleeveSize?: { lengthCm?: number | null; widthCm?: number | null };
  measurements?: Partial<GarmentMeasurements>;
  cardiganButtons?: Partial<CardiganButtonSettings>;
  baseYarnHex?: string;
  floatThreshold?: number;
  wrapX?: boolean;
  snapToRibMultiple?: boolean;
  seed?: string | number;
  motifs: FitMotifInput[];
}

export interface FitSlotSummary {
  motifId: string;
  sourceChartId: string;
  label: string;
  zone: GarmentPresetZone;
  col: number;
  row: number;
  widthStitches: number;
  heightRounds: number;
  repeatX: number;
  gapCols: number;
  scaleFactorX: number;
  scaleFactorY: number;
  fitsInside: boolean;
  avoidsCrown: boolean;
  avoidsSweaterShaping: boolean;
}

export interface DeterministicFitResult {
  seed: string;
  layout: GarmentLayoutState;
  grid: ResolvedGarmentGrid;
  slots: FitSlotSummary[];
  changes: string[];
  warnings: string[];
}

function hashSeed(seed: string | number | undefined): number {
  const s = String(seed ?? 'stitchgrid-fit-v1');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function resolveSize(garment: GarmentType, size: DeterministicFitInput['size'], fallback: { widthCm: number; heightCm: number }) {
  if (!size) return fallback;
  if (typeof size === 'string') {
    const key = size.trim().toLowerCase();
    const presets = GARMENT_SIZE_PRESETS[garment];
    const match = presets.find((p) => p.id === key || p.label.toLowerCase() === key);
    if (match) return { widthCm: match.widthCm, heightCm: match.heightCm };
    return fallback;
  }
  const w = Number(size.widthCm);
  const h = Number(size.heightCm);
  return {
    widthCm: Number.isFinite(w) ? Math.max(5, Math.min(200, w)) : fallback.widthCm,
    heightCm: Number.isFinite(h) ? Math.max(5, Math.min(200, h)) : fallback.heightCm,
  };
}

/**
 * Pure, deterministic garment fit solver (zero LLM calls).
 * Given garment type, size, gauge, and motif dimensions, produces a validated
 * `GarmentLayoutState` with balanced placements, repeats, and rib-multiple snapping.
 */
export function fitGarmentDeterministic(input: DeterministicFitInput): DeterministicFitResult {
  const seedStr = String(input.seed ?? 'stitchgrid-fit-v1');
  const seedHash = hashSeed(seedStr);
  const changes: string[] = [];
  const warnings: string[] = [];

  const baseRaw = input.layout ? normalizeGarmentLayout(input.layout) : null;
  const requestedGarment = input.garment ?? baseRaw?.garment ?? 'beanie';
  const legacyCardiganRequested = requestedGarment === 'cardigan';
  const garment: GarmentType = legacyCardiganRequested ? 'sweater' : requestedGarment;
  const gauge = input.gauge ? (normalizeGauge(input.gauge) ?? DEFAULT_GARMENT_GAUGE) : (baseRaw?.gauge ?? DEFAULT_GARMENT_GAUGE);
  const starter =
    baseRaw ??
    defaultGarmentLayout({
      garment,
      gauge,
      frontStyle: legacyCardiganRequested ? 'cardigan' : undefined,
    });
  const targetSize = resolveSize(garment, input.size, starter.targetSize);

  const rib = {
    type: input.rib?.type ?? starter.rib.type,
    rows: input.rib?.rows !== undefined ? Math.max(0, Math.min(60, Math.round(input.rib.rows))) : starter.rib.rows,
    cuffRows: starter.rib.cuffRows,
    neckRows: starter.rib.neckRows,
  };
  const beanie = {
    crownWedges: input.beanie?.crownWedges ?? starter.beanie.crownWedges,
    showCrownZone: input.beanie?.showCrownZone ?? starter.beanie.showCrownZone,
  };
  const frontStyle: SweaterFrontStyle =
    input.sweater?.frontStyle ??
    (legacyCardiganRequested || (input.cardigan && starter.sweater.frontStyle === 'cardigan') ? 'cardigan' : starter.sweater.frontStyle);
  const useLegacyCardiganConfig =
    input.cardigan !== undefined && frontStyle === 'cardigan' && input.sweater?.construction === undefined;
  const legacyCardiganConstruction = input.cardigan?.construction;
  const sweater: SweaterOptions = {
    construction:
      input.sweater?.construction ??
      (useLegacyCardiganConfig
        ? legacyCardiganConstruction === 'v-neck'
          ? 'drop'
          : legacyCardiganConstruction
        : undefined) ??
      starter.sweater.construction,
    frontStyle,
    neckline:
      input.sweater?.neckline ??
      (useLegacyCardiganConfig && legacyCardiganConstruction === 'v-neck'
        ? 'v-neck'
        : starter.sweater.frontStyle === frontStyle
          ? starter.sweater.neckline
          : 'crew'),
    hemFinish: input.sweater?.hemFinish ?? starter.sweater.hemFinish,
    cuffFinish: input.sweater?.cuffFinish ?? starter.sweater.cuffFinish,
    showSeamGuides:
      input.sweater?.showSeamGuides ??
      (useLegacyCardiganConfig ? input.cardigan?.showSeamGuides : undefined) ??
      starter.sweater.showSeamGuides,
    neckWidthRatio:
      input.sweater?.neckWidthRatio ??
      (useLegacyCardiganConfig ? input.cardigan?.neckWidthRatio : undefined) ??
      starter.sweater.neckWidthRatio,
    armholeDropRatio:
      input.sweater?.armholeDropRatio ??
      (useLegacyCardiganConfig ? input.cardigan?.armholeDropRatio : undefined) ??
      starter.sweater.armholeDropRatio,
  };
  const sleeveStyle: GarmentSleeveStyle = input.sleeveStyle ?? starter.sleeveStyle;
  const normalizeSleeveCm = (value: number | null | undefined, fallback: number | null): number | null => {
    if (value === undefined) return fallback;
    if (value === null) return null;
    if (!Number.isFinite(value)) return fallback;
    return Math.round(Math.max(5, Math.min(200, value)) * 10) / 10;
  };
  const sleeveSize = {
    lengthCm: normalizeSleeveCm(input.sleeveSize?.lengthCm, starter.sleeveSize.lengthCm),
    widthCm: normalizeSleeveCm(input.sleeveSize?.widthCm, starter.sleeveSize.widthCm),
  };
  const measurements: GarmentMeasurements = {
    ...starter.measurements,
    ...(input.measurements ?? {}),
  };
  const cardiganButtons: CardiganButtonSettings = {
    ...starter.cardiganButtons,
    ...(input.cardiganButtons ?? {}),
  };
  const wrapX = input.wrapX ?? (garment === 'beanie' || garment === 'mittens');
  const snapToRib = input.snapToRibMultiple !== false;

  const workingLayout: GarmentLayoutState = {
    ...starter,
    garment,
    gauge,
    targetSize,
    rib,
    beanie,
    sweater,
    sleeveStyle,
    sleeveSize,
    measurements,
    cardiganButtons,
    wrapX,
    baseYarnHex: input.baseYarnHex && /^#[0-9a-f]{6}$/i.test(input.baseYarnHex) ? input.baseYarnHex.toLowerCase() : starter.baseYarnHex,
    floatThreshold: input.floatThreshold !== undefined ? Math.max(3, Math.min(15, Math.round(input.floatThreshold))) : starter.floatThreshold,
    gridOverrides: { cols: null, rows: null },
    motifs: [],
    selectedMotifId: null,
  };

  let grid = resolveGarmentGridCore(workingLayout);
  const ribMultiple = ribStitchMultiple(rib.type);

  if (snapToRib && grid.cols % ribMultiple !== 0) {
    const snapped = Math.max(8, Math.min(LIMITS.maxSide, nearestMultiple(grid.cols, ribMultiple)));
    workingLayout.gridOverrides = { cols: snapped, rows: grid.rows };
    changes.push(`Snapped cast-on from ${grid.cols} to ${snapped} stitches for ${rib.type.replace('x', '×')} rib.`);
    grid = resolveGarmentGridCore(workingLayout);
  }

  const isTop = garment === 'sweater';
  const safeTop =
    garment === 'beanie'
      ? Math.min(Math.max(0, grid.usableRows - 1), grid.crownRounds + 1)
      : isTop && sweater.construction === 'yoke'
        ? Math.max(2, grid.sweaterGuides?.neckDepthRows ?? 4)
        : 2;
  const safeBottom = grid.usableRows;
  const availableHeight = Math.max(4, safeBottom - safeTop);

  const strategy = input.strategy ?? 'auto';
  const motifs: GarmentMotifItem[] = [];
  const slots: FitSlotSummary[] = [];

  // Distribute multiple motifs vertically across the safe stockinette area when strategy='auto'
  const count = Math.max(1, input.motifs.length);

  for (let i = 0; i < input.motifs.length && i < 24; i++) {
    const m = input.motifs[i]!;
    const srcW = Math.max(1, Math.min(LIMITS.maxSide, Math.round(m.sourceWidth)));
    const srcH = Math.max(1, Math.min(LIMITS.maxSide, Math.round(m.sourceHeight)));
    const srcAspect = srcW / srcH;
    const lockAspect = m.lockAspect !== false;

    const zone: GarmentPresetZone =
      m.preferredZone && m.preferredZone !== 'custom'
        ? m.preferredZone
        : strategy !== 'auto'
          ? strategy
          : garment === 'beanie' && i === 0 && srcW <= Math.floor(grid.cols / 2)
            ? 'band'
            : isTop && sweater.construction === 'yoke' && i === 0
              ? 'yoke'
              : 'center';

    // Target bounding box for this motif
    const bandSliceH = count > 1 && zone === 'center' ? Math.max(4, Math.floor(availableHeight / count)) : availableHeight;
    let maxW = grid.cols;
    let maxH = zone === 'hem' || zone === 'band' ? Math.max(4, Math.min(availableHeight, Math.round(availableHeight * 0.45))) : bandSliceH;
    if (zone === 'pocket') {
      maxW = Math.max(6, Math.round(grid.cols * 0.25));
      maxH = Math.max(6, Math.round(availableHeight * 0.25));
    }

    let widthStitches = srcW;
    let heightRounds = lockAspect ? Math.max(1, motifHeightForWidth(srcW, srcAspect, grid.cellAspect)) : srcH;

    // Fit cleanly inside maxW × maxH while preserving physical aspect ratio
    if (widthStitches > maxW) {
      widthStitches = maxW;
      heightRounds = lockAspect ? Math.max(1, motifHeightForWidth(widthStitches, srcAspect, grid.cellAspect)) : Math.min(srcH, maxH);
    }
    if (heightRounds > maxH) {
      const ratio = maxH / heightRounds;
      heightRounds = maxH;
      if (lockAspect) {
        widthStitches = Math.max(1, Math.min(maxW, Math.round(widthStitches * ratio)));
      }
    }

    // Decide repeats & gapCols deterministically
    let repeatX = m.repeatX !== undefined ? Math.max(1, Math.min(24, Math.round(m.repeatX))) : 1;
    let gapCols = m.gapCols !== undefined ? Math.max(0, Math.min(100, Math.round(m.gapCols))) : zone === 'band' || zone === 'yoke' || zone === 'hem' ? 2 : 0;

    if ((zone === 'band' || zone === 'yoke' || zone === 'hem') && m.repeatX === undefined && (wrapX || isTop)) {
      const naturalStep = Math.max(1, widthStitches + gapCols);
      const fitCount = Math.max(1, Math.min(24, Math.floor(grid.cols / naturalStep)));
      repeatX = fitCount;
      // Distribute leftover stitches evenly into gapCols when wrapping in the round
      if (wrapX && repeatX > 1) {
        const leftover = grid.cols - repeatX * widthStitches;
        if (leftover >= 0) {
          gapCols = Math.floor(leftover / repeatX);
        }
      }
    }

    // If repeatX * widthStitches + (repeatX - 1) * gapCols exceeds cols on flat garment, shrink gap or repeatX
    const totalSpan = repeatX * widthStitches + (repeatX - 1) * gapCols;
    let col: number;
    if (repeatX > 1 && wrapX) {
      const phaseOffset = (seedHash + i * 7) % 1 === 0 ? 0 : 0;
      const evenGap = Math.max(0, Math.floor((grid.cols - repeatX * widthStitches) / repeatX));
      gapCols = m.gapCols !== undefined ? gapCols : evenGap;
      col = phaseOffset;
    } else if (zone === 'pocket') {
      col = Math.max(0, Math.min(grid.cols - widthStitches, Math.round(grid.cols * 0.66 - widthStitches / 2)));
    } else if (totalSpan <= grid.cols) {
      col = Math.round((grid.cols - totalSpan) / 2);
    } else {
      col = Math.round((grid.cols - widthStitches) / 2);
    }

    // Row placement avoiding crown and ribbing
    let row: number;
    if (zone === 'hem') {
      row = Math.max(safeTop, safeBottom - heightRounds - 1);
    } else if (zone === 'yoke') {
      row =
        garment === 'beanie'
          ? Math.max(safeTop, Math.min(safeBottom - heightRounds, grid.crownRounds + 1))
          : Math.max(safeTop, Math.min(safeBottom - heightRounds, (grid.sweaterGuides?.neckDepthRows ?? 4) + 2));
    } else if (zone === 'pocket') {
      row = isTop ? Math.max(safeTop, Math.round(grid.rows * 0.28 - heightRounds / 2)) : Math.max(safeTop, safeBottom - heightRounds - 2);
    } else if (count > 1 && zone === 'center') {
      const slotTop = safeTop + i * bandSliceH;
      row = Math.max(safeTop, Math.min(safeBottom - heightRounds, Math.round(slotTop + (bandSliceH - heightRounds) / 2)));
    } else {
      row = Math.max(safeTop, Math.min(safeBottom - heightRounds, Math.round((safeTop + safeBottom - heightRounds) / 2)));
    }

    // Verify crown & shaping avoidance
    const avoidsCrown = garment !== 'beanie' || row >= grid.crownRounds;
    let avoidsSweaterShaping = true;
    if (isTop && grid.sweaterGuides) {
      for (let rr = Math.max(0, row); rr < Math.min(grid.rows, row + heightRounds); rr += Math.max(1, Math.floor(heightRounds / 4))) {
        for (let cc = Math.max(0, col); cc < Math.min(grid.cols, col + widthStitches); cc += Math.max(1, Math.floor(widthStitches / 4))) {
          if (isCellInSweaterShapingZoneCore(rr, cc, grid.cols, grid.sweaterGuides)) {
            avoidsSweaterShaping = false;
            break;
          }
        }
        if (!avoidsSweaterShaping) break;
      }
    }

    const motifId = m.id?.trim() || `fit-m-${(seedHash & 0xffff).toString(36)}-${i + 1}`;
    const label = m.label?.trim() || `Motif ${i + 1}`;
    const sourceChartId = m.sourceChartId?.trim() || `inline-${motifId}`;

    motifs.push({
      id: motifId,
      sourceChartId,
      label,
      visible: true,
      locked: false,
      col,
      row,
      widthStitches,
      heightRounds,
      lockAspect,
      repeatX,
      gapCols,
      presetZone: zone,
      flipX: m.flipX === true,
      flipY: m.flipY === true,
      colorMap: m.colorMap ?? {},
    });

    const fitsInside =
      row >= 0 && row + heightRounds <= safeBottom && (wrapX || (col >= 0 && col + widthStitches <= grid.cols));

    slots.push({
      motifId,
      sourceChartId,
      label,
      zone,
      col,
      row,
      widthStitches,
      heightRounds,
      repeatX,
      gapCols,
      scaleFactorX: round2(widthStitches / srcW),
      scaleFactorY: round2(heightRounds / srcH),
      fitsInside,
      avoidsCrown,
      avoidsSweaterShaping,
    });

    if (widthStitches !== srcW || heightRounds !== srcH) {
      changes.push(`Scaled "${label}" from ${srcW}×${srcH} to ${widthStitches}×${heightRounds} st to preserve aspect and fit ${zone}.`);
    }
    if (repeatX > 1) {
      changes.push(`Repeated "${label}" ${repeatX}× across ${grid.cols} st with ${gapCols}-st gap in "${zone}" zone.`);
    } else {
      changes.push(`Placed "${label}" at col ${col + 1}, row ${row + 1} (${zone}).`);
    }
    if (!avoidsCrown) {
      warnings.push(`"${label}" overlaps beanie crown decrease rounds (top ${grid.crownRounds} rows).`);
    }
    if (!avoidsSweaterShaping) {
      warnings.push(`"${label}" intersects ${garment} ${sweater.construction} shaping guides.`);
    }
  }

  workingLayout.motifs = motifs;
  workingLayout.selectedMotifId = motifs[0]?.id ?? null;

  return {
    seed: seedStr,
    layout: workingLayout,
    grid,
    slots,
    changes,
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Garment SVG Rendering (mockup / schematic / flat)
// ---------------------------------------------------------------------------

export type GarmentRenderView = 'mockup' | 'schematic' | 'flat';

export interface GarmentRenderOptions {
  view?: GarmentRenderView;
  width?: number;
  cellSize?: number;
  showGrid?: boolean;
  showNumbers?: boolean;
  showLegend?: boolean;
  showTitle?: boolean;
  background?: string;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function lum(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const n = parseInt(m[1]!, 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

const FONT = "'DM Sans', 'Helvetica Neue', Helvetica, Arial, sans-serif";

export function renderGarmentSVG(
  composed: ComposedGarmentCore,
  layout: GarmentLayoutState,
  opts: GarmentRenderOptions = {},
): string {
  const view = opts.view ?? 'mockup';
  const bg = opts.background ?? '#f7f5f0';
  const showTitle = opts.showTitle !== false;
  const showLegend = opts.showLegend !== false;
  const { grid, doc } = composed;
  const { cols, rows } = grid;
  const displayName = garmentDisplayName(layout);
  const cardigan = isCardiganLayout(layout);

  if (view === 'flat') {
    const cell = Math.max(4, Math.min(28, Math.round(opts.cellSize ?? Math.min(18, 720 / Math.max(1, cols)))));
    const showGrid = opts.showGrid !== false;
    const showNumbers = opts.showNumbers !== false;
    const pad = 20;
    const gutter = showNumbers ? 28 : 0;
    const titleH = showTitle ? 48 : 0;
    const ox = pad + gutter;
    const oy = pad + titleH + (showNumbers ? 16 : 0);
    const gw = cols * cell;
    const gh = rows * cell;
    const legendItems = doc.palette;
    const legendCols = Math.max(1, Math.floor(Math.max(gw, 420) / 160));
    const legendRows = showLegend ? Math.ceil(legendItems.length / legendCols) : 0;
    const legendH = showLegend ? legendRows * 22 + 16 : 0;
    const totalW = Math.max(ox + gw + pad, 460);
    const totalH = oy + gh + pad + legendH;

    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" font-family="${FONT}">`,
      `<rect width="${totalW}" height="${totalH}" fill="${bg}"/>`,
    ];
    if (showTitle) {
      parts.push(`<text x="${pad}" y="${pad + 20}" font-size="18" font-weight="700" fill="#1c2a2e">${esc(composed.title)}</text>`);
      parts.push(
        `<text x="${pad}" y="${pad + 37}" font-size="11" fill="#55666b">${esc(displayName.toUpperCase())} · ${cols} st × ${rows} rows · ${grid.actualWidthCm} × ${grid.actualHeightCm} cm · ${layout.rib.type.replace('x', '×')} rib (${layout.rib.rows} rows)</text>`,
      );
    }
    parts.push(`<rect x="${ox}" y="${oy}" width="${gw}" height="${gh}" fill="${layout.baseYarnHex}"/>`);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const v = doc.cells[r]![c]!;
        if (v < 0 || v >= doc.palette.length) continue;
        parts.push(`<rect x="${ox + c * cell}" y="${oy + r * cell}" width="${cell}" height="${cell}" fill="${doc.palette[v]!.hex}"/>`);
      }
    }
    // Rib divider line
    if (layout.rib.rows > 0 && grid.ribStartRow > 0 && grid.ribStartRow < rows) {
      const ry = oy + grid.ribStartRow * cell;
      parts.push(`<line x1="${ox}" y1="${ry}" x2="${ox + gw}" y2="${ry}" stroke="#0f766e" stroke-width="2" stroke-dasharray="5,3"/>`);
      parts.push(`<text x="${ox + 4}" y="${ry - 4}" font-size="10" font-weight="700" fill="#0f766e">RIB START</text>`);
    }
    // Crown divider line
    if (layout.garment === 'beanie' && grid.crownRounds > 0 && grid.crownRounds < rows) {
      const cy = oy + grid.crownRounds * cell;
      parts.push(`<line x1="${ox}" y1="${cy}" x2="${ox + gw}" y2="${cy}" stroke="#b45309" stroke-width="2" stroke-dasharray="5,3"/>`);
      parts.push(`<text x="${ox + 4}" y="${cy + 11}" font-size="10" font-weight="700" fill="#b45309">CROWN DECREASES</text>`);
    }
    if (showGrid && cell >= 6) {
      for (let c = 1; c < cols; c++) {
        const major = c % 10 === 0;
        parts.push(
          `<line x1="${ox + c * cell}" y1="${oy}" x2="${ox + c * cell}" y2="${oy + gh}" stroke="#000" stroke-opacity="${major ? 0.35 : 0.08}" stroke-width="${major ? 1.2 : 0.6}"/>`,
        );
      }
      for (let r = 1; r < rows; r++) {
        const major = r % 10 === 0;
        parts.push(
          `<line x1="${ox}" y1="${oy + r * cell}" x2="${ox + gw}" y2="${oy + r * cell}" stroke="#000" stroke-opacity="${major ? 0.35 : 0.08}" stroke-width="${major ? 1.2 : 0.6}"/>`,
        );
      }
    }
    parts.push(`<rect x="${ox}" y="${oy}" width="${gw}" height="${gh}" fill="none" stroke="#1c2a2e" stroke-width="1.5"/>`);
    if (showNumbers && cell >= 6) {
      for (let r = 0; r < rows; r += Math.max(1, rows > 60 ? 10 : 5)) {
        parts.push(`<text x="${ox - 5}" y="${oy + r * cell + cell * 0.7}" font-size="9" text-anchor="end" fill="#55666b">${rows - r}</text>`);
      }
      for (let c = 0; c < cols; c += Math.max(1, cols > 60 ? 10 : 5)) {
        parts.push(`<text x="${ox + c * cell + cell / 2}" y="${oy - 5}" font-size="9" text-anchor="middle" fill="#55666b">${cols - c}</text>`);
      }
    }
    if (showLegend) {
      const ly = oy + gh + pad;
      const colW = Math.max(gw, 420) / legendCols;
      legendItems.forEach((p, i) => {
        const x = ox + (i % legendCols) * colW;
        const y = ly + Math.floor(i / legendCols) * 22;
        parts.push(`<rect x="${x}" y="${y}" width="14" height="14" rx="2" fill="${p.hex}" stroke="#1c2a2e" stroke-opacity="0.35"/>`);
        parts.push(`<text x="${x + 7}" y="${y + 10}" font-size="9" font-weight="700" text-anchor="middle" fill="${lum(p.hex) > 0.62 ? '#111827' : '#ffffff'}">${esc(p.symbol)}</text>`);
        parts.push(`<text x="${x + 20}" y="${y + 11}" font-size="11" fill="#1c2a2e">${esc(p.name)} (${p.hex})</text>`);
      });
    }
    parts.push('</svg>');
    return parts.join('');
  }

  if (view === 'schematic') {
    const W = Math.max(420, Math.min(1200, Math.round(opts.width ?? 680)));
    const H = 480;
    const cx = W / 2;
    const topY = showTitle ? 92 : 48;
    const bodyH = 290;
    const parts: string[] = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`,
      `<rect width="${W}" height="${H}" fill="${bg}"/>`,
    ];
    if (showTitle) {
      parts.push(`<text x="28" y="36" font-size="20" font-weight="700" fill="#1c2a2e">${esc(composed.title)} — Schematic</text>`);
      parts.push(`<text x="28" y="56" font-size="12" fill="#55666b">${esc(displayName.toUpperCase())} · ${cols} st × ${rows} rows · Gauge ${layout.gauge.stitches} st × ${layout.gauge.rows} rows / ${layout.gauge.swatchWidthCm}×${layout.gauge.swatchHeightCm} cm</text>`);
    }

    if (layout.garment === 'beanie') {
      const w = 260;
      const x0 = cx - w / 2;
      const crownH = Math.max(36, Math.round((grid.crownRounds / Math.max(1, rows)) * bodyH));
      const ribH = Math.max(24, Math.round((layout.rib.rows / Math.max(1, rows)) * bodyH));
      const d = `M ${x0} ${topY + bodyH - ribH} L ${x0} ${topY + crownH} Q ${cx} ${topY - 22} ${x0 + w} ${topY + crownH} L ${x0 + w} ${topY + bodyH - ribH} Z`;
      parts.push(`<path d="${d}" fill="${layout.baseYarnHex}" stroke="#1c2a2e" stroke-width="2"/>`);
      parts.push(`<rect x="${x0 - 6}" y="${topY + bodyH - ribH}" width="${w + 12}" height="${ribH}" rx="4" fill="${layout.baseYarnHex}" stroke="#1c2a2e" stroke-width="2"/>`);
      parts.push(`<line x1="${x0}" y1="${topY + crownH}" x2="${x0 + w}" y2="${topY + crownH}" stroke="#b45309" stroke-dasharray="5,4" stroke-width="1.5"/>`);
      parts.push(`<text x="${x0 + w + 18}" y="${topY + crownH / 2 + 4}" font-size="12" fill="#b45309" font-weight="600">Crown: ${grid.crownRounds} rnds (${layout.beanie.crownWedges} wedges)</text>`);
      parts.push(`<text x="${x0 + w + 18}" y="${topY + bodyH - ribH / 2 + 4}" font-size="12" fill="#0f766e" font-weight="600">${layout.rib.type.replace('x', '×')} rib: ${layout.rib.rows} rnds</text>`);
      parts.push(`<text x="${cx}" y="${topY + bodyH + 28}" font-size="13" font-weight="700" text-anchor="middle" fill="#1c2a2e">${grid.actualWidthCm} cm circ. (${cols} st) · ${grid.actualHeightCm} cm tall (${rows} rnds)</text>`);
    } else if (layout.garment === 'sweater') {
      const topConfig = layout.sweater;
      const sleeveless = layout.sleeveStyle === 'sleeveless';
      const rolledHem = topConfig.hemFinish === 'rolled';
      const rolledCuff = topConfig.cuffFinish === 'rolled';
      const sleeveSize = resolveSleeveSize(layout);
      const w = 280;
      const x0 = cx - w / 2;
      const ribH = Math.max(22, Math.round((layout.rib.rows / Math.max(1, rows)) * bodyH));
      const sg = grid.sweaterGuides;
      const neckCols = sg ? sg.neckRightCol - sg.neckLeftCol + 1 : cols * topConfig.neckWidthRatio;
      const neckW = w * Math.max(0.08, Math.min(0.8, neckCols / Math.max(1, cols)));
      const neckH = Math.max(24, Math.round(((sg?.neckDepthRows ?? 6) / Math.max(1, rows)) * bodyH));
      const armH = Math.round(((sg?.armholeBottomRow ?? Math.round(rows * 0.34)) / Math.max(1, rows)) * bodyH);
      parts.push(`<rect x="${x0}" y="${topY}" width="${w}" height="${bodyH}" rx="4" fill="${layout.baseYarnHex}" stroke="#1c2a2e" stroke-width="2"/>`);
      // Neck scoop (V-neck when selected, otherwise rounded crew neckline)
      if (topConfig.neckline === 'v-neck') {
        parts.push(`<path d="M ${cx - neckW / 2} ${topY} L ${cx} ${topY + neckH * 1.5} L ${cx + neckW / 2} ${topY}" fill="${bg}" stroke="#1c2a2e" stroke-width="2"/>`);
      } else {
        parts.push(`<path d="M ${cx - neckW / 2} ${topY} Q ${cx} ${topY + neckH * 1.4} ${cx + neckW / 2} ${topY}" fill="${bg}" stroke="#1c2a2e" stroke-width="2"/>`);
      }
      if (cardigan) {
        const frontStartY = topConfig.neckline === 'v-neck' ? topY + neckH * 1.5 : topY + neckH * 0.9;
        parts.push(`<line x1="${cx}" y1="${frontStartY}" x2="${cx}" y2="${topY + bodyH - ribH}" stroke="#b45309" stroke-dasharray="5,4" stroke-width="1.4"/>`);
      }
      // Rib hem
      parts.push(`<line x1="${x0}" y1="${topY + bodyH - ribH}" x2="${x0 + w}" y2="${topY + bodyH - ribH}" stroke="#0f766e" stroke-dasharray="5,4" stroke-width="1.5"/>`);
      // Armhole line
      parts.push(`<line x1="${x0}" y1="${topY + armH}" x2="${x0 + w}" y2="${topY + armH}" stroke="#b45309" stroke-dasharray="4,4" stroke-width="1.2"/>`);
      parts.push(`<text x="${x0 + w + 16}" y="${topY + armH + 4}" font-size="12" fill="#b45309">${sleeveless ? 'Sleeveless armhole' : `${topConfig.construction} shaping`} (${sg?.armholeBottomRow ?? 0} rows)</text>`);
      parts.push(`<text x="${x0 + w + 16}" y="${topY + bodyH - ribH / 2 + 4}" font-size="12" fill="#0f766e">${rolledHem ? 'Rolled hem' : `${layout.rib.type.replace('x', '×')} hem`} (${layout.rib.rows} rows)</text>`);
      if (!sleeveless) {
        parts.push(`<text x="${x0 + w + 16}" y="${topY + armH + 22}" font-size="11" fill="#55666b">Sleeve panel: ${sleeveSize.lengthCm} × ${sleeveSize.widthCm} cm (make 2${rolledCuff ? ', rolled cuffs' : ''})</text>`);
      }
      parts.push(`<text x="${cx}" y="${topY + bodyH + 28}" font-size="13" font-weight="700" text-anchor="middle" fill="#1c2a2e">${grid.actualWidthCm} cm wide (${cols} st) × ${grid.actualHeightCm} cm tall (${rows} rows)</text>`);
    } else {
      const w = 220;
      const x0 = cx - w / 2;
      const ribH = Math.max(24, Math.round((layout.rib.rows / Math.max(1, rows)) * bodyH));
      parts.push(`<rect x="${x0}" y="${topY}" width="${w}" height="${bodyH - ribH}" rx="${layout.garment === 'mittens' ? 90 : 8}" fill="${layout.baseYarnHex}" stroke="#1c2a2e" stroke-width="2"/>`);
      parts.push(`<rect x="${x0}" y="${topY + bodyH - ribH}" width="${w}" height="${ribH}" rx="4" fill="${layout.baseYarnHex}" stroke="#1c2a2e" stroke-width="2"/>`);
      parts.push(`<text x="${cx}" y="${topY + bodyH + 28}" font-size="13" font-weight="700" text-anchor="middle" fill="#1c2a2e">${grid.actualWidthCm} cm (${cols} st) × ${grid.actualHeightCm} cm (${rows} rows)</text>`);
    }

    // Motif callouts on schematic
    layout.motifs.forEach((m, idx) => {
      parts.push(
        `<text x="28" y="${topY + bodyH + 58 + idx * 16}" font-size="11" fill="#334155">• ${esc(m.label)}: col ${m.col + 1}, row ${m.row + 1}, ${m.widthStitches}×${m.heightRounds} st, ${m.repeatX}× (${m.presetZone})</text>`,
      );
    });
    parts.push('</svg>');
    return parts.join('');
  }

  // Default: 'mockup' — silhouette clipped knitted stitch preview
  const W = Math.max(420, Math.min(1200, Math.round(opts.width ?? 680)));
  const H = 560;
  const cx = W / 2;
  const padTop = showTitle ? 78 : 30;
  const silW = layout.garment === 'mittens' ? 280 : 340;
  const silH = 380;
  const x0 = cx - silW / 2;
  const y0 = padTop;

  const isSleevelessTop = layout.garment === 'sweater' && layout.sleeveStyle === 'sleeveless';
  const clipPath =
    layout.garment === 'beanie'
      ? `M ${x0} ${y0 + silH} L ${x0} ${y0 + silH * 0.34} Q ${x0} ${y0} ${cx} ${y0} Q ${x0 + silW} ${y0} ${x0 + silW} ${y0 + silH * 0.34} L ${x0 + silW} ${y0 + silH} Z`
      : layout.garment === 'sweater'
        ? isSleevelessTop
          ? `M ${x0 + silW * 0.26} ${y0} Q ${cx} ${y0 + 34} ${x0 + silW * 0.74} ${y0} L ${x0 + silW * 0.9} ${y0 + silH * 0.18} L ${x0 + silW * 0.83} ${y0 + silH * 0.28} L ${x0 + silW} ${y0 + silH * 0.34} L ${x0 + silW} ${y0 + silH} L ${x0} ${y0 + silH} L ${x0} ${y0 + silH * 0.34} L ${x0 + silW * 0.17} ${y0 + silH * 0.28} L ${x0 + silW * 0.1} ${y0 + silH * 0.18} Z`
          : `M ${x0 + silW * 0.22} ${y0} Q ${cx} ${y0 + 36} ${x0 + silW * 0.78} ${y0} L ${x0 + silW} ${y0 + silH * 0.16} L ${x0 + silW} ${y0 + silH} L ${x0} ${y0 + silH} L ${x0} ${y0 + silH * 0.16} Z`
        : layout.garment === 'mittens'
          ? `M ${x0 + 20} ${y0 + silH} L ${x0 + 20} ${y0 + silW / 2} A ${silW / 2 - 20} ${silW / 2 - 20} 0 0 1 ${x0 + silW - 20} ${y0 + silW / 2} L ${x0 + silW - 20} ${y0 + silH} Z`
          : `M ${x0} ${y0} L ${x0 + silW} ${y0} L ${x0 + silW} ${y0 + silH} L ${x0} ${y0 + silH} Z`;

  const cellW = silW / cols;
  const cellH = silH / rows;

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`,
    `<defs><clipPath id="garmentClip"><path d="${clipPath}"/></clipPath></defs>`,
    `<rect width="${W}" height="${H}" fill="${bg}"/>`,
  ];
  if (showTitle) {
    parts.push(`<text x="28" y="34" font-size="20" font-weight="700" fill="#1c2a2e">${esc(composed.title)}</text>`);
    parts.push(
      `<text x="28" y="54" font-size="12" fill="#55666b">${esc(displayName.toUpperCase())}${isSleevelessTop ? ' · SLEEVELESS' : ''} · ${cols} st × ${rows} rows · ${grid.actualWidthCm} × ${grid.actualHeightCm} cm · ${composed.warnings.length} note${composed.warnings.length === 1 ? '' : 's'}</text>`,
    );
  }

  parts.push(`<g clip-path="url(#garmentClip)">`);
  parts.push(`<rect x="${x0}" y="${y0}" width="${silW}" height="${silH}" fill="${layout.baseYarnHex}"/>`);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const v = doc.cells[r]![c]!;
      if (v <= 0 || v >= doc.palette.length) continue;
      parts.push(
        `<rect x="${(x0 + c * cellW).toFixed(2)}" y="${(y0 + r * cellH).toFixed(2)}" width="${(cellW + 0.3).toFixed(2)}" height="${(cellH + 0.3).toFixed(2)}" fill="${doc.palette[v]!.hex}"/>`,
      );
    }
  }
  // Ribbing vertical ridges
  if (layout.rib.rows > 0) {
    const ry = y0 + grid.ribStartRow * cellH;
    const rh = y0 + silH - ry;
    parts.push(`<rect x="${x0}" y="${ry.toFixed(1)}" width="${silW}" height="${rh.toFixed(1)}" fill="${layout.baseYarnHex}" fill-opacity="0.35"/>`);
    const step = Math.max(4, cellW * 2);
    for (let rx = x0; rx < x0 + silW; rx += step) {
      parts.push(`<line x1="${rx.toFixed(1)}" y1="${ry.toFixed(1)}" x2="${rx.toFixed(1)}" y2="${(y0 + silH).toFixed(1)}" stroke="#1c2a2e" stroke-opacity="0.18" stroke-width="1"/>`);
    }
  }
  // Subtle silhouette shading
  parts.push(`<rect x="${x0}" y="${y0}" width="${silW * 0.14}" height="${silH}" fill="#000" fill-opacity="0.06"/>`);
  parts.push(`<rect x="${x0 + silW * 0.86}" y="${y0}" width="${silW * 0.14}" height="${silH}" fill="#000" fill-opacity="0.08"/>`);
  parts.push(`</g>`);
  parts.push(`<path d="${clipPath}" fill="none" stroke="#1c2a2e" stroke-opacity="0.7" stroke-width="2"/>`);

  if (showLegend) {
    const ly = y0 + silH + 28;
    const maxPerRow = Math.max(1, Math.floor((W - 56) / 148));
    doc.palette.slice(0, 12).forEach((p, i) => {
      const x = 28 + (i % maxPerRow) * 148;
      const y = ly + Math.floor(i / maxPerRow) * 22;
      parts.push(`<rect x="${x}" y="${y}" width="14" height="14" rx="3" fill="${p.hex}" stroke="#1c2a2e" stroke-opacity="0.35"/>`);
      parts.push(`<text x="${x + 20}" y="${y + 11}" font-size="11" fill="#2b3a3f">${esc(p.name)}</text>`);
    });
  }

  parts.push('</svg>');
  return parts.join('');
}

// ---------------------------------------------------------------------------
// Garment Instructions & Export
// ---------------------------------------------------------------------------

export interface GarmentInstructionStep {
  order: number;
  section: string;
  text: string;
}

export interface GarmentInstructionsDoc {
  title: string;
  garment: GarmentType;
  /** Sweater front style; null for non-sweater garments. */
  frontStyle: SweaterFrontStyle | null;
  /** Sweater neckline; null for non-sweater garments. */
  neckline: SweaterNeckline | null;
  /** Sweater bottom-edge finish; null for non-sweater garments. */
  hemFinish: SweaterEdgeFinish | null;
  /** Sweater cuff finish; null for non-sweater garments. */
  cuffFinish: SweaterEdgeFinish | null;
  finishedSize: { widthCm: number; heightCm: number; cols: number; rows: number };
  measurements: ReturnType<typeof resolveGarmentMeasurements>;
  cardiganButtons: ReturnType<typeof resolveCardiganButtons> | null;
  gauge: GaugeSpec;
  floatThreshold: number;
  materials: Array<{ id: string; name: string; hex: string; symbol: string; stitches: number; estGrams: number | null; estMeters: number | null }>;
  assemblyOrder: GarmentInstructionStep[];
  bands: Array<{ label: string; startRow: number; endRow: number; rowCount: number; hex: string }>;
  warnings: GarmentWarning[];
}

export interface GarmentExportDoc {
  title: string;
  garment: GarmentType;
  finishedSize: {
    widthCm: number;
    heightCm: number;
    targetWidthCm: number;
    targetHeightCm: number;
    deltaWidthCm: number;
    deltaHeightCm: number;
    cols: number;
    rows: number;
  };
  gauge: GaugeSpec;
  swatchWeightG: number | null;
  totalStitches: number;
  yarnList: Array<{
    id: string;
    name: string;
    hex: string;
    symbol: string;
    stitches: number;
    sharePercent: number;
    estGrams: number | null;
    estMeters: number | null;
  }>;
  motifs: Array<{
    motifId: string;
    sourceChartId: string;
    label: string;
    zone: string;
    col: number;
    row: number;
    widthStitches: number;
    heightRounds: number;
    repeatX: number;
    paintedStitches: number;
    clippedStitches: number;
  }>;
  stripes: Array<{ id: string; label: string; startRow: number; endRow: number; rowCount: number; hex: string }>;
  floatReport: { threshold: number; maxFloat: number; flaggedRows: GarmentFloatRow[] };
  warnings: GarmentWarning[];
}

export function buildGarmentExport(
  composed: ComposedGarmentCore,
  layout: GarmentLayoutState,
  title = composed.title,
): GarmentExportDoc {
  const { grid, doc } = composed;
  const totalStitches = grid.cols * grid.rows;
  const counts = new Array<number>(doc.palette.length).fill(0);
  for (const row of doc.cells) {
    for (const v of row) {
      if (v >= 0 && v < counts.length) counts[v]!++;
    }
  }
  const swatchStitches = Math.max(1, layout.gauge.stitches * layout.gauge.rows);
  const weightPerStitch = layout.swatchWeightG ? layout.swatchWeightG / swatchStitches : null;

  const yarnList = doc.palette.map((p, i) => {
    const stitches = counts[i] ?? 0;
    const estGrams = weightPerStitch ? Math.round(stitches * weightPerStitch * 10) / 10 : null;
    // Standard rough DK/worsted rule of thumb: ~2.1 m per gram when weight is known
    const estMeters = estGrams !== null ? Math.round(estGrams * 2.1 * 10) / 10 : null;
    return {
      id: p.id,
      name: p.name,
      hex: p.hex,
      symbol: p.symbol,
      stitches,
      sharePercent: totalStitches > 0 ? Math.round((stitches / totalStitches) * 1000) / 10 : 0,
      estGrams,
      estMeters,
    };
  });

  const motifs = layout.motifs.map((m) => ({
    motifId: m.id,
    sourceChartId: m.sourceChartId,
    label: m.label,
    zone: m.presetZone,
    col: m.col,
    row: m.row,
    widthStitches: m.widthStitches,
    heightRounds: m.heightRounds,
    repeatX: m.repeatX,
    paintedStitches: composed.paintedCounts[m.id] ?? 0,
    clippedStitches: composed.clippedCounts[m.id] ?? 0,
  }));

  const stripes = (layout.stripes ?? []).map((s) => ({
    id: s.id,
    label: s.label || `Stripe ${s.hex.toUpperCase()}`,
    startRow: Math.min(s.startRow, s.endRow),
    endRow: Math.max(s.startRow, s.endRow),
    rowCount: Math.abs(s.endRow - s.startRow) + 1,
    hex: s.hex,
  }));

  return {
    title,
    garment: layout.garment,
    finishedSize: {
      widthCm: grid.actualWidthCm,
      heightCm: grid.actualHeightCm,
      targetWidthCm: grid.targetWidthCm,
      targetHeightCm: grid.targetHeightCm,
      deltaWidthCm: grid.deltaWidthCm,
      deltaHeightCm: grid.deltaHeightCm,
      cols: grid.cols,
      rows: grid.rows,
    },
    gauge: layout.gauge,
    swatchWeightG: layout.swatchWeightG,
    totalStitches,
    yarnList,
    motifs,
    stripes,
    floatReport: {
      threshold: layout.floatThreshold,
      maxFloat: composed.maxFloat,
      flaggedRows: composed.floatRows,
    },
    warnings: composed.warnings,
  };
}

export function garmentExportToCsv(exp: GarmentExportDoc): string {
  const escCsv = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = ['Section,Name,Hex,Stitches,SharePercent,EstGrams,EstMeters,Notes'];
  for (const y of exp.yarnList) {
    lines.push(['yarn', y.name, y.hex, y.stitches, y.sharePercent, y.estGrams ?? '', y.estMeters ?? '', y.symbol].map(escCsv).join(','));
  }
  for (const m of exp.motifs) {
    lines.push(['motif', m.label, '', m.paintedStitches, '', '', '', `${m.widthStitches}x${m.heightRounds} @ col ${m.col + 1}, row ${m.row + 1}, ${m.repeatX}x`].map(escCsv).join(','));
  }
  for (const st of exp.stripes) {
    lines.push(['stripe', st.label, st.hex, st.rowCount * exp.finishedSize.cols, '', '', '', `rows ${st.startRow + 1}-${st.endRow + 1}`].map(escCsv).join(','));
  }
  return lines.join('\n') + '\n';
}

export function generateGarmentInstructions(
  composed: ComposedGarmentCore,
  layout: GarmentLayoutState,
  title = composed.title,
): GarmentInstructionsDoc {
  const exp = buildGarmentExport(composed, layout, title);
  const { grid } = composed;
  const top = layout.sweater;
  const cardigan = isCardiganLayout(layout);
  const rolledHem = layout.garment === 'sweater' && top.hemFinish === 'rolled';
  const rolledCuff = layout.garment === 'sweater' && top.cuffFinish === 'rolled';
  const ribLabel = layout.rib.type.replace('x', '×');
  const unit = layout.garment === 'beanie' || layout.garment === 'mittens' ? 'rounds' : 'rows';
  const steps: GarmentInstructionStep[] = [];
  let order = 1;

  steps.push({
    order: order++,
    section: 'Cast on',
    text: `Cast on ${grid.cols} stitches in base yarn (${layout.baseYarnHex.toUpperCase()}). ${layout.wrapX ? 'Join in the round carefully without twisting and place a BOR marker.' : 'Work flat back and forth.'}`,
  });

  if (layout.rib.rows > 0) {
    steps.push({
      order: order++,
      section: rolledHem ? 'Bottom edge' : 'Ribbing',
      text: rolledHem
        ? `Work ${layout.rib.rows} ${unit} in stockinette for the rolled bottom edge; the edge will curl naturally.`
        : `Work ${layout.rib.rows} ${unit} in ${ribLabel} ribbing.`,
    });
  }

  const bodyRows = Math.max(0, grid.rows - layout.rib.rows - (layout.garment === 'beanie' ? grid.crownRounds : 0));
  steps.push({
    order: order++,
    section: 'Main body & colorwork',
    text: `Follow the garment chart for ${bodyRows} ${unit} (from working row ${layout.rib.rows + 1} to ${grid.rows - (layout.garment === 'beanie' ? grid.crownRounds : 0)}). Float warning threshold: ${layout.floatThreshold} stitches. ${composed.maxFloat > layout.floatThreshold ? `Trap floats longer than ${layout.floatThreshold} stitches (max detected: ${composed.maxFloat} st).` : `Longest float is ${composed.maxFloat} st, within the threshold.`}`,
  });

  if (layout.stripes.length > 0) {
    for (const s of exp.stripes) {
      steps.push({
        order: order++,
        section: 'Color band',
        text: `${s.label} (${s.hex.toUpperCase()}): work ${s.rowCount} ${unit} (chart rows ${s.startRow + 1}–${s.endRow + 1} from top).`,
      });
    }
  }

  if (layout.garment === 'beanie' && grid.crownRounds > 0) {
    steps.push({
      order: order++,
      section: 'Crown decreases',
      text: `Shape crown over ${grid.crownRounds} rounds (${grid.crownDecreaseRounds} decrease rounds across ${layout.beanie.crownWedges} wedges). Break yarn, thread through remaining stitches, pull tight and weave in ends.`,
    });
  } else if (layout.garment === 'sweater' && grid.sweaterGuides) {
    const sg = grid.sweaterGuides;
    steps.push({
      order: order++,
      section: 'Upper shaping',
      text: `Shape ${sg.construction} construction${top.neckline === 'v-neck' ? ' with a V-neckline' : ''}${cardigan ? ' with an open button-front' : ''} starting at row ${grid.rows - sg.armholeBottomRow + 1} (armhole depth ${sg.armholeBottomRow} rows, neckline depth ${sg.neckDepthRows} rows across stitches ${sg.neckLeftCol + 1}–${sg.neckRightCol + 1}).`,
    });
  }

  const measurements = resolveGarmentMeasurements(layout);
  if (layout.garment === 'sweater') {
    steps.push({
      order: order++,
      section: 'Measurements',
      text: `Finished body: waist ${measurements.waistCm} cm, bottom ${measurements.bottomWidthCm} cm, center back length ${measurements.centerBackLengthCm} cm, shoulder full width ${measurements.shoulderFullWidthCm} cm (shoulder seam ${measurements.shoulderSeamCm} cm, shoulder drop ${measurements.shoulderDropCm} cm). Armhole ${measurements.armholeCm} cm, neck ${measurements.neckSizeCm} cm (front drop ${measurements.frontDropCm} cm, back drop ${measurements.backDropCm} cm).${layout.sleeveStyle === 'sleeveless' ? '' : ` Cuff ${measurements.cuffWidthCm} × ${measurements.cuffHeightCm} cm.`}`,
    });
    if (cardigan) {
      const buttons = resolveCardiganButtons(layout);
      steps.push({
        order: order++,
        section: 'Cardigan band & buttons',
        text: `Work button placket ${buttons.placketWidthCm} cm wide (${buttons.placketLengthCm} cm long). Space ${buttons.buttonCount} button${buttons.buttonCount === 1 ? '' : 's'} with ${buttons.buttonGapCm} cm gaps, first button ${buttons.buttonStartCm} cm from bottom hem; buttonhole size ${buttons.buttonholeSizeCm} cm.`,
      });
    }
    if (layout.sleeveStyle === 'sleeveless') {
      steps.push({
        order: order++,
        section: 'Sleeveless armholes',
        text: `Sleeveless finish: no separate sleeve panels. Pick up stitches around each armhole${layout.rib.cuffRows > 0 ? ` and work ${layout.rib.cuffRows} rows of ${ribLabel} ribbing` : ''}; repeat for the second armhole.`,
      });
    } else {
      const sv = resolveSleeveSize(layout);
      const metrics = gaugeMetrics(layout.gauge);
      const sleeveSt = Math.max(8, Math.round(sv.widthCm * metrics.stitchesPerCm));
      const sleeveRows = Math.max(8, Math.round(sv.lengthCm * metrics.rowsPerCm));
      steps.push({
        order: order++,
        section: 'Sleeves (make 2)',
        text: `Work two matching flat sleeve panels ${sv.lengthCm} cm long × ${sv.widthCm} cm wide (~${sleeveSt} st × ${sleeveRows} rows) from cuff to armhole${layout.rib.cuffRows > 0 ? (rolledCuff ? `, beginning with ${layout.rib.cuffRows} rows of stockinette for rolled cuffs that curl naturally` : `, beginning with ${layout.rib.cuffRows} rows of ${ribLabel} cuff ribbing`) : ''}. Mirror shaping for the second sleeve.`,
      });
    }
  }

  steps.push({
    order: order++,
    section: 'Finishing',
    text: `Weave in all ends and block gently to ${grid.actualWidthCm} × ${grid.actualHeightCm} cm.`,
  });

  return {
    title,
    garment: layout.garment,
    frontStyle: layout.garment === 'sweater' ? top.frontStyle : null,
    neckline: layout.garment === 'sweater' ? top.neckline : null,
    hemFinish: layout.garment === 'sweater' ? top.hemFinish : null,
    cuffFinish: layout.garment === 'sweater' ? top.cuffFinish : null,
    finishedSize: {
      widthCm: grid.actualWidthCm,
      heightCm: grid.actualHeightCm,
      cols: grid.cols,
      rows: grid.rows,
    },
    measurements,
    cardiganButtons: cardigan ? resolveCardiganButtons(layout) : null,
    gauge: layout.gauge,
    floatThreshold: layout.floatThreshold,
    materials: exp.yarnList.map((y) => ({
      id: y.id,
      name: y.name,
      hex: y.hex,
      symbol: y.symbol,
      stitches: y.stitches,
      estGrams: y.estGrams,
      estMeters: y.estMeters,
    })),
    assemblyOrder: steps,
    bands: exp.stripes.map((s) => ({
      label: s.label,
      startRow: s.startRow,
      endRow: s.endRow,
      rowCount: s.rowCount,
      hex: s.hex,
    })),
    warnings: composed.warnings,
  };
}

export function garmentInstructionsToMarkdown(ins: GarmentInstructionsDoc): string {
  const lines: string[] = [];
  lines.push(`# ${escapeMarkdown(ins.title)}`);
  lines.push('');
  const garmentLabel = ins.garment === 'sweater' && ins.frontStyle === 'cardigan' ? 'cardigan' : ins.garment;
  lines.push(`- **Garment:** ${escapeMarkdown(garmentLabel)}`);
  lines.push(`- **Finished size:** ${ins.finishedSize.widthCm} × ${ins.finishedSize.heightCm} cm (${ins.finishedSize.cols} st × ${ins.finishedSize.rows} rows)`);
  const m = ins.measurements;
  lines.push(
    `- **Body measurements:** waist ${m.waistCm} cm · bottom ${m.bottomWidthCm} cm · shoulder ${m.shoulderFullWidthCm} cm (seam ${m.shoulderSeamCm} cm, drop ${m.shoulderDropCm} cm) · center back ${m.centerBackLengthCm} cm · armhole ${m.armholeCm} cm · neck ${m.neckSizeCm} cm (front drop ${m.frontDropCm} cm, back drop ${m.backDropCm} cm)`,
  );
  if (ins.garment === 'sweater') {
    lines.push(`- **Cuff:** ${m.cuffWidthCm} × ${m.cuffHeightCm} cm`);
  }
  if (ins.garment === 'sweater' && (ins.hemFinish === 'rolled' || ins.cuffFinish === 'rolled')) {
    lines.push(`- **Edge finishes:** bottom ${ins.hemFinish} · cuffs ${ins.cuffFinish}`);
  }
  if (ins.cardiganButtons) {
    const b = ins.cardiganButtons;
    lines.push(
      `- **Cardigan buttons & placket:** ${b.buttonCount} buttons · gap ${b.buttonGapCm} cm · first ${b.buttonStartCm} cm from hem · buttonhole ${b.buttonholeSizeCm} cm · placket ${b.placketWidthCm} × ${b.placketLengthCm} cm`,
    );
  }
  lines.push(`- **Gauge:** ${ins.gauge.stitches} st × ${ins.gauge.rows} rows per ${ins.gauge.swatchWidthCm} × ${ins.gauge.swatchHeightCm} cm`);
  lines.push(`- **Float warning:** flag colorwork floats longer than ${ins.floatThreshold} stitches`);
  lines.push('');
  lines.push('## Yarn & materials');
  for (const m of ins.materials) {
    const est = m.estGrams !== null ? ` · ~${m.estGrams} g (~${m.estMeters} m)` : '';
    const symbol = String(m.symbol ?? '').replace(/`/g, "'");
    lines.push(`- \`${symbol}\` **${escapeMarkdown(m.name)}** (${escapeMarkdown(m.hex)}): ${m.stitches} st${est}`);
  }
  lines.push('');
  lines.push('## Assembly order');
  for (const step of ins.assemblyOrder) {
    lines.push(`${step.order}. **${escapeMarkdown(step.section)}:** ${escapeMarkdown(step.text)}`);
  }
  if (ins.warnings.length > 0) {
    lines.push('');
    lines.push('## Fit & knitting notes');
    for (const w of ins.warnings) {
      lines.push(`- [${escapeMarkdown(w.severity.toUpperCase())}] ${escapeMarkdown(w.title)} — ${escapeMarkdown(w.detail)}`);
    }
  }
  return lines.join('\n') + '\n';
}

export function garmentInstructionsToText(ins: GarmentInstructionsDoc): string {
  return garmentInstructionsToMarkdown(ins).replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/`/g, '');
}

/** Generate a self-contained offline HTML garment sheet (zero external network dependencies). */
export function renderGarmentOfflineHTML(
  composed: ComposedGarmentCore,
  layout: GarmentLayoutState,
  title = composed.title,
): string {
  const mockupSvg = renderGarmentSVG(composed, layout, { view: 'mockup', width: 640, showTitle: false, showLegend: true });
  const flatSvg = renderGarmentSVG(composed, layout, { view: 'flat', showTitle: false, showLegend: true });
  const ins = generateGarmentInstructions(composed, layout, title);
  const exp = buildGarmentExport(composed, layout, title);

  const yarnRows = exp.yarnList
    .map(
      (y) =>
        `<tr><td><span style="display:inline-block;width:14px;height:14px;border-radius:3px;background:${esc(y.hex)};border:1px solid #999;vertical-align:middle;margin-right:6px;"></span>${esc(y.name)}</td><td><code>${esc(y.hex)}</code></td><td>${y.stitches}</td><td>${y.sharePercent}%</td><td>${y.estGrams !== null ? `${y.estGrams} g` : '—'}</td></tr>`,
    )
    .join('');
  const stepItems = ins.assemblyOrder
    .map((s) => `<li><strong>${esc(s.section)}:</strong> ${esc(s.text)}</li>`)
    .join('');
  const warnItems = ins.warnings
    .map((w) => `<li><strong>[${esc(w.severity.toUpperCase())}] ${esc(w.title)}</strong> — ${esc(w.detail)}</li>`)
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(title)} — Garment Sheet</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 24px; background: #f7f5f0; color: #1c2a2e; }
  .card { background: #fff; border: 1px solid #ddd6c9; border-radius: 10px; padding: 20px; margin-bottom: 18px; max-width: 980px; }
  h1 { margin: 0 0 6px; font-size: 24px; }
  h2 { margin: 0 0 12px; font-size: 16px; }
  .meta { color: #55666b; font-size: 13px; margin-bottom: 12px; }
  svg { max-width: 100%; height: auto; display: block; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #ece7dc; }
  ol, ul { padding-left: 20px; line-height: 1.5; font-size: 14px; }
  @media print { body { background: #fff; padding: 0; } .card { border: none; page-break-inside: avoid; } }
</style>
</head>
<body>
  <div class="card">
    <h1>${esc(title)}</h1>
    <div class="meta">${esc(garmentDisplayName(layout).toUpperCase())} · ${composed.grid.cols} st × ${composed.grid.rows} rows · ${composed.grid.actualWidthCm} × ${composed.grid.actualHeightCm} cm · Gauge ${layout.gauge.stitches} st × ${layout.gauge.rows} rows / ${layout.gauge.swatchWidthCm}×${layout.gauge.swatchHeightCm} cm · Float warn &gt; ${layout.floatThreshold} st</div>
    ${mockupSvg}
  </div>
  <div class="card">
    <h2>Flat stitch chart</h2>
    ${flatSvg}
  </div>
  <div class="card">
    <h2>Yarn list &amp; stitch counts</h2>
    <table><thead><tr><th>Color</th><th>Hex</th><th>Stitches</th><th>Share</th><th>Est. weight</th></tr></thead><tbody>${yarnRows}</tbody></table>
  </div>
  <div class="card">
    <h2>Instructions &amp; assembly</h2>
    <ol>${stepItems}</ol>
  </div>
  ${warnItems ? `<div class="card"><h2>Fit &amp; knitting notes</h2><ul>${warnItems}</ul></div>` : ''}
</body>
</html>`;
}
