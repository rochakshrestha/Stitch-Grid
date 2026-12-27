import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Eye, EyeOff, Grid3x3, Maximize2, Move, Search, ZoomIn, ZoomOut } from 'lucide-react';
import {
  motifHeightForWidth,
  placementColumnSegments,
  type ChartRecord,
  type GarmentLayoutState,
  type GarmentMotifItem,
} from '@stitchgrid/core';
import {
  SWEATER_CONSTRUCTION_OPTIONS,
  raglanLeftColAtRow,
  raglanRightColAtRow,
  setInArmholeInsetAtRow,
  type ComposedGarmentResult,
  type GarmentWarning,
} from '@/lib/garmentStudio';
import type { StudioGarmentMode } from '@/lib/garmentPrefs';
import { cn, contrastText } from '@/lib/utils';

interface GarmentGridCanvasProps {
  layout: GarmentLayoutState;
  garmentMode: StudioGarmentMode;
  composed: ComposedGarmentResult;
  primaryDoc: ChartRecord;
  sourcesById: Record<string, ChartRecord>;
  selectedMotifId: string | null;
  highlightedWarning: GarmentWarning | null;
  onSelectMotif: (id: string | null) => void;
  onUpdateMotif: (id: string, patch: Partial<GarmentMotifItem>, commit?: boolean) => void;
  onPatchLayout?: (patch: Partial<GarmentLayoutState>) => void;
  onBeginDrag?: () => void;
  onClearHighlight?: () => void;
}

const GUTTER_LEFT = 34;
const ZONE_STRIP_H = 22;
const COL_NUM_H = 22;
const GUTTER_TOP = ZONE_STRIP_H + COL_NUM_H;
const MIN_CELL_W = 5;
const MAX_CELL_W = 34;
const LOUPE_RADIUS = 5; // 11x11 stitch window
const LOUPE_CELL = 16;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function makeHatchPattern(ctx: CanvasRenderingContext2D, stroke: string, bg: string): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 10;
  tile.height = 10;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  if (bg) {
    tctx.fillStyle = bg;
    tctx.fillRect(0, 0, 10, 10);
  }
  tctx.strokeStyle = stroke;
  tctx.lineWidth = 1.25;
  tctx.beginPath();
  tctx.moveTo(-2, 10);
  tctx.lineTo(10, -2);
  tctx.moveTo(4, 12);
  tctx.lineTo(12, 4);
  tctx.stroke();
  return ctx.createPattern(tile, 'repeat');
}

function drawBadge(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: 'left' | 'center' | 'right',
  bg: string,
  fg: string,
) {
  ctx.save();
  ctx.font = '700 9px "DM Sans Variable", sans-serif';
  const padX = 5;
  const h = 15;
  const w = ctx.measureText(text).width + padX * 2;
  let bx = x;
  if (align === 'center') bx = x - w / 2;
  else if (align === 'right') bx = x - w;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(bx, y, w, h, 4);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + w / 2, y + h / 2 + 0.5);
  ctx.restore();
}

export function formatMotifScaleDelta(motif: GarmentMotifItem, source: ChartRecord | null): string {
  if (!source) return '';
  const dw = Math.round(((motif.widthStitches - source.width) / Math.max(1, source.width)) * 100);
  const dh = Math.round(((motif.heightRounds - source.height) / Math.max(1, source.height)) * 100);
  if (dw === 0 && dh === 0) return '1:1';
  const signW = dw > 0 ? `+${dw}%` : `${dw}%`;
  const signH = dh > 0 ? `+${dh}%` : `${dh}%`;
  return dw === dh ? `${signW}` : `${signW} W, ${signH} H`;
}

