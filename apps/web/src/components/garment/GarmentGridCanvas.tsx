import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject, type PointerEvent as ReactPointerEvent } from 'react';
import { useGesture } from '@use-gesture/react';
import { Copy, ExternalLink, FlipHorizontal2, FlipVertical2, Lock, Move, Pencil, Trash2, Unlock } from 'lucide-react';
import {
  garmentDisplayName,
  motifHeightForWidth,
  placementColumnSegments,
  resolveCardiganButtons,
  type ChartRecord,
  type GarmentLayoutState,
  type GarmentMotifItem,
} from '@stitchgrid/core';
import {
  SWEATER_CONSTRUCTION_OPTIONS,
  buildScaledMotifCells,
  raglanLeftColAtRow,
  raglanRightColAtRow,
  setInArmholeInsetAtRow,
  type ComposedGarmentResult,
  type GarmentWarning,
} from '@/lib/garmentStudio';
import {
  BEANIE_CONSTRUCTION_OPTIONS,
  MITTEN_CONSTRUCTION_OPTIONS,
  defaultMittenOptionsForConstruction,
  resolveMittenFingers,
  type BeanieConstruction,
  type MittenConstruction,
  type StoredMittenOptions,
  type StudioGarmentMode,
} from '@/lib/garmentPrefs';
import { isBackViewShift, normalizeBorShift } from '@/components/garment/WrapTubeDiagram';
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
  onEditMotif?: (id: string) => void;
  onOpenMotifInChart?: (id: string) => void;
  onDuplicateMotif?: (id: string) => void;
  onDeleteMotif?: (id: string) => void;
  beanieConstruction?: BeanieConstruction;
  mittenConstruction?: MittenConstruction;
  mittenOptions?: StoredMittenOptions;
  brimColor?: string | null;
  onStatusChange?: (status: GarmentCanvasFooterStatus) => void;
  fitActionRef?: MutableRefObject<(() => void) | null>;
  zoomActionRef?: MutableRefObject<((delta: number) => void) | null>;
  showGuides?: boolean;
  onToggleGuides?: () => void;
  showSymbols?: boolean;
  onToggleSymbols?: () => void;
  loupeEnabled?: boolean;
  onToggleLoupe?: () => void;
  dimBack?: boolean;
  onToggleDimBack?: () => void;
  gridView?: GarmentGridViewPrefs;
  panelMode?: 'body' | 'sleeves';
}

export interface GarmentCanvasFooterStatus {
  hoverInfo: {
    row: number;
    realCol: number;
    displayRow: number;
    colorName: string;
    colorHex: string;
    motifLabel?: string;
    scaleLabel?: string;
  } | null;
  cellW: number;
  isBackFocused: boolean;
}

const GUTTER_LEFT = 34;
const GUTTER_RIGHT_SIZE = 34;
const GUTTER_BOTTOM_SIZE = 22;
const ZONE_STRIP_H = 22;
const COL_NUM_H = 22;
const GUTTER_TOP_BASE = ZONE_STRIP_H;
export const GARMENT_MIN_CELL_W = 5;
export const GARMENT_MAX_CELL_W = 34;
const MIN_CELL_W = GARMENT_MIN_CELL_W;
const MAX_CELL_W = GARMENT_MAX_CELL_W;
const LOUPE_RADIUS = 5; // 11x11 stitch window
const LOUPE_CELL = 16;

export type GarmentNumberMode = 'auto' | 'all' | 'alternate' | 'every5' | 'every10' | 'hidden';
export interface GarmentGridViewPrefs {
  showColTop: boolean;
  showColBottom: boolean;
  showRowLeft: boolean;
  showRowRight: boolean;
  colRtl: boolean;
  rowBottomToTop: boolean;
  numberMode: GarmentNumberMode;
}

export const DEFAULT_GARMENT_GRID_VIEW: GarmentGridViewPrefs = {
  showColTop: true,
  showColBottom: true,
  showRowLeft: true,
  showRowRight: true,
  colRtl: false,
  rowBottomToTop: true,
  numberMode: 'auto',
};

const GARMENT_GRID_VIEW_KEY = 'stitchgrid:garment-grid-view';

export function loadGarmentGridView(): GarmentGridViewPrefs {
  try {
    const raw = window.localStorage.getItem(GARMENT_GRID_VIEW_KEY);
    if (!raw) return { ...DEFAULT_GARMENT_GRID_VIEW };
    const parsed = JSON.parse(raw) as Partial<GarmentGridViewPrefs>;
    const validModes: GarmentNumberMode[] = ['auto', 'all', 'alternate', 'every5', 'every10', 'hidden'];
    return {
      showColTop: parsed.showColTop !== false,
      showColBottom: parsed.showColBottom !== false,
      showRowLeft: parsed.showRowLeft !== false,
      showRowRight: parsed.showRowRight !== false,
      colRtl: Boolean(parsed.colRtl),
      rowBottomToTop: parsed.rowBottomToTop !== false,
      numberMode: parsed.numberMode && validModes.includes(parsed.numberMode) ? parsed.numberMode : 'auto',
    };
  } catch {
    return { ...DEFAULT_GARMENT_GRID_VIEW };
  }
}

export function saveGarmentGridView(prefs: GarmentGridViewPrefs): void {
  try {
    window.localStorage.setItem(GARMENT_GRID_VIEW_KEY, JSON.stringify(prefs));
  } catch {
    /* best effort */
  }
}

