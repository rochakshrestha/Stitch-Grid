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
  scaleMotifCells,
  type ChartRecord,
  type GarmentLayoutState,
  type GarmentMotifItem,
  type GarmentPresetZone,
  type GarmentType,
  type MotifPlacementInput,
  type PaletteColor,
} from '@stitchgrid/core';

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

export interface SweaterSeamGuide {
  neckLeftCol: number;
  neckRightCol: number;
  neckDepthRows: number;
  armholeInsetCols: number;
  armholeBottomRow: number;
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
    | { type: 'clamp-motif'; motifId: string }
    | { type: 'move-below-crown'; motifId: string }
    | { type: 'center-motif'; motifId: string }
    | { type: 'clear-overrides' };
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
  /** True if merged motif palette exceeded 64 colors (StitchGrid chart limit). */
  paletteOverflow: boolean;
}

export function makeMotifId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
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

  const sweaterGuides: SweaterSeamGuide | null =
    layout.garment === 'sweater'
      ? {
          neckLeftCol: Math.round((cols * (1 - layout.sweater.neckWidthRatio)) / 2),
          neckRightCol: Math.round((cols * (1 + layout.sweater.neckWidthRatio)) / 2) - 1,
          neckDepthRows: Math.max(2, Math.round(rows * 0.11)),
          armholeInsetCols: Math.max(2, Math.round(cols * 0.08)),
          armholeBottomRow: Math.max(4, Math.round(rows * layout.sweater.armholeDropRatio)),
        }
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