export function GarmentGridCanvas({
  layout,
  garmentMode,
  composed,
  primaryDoc,
  sourcesById,
  selectedMotifId,
  highlightedWarning,
  onSelectMotif,
  onUpdateMotif,
  onPatchLayout,
  onBeginDrag,
  onClearHighlight,
}: GarmentGridCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cellW, setCellW] = useState<number>(12);
  const [hasAutoFit, setHasAutoFit] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [showSymbols, setShowSymbols] = useState(false);
  const [loupeEnabled, setLoupeEnabled] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{
    row: number;
    realCol: number;
    displayRow: number;
    colorName: string;
    colorHex: string;
    motifLabel?: string;
    scaleLabel?: string;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [snappedCenter, setSnappedCenter] = useState(false);

  const dragRef = useRef<{
    mode: 'move' | 'resize';
    motifId: string;
    startClientX: number;
    startClientY: number;
    origCol: number;
    origRow: number;
    origW: number;
    origH: number;
    srcAspect: number;
    lockAspect: boolean;
    moved: boolean;
  } | null>(null);

  const { grid, doc, owner } = composed;
  const shiftCols = layout.wrapX ? mod(Math.round(layout.borShiftCols || 0), grid.cols) : 0;
  const cellH = Math.max(4, Math.round(cellW / grid.cellAspect));
  const boardW = GUTTER_LEFT + grid.cols * cellW;
  const boardH = GUTTER_TOP + grid.rows * cellH;

  const isBackFocused = layout.wrapX && shiftCols > 0 && Math.abs(shiftCols - Math.round(grid.cols / 2)) <= 2;

  const constructionLabel =
    garmentMode === 'sweater'
      ? (SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.label ?? 'Drop shoulder')
      : garmentMode === 'mittens'
        ? 'Mittens / handwarmer'
        : garmentMode === 'free'
          ? 'Free size boundary'
          : null;

  const computeFit = useCallback(() => {
    const el = viewportRef.current;
    const availW = Math.max(260, (el?.clientWidth ?? 720) - 64 - GUTTER_LEFT);
    const availH = Math.max(240, (el?.clientHeight ?? 540) - 88 - GUTTER_TOP);
    const fitByW = availW / Math.max(1, grid.cols);
    const fitByH = (availH / Math.max(1, grid.rows)) * grid.cellAspect;
    return clamp(Math.floor(Math.min(fitByW, fitByH)), MIN_CELL_W, 24);
  }, [grid.cols, grid.rows, grid.cellAspect]);

  useEffect(() => {
    if (hasAutoFit) return;
    setCellW(computeFit());
    setHasAutoFit(true);
  }, [computeFit, hasAutoFit]);

  const highlightRowSet = useMemo(() => new Set(highlightedWarning?.rows ?? []), [highlightedWarning]);
  const highlightCellSet = useMemo(() => {
    const s = new Set<string>();
    for (const [r, c] of highlightedWarning?.cells ?? []) s.add(`${r},${c}`);
    return s;
  }, [highlightedWarning]);

  const selectedMotif = useMemo(
    () => layout.motifs.find((m) => m.id === selectedMotifId) ?? null,
    [layout.motifs, selectedMotifId],
  );

  // Detect motifs that cross the currently displayed wrap edges
  const wrappedEdgeBadges = useMemo(() => {
    if (!layout.wrapX) return [];
    const badges: Array<{ row: number; height: number; label: string; colStart: number }> = [];
    for (const m of layout.motifs) {
      if (!m.visible) continue;
      const step = m.widthStitches + m.gapCols;
      for (let rep = 0; rep < Math.max(1, m.repeatX); rep++) {
        const dispStart = mod(m.col + rep * step - shiftCols, grid.cols);
        if (dispStart > 0 && dispStart + m.widthStitches > grid.cols) {
          badges.push({ row: m.row, height: m.heightRounds, label: m.label, colStart: mod(m.col + rep * step, grid.cols) + 1 });
          break;
        }
      }
    }
    return badges;
  }, [layout.wrapX, layout.motifs, shiftCols, grid.cols]);

  // Draw crisp high-DPI garment stitch grid on a clean neutral canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(boardW * dpr);
    canvas.height = Math.round(boardH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, boardW, boardH);

    // Crisp white canvas background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, boardW, boardH);

    const ox = GUTTER_LEFT;
    const oy = GUTTER_TOP;
    const gridW = grid.cols * cellW;
    const gridH = grid.rows * cellH;

    const realToDispCol = (rc: number) => (layout.wrapX ? mod(rc - shiftCols, grid.cols) : rc);
    const dispToRealCol = (dc: number) => (layout.wrapX ? mod(dc + shiftCols, grid.cols) : dc);

    // 1. Base stitch cells (rotated by shiftCols when wrapX is enabled)
    for (let r = 0; r < grid.rows; r++) {
      const y = oy + r * cellH;
      const row = doc.cells[r];
      for (let dc = 0; dc < grid.cols; dc++) {
        const rc = dispToRealCol(dc);
        const x = ox + dc * cellW;
        const idx = row?.[rc] ?? -1;
        const colDef = idx >= 0 ? doc.palette[idx] : null;
        ctx.fillStyle = colDef?.hex ?? layout.baseYarnHex;
        ctx.fillRect(x, y, cellW, cellH);

        if (showSymbols && cellW >= 13 && cellH >= 13 && idx > 0 && colDef?.symbol) {
          ctx.fillStyle = contrastText(colDef.hex);
          ctx.font = `700 ${Math.max(8, Math.min(12, Math.floor(Math.min(cellW, cellH) * 0.56)))}px "DM Sans Variable", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(colDef.symbol, x + cellW / 2, y + cellH / 2 + 0.5);
        }
      }
    }

    // 1b. Subtle Front vs Back contrast tint when working in the round
    if (showGuides && layout.wrapX) {
      const frontStart = Math.round(grid.cols * 0.25);
      const frontEnd = Math.round(grid.cols * 0.75);
      ctx.save();
      ctx.fillStyle = 'rgba(22, 30, 36, 0.05)';
      for (let dc = 0; dc < grid.cols; dc++) {
        const rc = dispToRealCol(dc);
        const isBack = rc < frontStart || rc >= frontEnd;
        if (isBack) {
          ctx.fillRect(ox + dc * cellW, oy, cellW, gridH);
        }
      }
      ctx.restore();
    }

    // 2. Crisp neutral grid lines (major every 10, minor every 5 in REAL stitch coordinates)
    ctx.lineWidth = 1;
    for (let dc = 0; dc <= grid.cols; dc++) {
      const x = Math.round(ox + dc * cellW) + 0.5;
      const rc = dc === grid.cols ? 0 : dispToRealCol(dc);
      const isMajor = rc % 10 === 0;
      const isMinor = rc % 5 === 0;
      ctx.strokeStyle = isMajor ? 'rgba(22,30,36,0.24)' : isMinor ? 'rgba(22,30,36,0.12)' : 'rgba(22,30,36,0.055)';
      ctx.beginPath();
      ctx.moveTo(x, oy);
      ctx.lineTo(x, oy + gridH);
      ctx.stroke();
    }
    for (let r = 0; r <= grid.rows; r++) {
      const y = Math.round(oy + r * cellH) + 0.5;
      const fromBottom = grid.rows - r;
      const isMajor = fromBottom % 10 === 0;
      const isMinor = fromBottom % 5 === 0;
      ctx.strokeStyle = isMajor ? 'rgba(22,30,36,0.24)' : isMinor ? 'rgba(22,30,36,0.12)' : 'rgba(22,30,36,0.055)';
      ctx.beginPath();
      ctx.moveTo(ox, y);
      ctx.lineTo(ox + gridW, y);
      ctx.stroke();
    }

    // 3. Shaping & knitting zone guides with crisp hatching
    if (showGuides) {
      const coralHatch = makeHatchPattern(ctx, 'rgba(194, 76, 43, 0.34)', 'rgba(224, 96, 60, 0.10)');
      const tealHatch = makeHatchPattern(ctx, 'rgba(24, 88, 83, 0.22)', 'rgba(34, 115, 108, 0.08)');

      // Ribbed brim / hem / cuff zone
      if (layout.rib.rows > 0) {
        const ribY = oy + Math.max(0, grid.rows - layout.rib.rows) * cellH;
        const ribH = Math.min(grid.rows, layout.rib.rows) * cellH;
        ctx.save();
        ctx.fillStyle = tealHatch ?? 'rgba(34, 115, 108, 0.09)';
        ctx.fillRect(ox, ribY, gridW, ribH);
        ctx.strokeStyle = 'rgba(24, 88, 83, 0.65)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ox, ribY + 0.5);
        ctx.lineTo(ox + gridW, ribY + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        if (ribH >= 15) {
          drawBadge(ctx, `${layout.rib.type.replace('x', '×')} rib · ${layout.rib.rows} rnds`, ox + 6, ribY + 3, 'left', 'rgba(24,88,83,0.9)', '#ffffff');
        }
        ctx.restore();
      }

      // Beanie crown decrease zone
      if (garmentMode === 'beanie' && layout.beanie.showCrownZone && grid.crownRounds > 0) {
        const crownH = grid.crownRounds * cellH;
        ctx.save();
        ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.12)';
        ctx.fillRect(ox, oy, gridW, crownH);
        ctx.strokeStyle = 'rgba(194, 76, 43, 0.5)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1.25;
        const wedges = Math.max(4, layout.beanie.crownWedges);
        for (let w = 0; w < wedges; w++) {
          const rc = (w / wedges) * grid.cols;
          const dc = layout.wrapX ? mod(rc - shiftCols, grid.cols) : rc;
          const wx = ox + dc * cellW;
          ctx.beginPath();
          ctx.moveTo(wx, oy);
          ctx.lineTo(wx, oy + crownH);
          ctx.stroke();
        }
        ctx.strokeStyle = '#c24c2b';
        ctx.setLineDash([5, 3]);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ox, oy + crownH + 0.5);
        ctx.lineTo(ox + gridW, oy + crownH + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        if (crownH >= 16) {
          drawBadge(ctx, `Crown decreases · ${grid.crownRounds} rnds · ${wedges} wedges`, ox + 6, oy + 4, 'left', 'rgba(194,76,43,0.92)', '#ffffff');
        }
        ctx.restore();
      }

      // Mittens / Handwarmer thumb gusset & top rib trim guide
      if (garmentMode === 'mittens') {
        const trimH = Math.max(2, Math.round(grid.rows * 0.08)) * cellH;
        const gussetTop = Math.round(grid.rows * 0.38) * cellH;
        const gussetH = Math.round(grid.rows * 0.28) * cellH;
        const gussetW = Math.max(3, Math.round(grid.cols * 0.22)) * cellW;
        const gussetX = ox + Math.round(grid.cols * 0.62) * cellW;

        ctx.save();
        ctx.fillStyle = tealHatch ?? 'rgba(34, 115, 108, 0.08)';
        ctx.fillRect(ox, oy, gridW, trimH);
        ctx.strokeStyle = 'rgba(24, 88, 83, 0.65)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ox, oy + trimH + 0.5);
        ctx.lineTo(ox + gridW, oy + trimH + 0.5);
        ctx.stroke();
        if (trimH >= 14) {
          drawBadge(ctx, 'Top trim', ox + 6, oy + 3, 'left', 'rgba(24,88,83,0.88)', '#ffffff');
        }

        // Thumb gusset marker window
        ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.12)';
        ctx.strokeStyle = '#c24c2b';
        ctx.lineWidth = 1.75;
        ctx.setLineDash([4, 3]);
        ctx.fillRect(gussetX, oy + gussetTop, Math.min(gussetW, ox + gridW - gussetX), gussetH);
        ctx.strokeRect(gussetX, oy + gussetTop, Math.min(gussetW, ox + gridW - gussetX), gussetH);
        ctx.setLineDash([]);
        if (gussetH >= 20) {
          drawBadge(ctx, 'Thumb gusset', gussetX + Math.min(gussetW, ox + gridW - gussetX) / 2, oy + gussetTop + 4, 'center', 'rgba(194,76,43,0.9)', '#ffffff');
        }
        ctx.restore();
      }

      // Free size explicit boundary outline
      if (garmentMode === 'free') {
        ctx.save();
        ctx.strokeStyle = '#185853';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(ox + 1.25, oy + 1.25, gridW - 2.5, gridH - 2.5);
        drawBadge(ctx, `Boundary ${grid.actualWidthCm}×${grid.actualHeightCm} cm`, ox + 8, oy + 6, 'left', 'rgba(24,88,83,0.9)', '#ffffff');
        ctx.restore();
      }

      // Sweater construction-specific shaping guides
      if (garmentMode === 'sweater' && layout.sweater.showSeamGuides && grid.sweaterGuides) {
        const sg = grid.sweaterGuides;
        ctx.save();

        const drawNeckline = () => {
          const nx = ox + sg.neckLeftCol * cellW;
          const nw = Math.max(1, sg.neckRightCol - sg.neckLeftCol + 1) * cellW;
          const nh = sg.neckDepthRows * cellH;
          ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.14)';
          ctx.strokeStyle = '#c24c2b';
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 2;
          ctx.fillRect(nx, oy, nw, nh);
          ctx.strokeRect(nx, oy, nw, nh);
          ctx.setLineDash([]);
          if (nh >= 15 && nw >= 48) {
            drawBadge(ctx, 'Neckline', nx + nw / 2, oy + 4, 'center', 'rgba(194,76,43,0.92)', '#ffffff');
          }
        };

        if (sg.construction === 'raglan') {
          const armH = sg.armholeBottomRow * cellH;
          ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.14)';
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          ctx.lineTo(ox + sg.neckLeftCol * cellW, oy);
          ctx.lineTo(ox + sg.armholeInsetCols * cellW, oy + armH);
          ctx.lineTo(ox, oy + armH);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(ox + gridW, oy);
          ctx.lineTo(ox + (sg.neckRightCol + 1) * cellW, oy);
          ctx.lineTo(ox + (grid.cols - sg.armholeInsetCols) * cellW, oy + armH);
          ctx.lineTo(ox + gridW, oy + armH);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = '#c24c2b';
          ctx.lineWidth = 2.25;
          ctx.setLineDash([6, 3]);
          ctx.beginPath();
          ctx.moveTo(ox + raglanLeftColAtRow(0, sg) * cellW, oy);
          ctx.lineTo(ox + raglanLeftColAtRow(sg.armholeBottomRow, sg) * cellW, oy + armH);
          ctx.moveTo(ox + raglanRightColAtRow(0, grid.cols, sg) * cellW, oy);
          ctx.lineTo(ox + raglanRightColAtRow(sg.armholeBottomRow, grid.cols, sg) * cellW, oy + armH);
          ctx.stroke();

          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(194, 76, 43, 0.55)';
          ctx.beginPath();
          ctx.moveTo(ox, oy + armH);
          ctx.lineTo(ox + sg.armholeInsetCols * cellW, oy + armH);
          ctx.moveTo(ox + (grid.cols - sg.armholeInsetCols) * cellW, oy + armH);
          ctx.lineTo(ox + gridW, oy + armH);
          ctx.stroke();
          ctx.setLineDash([]);

          drawNeckline();
          if (armH >= 36) {
            drawBadge(ctx, 'Raglan', ox + 6, oy + 6, 'left', 'rgba(194,76,43,0.92)', '#ffffff');
            drawBadge(ctx, 'Raglan', ox + gridW - 6, oy + 6, 'right', 'rgba(194,76,43,0.92)', '#ffffff');
          }
        } else if (sg.construction === 'set-in') {
          const armH = sg.armholeBottomRow * cellH;
          const steps = Math.max(4, sg.armholeBottomRow);
          ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.14)';
          ctx.strokeStyle = '#c24c2b';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          for (let i = 0; i <= steps; i++) {
            const inset = setInArmholeInsetAtRow(i, sg);
            ctx.lineTo(ox + inset * cellW, oy + i * cellH);
          }
          ctx.lineTo(ox, oy + armH);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(ox + gridW, oy);
          for (let i = 0; i <= steps; i++) {
            const inset = setInArmholeInsetAtRow(i, sg);
            ctx.lineTo(ox + (grid.cols - inset) * cellW, oy + i * cellH);
          }
          ctx.lineTo(ox + gridW, oy + armH);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          const shY = oy + sg.shoulderSlopeRows * cellH;
          ctx.strokeStyle = 'rgba(194, 76, 43, 0.85)';
          ctx.lineWidth = 1.75;
          ctx.beginPath();
          ctx.moveTo(ox + setInArmholeInsetAtRow(0, sg) * cellW, shY);
          ctx.lineTo(ox + sg.neckLeftCol * cellW, oy + 1);
          ctx.moveTo(ox + (grid.cols - setInArmholeInsetAtRow(0, sg)) * cellW, shY);
          ctx.lineTo(ox + (sg.neckRightCol + 1) * cellW, oy + 1);
          ctx.stroke();
          ctx.setLineDash([]);

          drawNeckline();
          if (armH >= 36) {
            drawBadge(ctx, 'Set-in', ox + 6, oy + armH - 20, 'left', 'rgba(194,76,43,0.92)', '#ffffff');
            drawBadge(ctx, 'Set-in', ox + gridW - 6, oy + armH - 20, 'right', 'rgba(194,76,43,0.92)', '#ffffff');
          }
        } else if (sg.construction === 'yoke') {
          const yokeH = sg.yokeBottomRow * cellH;
          ctx.fillStyle = 'rgba(224, 96, 60, 0.08)';
          ctx.fillRect(ox, oy, gridW, yokeH);
          ctx.strokeStyle = '#c24c2b';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 3]);
          ctx.beginPath();
          ctx.moveTo(ox, oy + yokeH + 0.5);
          ctx.lineTo(ox + gridW, oy + yokeH + 0.5);
          ctx.stroke();
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(194, 76, 43, 0.7)';
          ctx.setLineDash([3, 3]);
          for (const dr of sg.yokeDecreaseRows) {
            const dy = oy + (dr + 0.5) * cellH;
            ctx.beginPath();
            ctx.moveTo(ox, dy);
            ctx.lineTo(ox + gridW, dy);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          drawNeckline();
          if (yokeH >= 24) {
            drawBadge(ctx, 'Circular yoke decreases', ox + 6, oy + yokeH - 18, 'left', 'rgba(194,76,43,0.92)', '#ffffff');
          }
        } else {
          const notchRows = Math.max(2, Math.round(sg.armholeBottomRow * 0.35));
          const nw = Math.max(2, Math.round(sg.armholeInsetCols * 0.65)) * cellW;
          const nh = notchRows * cellH;
          ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.14)';
          ctx.strokeStyle = '#c24c2b';
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.75;
          ctx.fillRect(ox, oy, nw, nh);
          ctx.strokeRect(ox, oy, nw, nh);
          ctx.fillRect(ox + gridW - nw, oy, nw, nh);
          ctx.strokeRect(ox + gridW - nw, oy, nw, nh);

          ctx.setLineDash([]);
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(194, 76, 43, 0.72)';
          ctx.beginPath();
          ctx.moveTo(ox, oy + 1.5);
          ctx.lineTo(ox + sg.neckLeftCol * cellW, oy + 1.5);
          ctx.moveTo(ox + (sg.neckRightCol + 1) * cellW, oy + 1.5);
          ctx.lineTo(ox + gridW, oy + 1.5);
          ctx.stroke();

          const dropY = oy + sg.armholeBottomRow * cellH;
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1.5;
          ctx.strokeStyle = 'rgba(194, 76, 43, 0.45)';
          ctx.beginPath();
          ctx.moveTo(ox, dropY);
          ctx.lineTo(ox + nw * 1.4, dropY);
          ctx.moveTo(ox + gridW - nw * 1.4, dropY);
          ctx.lineTo(ox + gridW, dropY);
          ctx.stroke();
          ctx.setLineDash([]);

          drawNeckline();
          if (sg.armholeBottomRow * cellH >= 24) {
            drawBadge(ctx, 'Drop shoulder', ox + 6, oy + 6, 'left', 'rgba(194,76,43,0.92)', '#ffffff');
          }
        }

        ctx.restore();
      }
    }

    // 4. Warning highlight overlays (clicked warning row/cells)
    if (highlightRowSet.size > 0) {
      ctx.save();
      for (const r of highlightRowSet) {
        if (r < 0 || r >= grid.rows) continue;
        ctx.fillStyle = 'rgba(245, 201, 91, 0.34)';
        ctx.fillRect(ox, oy + r * cellH, gridW, cellH);
        ctx.strokeStyle = 'rgba(194, 76, 43, 0.78)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ox + 0.5, oy + r * cellH + 0.5, gridW - 1, cellH - 1);
      }
      ctx.restore();
    }
    if (highlightCellSet.size > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(224, 96, 60, 0.38)';
      ctx.strokeStyle = 'rgba(194, 76, 43, 0.92)';
      ctx.lineWidth = 1.25;
      for (const key of highlightCellSet) {
        const [rs, cs] = key.split(',');
        const r = Number(rs);
        const rc = Number(cs);
        if (r < 0 || r >= grid.rows || rc < 0 || rc >= grid.cols) continue;
        const dc = realToDispCol(rc);
        ctx.fillRect(ox + dc * cellW, oy + r * cellH, cellW, cellH);
        ctx.strokeRect(ox + dc * cellW + 0.5, oy + r * cellH + 0.5, cellW - 1, cellH - 1);
      }
      ctx.restore();
    }

    // 5. High-contrast structural seams & fold lines
    ctx.save();
    if (layout.wrapX) {
      const leftSideDisp = realToDispCol(Math.round(grid.cols * 0.25));
      const rightSideDisp = realToDispCol(Math.round(grid.cols * 0.75));
      ctx.strokeStyle = 'rgba(24, 88, 83, 0.52)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      for (const dc of [leftSideDisp, rightSideDisp]) {
        const x = ox + dc * cellW + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, oy);
        ctx.lineTo(x, oy + gridH);
        ctx.stroke();
      }

      const cfDisp = realToDispCol(Math.floor(grid.cols / 2));
      ctx.strokeStyle = 'rgba(24, 88, 83, 0.3)';
      ctx.setLineDash([3, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox + cfDisp * cellW + 0.5, oy);
      ctx.lineTo(ox + cfDisp * cellW + 0.5, oy + gridH);
      ctx.stroke();

      const borDisp = realToDispCol(0);
      const drawBorLine = (x: number) => {
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x, oy);
        ctx.lineTo(x, oy + gridH);
        ctx.stroke();

        ctx.strokeStyle = '#c24c2b';
        ctx.lineWidth = 2.25;
        ctx.setLineDash([7, 4]);
        ctx.beginPath();
        ctx.moveTo(x, oy);
        ctx.lineTo(x, oy + gridH);
        ctx.stroke();
      };

      if (borDisp === 0) {
        drawBorLine(ox + 1);
        drawBorLine(ox + gridW - 1);
      } else {
        drawBorLine(ox + borDisp * cellW);
      }
      ctx.setLineDash([]);
    } else {
      const midCol = Math.floor(grid.cols / 2);
      ctx.strokeStyle = 'rgba(24, 88, 83, 0.42)';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(ox + midCol * cellW + 0.5, oy);
      ctx.lineTo(ox + midCol * cellW + 0.5, oy + gridH);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = '#161e24';
      ctx.lineWidth = 2.25;
      ctx.beginPath();
      ctx.moveTo(ox + 1, oy);
      ctx.lineTo(ox + 1, oy + gridH);
      ctx.moveTo(ox + gridW - 1, oy);
      ctx.lineTo(ox + gridW - 1, oy + gridH);
      ctx.stroke();
    }
    ctx.restore();

    // 6. Selected motif outline(s) including wrapped horizontal copies
    if (selectedMotif && selectedMotif.visible) {
      const step = selectedMotif.widthStitches + selectedMotif.gapCols;
      const topY = oy + selectedMotif.row * cellH;
      const hPx = selectedMotif.heightRounds * cellH;

      ctx.save();
      for (let rep = 0; rep < Math.max(1, selectedMotif.repeatX); rep++) {
        const rawCol = selectedMotif.col + rep * step;
        const dispRawCol = layout.wrapX ? rawCol - shiftCols : rawCol;
        const segments = layout.wrapX
          ? placementColumnSegments(dispRawCol, selectedMotif.widthStitches, grid.cols)
          : (() => {
              const start = Math.max(0, dispRawCol);
              const end = Math.min(grid.cols, dispRawCol + selectedMotif.widthStitches);
              return end > start ? [{ startCol: start, width: end - start }] : [];
            })();

        for (const seg of segments) {
          const sx = ox + seg.startCol * cellW;
          const sw = seg.width * cellW;
          const visTop = Math.max(oy, topY);
          const visBot = Math.min(oy + gridH, topY + hPx);
          if (visBot <= visTop) continue;
          ctx.strokeStyle = rep === 0 ? '#161e24' : 'rgba(22,30,36,0.48)';
          ctx.lineWidth = rep === 0 ? 2 : 1.25;
          ctx.setLineDash(rep === 0 ? [] : [4, 3]);
          ctx.strokeRect(sx + 0.5, visTop + 0.5, sw - 1, visBot - visTop - 1);

          ctx.strokeStyle = rep === 0 ? '#e0603c' : 'rgba(224,96,60,0.6)';
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeRect(sx + 2, visTop + 2, Math.max(0, sw - 4), Math.max(0, visBot - visTop - 4));
        }
      }

      const rawLeft = ox + (layout.wrapX ? selectedMotif.col - shiftCols : selectedMotif.col) * cellW;
      const rawW = selectedMotif.widthStitches * cellW;
      if (
        selectedMotif.row < 0 ||
        selectedMotif.row + selectedMotif.heightRounds > grid.rows ||
        (!layout.wrapX && (selectedMotif.col < 0 || selectedMotif.col + selectedMotif.widthStitches > grid.cols))
      ) {
        ctx.strokeStyle = 'rgba(224,96,60,0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(
          Math.max(0, rawLeft),
          Math.max(0, topY),
          Math.min(boardW, rawLeft + rawW) - Math.max(0, rawLeft),
          Math.min(boardH, topY + hPx) - Math.max(0, topY),
        );
      }

      if (!selectedMotif.locked) {
        const handleCol = layout.wrapX
          ? mod(selectedMotif.col + selectedMotif.widthStitches - shiftCols, grid.cols) || grid.cols
          : selectedMotif.col + selectedMotif.widthStitches;
        const hx = clamp(ox + handleCol * cellW, ox + 8, ox + gridW - 4);
        const hy = clamp(topY + hPx, oy + 8, oy + gridH - 4);
        ctx.setLineDash([]);
        ctx.fillStyle = '#e0603c';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6b. Wrap indicator badges
    if (wrappedEdgeBadges.length > 0 && gridW >= 180) {
      for (const b of wrappedEdgeBadges.slice(0, 3)) {
        const by = clamp(oy + (b.row + b.height / 2) * cellH - 7, oy + 4, oy + gridH - 20);
        drawBadge(ctx, '↪ wraps', ox + 4, by, 'left', 'rgba(22,30,36,0.9)', '#ffffff');
        drawBadge(ctx, '↩ wraps', ox + gridW - 4, by, 'right', 'rgba(22,30,36,0.9)', '#ffffff');
      }
    }

    // Center alignment snap guide
    if (snappedCenter) {
      const centerDisp = realToDispCol(Math.floor(grid.cols / 2));
      const centerX = ox + centerDisp * cellW;
      ctx.save();
      ctx.strokeStyle = 'rgba(24, 128, 118, 0.9)';
      ctx.lineWidth = 1.75;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(centerX, oy);
      ctx.lineTo(centerX, oy + gridH);
      ctx.stroke();
      ctx.setLineDash([]);
      drawBadge(ctx, 'Centered', centerX, oy + 4, 'center', '#185853', '#ffffff');
      ctx.restore();
    }

    // 7. Zone header strip + numbered gutters (crisp neutral studio styling)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, ox, boardH);
    ctx.fillRect(0, 0, boardW, oy);

    if (layout.wrapX) {
      const frontStart = Math.round(grid.cols * 0.25);
      const frontEnd = Math.round(grid.cols * 0.75);
      for (let dc = 0; dc < grid.cols; dc++) {
        const rc = dispToRealCol(dc);
        const isFront = rc >= frontStart && rc < frontEnd;
        ctx.fillStyle = isFront ? '#e6f3f1' : '#f1f3f5';
        ctx.fillRect(ox + dc * cellW, 0, cellW, ZONE_STRIP_H);
      }
      const borDisp = realToDispCol(0);
      const lSideDisp = realToDispCol(frontStart);
      const cfDisp = realToDispCol(Math.floor(grid.cols / 2));
      const rSideDisp = realToDispCol(frontEnd);

      const drawZoneLabel = (text: string, dc: number, color: string, bold = false) => {
        const x = ox + dc * cellW;
        let align: CanvasTextAlign = 'center';
        let tx = x;
        if (dc <= 1) {
          align = 'left';
          tx = ox + 5;
        } else if (dc >= grid.cols - 1) {
          align = 'right';
          tx = ox + gridW - 5;
        }
        ctx.fillStyle = color;
        ctx.font = `${bold ? '800' : '700'} 9px "DM Sans Variable", sans-serif`;
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, tx, ZONE_STRIP_H / 2 + 0.5);
      };

      if (gridW >= 240) {
        drawZoneLabel('BOR / BACK', borDisp, '#c24c2b', true);
        if (Math.abs(lSideDisp - borDisp) > 4) drawZoneLabel('L SIDE', lSideDisp, '#185853');
        if (Math.abs(cfDisp - borDisp) > 4) drawZoneLabel('FRONT', cfDisp, '#185853', true);
        if (Math.abs(rSideDisp - borDisp) > 4) drawZoneLabel('R SIDE', rSideDisp, '#185853');
      } else {
        drawZoneLabel('BOR', borDisp, '#c24c2b', true);
        drawZoneLabel('FRONT', cfDisp, '#185853', true);
      }
    } else {
      ctx.fillStyle = '#e6f3f1';
      ctx.fillRect(ox, 0, gridW, ZONE_STRIP_H);
      ctx.fillStyle = '#185853';
      ctx.font = '700 9px "DM Sans Variable", sans-serif';
      ctx.textBaseline = 'middle';
      if (garmentMode === 'free') {
        ctx.textAlign = 'left';
        ctx.fillText('LEFT EDGE', ox + 6, ZONE_STRIP_H / 2 + 0.5);
        ctx.textAlign = 'center';
        ctx.fillText(`${grid.actualWidthCm} × ${grid.actualHeightCm} CM PANEL`, ox + gridW / 2, ZONE_STRIP_H / 2 + 0.5);
        ctx.textAlign = 'right';
        ctx.fillText('RIGHT EDGE', ox + gridW - 6, ZONE_STRIP_H / 2 + 0.5);
      } else {
        ctx.textAlign = 'left';
        ctx.fillText('L SEAM', ox + 6, ZONE_STRIP_H / 2 + 0.5);
        ctx.textAlign = 'center';
        ctx.fillText('CENTER FRONT', ox + gridW / 2, ZONE_STRIP_H / 2 + 0.5);
        ctx.textAlign = 'right';
        ctx.fillText('R SEAM', ox + gridW - 6, ZONE_STRIP_H / 2 + 0.5);
      }
    }

    // Hairline gutter dividers
    ctx.strokeStyle = '#dde1e7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox, ZONE_STRIP_H + 0.5);
    ctx.lineTo(boardW, ZONE_STRIP_H + 0.5);
    ctx.moveTo(ox + 0.5, 0);
    ctx.lineTo(ox + 0.5, boardH);
    ctx.moveTo(0, oy + 0.5);
    ctx.lineTo(boardW, oy + 0.5);
    ctx.stroke();

    // Column labels
    ctx.font = '600 9px "DM Sans Variable", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const colEvery = cellW >= 18 ? 1 : cellW >= 9 ? 5 : 10;
    for (let dc = 0; dc < grid.cols; dc++) {
      const rc = dispToRealCol(dc);
      const num = rc + 1;
      if (num === 1 || num === grid.cols || num % colEvery === 0) {
        ctx.fillStyle = num === 1 ? '#c24c2b' : '#667085';
        ctx.fillText(String(num), ox + dc * cellW + cellW / 2, ZONE_STRIP_H + COL_NUM_H / 2);
      }
    }

    // Row labels (bottom-up knitting numbering)
    ctx.textAlign = 'right';
    const rowEvery = cellH >= 15 ? 1 : cellH >= 8 ? 5 : 10;
    for (let r = 0; r < grid.rows; r++) {
      const rndNum = grid.rows - r;
      if (rndNum === 1 || rndNum === grid.rows || rndNum % rowEvery === 0) {
        ctx.fillStyle = highlightRowSet.has(r) ? '#c24c2b' : '#667085';
        ctx.fillText(String(rndNum), ox - 5, oy + r * cellH + cellH / 2);
      }
    }
  }, [
    boardW,
    boardH,
    cellW,
    cellH,
    doc,
    grid,
    layout,
    garmentMode,
    selectedMotif,
    showGuides,
    showSymbols,
    highlightRowSet,
    highlightCellSet,
    snappedCenter,
    shiftCols,
    wrappedEdgeBadges,
  ]);

  const pointToCell = useCallback(
    (clientX: number, clientY: number): { row: number; dispCol: number; realCol: number; x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const dispCol = Math.floor((x - GUTTER_LEFT) / cellW);
      const row = Math.floor((y - GUTTER_TOP) / cellH);
      const realCol = layout.wrapX ? mod(dispCol + shiftCols, grid.cols) : dispCol;
      return { row, dispCol, realCol, x, y };
    },
    [cellW, cellH, layout.wrapX, shiftCols, grid.cols],
  );

  const isOverResizeHandle = useCallback(
    (x: number, y: number): boolean => {
      if (!selectedMotif || !selectedMotif.visible || selectedMotif.locked) return false;
      const handleCol = layout.wrapX
        ? mod(selectedMotif.col + selectedMotif.widthStitches - shiftCols, grid.cols) || grid.cols
        : selectedMotif.col + selectedMotif.widthStitches;
      const hx = clamp(GUTTER_LEFT + handleCol * cellW, GUTTER_LEFT + 8, GUTTER_LEFT + grid.cols * cellW - 4);
      const hy = clamp(GUTTER_TOP + (selectedMotif.row + selectedMotif.heightRounds) * cellH, GUTTER_TOP + 8, GUTTER_TOP + grid.rows * cellH - 4);
      return Math.hypot(x - hx, y - hy) <= 12;
    },
    [selectedMotif, layout.wrapX, shiftCols, grid.cols, grid.rows, cellW, cellH],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = pointToCell(e.clientX, e.clientY);
    if (!pt) return;
    onClearHighlight?.();

    if (selectedMotif && isOverResizeHandle(pt.x, pt.y)) {
      const src = sourcesById[selectedMotif.sourceChartId] ?? (selectedMotif.sourceChartId === primaryDoc.id ? primaryDoc : null);
      const srcAspect = src ? src.width / Math.max(1, src.height) : selectedMotif.widthStitches / Math.max(1, selectedMotif.heightRounds);
      e.currentTarget.setPointerCapture(e.pointerId);
      onBeginDrag?.();
      dragRef.current = {
        mode: 'resize',
        motifId: selectedMotif.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origCol: selectedMotif.col,
        origRow: selectedMotif.row,
        origW: selectedMotif.widthStitches,
        origH: selectedMotif.heightRounds,
        srcAspect,
        lockAspect: selectedMotif.lockAspect,
        moved: false,
      };
      return;
    }

    if (pt.row < 0 || pt.row >= grid.rows || pt.dispCol < 0 || pt.dispCol >= grid.cols) return;

    let hitId = owner[pt.row]?.[pt.realCol] ?? null;
    if (!hitId) {
      for (let i = layout.motifs.length - 1; i >= 0; i--) {
        const m = layout.motifs[i]!;
        if (!m.visible) continue;
        if (pt.row < m.row || pt.row >= m.row + m.heightRounds) continue;
        const step = m.widthStitches + m.gapCols;
        for (let rep = 0; rep < Math.max(1, m.repeatX); rep++) {
          const segs = layout.wrapX
            ? placementColumnSegments(m.col + rep * step, m.widthStitches, grid.cols)
            : [{ startCol: m.col + rep * step, width: m.widthStitches }];
          if (segs.some((seg) => pt.realCol >= seg.startCol && pt.realCol < seg.startCol + seg.width)) {
            hitId = m.id;
            break;
          }
        }
        if (hitId) break;
      }
    }

    onSelectMotif(hitId);
    if (!hitId) return;
    const hitMotif = layout.motifs.find((m) => m.id === hitId);
    if (!hitMotif || hitMotif.locked) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    onBeginDrag?.();
    dragRef.current = {
      mode: 'move',
      motifId: hitMotif.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origCol: hitMotif.col,
      origRow: hitMotif.row,
      origW: hitMotif.widthStitches,
      origH: hitMotif.heightRounds,
      srcAspect: 1,
      lockAspect: hitMotif.lockAspect,
      moved: false,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pt = pointToCell(e.clientX, e.clientY);
    if (pt && pt.row >= 0 && pt.row < grid.rows && pt.dispCol >= 0 && pt.dispCol < grid.cols) {
      const mId = owner[pt.row]?.[pt.realCol];
      const hitMotif = mId ? layout.motifs.find((m) => m.id === mId) : undefined;
      const src = hitMotif
        ? (sourcesById[hitMotif.sourceChartId] ?? (hitMotif.sourceChartId === primaryDoc.id ? primaryDoc : null))
        : null;
      const cIdx = doc.cells[pt.row]?.[pt.realCol] ?? 0;
      const colDef = doc.palette[cIdx];
      setHoverInfo({
        row: pt.row,
        realCol: pt.realCol,
        displayRow: grid.rows - pt.row,
        colorName: colDef?.name ?? 'Base yarn',
        colorHex: colDef?.hex ?? layout.baseYarnHex,
        motifLabel: hitMotif?.label,
        scaleLabel: hitMotif ? formatMotifScaleDelta(hitMotif, src) : undefined,
        clientX: e.clientX,
        clientY: e.clientY,
      });
    } else {
      setHoverInfo(null);
    }

    const drag = dragRef.current;
    if (!drag) return;
    const dxCols = Math.round((e.clientX - drag.startClientX) / cellW);
    const dyRows = Math.round((e.clientY - drag.startClientY) / cellH);
    if (dxCols === 0 && dyRows === 0 && !drag.moved) return;
    drag.moved = true;

    if (drag.mode === 'move') {
      let nextCol = drag.origCol + dxCols;
      const movingMotif = layout.motifs.find((m) => m.id === drag.motifId);
      const span = movingMotif
        ? movingMotif.repeatX * movingMotif.widthStitches + Math.max(0, movingMotif.repeatX - 1) * movingMotif.gapCols
        : drag.origW;
      const centeredCol = Math.round((grid.cols - span) / 2);
      if (Math.abs(nextCol - centeredCol) <= 1) {
        nextCol = centeredCol;
        setSnappedCenter(true);
      } else {
        setSnappedCenter(false);
      }
      if (layout.wrapX) {
        nextCol = mod(nextCol, grid.cols);
      }
      const nextRow = drag.origRow + dyRows;
      onUpdateMotif(drag.motifId, { col: nextCol, row: nextRow, presetZone: 'custom' }, false);
    } else {
      setSnappedCenter(false);
      const nextW = clamp(drag.origW + dxCols, 2, Math.max(grid.cols, 200));
      const nextH = drag.lockAspect
        ? clamp(motifHeightForWidth(nextW, drag.srcAspect, grid.cellAspect), 2, Math.max(grid.rows, 200))
        : clamp(drag.origH + dyRows, 2, Math.max(grid.rows, 200));
      onUpdateMotif(drag.motifId, { widthStitches: nextW, heightRounds: nextH, presetZone: 'custom' }, false);
    }
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    setSnappedCenter(false);
    if (!drag) return;
    dragRef.current = null;
    if (drag.moved) {
      onUpdateMotif(drag.motifId, {}, true);
    }
  };

  const loupeGridSize = LOUPE_RADIUS * 2 + 1;
  const loupeLeft = hoverInfo
    ? (typeof window !== 'undefined' && hoverInfo.clientX + 24 + loupeGridSize * LOUPE_CELL + 24 > window.innerWidth
        ? hoverInfo.clientX - loupeGridSize * LOUPE_CELL - 32
        : hoverInfo.clientX + 22)
    : 0;
  const loupeTop = hoverInfo
    ? Math.max(12, Math.min(typeof window !== 'undefined' ? window.innerHeight - loupeGridSize * LOUPE_CELL - 64 : 600, hoverInfo.clientY - 70))
    : 0;

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#f4f5f7]">
      {/* Crisp white studio canvas toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e7ec] bg-white px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[#667085] tabular-nums">
          <span className="font-semibold text-[#161e24]">
            {grid.cols} st × {grid.rows} {garmentMode === 'beanie' || garmentMode === 'mittens' ? 'rnds' : 'rows'}
          </span>
          {constructionLabel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-teal-dark">{constructionLabel}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>
            {grid.actualWidthCm} × {grid.actualHeightCm} cm
          </span>
          {hoverInfo && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#161e24]">
                {garmentMode === 'beanie' || garmentMode === 'mittens' ? 'Rnd' : 'Row'} {hoverInfo.displayRow}, St {hoverInfo.realCol + 1}
                {hoverInfo.motifLabel ? ` · ${hoverInfo.motifLabel}` : ''}
                {hoverInfo.scaleLabel ? ` (${hoverInfo.scaleLabel})` : ''}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {layout.wrapX && onPatchLayout && (
            <div className="flex rounded-lg bg-[#f2f4f7] p-0.5" role="group" aria-label="Center view">
              <button
                type="button"
                onClick={() => onPatchLayout({ borShiftCols: 0 })}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[10.5px] font-semibold transition whitespace-nowrap',
                  !isBackFocused && shiftCols === 0 ? 'bg-white text-[#161e24] shadow-sm' : 'text-[#667085] hover:text-[#161e24]',
                )}
                title="Keep Beginning of Round (back seam) at left/right edges"
              >
                Front
              </button>
              <button
                type="button"
                onClick={() => onPatchLayout({ borShiftCols: Math.round(grid.cols / 2) })}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[10.5px] font-semibold transition whitespace-nowrap',
                  isBackFocused ? 'bg-[#161e24] text-white shadow-sm' : 'text-[#667085] hover:text-[#161e24]',
                )}
                title="Bring Beginning of Round (back seam) into the center to inspect wraps"
              >
                Back seam
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setLoupeEnabled((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition whitespace-nowrap',
              loupeEnabled ? 'border-[#161e24] bg-[#161e24] text-white' : 'border-[#e4e7ec] bg-white text-[#475467] hover:border-[#cfd4dc] hover:text-[#161e24]',
            )}
            aria-pressed={loupeEnabled}
            title="Magnify stitches under your cursor (handy for large patterns)"
          >
            <Search className="h-3.5 w-3.5" /> Focus zoom
          </button>

          <button
            type="button"
            onClick={() => setShowGuides((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition whitespace-nowrap',
              showGuides ? 'border-teal/40 bg-teal-soft text-teal-dark' : 'border-[#e4e7ec] bg-white text-[#475467] hover:border-[#cfd4dc] hover:text-[#161e24]',
            )}
            aria-pressed={showGuides}
          >
            <Grid3x3 className="h-3.5 w-3.5" /> Guides
          </button>
          <button
            type="button"
            onClick={() => setShowSymbols((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition whitespace-nowrap',
              showSymbols ? 'border-[#161e24] bg-[#161e24] text-white' : 'border-[#e4e7ec] bg-white text-[#475467] hover:border-[#cfd4dc] hover:text-[#161e24]',
            )}
            aria-pressed={showSymbols}
            title="Show chart symbols when zoomed in"
          >
            {showSymbols ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            Symbols
          </button>
          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[#f2f4f7] p-0.5">
            <button
              type="button"
              onClick={() => setCellW((w) => Math.max(MIN_CELL_W, w - 2))}
              disabled={cellW <= MIN_CELL_W}
              className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
              aria-label="Zoom out grid"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCellW(computeFit())}
              className="inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-[#161e24] tabular-nums hover:bg-white"
              title="Fit garment grid to canvas"
            >
              <Maximize2 className="h-3 w-3 text-[#667085]" />
              {cellW}px
            </button>
            <button
              type="button"
              onClick={() => setCellW((w) => Math.min(MAX_CELL_W, w + 2))}
              disabled={cellW >= MAX_CELL_W}
              className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
              aria-label="Zoom in grid"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable neutral drafting viewport */}
      <div
        ref={viewportRef}
        className="thin-scroll relative flex min-h-0 flex-1 overflow-auto p-5 sm:p-8"
        style={{
          backgroundColor: '#f4f5f7',
          backgroundImage: 'radial-gradient(rgba(22, 30, 36, 0.08) 1px, transparent 1px)',
          backgroundSize: '20px 20px',
        }}
      >
        <div className="m-auto flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#667085]">
            <span className="inline-flex items-center gap-1 font-medium">
              <Move className="h-3.5 w-3.5 text-coral" />
              Drag to move · Orange dot to resize
            </span>
            {layout.wrapX && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-[#c24c2b]" />
                  BOR / Back seam
                  {shiftCols > 0 && <span className="tabular-nums text-coral-dark">(shifted {shiftCols} st)</span>}
                </span>
              </>
            )}
            {cellW <= 8 && !loupeEnabled && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setLoupeEnabled(true)}
                  className="font-semibold text-teal-dark hover:underline"
                >
                  Enable focus zoom for small stitches
                </button>
              </>
            )}
          </div>

          <div className="overflow-hidden rounded-xl border border-[#d8dde5] bg-white shadow-[0_8px_28px_-14px_rgba(22,30,36,0.22)]">
            <canvas
              ref={canvasRef}
              style={{ width: boardW, height: boardH }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onPointerLeave={() => setHoverInfo(null)}
              className={cn(
                'block touch-none select-none',
                selectedMotif && !selectedMotif.locked ? 'cursor-grab active:cursor-grabbing' : 'cursor-default',
              )}
            />
          </div>
        </div>
      </div>

      {/* Floating Hover Focus / Magnifier Loupe */}
      {loupeEnabled && hoverInfo && !dragRef.current && (
        <div
          className="pointer-events-none fixed z-40 overflow-hidden rounded-xl border border-[#cfd4dc] bg-white p-1.5 shadow-[0_14px_34px_-12px_rgba(22,30,36,0.35)]"
          style={{ left: loupeLeft, top: loupeTop }}
        >
          <div
            className="grid overflow-hidden rounded-lg border border-[#e4e7ec]"
            style={{
              gridTemplateColumns: `repeat(${loupeGridSize}, ${LOUPE_CELL}px)`,
              gridTemplateRows: `repeat(${loupeGridSize}, ${LOUPE_CELL}px)`,
            }}
          >
            {Array.from({ length: loupeGridSize * loupeGridSize }, (_, idx) => {
              const dr = Math.floor(idx / loupeGridSize) - LOUPE_RADIUS;
              const dc = (idx % loupeGridSize) - LOUPE_RADIUS;
              const r = hoverInfo.row + dr;
              const rawC = hoverInfo.realCol + dc;
              const inRows = r >= 0 && r < grid.rows;
              const c = layout.wrapX ? mod(rawC, grid.cols) : rawC;
              const inCols = c >= 0 && c < grid.cols;
              const isCenter = dr === 0 && dc === 0;
              const palIdx = inRows && inCols ? (doc.cells[r]?.[c] ?? -1) : -1;
              const colDef = palIdx >= 0 ? doc.palette[palIdx] : null;
              const bg = inRows && inCols ? (colDef?.hex ?? layout.baseYarnHex) : '#f4f5f7';
              return (
                <div
                  key={idx}
                  className={cn(
                    'flex items-center justify-center border-[0.5px] border-black/10 text-[9px] font-bold',
                    isCenter && 'z-10 ring-2 ring-[#e0603c] ring-inset',
                  )}
                  style={{ backgroundColor: bg, color: contrastText(bg) }}
                >
                  {showSymbols && palIdx > 0 && colDef?.symbol ? colDef.symbol : ''}
                </div>
              );
            })}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 px-0.5 text-[10.5px] tabular-nums">
            <span className="font-semibold text-[#161e24]">
              {garmentMode === 'beanie' || garmentMode === 'mittens' ? 'Rnd' : 'Row'} {hoverInfo.displayRow}, St {hoverInfo.realCol + 1}
            </span>
            <span className="inline-flex items-center gap-1 truncate text-[#667085]">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-black/15" style={{ backgroundColor: hoverInfo.colorHex }} />
              {hoverInfo.colorName}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