function shouldShowNumberLabel(label: number, total: number, mode: GarmentNumberMode, cellPx: number): boolean {
  const resolved = mode === 'auto' ? (cellPx >= 18 ? 'all' : cellPx >= 9 ? 'every5' : 'every10') : mode;
  if (resolved === 'hidden') return false;
  if (resolved === 'all') return true;
  if (resolved === 'alternate') return label % 2 === 1;
  if (resolved === 'every5') return label === 1 || label === total || label % 5 === 0;
  return label === 1 || label === total || label % 10 === 0;
}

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
  opts?: { border?: string; shadow?: boolean; font?: string; height?: number; padX?: number },
) {
  ctx.save();
  ctx.font = opts?.font ?? '700 9px "DM Sans Variable", sans-serif';
  const padX = opts?.padX ?? 5;
  const h = opts?.height ?? 15;
  const w = ctx.measureText(text).width + padX * 2;
  let bx = x;
  if (align === 'center') bx = x - w / 2;
  else if (align === 'right') bx = x - w;
  if (opts?.shadow) {
    ctx.shadowColor = 'rgba(16, 24, 40, 0.22)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
  }
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(bx, y, w, h, 5);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (opts?.border) {
    ctx.strokeStyle = opts.border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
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
  onEditMotif,
  onOpenMotifInChart,
  onDuplicateMotif,
  onDeleteMotif,
  beanieConstruction = 'cuffed',
  mittenConstruction = 'fingerless',
  mittenOptions,
  brimColor = null,
  onStatusChange,
  fitActionRef,
  zoomActionRef,
  showGuides: showGuidesProp,
  onToggleGuides,
  showSymbols: showSymbolsProp,
  onToggleSymbols,
  loupeEnabled: loupeEnabledProp,
  onToggleLoupe,
  dimBack: dimBackProp,
  onToggleDimBack,
  gridView: gridViewProp,
  panelMode = 'body',
}: GarmentGridCanvasProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hatchCacheRef = useRef<Map<string, CanvasPattern | null>>(new Map());
  const prevCanvasSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const prevOverlaySizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const animRafRef = useRef<number | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const lastHoverKeyRef = useRef<string>('');
  const prevTransitionRef = useRef<{
    key: string;
    ox: number;
    oy: number;
    gridW: number;
    gridH: number;
    motif: { x: number; y: number; w: number; h: number } | null;
  } | null>(null);

  const [cellW, setCellW] = useState<number>(12);
  const cellWRef = useRef(cellW);
  cellWRef.current = cellW;
  const [hasAutoFit, setHasAutoFit] = useState(false);
  const [internalShowGuides, setInternalShowGuides] = useState(true);
  const [internalShowSymbols, setInternalShowSymbols] = useState(false);
  const [internalLoupeEnabled, setInternalLoupeEnabled] = useState(false);
  const [internalDimBack, setInternalDimBack] = useState(true);
  const [isDraggingBor, setIsDraggingBor] = useState(false);
  const [hoverZoneStrip, setHoverZoneStrip] = useState(false);
  const borDragRef = useRef<{ startClientX: number; origShift: number } | null>(null);
  const [internalGridView] = useState<GarmentGridViewPrefs>(() => loadGarmentGridView());
  const showGuides = showGuidesProp ?? internalShowGuides;
  const showSymbols = showSymbolsProp ?? internalShowSymbols;
  const loupeEnabled = loupeEnabledProp ?? internalLoupeEnabled;
  const dimBack = dimBackProp ?? internalDimBack;
  const gridView = gridViewProp ?? internalGridView;
  const toggleGuides = useCallback(() => {
    if (onToggleGuides) onToggleGuides();
    else setInternalShowGuides((v) => !v);
  }, [onToggleGuides]);
  const toggleSymbols = useCallback(() => {
    if (onToggleSymbols) onToggleSymbols();
    else setInternalShowSymbols((v) => !v);
  }, [onToggleSymbols]);
  const toggleLoupe = useCallback(() => {
    if (onToggleLoupe) onToggleLoupe();
    else setInternalLoupeEnabled((v) => !v);
  }, [onToggleLoupe]);
  const toggleDimBack = useCallback(() => {
    if (onToggleDimBack) onToggleDimBack();
    else setInternalDimBack((v) => !v);
  }, [onToggleDimBack]);
  const GUTTER_TOP = GUTTER_TOP_BASE + (gridView.showColTop ? COL_NUM_H : 0);
  const gutterLeft = gridView.showRowLeft ? GUTTER_LEFT : 0;
  const gutterRight = gridView.showRowRight ? GUTTER_RIGHT_SIZE : 0;
  const gutterBottom = gridView.showColBottom ? GUTTER_BOTTOM_SIZE : 0;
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
  const [isDragging, setIsDragging] = useState(false);
  const [draggingMotifId, setDraggingMotifId] = useState<string | null>(null);

  const dragRef = useRef<{
    mode: 'move' | 'resize';
    motifId: string;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    origCol: number;
    origRow: number;
    origW: number;
    origH: number;
    srcAspect: number;
    lockAspect: boolean;
    moved: boolean;
    nextCol: number;
    nextRow: number;
    nextW: number;
    nextH: number;
    snappedCenter: boolean;
    motifSprite: HTMLCanvasElement | null;
    spriteW: number;
    spriteH: number;
    repeatX: number;
    gapCols: number;
    wrapX: boolean;
    shiftCols: number;
  } | null>(null);

  const { grid, doc, owner } = composed;
  const shiftCols = layout.wrapX ? normalizeBorShift(layout.borShiftCols, grid.cols) : 0;
  const cellH = Math.max(4, Math.round(cellW / grid.cellAspect));

  // Reserve light drafting margin around the garment grid whenever any visible motif overflows
  const { padLeftCols, padRightCols, padTopRows, padBottomRows } = useMemo(() => {
    const MAX_PAD = 48;
    let left = 0;
    let right = 0;
    let top = 0;
    let bottom = 0;
    for (const ov of composed.overflows ?? []) {
      left = Math.max(left, ov.overflowLeft);
      right = Math.max(right, ov.overflowRight);
      top = Math.max(top, ov.overflowTop);
      bottom = Math.max(bottom, ov.overflowBottom);
    }
    return {
      padLeftCols: Math.min(MAX_PAD, left),
      padRightCols: Math.min(MAX_PAD, right),
      padTopRows: Math.min(MAX_PAD, top),
      padBottomRows: Math.min(MAX_PAD, bottom),
    };
  }, [composed.overflows]);

  const hasOverflow = padLeftCols > 0 || padRightCols > 0 || padTopRows > 0 || padBottomRows > 0;
  const tailLeft = padLeftCols > 0 ? 16 : 0;
  const tailRight = padRightCols > 0 ? 20 : 0;
  const tailTop = padTopRows > 0 ? 22 : 0;
  const tailBottom = padBottomRows > 0 ? 22 : 0;

  const wrapGhostPx = layout.wrapX && !hasOverflow ? Math.min(24, Math.max(10, Math.round(cellW * 1.75))) : 0;
  const originX = gutterLeft + tailLeft + padLeftCols * cellW + wrapGhostPx;
  const originY = GUTTER_TOP + tailTop + padTopRows * cellH;
  const boardW = originX + grid.cols * cellW + padRightCols * cellW + tailRight + wrapGhostPx + gutterRight;
  const boardH = originY + grid.rows * cellH + padBottomRows * cellH + tailBottom + gutterBottom;

  const isBackFocused = layout.wrapX && isBackViewShift(shiftCols, grid.cols);

  const constructionLabel =
    garmentMode === 'sweater'
      ? `${garmentDisplayName(layout)} · ${SWEATER_CONSTRUCTION_OPTIONS.find((o) => o.id === layout.sweater.construction)?.shortLabel ?? 'Drop'}${layout.sweater.neckline === 'v-neck' ? ' · V-neck' : ''}${layout.sleeveStyle === 'sleeveless' ? ' · Sleeveless' : ''}`
      : garmentMode === 'beanie'
        ? (BEANIE_CONSTRUCTION_OPTIONS.find((o) => o.id === beanieConstruction)?.label ?? 'Folded cuff')
        : garmentMode === 'mittens'
          ? (MITTEN_CONSTRUCTION_OPTIONS.find((o) => o.id === mittenConstruction)?.label ?? 'Fingerless')
          : 'Free size boundary';

  const computeFit = useCallback(() => {
    const el = viewportRef.current;
    const availW = Math.max(260, (el?.clientWidth ?? 720) - 64 - gutterLeft - gutterRight);
    const availH = Math.max(240, (el?.clientHeight ?? 540) - 88 - GUTTER_TOP - gutterBottom);
    const fitByW = availW / Math.max(1, grid.cols);
    const fitByH = (availH / Math.max(1, grid.rows)) * grid.cellAspect;
    return clamp(Math.floor(Math.min(fitByW, fitByH)), MIN_CELL_W, 24);
  }, [grid.cols, grid.rows, grid.cellAspect, gutterLeft, gutterRight, GUTTER_TOP, gutterBottom]);

  useEffect(() => {
    if (!fitActionRef) return;
    fitActionRef.current = () => setCellW(computeFit());
  }, [fitActionRef, computeFit]);

  useEffect(() => {
    if (!zoomActionRef) return;
    zoomActionRef.current = (delta: number) =>
      setCellW((w) => Math.max(MIN_CELL_W, Math.min(MAX_CELL_W, w + delta)));
  }, [zoomActionRef]);

  // Trackpad pinch / Ctrl(⌘)+wheel and two-finger touch pinch anchored at pointer.
  useGesture(
    {
      onPinch: ({ offset: [nextW], origin, event }) => {
        event?.preventDefault?.();
        const vp = viewportRef.current;
        const canvas = canvasRef.current;
        const clamped = clamp(Math.round(nextW * 10) / 10, MIN_CELL_W, MAX_CELL_W);
        if (clamped === cellWRef.current) return;
        const rect = canvas?.getBoundingClientRect();
        const fx = rect && rect.width > 0 ? (origin[0] - rect.left) / rect.width : 0.5;
        const fy = rect && rect.height > 0 ? (origin[1] - rect.top) / rect.height : 0.5;
        cellWRef.current = clamped;
        setCellW(clamped);
        if (!vp || !canvas || !rect) return;
        requestAnimationFrame(() => {
          const updated = canvasRef.current;
          if (!updated) return;
          const nextRect = updated.getBoundingClientRect();
          vp.scrollLeft += nextRect.left + fx * nextRect.width - origin[0];
          vp.scrollTop += nextRect.top + fy * nextRect.height - origin[1];
        });
      },
    },
    {
      target: viewportRef,
      eventOptions: { passive: false },
      pinch: {
        from: () => [cellWRef.current, 0],
        scaleBounds: { min: MIN_CELL_W, max: MAX_CELL_W },
        modifierKey: ['ctrlKey', 'metaKey'],
        pinchOnWheel: true,
      },
    },
  );

  useEffect(() => {
    if (!onStatusChange) return;
    onStatusChange({
      hoverInfo: hoverInfo
        ? {
            row: hoverInfo.row,
            realCol: hoverInfo.realCol,
            displayRow: hoverInfo.displayRow,
            colorName: hoverInfo.colorName,
            colorHex: hoverInfo.colorHex,
            motifLabel: hoverInfo.motifLabel,
            scaleLabel: hoverInfo.scaleLabel,
          }
        : null,
      cellW,
      isBackFocused,
    });
  }, [onStatusChange, hoverInfo, cellW, isBackFocused]);

  useEffect(() => {
    if (hasAutoFit) return;
    setCellW(computeFit());
    setHasAutoFit(true);
  }, [computeFit, hasAutoFit]);

  // Canvas view & zoom keyboard shortcuts (G guides, Y symbols, F focus zoom, +/-/0 zoom & fit)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'g' && !e.shiftKey) {
        e.preventDefault();
        toggleGuides();
      } else if (key === 'y') {
        e.preventDefault();
        toggleSymbols();
      } else if (key === 'f') {
        e.preventDefault();
        toggleLoupe();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setCellW((w) => Math.min(MAX_CELL_W, w + 2));
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        setCellW((w) => Math.max(MIN_CELL_W, w - 2));
      } else if (e.key === '0') {
        e.preventDefault();
        setCellW(computeFit());
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [computeFit, toggleGuides, toggleSymbols, toggleLoupe]);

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
    const targetW = Math.round(boardW * dpr);
    const targetH = Math.round(boardH * dpr);
    if (prevCanvasSizeRef.current.w !== targetW || prevCanvasSizeRef.current.h !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      prevCanvasSizeRef.current = { w: targetW, h: targetH };
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const getHatch = (stroke: string, bg: string): CanvasPattern | null => {
      const k = `${stroke}|${bg}`;
      if (!hatchCacheRef.current.has(k)) {
        hatchCacheRef.current.set(k, makeHatchPattern(ctx, stroke, bg));
      }
      return hatchCacheRef.current.get(k) ?? null;
    };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, boardW, boardH);

    // Soft drafting table backdrop for overflow margins; crisp white inside the garment grid
    ctx.fillStyle = hasOverflow ? '#edf0f4' : '#ffffff';
    ctx.fillRect(0, 0, boardW, boardH);

    const ox = originX;
    const oy = originY;
    const gridW = grid.cols * cellW;
    const gridH = grid.rows * cellH;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(ox, oy, gridW, gridH);

    const realToDispCol = (rc: number) => (layout.wrapX ? mod(rc - shiftCols, grid.cols) : rc);
    const dispToRealCol = (dc: number) => (layout.wrapX ? mod(dc + shiftCols, grid.cols) : dc);

    // Precompute underlying base/stripe hex per row so picking up a motif reveals the true background underneath
    const rowBaseHex = new Array<string>(grid.rows).fill(layout.baseYarnHex);
    if (draggingMotifId && layout.stripes && layout.stripes.length > 0) {
      for (const s of layout.stripes) {
        const r0 = Math.max(0, Math.min(grid.rows - 1, Math.min(s.startRow, s.endRow)));
        const r1 = Math.max(0, Math.min(grid.rows - 1, Math.max(s.startRow, s.endRow)));
        for (let r = r0; r <= r1; r++) {
          rowBaseHex[r] = s.hex;
        }
      }
    }

    // 1. Base stitch cells (rotated by shiftCols when wrapX is enabled).
    // In round mode with dimBack enabled, dim the outer 25% wings currently curved behind the tube
    // so whichever side is rotated to the center (Front, Back, or custom angle) stays bright and crisp.
    const facingStartDisp = Math.round(grid.cols * 0.25);
    const facingEndDisp = Math.round(grid.cols * 0.75);
    for (let r = 0; r < grid.rows; r++) {
      const y = oy + r * cellH;
      const row = doc.cells[r];
      const baseHex = rowBaseHex[r] ?? layout.baseYarnHex;
      for (let dc = 0; dc < grid.cols; dc++) {
        const rc = dispToRealCol(dc);
        const isWrappedAway = layout.wrapX && dimBack && (dc < facingStartDisp || dc >= facingEndDisp);
        const x = ox + dc * cellW;
        const lifted = Boolean(draggingMotifId && owner[r]?.[rc] === draggingMotifId);
        const idx = lifted ? -1 : (row?.[rc] ?? -1);
        const colDef = idx >= 0 ? doc.palette[idx] : null;
        if (isWrappedAway) {
          ctx.globalAlpha = 0.48;
        }
        ctx.fillStyle = lifted ? baseHex : (colDef?.hex ?? layout.baseYarnHex);
        ctx.fillRect(x, y, cellW, cellH);

        if (!lifted && showSymbols && cellW >= 13 && cellH >= 13 && idx > 0 && colDef?.symbol) {
          ctx.fillStyle = contrastText(colDef.hex);
          ctx.font = `700 ${Math.max(8, Math.min(12, Math.floor(Math.min(cellW, cellH) * 0.56)))}px "DM Sans Variable", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(colDef.symbol, x + cellW / 2, y + cellH / 2 + 0.5);
        }
        if (isWrappedAway) {
          ctx.globalAlpha = 1;
        }
      }
    }

    // 1b. Subtle translucent wash on the wrapped-away wings when round tube dimming is active
    if (layout.wrapX && dimBack) {
      ctx.save();
      ctx.fillStyle = 'rgba(241, 245, 249, 0.24)';
      const leftWingW = facingStartDisp * cellW;
      const rightWingX = ox + facingEndDisp * cellW;
      const rightWingW = (grid.cols - facingEndDisp) * cellW;
      if (leftWingW > 0) ctx.fillRect(ox, oy, leftWingW, gridH);
      if (rightWingW > 0) ctx.fillRect(rightWingX, oy, rightWingW, gridH);
      ctx.restore();
    }

    // 1c. Faint continuous seam-wrap ghost strips outside the left & right edges
    // so users can visually see the tube joining around from the opposite edge.
    if (wrapGhostPx > 0) {
      ctx.save();
      const ghostCols = Math.max(1, Math.ceil(wrapGhostPx / cellW));
      for (let r = 0; r < grid.rows; r++) {
        const y = oy + r * cellH;
        const row = doc.cells[r];
        // Left ghost mirrors rightmost display columns
        for (let i = 0; i < ghostCols; i++) {
          const dc = mod(grid.cols - 1 - i, grid.cols);
          const rc = dispToRealCol(dc);
          const idx = row?.[rc] ?? -1;
          const hex = idx >= 0 ? (doc.palette[idx]?.hex ?? layout.baseYarnHex) : layout.baseYarnHex;
          const gx = ox - (i + 1) * cellW;
          const clipX = Math.max(ox - wrapGhostPx, gx);
          const clipW = gx + cellW - clipX;
          if (clipW <= 0) continue;
          ctx.globalAlpha = Math.max(0.12, 0.34 - i * 0.11);
          ctx.fillStyle = hex;
          ctx.fillRect(clipX, y, clipW, cellH);
        }
        // Right ghost mirrors leftmost display columns
        for (let i = 0; i < ghostCols; i++) {
          const dc = mod(i, grid.cols);
          const rc = dispToRealCol(dc);
          const idx = row?.[rc] ?? -1;
          const hex = idx >= 0 ? (doc.palette[idx]?.hex ?? layout.baseYarnHex) : layout.baseYarnHex;
          const gx = ox + gridW + i * cellW;
          const clipW = Math.min(wrapGhostPx - i * cellW, cellW);
          if (clipW <= 0) continue;
          ctx.globalAlpha = Math.max(0.12, 0.34 - i * 0.11);
          ctx.fillStyle = hex;
          ctx.fillRect(gx, y, clipW, cellH);
        }
      }
      ctx.globalAlpha = 1;
      // Soft edge fade masks so ghost strips visually curve away into the seam
      const leftFade = ctx.createLinearGradient(ox - wrapGhostPx, 0, ox, 0);
      leftFade.addColorStop(0, 'rgba(255,255,255,0.85)');
      leftFade.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = leftFade;
      ctx.fillRect(ox - wrapGhostPx, oy, wrapGhostPx, gridH);

      const rightFade = ctx.createLinearGradient(ox + gridW, 0, ox + gridW + wrapGhostPx, 0);
      rightFade.addColorStop(0, 'rgba(255,255,255,0)');
      rightFade.addColorStop(1, 'rgba(255,255,255,0.85)');
      ctx.fillStyle = rightFade;
      ctx.fillRect(ox + gridW, oy, wrapGhostPx, gridH);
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
      const coralHatch = getHatch('rgba(194, 76, 43, 0.34)', 'rgba(224, 96, 60, 0.10)');
      const tealHatch = getHatch('rgba(24, 88, 83, 0.22)', 'rgba(34, 115, 108, 0.08)');

      // Ribbed brim / hem / cuff zone
      if (layout.rib.rows > 0) {
        if (panelMode === 'sleeves') {
          // Horizontal sleeve canvas: the cuff ribbing sits at the left (cuff) end.
          const rowHeightCm = layout.gauge.rows > 0 ? layout.gauge.swatchHeightCm / layout.gauge.rows : 0.2;
          const ribLenCm = Math.min(grid.actualWidthCm, layout.rib.rows * rowHeightCm);
          const ribW = Math.max(
            10,
            Math.min(gridW * 0.32, (ribLenCm / Math.max(0.1, grid.actualWidthCm)) * gridW),
          );
          ctx.save();
          if (brimColor) {
            ctx.globalAlpha = 0.28;
            ctx.fillStyle = brimColor;
            ctx.fillRect(ox, oy, ribW, gridH);
            ctx.globalAlpha = 1;
          }
          ctx.fillStyle = tealHatch ?? 'rgba(34, 115, 108, 0.09)';
          ctx.fillRect(ox, oy, ribW, gridH);
          ctx.strokeStyle = brimColor || 'rgba(24, 88, 83, 0.65)';
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(ox + ribW - 0.5, oy);
          ctx.lineTo(ox + ribW - 0.5, oy + gridH);
          ctx.stroke();
          ctx.setLineDash([]);
          if (ribW >= 20 && gridH >= 28) {
            const badgeBg = brimColor || 'rgba(24,88,83,0.9)';
            const badgeFg = brimColor ? contrastText(brimColor) : '#ffffff';
            const rolledCuff = garmentMode === 'sweater' && layout.sweater.cuffFinish === 'rolled';
            const cuffLabel = rolledCuff
              ? `Rolled cuff · ${layout.rib.rows} rows`
              : `Cuff · ${layout.rib.type.replace('x', '×')} · ${layout.rib.rows} rnds`;
            drawBadge(ctx, cuffLabel, ox + 4, oy + 4, 'left', badgeBg, badgeFg);
          }
          ctx.restore();
        } else {
        const ribY = oy + Math.max(0, grid.rows - layout.rib.rows) * cellH;
        const ribH = Math.min(grid.rows, layout.rib.rows) * cellH;
        const ribCm =
          grid.rows > 0 && grid.actualHeightCm > 0
            ? Math.round(((Math.min(grid.rows, layout.rib.rows) / grid.rows) * grid.actualHeightCm) * 10) / 10
            : 0;
        ctx.save();
        if (brimColor) {
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = brimColor;
          ctx.fillRect(ox, ribY, gridW, ribH);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = tealHatch ?? 'rgba(34, 115, 108, 0.09)';
        ctx.fillRect(ox, ribY, gridW, ribH);
        ctx.strokeStyle = brimColor || 'rgba(24, 88, 83, 0.65)';
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(ox, ribY + 0.5);
        ctx.lineTo(ox + gridW, ribY + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        if (ribH >= 15) {
          const rolledHem = garmentMode === 'sweater' && layout.sweater.hemFinish === 'rolled';
          const trimLabel =
            garmentMode === 'beanie'
              ? 'Brim'
              : garmentMode === 'sweater'
                ? rolledHem
                  ? 'Rolled hem'
                  : 'Hem'
                : garmentMode === 'mittens'
                  ? 'Cuff'
                  : 'Rib';
          const badgeText = rolledHem
            ? `${trimLabel} · ${layout.rib.rows} rows${ribCm > 0 ? ` (~${ribCm} cm)` : ''}`
            : `${trimLabel} · ${layout.rib.type.replace('x', '×')} · ${layout.rib.rows} rnds${ribCm > 0 ? ` (~${ribCm} cm)` : ''}`;
          const badgeBg = brimColor || 'rgba(24,88,83,0.9)';
          const badgeFg = brimColor ? contrastText(brimColor) : '#ffffff';
          drawBadge(ctx, badgeText, ox + 6, ribY + 3, 'left', badgeBg, badgeFg);
        }
        ctx.restore();
        }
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

      // Mittens / Handwarmer construction-specific shaping guides
      if (garmentMode === 'mittens') {
        const effMitten = mittenOptions ?? defaultMittenOptionsForConstruction(mittenConstruction);
        const hasThumb = effMitten.hasThumb;
        const topMode = effMitten.topMode ?? (effMitten.hasFingers ? 'fingers' : mittenConstruction === 'classic' ? 'none' : 'trim');
        const thumbHex = effMitten.thumbColor || '#c24c2b';
        const fingerHex = effMitten.fingerColor || null;
        const fingerRowsRaw = effMitten.fingerLengthRows;
        const trimRowsClamped = Math.max(2, Math.min(grid.rows - 1, Math.round(fingerRowsRaw)));
        const trimH = trimRowsClamped * cellH;
        const trimCm = Math.round(trimRowsClamped * grid.rowHeightCm * 10) / 10;

        ctx.save();
        if (topMode === 'none') {
          if (mittenConstruction === 'classic') {
            const tipH = Math.max(3, Math.round(grid.rows * 0.14)) * cellH;
            ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.12)';
            ctx.fillRect(ox, oy, gridW, tipH);
            ctx.strokeStyle = '#c24c2b';
            ctx.setLineDash([5, 3]);
            ctx.lineWidth = 1.75;
            ctx.beginPath();
            ctx.moveTo(ox, oy + tipH + 0.5);
            ctx.lineTo(ox + gridW, oy + tipH + 0.5);
            ctx.stroke();
            ctx.setLineDash([]);
            if (tipH >= 14) {
              drawBadge(ctx, 'Top decreases', ox + 6, oy + 3, 'left', 'rgba(194,76,43,0.9)', '#ffffff');
            }
          }
        } else if (topMode === 'fingers') {
          // Draw all 4 individual fingers (Pinky -> Ring -> Middle -> Index) sized by stitches & rows
          const resolvedFingers = resolveMittenFingers(
            effMitten,
            grid.cols,
            grid.rows,
            grid.stitchWidthCm,
            grid.rowHeightCm,
          );
          const fingerOrder = [...resolvedFingers].reverse();
          const totalFingerSt = Math.max(1, fingerOrder.reduce((sum, f) => sum + f.stitches, 0));
          const maxFingerRows = Math.max(...fingerOrder.map((f) => f.rows));
          const zoneRows = Math.min(grid.rows - 1, Math.max(2, maxFingerRows));
          const zoneH = zoneRows * cellH;

          let curX = ox;
          fingerOrder.forEach((f, idx) => {
            const fw = (f.stitches / totalFingerSt) * gridW;
            const fRowsClamped = Math.max(1, Math.min(zoneRows, f.rows));
            const fH = fRowsClamped * cellH;
            const fTopY = oy + (zoneRows - fRowsClamped) * cellH;

            if (fingerHex) {
              ctx.globalAlpha = 0.24;
              ctx.fillStyle = fingerHex;
              ctx.fillRect(curX, fTopY, fw, fH);
              ctx.globalAlpha = 1;
            }
            ctx.fillStyle = tealHatch ?? 'rgba(34, 115, 108, 0.08)';
            ctx.fillRect(curX, fTopY, fw, fH);

            // Top cap line of each individual finger
            ctx.strokeStyle = fingerHex || 'rgba(24, 88, 83, 0.72)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([3, 2]);
            ctx.beginPath();
            ctx.moveTo(curX + 1, fTopY + 0.5);
            ctx.lineTo(curX + fw - 1, fTopY + 0.5);
            ctx.stroke();
            ctx.setLineDash([]);

            if (idx > 0) {
              ctx.strokeStyle = fingerHex || 'rgba(24, 88, 83, 0.55)';
              ctx.setLineDash([3, 3]);
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.moveTo(curX, oy);
              ctx.lineTo(curX, oy + zoneH);
              ctx.stroke();
              ctx.setLineDash([]);
            }

            if (fH >= 18 && fw >= 26) {
              const badgeBg = fingerHex || 'rgba(24,88,83,0.9)';
              const badgeFg = fingerHex ? contrastText(fingerHex) : '#ffffff';
              const label =
                fw >= 76
                  ? `${f.label} · ${f.rows}r · ${f.stitches}st`
                  : fw >= 44
                    ? `${f.label[0]} ${f.rows}r·${f.stitches}st`
                    : `${f.label[0]} ${f.rows}r`;
              drawBadge(ctx, label, curX + fw / 2, fTopY + 3, 'center', badgeBg, badgeFg);
            }
            curX += fw;
          });

          ctx.strokeStyle = fingerHex || (mittenConstruction === 'convertible' ? '#c24c2b' : 'rgba(24, 88, 83, 0.75)');
          ctx.setLineDash([6, 3]);
          ctx.lineWidth = mittenConstruction === 'convertible' ? 2 : 1.5;
          ctx.beginPath();
          ctx.moveTo(ox, oy + zoneH + 0.5);
          ctx.lineTo(ox + gridW, oy + zoneH + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
          if (mittenConstruction === 'convertible') {
            const seamBg = fingerHex || 'rgba(194,76,43,0.9)';
            const seamFg = fingerHex ? contrastText(fingerHex) : '#ffffff';
            drawBadge(ctx, `Flap seam · ${zoneRows}r`, ox + gridW - 6, oy + zoneH + 4, 'right', seamBg, seamFg);
          }
        } else {
          // topMode === 'trim' (default ribbed top trim band)
          if (fingerHex) {
            ctx.globalAlpha = 0.25;
            ctx.fillStyle = fingerHex;
            ctx.fillRect(ox, oy, gridW, trimH);
            ctx.globalAlpha = 1;
          }
          ctx.fillStyle = tealHatch ?? 'rgba(34, 115, 108, 0.08)';
          ctx.fillRect(ox, oy, gridW, trimH);
          ctx.strokeStyle = fingerHex || 'rgba(24, 88, 83, 0.65)';
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(ox, oy + trimH + 0.5);
          ctx.lineTo(ox + gridW, oy + trimH + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
          if (trimH >= 14) {
            const badgeBg = fingerHex || 'rgba(24,88,83,0.88)';
            const badgeFg = fingerHex ? contrastText(fingerHex) : '#ffffff';
            const trimTitle = mittenConstruction === 'convertible' ? 'Flap trim' : 'Top trim';
            drawBadge(ctx, `${trimTitle} · ${trimRowsClamped}r${trimCm > 0 ? ` (~${trimCm} cm)` : ''}`, ox + 6, oy + 3, 'left', badgeBg, badgeFg);
          }
        }

        if (hasThumb) {
          const thumbLen = Math.max(2, Math.min(grid.rows - 1, Math.round(mittenOptions?.thumbLengthRows ?? Math.round(grid.rows * 0.26))));
          const autoStart1 = Math.max(1, Math.round(grid.rows * 0.44));
          const thumbStart1 = mittenOptions?.thumbStartRow
            ? Math.max(1, Math.min(grid.rows, Math.round(mittenOptions.thumbStartRow)))
            : autoStart1;
          const thumbEnd1 = Math.min(grid.rows, thumbStart1 + thumbLen - 1);
          const thumbTopIdx = Math.max(0, grid.rows - thumbEnd1);
          const thumbBotIdx = Math.min(grid.rows, grid.rows - (thumbStart1 - 1));
          const thumbTopY = oy + thumbTopIdx * cellH;
          const thumbH = Math.max(cellH, (thumbBotIdx - thumbTopIdx) * cellH);
          const thumbFg = mittenOptions?.thumbColor ? contrastText(thumbHex) : '#ffffff';

          if (mittenConstruction === 'wrist-warmer') {
            const slitX = ox + Math.round(grid.cols * 0.72) * cellW;
            const slitBotY = oy + thumbBotIdx * cellH;
            ctx.strokeStyle = thumbHex;
            ctx.lineWidth = Math.max(3, Math.min(6, (mittenOptions?.thumbWidthSt ?? 4) * 0.9));
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(slitX, thumbTopY);
            ctx.lineTo(slitX, slitBotY);
            ctx.stroke();
            drawBadge(
              ctx,
              `Thumb slit · r${thumbStart1}–${thumbEnd1}`,
              slitX - 6,
              (thumbTopY + slitBotY) / 2 - 7,
              'right',
              thumbHex,
              thumbFg,
            );
          } else {
            // Thumb gusset marker window
            const gussetSt = Math.max(2, Math.min(grid.cols - 1, Math.round(mittenOptions?.thumbWidthSt ?? Math.round(grid.cols * 0.22))));
            const gussetW = gussetSt * cellW;
            const gussetX = ox + Math.max(0, Math.min(grid.cols - gussetSt, Math.round(grid.cols * 0.62))) * cellW;
            if (mittenOptions?.thumbColor) {
              ctx.globalAlpha = 0.28;
              ctx.fillStyle = thumbHex;
              ctx.fillRect(gussetX, thumbTopY, Math.min(gussetW, ox + gridW - gussetX), thumbH);
              ctx.globalAlpha = 1;
            }
            ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.12)';
            ctx.strokeStyle = thumbHex;
            ctx.lineWidth = 1.75;
            ctx.setLineDash([4, 3]);
            ctx.fillRect(gussetX, thumbTopY, Math.min(gussetW, ox + gridW - gussetX), thumbH);
            ctx.strokeRect(gussetX, thumbTopY, Math.min(gussetW, ox + gridW - gussetX), thumbH);
            ctx.setLineDash([]);
            if (thumbH >= 20) {
              drawBadge(
                ctx,
                `Thumb · r${thumbStart1}–${thumbEnd1} · ${gussetSt}st`,
                gussetX + Math.min(gussetW, ox + gridW - gussetX) / 2,
                thumbTopY + 4,
                'center',
                thumbHex,
                thumbFg,
              );
            }
          }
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

      // Sweater construction-specific shaping guides (cardigan is an open-front sweater style)
      if (garmentMode === 'sweater' && grid.sweaterGuides) {
        const sg = grid.sweaterGuides;
        const isCardigan = layout.sweater.frontStyle === 'cardigan';
        ctx.save();

        const drawNeckline = () => {
          const nx = ox + sg.neckLeftCol * cellW;
          const nw = Math.max(1, sg.neckRightCol - sg.neckLeftCol + 1) * cellW;
          const nh = Math.max(sg.neckDepthRows * cellH, cellH * 2);
          ctx.fillStyle = coralHatch ?? 'rgba(224, 96, 60, 0.14)';
          ctx.strokeStyle = '#c24c2b';
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = 2;
          if (layout.sweater.neckline === 'v-neck') {
            const vh = Math.max(nh, cellH * 3);
            ctx.beginPath();
            ctx.moveTo(nx, oy);
            ctx.lineTo(nx + nw, oy);
            ctx.lineTo(nx + nw / 2, oy + vh);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.setLineDash([]);
            if (vh >= 24 && nw >= 56) {
              drawBadge(ctx, 'V-neck', nx + nw / 2, oy + vh * 0.35, 'center', 'rgba(194,76,43,0.92)', '#ffffff');
            }
          } else {
            ctx.fillRect(nx, oy, nw, nh);
            ctx.strokeRect(nx, oy, nw, nh);
            ctx.setLineDash([]);
            if (nh >= 15 && nw >= 48) {
              drawBadge(ctx, 'Neckline', nx + nw / 2, oy + 4, 'center', 'rgba(194,76,43,0.92)', '#ffffff');
            }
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

        if (isCardigan) {
          const btns = resolveCardiganButtons(layout);
          const frontX = ox + Math.round(grid.cols / 2) * cellW;
          const startY = oy + Math.max(0, sg.neckDepthRows) * cellH;
          const endY = oy + Math.max(0, grid.rows - layout.rib.rows) * cellH;
          const stitchW = grid.stitchWidthCm > 0 ? grid.stitchWidthCm : 0.5;
          const placketWpx = Math.max(3, Math.min(36, (btns.placketWidthCm / stitchW) * cellW));
          ctx.fillStyle = 'rgba(194, 76, 43, 0.07)';
          ctx.fillRect(frontX - placketWpx / 2, startY, placketWpx, Math.max(1, endY - startY));
          ctx.strokeStyle = 'rgba(194, 76, 43, 0.85)';
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(frontX, startY);
          ctx.lineTo(frontX, endY);
          ctx.stroke();
          ctx.setLineDash([]);
          const pxPerCmY = cellH * (grid.rowsPerCm > 0 ? grid.rowsPerCm : 1);
          const radius = Math.max(2, Math.min(5, (btns.buttonholeSizeCm / stitchW) * cellW * 0.5));
          for (let i = 0; i < btns.buttonCount; i++) {
            const fromHemCm = btns.buttonStartCm + i * btns.buttonGapCm;
            const by = Math.max(startY + 4, Math.min(endY - 4, oy + gridH - fromHemCm * pxPerCmY - layout.rib.rows * cellH));
            ctx.beginPath();
            ctx.arc(frontX, by, radius, 0, Math.PI * 2);
            ctx.fillStyle = '#c24c2b';
            ctx.fill();
          }
          if (endY - startY >= 30) {
            drawBadge(
              ctx,
              `Placket · ${btns.buttonCount} buttons`,
              ox + gridW - 6,
              oy + 6,
              'right',
              'rgba(194,76,43,0.92)',
              '#ffffff',
            );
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
    if (selectedMotif && selectedMotif.visible && selectedMotif.id !== draggingMotifId) {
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
          ctx.lineWidth = rep === 0 ? 1.75 : 1.25;
          ctx.setLineDash(rep === 0 ? [] : [4, 3]);
          ctx.strokeRect(sx + 0.5, visTop + 0.5, sw - 1, visBot - visTop - 1);

          ctx.strokeStyle = rep === 0 ? '#e0603c' : 'rgba(224,96,60,0.6)';
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeRect(sx + 2, visTop + 2, Math.max(0, sw - 4), Math.max(0, visBot - visTop - 4));
        }
      }
      ctx.restore();
    }

    // 6a. Polished excess / overflow motif preview + garment-size crop overlay sitting ON TOP
    if (hasOverflow) {
      const rowWord = garmentMode === 'beanie' || garmentMode === 'mittens' ? 'rnds' : 'rows';
      const garmentName = garmentDisplayName(layout);

      ctx.save();
      const overflowHatch = getHatch('rgba(22, 30, 36, 0.045)', 'rgba(248, 250, 252, 0.25)');

      // Draw translucent motif excess cells in the outer margins
      for (const m of layout.motifs) {
        if (!m.visible || m.id === draggingMotifId) continue;
        const src = sourcesById[m.sourceChartId] ?? (m.sourceChartId === primaryDoc.id ? primaryDoc : null);
        if (!src) continue;
        const scaled = buildScaledMotifCells(m, src);
        const cmap = m.colorMap ?? {};
        const step = m.widthStitches + m.gapCols;

        const drawExcessCell = (x: number, y: number, hex: string) => {
          if (x + cellW <= GUTTER_LEFT || x >= boardW || y + cellH <= GUTTER_TOP || y >= boardH) return;
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.fillStyle = hex;
          ctx.fillRect(x, y, cellW, cellH);
          ctx.restore();
          if (cellW >= 6 && cellH >= 5) {
            ctx.strokeStyle = 'rgba(22, 30, 36, 0.12)';
            ctx.lineWidth = 0.5;
            ctx.strokeRect(x + 0.25, y + 0.25, cellW - 0.5, cellH - 0.5);
          }
        };

        const cellHexAt = (v: number): string | null => {
          if (v < 0 || v >= src.palette.length) return null;
          const origHex = src.palette[v]!.hex.toLowerCase();
          const mapped = cmap[origHex];
          if (mapped === 'transparent') return null;
          return mapped && /^#[0-9a-f]{6}$/.test(mapped) ? mapped : origHex;
        };

        for (let rep = 0; rep < Math.max(1, m.repeatX); rep++) {
          const startCol = Math.round(m.col) + rep * step;
          const startRow = Math.round(m.row);
          for (let mr = 0; mr < scaled.length; mr++) {
            const targetR = startRow + mr;
            const rowArr = scaled[mr]!;
            for (let mc = 0; mc < rowArr.length; mc++) {
              const hex = cellHexAt(rowArr[mc] ?? -1);
              if (!hex) continue;
              const rawC = startCol + mc;
              if (!layout.wrapX) {
                const out = targetR < 0 || targetR >= grid.rows || rawC < 0 || rawC >= grid.cols;
                if (out) {
                  drawExcessCell(ox + rawC * cellW, oy + targetR * cellH, hex);
                }
              } else {
                if (mc >= grid.cols) {
                  const excessCol = grid.cols + (mc - grid.cols);
                  drawExcessCell(ox + excessCol * cellW, oy + targetR * cellH, hex);
                } else if (targetR < 0 || targetR >= grid.rows) {
                  const dc = mod(rawC - shiftCols, grid.cols);
                  drawExcessCell(ox + dc * cellW, oy + targetR * cellH, hex);
                }
              }
            }
          }
        }
      }

      // Soft translucent frost hatch across the 4 outer crop bands so garment frame reads crisply on top
      if (overflowHatch) {
        ctx.fillStyle = overflowHatch;
        const innerW = boardW - gutterLeft - gutterRight;
        const innerBot = boardH - gutterBottom;
        if (oy > GUTTER_TOP) ctx.fillRect(gutterLeft, GUTTER_TOP, innerW, oy - GUTTER_TOP);
        if (oy + gridH < innerBot) ctx.fillRect(gutterLeft, oy + gridH, innerW, innerBot - (oy + gridH));
        if (ox > gutterLeft) ctx.fillRect(gutterLeft, oy, ox - gutterLeft, gridH);
        if (ox + gridW < boardW - gutterRight) ctx.fillRect(ox + gridW, oy, boardW - gutterRight - (ox + gridW), gridH);
      }

      // Dashed coral outline around the full selected motif footprint (including overflow)
      if (selectedMotif && selectedMotif.visible && selectedMotif.id !== draggingMotifId) {
        const topY = oy + selectedMotif.row * cellH;
        const hPx = selectedMotif.heightRounds * cellH;
        ctx.strokeStyle = 'rgba(194, 76, 43, 0.78)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 3]);
        if (!layout.wrapX) {
          const rawLeft = ox + selectedMotif.col * cellW;
          const rawW = selectedMotif.widthStitches * cellW;
          ctx.strokeRect(
            Math.max(GUTTER_LEFT + 1, rawLeft),
            Math.max(GUTTER_TOP + 1, topY),
            Math.min(boardW - 1, rawLeft + rawW) - Math.max(GUTTER_LEFT + 1, rawLeft),
            Math.min(boardH - 1, topY + hPx) - Math.max(GUTTER_TOP + 1, topY),
          );
        } else {
          const excessRightCols = Math.min(padRightCols, Math.max(0, selectedMotif.widthStitches - grid.cols));
          if (excessRightCols > 0) {
            ctx.strokeRect(
              ox + gridW + 0.5,
              Math.max(GUTTER_TOP + 1, topY) + 0.5,
              excessRightCols * cellW - 1,
              Math.min(boardH - 1, topY + hPx) - Math.max(GUTTER_TOP + 1, topY) - 1,
            );
          }
        }
        ctx.setLineDash([]);
      }

      // Garment size artboard frame floating cleanly ON TOP of the motif (crop overlay!)
      ctx.save();
      ctx.shadowColor = 'rgba(16, 24, 40, 0.16)';
      ctx.shadowBlur = 12;
      ctx.strokeStyle = '#185853';
      ctx.lineWidth = 2.5;
      ctx.strokeRect(ox + 0.5, oy + 0.5, gridW - 1, gridH - 1);
      ctx.restore();

      // Subtle crisp corner crop brackets at all 4 corners of the garment boundary
      const arm = Math.min(12, Math.max(7, Math.min(gridW, gridH) * 0.12));
      ctx.strokeStyle = '#161e24';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'square';
      ctx.beginPath();
      // TL
      ctx.moveTo(ox - 1, oy + arm); ctx.lineTo(ox - 1, oy - 1); ctx.lineTo(ox + arm, oy - 1);
      // TR
      ctx.moveTo(ox + gridW - arm, oy - 1); ctx.lineTo(ox + gridW + 1, oy - 1); ctx.lineTo(ox + gridW + 1, oy + arm);
      // BL
      ctx.moveTo(ox - 1, oy + gridH - arm); ctx.lineTo(ox - 1, oy + gridH + 1); ctx.lineTo(ox + arm, oy + gridH + 1);
      // BR
      ctx.moveTo(ox + gridW - arm, oy + gridH + 1); ctx.lineTo(ox + gridW + 1, oy + gridH + 1); ctx.lineTo(ox + gridW + 1, oy + gridH - arm);
      ctx.stroke();

      // Garment size label sitting prominently ON TOP of the overlapping motif along the top edge
      const frameLabel = `${garmentName} · ${grid.cols} st × ${grid.rows} ${rowWord} · ${grid.actualWidthCm}×${grid.actualHeightCm} cm`;
      const labelY = Math.max(GUTTER_TOP + 4, oy - 9);
      drawBadge(ctx, frameLabel, ox + gridW / 2, labelY, 'center', '#161e24', '#ffffff', {
        border: 'rgba(255,255,255,0.85)',
        shadow: true,
        font: '700 10px "DM Sans Variable", sans-serif',
        height: 19,
        padX: 8,
      });

      // Crisp caliper bracket lines showing exact excess stitches / rows
      const drawHBracket = (x0: number, x1: number, y: number, label: string) => {
        if (x1 - x0 < 10) return;
        ctx.strokeStyle = '#c24c2b';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
        ctx.moveTo(x0, y - 4);
        ctx.lineTo(x0, y + 4);
        ctx.moveTo(x1, y - 4);
        ctx.lineTo(x1, y + 4);
        ctx.stroke();
        drawBadge(ctx, label, (x0 + x1) / 2, y - 8, 'center', '#c24c2b', '#ffffff', {
          shadow: true,
          font: '700 9px "DM Sans Variable", sans-serif',
          height: 16,
          padX: 5,
        });
      };

      const drawVBracket = (y0: number, y1: number, x: number, label: string) => {
        if (y1 - y0 < 10) return;
        ctx.strokeStyle = '#c24c2b';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
        ctx.moveTo(x - 4, y0);
        ctx.lineTo(x + 4, y0);
        ctx.moveTo(x - 4, y1);
        ctx.lineTo(x + 4, y1);
        ctx.stroke();
        drawBadge(ctx, label, x + 6, (y0 + y1) / 2 - 8, 'left', '#c24c2b', '#ffffff', {
          shadow: true,
          font: '700 9px "DM Sans Variable", sans-serif',
          height: 16,
          padX: 5,
        });
      };

      const excessWidth = Math.max(0, ...(composed.overflows ?? []).map((o) => o.excessCols));
      const excessHeight = Math.max(0, ...(composed.overflows ?? []).map((o) => o.excessRows));
      if (padRightCols > 0) {
        const rightEnd = ox + gridW + padRightCols * cellW;
        const label = excessWidth > 0 ? `+${excessWidth} st` : `+${padRightCols} st`;
        drawHBracket(ox + gridW + 1, rightEnd - 1, Math.max(oy + 28, oy + gridH / 2), label);
      }
      if (padLeftCols > 0) {
        const leftStart = ox - padLeftCols * cellW;
        const label = excessWidth > 0 && padRightCols === 0 ? `+${excessWidth} st` : `+${padLeftCols} st`;
        drawHBracket(leftStart + 1, ox - 1, Math.max(oy + 28, oy + gridH / 2), label);
      }
      if (padTopRows > 0) {
        const topStart = oy - padTopRows * cellH;
        const label = excessHeight > 0 && padBottomRows === 0 ? `+${excessHeight} ${rowWord}` : `+${padTopRows} ${rowWord}`;
        drawVBracket(topStart + 1, oy - 1, ox + gridW + 10 <= boardW - 60 ? ox + gridW + 10 : Math.max(GUTTER_LEFT + 8, ox + gridW - 76), label);
      }
      if (padBottomRows > 0) {
        const botEnd = oy + gridH + padBottomRows * cellH;
        const label = excessHeight > 0 ? `+${excessHeight} ${rowWord}` : `+${padBottomRows} ${rowWord}`;
        drawVBracket(oy + gridH + 1, botEnd - 1, ox + gridW + 10 <= boardW - 60 ? ox + gridW + 10 : Math.max(GUTTER_LEFT + 8, ox + gridW - 76), label);
      }
      ctx.restore();
    }

    // Draw selected motif's orange resize handle last so it sits crisply above the crop overlay
    if (selectedMotif && selectedMotif.visible && !selectedMotif.locked && selectedMotif.id !== draggingMotifId) {
      const topY = oy + selectedMotif.row * cellH;
      const hPx = selectedMotif.heightRounds * cellH;
      const handleCol = layout.wrapX
        ? selectedMotif.widthStitches > grid.cols
          ? grid.cols + Math.min(padRightCols, selectedMotif.widthStitches - grid.cols)
          : mod(selectedMotif.col + selectedMotif.widthStitches - shiftCols, grid.cols) || grid.cols
        : selectedMotif.col + selectedMotif.widthStitches;
      const hx = clamp(ox + handleCol * cellW, GUTTER_LEFT + 8, boardW - 8);
      const hy = clamp(topY + hPx, GUTTER_TOP + 8, boardH - 8);
      ctx.save();
      ctx.fillStyle = '#e0603c';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hx, hy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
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

    // 6b. Wrap indicator badges

    // 7. Zone header strip + numbered gutters (pinned along left, right, top & bottom edges)
    ctx.fillStyle = '#ffffff';
    if (gutterLeft > 0) ctx.fillRect(0, 0, gutterLeft, boardH);
    if (gutterRight > 0) ctx.fillRect(boardW - gutterRight, 0, gutterRight, boardH);
    ctx.fillRect(0, 0, boardW, GUTTER_TOP);
    if (gutterBottom > 0) ctx.fillRect(0, boardH - gutterBottom, boardW, gutterBottom);
    if (padLeftCols > 0) {
      ctx.fillStyle = '#f8f9fb';
      ctx.fillRect(gutterLeft, 0, ox - gutterLeft, GUTTER_TOP);
    }
    if (padRightCols > 0) {
      ctx.fillStyle = '#f8f9fb';
      ctx.fillRect(ox + gridW, 0, boardW - gutterRight - (ox + gridW), GUTTER_TOP);
    }

    if (wrapGhostPx > 0) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(gutterLeft, 0, wrapGhostPx, GUTTER_TOP);
      ctx.fillRect(ox + gridW, 0, wrapGhostPx, GUTTER_TOP);
    }

    if (layout.wrapX) {
      const frontStart = Math.round(grid.cols * 0.25);
      const frontEnd = Math.round(grid.cols * 0.75);
      // Shade the center 50% window (facing you) soft teal and the outer curved-away wings slate
      for (let dc = 0; dc < grid.cols; dc++) {
        const isFacingWindow = dc >= frontStart && dc < frontEnd;
        ctx.fillStyle = isFacingWindow ? '#e6f3f1' : '#f1f3f5';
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
    if (gridView.showColTop) {
      ctx.moveTo(gutterLeft, ZONE_STRIP_H + 0.5);
      ctx.lineTo(boardW - gutterRight, ZONE_STRIP_H + 0.5);
    }
    if (gutterLeft > 0) {
      ctx.moveTo(gutterLeft + 0.5, 0);
      ctx.lineTo(gutterLeft + 0.5, boardH);
    }
    if (gutterRight > 0) {
      ctx.moveTo(boardW - gutterRight - 0.5, 0);
      ctx.lineTo(boardW - gutterRight - 0.5, boardH);
    }
    ctx.moveTo(0, GUTTER_TOP + 0.5);
    ctx.lineTo(boardW, GUTTER_TOP + 0.5);
    if (gutterBottom > 0) {
      ctx.moveTo(0, boardH - gutterBottom - 0.5);
      ctx.lineTo(boardW, boardH - gutterBottom - 0.5);
    }
    ctx.stroke();

    // Column labels (top & bottom).
    // When wrapped (wrapX), numbering always starts at 1 across the displayed view.
    ctx.font = '600 9px "DM Sans Variable", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let dc = 0; dc < grid.cols; dc++) {
      const baseIndex = layout.wrapX ? dc : dispToRealCol(dc);
      const num = gridView.colRtl ? grid.cols - baseIndex : baseIndex + 1;
      if (shouldShowNumberLabel(num, grid.cols, gridView.numberMode, cellW)) {
        ctx.fillStyle = num === 1 ? '#c24c2b' : '#667085';
        const cx = ox + dc * cellW + cellW / 2;
        if (gridView.showColTop) {
          ctx.fillText(String(num), cx, ZONE_STRIP_H + COL_NUM_H / 2);
        }
        if (gridView.showColBottom) {
          ctx.fillText(String(num), cx, boardH - gutterBottom / 2);
        }
      }
    }

    // Row labels (left & right). Defaults to bottom-to-top knitting numbering.
    for (let r = 0; r < grid.rows; r++) {
      const rndNum = gridView.rowBottomToTop ? grid.rows - r : r + 1;
      if (shouldShowNumberLabel(rndNum, grid.rows, gridView.numberMode, cellH)) {
        ctx.fillStyle = highlightRowSet.has(r) ? '#c24c2b' : '#667085';
        const ry = oy + r * cellH + cellH / 2;
        if (gridView.showRowLeft) {
          ctx.textAlign = 'right';
          ctx.fillText(String(rndNum), gutterLeft - 5, ry);
        }
        if (gridView.showRowRight) {
          ctx.textAlign = 'left';
          ctx.fillText(String(rndNum), boardW - gutterRight + 5, ry);
        }
      }
    }
  }, [
    boardW,
    boardH,
    originX,
    originY,
    gutterLeft,
    gutterRight,
    gutterBottom,
    GUTTER_TOP,
    gridView,
    padLeftCols,
    padRightCols,
    padTopRows,
    padBottomRows,
    hasOverflow,
    cellW,
    cellH,
    doc,
    grid,
    layout,
    garmentMode,
    composed.overflows,
    primaryDoc,
    sourcesById,
    selectedMotif,
    showGuides,
    showSymbols,
    highlightRowSet,
    highlightCellSet,
    shiftCols,
    dimBack,
    wrapGhostPx,
    wrappedEdgeBadges,
    beanieConstruction,
    mittenConstruction,
    mittenOptions,
    brimColor,
    draggingMotifId,
  ]);

  // Keep overlay canvas synced in physical size without thrashing GPU buffers
  const ensureOverlaySize = useCallback(() => {
    const ov = overlayCanvasRef.current;
    if (!ov) return null;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(boardW * dpr);
    const targetH = Math.round(boardH * dpr);
    if (prevOverlaySizeRef.current.w !== targetW || prevOverlaySizeRef.current.h !== targetH) {
      ov.width = targetW;
      ov.height = targetH;
      prevOverlaySizeRef.current = { w: targetW, h: targetH };
    }
    const ctx = ov.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }, [boardW, boardH]);

  const clearOverlay = useCallback(() => {
    const ctx = ensureOverlaySize();
    if (!ctx) return;
    ctx.clearRect(0, 0, boardW, boardH);
  }, [ensureOverlaySize, boardW, boardH]);

  // Smooth animated garment/motif overlay transition when switching garment mode or grid size
  useEffect(() => {
    const key = `${garmentMode}|${grid.cols}x${grid.rows}`;
    const nextGridW = grid.cols * cellW;
    const nextGridH = grid.rows * cellH;
    const nextMotifRect =
      selectedMotif && selectedMotif.visible
        ? {
            x: originX + (layout.wrapX ? mod(selectedMotif.col - shiftCols, grid.cols) : selectedMotif.col) * cellW,
            y: originY + selectedMotif.row * cellH,
            w: selectedMotif.widthStitches * cellW,
            h: selectedMotif.heightRounds * cellH,
          }
        : null;

    const prev = prevTransitionRef.current;
    prevTransitionRef.current = {
      key,
      ox: originX,
      oy: originY,
      gridW: nextGridW,
      gridH: nextGridH,
      motif: nextMotifRect,
    };

    if (!prev || prev.key === key || dragRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    if (animRafRef.current) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }

    const start = performance.now();
    const duration = 320;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

    const step = (now: number) => {
      if (dragRef.current) {
        animRafRef.current = null;
        return;
      }
      const rawT = Math.min(1, (now - start) / duration);
      const t = easeOutCubic(rawT);
      const fade = 1 - rawT * rawT;
      const ctx = ensureOverlaySize();
      if (!ctx) return;
      ctx.clearRect(0, 0, boardW, boardH);

      // Animated garment boundary frame morphing from old garment size to new garment size
      const bx = lerp(prev.ox, originX, t);
      const by = lerp(prev.oy, originY, t);
      const bw = lerp(prev.gridW, nextGridW, t);
      const bh = lerp(prev.gridH, nextGridH, t);

      ctx.save();
      ctx.globalAlpha = fade * 0.92;
      ctx.strokeStyle = '#185853';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = 'rgba(24, 88, 83, 0.24)';
      ctx.shadowBlur = 10;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.shadowBlur = 0;

      // Animated crisp corner brackets
      const arm = Math.min(14, Math.max(8, Math.min(bw, bh) * 0.1));
      ctx.strokeStyle = '#161e24';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(bx - 1, by + arm); ctx.lineTo(bx - 1, by - 1); ctx.lineTo(bx + arm, by - 1);
      ctx.moveTo(bx + bw - arm, by - 1); ctx.lineTo(bx + bw + 1, by - 1); ctx.lineTo(bx + bw + 1, by + arm);
      ctx.moveTo(bx - 1, by + bh - arm); ctx.lineTo(bx - 1, by + bh + 1); ctx.lineTo(bx + arm, by + bh + 1);
      ctx.moveTo(bx + bw - arm, by + bh + 1); ctx.lineTo(bx + bw + 1, by + bh + 1); ctx.lineTo(bx + bw + 1, by + bh - arm);
      ctx.stroke();

      // Animated motif footprint gliding smoothly into its new spot on the garment
      if (prev.motif && nextMotifRect) {
        const mx = lerp(prev.motif.x, nextMotifRect.x, t);
        const my = lerp(prev.motif.y, nextMotifRect.y, t);
        const mw = lerp(prev.motif.w, nextMotifRect.w, t);
        const mh = lerp(prev.motif.h, nextMotifRect.h, t);
        ctx.fillStyle = 'rgba(224, 96, 60, 0.10)';
        ctx.fillRect(mx, my, mw, mh);
        ctx.strokeStyle = '#e0603c';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(mx, my, mw, mh);
        ctx.setLineDash([]);
      }
      ctx.restore();

      if (rawT < 1) {
        animRafRef.current = requestAnimationFrame(step);
      } else {
        animRafRef.current = null;
        ctx.clearRect(0, 0, boardW, boardH);
      }
    };

    animRafRef.current = requestAnimationFrame(step);
    return () => {
      if (animRafRef.current) {
        cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
    };
  }, [garmentMode, grid.cols, grid.rows, originX, originY, cellW, cellH, boardW, boardH, selectedMotif, layout.wrapX, shiftCols, ensureOverlaySize]);

  // Cleanup any in-flight animation frames on unmount
  useEffect(() => {
    return () => {
      if (animRafRef.current) cancelAnimationFrame(animRafRef.current);
      if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
    };
  }, []);

  const pointToCell = useCallback(
    (clientX: number, clientY: number): { row: number; dispCol: number; realCol: number; x: number; y: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const dispCol = Math.floor((x - originX) / cellW);
      const row = Math.floor((y - originY) / cellH);
      const realCol = layout.wrapX ? mod(dispCol + shiftCols, grid.cols) : dispCol;
      return { row, dispCol, realCol, x, y };
    },
    [originX, originY, cellW, cellH, layout.wrapX, shiftCols, grid.cols],
  );

  const isOverResizeHandle = useCallback(
    (x: number, y: number): boolean => {
      if (!selectedMotif || !selectedMotif.visible || selectedMotif.locked) return false;
      const handleCol = layout.wrapX
        ? selectedMotif.widthStitches > grid.cols
          ? grid.cols + Math.min(padRightCols, selectedMotif.widthStitches - grid.cols)
          : mod(selectedMotif.col + selectedMotif.widthStitches - shiftCols, grid.cols) || grid.cols
        : selectedMotif.col + selectedMotif.widthStitches;
      const hx = clamp(originX + handleCol * cellW, GUTTER_LEFT + 8, boardW - 8);
      const hy = clamp(originY + (selectedMotif.row + selectedMotif.heightRounds) * cellH, GUTTER_TOP + 8, boardH - 8);
      return Math.hypot(x - hx, y - hy) <= 12;
    },
    [selectedMotif, originX, originY, boardW, boardH, padRightCols, layout.wrapX, shiftCols, grid.cols, cellW, cellH],
  );

  const buildMotifSprite = useCallback(
    (motif: GarmentMotifItem): HTMLCanvasElement | null => {
      const src = sourcesById[motif.sourceChartId] ?? (motif.sourceChartId === primaryDoc.id ? primaryDoc : null);
      if (!src) return null;
      const scaled = buildScaledMotifCells(motif, src);
      const w = Math.max(1, Math.round(motif.widthStitches * cellW));
      const h = Math.max(1, Math.round(motif.heightRounds * cellH));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const sctx = cv.getContext('2d');
      if (!sctx) return null;
      const cmap = motif.colorMap ?? {};
      for (let r = 0; r < scaled.length; r++) {
        const rowArr = scaled[r]!;
        for (let c = 0; c < rowArr.length; c++) {
          const v = rowArr[c] ?? -1;
          if (v < 0 || v >= src.palette.length) continue;
          const origHex = src.palette[v]!.hex.toLowerCase();
          const mapped = cmap[origHex];
          if (mapped === 'transparent') continue;
          sctx.fillStyle = mapped && /^#[0-9a-f]{6}$/i.test(mapped) ? mapped : origHex;
          sctx.fillRect(c * cellW, r * cellH, cellW + 0.3, cellH + 0.3);
        }
      }
      return cv;
    },
    [sourcesById, primaryDoc, cellW, cellH],
  );

  const paintDragOverlay = useCallback(() => {
    const drag = dragRef.current;
    const ctx = ensureOverlaySize();
    if (!ctx) return;
    ctx.clearRect(0, 0, boardW, boardH);
    if (!drag) return;

    const gridW = grid.cols * cellW;
    const gridH = grid.rows * cellH;
    const dxPx = drag.lastClientX - drag.startClientX;
    const dyPx = drag.lastClientY - drag.startClientY;

    // Draw crisp faint stitch grid lines right over a translucent motif rect so alignment reads clearly
    const drawOverlayGrid = (x: number, y: number, w: number, h: number, colsCount: number, rowsCount: number, startColAbs: number, startRowAbs: number) => {
      if (w <= 0 || h <= 0 || cellW < 3 || cellH < 3) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.lineWidth = 1;
      for (let i = 0; i <= colsCount; i++) {
        const lx = Math.round(x + i * cellW) + 0.5;
        const rc = mod(startColAbs + i, grid.cols);
        ctx.strokeStyle = rc % 10 === 0 ? 'rgba(22,30,36,0.34)' : rc % 5 === 0 ? 'rgba(22,30,36,0.22)' : 'rgba(22,30,36,0.12)';
        ctx.beginPath();
        ctx.moveTo(lx, y);
        ctx.lineTo(lx, y + h);
        ctx.stroke();
      }
      for (let r = 0; r <= rowsCount; r++) {
        const ly = Math.round(y + r * cellH) + 0.5;
        const fromBottom = grid.rows - (startRowAbs + r);
        ctx.strokeStyle = fromBottom % 10 === 0 ? 'rgba(22,30,36,0.34)' : fromBottom % 5 === 0 ? 'rgba(22,30,36,0.22)' : 'rgba(22,30,36,0.12)';
        ctx.beginPath();
        ctx.moveTo(x, ly);
        ctx.lineTo(x + w, ly);
        ctx.stroke();
      }
      ctx.restore();
    };

    if (drag.mode === 'move') {
      const dispOrigCol = drag.wrapX ? mod(drag.origCol - drag.shiftCols, grid.cols) : drag.origCol;
      const dispSnapCol = drag.wrapX ? mod(drag.nextCol - drag.shiftCols, grid.cols) : drag.nextCol;
      const snapY = originY + drag.nextRow * cellH;
      const floatX = originX + dispOrigCol * cellW + dxPx;
      const floatY = originY + drag.origRow * cellH + dyPx;

      // Center alignment snap guide
      if (drag.snappedCenter) {
        const centerDisp = drag.wrapX ? mod(Math.floor(grid.cols / 2) - drag.shiftCols, grid.cols) : Math.floor(grid.cols / 2);
        const centerX = originX + centerDisp * cellW;
        ctx.save();
        ctx.strokeStyle = 'rgba(24, 128, 118, 0.92)';
        ctx.lineWidth = 1.75;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(centerX, originY);
        ctx.lineTo(centerX, originY + gridH);
        ctx.stroke();
        ctx.setLineDash([]);
        drawBadge(ctx, 'Centered', centerX, originY + 4, 'center', '#185853', '#ffffff', { shadow: true });
        ctx.restore();
      }

      if (drag.wrapX) {
        // Wrapped garments (beanie / mittens): draw exact non-overlapping wrapped segments aligned to the stitch grid
        const step = drag.origW + drag.gapCols;
        const sprite = drag.motifSprite;
        const inBoundsW = Math.min(drag.origW, grid.cols);
        const excessCols = Math.max(0, drag.origW - grid.cols);

        for (let rep = 0; rep < Math.max(1, drag.repeatX); rep++) {
          const isPrimary = rep === 0;
          const segAlpha = isPrimary ? 0.42 : 0.24;
          const dispStartCol = mod(dispSnapCol + rep * step, grid.cols);
          const segments = placementColumnSegments(dispStartCol, inBoundsW, grid.cols);
          let srcColOffset = 0;

          for (const seg of segments) {
            const sx = originX + seg.startCol * cellW;
            const sw = seg.width * cellW;
            if (sprite) {
              const srcX = (srcColOffset / Math.max(1, drag.origW)) * sprite.width;
              const srcW = Math.max(0.5, (seg.width / Math.max(1, drag.origW)) * sprite.width);
              ctx.save();
              ctx.globalAlpha = segAlpha;
              ctx.drawImage(sprite, srcX, 0, srcW, sprite.height, sx, snapY, sw, drag.spriteH);
              ctx.restore();
            } else {
              ctx.save();
              ctx.fillStyle = `rgba(224, 96, 60, ${isPrimary ? 0.16 : 0.08})`;
              ctx.fillRect(sx, snapY, sw, drag.spriteH);
              ctx.restore();
            }

            // Crisp stitch grid lines drawn over the translucent motif
            drawOverlayGrid(sx, snapY, sw, drag.spriteH, seg.width, drag.origH, seg.startCol + drag.shiftCols, drag.nextRow);

            // Clean outline around each wrapped segment
            ctx.save();
            ctx.strokeStyle = isPrimary ? '#e0603c' : 'rgba(224, 96, 60, 0.55)';
            ctx.lineWidth = isPrimary ? 1.75 : 1.25;
            ctx.setLineDash(isPrimary ? [] : [4, 3]);
            ctx.strokeRect(sx + 0.5, snapY + 0.5, sw - 1, drag.spriteH - 1);
            ctx.restore();

            srcColOffset += seg.width;
          }

          // If motif is wider than circumference (common on mittens), show excess cleanly in the right margin only
          if (isPrimary && excessCols > 0 && sprite && padRightCols > 0) {
            const showExcessCols = Math.min(excessCols, padRightCols);
            const exX = originX + gridW;
            const exW = showExcessCols * cellW;
            const srcX = (grid.cols / Math.max(1, drag.origW)) * sprite.width;
            const srcW = Math.max(0.5, (showExcessCols / Math.max(1, drag.origW)) * sprite.width);
            ctx.save();
            ctx.globalAlpha = 0.24;
            ctx.drawImage(sprite, srcX, 0, srcW, sprite.height, exX, snapY, exW, drag.spriteH);
            ctx.globalAlpha = 1;
            ctx.strokeStyle = 'rgba(194, 76, 43, 0.72)';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([4, 3]);
            ctx.strokeRect(exX + 0.5, snapY + 0.5, exW - 1, drag.spriteH - 1);
            ctx.restore();
          }
        }

        const badgeAnchorX = clamp(
          originX + dispSnapCol * cellW + Math.min(inBoundsW, grid.cols - dispSnapCol) * cellW * 0.5,
          GUTTER_LEFT + 54,
          boardW - 54,
        );
        const rowWord = garmentMode === 'beanie' || garmentMode === 'mittens' ? 'Rnd' : 'Row';
        const dispRowNum = grid.rows - drag.nextRow;
        const extra = excessCols > 0 ? ` · +${excessCols} st over` : '';
        drawBadge(
          ctx,
          `${rowWord} ${dispRowNum}, St ${mod(drag.nextCol, grid.cols) + 1}${extra}`,
          badgeAnchorX,
          Math.max(GUTTER_TOP + 4, snapY - 22),
          'center',
          '#161e24',
          '#ffffff',
          { shadow: true, font: '700 9.5px "DM Sans Variable", sans-serif', height: 17, padX: 6 },
        );
      } else {
        // Flat garments (sweater / free): dashed snap box + translucent tracing-paper floating motif with grid lines
        const snapX = originX + dispSnapCol * cellW;
        ctx.save();
        ctx.strokeStyle = 'rgba(24, 88, 83, 0.85)';
        ctx.fillStyle = 'rgba(24, 88, 83, 0.06)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.fillRect(snapX, snapY, drag.spriteW, drag.spriteH);
        ctx.strokeRect(snapX + 0.5, snapY + 0.5, drag.spriteW - 1, drag.spriteH - 1);
        ctx.restore();

        const step = drag.origW + drag.gapCols;
        for (let rep = 0; rep < Math.max(1, drag.repeatX); rep++) {
          const isPrimary = rep === 0;
          const rx = floatX + rep * step * cellW;
          if (drag.motifSprite) {
            ctx.save();
            ctx.globalAlpha = isPrimary ? 0.42 : 0.24;
            ctx.drawImage(drag.motifSprite, rx, floatY, drag.spriteW, drag.spriteH);
            ctx.restore();
          } else {
            ctx.save();
            ctx.fillStyle = `rgba(224, 96, 60, ${isPrimary ? 0.16 : 0.08})`;
            ctx.fillRect(rx, floatY, drag.spriteW, drag.spriteH);
            ctx.restore();
          }

          // Crisp grid lines over the translucent floating motif so placement reads stitch-for-stitch
          drawOverlayGrid(rx, floatY, drag.spriteW, drag.spriteH, drag.origW, drag.origH, drag.nextCol + rep * step, drag.nextRow);

          ctx.save();
          ctx.strokeStyle = isPrimary ? '#e0603c' : 'rgba(224, 96, 60, 0.55)';
          ctx.lineWidth = isPrimary ? 1.75 : 1.25;
          ctx.setLineDash(isPrimary ? [] : [4, 3]);
          ctx.strokeRect(rx + 0.5, floatY + 0.5, drag.spriteW - 1, drag.spriteH - 1);
          ctx.restore();
        }

        const rowWord = 'Row';
        const dispRowNum = grid.rows - drag.nextRow;
        drawBadge(
          ctx,
          `${rowWord} ${dispRowNum}, St ${drag.nextCol + 1}`,
          clamp(floatX + drag.spriteW / 2, GUTTER_LEFT + 44, boardW - 44),
          Math.max(GUTTER_TOP + 4, floatY - 22),
          'center',
          '#161e24',
          '#ffffff',
          { shadow: true, font: '700 9.5px "DM Sans Variable", sans-serif', height: 17, padX: 6 },
        );
      }
    } else {
      const dispCol = drag.wrapX ? mod(drag.origCol - drag.shiftCols, grid.cols) : drag.origCol;
      const rx = originX + dispCol * cellW;
      const ry = originY + drag.origRow * cellH;
      const rw = drag.nextW * cellW;
      const rh = drag.nextH * cellH;

      ctx.save();
      ctx.fillStyle = 'rgba(224, 96, 60, 0.08)';
      ctx.fillRect(rx, ry, rw, rh);
      if (drag.motifSprite) {
        ctx.globalAlpha = 0.40;
        ctx.drawImage(drag.motifSprite, rx, ry, rw, rh);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      drawOverlayGrid(rx, ry, rw, rh, drag.nextW, drag.nextH, drag.origCol, drag.origRow);

      ctx.save();
      ctx.strokeStyle = '#e0603c';
      ctx.lineWidth = 1.75;
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      const hx = clamp(rx + rw, GUTTER_LEFT + 8, boardW - 8);
      const hy = clamp(ry + rh, GUTTER_TOP + 8, boardH - 8);
      ctx.fillStyle = '#e0603c';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hx, hy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      drawBadge(
        ctx,
        `${drag.nextW} × ${drag.nextH} st`,
        clamp(rx + rw, GUTTER_LEFT + 44, boardW - 44),
        Math.max(GUTTER_TOP + 4, ry + rh + 10),
        'center',
        '#161e24',
        '#ffffff',
        { shadow: true, font: '700 9.5px "DM Sans Variable", sans-serif', height: 17, padX: 6 },
      );
    }

    // Keep pinned top-left edge tidy
    if (gridW > 0 && gridH > 0) {
      ctx.clearRect(0, 0, GUTTER_LEFT, boardH);
      ctx.clearRect(0, 0, boardW, GUTTER_TOP);
    }
  }, [ensureOverlaySize, boardW, boardH, grid.cols, grid.rows, cellW, cellH, originX, originY, garmentMode, padRightCols]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = pointToCell(e.clientX, e.clientY);
    if (!pt) return;
    onClearHighlight?.();
    if (animRafRef.current) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }

    // Dragging the top zone strip horizontally rotates the tube / shifts the BOR seam directly
    if (
      layout.wrapX &&
      onPatchLayout &&
      pt.y >= 0 &&
      pt.y <= ZONE_STRIP_H &&
      pt.x >= originX &&
      pt.x <= originX + grid.cols * cellW
    ) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      borDragRef.current = { startClientX: e.clientX, origShift: shiftCols };
      setIsDraggingBor(true);
      setHoverInfo(null);
      return;
    }

    if (selectedMotif && isOverResizeHandle(pt.x, pt.y)) {
      const src = sourcesById[selectedMotif.sourceChartId] ?? (selectedMotif.sourceChartId === primaryDoc.id ? primaryDoc : null);
      const srcAspect = src ? src.width / Math.max(1, src.height) : selectedMotif.widthStitches / Math.max(1, selectedMotif.heightRounds);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      setIsDragging(true);
      setDraggingMotifId(selectedMotif.id);
      setHoverInfo(null);
      dragRef.current = {
        mode: 'resize',
        motifId: selectedMotif.id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        lastClientX: e.clientX,
        lastClientY: e.clientY,
        origCol: selectedMotif.col,
        origRow: selectedMotif.row,
        origW: selectedMotif.widthStitches,
        origH: selectedMotif.heightRounds,
        srcAspect,
        lockAspect: selectedMotif.lockAspect,
        moved: false,
        nextCol: selectedMotif.col,
        nextRow: selectedMotif.row,
        nextW: selectedMotif.widthStitches,
        nextH: selectedMotif.heightRounds,
        snappedCenter: false,
        motifSprite: buildMotifSprite(selectedMotif),
        spriteW: selectedMotif.widthStitches * cellW,
        spriteH: selectedMotif.heightRounds * cellH,
        repeatX: selectedMotif.repeatX,
        gapCols: selectedMotif.gapCols,
        wrapX: layout.wrapX,
        shiftCols,
      };
      return;
    }

    const inGarmentGrid = pt.row >= 0 && pt.row < grid.rows && pt.dispCol >= 0 && pt.dispCol < grid.cols;
    if (!inGarmentGrid && !hasOverflow) return;

    let hitId: string | null = inGarmentGrid ? (owner[pt.row]?.[pt.realCol] ?? null) : null;
    if (!hitId) {
      for (let i = layout.motifs.length - 1; i >= 0; i--) {
        const m = layout.motifs[i]!;
        if (!m.visible) continue;
        if (pt.row < m.row || pt.row >= m.row + m.heightRounds) continue;
        const step = m.widthStitches + m.gapCols;
        for (let rep = 0; rep < Math.max(1, m.repeatX); rep++) {
          const startCol = m.col + rep * step;
          if (!layout.wrapX) {
            if (pt.dispCol >= startCol && pt.dispCol < startCol + m.widthStitches) {
              hitId = m.id;
              break;
            }
          } else {
            const excessRight = Math.max(0, m.widthStitches - grid.cols);
            if (excessRight > 0 && pt.dispCol >= grid.cols && pt.dispCol < grid.cols + excessRight) {
              hitId = m.id;
              break;
            }
            const segs = placementColumnSegments(startCol, m.widthStitches, grid.cols);
            if (inGarmentGrid && segs.some((seg) => pt.realCol >= seg.startCol && pt.realCol < seg.startCol + seg.width)) {
              hitId = m.id;
              break;
            }
          }
        }
        if (hitId) break;
      }
    }

    onSelectMotif(hitId);
    if (!hitId) return;
    const hitMotif = layout.motifs.find((m) => m.id === hitId);
    if (!hitMotif || hitMotif.locked) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    setIsDragging(true);
    setDraggingMotifId(hitMotif.id);
    setHoverInfo(null);
    dragRef.current = {
      mode: 'move',
      motifId: hitMotif.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      lastClientX: e.clientX,
      lastClientY: e.clientY,
      origCol: hitMotif.col,
      origRow: hitMotif.row,
      origW: hitMotif.widthStitches,
      origH: hitMotif.heightRounds,
      srcAspect: 1,
      lockAspect: hitMotif.lockAspect,
      moved: false,
      nextCol: hitMotif.col,
      nextRow: hitMotif.row,
      nextW: hitMotif.widthStitches,
      nextH: hitMotif.heightRounds,
      snappedCenter: false,
      motifSprite: buildMotifSprite(hitMotif),
      spriteW: hitMotif.widthStitches * cellW,
      spriteH: hitMotif.heightRounds * cellH,
      repeatX: hitMotif.repeatX,
      gapCols: hitMotif.gapCols,
      wrapX: layout.wrapX,
      shiftCols,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const borDrag = borDragRef.current;
    if (borDrag && onPatchLayout) {
      const dxCols = Math.round((e.clientX - borDrag.startClientX) / cellW);
      const nextShift = normalizeBorShift(borDrag.origShift - dxCols, grid.cols);
      if (nextShift !== shiftCols) {
        onPatchLayout({ borShiftCols: nextShift });
      }
      return;
    }

    const drag = dragRef.current;
    if (drag) {
      drag.lastClientX = e.clientX;
      drag.lastClientY = e.clientY;
      const dxCols = Math.round((e.clientX - drag.startClientX) / cellW);
      const dyRows = Math.round((e.clientY - drag.startClientY) / cellH);
      if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) > 2) {
        drag.moved = true;
      }

      if (drag.mode === 'move') {
        let nextCol = drag.origCol + dxCols;
        const span = drag.repeatX * drag.origW + Math.max(0, drag.repeatX - 1) * drag.gapCols;
        const centeredCol = Math.round((grid.cols - span) / 2);
        if (Math.abs(nextCol - centeredCol) <= 1) {
          nextCol = centeredCol;
          drag.snappedCenter = true;
        } else {
          drag.snappedCenter = false;
        }
        if (drag.wrapX) {
          nextCol = mod(nextCol, grid.cols);
        }
        drag.nextCol = nextCol;
        drag.nextRow = drag.origRow + dyRows;
      } else {
        drag.snappedCenter = false;
        const nextW = clamp(drag.origW + dxCols, 2, Math.max(grid.cols, 200));
        const nextH = drag.lockAspect
          ? clamp(motifHeightForWidth(nextW, drag.srcAspect, grid.cellAspect), 2, Math.max(grid.rows, 200))
          : clamp(drag.origH + dyRows, 2, Math.max(grid.rows, 200));
        drag.nextW = nextW;
        drag.nextH = nextH;
      }

      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          paintDragOverlay();
        });
      }
      return;
    }

    const pt = pointToCell(e.clientX, e.clientY);
    const overZone = Boolean(
      layout.wrapX &&
        onPatchLayout &&
        pt &&
        pt.y >= 0 &&
        pt.y <= ZONE_STRIP_H &&
        pt.x >= originX &&
        pt.x <= originX + grid.cols * cellW,
    );
    setHoverZoneStrip((prev) => (prev === overZone ? prev : overZone));

    if (pt && pt.row >= 0 && pt.row < grid.rows && pt.dispCol >= 0 && pt.dispCol < grid.cols) {
      const hoverKey = `${pt.row},${pt.realCol}`;
      if (!loupeEnabled && lastHoverKeyRef.current === hoverKey) return;
      lastHoverKeyRef.current = hoverKey;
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
    } else if (lastHoverKeyRef.current !== '') {
      lastHoverKeyRef.current = '';
      setHoverInfo(null);
    }
  };

  const handlePointerUp = () => {
    if (borDragRef.current) {
      borDragRef.current = null;
      setIsDraggingBor(false);
      return;
    }
    const drag = dragRef.current;
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    setIsDragging(false);
    setDraggingMotifId(null);
    clearOverlay();
    if (!drag) return;
    dragRef.current = null;
    if (drag.moved) {
      if (drag.mode === 'move') {
        if (drag.nextCol !== drag.origCol || drag.nextRow !== drag.origRow) {
          onUpdateMotif(drag.motifId, { col: drag.nextCol, row: drag.nextRow, presetZone: 'custom' }, true);
        }
      } else if (drag.nextW !== drag.origW || drag.nextH !== drag.origH) {
        onUpdateMotif(drag.motifId, { widthStitches: drag.nextW, heightRounds: drag.nextH, presetZone: 'custom' }, true);
      }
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
      {/* Show slim top strip only when gauge override is out of sync */}
      {(layout.gridOverrides.cols !== null || layout.gridOverrides.rows !== null) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e7ec] bg-white px-3.5 py-1.5 text-[11.5px] text-[#667085] tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {constructionLabel && (
              <>
                <span className="font-semibold text-[#161e24]">{constructionLabel}</span>
                <span aria-hidden="true">·</span>
              </>
            )}
            <span className="inline-flex items-center gap-1.5 font-medium text-[#b45309]">
              <span>
                {grid.cols !== grid.plannedCols || grid.rows !== grid.plannedRows
                  ? 'Out of sync with gauge'
                  : 'Grid count locked'}
              </span>
              {onPatchLayout && (
                <button
                  type="button"
                  onClick={() => onPatchLayout({ gridOverrides: { cols: null, rows: null } })}
                  className="font-semibold underline hover:text-[#7c3f0c]"
                  title={`Sync grid back to gauge (${grid.plannedCols}×${grid.plannedRows} st)`}
                >
                  Sync
                </button>
              )}
            </span>
          </div>
        </div>
      )}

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
          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-[11px] text-[#667085]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1 font-medium">
                <Move className="h-3.5 w-3.5 text-coral" />
                Drag to move · Orange dot to resize
              </span>
              {layout.wrapX && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-[#c24c2b]" />
                    BOR seam
                    <span className="hidden text-[#8c95a3] sm:inline">(drag top strip to rotate)</span>
                    {shiftCols > 0 && <span className="tabular-nums text-coral-dark">· +{shiftCols} st</span>}
                  </span>
                </>
              )}
              {cellW <= 8 && !loupeEnabled && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => toggleLoupe()}
                    className="font-semibold text-teal-dark hover:underline"
                  >
                    Enable focus zoom for small stitches
                  </button>
                </>
              )}
            </div>

            {onPatchLayout && panelMode === 'body' && (
              <div className="flex shrink-0 items-center gap-1.5">
                {layout.wrapX && (
                  <button
                    type="button"
                    onClick={toggleDimBack}
                    aria-pressed={dimBack}
                    className={cn(
                      'rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition whitespace-nowrap',
                      dimBack
                        ? 'border-[#cbe3df] bg-[#e6f2f0] text-[#1b5c56]'
                        : 'border-[#dce1e8] bg-white text-[#667085] hover:text-[#161e24]',
                    )}
                    title={dimBack ? 'Wrapped-away side is dimmed for focus. Click to show full brightness.' : 'Showing full round brightness. Click to dim wrapped-away side.'}
                  >
                    {dimBack ? 'Dim back' : 'Full round'}
                  </button>
                )}
                <div
                  className="inline-flex items-center gap-0.5 rounded-lg border border-[#e4e7ec] bg-white p-0.5"
                  role="group"
                  aria-label="Flat or in the round view"
                >
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ wrapX: false })}
                    aria-pressed={!layout.wrapX}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition whitespace-nowrap',
                      !layout.wrapX
                        ? 'bg-[#161e24] text-white'
                        : 'text-[#667085] hover:text-[#161e24]',
                    )}
                  >
                    Flat
                  </button>
                  <button
                    type="button"
                    onClick={() => onPatchLayout({ wrapX: true })}
                    aria-pressed={layout.wrapX}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition whitespace-nowrap',
                      layout.wrapX
                        ? 'bg-[#22736c] text-white'
                        : 'text-[#667085] hover:text-[#161e24]',
                    )}
                  >
                    Round
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="relative overflow-hidden rounded-xl border border-[#d8dde5] bg-white shadow-[0_8px_28px_-14px_rgba(22,30,36,0.22)]">
            <canvas
              ref={canvasRef}
              style={{ width: boardW, height: boardH }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onDoubleClick={(e) => {
                if (!onOpenMotifInChart) return;
                const pt = pointToCell(e.clientX, e.clientY);
                if (!pt || pt.row < 0 || pt.row >= grid.rows || pt.realCol < 0 || pt.realCol >= grid.cols) return;
                const mId = owner[pt.row]?.[pt.realCol];
                if (mId) onOpenMotifInChart(mId);
              }}
              onPointerLeave={() => {
                lastHoverKeyRef.current = '';
                setHoverInfo(null);
                setHoverZoneStrip(false);
              }}
              className={cn(
                'block touch-none select-none',
                isDraggingBor
                  ? 'cursor-ew-resize'
                  : hoverZoneStrip
                    ? 'cursor-ew-resize'
                    : isDragging
                      ? 'cursor-grabbing'
                      : selectedMotif && !selectedMotif.locked
                        ? 'cursor-grab active:cursor-grabbing'
                        : 'cursor-default',
              )}
            />
            <canvas
              ref={overlayCanvasRef}
              style={{ width: boardW, height: boardH }}
              className="pointer-events-none absolute inset-0 block"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Contextual quick-action bar when a motif is selected */}
      {selectedMotif && !isDragging && (
        <div
          className="animate-pop pointer-events-none absolute inset-x-0 bottom-3 z-20 flex justify-center px-3"
          aria-live="polite"
        >
          <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-[#d8dde5] bg-white/95 px-2 py-1.5 shadow-[0_12px_28px_-10px_rgba(22,30,36,0.28)] backdrop-blur-xs">
            <span className="max-w-[140px] truncate px-1.5 text-[11.5px] font-semibold text-[#161e24]">
              {selectedMotif.label}
            </span>
            <span className="h-4 w-px shrink-0 bg-[#e4e7ec]" aria-hidden="true" />
            {onEditMotif && (
              <button
                type="button"
                onClick={() => onEditMotif(selectedMotif.id)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-[#161e24] transition hover:bg-[#f2f4f7] whitespace-nowrap"
                title="Quick-edit motif pixels in popup (E)"
              >
                <Pencil className="h-3 w-3 text-[#22736c]" />
                <span>Quick edit</span>
                <kbd className="hidden rounded border border-[#dce1e8] bg-[#f6f7f9] px-1 font-mono text-[9.5px] text-[#667085] sm:inline">E</kbd>
              </button>
            )}
            {onOpenMotifInChart && (
              <button
                type="button"
                onClick={() => onOpenMotifInChart(selectedMotif.id)}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-[#e6f2f0] px-2.5 text-[11px] font-semibold text-[#143733] transition hover:bg-[#d8ece9] whitespace-nowrap"
                title="Open motif in full Chart Editor (⇧E)"
              >
                <ExternalLink className="h-3 w-3 text-[#22736c]" />
                <span>Edit in chart</span>
                <kbd className="hidden rounded border border-[#b9dad5] bg-white/80 px-1 font-mono text-[9.5px] text-[#1b5c56] sm:inline">⇧E</kbd>
              </button>
            )}
            <span className="h-4 w-px shrink-0 bg-[#e4e7ec]" aria-hidden="true" />
            <button
              type="button"
              disabled={selectedMotif.locked}
              onClick={() => onUpdateMotif(selectedMotif.id, { flipX: !selectedMotif.flipX })}
              className={cn(
                'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition disabled:opacity-35',
                selectedMotif.flipX ? 'bg-[#161e24] text-white' : 'text-[#475467] hover:bg-[#f2f4f7] hover:text-[#161e24]',
              )}
              title="Mirror horizontally (H)"
              aria-label="Mirror motif horizontally"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={selectedMotif.locked}
              onClick={() => onUpdateMotif(selectedMotif.id, { flipY: !selectedMotif.flipY })}
              className={cn(
                'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition disabled:opacity-35',
                selectedMotif.flipY ? 'bg-[#161e24] text-white' : 'text-[#475467] hover:bg-[#f2f4f7] hover:text-[#161e24]',
              )}
              title="Mirror vertically (V)"
              aria-label="Mirror motif vertically"
            >
              <FlipVertical2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateMotif(selectedMotif.id, { locked: !selectedMotif.locked })}
              className={cn(
                'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition',
                selectedMotif.locked ? 'bg-[#fef3f0] text-[#b43d22]' : 'text-[#475467] hover:bg-[#f2f4f7] hover:text-[#161e24]',
              )}
              title={selectedMotif.locked ? 'Unlock motif (L)' : 'Lock motif (L)'}
              aria-label={selectedMotif.locked ? 'Unlock motif' : 'Lock motif'}
            >
              {selectedMotif.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            </button>
            {onDuplicateMotif && (
              <button
                type="button"
                onClick={() => onDuplicateMotif(selectedMotif.id)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#475467] transition hover:bg-[#f2f4f7] hover:text-[#161e24]"
                title="Duplicate motif (⌘D)"
                aria-label="Duplicate motif"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            )}
            {onDeleteMotif && (
              <button
                type="button"
                onClick={() => onDeleteMotif(selectedMotif.id)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#475467] transition hover:bg-[#fef3f0] hover:text-[#b43d22]"
                title="Delete motif (Delete)"
                aria-label="Delete motif"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Floating Hover Focus / Magnifier Loupe */}
      {loupeEnabled && hoverInfo && !isDragging && (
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