/** Create a starter GarmentLayoutState centered around the active chart. */
export function seedInitialGarmentLayout(sourceDoc: ChartRecord, garment: GarmentType = 'beanie'): GarmentLayoutState {
  const base = defaultGarmentLayout({ garment, gauge: sourceDoc.gauge ?? null });
  const grid = resolveGarmentGrid(base);
  const srcAspect = sourceDoc.width / Math.max(1, sourceDoc.height);
  const maxDefaultW = garment === 'beanie' ? Math.round(grid.cols * 0.28) : Math.round(grid.cols * 0.42);
  const initialW = Math.max(6, Math.min(sourceDoc.width, maxDefaultW));
  const initialH = Math.max(4, Math.min(grid.rows - base.rib.rows - (garment === 'beanie' ? grid.crownRounds : 4), motifHeightForWidth(initialW, srcAspect, grid.cellAspect)));
  const safeH = Math.max(4, initialH);
  const usableBottom = grid.rows - base.rib.rows;
  const usableTop = garment === 'beanie' ? Math.min(usableBottom - safeH, grid.crownRounds + 1) : 2;
  const centeredRow = Math.max(0, Math.round((Math.max(0, usableTop) + Math.max(0, usableBottom - safeH)) / 2));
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
    heightRounds: safeH,
    lockAspect: true,
    repeatX: 1,
    gapCols: 2,
    presetZone: 'center',
    flipX: false,
    flipY: false,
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
    if (layout.garment === 'sweater') {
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
  const seamCrossings: Array<{ motifId: string; label: string; count: number; cells: Array<[number, number]> }> = [];
  const crownOverlaps: Array<{ motifId: string; label: string; count: number; cells: Array<[number, number]> }> = [];

  const ribStartRow = Math.max(0, rows - layout.rib.rows);

  for (const motif of layout.motifs) {
    if (!motif.visible) continue;
    const source = sourcesById[motif.sourceChartId] ?? (motif.sourceChartId === primaryDoc.id ? primaryDoc : null);
    if (!source) continue;

    const remap = source.palette.map((c) => ensureColor(c));
    const rawScaled = buildScaledMotifCells(motif, source);
    const remapped = rawScaled.map((r) => r.map((v) => (v >= 0 && v < remap.length ? remap[v]! : -1)));

    let clipped = 0;
    const seamCells: Array<[number, number]> = [];
    const crownCells: Array<[number, number]> = [];
    const step = motif.widthStitches + motif.gapCols;

    for (let rep = 0; rep < Math.max(1, motif.repeatX); rep++) {
      const startCol = motif.col + rep * step;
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
              // Sweater neckline / armhole seam guide overlap check
              if (layout.garment === 'sweater' && grid.sweaterGuides) {
                const sg = grid.sweaterGuides;
                const inNeck = targetR < sg.neckDepthRows && cIn >= sg.neckLeftCol && cIn <= sg.neckRightCol;
                const inLeftArm = targetR < sg.armholeBottomRow && cIn < sg.armholeInsetCols;
                const inRightArm = targetR < sg.armholeBottomRow && cIn >= cols - sg.armholeInsetCols;
                if (inNeck || inLeftArm || inRightArm) {
                  seamCells.push([targetR, cIn]);
                }
              }
            }
          }
        }
      }
    }

    clippedCounts[motif.id] = clipped;
    if (seamCells.length > 0) {
      seamCrossings.push({ motifId: motif.id, label: motif.label, count: seamCells.length, cells: seamCells.slice(0, 60) });
    }
    if (crownCells.length > 0) {
      crownOverlaps.push({ motifId: motif.id, label: motif.label, count: crownCells.length, cells: crownCells.slice(0, 60) });
    }
  }

  // Fill base grid with index 0 (base yarn) so float calculations see continuous yarn rows
  const baseCells: number[][] = Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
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

  // 2. Finished size drift warning (> 0.5 cm off target)
  const wDrift = Math.abs(grid.deltaWidthCm);
  const hDrift = Math.abs(grid.deltaHeightCm);
  if (wDrift > 0.5 || hDrift > 0.5) {
    const signW = grid.deltaWidthCm > 0 ? '+' : '';
    const signH = grid.deltaHeightCm > 0 ? '+' : '';
    warnings.push({
      id: 'size-drift',
      kind: 'size-drift',
      severity: wDrift > 2 || hDrift > 2 ? 'warn' : 'info',
      title: `Finished size is ${grid.actualWidthCm} × ${grid.actualHeightCm} cm`,
      detail: `Target is ${grid.targetWidthCm} × ${grid.targetHeightCm} cm (${signW}${grid.deltaWidthCm} cm W, ${signH}${grid.deltaHeightCm} cm H). Usually fine with gentle blocking.`,
      fixes:
        layout.gridOverrides.cols !== null || layout.gridOverrides.rows !== null
          ? [{ label: 'Reset to target', action: { type: 'clear-overrides' } }]
          : [],
    });
  }

  // 3. Edge / rib clipping warnings
  for (const motif of layout.motifs) {
    if (!motif.visible) continue;
    const clipped = clippedCounts[motif.id] ?? 0;
    if (clipped > 0) {
      warnings.push({
        id: `clip-${motif.id}`,
        kind: 'clip',
        severity: 'warn',
        title: `“${motif.label}” clips ${clipped} stitch${clipped === 1 ? '' : 'es'}`,
        detail: `Part of this motif extends past the ${layout.wrapX ? 'top, bottom, or ribbed brim' : 'garment panel edge or ribbed hem'}.`,
        motifId: motif.id,
        fixes: [{ label: 'Fit inside', action: { type: 'clamp-motif', motifId: motif.id } }],
      });
    }
  }

  // 4. Sweater neckline / armhole seam crossings
  for (const sc of seamCrossings) {
    warnings.push({
      id: `seam-${sc.motifId}`,
      kind: 'seam',
      severity: 'info',
      title: `“${sc.label}” enters neckline/armhole (${sc.count} st)`,
      detail: 'Stitches cross the shaping guide zone — double-check if shaping will trim part of the motif.',
      motifId: sc.motifId,
      cells: sc.cells,
      fixes: [{ label: 'Center motif', action: { type: 'center-motif', motifId: sc.motifId } }],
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
    pattern: { mode: layout.garment === 'beanie' ? 'round' : 'flat', start: 'right', rowWord: layout.garment === 'beanie' ? 'Rnd' : 'Row' },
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
    paletteOverflow,
  };
}

export { nearestMultiple, ribStitchMultiple };
