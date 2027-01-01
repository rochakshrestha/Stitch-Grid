import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useHotkey, useHotkeys } from '@tanstack/react-hotkeys';
import { toast as sonnerToast } from 'sonner';
import {
  AlertTriangle,
  ArrowLeft,
  BetweenHorizontalStart,
  BetweenVerticalEnd,
  BetweenVerticalStart,
  BookOpen,
  BoxSelect,
  Braces,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ClipboardPaste,
  ClipboardPlus,
  Contrast,
  Columns3,
  Copy,
  CopyPlus,
  Crop,
  Download,
  Eraser,
  Expand,
  Eye,
  EyeOff,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  GitBranch,
  Grid3x3,
  Hand,
  History,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Lasso,
  LayoutGrid,
  Link2,
  ListChecks,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Minus,
  MoreHorizontal,
  MousePointer2,
  Move,
  PaintBucket,
  Paintbrush,
  PanelLeft,
  PanelRight,
  Pencil,
  Pipette,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Rows3,
  Ruler,
  Scaling,
  ScanSearch,
  Scissors,
  Search,
  Shirt,
  Shrink,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquareStack,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Wand2,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  BASE_LAYER_ID,
  CRAFTS,
  applyOps,
  baseLayer,
  computeStats,
  detectRepeatsInChart,
  finishedSizeForGrid,
  flattenLayers,
  generateLayerId,
  gridColLabel,
  gridRowLabel,
  planRepeatSplit,
  resolveChartLayers,
  type ChartLayer,
  type ChartOp,
  type ChartRecord,
  type GaugeSpec,
  type PaletteColor,
  type RepeatDetectionResult,
  type SweaterFrontStyle,
} from '@stitchgrid/core';
import { api, instructionsUrl, isVersionConflict, offlineChartUrl, renderUrl } from '@/lib/api';
import { EditorCanvas, type ClipboardData, type EditorCanvasHandle, type SymmetryMode, type Tool } from '@/components/editor/EditorCanvas';
import { PEN_TOUCH_GRACE_MS } from '@/lib/tablet-input';
import { PaletteRail } from '@/components/editor/PaletteRail';
import { LayersPanel } from '@/components/editor/LayersPanel';
import { CanvasContextMenu, type ContextMenuEntry } from '@/components/editor/CanvasContextMenu';
import { CommandPalette, type CommandItem } from '@/components/editor/CommandPalette';
import { SidebarAccordion } from '@/components/editor/SidebarAccordion';
import { InspectorPanel } from '@/components/editor/InspectorPanel';
import { QuickCreateChartPanel } from '@/components/editor/QuickCreateChartPanel';
import { InstructionsDrawer } from '@/components/editor/InstructionsDrawer';
import { PatternCheckDrawer } from '@/components/editor/PatternCheckDrawer';
import { HistoryDrawer } from '@/components/editor/HistoryDrawer';
import { DraftReviewDrawer } from '@/components/editor/DraftReviewDrawer';
import { ResizeDialog } from '@/components/editor/ResizeDialog';
import { ShiftChartDialog } from '@/components/editor/ShiftChartDialog';
import { ImportImageDialog } from '@/components/editor/ImportImageDialog';
import type { ImportedImagePayload } from '@/components/ImageImportStudio';
import { ExportDialog } from '@/components/editor/ExportDialog';
import { RepeatDialog } from '@/components/editor/RepeatDialog';
import { RepeatHintBanner } from '@/components/editor/RepeatHintBanner';
import { RepeatSplitDialog } from '@/components/editor/RepeatSplitDialog';
import { EditorViewMenu } from '@/components/editor/EditorViewMenu';
import { SpringPopover } from '@/components/SpringPopover';
import { loadEditorViewOptions, saveEditorViewOptions, type EditorViewOptions } from '@/lib/editor-view';
import { buildLayerHighlight, LAYER_HIGHLIGHT_DURATION_MS } from '@/lib/layer-highlight';
import {
  candidateToDetection,
  planCandidateSplit,
  type FindRepeatsReport,
  type RepeatCandidate,
  type RepeatLayerSummary,
} from '@/lib/repeat-finder';
import { findRepeatCandidatesAsync, summarizeLayerRepeatsAsync } from '@/lib/heavy-worker';
import { formatFinishedSize } from '@/lib/gauge';
import { KnitPreviewModal } from '@/components/editor/KnitPreviewModal';
import { TabletPreviewWorkspace } from '@/components/editor/TabletPreviewWorkspace';
import { ShortcutsHelpDialog } from '@/components/ShortcutsHelpDialog';
import { ResizeHandle } from '@/components/ResizeHandle';
import type { Garment } from '@/components/editor/KnitwearSvg';
import {
  cellsOfColorIds,
  clampMoveOffset,
  combineSelectionKeys,
  emptyCellsSelection,
  fillSelectionHoles,
  findConnectedCells,
  findDuplicateOffset,
  findPatternMatches,
  growSelectionCells,
  intersectCellKeys,
  invertSelectionCells,
  isCellsSelection,
  keyOf,
  mapCellKeys,
  nonEmptyCellsSelection,
  insertLineOps,
  parseKey,
  planNonOverwritingMove,
  planSelectionColorSwap,
  removeLineOps,
  scaleSelectionRect,
  selectionBounds,
  selectionOutlineCells,
  selectionToCellKeys,
  shiftSelectionForInsert,
  shrinkSelectionCells,
  SIMILAR_COLOR_MAX,
  SIMILAR_COLOR_THRESHOLD,
  similarColorIds,
  subtractCellKeys,
  transformCellsKeys,
  unionCellKeys,
  type CellsSelection,
  type CellsSelectionMode,
  type RectSelection,
  type SelectCombineOp,
  type SelectShapeMode,
  type Selection,
  type WandMode,
} from '@/lib/selection';
import { BrandMark } from '@/components/Brand';
import { editorShortcutGroups, formatShortcutChord } from '@/lib/shortcuts';
import {
  mirroredFillTargets,
  planFill,
  type FillBoundary,
  type FillConnectivity,
  type FillMode,
  type FillSettings,
} from '@/lib/fill';
import { CRAFT_META, cn, copyText } from '@/lib/utils';
import { clampCellSize, zoomCellSizeByWheel } from '@/lib/zoom';

export const Route = createFileRoute('/charts/$chartId')({
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => {
    const raw = typeof search.returnTo === 'string' ? search.returnTo : '';
    const safe =
      (raw.startsWith('/garment/') || raw.startsWith('/garments/')) && !raw.includes('..')
        ? raw
        : undefined;
    return safe ? { returnTo: safe } : {};
  },
  component: EditorPage,
});

interface Snapshot {
  width: number;
  height: number;
  palette: PaletteColor[];
  cells: number[][];
  layers?: ChartLayer[];
  activeLayerId?: string;
  label?: string;
}

function cloneLayers(layers: ChartLayer[]): ChartLayer[] {
  return layers.map((layer) => ({
    ...layer,
    cells: layer.cells.map((row) => row.slice()),
  }));
}

function snapshotOf(d: ChartRecord, label?: string): Snapshot {
  const resolved = resolveChartLayers(d);
  return {
    width: d.width,
    height: d.height,
    palette: d.palette.map((c) => ({ ...c })),
    cells: d.cells.map((row) => row.slice()),
    layers: cloneLayers(resolved.layers),
    activeLayerId: resolved.activeLayerId,
    ...(label ? { label } : {}),
  };
}

/** Cells of the active layer (falls back to the flattened grid for old charts). */
function activeCellsOf(doc: ChartRecord, activeLayerId: string): number[][] {
  const layer = (doc.layers ?? []).find((l) => l.id === activeLayerId);
  return layer ? layer.cells : doc.cells;
}

const LAYER_SCOPED_OPS = new Set<string>([
  'set',
  'clear',
  'rect',
  'fill',
  'line',
  'stamp',
  'replaceColor',
  'swapColors',
  'moveRegion',
  'flipRegion',
  'rotateRegion',
  'tileRegion',
  'scaleRegion',
]);

const ACTIVE_LAYER_CHANGING_OPS = new Set<string>(['layerAdd', 'layerDuplicate', 'layerRemove', 'layerActivate']);

/** Snapshot a rectangular section as palette color ids (null = empty cell). */
function extractRegion(doc: ChartRecord, sel: RectSelection, cells = doc.cells): ClipboardData {
  const out: Array<Array<string | null>> = [];
  for (let r = sel.row1; r <= sel.row2; r++) {
    const row: Array<string | null> = [];
    for (let c = sel.col1; c <= sel.col2; c++) {
      const idx = cells[r - 1]?.[c - 1] ?? -1;
      row.push(idx >= 0 ? (doc.palette[idx]?.id ?? null) : null);
    }
    out.push(row);
  }
  const width = sel.col2 - sel.col1 + 1;
  const height = sel.row2 - sel.row1 + 1;
  return { width, height, cells: out };
}

/** Snapshot an irregular pixel-set selection as a masked clipboard block. */
function extractCellsSelection(doc: ChartRecord, sel: CellsSelection, cells = doc.cells): ClipboardData {
  const bounds = selectionBounds(sel);
  if (!bounds) return { width: 0, height: 0, cells: [] };
  const wanted = new Set(sel.cells);
  const out: Array<Array<string | null>> = [];
  const mask: string[] = [];
  for (let r = bounds.row1; r <= bounds.row2; r++) {
    const row: Array<string | null> = [];
    for (let c = bounds.col1; c <= bounds.col2; c++) {
      if (wanted.has(keyOf(r, c))) {
        const idx = cells[r - 1]?.[c - 1] ?? -1;
        row.push(idx >= 0 ? (doc.palette[idx]?.id ?? null) : null);
        mask.push(`${r - bounds.row1},${c - bounds.col1}`);
      } else {
        row.push(null);
      }
    }
    out.push(row);
  }
  const width = bounds.col2 - bounds.col1 + 1;
  const height = bounds.row2 - bounds.row1 + 1;
  return { width, height, cells: out, mask, mode: sel.mode, colorId: sel.colorId, colorIds: sel.colorIds, label: sel.label };
}

const ALT_KEY_LABEL =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(`${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`)
    ? 'Option'
    : 'Alt';

// Paint tools that keep the current tool active when a palette color is selected.
const COLOR_PAINT_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['draw', 'fill', 'line', 'rect']);

const TOOLS: Array<{ id: Tool; icon: typeof Pencil; label: string; key: string; altTip?: string }> = [
  { id: 'draw', icon: Pencil, label: 'Draw', key: 'B', altTip: `${ALT_KEY_LABEL}-drag: copy selection · ${ALT_KEY_LABEL}-click: Pick color (I)` },
  { id: 'erase', icon: Eraser, label: 'Erase', key: 'E', altTip: `${ALT_KEY_LABEL}-drag: copy selection · ${ALT_KEY_LABEL}-click: Pick color (I)` },
  { id: 'select', icon: MousePointer2, label: 'Select section', key: 'S', altTip: `Box, Lasso, or Paint · Shift-drag: add · ${ALT_KEY_LABEL}-drag: subtract` },
  { id: 'wand', icon: Wand2, label: 'Select color (wand)', key: 'W', altTip: `${ALT_KEY_LABEL}-click: Subtract from selection` },
  { id: 'fill', icon: PaintBucket, label: 'Fill area', key: 'G', altTip: `${ALT_KEY_LABEL}-click: Pick color (I)` },
  { id: 'line', icon: Minus, label: 'Line', key: 'L', altTip: `${ALT_KEY_LABEL}-click: Pick color (I)` },
  { id: 'rect', icon: Square, label: 'Rectangle', key: 'R', altTip: `${ALT_KEY_LABEL}-click: Pick color (I)` },
  { id: 'eyedrop', icon: Pipette, label: 'Pick color', key: 'I', altTip: `${ALT_KEY_LABEL}-click: Pick color (I)` },
];

function EditorPage() {
  const { chartId } = Route.useParams();
  const { returnTo } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const chartQuery = useQuery({
    queryKey: ['chart', chartId],
    queryFn: () => api.getChart(chartId),
    retry: false,
  });
  const allChartsQuery = useQuery({
    queryKey: ['charts'],
    queryFn: api.listCharts,
    staleTime: 30_000,
  });

  const [doc, setDoc] = useState<ChartRecord | null>(null);
  const docRef = useRef<ChartRecord | null>(null);
  const [activeLayerId, setActiveLayerId] = useState('');
  const [selectedLayerGroupId, setSelectedLayerGroupId] = useState<string | null>(null);
  const [layerHighlightPulse, setLayerHighlightPulse] = useState<{ startedAt: number; seq: number } | null>(null);
  const layerHighlightTimerRef = useRef<number | null>(null);
  const cancelLayerHighlight = useCallback(() => {
    if (layerHighlightTimerRef.current !== null) {
      window.clearTimeout(layerHighlightTimerRef.current);
      layerHighlightTimerRef.current = null;
    }
    setLayerHighlightPulse(null);
  }, []);
  const pulseLayerHighlight = useCallback(() => {
    if (layerHighlightTimerRef.current !== null) {
      window.clearTimeout(layerHighlightTimerRef.current);
    }
    setLayerHighlightPulse((prev) => ({ startedAt: performance.now(), seq: (prev?.seq ?? 0) + 1 }));
    layerHighlightTimerRef.current = window.setTimeout(() => {
      layerHighlightTimerRef.current = null;
      setLayerHighlightPulse(null);
      setSelectedLayerGroupId(null);
    }, LAYER_HIGHLIGHT_DURATION_MS);
  }, []);
  useEffect(
    () => () => {
      if (layerHighlightTimerRef.current !== null) {
        window.clearTimeout(layerHighlightTimerRef.current);
      }
    },
    [],
  );
  const [selectedColorId, setSelectedColorId] = useState('');
  const [showSymbols, setShowSymbols] = useState(false);
  const [viewOptions, setViewOptions] = useState<EditorViewOptions>(() => loadEditorViewOptions());
  const [viewOpen, setViewOpen] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [tool, setTool] = useState<Tool>('select');
  const [cellSize, setCellSize] = useState(28);
  const [showPanel, setShowPanel] = useState<boolean>(() => {
    try {
      // On phones the details panel is an overlay — keep it closed until requested.
      return window.matchMedia('(min-width: 1024px)').matches;
    } catch {
      return true;
    }
  });
  const [panelWidth, setPanelWidth] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('stitchgrid:editor-panel-width'));
      if (Number.isFinite(saved) && saved >= 240 && saved <= 480) return Math.round(saved);
    } catch {
      /* ignore */
    }
    return 300;
  });
  const [draggingPanel, setDraggingPanel] = useState(false);
  const updatePanelWidth = useCallback((w: number) => {
    setPanelWidth(w);
    try {
      window.localStorage.setItem('stitchgrid:editor-panel-width', String(w));
    } catch {
      /* ignore */
    }
  }, []);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [checkOpen, setCheckOpen] = useState(false);
  const [repeatDialogOpen, setRepeatDialogOpen] = useState(false);
  const [repeatReview, setRepeatReview] = useState<RepeatDetectionResult | null>(null);
  const [repeatAuto, setRepeatAuto] = useState<RepeatDetectionResult | null>(null);
  const [repeatAutoMeta, setRepeatAutoMeta] = useState<{ kindLabel?: string; alternateCount: number } | null>(null);
  const [dismissedRepeatSig, setDismissedRepeatSig] = useState('');
  const [repeatTargetLayerId, setRepeatTargetLayerId] = useState('');
  const [repeatScope, setRepeatScope] = useState<'layer' | 'selection'>('layer');
  const [repeatAllowTransforms, setRepeatAllowTransforms] = useState(true);
  const [repeatIgnoreBg, setRepeatIgnoreBg] = useState(false);
  const [repeatMinPartial, setRepeatMinPartial] = useState(0.5);
  const [repeatMinSimilarity, setRepeatMinSimilarity] = useState(1);
  const [repeatSelectedCandidateId, setRepeatSelectedCandidateId] = useState<string | null>(null);
  const [repeatHoveredCopy, setRepeatHoveredCopy] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [draftsOpen, setDraftsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [arrangeOpen, setArrangeOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [studioMoreOpen, setStudioMoreOpen] = useState(false);
  const [showToolLabels, setShowToolLabels] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('stitchgrid:editor-tool-labels') === '1';
    } catch {
      return false;
    }
  });
  const toggleToolLabels = useCallback(() => {
    setShowToolLabels((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('stitchgrid:editor-tool-labels', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const [symmetry, setSymmetry] = useState<SymmetryMode>({ horizontal: false, vertical: false });
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; cell: { row: number; col: number } | null } | null>(null);
  const [resizeOpen, setResizeOpen] = useState(false);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [newChartOpen, setNewChartOpen] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  const [pinching, setPinching] = useState(false);
  const [touchPanMode, setTouchPanMode] = useState(false);
  const [penCapable, setPenCapable] = useState<boolean>(() => {
    try {
      return window.matchMedia('(any-pointer: pen)').matches;
    } catch {
      return false;
    }
  });
  const [fingerDraw, setFingerDraw] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('stitchgrid:finger-draw');
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      /* ignore */
    }
    try {
      return !window.matchMedia('(any-pointer: pen)').matches;
    } catch {
      return true;
    }
  });
  const toggleFingerDraw = useCallback(() => {
    setFingerDraw((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('stitchgrid:finger-draw', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      if (next) setTouchPanMode(false);
      return next;
    });
  }, []);
  const [toolDock, setToolDock] = useState<'left' | 'right' | 'top' | 'bottom'>(() => {
    try {
      const saved = window.localStorage.getItem('stitchgrid:tool-dock');
      if (saved === 'left' || saved === 'right' || saved === 'top' || saved === 'bottom') return saved;
    } catch {
      /* ignore */
    }
    return 'left';
  });
  const changeToolDock = useCallback((next: 'left' | 'right' | 'top' | 'bottom') => {
    setToolDock(next);
    try {
      window.localStorage.setItem('stitchgrid:tool-dock', next);
    } catch {
      /* ignore */
    }
  }, []);
  const [altHeld, setAltHeld] = useState(false);
  useEffect(() => {
    const isAlt = (e: KeyboardEvent) =>
      e.key === 'Alt' || e.key === 'Option' || e.code === 'AltLeft' || e.code === 'AltRight';
    const onKeyDown = (e: KeyboardEvent) => {
      if (isAlt(e)) setAltHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (isAlt(e)) setAltHeld(false);
    };
    const onBlur = () => setAltHeld(false);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, []);
  const [toolFlash, setToolFlash] = useState(0);
  const [importPending, setImportPending] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [knitOpen, setKnitOpen] = useState(false);
  const [knitGarment, setKnitGarment] = useState<Garment>('sweater');
  const [knitSweaterFront, setKnitSweaterFront] = useState<SweaterFrontStyle>('pullover');
  const [tabletWorkspace, setTabletWorkspace] = useState<'chart' | 'preview'>('chart');
  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia('(min-width: 1024px)');
    } catch {
      return;
    }
    const onChange = () => {
      if (mq.matches) setTabletWorkspace('chart');
    };
    onChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);
  const [wandMode, setWandMode] = useState<WandMode>(() => {
    try {
      const saved = window.localStorage.getItem('stitchgrid:wand-mode');
      if (saved === 'same' || saved === 'similar' || saved === 'connected') return saved;
    } catch {
      /* ignore */
    }
    return 'same';
  });
  const [wandScope, setWandScope] = useState<'selection' | 'layer'>(() => {
    try {
      const saved = window.localStorage.getItem('stitchgrid:wand-scope');
      if (saved === 'selection' || saved === 'layer') return saved;
    } catch {
      /* ignore */
    }
    return 'selection';
  });
  const [wandTolerance, setWandTolerance] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('stitchgrid:wand-tolerance');
      if (saved !== null) {
        const n = Number(saved);
        if (Number.isFinite(n)) return Math.max(0, Math.min(SIMILAR_COLOR_MAX, Math.round(n)));
      }
    } catch {
      /* ignore */
    }
    return SIMILAR_COLOR_THRESHOLD;
  });
  /** Swatches the user clicked to exclude for the currently previewed base color. */
  const [wandExcluded, setWandExcluded] = useState<{ baseId: string; ids: string[] }>({ baseId: '', ids: [] });
  const [selectShape, setSelectShape] = useState<SelectShapeMode>(() => {
    try {
      const saved = window.localStorage.getItem('stitchgrid:select-shape');
      if (saved === 'rect' || saved === 'lasso' || saved === 'brush') return saved;
    } catch {
      /* ignore */
    }
    return 'rect';
  });
  const [selectOp, setSelectOp] = useState<SelectCombineOp>('replace');
  const [fillBoundary, setFillBoundary] = useState<FillBoundary>(() => {
    try {
      return window.localStorage.getItem('stitchgrid:fill-boundary') === 'active' ? 'active' : 'visible';
    } catch {
      return 'visible';
    }
  });
  const [fillConnectivity, setFillConnectivity] = useState<FillConnectivity>(() => {
    try {
      return window.localStorage.getItem('stitchgrid:fill-connectivity') === '8' ? 8 : 4;
    } catch {
      return 4;
    }
  });
  const [fillMode, setFillMode] = useState<FillMode>(() => {
    try {
      return window.localStorage.getItem('stitchgrid:fill-mode') === 'all' ? 'all' : 'connected';
    } catch {
      return 'connected';
    }
  });
  const [fillTolerance, setFillTolerance] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('stitchgrid:fill-tolerance');
      if (saved !== null) {
        const n = Number(saved);
        if (Number.isFinite(n)) return Math.max(0, Math.min(SIMILAR_COLOR_MAX, Math.round(n)));
      }
    } catch {
      /* ignore */
    }
    return 0;
  });
  const fillSettings = useMemo<FillSettings>(
    () => ({
      boundary: fillBoundary,
      connectivity: fillConnectivity,
      mode: fillMode,
      tolerance: fillTolerance,
    }),
    [fillBoundary, fillConnectivity, fillMode, fillTolerance],
  );
  const [selectionBarVertical, setSelectionBarVertical] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('stitchgrid:selection-bar-vertical') === '1';
    } catch {
      return false;
    }
  });
  const [selectionBarPinned, setSelectionBarPinned] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('stitchgrid:selection-bar-pinned') !== '0';
    } catch {
      return true;
    }
  });
  const [selectionBarLabels, setSelectionBarLabels] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('stitchgrid:selection-bar-labels') !== '0';
    } catch {
      return true;
    }
  });
  const [selection, setSelection] = useState<Selection | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardData | null>(null);
  const [pasteMode, setPasteMode] = useState(false);
  const [pasteNewLayer, setPasteNewLayer] = useState(false);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number } | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState<{ message: string; latestVersion?: number; latest: ChartRecord | null; canRetry: boolean } | null>(null);
  const [presence, setPresence] = useState<Array<{ id: string; name: string }>>([]);
  const [, bumpHist] = useReducer((x: number) => x + 1, 0);

  const selectionRef = useRef<Selection | null>(null);
  selectionRef.current = selection;
  const clipboardRef = useRef<ClipboardData | null>(null);
  clipboardRef.current = clipboard;
  const activeLayerIdRef = useRef('');
  const pasteNewLayerRef = useRef(false);
  pasteNewLayerRef.current = pasteNewLayer;

  const undoRef = useRef<Snapshot[]>([]);
  const redoRef = useRef<Snapshot[]>([]);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const queueEpochRef = useRef(0);
  const conflictRetryRef = useRef<(() => void) | null>(null);
  const clientIdRef = useRef<string>(
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `web-${Math.random().toString(36).slice(2)}`,
  );
  const pendingRef = useRef(0);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const fittedRef = useRef<string | null>(null);
  const cellSizeRef = useRef(cellSize);
  cellSizeRef.current = cellSize;
  const spaceHeldRef = useRef(false);
  const panRef = useRef<{ pointerId: number; startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const touchPointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const suppressTouchRef = useRef(false);
  const pinchRef = useRef<{ startDist: number; startCell: number; fx: number; fy: number } | null>(null);
  const pinchMidRef = useRef({ x: 0, y: 0 });
  const pinchFrameRef = useRef<number | null>(null);
  const editorRef = useRef<EditorCanvasHandle | null>(null);
  const fingerDrawRef = useRef(fingerDraw);
  fingerDrawRef.current = fingerDraw;
  /** True while a pen owns a canvas gesture; suppresses touch pinch/pan/palm handling. */
  const penActiveRef = useRef(false);
  /** Timestamp until which touches are treated as palm/resting-hand contacts after pen activity. */
  const penGraceUntilRef = useRef(0);
  const handlePenEvent = useCallback((active: boolean) => {
    penActiveRef.current = active;
    penGraceUntilRef.current = performance.now() + PEN_TOUCH_GRACE_MS;
    if (!active) return;
    // Pen wins over any touch gesture already tracked by the viewport.
    touchPointersRef.current.clear();
    suppressTouchRef.current = false;
    if (panRef.current) {
      const vp = viewportRef.current;
      try {
        if (vp?.hasPointerCapture(panRef.current.pointerId)) vp.releasePointerCapture(panRef.current.pointerId);
      } catch {
        /* ignore */
      }
      panRef.current = null;
      setPanning(false);
    }
    if (pinchRef.current) {
      pinchRef.current = null;
      if (pinchFrameRef.current !== null) {
        cancelAnimationFrame(pinchFrameRef.current);
        pinchFrameRef.current = null;
      }
      setPinching(false);
    }
  }, []);
  const isTouchSuppressedByPen = useCallback(() => {
    return penActiveRef.current || performance.now() < penGraceUntilRef.current;
  }, []);

  const handleExportMenuClickCapture = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement | null)?.closest?.('a');
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    if (!href) return;
    const download = anchor.getAttribute('download');
    const hadActive = editorRef.current?.hasActiveStroke() ?? false;
    editorRef.current?.flushActiveStroke();
    setExportOpen(false);
    if (!hadActive) return;
    // Wait for the in-flight stroke save to land before the server-rendered download reads the chart.
    e.preventDefault();
    void queueRef.current
      .then(() => {
        const a = document.createElement('a');
        a.href = href;
        if (download) a.download = download;
        document.body.appendChild(a);
        a.click();
        a.remove();
      })
      .catch(() => {});
  }, []);

  // Track pen capability changes (e.g. Apple Pencil paired/unpaired).
  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia('(any-pointer: pen)');
    } catch {
      return;
    }
    const onChange = () => setPenCapable(mq.matches);
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);

  const applyDoc = useCallback(
    (next: ChartRecord) => {
      docRef.current = next;
      setDoc(next);
      queryClient.setQueryData(['chart', chartId], next);
    },
    [queryClient, chartId],
  );

  useEffect(() => {
    saveEditorViewOptions(viewOptions);
  }, [viewOptions]);

  const updateViewOptions = useCallback((patch: Partial<EditorViewOptions>) => {
    setViewOptions((prev) => ({ ...prev, ...patch }));
  }, []);

  const notify = useCallback((text: string, kind: 'info' | 'success' | 'error' = 'info') => {
    if (kind === 'error') sonnerToast.error(text, { duration: 4200 });
    else if (kind === 'success') sonnerToast.success(text);
    else sonnerToast(text);
  }, []);

  const handleConflict = useCallback(
    async (err: unknown, retry?: () => void) => {
      if (!isVersionConflict(err)) return false;
      queueEpochRef.current += 1;
      pendingRef.current = 0;
      let latest: ChartRecord | null = null;
      try {
        latest = await api.getChart(chartId);
      } catch {
        /* still show the conflict notice */
      }
      const data = (err as { data?: any }).data ?? {};
      const meta = data.latestMeta;
      const actor = meta?.actor || meta?.source || 'Another client';
      const latestVersion = data.currentVersion ?? meta?.version ?? latest?.version;
      if (latest) {
        const resolved = resolveChartLayers(latest);
        activeLayerIdRef.current = resolved.activeLayerId;
        setActiveLayerId(resolved.activeLayerId);
        applyDoc(latest);
        setTitleInput(latest.title);
      }
      conflictRetryRef.current = retry ?? null;
      setSaving(false);
      setConflict({
        message: `${actor} updated this chart${latestVersion ? ` to v${latestVersion}` : ''} while you were editing. Your view has been refreshed to the latest version.`,
        latestVersion,
        latest,
        canRetry: Boolean(retry),
      });
      return true;
    },
    [activeLayerIdRef, applyDoc, chartId, setTitleInput],
  );

  const dismissConflict = useCallback(() => {
    setConflict(null);
    conflictRetryRef.current = null;
  }, []);

  const retryOnLatest = useCallback(() => {
    const retry = conflictRetryRef.current;
    setConflict(null);
    conflictRetryRef.current = null;
    if (retry) retry();
  }, []);

  const handleRemoteChartEvent = useCallback(
    async (payload: { version?: number; updatedAt?: string; actor?: string | null; note?: string | null; kind?: string }) => {
      const cur = docRef.current;
      if (!cur) return;
      const newerVersion = typeof payload.version === 'number' && payload.version > cur.version;
      const newerTimestamp = typeof payload.updatedAt === 'string' && payload.updatedAt > cur.updatedAt;
      if (!newerVersion && !newerTimestamp) return;
      if (pendingRef.current > 0) return; // let the pending save detect the conflict (409)
      try {
        const latest = await api.getChart(chartId);
        if (pendingRef.current > 0) return;
        if (latest.version <= (docRef.current?.version ?? 0) && latest.updatedAt <= (docRef.current?.updatedAt ?? '')) return;
        const resolved = resolveChartLayers(latest);
        activeLayerIdRef.current = resolved.activeLayerId;
        setActiveLayerId(resolved.activeLayerId);
        applyDoc(latest);
        setTitleInput(latest.title);
        queryClient.invalidateQueries({ queryKey: ['charts'] });
        queryClient.invalidateQueries({ queryKey: ['versions', chartId] });
        const who = payload.actor || 'Another client';
        const what = payload.note ? ` (${payload.note})` : '';
        notify(`${who} updated this chart to v${latest.version}${what} — refreshed.`, 'info');
      } catch {
        /* transient network error; EventSource will reconnect */
      }
    },
    [applyDoc, chartId, notify, queryClient],
  );

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let closed = false;
    const clientId = clientIdRef.current;
    const es = new EventSource(`/api/charts/${encodeURIComponent(chartId)}/events`);
    const parse = (event: Event) => {
      try {
        return JSON.parse((event as MessageEvent<string>).data);
      } catch {
        return null;
      }
    };
    es.addEventListener('hello', (event) => {
      const data = parse(event);
      if (data?.presence) setPresence(data.presence);
    });
    es.addEventListener('chart', (event) => {
      const data = parse(event);
      if (data) void handleRemoteChartEvent(data);
    });
    es.addEventListener('presence', (event) => {
      const data = parse(event);
      if (Array.isArray(data?.participants)) setPresence(data.participants);
    });
    const beat = () => {
      if (closed) return;
      void fetch(`/api/charts/${encodeURIComponent(chartId)}/presence`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
        body: JSON.stringify({ clientId, name: 'Web editor' }),
      }).catch(() => {});
    };
    const beatTimer = window.setInterval(beat, 15_000);
    const firstBeat = window.setTimeout(beat, 400);
    return () => {
      closed = true;
      window.clearInterval(beatTimer);
      window.clearTimeout(firstBeat);
      es.close();
    };
  }, [chartId, handleRemoteChartEvent]);

  // Hydrate local editor state when the chart loads (or the route param changes).
  useEffect(() => {
    const data = chartQuery.data;
    if (!data) return;
    if (docRef.current?.id === data.id) return;
    const resolvedLayers = resolveChartLayers(data);
    docRef.current = data;
    setDoc(data);
    setActiveLayerId(resolvedLayers.activeLayerId);
    activeLayerIdRef.current = resolvedLayers.activeLayerId;
    setSelectedLayerGroupId(null);
    cancelLayerHighlight();
    setTitleInput(data.title);
    setSelectedColorId((cur) => (data.palette.some((c) => c.id === cur) ? cur : (data.palette[0]?.id ?? '')));
    setShowSymbols(CRAFTS[data.craft].showSymbols);
    setTool('select');
    setSelection(null);
    setClipboard(null);
    setPasteMode(false);
    setPasteNewLayer(false);
    setHoverCell(null);
    undoRef.current = [];
    redoRef.current = [];
    bumpHist();
    fittedRef.current = null;
    setRepeatAuto(null);
    setRepeatReview(null);
    setRepeatDialogOpen(false);
  }, [chartQuery.data, cancelLayerHighlight]);

  // Load the per-chart repeat-hint dismissal when switching charts.
  useEffect(() => {
    let saved = '';
    try {
      saved = window.localStorage.getItem(`stitchgrid:repeat-dismissed:${chartId}`) ?? '';
    } catch {
      /* ignore */
    }
    setDismissedRepeatSig(saved);
    setRepeatAuto(null);
    setRepeatAutoMeta(null);
    setRepeatReview(null);
    setRepeatDialogOpen(false);
    setRepeatHoveredCopy(null);
  }, [chartId]);

  // Automatic repeat hint: debounced scan of the active layer after edits/undo/layer switches.
  useEffect(() => {
    if (!doc) {
      setRepeatAuto(null);
      setRepeatAutoMeta(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      const latest = docRef.current;
      if (!latest) return;
      try {
        const resolved = resolveChartLayers(latest);
        const requested = activeLayerIdRef.current;
        const layerId = resolved.layers.some((l) => l.id === requested) ? requested : resolved.activeLayerId;
        void findRepeatCandidatesAsync(latest, { layerId })
          .then((report) => {
            if (cancelled) return;
            const best = report.candidates[0] ?? null;
            if (best) {
              setRepeatAuto(candidateToDetection(report, best));
              setRepeatAutoMeta({
                kindLabel: best.kind === 'exact' ? undefined : best.label,
                alternateCount: report.candidates.length,
              });
            } else {
              setRepeatAuto(null);
              setRepeatAutoMeta(null);
            }
          })
          .catch(() => {
            if (cancelled) return;
            setRepeatAuto(null);
            setRepeatAutoMeta(null);
          });
      } catch {
        setRepeatAuto(null);
        setRepeatAutoMeta(null);
      }
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [doc, activeLayerId]);

  /* ---------------------------- Saving & history ---------------------------- */

  const pushUndo = useCallback((snap: Snapshot) => {
    undoRef.current = [...undoRef.current.slice(-39), snap];
    redoRef.current = [];
    bumpHist();
  }, []);

  const applyOpsAndSave = useCallback(
    (ops: ChartOp[], label: string) => {
      const cur = docRef.current;
      if (!cur) return;
      const targetLayerId = activeLayerIdRef.current || resolveChartLayers(cur).activeLayerId;
      const opsToApply: ChartOp[] = ops.map((op) => {
        if (!LAYER_SCOPED_OPS.has(op.type)) return op;
        const targeted = op as ChartOp & { layerId?: string; allLayers?: boolean };
        if (targeted.layerId || targeted.allLayers) return op;
        return { ...op, layerId: targetLayerId } as ChartOp;
      });
      let next: ChartRecord;
      let nextActive = targetLayerId;
      const prevVersion = cur.version;
      try {
        const applied = applyOps(cur, opsToApply);
        next = { ...cur, ...applied, version: prevVersion + 1 };
        if (opsToApply.some((op) => ACTIVE_LAYER_CHANGING_OPS.has(op.type))) {
          const resolved = resolveChartLayers(next);
          nextActive = resolved.activeLayerId;
          next = { ...next, activeLayerId: nextActive };
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'That edit is not valid.', 'error');
        return;
      }
      const previousActive = activeLayerIdRef.current;
      pushUndo(snapshotOf(cur, label));
      applyDoc(next); // optimistic
      if (nextActive !== previousActive) {
        activeLayerIdRef.current = nextActive;
        setActiveLayerId(nextActive);
      }
      setSaving(true);
      pendingRef.current++;
      const epoch = queueEpochRef.current;
      const task = async () => {
        if (epoch !== queueEpochRef.current) {
          pendingRef.current = Math.max(0, pendingRef.current - 1);
          if (pendingRef.current === 0) setSaving(false);
          return;
        }
        try {
          const res = await api.ops(cur.id, opsToApply, label, prevVersion);
          pendingRef.current = Math.max(0, pendingRef.current - 1);
          if (epoch !== queueEpochRef.current) {
            if (pendingRef.current === 0) setSaving(false);
            return;
          }
          if (pendingRef.current === 0) {
            const resolved = resolveChartLayers(res.chart);
            const kept = resolved.layers.some((l) => l.id === activeLayerIdRef.current)
              ? activeLayerIdRef.current
              : resolved.activeLayerId;
            activeLayerIdRef.current = kept;
            setActiveLayerId(kept);
            applyDoc({ ...res.chart, activeLayerId: kept });
            setSaving(false);
          }
          queryClient.invalidateQueries({ queryKey: ['charts'] });
          queryClient.invalidateQueries({ queryKey: ['versions', cur.id] });
        } catch (err) {
          if (isVersionConflict(err)) {
            pendingRef.current = Math.max(0, pendingRef.current - 1);
            void handleConflict(err, () => applyOpsRef.current(opsToApply, label));
            return;
          }
          pendingRef.current = Math.max(0, pendingRef.current - 1);
          if (pendingRef.current === 0 && epoch === queueEpochRef.current) {
            applyDoc(cur);
            activeLayerIdRef.current = previousActive;
            setActiveLayerId(previousActive);
            setSaving(false);
          }
          notify(err instanceof Error ? err.message : 'Could not save your changes.', 'error');
        }
      };
      queueRef.current = queueRef.current.then(task, task);
    },
    [applyDoc, handleConflict, notify, pushUndo, queryClient],
  );
  const applyOpsRef = useRef<(ops: ChartOp[], label: string) => void>(() => {});
  applyOpsRef.current = applyOpsAndSave;

  const replaceStateAndSave = useCallback(
    (snap: Snapshot, cur: ChartRecord, note: string, gauge?: GaugeSpec | null) => {
      const snapLayers = snap.layers && snap.layers.length > 0 ? cloneLayers(snap.layers) : [baseLayer(snap.cells)];
      const snapActive =
        snap.activeLayerId && snapLayers.some((l) => l.id === snap.activeLayerId)
          ? snap.activeLayerId
          : snapLayers[snapLayers.length - 1]!.id;
      activeLayerIdRef.current = snapActive;
      setActiveLayerId(snapActive);
      const prevVersion = cur.version;
      applyDoc({
        ...cur,
        width: snap.width,
        height: snap.height,
        palette: snap.palette,
        cells: snap.cells,
        layers: snapLayers,
        activeLayerId: snapActive,
        version: prevVersion + 1,
        ...(gauge !== undefined ? { gauge } : {}),
      });
      // Undo/redo can restore different colors or grid dimensions, so drop pixel-set selections
      // (their color/label metadata may be stale) and rectangle selections that no longer fit.
      const sel = selectionRef.current;
      if (sel) {
        if (isCellsSelection(sel)) setSelection(null);
        else if (sel.row2 > snap.height || sel.col2 > snap.width) setSelection(null);
      }
      setSaving(true);
      pendingRef.current++;
      const epoch = queueEpochRef.current;
      const task = async () => {
        if (epoch !== queueEpochRef.current) {
          pendingRef.current = Math.max(0, pendingRef.current - 1);
          if (pendingRef.current === 0) setSaving(false);
          return;
        }
        try {
          const res = await api.replaceState(
            cur.id,
            {
              width: snap.width,
              height: snap.height,
              cells: snap.cells,
              palette: snap.palette,
              layers: snapLayers,
              activeLayerId: snapActive,
              note,
              ...(gauge !== undefined ? { gauge } : {}),
            },
            prevVersion,
          );
          pendingRef.current = Math.max(0, pendingRef.current - 1);
          if (epoch !== queueEpochRef.current) {
            if (pendingRef.current === 0) setSaving(false);
            return;
          }
          if (pendingRef.current === 0) {
            applyDoc(res);
            setSaving(false);
          }
          queryClient.invalidateQueries({ queryKey: ['versions', cur.id] });
          queryClient.invalidateQueries({ queryKey: ['charts'] });
        } catch (err) {
          if (isVersionConflict(err)) {
            pendingRef.current = Math.max(0, pendingRef.current - 1);
            void handleConflict(err, () => {
              const latest = docRef.current;
              if (latest) replaceStateAndSaveRef.current(snap, latest, note, gauge);
            });
            return;
          }
          pendingRef.current = Math.max(0, pendingRef.current - 1);
          if (pendingRef.current === 0 && epoch === queueEpochRef.current) {
            applyDoc(cur);
            setSaving(false);
          }
          notify(err instanceof Error ? err.message : 'Could not save your changes.', 'error');
        }
      };
      queueRef.current = queueRef.current.then(task, task);
    },
    [applyDoc, handleConflict, notify, queryClient],
  );
  const replaceStateAndSaveRef = useRef<typeof replaceStateAndSave>(replaceStateAndSave);
  replaceStateAndSaveRef.current = replaceStateAndSave;

  const handleUndo = useCallback(() => {
    editorRef.current?.flushActiveStroke();
    const cur = docRef.current;
    if (!cur) return;
    const stack = undoRef.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1]!;
    const actionLabel = prev.label;
    undoRef.current = stack.slice(0, -1);
    redoRef.current = [...redoRef.current, snapshotOf(cur, actionLabel)];
    bumpHist();
    replaceStateAndSave(prev, cur, actionLabel ? `Undo: ${actionLabel}` : 'Undo');
    if (actionLabel) notify(`Undid ${actionLabel}`);
  }, [notify, replaceStateAndSave]);

  const handleRedo = useCallback(() => {
    editorRef.current?.flushActiveStroke();
    const cur = docRef.current;
    if (!cur) return;
    const stack = redoRef.current;
    if (stack.length === 0) return;
    const nextSnap = stack[stack.length - 1]!;
    const actionLabel = nextSnap.label;
    redoRef.current = stack.slice(0, -1);
    undoRef.current = [...undoRef.current, snapshotOf(cur, actionLabel)];
    bumpHist();
    replaceStateAndSave(nextSnap, cur, actionLabel ? `Redo: ${actionLabel}` : 'Redo');
    if (actionLabel) notify(`Redid ${actionLabel}`);
  }, [notify, replaceStateAndSave]);

  /* ------------------------------- Title & zoom ------------------------------ */

  const saveTitle = useCallback(async (titleOverride?: string) => {
    const cur = docRef.current;
    if (!cur) return;
    const next = (titleOverride ?? titleInput).trim().slice(0, 120);
    if (!next) {
      setTitleInput(cur.title);
      return;
    }
    if (next === cur.title) {
      setTitleInput(next);
      return;
    }
    const task = async () => {
      const latest = docRef.current;
      if (!latest) return;
      try {
        const res = await api.patchChart(latest.id, { title: next }, latest.version);
        applyDoc({ ...latest, ...res });
        setTitleInput(res.title);
        queryClient.invalidateQueries({ queryKey: ['charts'] });
      } catch (err) {
        if (isVersionConflict(err)) {
          void handleConflict(err, () => void saveTitleRef.current(next));
          return;
        }
        setTitleInput(docRef.current?.title ?? cur.title);
        notify(err instanceof Error ? err.message : 'Could not rename the chart.', 'error');
      }
    };
    queueRef.current = queueRef.current.then(task, task);
  }, [applyDoc, handleConflict, notify, queryClient, titleInput]);
  const saveTitleRef = useRef(saveTitle);
  saveTitleRef.current = saveTitle;

  const zoom = useCallback((direction: 1 | -1) => {
    setCellSize((s) => {
      const step = s < 2 ? 0.25 : s < 8 ? 0.5 : s < 16 ? 1 : 4;
      return clampCellSize(s + direction * step);
    });
  }, []);

  const fitToScreen = useCallback(() => {
    const cur = docRef.current;
    const vp = viewportRef.current;
    if (!cur || !vp) return;
    const availW = Math.max(1, vp.clientWidth - 56);
    const availH = Math.max(1, vp.clientHeight - 56);
    const ratio = Math.min(availW / cur.width, availH / cur.height);
    const cs = Number.isFinite(ratio) && ratio > 0 ? Math.round(ratio * 100) / 100 : 24;
    setCellSize(clampCellSize(Math.min(56, cs)));
  }, []);

  // Auto-fit once per chart load
  useEffect(() => {
    if (!doc || fittedRef.current === doc.id) return;
    const id = doc.id;
    const t = window.setTimeout(() => {
      fittedRef.current = id;
      fitToScreen();
    }, 60);
    return () => window.clearTimeout(t);
  }, [doc, fitToScreen]);

  // Trackpad pinch / Ctrl(⌘)+scroll zoom, anchored at the pointer so the stitch under the cursor stays put.
  useEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const canvas = vp.querySelector<HTMLCanvasElement>('[data-editor-canvas]');
      const rect = canvas?.getBoundingClientRect();
      const fx = rect && rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0.5;
      const fy = rect && rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
      const current = cellSizeRef.current;
      const next = zoomCellSizeByWheel(current, e.deltaY, e.deltaMode);
      if (next === current) return;
      cellSizeRef.current = next;
      setCellSize(next);
      if (!canvas || !rect) return;
      requestAnimationFrame(() => {
        const updated = vp.querySelector<HTMLCanvasElement>('[data-editor-canvas]');
        if (!updated) return;
        const nextRect = updated.getBoundingClientRect();
        vp.scrollLeft += nextRect.left + fx * nextRect.width - e.clientX;
        vp.scrollTop += nextRect.top + fy * nextRect.height - e.clientY;
      });
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [doc?.id]);

  // Space + drag (or middle-button drag) pans the canvas with a mouse or trackpad click-drag.
  useEffect(() => {
    const editable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat) return;
      const target = e.target;
      if (editable(target)) return;
      if (target instanceof Element && target.closest('button, a, input, textarea, select, summary, [contenteditable="true"], [role="dialog"]')) return;
      e.preventDefault();
      spaceHeldRef.current = true;
      setSpaceHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      spaceHeldRef.current = false;
      setSpaceHeld(false);
    };
    const onBlur = () => {
      spaceHeldRef.current = false;
      setSpaceHeld(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const beginTouchPinch = () => {
    const vp = viewportRef.current;
    const pts = [...touchPointersRef.current.values()];
    if (!vp || pts.length < 2) return;
    const [a, b] = pts;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const midX = (a.x + b.x) / 2;
    const midY = (a.y + b.y) / 2;
    const canvas = vp.querySelector<HTMLCanvasElement>('[data-editor-canvas]');
    const rect = canvas?.getBoundingClientRect();
    pinchRef.current = {
      startDist: Math.max(1, dist),
      startCell: cellSizeRef.current,
      fx: rect && rect.width > 0 ? (midX - rect.left) / rect.width : 0.5,
      fy: rect && rect.height > 0 ? (midY - rect.top) / rect.height : 0.5,
    };
    suppressTouchRef.current = true;
    setPinching(true);
  };

  const updateTouchPinch = (midX: number, midY: number) => {
    const pinch = pinchRef.current;
    const vp = viewportRef.current;
    if (!pinch || !vp) return;
    const pts = [...touchPointersRef.current.values()];
    if (pts.length < 2) return;
    const [a, b] = pts;
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const next = clampCellSize(pinch.startCell * (dist / pinch.startDist));
    if (next !== cellSizeRef.current) {
      cellSizeRef.current = next;
      setCellSize(next);
    }
    pinchMidRef.current = { x: midX, y: midY };
    if (pinchFrameRef.current !== null) return;
    pinchFrameRef.current = requestAnimationFrame(() => {
      pinchFrameRef.current = null;
      const activePinch = pinchRef.current;
      const vpNow = viewportRef.current;
      if (!activePinch || !vpNow) return;
      const updated = vpNow.querySelector<HTMLCanvasElement>('[data-editor-canvas]');
      if (!updated) return;
      const rect = updated.getBoundingClientRect();
      const mid = pinchMidRef.current;
      vpNow.scrollLeft += rect.left + activePinch.fx * rect.width - mid.x;
      vpNow.scrollTop += rect.top + activePinch.fy * rect.height - mid.y;
    });
  };

  const handleViewportPointerDownCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      const target = e.target as HTMLElement | null;
      const interactive = Boolean(target?.closest('button, a, input, textarea, select, [role="dialog"], [role="menu"]'));
      // While a pen is down (or just was), touches are palm contacts: block them from ink, pan, and pinch.
      if (!interactive && isTouchSuppressedByPen()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (suppressTouchRef.current || touchPointersRef.current.size >= 2) {
        if (panRef.current) {
          panRef.current = null;
          setPanning(false);
        }
        e.preventDefault();
        e.stopPropagation();
        if (touchPointersRef.current.size === 2) beginTouchPinch();
        return;
      }
      // With finger drawing off (pen-first tablets), a single finger pans instead of inking.
      const panByTouch = touchPanMode || !fingerDrawRef.current;
      if (panByTouch && !interactive) {
        const vp = viewportRef.current;
        if (vp) {
          e.preventDefault();
          e.stopPropagation();
          try {
            vp.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          panRef.current = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            scrollLeft: vp.scrollLeft,
            scrollTop: vp.scrollTop,
          };
          setPanning(true);
        }
      }
      return;
    }
    if (e.button !== 1 && !(e.button === 0 && spaceHeldRef.current)) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, [role="dialog"]')) return;
    const vp = viewportRef.current;
    if (!vp) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      vp.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    panRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: vp.scrollLeft,
      scrollTop: vp.scrollTop,
    };
    setPanning(true);
  };

  const handleViewportPointerMoveCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    const touch = touchPointersRef.current;
    if (!touch.has(e.pointerId)) return;
    touch.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchRef.current) {
      e.preventDefault();
      e.stopPropagation();
      const pts = [...touch.values()];
      if (pts.length >= 2) {
        const [a, b] = pts;
        updateTouchPinch((a.x + b.x) / 2, (a.y + b.y) / 2);
      }
      return;
    }
    if (panRef.current && panRef.current.pointerId === e.pointerId) {
      const vp = viewportRef.current;
      if (vp) {
        e.preventDefault();
        e.stopPropagation();
        vp.scrollLeft = panRef.current.scrollLeft - (e.clientX - panRef.current.startX);
        vp.scrollTop = panRef.current.scrollTop - (e.clientY - panRef.current.startY);
      }
      return;
    }
    if (suppressTouchRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleViewportPointerEndCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return;
    const touch = touchPointersRef.current;
    if (!touch.has(e.pointerId) && isTouchSuppressedByPen()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    touch.delete(e.pointerId);
    const wasSuppressed = suppressTouchRef.current;
    if (panRef.current && panRef.current.pointerId === e.pointerId) {
      const vp = viewportRef.current;
      try {
        if (vp?.hasPointerCapture(e.pointerId)) vp.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      panRef.current = null;
      setPanning(false);
    }
    if (touch.size < 2 && pinchRef.current) {
      pinchRef.current = null;
      if (pinchFrameRef.current !== null) {
        cancelAnimationFrame(pinchFrameRef.current);
        pinchFrameRef.current = null;
      }
      setPinching(false);
    }
    if (touch.size === 0) suppressTouchRef.current = false;
    if (wasSuppressed) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const handleViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    const vp = viewportRef.current;
    if (!p || !vp || p.pointerId !== e.pointerId) return;
    vp.scrollLeft = p.scrollLeft - (e.clientX - p.startX);
    vp.scrollTop = p.scrollTop - (e.clientY - p.startY);
  };

  const finishViewportPan = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = panRef.current;
    if (!p || p.pointerId !== e.pointerId) return;
    const vp = viewportRef.current;
    try {
      if (vp?.hasPointerCapture(e.pointerId)) vp.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    panRef.current = null;
    setPanning(false);
  };

  /* ------------------------------- Callbacks -------------------------------- */

  /** Switch tools; leaving the Select tool clears any active selection / paste placement. */
  const selectTool = useCallback((t: Tool) => {
    setTouchPanMode(false);
    setTool(t);
    setToolFlash((v) => v + 1);
    if (t !== 'select') {
      // Keep a pixel-set selection when switching to the wand so Shift/Alt clicks can add/subtract.
      const keepCells = t === 'wand' && selectionRef.current && isCellsSelection(selectionRef.current);
      // Fill clips to an active rectangular or pixel-set selection, so keep it when activating G.
      const keepForFill = t === 'fill' && Boolean(selectionRef.current);
      if (!keepCells && !keepForFill) setSelection(null);
      setPasteMode(false);
      setPasteNewLayer(false);
    }
  }, []);

  /** Picking a color keeps an active selection; otherwise switch to a tool that paints with it. */
  const activateColorTool = useCallback(() => {
    if (selectionRef.current) return;
    if (touchPanMode || !COLOR_PAINT_TOOLS.has(tool)) {
      selectTool('draw');
    }
  }, [selectTool, tool, touchPanMode]);

  const handleSelectColor = useCallback(
    (id: string, options?: { activateTool?: boolean }) => {
      setSelectedColorId(id);
      if (options?.activateTool) activateColorTool();
    },
    [activateColorTool],
  );

  const handlePickColor = useCallback(
    (idx: number) => {
      const c = docRef.current?.palette[idx];
      if (c) {
        setSelectedColorId(c.id);
        activateColorTool();
        notify(`Picked ${c.name} (${c.symbol})`);
      }
    },
    [activateColorTool, notify],
  );

  /** Apply a map of cell key → palette color id (or null to erase) as one atomic `set` op. */
  const applyCellSet = useCallback(
    (changes: Map<string, string | null>, label: string) => {
      const cells: Array<[number, number, string | null]> = [];
      for (const [k, colorId] of changes) {
        const [r, c] = parseKey(k);
        cells.push([r, c, colorId]);
      }
      if (cells.length === 0) return false;
      applyOpsAndSave([{ type: 'set', cells }], label);
      return true;
    },
    [applyOpsAndSave],
  );

  /* --------------------------- Section selection ---------------------------- */

  const copySelection = useCallback(
    (silent = false): boolean => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel) return false;
      const activeCells = activeCellsOf(cur, activeLayerIdRef.current);
      let data: ClipboardData;
      let what: string;
      if (isCellsSelection(sel)) {
        if (sel.cells.length === 0) return false;
        data = extractCellsSelection(cur, sel, activeCells);
        what = `${data.mask?.length ?? sel.cells.length} cells`;
      } else {
        data = extractRegion(cur, sel, activeCells);
        what = `${data.width}×${data.height} section`;
      }
      clipboardRef.current = data;
      setClipboard(data);
      if (!silent) notify(`Copied ${what} — press ⌘V or Paste to place it.`);
      return true;
    },
    [notify],
  );

  const cutSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    if (isCellsSelection(sel)) {
      if (sel.cells.length === 0) return;
      if (!copySelection(true)) return;
      const cells: Array<[number, number, string | null]> = [];
      for (const k of sel.cells) {
        const [r, c] = parseKey(k);
        cells.push([r, c, null]);
      }
      applyOpsAndSave([{ type: 'set', cells }], 'Cut cells');
      setSelection(null);
      notify(`Cut ${sel.cells.length} ${sel.cells.length === 1 ? 'cell' : 'cells'} to the clipboard — press ⌘V to paste.`);
      return;
    }
    if (!copySelection(true)) return;
    applyOpsAndSave([{ type: 'clear', row1: sel.row1, col1: sel.col1, row2: sel.row2, col2: sel.col2 }], 'Cut section');
    setSelection(null);
    notify('Cut section to the clipboard — press ⌘V to paste it.');
  }, [applyOpsAndSave, copySelection, notify]);

  const enterPasteMode = useCallback(
    (newLayer = false) => {
      if (!clipboardRef.current) {
        notify('Nothing to paste yet — select a section or color group and copy it first.', 'error');
        return;
      }
      setTool('select');
      setSelection(null);
      setPasteNewLayer(newLayer);
      pasteNewLayerRef.current = newLayer;
      setPasteMode(true);
      setExportOpen(false);
      setArrangeOpen(false);
    },
    [notify],
  );

  const handlePasteAt = useCallback(
    (row: number, col: number) => {
      const cur = docRef.current;
      const clip = clipboardRef.current;
      if (!cur || !clip) return;
      const cells: Array<[number, number, string | null]> = [];
      const pastedKeys: string[] = [];
      const mask = clip.mask;
      if (mask) {
        for (const m of mask) {
          const [i, j] = parseKey(m);
          const r = row + i;
          const c = col + j;
          if (r < 1 || r > cur.height || c < 1 || c > cur.width) continue;
          const raw = clip.cells[i]?.[j] ?? null;
          const cid = raw && cur.palette.some((p) => p.id === raw) ? raw : null;
          cells.push([r, c, cid]);
          pastedKeys.push(keyOf(r, c));
        }
      } else {
        for (let i = 0; i < clip.height; i++) {
          for (let j = 0; j < clip.width; j++) {
            const r = row + i;
            const c = col + j;
            if (r < 1 || r > cur.height || c < 1 || c > cur.width) continue;
            const raw = clip.cells[i]?.[j] ?? null;
            const cid = raw && cur.palette.some((p) => p.id === raw) ? raw : null;
            cells.push([r, c, cid]);
          }
        }
      }
      if (cells.length === 0) {
        notify('That spot is outside the grid.', 'error');
        return;
      }
      const what = mask ? `${cells.length} ${cells.length === 1 ? 'cell' : 'cells'}` : `${clip.width}×${clip.height} section`;
      let sel: Selection;
      if (mask) {
        const colorId = clip.colorId && cur.palette.some((p) => p.id === clip.colorId) ? clip.colorId : undefined;
        const colorIds = clip.colorIds?.filter((id) => cur.palette.some((p) => p.id === id));
        const wantMode: CellsSelectionMode = clip.mode === 'pattern' || !clip.mode ? 'combined' : clip.mode;
        const mode: CellsSelectionMode =
          (wantMode === 'color' || wantMode === 'similar') && !colorId ? 'combined' : wantMode;
        sel = {
          kind: 'cells',
          cells: pastedKeys,
          mode,
          ...(colorId ? { colorId } : {}),
          ...(colorIds && colorIds.length > 0 ? { colorIds } : {}),
          label: clip.label ? `Pasted · ${clip.label}` : 'Pasted selection',
        };
      } else {
        sel = {
          row1: Math.max(1, row),
          col1: Math.max(1, col),
          row2: Math.min(cur.height, row + clip.height - 1),
          col2: Math.min(cur.width, col + clip.width - 1),
        };
      }
      const toNewLayer = pasteNewLayerRef.current;
      setPasteMode(false);
      setPasteNewLayer(false);
      pasteNewLayerRef.current = false;
      if (toNewLayer) {
        const resolved = resolveChartLayers(cur);
        const newId = generateLayerId(resolved.layers.map((l) => l.id));
        applyOpsAndSave(
          [
            { type: 'layerAdd', id: newId, name: 'Pasted' },
            { type: 'set', layerId: newId, cells },
          ],
          'Paste to new layer',
        );
        notify(`Pasted ${what} onto a new layer — drag it to reposition.`, 'success');
      } else {
        applyOpsAndSave([{ type: 'set', cells }], mask ? 'Paste cells' : 'Paste section');
        notify(`Pasted ${what} — drag it to reposition.`, 'success');
      }
      setSelection(sel);
    },
    [applyOpsAndSave, notify],
  );

  const deleteSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || isCellsSelection(sel)) return;
    const bounds = selectionBounds(sel);
    if (!bounds) return;
    const spansAllCols = bounds.col1 === 1 && bounds.col2 === cur.width;
    const spansAllRows = bounds.row1 === 1 && bounds.row2 === cur.height;
    // A whole row / column (but not the entire chart) is removed and the canvas shrinks to match.
    if (spansAllCols && !spansAllRows) {
      const count = bounds.row2 - bounds.row1 + 1;
      applyOpsAndSave(
        removeLineOps('row', cur.width, cur.height, bounds.row1, bounds.row2),
        count === 1 ? 'Remove row' : `Remove ${count} rows`,
      );
      setSelection(null);
      window.setTimeout(() => fitToScreen(), 140);
      notify(count === 1 ? 'Row removed — canvas height reduced by 1.' : `${count} rows removed — canvas height reduced by ${count}.`);
      return;
    }
    if (spansAllRows && !spansAllCols) {
      const count = bounds.col2 - bounds.col1 + 1;
      applyOpsAndSave(
        removeLineOps('col', cur.width, cur.height, bounds.col1, bounds.col2),
        count === 1 ? 'Remove column' : `Remove ${count} columns`,
      );
      setSelection(null);
      window.setTimeout(() => fitToScreen(), 140);
      notify(count === 1 ? 'Column removed — canvas width reduced by 1.' : `${count} columns removed — canvas width reduced by ${count}.`);
      return;
    }
    applyOpsAndSave([{ type: 'clear', row1: bounds.row1, col1: bounds.col1, row2: bounds.row2, col2: bounds.col2 }], 'Delete section');
    setSelection(null);
    notify('Section deleted.');
  }, [applyOpsAndSave, fitToScreen, notify]);

  const duplicateSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    if (isCellsSelection(sel)) {
      if (sel.cells.length === 0) return;
      const bounds = selectionBounds(sel);
      if (!bounds) return;
      const placement = findDuplicateOffset(bounds, cur.width, cur.height);
      if (!placement) {
        notify('No room to duplicate — the selection fills the chart.', 'error');
        return;
      }
      const { dRow, dCol, adjacent, direction } = placement;
      const activeCells = activeCellsOf(cur, activeLayerIdRef.current);
      const changes = new Map<string, string | null>();
      const newKeys: string[] = [];
      for (const k of sel.cells) {
        const [r, c] = parseKey(k);
        const idx = activeCells[r - 1]?.[c - 1] ?? -1;
        if (idx < 0 || idx >= cur.palette.length) continue;
        const nr = r + dRow;
        const nc = c + dCol;
        if (nr < 1 || nr > cur.height || nc < 1 || nc > cur.width) continue;
        const nk = keyOf(nr, nc);
        changes.set(nk, cur.palette[idx]!.id);
        newKeys.push(nk);
      }
      if (newKeys.length === 0) {
        notify('The selection has no stitches on the active layer to duplicate.', 'error');
        return;
      }
      if (!applyCellSet(changes, 'Duplicate cells')) return;
      setSelection({ ...sel, cells: newKeys });
      notify(
        adjacent
          ? `Duplicated ${direction} as a full copy — drag it to reposition.`
          : 'Not enough free space for a separate copy — placed overlapping, drag it away from the original.',
        adjacent ? 'success' : 'info',
      );
      return;
    }
    const placement = findDuplicateOffset(sel, cur.width, cur.height);
    if (!placement) {
      notify('No room to duplicate — the selection fills the chart.', 'error');
      return;
    }
    const { dRow, dCol, adjacent, direction } = placement;
    applyOpsAndSave([{ type: 'moveRegion', ...sel, dRow, dCol, copy: true }], 'Duplicate section');
    setSelection({ row1: sel.row1 + dRow, col1: sel.col1 + dCol, row2: sel.row2 + dRow, col2: sel.col2 + dCol });
    notify(
      adjacent
        ? `Duplicated ${direction} as a full copy — drag it to reposition.`
        : 'Not enough free space for a separate copy — placed overlapping, drag it away from the original.',
      adjacent ? 'success' : 'info',
    );
  }, [applyCellSet, applyOpsAndSave, notify]);

  const repeatSelection = useCallback(
    (opts: { repeatCols: number; repeatRows: number; gapCols: number; gapRows: number; direction: 'ltr' | 'rtl' }) => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel || isCellsSelection(sel)) return;
      applyOpsAndSave([{ type: 'tileRegion', ...sel, ...opts }], 'Repeat section');
      const w = sel.col2 - sel.col1 + 1;
      const h = sel.row2 - sel.row1 + 1;
      const colStride = w + opts.gapCols;
      const row2 = Math.min(cur.height, sel.row1 + h * opts.repeatRows + opts.gapRows * (opts.repeatRows - 1) - 1);
      if (opts.direction === 'rtl') {
        const col1 = Math.max(1, sel.col1 - (opts.repeatCols - 1) * colStride);
        setSelection({ ...sel, row2, col1, col2: sel.col2 });
      } else {
        const col2 = Math.min(cur.width, sel.col1 + w * opts.repeatCols + opts.gapCols * (opts.repeatCols - 1) - 1);
        setSelection({ ...sel, row2, col2 });
      }
      setRepeatOpen(false);
      notify(`Tiled ${opts.repeatCols}×${opts.repeatRows} copies ${opts.direction === 'rtl' ? 'to the left' : 'to the right'} — selected the repeated block.`, 'success');
    },
    [applyOpsAndSave, notify],
  );

  const scaleSelection = useCallback(
    (factor: 2 | 0.5) => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel || isCellsSelection(sel)) return;
      const bounds = selectionBounds(sel);
      if (!bounds) return;
      const w = bounds.col2 - bounds.col1 + 1;
      const h = bounds.row2 - bounds.row1 + 1;
      const outW = factor === 2 ? w * 2 : Math.ceil(w / 2);
      const outH = factor === 2 ? h * 2 : Math.ceil(h / 2);
      if (factor === 0.5 && outW === w && outH === h) {
        notify('That selection is already 1×1 — nothing to halve.', 'info');
        return;
      }
      const newW = factor === 2 ? Math.max(cur.width, bounds.col1 - 1 + outW) : cur.width;
      const newH = factor === 2 ? Math.max(cur.height, bounds.row1 - 1 + outH) : cur.height;
      if (newW > 200 || newH > 200) {
        notify(
          `Canvas can be at most 200×200 — doubling this ${w}×${h} section would need ${newW}×${newH}.`,
          'error',
        );
        return;
      }
      const label = factor === 2 ? 'Double to new layer' : 'Halve to new layer';
      applyOpsAndSave(
        [{ type: 'scaleRegion', row1: bounds.row1, col1: bounds.col1, row2: bounds.row2, col2: bounds.col2, factor, toNewLayer: true }],
        label,
      );
      setSelection(scaleSelectionRect(bounds, factor));
      notify(
        factor === 2
          ? `Doubled section to ${outW}×${outH} on a new layer — original design preserved${newW !== cur.width || newH !== cur.height ? `, canvas padded to ${newW}×${newH}` : ''}.`
          : `Halved section to ${outW}×${outH} on a new layer — original design preserved.`,
        'success',
      );
    },
    [applyOpsAndSave, notify],
  );

  /* ------------------ Pixel-set selections (color / pattern) ------------------ */

  const startSelectionTool = useCallback(() => {
    setTool('select');
    setPasteMode(false);
    setExportOpen(false);
    setArrangeOpen(false);
  }, []);

  const buildColorCells = useCallback(
    (colorId: string, similar: boolean, threshold = SIMILAR_COLOR_THRESHOLD, excludedIds: string[] = []): CellsSelection | null => {
      const cur = docRef.current;
      if (!cur) return null;
      const color = cur.palette.find((c) => c.id === colorId);
      if (!color) return null;
      const colorIds = similar
        ? similarColorIds(cur.palette, colorId, threshold).filter((id) => id === colorId || !excludedIds.includes(id))
        : [colorId];
      const scoped = { ...cur, cells: activeCellsOf(cur, activeLayerIdRef.current) };
      const cells = cellsOfColorIds(scoped, colorIds);
      const label = colorIds.length > 1 ? `${color.name} + ${colorIds.length - 1} similar` : color.name;
      return { kind: 'cells', cells, mode: similar ? 'similar' : 'color', colorId, colorIds, label };
    },
    [],
  );

  /** Wand click: select all stitches of the clicked color, similar shades, or the connected shape. */
  const handleColorWand = useCallback(
    (row: number, col: number, modifiers?: { add?: boolean; subtract?: boolean }) => {
      const cur = docRef.current;
      if (!cur) return;
      const baseCells = activeCellsOf(cur, activeLayerIdRef.current);
      const prev = selectionRef.current;
      const add = Boolean(modifiers?.add);
      const subtract = Boolean(modifiers?.subtract);
      const hasPrev = Boolean(prev && selectionToCellKeys(prev).length > 0);
      const scopeToSelection = !add && !subtract && hasPrev && wandScope === 'selection';
      const prevSet = hasPrev && prev ? new Set(selectionToCellKeys(prev)) : null;

      // When scoping to an active selection, mask outside cells so Connected shape won't leak out.
      const effectiveCells =
        scopeToSelection && prevSet
          ? baseCells.map((rArr, ri) => rArr.map((v, ci) => (prevSet.has(keyOf(ri + 1, ci + 1)) ? v : -1)))
          : baseCells;
      const scoped = { ...cur, cells: effectiveCells };
      const idx = baseCells[row - 1]?.[col - 1] ?? -1;
      if (idx < 0 || idx >= cur.palette.length) {
        notify('Click a colored cell to select its stitches on the active layer.', 'info');
        return;
      }
      if (scopeToSelection && prevSet && !prevSet.has(keyOf(row, col))) {
        notify('Click inside your current selection — or switch Wand scope to “Whole layer”.', 'info');
        return;
      }

      const color = cur.palette[idx]!;
      let picked: CellsSelection | null;
      if (wandMode === 'connected') {
        const res = findConnectedCells(scoped, row, col);
        if (!res || res.cells.length === 0) return;
        picked = {
          kind: 'cells',
          cells: res.cells,
          mode: 'connected',
          colorId: color.id,
          colorIds: [color.id],
          label: scopeToSelection ? `Connected · ${color.name} (in selection)` : `Connected · ${color.name}`,
        };
      } else {
        const excluded = wandMode === 'similar' && wandExcluded.baseId === color.id ? wandExcluded.ids : [];
        const raw = buildColorCells(color.id, wandMode === 'similar', wandTolerance, excluded);
        if (!raw) return;
        if (scopeToSelection && prevSet) {
          const clipped = intersectCellKeys(raw.cells, [...prevSet]);
          if (clipped.length === 0) {
            notify(`No ${color.name} stitches inside the current selection.`, 'info');
            return;
          }
          picked = {
            ...raw,
            cells: clipped,
            label: `${raw.label ?? color.name} (in selection)`,
          };
        } else {
          picked = raw;
        }
      }
      if (!picked) return;

      const keepWandOpen = () => {
        setPasteMode(false);
        setExportOpen(false);
        setArrangeOpen(false);
      };

      if ((add || subtract) && prev && hasPrev) {
        const prevKeys = selectionToCellKeys(prev);
        if (add) {
          const prevKeySet = new Set(prevKeys);
          const fresh = picked.cells.filter((k) => !prevKeySet.has(k));
          if (fresh.length === 0) {
            notify(`All ${picked.cells.length} matching ${picked.cells.length === 1 ? 'cell is' : 'cells are'} already selected.`, 'info');
            return;
          }
          const merged = unionCellKeys(prevKeys, picked.cells);
          const next: CellsSelection = {
            kind: 'cells',
            cells: merged,
            mode: 'combined',
            colorId: isCellsSelection(prev) ? prev.colorId : undefined,
            colorIds: [...new Set([...(isCellsSelection(prev) ? (prev.colorIds ?? []) : []), ...(picked.colorIds ?? [])])],
            label: `${isCellsSelection(prev) ? (prev.label ?? 'Selection') : 'Box'} + ${picked.label ?? 'selection'}`,
          };
          keepWandOpen();
          setSelection(next);
          notify(`Added ${fresh.length} ${fresh.length === 1 ? 'cell' : 'cells'} — ${merged.length} selected.`);
          return;
        }
        const kept = subtractCellKeys(prevKeys, picked.cells);
        const removed = prevKeys.length - kept.length;
        if (removed === 0) {
          notify('None of those matching cells were selected — nothing to subtract.', 'info');
          return;
        }
        keepWandOpen();
        if (kept.length === 0) {
          setSelection(null);
          notify(`Removed all ${removed} selected ${removed === 1 ? 'cell' : 'cells'} — selection cleared.`);
          return;
        }
        const next: CellsSelection = {
          kind: 'cells',
          cells: kept,
          mode: 'combined',
          colorId: isCellsSelection(prev) ? prev.colorId : undefined,
          colorIds: isCellsSelection(prev) ? prev.colorIds : undefined,
          label: isCellsSelection(prev) && prev.label ? `${prev.label} − ${picked.label ?? 'selection'}` : undefined,
        };
        setSelection(next);
        notify(`Removed ${removed} ${removed === 1 ? 'cell' : 'cells'} — ${kept.length} selected.`);
        return;
      }

      if (scopeToSelection) keepWandOpen();
      else startSelectionTool();
      setSelection(picked);
      notify(
        picked.cells.length === 0
          ? `No ${color.name} stitches on the chart yet.`
          : scopeToSelection
            ? `Kept ${picked.cells.length} matching cells inside selection · ${picked.label}.`
            : `Selected ${picked.cells.length} cells · ${picked.label}.`,
      );
    },
    [buildColorCells, notify, startSelectionTool, wandExcluded, wandMode, wandScope, wandTolerance],
  );

  /** Palette panel row action: select every stitch of one color. */
  const handlePaletteSelectColor = useCallback(
    (colorId: string) => {
      const cur = docRef.current;
      if (!cur) return;
      const color = cur.palette.find((c) => c.id === colorId);
      if (!color) return;
      const sel = buildColorCells(colorId, false);
      if (!sel || sel.cells.length === 0) {
        notify(`No ${color.name} stitches on the chart yet.`, 'info');
        return;
      }
      startSelectionTool();
      setSelection(sel);
      notify(`Selected all ${sel.cells.length} ${color.name} stitches.`);
    },
    [buildColorCells, notify, startSelectionTool],
  );

  const toggleSimilarCells = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel || !isCellsSelection(sel) || !sel.colorId) return;
    const next = buildColorCells(sel.colorId, sel.mode !== 'similar', wandTolerance);
    if (!next) return;
    setSelection(next);
    notify(
      next.mode === 'similar'
        ? `Included similar shades — ${next.cells.length} cells selected (${next.label}).`
        : `Back to the exact color — ${next.cells.length} cells selected.`,
    );
  }, [buildColorCells, notify, wandTolerance]);

  /** Rect toolbar action: find every exact copy of the selected pattern in the chart. */
  const patternSelectMatches = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || isCellsSelection(sel)) return;
    const w = sel.col2 - sel.col1 + 1;
    const h = sel.row2 - sel.row1 + 1;
    const scoped = { ...cur, cells: activeCellsOf(cur, activeLayerIdRef.current) };
    const res = findPatternMatches(scoped, sel);
    if (res.matches <= 1) {
      notify(
        res.matches === 0
          ? 'The selection is empty — select a drawn motif to find its copies.'
          : 'No other copies of this pattern were found — only the original.',
        'info',
      );
      return;
    }
    setSelection({
      kind: 'cells',
      cells: res.cells,
      mode: 'pattern',
      label: `Pattern ${w}×${h} · ${res.matches} matches`,
      pattern: { width: w, height: h, matches: res.matches },
    });
    notify(`Found ${res.matches} matches of this ${w}×${h} pattern — ${res.cells.length} cells selected.`, 'success');
  }, [notify]);

  const fillCellsSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || !isCellsSelection(sel)) return;
    const color = cur.palette.find((c) => c.id === selectedColorId) ?? cur.palette[0]!;
    const changes = new Map<string, string | null>();
    for (const k of sel.cells) changes.set(k, color.id);
    if (!applyCellSet(changes, 'Fill cells')) return;
    if (sel.mode === 'color' || sel.mode === 'similar') {
      setSelection({ kind: 'cells', cells: sel.cells, mode: 'color', colorId: color.id, colorIds: [color.id], label: color.name });
    }
    notify(`Filled ${sel.cells.length} selected cells with ${color.name}.`);
  }, [applyCellSet, notify, selectedColorId]);

  /** Swap two colors only inside the current selection on the active layer. */
  const swapSelectionColors = useCallback(
    (aId: string, bId: string): boolean => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel) {
        notify('Select an area or cells first to swap colors in a selection.', 'info');
        return false;
      }
      if (aId === bId) return false;
      const aIdx = cur.palette.findIndex((c) => c.id === aId);
      const bIdx = cur.palette.findIndex((c) => c.id === bId);
      const a = cur.palette[aIdx];
      const b = cur.palette[bIdx];
      if (!a || !b) return false;
      const plan = planSelectionColorSwap(activeCellsOf(cur, activeLayerIdRef.current), sel, aIdx, bIdx);
      if (plan.size === 0) {
        notify(`No selected cells use ${a.name} or ${b.name} on the active layer.`, 'info');
        return false;
      }
      const changes = new Map<string, string | null>();
      for (const [key, idx] of plan) {
        const color = cur.palette[idx];
        if (color) changes.set(key, color.id);
      }
      if (!applyCellSet(changes, `Swap ${a.name} & ${b.name} in selection`)) return false;
      if (isCellsSelection(sel)) {
        const swappedId = (id: string) => (id === aId ? bId : id === bId ? aId : id);
        const nextColorId = sel.colorId ? swappedId(sel.colorId) : undefined;
        const nextColorIds = sel.colorIds?.map(swappedId);
        const nextColor = nextColorId ? cur.palette.find((c) => c.id === nextColorId) : undefined;
        setSelection({
          ...sel,
          ...(nextColorId ? { colorId: nextColorId } : {}),
          ...(nextColorIds ? { colorIds: nextColorIds } : {}),
          ...((sel.mode === 'color' || sel.mode === 'similar') && nextColor ? { label: nextColor.name } : {}),
        });
      }
      notify(`Swapped ${a.name} ↔ ${b.name} in ${plan.size} selected ${plan.size === 1 ? 'cell' : 'cells'}.`, 'success');
      return true;
    },
    [applyCellSet, notify],
  );

  /** Shared right-click / programmatic fill entry point using the exact Fill tool planner. */
  const applyFillAt = useCallback(
    (row: number, col: number, colorId: string): boolean => {
      const cur = docRef.current;
      if (!cur) return false;
      const targets = mirroredFillTargets(row, col, cur.width, cur.height, symmetry);
      const plan = planFill(cur, activeLayerIdRef.current, targets, colorId, selectionRef.current, fillSettings);
      if (plan.ops.length === 0) {
        if (plan.noopReason === 'outside-selection') {
          notify('Fill is limited to the active selection — click inside it or press Esc to clear.', 'info');
        } else if (plan.noopReason === 'already-filled') {
          notify('Nothing to fill — that area already uses the active color.', 'info');
        }
        return false;
      }
      applyOpsAndSave(plan.ops, plan.ops.length > 1 ? 'Mirrored fill' : 'Fill');
      return true;
    },
    [applyOpsAndSave, fillSettings, notify, symmetry],
  );

  const deleteCellsSelection = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel || !isCellsSelection(sel)) return;
    const changes = new Map<string, string | null>();
    for (const k of sel.cells) changes.set(k, null);
    if (!applyCellSet(changes, 'Delete cells')) return;
    const n = sel.cells.length;
    setSelection(null);
    notify(`Deleted ${n} selected ${n === 1 ? 'cell' : 'cells'}.`);
  }, [applyCellSet, notify]);

  /** Mirror / rotate a pixel-set selection inside its own bounding box. */
  const transformCellsSelection = useCallback(
    (action: 'mirror-h' | 'mirror-v' | 'rotate-cw' | 'rotate-ccw') => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel || !isCellsSelection(sel) || sel.cells.length === 0) return;
      const pairs = mapCellKeys(sel.cells, action, cur.width, cur.height);
      const changes = new Map<string, string | null>();
      for (const p of pairs) changes.set(p.from, null);
      const newKeys: string[] = [];
      let dropped = 0;
      const activeCells = activeCellsOf(cur, activeLayerIdRef.current);
      for (const p of pairs) {
        if (!p.to) {
          dropped++;
          continue;
        }
        const [r, c] = parseKey(p.from);
        const idx = activeCells[r - 1]?.[c - 1] ?? -1;
        if (idx < 0) continue;
        changes.set(p.to, cur.palette[idx]!.id);
        newKeys.push(p.to);
      }
      if (newKeys.length === 0) {
        notify('The selection has no stitches on the active layer (or would leave the grid).', 'error');
        return;
      }
      const label = action === 'mirror-h' ? 'Mirror horizontal' : action === 'mirror-v' ? 'Mirror vertical' : action === 'rotate-cw' ? 'Rotate right' : 'Rotate left';
      if (!applyCellSet(changes, label)) return;
      setSelection({ ...sel, cells: newKeys });
      notify(`${label} applied to ${newKeys.length} cells${dropped ? ` (${dropped} clipped at the grid edge)` : ''}.`);
    },
    [applyCellSet, notify],
  );

  const cropCellsSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || !isCellsSelection(sel) || sel.cells.length === 0) return;
    let minR = Infinity;
    let maxR = -Infinity;
    let minC = Infinity;
    let maxC = -Infinity;
    for (const k of sel.cells) {
      const [r, c] = parseKey(k);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
    const w = maxC - minC + 1;
    const h = maxR - minR + 1;
    applyOpsAndSave(
      [{ type: 'resize', width: w, height: h, offsetRow: -(minR - 1), offsetCol: -(minC - 1) }],
      'Crop to selection',
    );
    setSelection(null);
    setPasteMode(false);
    window.setTimeout(() => fitToScreen(), 140);
    notify(`Cropped chart to ${w}×${h} around the selected cells.`);
  }, [applyOpsAndSave, fitToScreen, notify]);

  const mirrorSelection = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      const sel = selectionRef.current;
      if (!sel) return;
      if (isCellsSelection(sel)) {
        transformCellsSelection(axis === 'horizontal' ? 'mirror-h' : 'mirror-v');
        return;
      }
      applyOpsAndSave(
        [{ type: 'flipRegion', row1: sel.row1, col1: sel.col1, row2: sel.row2, col2: sel.col2, axis }],
        axis === 'horizontal' ? 'Mirror horizontal' : 'Mirror vertical',
      );
      notify(axis === 'horizontal' ? 'Section mirrored horizontally.' : 'Section mirrored vertically.');
    },
    [applyOpsAndSave, notify, transformCellsSelection],
  );

  const rotateSelection = useCallback(
    (direction: 'cw' | 'ccw') => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel || isCellsSelection(sel)) return;
      const h = sel.row2 - sel.row1 + 1;
      const w = sel.col2 - sel.col1 + 1;
      const newSel: Selection = {
        row1: sel.row1,
        col1: sel.col1,
        row2: Math.min(cur.height, sel.row1 + w - 1),
        col2: Math.min(cur.width, sel.col1 + h - 1),
      };
      const clipped = sel.row1 + w - 1 > cur.height || sel.col1 + h - 1 > cur.width;
      applyOpsAndSave(
        [{ type: 'rotateRegion', row1: sel.row1, col1: sel.col1, row2: sel.row2, col2: sel.col2, direction }],
        direction === 'cw' ? 'Rotate right' : 'Rotate left',
      );
      setSelection(newSel);
      notify(
        clipped
          ? `Rotated ${direction === 'cw' ? 'right' : 'left'} — part of the section was clipped by the grid edge.`
          : `Section rotated ${direction === 'cw' ? 'right' : 'left'}.`,
      );
    },
    [applyOpsAndSave, notify],
  );

  const fillSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || isCellsSelection(sel)) return;
    const color = cur.palette.find((c) => c.id === selectedColorId) ?? cur.palette[0]!;
    applyOpsAndSave(
      [{ type: 'rect', row1: sel.row1, col1: sel.col1, row2: sel.row2, col2: sel.col2, color: color.id }],
      'Fill section',
    );
  }, [applyOpsAndSave, selectedColorId]);

  /** Replace the chart grid + palette from an image import (undoable, versioned). */
  const importImageIntoChart = useCallback(
    async (payload: ImportedImagePayload) => {
      const cur = docRef.current;
      if (!cur) return;
      setImportPending(true);
      setImportError(null);
      try {
        pushUndo(snapshotOf(cur, 'Import image'));
        setSelection(null);
        setPasteMode(false);
        replaceStateAndSave(
          { width: payload.width, height: payload.height, palette: payload.palette, cells: payload.cells },
          cur,
          'Import image',
          payload.gauge,
        );
        setImportOpen(false);
        window.setTimeout(() => fitToScreen(), 160);
        notify(`Imported ${payload.width}×${payload.height} grid from image (${payload.palette.length} colors).`, 'success');
      } catch (err) {
        setImportError(err instanceof Error ? err.message : 'Could not import the image.');
      } finally {
        setImportPending(false);
      }
    },
    [fitToScreen, notify, pushUndo, replaceStateAndSave],
  );

  /** Apply canvas-size ops (resize / crop) and re-fit the view afterwards. */
  const resizeAndSave = useCallback(
    (ops: ChartOp[], label: string) => {
      setSelection(null);
      setPasteMode(false);
      applyOpsAndSave(ops, label);
      window.setTimeout(() => fitToScreen(), 140);
    },
    [applyOpsAndSave, fitToScreen],
  );

  const addBorder = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || isCellsSelection(sel)) return;
    const color = cur.palette.find((c) => c.id === selectedColorId) ?? cur.palette[0]!;
    const r1 = Math.max(1, sel.row1 - 1);
    const r2 = Math.min(cur.height, sel.row2 + 1);
    const c1 = Math.max(1, sel.col1 - 1);
    const c2 = Math.min(cur.width, sel.col2 + 1);
    const cells: Array<[number, number, string]> = [];
    for (let r = r1; r <= r2; r++) {
      for (let c = c1; c <= c2; c++) {
        const inside = r >= sel.row1 && r <= sel.row2 && c >= sel.col1 && c <= sel.col2;
        if (!inside) cells.push([r, c, color.id]);
      }
    }
    if (cells.length === 0) {
      notify('No room for a border — the selection already fills the chart.', 'error');
      return;
    }
    applyOpsAndSave([{ type: 'set', cells }], 'Add border');
    setSelection({ row1: r1, col1: c1, row2: r2, col2: c2 });
    notify(`Added a 1-cell border in ${color.name} — selection expanded to include it.`);
  }, [applyOpsAndSave, notify, selectedColorId]);

  const cropToSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || isCellsSelection(sel)) return;
    const w = sel.col2 - sel.col1 + 1;
    const h = sel.row2 - sel.row1 + 1;
    applyOpsAndSave(
      [{ type: 'resize', width: w, height: h, offsetRow: -(sel.row1 - 1), offsetCol: -(sel.col1 - 1) }],
      'Crop to selection',
    );
    setSelection(null);
    setPasteMode(false);
    window.setTimeout(() => fitToScreen(), 140);
    notify(`Cropped chart to ${w}×${h} — everything outside the section was removed.`);
  }, [applyOpsAndSave, fitToScreen, notify]);

  const moveSelection = useCallback(
    (dRow: number, dCol: number, allowOutside = false, copy = false) => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel) return;
      let rowDelta = dRow;
      let colDelta = dCol;
      if (!allowOutside) {
        // Keyboard nudges stop at the edge instead of clipping stitches.
        const clamped = clampMoveOffset(sel, cur.width, cur.height, rowDelta, colDelta);
        rowDelta = clamped.dRow;
        colDelta = clamped.dCol;
      }
      if (rowDelta === 0 && colDelta === 0) return;
      const activeCells = activeCellsOf(cur, activeLayerIdRef.current);
      const plan = planNonOverwritingMove(activeCells, cur.width, cur.height, sel, rowDelta, colDelta, copy);
      if (!plan.selection || plan.selectedKeys.length === 0) return;
      const changes = new Map<string, string | null>();
      for (const [key, idx] of plan.changes) {
        const color = idx >= 0 ? cur.palette[idx]?.id ?? null : null;
        changes.set(key, color);
      }
      if (copy && changes.size === 0) return;
      const label = copy
        ? isCellsSelection(sel)
          ? 'Copy cells'
          : 'Copy section'
        : isCellsSelection(sel)
          ? 'Move cells'
          : 'Move section';
      if (changes.size > 0 && !applyCellSet(changes, label)) return;
      setSelection(plan.selection);
    },
    [applyCellSet],
  );

  const clearSelection = useCallback(() => {
    setSelection(null);
    setPasteMode(false);
    setPasteNewLayer(false);
  }, []);

  /** Switch the active editing layer and remember it on the chart (no version snapshot). */
  const selectLayer = useCallback(
    (id: string) => {
      const cur = docRef.current;
      if (!cur) return;
      const resolved = resolveChartLayers(cur);
      if (!resolved.layers.some((l) => l.id === id)) return;
      activeLayerIdRef.current = id;
      setActiveLayerId(id);
      setSelectedLayerGroupId(null);
      setPasteMode(false);
      setPasteNewLayer(false);
      pulseLayerHighlight();
      applyDoc({ ...cur, activeLayerId: id });
      const syncActiveLayer = async () => {
        const latest = docRef.current;
        if (!latest || latest.activeLayerId !== id) return;
        try {
          const res = await api.patchChart(latest.id, { activeLayerId: id }, latest.version);
          applyDoc({ ...latest, ...res });
        } catch {
          /* non-critical persisted preference; may conflict with concurrent edits */
        }
      };
      queueRef.current = queueRef.current.then(syncActiveLayer, syncActiveLayer);
    },
    [applyDoc, pulseLayerHighlight],
  );

  /** Select a layer group for canvas highlighting; also activates its top member when needed. */
  const selectLayerGroup = useCallback(
    (groupId: string) => {
      const cur = docRef.current;
      if (!cur) return;
      const resolved = resolveChartLayers(cur);
      const group = resolved.layerGroups.find((g) => g.id === groupId);
      if (!group) return;
      const members = resolved.layers.filter((l) => l.groupId === groupId);
      if (members.length === 0) return;
      const activeIsMember = members.some((l) => l.id === activeLayerIdRef.current);
      setSelectedLayerGroupId(groupId);
      if (!activeIsMember) {
        const topMember = members[members.length - 1]!;
        selectLayer(topMember.id);
        setSelectedLayerGroupId(groupId);
      } else {
        setPasteMode(false);
        setPasteNewLayer(false);
        pulseLayerHighlight();
      }
    },
    [selectLayer, pulseLayerHighlight],
  );

  /** Move the selected stitches from the active layer onto a brand-new layer above it. */
  const moveSelectionToNewLayer = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    const resolved = resolveChartLayers(cur);
    const sourceId = activeLayerIdRef.current || resolved.activeLayerId;
    const sourceLayer = resolved.layers.find((l) => l.id === sourceId);
    if (sourceLayer?.locked) {
      notify(`Layer "${sourceLayer.name}" is locked — unlock it before moving its stitches.`, 'error');
      return;
    }
    if (sourceLayer && !sourceLayer.visible) {
      notify(`Layer "${sourceLayer.name}" is hidden — show it before moving its stitches.`, 'error');
      return;
    }
    const sourceCells = activeCellsOf(cur, sourceId);
    const moved: Array<[number, number, string]> = [];
    const cleared: Array<[number, number, string | null]> = [];
    const collect = (r: number, c: number) => {
      const idx = sourceCells[r - 1]?.[c - 1] ?? -1;
      if (idx < 0) return;
      const colorId = cur.palette[idx]?.id;
      if (!colorId) return;
      moved.push([r, c, colorId]);
      cleared.push([r, c, null]);
    };
    if (isCellsSelection(sel)) {
      for (const k of sel.cells) {
        const [r, c] = parseKey(k);
        collect(r, c);
      }
    } else {
      const bounds = selectionBounds(sel);
      if (!bounds) return;
      for (let r = bounds.row1; r <= bounds.row2; r++) {
        for (let c = bounds.col1; c <= bounds.col2; c++) collect(r, c);
      }
    }
    if (moved.length === 0) {
      notify('No stitches on the active layer here — try Copy to new layer for visible stitches underneath.', 'info');
      return;
    }
    const layerName = `Layer ${resolved.layers.length + 1}`;
    const newId = generateLayerId(resolved.layers.map((l) => l.id));
    applyOpsAndSave(
      [
        { type: 'layerAdd', id: newId, name: layerName },
        { type: 'set', layerId: newId, cells: moved },
        { type: 'set', layerId: sourceId, cells: cleared },
      ],
      'Move to new layer',
    );
    notify(`Moved ${moved.length} ${moved.length === 1 ? 'stitch' : 'stitches'} to ${layerName}.`, 'success');
  }, [applyOpsAndSave, notify]);

  /** Copy the selected stitches onto a brand-new layer above (falls back to visible flattened stitches if active layer is empty there). */
  const copySelectionToNewLayer = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    const resolved = resolveChartLayers(cur);
    const sourceId = activeLayerIdRef.current || resolved.activeLayerId;
    const sourceCells = activeCellsOf(cur, sourceId);
    const gather = (grid: number[][]) => {
      const out: Array<[number, number, string]> = [];
      const push = (r: number, c: number) => {
        const idx = grid[r - 1]?.[c - 1] ?? -1;
        if (idx < 0) return;
        const colorId = cur.palette[idx]?.id;
        if (colorId) out.push([r, c, colorId]);
      };
      if (isCellsSelection(sel)) {
        for (const k of sel.cells) {
          const [r, c] = parseKey(k);
          push(r, c);
        }
      } else {
        const bounds = selectionBounds(sel);
        if (!bounds) return out;
        for (let r = bounds.row1; r <= bounds.row2; r++) {
          for (let c = bounds.col1; c <= bounds.col2; c++) push(r, c);
        }
      }
      return out;
    };
    let copied = gather(sourceCells);
    let fromVisible = false;
    if (copied.length === 0) {
      copied = gather(cur.cells);
      fromVisible = true;
    }
    if (copied.length === 0) {
      notify('No stitches in this selection to copy — use Add blank layer instead.', 'info');
      return;
    }
    const layerName = `Layer ${resolved.layers.length + 1}`;
    const newId = generateLayerId(resolved.layers.map((l) => l.id));
    applyOpsAndSave(
      [
        { type: 'layerAdd', id: newId, name: layerName },
        { type: 'set', layerId: newId, cells: copied },
      ],
      'Copy to new layer',
    );
    notify(
      `Copied ${copied.length} ${fromVisible ? 'visible ' : ''}${copied.length === 1 ? 'stitch' : 'stitches'} to ${layerName}.`,
      'success',
    );
  }, [applyOpsAndSave, notify]);

  /** Toggle the selection toolbar between a horizontal strip and a vertical column (remembered). */
  const toggleSelectionBarLayout = useCallback(() => {
    setSelectionBarVertical((v) => {
      const next = !v;
      try {
        window.localStorage.setItem('stitchgrid:selection-bar-vertical', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:selection-bar-pinned', selectionBarPinned ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [selectionBarPinned]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:selection-bar-labels', selectionBarLabels ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, [selectionBarLabels]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:wand-mode', wandMode);
    } catch {
      /* ignore */
    }
  }, [wandMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:wand-tolerance', String(wandTolerance));
    } catch {
      /* ignore */
    }
  }, [wandTolerance]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:fill-boundary', fillBoundary);
    } catch {
      /* ignore */
    }
  }, [fillBoundary]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:fill-connectivity', String(fillConnectivity));
    } catch {
      /* ignore */
    }
  }, [fillConnectivity]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:fill-mode', fillMode);
    } catch {
      /* ignore */
    }
  }, [fillMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:fill-tolerance', String(fillTolerance));
    } catch {
      /* ignore */
    }
  }, [fillTolerance]);

  /** Insert as many blank rows above / columns left or right of the selection as it spans. */
  const addRowOrColumn = useCallback(
    (axis: 'row' | 'col', side: 'before' | 'after' = 'before') => {
      const cur = docRef.current;
      const sel = selectionRef.current;
      if (!cur || !sel) return;
      const bounds = selectionBounds(sel);
      if (!bounds) return;
      const count = axis === 'row' ? bounds.row2 - bounds.row1 + 1 : bounds.col2 - bounds.col1 + 1;
      if (axis === 'row') {
        if (cur.height + count > 200) {
          notify(`Canvas height can be at most 200 rows — only ${Math.max(0, 200 - cur.height)} more can be added.`, 'error');
          return;
        }
        applyOpsAndSave(
          insertLineOps('row', cur.width, cur.height, bounds.row1, count),
          count === 1 ? 'Add row' : `Add ${count} rows`,
        );
        setSelection(shiftSelectionForInsert(sel, axis, count));
      } else {
        if (cur.width + count > 200) {
          notify(`Canvas width can be at most 200 columns — only ${Math.max(0, 200 - cur.width)} more can be added.`, 'error');
          return;
        }
        const at = side === 'before' ? bounds.col1 : bounds.col2 + 1;
        const where = side === 'before' ? 'left' : 'right';
        applyOpsAndSave(
          insertLineOps('col', cur.width, cur.height, at, count),
          count === 1 ? `Add column ${where}` : `Add ${count} columns ${where}`,
        );
        // Columns added to the right leave the selected artwork at the same coordinates.
        if (side === 'before') setSelection(shiftSelectionForInsert(sel, axis, count));
      }
    },
    [applyOpsAndSave, notify],
  );

  const handleSelectionChange = useCallback((sel: Selection | null) => {
    setPasteMode(false);
    setPasteNewLayer(false);
    if (sel) {
      // Selecting from the row / column numbers works from any tool — switch to Select so the
      // selection overlay and its action bar are shown.
      setTool('select');
    }
    setSelection(sel);
  }, []);

  const handleSelectionBox = useCallback(
    (box: RectSelection, op: SelectCombineOp) => {
      setPasteMode(false);
      setPasteNewLayer(false);
      setTool('select');
      const prev = selectionRef.current;
      if (op === 'replace' || (!prev && op === 'intersect')) {
        setSelection(box);
        return;
      }
      if (!prev && op === 'subtract') {
        notify('Select an area first to subtract a box from it.', 'info');
        return;
      }
      const prevCount = prev ? selectionToCellKeys(prev).length : 0;
      const incoming = selectionToCellKeys(box);
      const next = combineSelectionKeys(prev, incoming, op, { mode: 'combined', label: 'Custom selection' });
      const nextCount = next ? selectionToCellKeys(next).length : 0;
      setSelection(next);
      if (!next) {
        notify(op === 'subtract' ? 'Subtracted selection — nothing left selected.' : 'No overlapping cells — selection cleared.', 'info');
      } else if (op === 'add') {
        const diff = nextCount - prevCount;
        notify(diff > 0 ? `Added ${diff} ${diff === 1 ? 'cell' : 'cells'} — ${nextCount} selected.` : 'All cells in that box were already selected.', 'info');
      } else if (op === 'subtract') {
        const diff = prevCount - nextCount;
        notify(diff > 0 ? `Removed ${diff} ${diff === 1 ? 'cell' : 'cells'} — ${nextCount} selected.` : 'None of those cells were selected.', 'info');
      } else if (op === 'intersect') {
        notify(`Kept ${nextCount} overlapping ${nextCount === 1 ? 'cell' : 'cells'}.`, 'info');
      }
    },
    [notify],
  );

  const handleSelectionCells = useCallback(
    (keys: string[], mode: 'lasso' | 'brush', op: SelectCombineOp) => {
      setPasteMode(false);
      setPasteNewLayer(false);
      setTool('select');
      const prev = selectionRef.current;
      if (!prev && op === 'subtract') {
        notify('Select an area first to subtract from it.', 'info');
        return;
      }
      const prevCount = prev ? selectionToCellKeys(prev).length : 0;
      const label = mode === 'lasso' ? 'Lasso selection' : 'Custom cells';
      const next = combineSelectionKeys(prev, keys, op, { mode, label });
      const nextCount = next ? selectionToCellKeys(next).length : 0;
      setSelection(next);
      if (!next) {
        notify(op === 'subtract' ? 'Subtracted cells — selection cleared.' : 'No overlapping cells — selection cleared.', 'info');
      } else if (op === 'add') {
        const diff = nextCount - prevCount;
        notify(diff > 0 ? `Added ${diff} ${diff === 1 ? 'cell' : 'cells'} — ${nextCount} selected.` : 'Those cells were already selected.', 'info');
      } else if (op === 'subtract') {
        const diff = prevCount - nextCount;
        notify(diff > 0 ? `Removed ${diff} ${diff === 1 ? 'cell' : 'cells'} — ${nextCount} selected.` : 'None of those cells were selected.', 'info');
      } else if (op === 'intersect') {
        notify(`Kept ${nextCount} overlapping ${nextCount === 1 ? 'cell' : 'cells'}.`, 'info');
      }
    },
    [notify],
  );

  const invertSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    const next = invertSelectionCells(sel, cur.width, cur.height);
    setSelection(next);
    if (!next) notify('Inverted selection — chart is fully unselected.', 'info');
    else notify(`Inverted selection — ${selectionToCellKeys(next).length} cells selected.`);
  }, [notify]);

  const growSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    const prevCount = selectionToCellKeys(sel).length;
    const next = growSelectionCells(sel, cur.width, cur.height);
    const nextCount = selectionToCellKeys(next).length;
    setSelection(next);
    if (nextCount === prevCount) notify('Selection already reaches the chart edges.', 'info');
    else notify(`Expanded selection by ${nextCount - prevCount} ${nextCount - prevCount === 1 ? 'cell' : 'cells'}.`);
  }, [notify]);

  const shrinkSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    const prevCount = selectionToCellKeys(sel).length;
    const next = shrinkSelectionCells(sel, cur.width, cur.height);
    setSelection(next);
    if (!next) notify('Shrank selection — cleared (too thin to shrink further).', 'info');
    else notify(`Shrank selection by ${prevCount - selectionToCellKeys(next).length} cells.`);
  }, [notify]);

  const fillHolesInSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel || !isCellsSelection(sel)) return;
    const prevCount = sel.cells.length;
    const next = fillSelectionHoles(sel, cur.width, cur.height);
    const nextCount = selectionToCellKeys(next).length;
    setSelection(next);
    if (nextCount === prevCount) notify('No enclosed holes found inside the selection.', 'info');
    else notify(`Filled ${nextCount - prevCount} enclosed ${nextCount - prevCount === 1 ? 'hole' : 'holes'}.`);
  }, [notify]);

  const trimEmptyFromSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur) return;
    const cells = activeCellsOf(cur, activeLayerIdRef.current);
    const next = nonEmptyCellsSelection(cells, cur.width, cur.height, sel);
    if (!next) {
      notify(sel ? 'No colored stitches inside that selection.' : 'No colored stitches on the active layer yet.', 'info');
      return;
    }
    setTool('select');
    setSelection(next);
    notify(
      sel
        ? `Trimmed empty space — ${next.cells.length} filled ${next.cells.length === 1 ? 'stitch' : 'stitches'} selected.`
        : `Selected all ${next.cells.length} filled stitches on the active layer.`,
    );
  }, [notify]);

  const outlineSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur || !sel) return;
    const next = selectionOutlineCells(sel, cur.width, cur.height);
    if (!next) return;
    const nextCount = selectionToCellKeys(next).length;
    setSelection(next);
    notify(`Selection outline — ${nextCount} boundary ${nextCount === 1 ? 'stitch' : 'stitches'} kept.`);
  }, [notify]);

  const selectEmptyInSelection = useCallback(() => {
    const cur = docRef.current;
    const sel = selectionRef.current;
    if (!cur) return;
    const cells = activeCellsOf(cur, activeLayerIdRef.current);
    const next = emptyCellsSelection(cells, cur.width, cur.height, sel);
    if (!next) {
      notify(sel ? 'No empty cells inside that selection.' : 'Every stitch on the active layer is filled.', 'info');
      return;
    }
    setTool('select');
    setSelection(next);
    notify(
      sel
        ? `Kept ${next.cells.length} empty ${next.cells.length === 1 ? 'cell' : 'cells'} inside selection.`
        : `Selected all ${next.cells.length} empty cells on the active layer.`,
    );
  }, [notify]);

  const selectionToBox = useCallback(() => {
    const sel = selectionRef.current;
    if (!sel || !isCellsSelection(sel)) return;
    const b = selectionBounds(sel);
    if (!b) return;
    setSelection(b);
    notify(`Converted selection to ${b.col2 - b.col1 + 1}×${b.row2 - b.row1 + 1} box.`);
  }, [notify]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:select-shape', selectShape);
    } catch {
      /* ignore */
    }
  }, [selectShape]);

  useEffect(() => {
    try {
      window.localStorage.setItem('stitchgrid:wand-scope', wandScope);
    } catch {
      /* ignore */
    }
  }, [wandScope]);

  const handleRestored = useCallback(
    (chart: ChartRecord, version: number) => {
      const resolved = resolveChartLayers(chart);
      activeLayerIdRef.current = resolved.activeLayerId;
      setActiveLayerId(resolved.activeLayerId);
      setSelectedLayerGroupId(null);
      cancelLayerHighlight();
      applyDoc(chart);
      setTitleInput(chart.title);
      setSelectedColorId((cur) => (chart.palette.some((c) => c.id === cur) ? cur : (chart.palette[0]?.id ?? '')));
      setSelection(null);
      setPasteMode(false);
      setPasteNewLayer(false);
      setClipboard(null);
      clipboardRef.current = null;
      undoRef.current = [];
      redoRef.current = [];
      bumpHist();
      setHistoryOpen(false);
      notify(`Restored version ${version} as v${chart.version}`, 'success');
    },
    [applyDoc, cancelLayerHighlight, notify],
  );

  /** Manual "find repeating pattern" action: always opens the interactive finder drawer. */
  const openRepeatDetector = useCallback(() => {
    const cur = docRef.current;
    if (!cur) return;
    const resolved = resolveChartLayers(cur);
    const requested = activeLayerIdRef.current;
    const layerId = resolved.layers.some((l) => l.id === requested) ? requested : resolved.activeLayerId;
    setRepeatTargetLayerId(layerId);
    setRepeatScope(selectionRef.current && !isCellsSelection(selectionRef.current) ? 'selection' : 'layer');
    setRepeatAllowTransforms(true);
    setRepeatIgnoreBg(false);
    setRepeatMinPartial(0.5);
    setRepeatMinSimilarity(1);
    setRepeatSelectedCandidateId(null);
    setRepeatHoveredCopy(null);
    void findRepeatCandidatesAsync(cur, { layerId })
      .then((report) => {
        setRepeatReview(candidateToDetection(report, report.candidates[0] ?? null));
      })
      .catch(() => {
        setRepeatReview(null);
      });
    setRepeatDialogOpen(true);
  }, []);

  /** Dismiss the automatic hint until the detected pattern signature changes. */
  const dismissRepeatHint = useCallback(() => {
    const sig = repeatAuto?.match?.signature;
    if (!sig) return;
    setDismissedRepeatSig(sig);
    try {
      window.localStorage.setItem(`stitchgrid:repeat-dismissed:${chartId}`, sig);
    } catch {
      /* ignore */
    }
  }, [repeatAuto, chartId]);

  /** Apply the reviewed split (core or enhanced candidate) as one atomic, undoable op batch. */
  const applyRepeatSplit = useCallback(
    (candidate?: RepeatCandidate | null) => {
      const cur = docRef.current;
      if (!cur) return;
      if (candidate) {
        const layerId = candidate.match.layerId ?? repeatTargetLayerId ?? activeLayerIdRef.current;
        const plan = planCandidateSplit(cur, candidate, layerId);
        if (!plan.ok) {
          notify(plan.reason, 'error');
          return;
        }
        applyOpsAndSave(plan.ops, `Split repeat into ${plan.copyCount} layers`);
        setRepeatDialogOpen(false);
        setRepeatReview(null);
        setRepeatHoveredCopy(null);
        setSelection(null);
        notify(
          candidate.preservesOutsideCells
            ? `Split into ${plan.copyCount} layers (rest of chart kept intact).`
            : candidate.preservesBackgroundLayer
              ? `Split into ${plan.copyCount} motif layers (background kept intact).`
              : `Split into ${plan.copyCount} layers — one layer per copy.`,
          'success',
        );
        return;
      }
      if (!repeatReview) return;
      const fresh = detectRepeatsInChart(cur, { layerId: repeatReview.layerId });
      if (!fresh.match || fresh.match.signature !== repeatReview.match?.signature) {
        if (fresh.match) {
          setRepeatReview(fresh);
          notify('The pattern changed — updated the repeat preview. Review it and split again.', 'info');
        } else {
          setRepeatDialogOpen(false);
          setRepeatReview(null);
          notify('The pattern changed — no repeating pattern remains on that layer.', 'info');
        }
        return;
      }
      const plan = planRepeatSplit(cur, fresh.match);
      if (!plan.ok) {
        notify(plan.reason, 'error');
        return;
      }
      applyOpsAndSave(plan.ops, `Split repeat into ${fresh.match.copies.length} layers`);
      setRepeatDialogOpen(false);
      setRepeatReview(null);
      setRepeatHoveredCopy(null);
      setSelection(null);
      notify(`Split into ${fresh.match.copies.length} layers — one layer per copy.`, 'success');
    },
    [applyOpsAndSave, notify, repeatReview, repeatTargetLayerId],
  );

  const copyAgentPrompt = useCallback(async () => {
    const cur = docRef.current;
    if (!cur) return;
    const prompt = `Open my StitchGrid chart "${cur.title}" (id: ${cur.id}). Use get_chart to read it and render_chart to look at it, then keep improving the design — fix proportions and details while keeping the subject recognizable — and show me the final render.`;
    const ok = await copyText(prompt);
    notify(ok ? 'Agent prompt copied — paste it into your MCP client.' : 'Could not copy to the clipboard.', ok ? 'success' : 'error');
  }, [notify]);

  const cycleColor = (direction: 1 | -1) => {
    const cur = docRef.current;
    if (!cur || cur.palette.length < 2) return;
    const index = cur.palette.findIndex((c) => c.id === selectedColorId);
    const nextIndex = (index < 0 ? 0 : (index + direction + cur.palette.length) % cur.palette.length);
    const next = cur.palette[nextIndex];
    if (next) handleSelectColor(next.id, { activateTool: true });
  };

  const openOrReturnGarment = useCallback(() => {
    if (returnTo) {
      void navigate({ to: returnTo }).catch(() => {});
    } else {
      void navigate({ to: '/garment/$chartId', params: { chartId: docRef.current?.id ?? chartId } }).catch(() => {});
    }
  }, [navigate, returnTo, chartId]);

  // Keyboard shortcuts
  useHotkeys(
    [
      {
        hotkey: 'Mod+S',
        callback: (e) => {
          e.preventDefault();
          notify(saving ? 'Saving changes…' : 'All changes saved.', 'success');
        },
      },
      {
        hotkey: 'Mod+Shift+G',
        callback: (e) => {
          e.preventDefault();
          openOrReturnGarment();
        },
      },
      {
        hotkey: 'Mod+Z',
        callback: (e) => {
          e.preventDefault();
          handleUndo();
        },
      },
      {
        hotkey: 'Mod+Shift+Z',
        callback: (e) => {
          e.preventDefault();
          handleRedo();
        },
      },
      {
        hotkey: 'Mod+Y',
        callback: (e) => {
          e.preventDefault();
          handleRedo();
        },
      },
      {
        hotkey: 'Mod+C',
        callback: (e) => {
          if (!selectionRef.current) return;
          e.preventDefault();
          copySelection();
        },
      },
      {
        hotkey: 'Mod+X',
        callback: (e) => {
          if (!selectionRef.current) return;
          e.preventDefault();
          cutSelection();
        },
      },
      {
        hotkey: 'Mod+V',
        callback: (e) => {
          e.preventDefault();
          if (clipboardRef.current) enterPasteMode();
        },
      },
      {
        hotkey: 'Mod+A',
        callback: (e) => {
          const cur = docRef.current;
          if (!cur || pasteMode) return;
          e.preventDefault();
          setSelection({ row1: 1, col1: 1, row2: cur.height, col2: cur.width });
        },
      },
      {
        hotkey: 'Mod+Shift+I',
        callback: (e) => {
          if (!selectionRef.current || pasteMode) return;
          e.preventDefault();
          invertSelection();
        },
      },
      {
        hotkey: 'Mod+E',
        callback: (e) => {
          e.preventDefault();
          setExportDialogOpen(true);
        },
      },
      {
        hotkey: 'Mod+D',
        callback: (e) => {
          e.preventDefault();
          if (selectionRef.current) duplicateSelection();
        },
      },
      {
        hotkey: 'Escape',
        callback: () => {
          if (pasteMode) {
            setPasteMode(false);
            setPasteNewLayer(false);
          } else if (selectionRef.current) setSelection(null);
          setExportOpen(false);
          setArrangeOpen(false);
          setViewOpen(false);
          setMoreOpen(false);
          setStudioMoreOpen(false);
          setContextMenu(null);
        },
      },
      {
        hotkey: 'Delete',
        callback: (e) => {
          if (pasteMode) return;
          const curSel = selectionRef.current;
          if (!curSel) return;
          e.preventDefault();
          if (isCellsSelection(curSel)) deleteCellsSelection();
          else deleteSelection();
        },
      },
      {
        hotkey: 'Backspace',
        callback: (e) => {
          if (pasteMode) return;
          const curSel = selectionRef.current;
          if (!curSel) return;
          e.preventDefault();
          if (isCellsSelection(curSel)) deleteCellsSelection();
          else deleteSelection();
        },
      },
      ...(
        [
          ['ArrowUp', 'ArrowUp', -1, 0],
          ['ArrowDown', 'ArrowDown', 1, 0],
          ['ArrowLeft', 'ArrowLeft', 0, -1],
          ['ArrowRight', 'ArrowRight', 0, 1],
        ] as const
      ).flatMap(([plain, shifted, dx, dy]) => [
        {
          hotkey: plain,
          callback: (e: KeyboardEvent) => {
            if (pasteMode || !selectionRef.current) return;
            e.preventDefault();
            moveSelection(dx, dy);
          },
        },
        {
          hotkey: `Shift+${shifted}` as const,
          callback: (e: KeyboardEvent) => {
            if (pasteMode || !selectionRef.current) return;
            e.preventDefault();
            moveSelection(dx * 5, dy * 5);
          },
        },
      ]),
      {
        hotkey: 'H',
        callback: () => {
          if (!pasteMode && selectionRef.current) mirrorSelection('horizontal');
        },
      },
      {
        hotkey: 'V',
        callback: () => {
          if (!pasteMode && selectionRef.current) mirrorSelection('vertical');
        },
      },
      {
        hotkey: 'B',
        callback: () => {
          if (!pasteMode) selectTool('draw');
        },
      },
      {
        hotkey: 'E',
        callback: () => {
          if (!pasteMode) selectTool('erase');
        },
      },
      {
        hotkey: 'S',
        callback: () => {
          if (!pasteMode) selectTool('select');
        },
      },
      {
        hotkey: 'W',
        callback: () => {
          if (!pasteMode) selectTool('wand');
        },
      },
      {
        hotkey: 'G',
        callback: () => {
          if (!pasteMode) selectTool('fill');
        },
      },
      {
        hotkey: 'L',
        callback: () => {
          if (!pasteMode) selectTool('line');
        },
      },
      {
        hotkey: 'R',
        callback: () => {
          if (!pasteMode) selectTool('rect');
        },
      },
      {
        hotkey: 'I',
        callback: () => {
          if (!pasteMode) selectTool('eyedrop');
        },
      },
      {
        hotkey: 'F',
        callback: (e) => {
          if (pasteMode) return;
          const sel = selectionRef.current;
          if (!sel) return;
          e.preventDefault();
          if (isCellsSelection(sel)) fillCellsSelection();
          else fillSelection();
        },
      },
      {
        hotkey: '=',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(1);
        },
      },
      {
        hotkey: '+',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(1);
        },
      },
      {
        hotkey: '-',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(-1);
        },
      },
      {
        hotkey: '_',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(-1);
        },
      },
      {
        hotkey: '0',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          fitToScreen();
        },
      },
      { hotkey: '[', callback: () => cycleColor(-1) },
      { hotkey: ']', callback: () => cycleColor(1) },
      ...(['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const).map((digit, idx) => ({
        hotkey: digit,
        callback: () => {
          if (pasteMode) return;
          const color = docRef.current?.palette[idx];
          if (color) handleSelectColor(color.id, { activateTool: true });
        },
      })),
      {
        hotkey: 'Shift+G',
        callback: (e) => {
          e.preventDefault();
          updateViewOptions({ showGrid: !viewOptions.showGrid });
        },
      },
      {
        hotkey: 'Shift+C',
        callback: (e) => {
          e.preventDefault();
          updateViewOptions({ showCrosshair: !viewOptions.showCrosshair });
        },
      },
      {
        hotkey: 'T',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          setShowSymbols((v) => !v);
        },
      },
      {
        hotkey: 'M',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          setSymmetry((s) => ({ ...s, horizontal: !s.horizontal }));
        },
      },
      {
        hotkey: 'Shift+M',
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          setSymmetry((s) => ({ ...s, vertical: !s.vertical }));
        },
      },
      {
        hotkey: '\\',
        callback: (e) => {
          e.preventDefault();
          setShowPanel((v) => !v);
        },
      },
      {
        hotkey: { key: '=', mod: true },
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(1);
        },
      },
      {
        hotkey: { key: '+', mod: true },
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(1);
        },
      },
      {
        hotkey: { key: '-', mod: true },
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(-1);
        },
      },
      {
        hotkey: { key: '_', mod: true },
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          zoom(-1);
        },
      },
      {
        hotkey: { key: '0', mod: true },
        callback: (e) => {
          if (pasteMode) return;
          e.preventDefault();
          fitToScreen();
        },
      },
    ],
    {
      enabled: !(
        resizeOpen ||
        knitOpen ||
        importOpen ||
        helpOpen ||
        shiftOpen ||
        commandOpen ||
        newChartOpen ||
        exportDialogOpen ||
        instructionsOpen ||
        checkOpen ||
        repeatDialogOpen ||
        historyOpen
      ),
      ignoreInputs: true,
      preventDefault: false,
      stopPropagation: false,
      conflictBehavior: 'allow',
    },
  );

  useHotkey(
    '?',
    () => {
      setExportOpen(false);
      setArrangeOpen(false);
      setViewOpen(false);
      setMoreOpen(false);
      setStudioMoreOpen(false);
      setCommandOpen(false);
      setHelpOpen(true);
    },
    {
      enabled: !(
        resizeOpen ||
        knitOpen ||
        importOpen ||
        helpOpen ||
        shiftOpen ||
        commandOpen ||
        newChartOpen ||
        exportDialogOpen ||
        instructionsOpen ||
        checkOpen ||
        repeatDialogOpen ||
        historyOpen
      ),
      ignoreInputs: true,
      conflictBehavior: 'allow',
    },
  );

  useHotkey(
    'Mod+/',
    (e) => {
      e.preventDefault();
      setExportOpen(false);
      setArrangeOpen(false);
      setViewOpen(false);
      setMoreOpen(false);
      setStudioMoreOpen(false);
      setCommandOpen(false);
      setHelpOpen((v) => !v);
    },
    {
      enabled: !(
        resizeOpen ||
        knitOpen ||
        importOpen ||
        helpOpen ||
        shiftOpen ||
        commandOpen ||
        newChartOpen ||
        exportDialogOpen ||
        instructionsOpen ||
        checkOpen ||
        repeatDialogOpen ||
        historyOpen
      ),
      ignoreInputs: false,
      conflictBehavior: 'allow',
    },
  );

  useHotkey(
    'Mod+K',
    (e) => {
      e.preventDefault();
      setHelpOpen(false);
      setExportOpen(false);
      setArrangeOpen(false);
      setViewOpen(false);
      setMoreOpen(false);
      setStudioMoreOpen(false);
      setContextMenu(null);
      setCommandOpen((v) => !v);
    },
    {
      enabled: !(
        resizeOpen ||
        knitOpen ||
        importOpen ||
        shiftOpen ||
        newChartOpen ||
        exportDialogOpen ||
        instructionsOpen ||
        checkOpen ||
        repeatDialogOpen ||
        historyOpen
      ),
      ignoreInputs: false,
      conflictBehavior: 'allow',
    },
  );

  useHotkey('Escape', () => setNewChartOpen(false), { enabled: newChartOpen });

  const stats = useMemo(() => (doc ? computeStats(doc) : null), [doc]);
  const layerHighlightScope = useMemo(
    () => (doc ? buildLayerHighlight(doc, activeLayerId, selectedLayerGroupId) : null),
    [doc, activeLayerId, selectedLayerGroupId],
  );
  const layerHighlight = layerHighlightPulse ? layerHighlightScope : null;

  const [repeatReport, setRepeatReport] = useState<FindRepeatsReport | null>(null);
  const [repeatLayerSummaries, setRepeatLayerSummaries] = useState<RepeatLayerSummary[]>([]);

  // Heavy repeat scanning runs in a Comlink Web Worker so large charts never stall typing/panning.
  useEffect(() => {
    if (!repeatDialogOpen || !doc) {
      setRepeatReport(null);
      setRepeatLayerSummaries([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      try {
        const resolved = resolveChartLayers(doc);
        const targetLayerId =
          repeatTargetLayerId && resolved.layers.some((l) => l.id === repeatTargetLayerId)
            ? repeatTargetLayerId
            : resolved.layers.some((l) => l.id === activeLayerId)
              ? activeLayerId
              : resolved.activeLayerId;
        const selBounds = selection && !isCellsSelection(selection) ? selection : null;
        void findRepeatCandidatesAsync(doc, {
          layerId: targetLayerId,
          bounds: repeatScope === 'selection' && selBounds ? selBounds : null,
          allowTransforms: repeatAllowTransforms,
          ignoreBackground: repeatIgnoreBg,
          minPartialFraction: repeatMinPartial,
          minSimilarity: repeatMinSimilarity,
        })
          .then((report) => {
            if (!cancelled) setRepeatReport(report);
          })
          .catch(() => {
            if (!cancelled) setRepeatReport(null);
          });
        void summarizeLayerRepeatsAsync(doc, repeatAllowTransforms)
          .then((summaries) => {
            if (!cancelled) setRepeatLayerSummaries(summaries);
          })
          .catch(() => {
            if (!cancelled) setRepeatLayerSummaries([]);
          });
      } catch {
        if (!cancelled) setRepeatReport(null);
      }
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    repeatDialogOpen,
    doc,
    repeatTargetLayerId,
    activeLayerId,
    repeatScope,
    selection,
    repeatAllowTransforms,
    repeatIgnoreBg,
    repeatMinPartial,
    repeatMinSimilarity,
  ]);

  const activeRepeatCandidate: RepeatCandidate | null = useMemo(() => {
    const list = repeatReport?.candidates ?? [];
    if (list.length === 0) return null;
    return list.find((c) => c.id === repeatSelectedCandidateId) ?? list[0] ?? null;
  }, [repeatReport, repeatSelectedCandidateId]);

  /* --------------------------------- Render --------------------------------- */

  if (chartQuery.isLoading || (!doc && !chartQuery.isError)) {
    return (
      <div className="paper-dots flex h-screen flex-col items-center justify-center gap-3 text-ink-soft">
        <Loader2 className="h-7 w-7 animate-spin text-coral" />
        <div className="font-display text-xl font-semibold text-ink">Opening your chart…</div>
      </div>
    );
  }

  if (!doc || !stats) {
    const message = chartQuery.error instanceof Error ? chartQuery.error.message : 'This chart could not be loaded.';
    return (
      <div className="paper-dots flex min-h-screen items-center justify-center px-5">
        <div className="card max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-coral-soft text-coral-dark">
            <RotateCcw className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-semibold">Chart not available</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">{message}</p>
          <div className="mt-5 flex justify-center gap-2">
            <Link to="/" className="btn btn-dark">
              <ArrowLeft className="h-4 w-4" /> All charts
            </Link>
            <button type="button" onClick={() => chartQuery.refetch()} className="btn btn-outline">
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  }

  const meta = CRAFT_META[doc.craft] ?? CRAFT_META.pixel;
  const finishedSize = doc.gauge ? finishedSizeForGrid(doc.width, doc.height, doc.gauge) : null;
  const currentColor = doc.palette.find((c) => c.id === selectedColorId) ?? doc.palette[0]!;
  const slug = doc.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';
  const canUndo = undoRef.current.length > 0;
  const canRedo = redoRef.current.length > 0;
  const nextUndoLabel = undoRef.current[undoRef.current.length - 1]?.label;
  const nextRedoLabel = redoRef.current[redoRef.current.length - 1]?.label;
  const undoTip = nextUndoLabel ? `Undo: ${nextUndoLabel} · ⌘Z` : 'Undo · ⌘Z';
  const redoTip = nextRedoLabel ? `Redo: ${nextRedoLabel} · ⇧⌘Z` : 'Redo · ⇧⌘Z';
  const otherCharts = (allChartsQuery.data?.charts ?? []).filter((c) => c.id !== doc.id);

  const hoverColor = hoverCell
    ? (() => {
        const idx = doc.cells[hoverCell.row - 1]?.[hoverCell.col - 1] ?? -1;
        return idx >= 0 ? (doc.palette[idx] ?? null) : null;
      })()
    : null;

  const hoverInfo = hoverCell
    ? (() => {
        const rowLabel = gridRowLabel(hoverCell.row, doc.height, viewOptions.startRow);
        const colLabel = gridColLabel(hoverCell.col, doc.width, viewOptions.startCol);
        return `Row ${rowLabel} · Col ${colLabel} — ${hoverColor ? `${hoverColor.name} (${hoverColor.symbol}) ${hoverColor.hex}` : 'empty'}`;
      })()
    : `Hover a cell to inspect it · ${ALT_KEY_LABEL}-click picks a color`;

  const rectSel = selection && !isCellsSelection(selection) ? selection : null;
  const cellsSel = selection && isCellsSelection(selection) ? selection : null;
  const resolvedLayers = resolveChartLayers(doc);
  const visibleActiveLayerId = resolvedLayers.layers.some((l) => l.id === activeLayerId)
    ? activeLayerId
    : resolvedLayers.activeLayerId;
  activeLayerIdRef.current = visibleActiveLayerId;
  const activeLayer = resolvedLayers.layers.find((l) => l.id === visibleActiveLayerId) ?? resolvedLayers.layers[resolvedLayers.layers.length - 1]!;
  const visibleSelectedGroupId =
    selectedLayerGroupId && resolvedLayers.layerGroups.some((g) => g.id === selectedLayerGroupId)
      ? selectedLayerGroupId
      : null;
  const selectedGroup = visibleSelectedGroupId
    ? (resolvedLayers.layerGroups.find((g) => g.id === visibleSelectedGroupId) ?? null)
    : null;
  const repeatHintDetection =
    repeatAuto && repeatDialogOpen === false && repeatAuto.layerId === visibleActiveLayerId &&
    repeatAuto.match &&
    repeatAuto.match.signature !== dismissedRepeatSig
      ? repeatAuto
      : null;

  const effectiveRepeatLayerId =
    repeatTargetLayerId && resolvedLayers.layers.some((l) => l.id === repeatTargetLayerId)
      ? repeatTargetLayerId
      : visibleActiveLayerId;

  // Hover preview for the wand's Similar colors mode: which palette swatches are within tolerance.
  const wandPreview = (() => {
    if (tool !== 'wand' || wandMode !== 'similar' || !hoverCell) return null;
    const cells = activeCellsOf(doc, visibleActiveLayerId);
    const idx = cells[hoverCell.row - 1]?.[hoverCell.col - 1] ?? -1;
    const color = idx >= 0 && idx < doc.palette.length ? doc.palette[idx] : null;
    if (!color) return null;
    const within = similarColorIds(doc.palette, color.id, wandTolerance);
    const excluded = wandExcluded.baseId === color.id ? wandExcluded.ids : [];
    return { color, within, excluded };
  })();

  const renderWandSwatches = () => {
    if (wandMode !== 'similar' || !wandPreview) return null;
    const baseId = wandPreview.color.id;
    const excluded = wandPreview.excluded;
    const matchedCount = wandPreview.within.filter((id) => id === baseId || !excluded.includes(id)).length;
    return (
      <div className="mx-1 flex shrink-0 items-center gap-1">
        <span className="text-[11px] whitespace-nowrap text-ink-soft">Palette:</span>
        {wandPreview.within.map((id) => {
          const color = doc.palette.find((c) => c.id === id);
          if (!color) return null;
          const isBase = id === baseId;
          const isExcluded = !isBase && excluded.includes(id);
          return (
            <button
              key={id}
              type="button"
              disabled={isBase}
              aria-pressed={!isExcluded}
              aria-label={`${color.name}${isBase ? ' (base color)' : isExcluded ? ' — click to include' : ' — click to exclude'}`}
              title={isBase ? `${color.name} (base color)` : isExcluded ? `${color.name} — click to include` : `${color.name} — click to exclude`}
              onClick={() => {
                if (isBase) return;
                setWandExcluded((prev) => {
                  const ids = prev.baseId === baseId ? prev.ids : [];
                  const nextIds = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
                  return { baseId, ids: nextIds };
                });
              }}
              className={cn(
                'h-5 w-5 shrink-0 rounded-full border-2 transition',
                isBase ? 'cursor-default border-ink' : 'cursor-pointer border-white shadow-sm hover:scale-110',
                isExcluded && 'opacity-30 saturate-0',
              )}
              style={{ backgroundColor: color.hex }}
            />
          );
        })}
        <span className="text-[10.5px] whitespace-nowrap text-ink-soft">{matchedCount} colors</span>
      </div>
    );
  };

  const toolHint: Record<Tool, string> = {
    draw: 'Click or drag to paint cells',
    erase: 'Click or drag to erase cells',
    select: cellsSel
      ? cellsSel.mode === 'pattern'
        ? `Drag a selected cell to move all matches · ${ALT_KEY_LABEL}-drag copies · arrows nudge · ⌘C copy · ⌘D duplicate · ⌫ deletes · Fill recolors`
        : `Drag a selected cell to move them · ${ALT_KEY_LABEL}-drag copies · Shift-click adds · ${ALT_KEY_LABEL}-click subtracts · ⌘C copy · ⌘D duplicate · ⌫ deletes`
      : rectSel
        ? `Drag inside the selection to move it · ${ALT_KEY_LABEL}-drag to copy · arrows nudge · H/V mirror · ⌘C copy · ⌘D duplicate`
        : pasteMode
          ? 'Click a cell to place the copied section · Esc cancels'
          : 'Drag to select a section, or click / drag the row & column numbers to select whole lines',
    wand: `Click a cell to select its stitches · Shift-click adds · ${ALT_KEY_LABEL}-click subtracts — pick a mode above the canvas`,
    fill: selection
      ? 'Click to flood-fill inside the active selection'
      : 'Click to flood-fill · hover previews the region · options above',
    line: 'Drag to draw a straight line',
    rect: 'Drag to draw a filled rectangle',
    eyedrop: 'Click a cell to pick its color',
  };

  const mobileToolLabel: Record<Tool, string> = {
    draw: 'Draw',
    erase: 'Erase',
    select: 'Select',
    wand: 'Wand',
    fill: 'Fill',
    line: 'Line',
    rect: 'Rect',
    eyedrop: 'Pick',
  };

  const mobileToolHint: Record<Tool, string> = {
    draw: 'Tap or drag · Pinch zooms',
    erase: 'Tap or drag to clear',
    select: cellsSel || rectSel ? 'Drag inside to move' : 'Drag box or tap numbers',
    wand: 'Tap color to select all',
    fill: 'Tap area to flood-fill',
    line: 'Drag start to end',
    rect: 'Drag opposite corners',
    eyedrop: 'Tap stitch to sample',
  };

  const activeToolDef = TOOLS.find((t) => t.id === tool) ?? TOOLS[0]!;
  const showColorDot = !touchPanMode && (tool === 'draw' || tool === 'fill' || tool === 'line' || tool === 'rect');

  const selW = rectSel ? rectSel.col2 - rectSel.col1 + 1 : 0;
  const selH = rectSel ? rectSel.row2 - rectSel.row1 + 1 : 0;

  const selectionBarCardCls = cn(
    selectionBarPinned
      ? 'card pointer-events-auto flex min-w-0 max-w-full gap-0.5 rounded-t-none rounded-b-2xl border-t-0 border-line bg-cream/95 p-1.5 shadow-sm backdrop-blur'
      : 'card pointer-events-auto flex min-w-0 max-w-full gap-0.5 rounded-2xl bg-cream/95 p-1.5 shadow-pop backdrop-blur',
    selectionBarVertical
      ? selectionBarPinned
        ? selectionBarLabels
          ? 'max-h-[calc(100dvh-9rem)] flex-col items-stretch overflow-y-auto max-sm:max-h-none max-sm:flex-row max-sm:items-center max-sm:overflow-x-auto max-sm:overflow-y-visible'
          : 'flex-col items-stretch overflow-visible max-sm:flex-row max-sm:items-center max-sm:overflow-x-auto'
        : 'flex-col items-center overflow-visible max-sm:flex-row max-sm:items-center max-sm:overflow-x-auto'
      : selectionBarPinned
        ? 'flex-row flex-nowrap items-center overflow-x-auto sm:flex-wrap sm:overflow-visible'
        : 'flex-row items-center overflow-x-auto sm:overflow-visible',
  );

  const rectCoversAllCols = rectSel ? rectSel.col1 === 1 && rectSel.col2 === doc.width : false;
  const rectCoversAllRows = rectSel ? rectSel.row1 === 1 && rectSel.row2 === doc.height : false;
  const isRowSelection = rectCoversAllCols && !rectCoversAllRows;
  const isColumnSelection = rectCoversAllRows && !rectCoversAllCols;
  const showAddRow = !isColumnSelection;
  const showAddColumn = !isRowSelection;
  const showRotate = !isRowSelection && !isColumnSelection;
  const rectW = rectSel ? Math.abs(rectSel.col2 - rectSel.col1) + 1 : 0;
  const rectH = rectSel ? Math.abs(rectSel.row2 - rectSel.row1) + 1 : 0;
  const rectCol1 = rectSel ? Math.min(rectSel.col1, rectSel.col2) : 0;
  const rectRow1 = rectSel ? Math.min(rectSel.row1, rectSel.row2) : 0;
  const canDouble =
    !!rectSel &&
    Math.max(doc.width, rectCol1 - 1 + rectW * 2) <= 200 &&
    Math.max(doc.height, rectRow1 - 1 + rectH * 2) <= 200;
  const canHalve = !!rectSel && (rectW > 1 || rectH > 1);

  const selectionSummary = rectSel
    ? `${rectSel.col2 - rectSel.col1 + 1}×${rectSel.row2 - rectSel.row1 + 1}`
    : cellsSel
      ? `${cellsSel.cells.length} ${cellsSel.cells.length === 1 ? 'cell' : 'cells'}`
      : undefined;

  const selectionToolbar = rectSel ? (
    <div className={selectionBarCardCls} role="toolbar" aria-label="Selection actions" aria-orientation={selectionBarVertical ? 'vertical' : 'horizontal'}>
      {selectionSummary && !selectionBarVertical && (
        <span className="shrink-0 px-1.5 text-[11px] font-semibold text-ink-soft whitespace-nowrap tabular-nums">{selectionSummary}</span>
      )}
      <SelectionAction icon={Copy} label="Copy" hint="⌘C" showLabel={selectionBarLabels} onClick={() => copySelection()} />
      <SelectionAction icon={Scissors} label="Cut" hint="⌘X" showLabel={selectionBarLabels} onClick={cutSelection} />
      <SelectionAction icon={ClipboardPaste} label="Paste" hint="⌘V · paste onto the active layer" showLabel={selectionBarLabels} disabled={!clipboard} onClick={() => enterPasteMode()} />
      <SelectionAction icon={ClipboardPlus} label="Paste new" hint="paste onto a new layer" showLabel={selectionBarLabels} disabled={!clipboard} onClick={() => enterPasteMode(true)} />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={Layers} label="Move to layer" hint="move selected stitches to a new layer" showLabel={selectionBarLabels} onClick={moveSelectionToNewLayer} />
      <SelectionAction icon={SquareStack} label="Copy to layer" hint="copy selected stitches to a new layer" showLabel={selectionBarLabels} onClick={copySelectionToNewLayer} />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={CopyPlus} label="Duplicate" hint="⌘D" showLabel={selectionBarLabels} onClick={() => duplicateSelection()} />
      <SelectionAction icon={LayoutGrid} label="Repeat" hint="tile this section across & down" showLabel={selectionBarLabels} onClick={() => setRepeatOpen(true)} />
      <SelectionAction
        icon={Expand}
        label="Double"
        hint="scale this section 2× onto a new layer — the original design stays intact"
        showLabel={selectionBarLabels}
        disabled={!canDouble}
        onClick={() => scaleSelection(2)}
      />
      <SelectionAction
        icon={Shrink}
        label="Halve"
        hint="halve this section onto a new layer — the original design stays intact"
        showLabel={selectionBarLabels}
        disabled={!canHalve}
        onClick={() => scaleSelection(0.5)}
      />
      <SelectionAction
        icon={Trash2}
        label="Delete"
        hint={isRowSelection ? 'remove selected row(s) and shrink the chart' : isColumnSelection ? 'remove selected column(s) and shrink the chart' : '⌫'}
        danger
        showLabel={selectionBarLabels}
        onClick={deleteSelection}
      />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={FlipHorizontal2} label="Mirror H" hint="H" showLabel={selectionBarLabels} onClick={() => mirrorSelection('horizontal')} />
      <SelectionAction icon={FlipVertical2} label="Mirror V" hint="V" showLabel={selectionBarLabels} onClick={() => mirrorSelection('vertical')} />
      {showRotate && (
        <>
          <SelectionAction icon={RotateCcw} label="Rotate L" showLabel={selectionBarLabels} onClick={() => rotateSelection('ccw')} />
          <SelectionAction icon={RotateCw} label="Rotate R" showLabel={selectionBarLabels} onClick={() => rotateSelection('cw')} />
        </>
      )}
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={PaintBucket} label="Fill" hint={`with ${currentColor.name} · F`} showLabel={selectionBarLabels} onClick={fillSelection} />
      <SelectionAction icon={Frame} label="Border" hint={`1-cell outline in ${currentColor.name}`} showLabel={selectionBarLabels} onClick={addBorder} />
      <SelectionAction icon={Crop} label="Crop" hint="crop the chart to this section" showLabel={selectionBarLabels} onClick={cropToSelection} />
      <SelectionAction icon={ScanSearch} label="Matches" hint="select every copy of this pattern in the chart" showLabel={selectionBarLabels} onClick={patternSelectMatches} />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={Contrast} label="Invert" hint="⌘⇧I · flip selected & unselected" showLabel={selectionBarLabels} onClick={invertSelection} />
      <SelectionAction icon={Maximize2} label="Grow" hint="expand selection by 1 stitch" showLabel={selectionBarLabels} onClick={growSelection} />
      <SelectionAction icon={Minimize2} label="Shrink" hint="shrink selection by 1 stitch" showLabel={selectionBarLabels} onClick={shrinkSelection} />
      <SelectionAction icon={Frame} label="Outline" hint="keep only the 1-stitch boundary of the selection" showLabel={selectionBarLabels} onClick={outlineSelection} />
      <SelectionAction icon={Sparkles} label="Trim empty" hint="keep only colored stitches" showLabel={selectionBarLabels} onClick={trimEmptyFromSelection} />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={X} label="Deselect" hint="Esc" showLabel={selectionBarLabels} onClick={clearSelection} />
      {(showAddRow || showAddColumn) && (
        <>
          <ToolbarSep vertical={selectionBarVertical} />
          {showAddRow && (
            <SelectionAction
              icon={BetweenHorizontalStart}
              label="Add row"
              hint="insert a blank row above the selection"
              showLabel={selectionBarLabels}
              onClick={() => addRowOrColumn('row')}
            />
          )}
          {showAddColumn && (
            <>
              <SelectionAction
                icon={BetweenVerticalStart}
                label="Add col left"
                hint="insert blank column(s) left of the selection"
                showLabel={selectionBarLabels}
                onClick={() => addRowOrColumn('col', 'before')}
              />
              <SelectionAction
                icon={BetweenVerticalEnd}
                label="Add col right"
                hint="insert blank column(s) right of the selection"
                showLabel={selectionBarLabels}
                onClick={() => addRowOrColumn('col', 'after')}
              />
            </>
          )}
        </>
      )}
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction
        icon={selectionBarVertical ? Rows3 : Columns3}
        label={selectionBarVertical ? 'Horizontal layout' : 'Vertical layout'}
        hint="switch toolbar orientation"
        showLabel={selectionBarLabels}
        onClick={toggleSelectionBarLayout}
      />
    </div>
  ) : cellsSel ? (
    <div className={selectionBarCardCls} role="toolbar" aria-label="Selection actions" aria-orientation={selectionBarVertical ? 'vertical' : 'horizontal'}>
      {selectionSummary && !selectionBarVertical && (
        <span className="shrink-0 px-1.5 text-[11px] font-semibold text-ink-soft whitespace-nowrap tabular-nums">{selectionSummary}</span>
      )}
      <SelectionAction icon={Copy} label="Copy" hint="⌘C" showLabel={selectionBarLabels} onClick={() => copySelection()} />
      <SelectionAction icon={Scissors} label="Cut" hint="⌘X" showLabel={selectionBarLabels} onClick={cutSelection} />
      <SelectionAction icon={ClipboardPaste} label="Paste" hint="⌘V · paste onto the active layer" showLabel={selectionBarLabels} disabled={!clipboard} onClick={() => enterPasteMode()} />
      <SelectionAction icon={ClipboardPlus} label="Paste new" hint="paste onto a new layer" showLabel={selectionBarLabels} disabled={!clipboard} onClick={() => enterPasteMode(true)} />
      <SelectionAction icon={CopyPlus} label="Duplicate" hint="⌘D" showLabel={selectionBarLabels} onClick={() => duplicateSelection()} />
      <ToolbarSep vertical={selectionBarVertical} />
      {(cellsSel.mode === 'color' || cellsSel.mode === 'similar') && (
        <SelectionAction
          icon={Wand2}
          label={cellsSel.mode === 'similar' ? 'Exact only' : 'Add similar'}
          hint="also select palette colors close to this one"
          active={cellsSel.mode === 'similar'}
          showLabel={selectionBarLabels}
          onClick={toggleSimilarCells}
        />
      )}
      {cellsSel.mode !== 'pattern' && (
        <>
          <SelectionAction icon={FlipHorizontal2} label="Mirror H" hint="H" showLabel={selectionBarLabels} onClick={() => mirrorSelection('horizontal')} />
          <SelectionAction icon={FlipVertical2} label="Mirror V" hint="V" showLabel={selectionBarLabels} onClick={() => mirrorSelection('vertical')} />
          <SelectionAction icon={RotateCcw} label="Rotate L" showLabel={selectionBarLabels} onClick={() => transformCellsSelection('rotate-ccw')} />
          <SelectionAction icon={RotateCw} label="Rotate R" showLabel={selectionBarLabels} onClick={() => transformCellsSelection('rotate-cw')} />
          <ToolbarSep vertical={selectionBarVertical} />
        </>
      )}
      <SelectionAction icon={PaintBucket} label="Fill" hint={`with ${currentColor.name} · F`} showLabel={selectionBarLabels} onClick={fillCellsSelection} />
      <SelectionAction icon={Layers} label="Move to layer" hint="move selected stitches to a new layer" showLabel={selectionBarLabels} onClick={moveSelectionToNewLayer} />
      <SelectionAction icon={SquareStack} label="Copy to layer" hint="copy selected stitches to a new layer" showLabel={selectionBarLabels} onClick={copySelectionToNewLayer} />
      <SelectionAction icon={Crop} label="Crop" hint="crop the chart to these cells" showLabel={selectionBarLabels} onClick={cropCellsSelection} />
      <SelectionAction icon={Trash2} label="Delete" hint="⌫" danger showLabel={selectionBarLabels} onClick={deleteCellsSelection} />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={Contrast} label="Invert" hint="⌘⇧I · flip selected & unselected" showLabel={selectionBarLabels} onClick={invertSelection} />
      <SelectionAction icon={Maximize2} label="Grow" hint="expand selection by 1 stitch" showLabel={selectionBarLabels} onClick={growSelection} />
      <SelectionAction icon={Minimize2} label="Shrink" hint="shrink selection by 1 stitch" showLabel={selectionBarLabels} onClick={shrinkSelection} />
      <SelectionAction icon={Frame} label="Outline" hint="keep only the 1-stitch boundary of the selection" showLabel={selectionBarLabels} onClick={outlineSelection} />
      <SelectionAction icon={Square} label="Fill holes" hint="include enclosed gaps inside this selection" showLabel={selectionBarLabels} onClick={fillHolesInSelection} />
      <SelectionAction icon={Sparkles} label="Trim empty" hint="keep only colored stitches" showLabel={selectionBarLabels} onClick={trimEmptyFromSelection} />
      <SelectionAction icon={BoxSelect} label="To box" hint="expand to rectangular bounding box" showLabel={selectionBarLabels} onClick={selectionToBox} />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction icon={X} label="Deselect" hint="Esc" showLabel={selectionBarLabels} onClick={clearSelection} />
      <ToolbarSep vertical={selectionBarVertical} />
      <SelectionAction
        icon={selectionBarVertical ? Rows3 : Columns3}
        label={selectionBarVertical ? 'Horizontal layout' : 'Vertical layout'}
        hint="switch toolbar orientation"
        showLabel={selectionBarLabels}
        onClick={toggleSelectionBarLayout}
      />
    </div>
  ) : null;

  const contextMenuTitle = contextMenu
    ? rectSel || cellsSel
      ? 'Selection'
      : contextMenu.cell
        ? `Row ${gridRowLabel(contextMenu.cell.row, doc.height)} · Col ${gridColLabel(contextMenu.cell.col, doc.width)}`
        : 'Canvas'
    : undefined;
  const contextMenuSubtitle = contextMenu && (rectSel || cellsSel) ? selectionSummary : undefined;

  const contextMenuEntries: ContextMenuEntry[] = (() => {
    if (!contextMenu) return [];
    const cell = contextMenu.cell;
    if (rectSel) {
      const items: ContextMenuEntry[] = [
        { kind: 'label', id: 'lbl-layer', text: 'Layers' },
        { kind: 'item', id: 'move-layer', label: 'Move to new layer', icon: Layers, accent: 'teal', onSelect: moveSelectionToNewLayer },
        { kind: 'item', id: 'copy-layer', label: 'Copy to new layer', icon: SquareStack, accent: 'teal', onSelect: copySelectionToNewLayer },
        { kind: 'separator', id: 'sep-edit' },
        { kind: 'item', id: 'copy', label: 'Copy', icon: Copy, shortcut: '⌘C', onSelect: () => copySelection() },
        { kind: 'item', id: 'cut', label: 'Cut', icon: Scissors, shortcut: '⌘X', onSelect: cutSelection },
        { kind: 'item', id: 'dup', label: 'Duplicate', icon: CopyPlus, shortcut: '⌘D', onSelect: () => duplicateSelection() },
        { kind: 'item', id: 'paste', label: 'Paste', icon: ClipboardPaste, shortcut: '⌘V', disabled: !clipboard, onSelect: () => enterPasteMode() },
        { kind: 'item', id: 'paste-new', label: 'Paste to new layer', icon: ClipboardPlus, disabled: !clipboard, onSelect: () => enterPasteMode(true) },
        { kind: 'separator', id: 'sep-transform' },
        { kind: 'item', id: 'flip-h', label: 'Mirror horizontally', icon: FlipHorizontal2, shortcut: 'H', onSelect: () => mirrorSelection('horizontal') },
        { kind: 'item', id: 'flip-v', label: 'Mirror vertically', icon: FlipVertical2, shortcut: 'V', onSelect: () => mirrorSelection('vertical') },
      ];
      if (showRotate) {
        items.push(
          { kind: 'item', id: 'rot-l', label: 'Rotate left', icon: RotateCcw, onSelect: () => rotateSelection('ccw') },
          { kind: 'item', id: 'rot-r', label: 'Rotate right', icon: RotateCw, onSelect: () => rotateSelection('cw') },
        );
      }
      items.push(
        { kind: 'separator', id: 'sep-region' },
        { kind: 'item', id: 'fill', label: `Fill with ${currentColor.name}`, icon: PaintBucket, shortcut: 'F', onSelect: fillSelection },
        { kind: 'item', id: 'border', label: `Outline border (${currentColor.name})`, icon: Frame, onSelect: addBorder },
        { kind: 'item', id: 'repeat', label: 'Repeat & tile…', icon: LayoutGrid, onSelect: () => setRepeatOpen(true) },
        { kind: 'item', id: 'double', label: 'Double to new layer (2× stitches)', icon: Expand, disabled: !canDouble, onSelect: () => scaleSelection(2) },
        { kind: 'item', id: 'halve', label: 'Halve to new layer', icon: Shrink, disabled: !canHalve, onSelect: () => scaleSelection(0.5) },
        { kind: 'item', id: 'matches', label: 'Select matching patterns', icon: ScanSearch, onSelect: patternSelectMatches },
        { kind: 'item', id: 'crop', label: 'Crop chart to selection', icon: Crop, onSelect: cropToSelection },
        { kind: 'separator', id: 'sep-refine' },
        { kind: 'item', id: 'invert', label: 'Invert selection', icon: Contrast, shortcut: '⌘⇧I', onSelect: invertSelection },
        { kind: 'item', id: 'grow', label: 'Grow selection (+1 stitch)', icon: Maximize2, onSelect: growSelection },
        { kind: 'item', id: 'shrink', label: 'Shrink selection (−1 stitch)', icon: Minimize2, onSelect: shrinkSelection },
        { kind: 'item', id: 'outline-sel', label: 'Keep selection outline', icon: Frame, onSelect: outlineSelection },
        { kind: 'item', id: 'trim-empty', label: 'Trim empty cells', icon: Sparkles, onSelect: trimEmptyFromSelection },
        { kind: 'item', id: 'empty-only', label: 'Keep empty cells only', icon: Eraser, onSelect: selectEmptyInSelection },
        { kind: 'separator', id: 'sep-end' },
        { kind: 'item', id: 'delete', label: isRowSelection ? 'Delete row(s)' : isColumnSelection ? 'Delete column(s)' : 'Delete selection', icon: Trash2, shortcut: '⌫', danger: true, onSelect: deleteSelection },
        { kind: 'item', id: 'deselect', label: 'Deselect', icon: X, shortcut: 'Esc', onSelect: clearSelection },
      );
      return items;
    }
    if (cellsSel) {
      const items: ContextMenuEntry[] = [
        { kind: 'label', id: 'lbl-layer', text: 'Layers' },
        { kind: 'item', id: 'move-layer', label: 'Move to new layer', icon: Layers, accent: 'teal', onSelect: moveSelectionToNewLayer },
        { kind: 'item', id: 'copy-layer', label: 'Copy to new layer', icon: SquareStack, accent: 'teal', onSelect: copySelectionToNewLayer },
        { kind: 'separator', id: 'sep-edit' },
        { kind: 'item', id: 'copy', label: 'Copy', icon: Copy, shortcut: '⌘C', onSelect: () => copySelection() },
        { kind: 'item', id: 'cut', label: 'Cut', icon: Scissors, shortcut: '⌘X', onSelect: cutSelection },
        { kind: 'item', id: 'dup', label: 'Duplicate', icon: CopyPlus, shortcut: '⌘D', onSelect: () => duplicateSelection() },
        { kind: 'item', id: 'paste', label: 'Paste', icon: ClipboardPaste, shortcut: '⌘V', disabled: !clipboard, onSelect: () => enterPasteMode() },
        { kind: 'item', id: 'paste-new', label: 'Paste to new layer', icon: ClipboardPlus, disabled: !clipboard, onSelect: () => enterPasteMode(true) },
      ];
      if (cellsSel.mode === 'color' || cellsSel.mode === 'similar') {
        items.push({
          kind: 'item',
          id: 'similar',
          label: cellsSel.mode === 'similar' ? 'Exact color only' : 'Add similar colors',
          icon: Wand2,
          onSelect: toggleSimilarCells,
        });
      }
      if (cellsSel.mode !== 'pattern') {
        items.push(
          { kind: 'separator', id: 'sep-transform' },
          { kind: 'item', id: 'flip-h', label: 'Mirror horizontally', icon: FlipHorizontal2, shortcut: 'H', onSelect: () => mirrorSelection('horizontal') },
          { kind: 'item', id: 'flip-v', label: 'Mirror vertically', icon: FlipVertical2, shortcut: 'V', onSelect: () => mirrorSelection('vertical') },
          { kind: 'item', id: 'rot-l', label: 'Rotate left', icon: RotateCcw, onSelect: () => transformCellsSelection('rotate-ccw') },
          { kind: 'item', id: 'rot-r', label: 'Rotate right', icon: RotateCw, onSelect: () => transformCellsSelection('rotate-cw') },
        );
      }
      items.push(
        { kind: 'separator', id: 'sep-region' },
        { kind: 'item', id: 'fill', label: `Fill with ${currentColor.name}`, icon: PaintBucket, shortcut: 'F', onSelect: fillCellsSelection },
        { kind: 'item', id: 'crop', label: 'Crop chart to cells', icon: Crop, onSelect: cropCellsSelection },
        { kind: 'separator', id: 'sep-refine' },
        { kind: 'item', id: 'invert', label: 'Invert selection', icon: Contrast, shortcut: '⌘⇧I', onSelect: invertSelection },
        { kind: 'item', id: 'grow', label: 'Grow selection (+1 stitch)', icon: Maximize2, onSelect: growSelection },
        { kind: 'item', id: 'shrink', label: 'Shrink selection (−1 stitch)', icon: Minimize2, onSelect: shrinkSelection },
        { kind: 'item', id: 'outline-sel', label: 'Keep selection outline', icon: Frame, onSelect: outlineSelection },
        { kind: 'item', id: 'fill-holes', label: 'Fill enclosed holes', icon: Square, onSelect: fillHolesInSelection },
        { kind: 'item', id: 'trim-empty', label: 'Trim empty cells', icon: Sparkles, onSelect: trimEmptyFromSelection },
        { kind: 'item', id: 'empty-only', label: 'Keep empty cells only', icon: Eraser, onSelect: selectEmptyInSelection },
        { kind: 'item', id: 'to-box', label: 'Convert to bounding box', icon: BoxSelect, onSelect: selectionToBox },
        { kind: 'separator', id: 'sep-end' },
        { kind: 'item', id: 'delete', label: 'Delete selected cells', icon: Trash2, shortcut: '⌫', danger: true, onSelect: deleteCellsSelection },
        { kind: 'item', id: 'deselect', label: 'Deselect', icon: X, shortcut: 'Esc', onSelect: clearSelection },
      );
      return items;
    }

    const clickedIdx = cell ? (doc.cells[cell.row - 1]?.[cell.col - 1] ?? -1) : -1;
    const clickedColor = clickedIdx >= 0 ? doc.palette[clickedIdx] : undefined;
    const items: ContextMenuEntry[] = [];
    if (cell) {
      if (clickedColor) {
        items.push(
          { kind: 'item', id: 'pick', label: `Pick ${clickedColor.name}`, icon: Pipette, onSelect: () => handlePickColor(clickedIdx) },
          { kind: 'item', id: 'select-color', label: `Select all ${clickedColor.name}`, icon: Wand2, onSelect: () => handleColorWand(cell.row, cell.col) },
        );
      }
      items.push({
        kind: 'item',
        id: 'fill-area',
        label: `Fill area with ${currentColor.name}`,
        icon: PaintBucket,
        disabled: clickedColor?.id === currentColor.id,
        onSelect: () => applyFillAt(cell.row, cell.col, currentColor.id),
      });
      items.push({ kind: 'separator', id: 'sep-clip' });
    }
    items.push(
      { kind: 'item', id: 'paste', label: 'Paste', icon: ClipboardPaste, shortcut: '⌘V', disabled: !clipboard, onSelect: () => enterPasteMode() },
      { kind: 'item', id: 'paste-new', label: 'Paste to new layer', icon: ClipboardPlus, disabled: !clipboard, onSelect: () => enterPasteMode(true) },
    );
    if (cell) {
      items.push(
        { kind: 'separator', id: 'sep-grid' },
        {
          kind: 'item',
          id: 'ins-row',
          label: 'Insert blank row above',
          icon: BetweenHorizontalStart,
          disabled: doc.height >= 200,
          onSelect: () => applyOpsAndSave(insertLineOps('row', doc.width, doc.height, cell.row, 1), 'Add row'),
        },
        {
          kind: 'item',
          id: 'ins-col',
          label: 'Insert blank column left',
          icon: BetweenVerticalStart,
          disabled: doc.width >= 200,
          onSelect: () => applyOpsAndSave(insertLineOps('col', doc.width, doc.height, cell.col, 1), 'Add column'),
        },
      );
    }
    items.push(
      { kind: 'separator', id: 'sep-layer' },
      {
        kind: 'item',
        id: 'add-layer',
        label: 'Add blank layer',
        icon: Plus,
        accent: 'teal',
        onSelect: () => applyOpsAndSave([{ type: 'layerAdd', name: `Layer ${resolvedLayers.layers.length + 1}` }], 'Add layer'),
      },
      { kind: 'item', id: 'fit', label: 'Fit chart to screen', icon: Maximize2, shortcut: '0', onSelect: fitToScreen },
    );
    return items;
  })();

  const verticalRailDock = toolDock === 'left' || toolDock === 'right';
  const railExpanded = showToolLabels;

  const renderToolRail = (horizontal: boolean) => {
    const labelBtn = railExpanded
      ? horizontal
        ? 'h-10 w-auto shrink-0 justify-start gap-2 px-2.5 text-[12px] font-semibold'
        : 'h-9 w-full justify-between gap-2 px-2.5 text-[12px] font-semibold'
      : 'h-11 w-11';
    const divider = horizontal ? 'mx-0.5 h-7 w-px shrink-0 bg-line' : cn('my-0.5 h-px shrink-0 bg-line', railExpanded ? 'w-full' : 'w-7');
    const renderToolButton = (t: (typeof TOOLS)[number]) => {
      const isSelected = !touchPanMode && tool === t.id;
      const shortLabel = t.id === 'select' ? 'Select' : t.id === 'wand' ? 'Wand' : t.label;
      return (
        <button
          key={t.id}
          type="button"
          onClick={() => selectTool(t.id)}
          data-tip={`${t.label} · ${t.key}`}
          data-alt-tip={t.altTip}
          aria-label={t.label}
          aria-pressed={isSelected}
          className={cn('tool-btn relative shrink-0 touch-manipulation active:scale-95', labelBtn, isSelected && 'tool-btn-active')}
        >
          <span className="flex min-w-0 items-center gap-2">
            <t.icon className="h-[17px] w-[17px] shrink-0" strokeWidth={isSelected ? 2.35 : 2.1} />
            {railExpanded && <span className="truncate">{shortLabel}</span>}
          </span>
          {railExpanded && (
            <kbd className={cn('shrink-0 font-mono text-[10px] font-semibold', isSelected ? 'text-cream/70' : 'text-ink-soft/70')}>{t.key}</kbd>
          )}
          {altHeld && !railExpanded && (
            <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-md border border-ink/20 bg-cream px-0.5 font-mono text-[9px] font-bold text-ink shadow-xs">
              {t.key}
            </span>
          )}
        </button>
      );
    };

    return (
      <div
        className={cn(
          'thin-scroll shrink-0 gap-0.5 bg-cream',
          horizontal
            ? cn('flex flex-row items-center overflow-x-auto overflow-y-hidden border-line px-2 py-1.5', toolDock === 'top' ? 'border-b' : 'border-t')
            : cn(
                'flex flex-col overflow-x-hidden overflow-y-auto py-2',
                toolDock === 'right' ? 'border-l border-line' : 'border-r border-line',
                railExpanded ? 'w-[156px] items-stretch px-2' : 'w-[60px] items-center px-0 lg:w-[56px]',
              ),
        )}
        role="toolbar"
        aria-label="Drawing tools"
        aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      >
        {/* Active color preview chip */}
        <button
          type="button"
          onClick={() => selectTool('draw')}
          data-tip={`Active color: ${currentColor.name} · Draw (B)`}
          data-alt-tip={`${ALT_KEY_LABEL}-click on canvas: Pick color (I)`}
          aria-label={`Active color ${currentColor.name}`}
          className={cn(
            'shrink-0 touch-manipulation cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
            railExpanded
              ? cn('flex items-center gap-2 rounded-xl border border-line bg-white px-2 text-left text-[11px] font-semibold text-ink hover:border-teal/40', horizontal ? 'h-10 w-auto' : 'mb-0.5 h-8')
              : cn('flex items-center justify-center rounded-xl border border-ink/25 shadow-xs active:scale-95 hover:scale-105', horizontal ? 'h-11 w-11' : 'mb-0.5 h-10 w-10'),
          )}
          style={railExpanded ? undefined : { backgroundColor: currentColor.hex }}
        >
          {railExpanded ? (
            <>
              <span
                className="h-4 w-4 shrink-0 rounded-md border border-ink/20"
                style={{ backgroundColor: currentColor.hex }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate">{currentColor.name}</span>
            </>
          ) : null}
        </button>
        <span className={divider} aria-hidden="true" />

            {TOOLS.filter((t) => t.id !== 'select' && t.id !== 'wand').map(renderToolButton)}
            <span className={divider} aria-hidden="true" />
            {TOOLS.filter((t) => t.id === 'select' || t.id === 'wand').map(renderToolButton)}

            {/* Pan mode */}
            <button
              type="button"
              onClick={() => {
                setTouchPanMode((v) => !v);
                setToolFlash((v) => v + 1);
              }}
              data-tip={touchPanMode ? 'Exit Pan mode' : 'Pan · Space + drag'}
              aria-label={touchPanMode ? 'Exit pan mode' : 'Pan canvas'}
              aria-pressed={touchPanMode}
              className={cn(
                'tool-btn shrink-0 touch-manipulation active:scale-95',
                labelBtn,
                touchPanMode && 'border-teal bg-teal text-white shadow-[0_2px_0_#14504b] hover:bg-teal-dark hover:text-white',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Hand className="h-[17px] w-[17px] shrink-0" strokeWidth={touchPanMode ? 2.35 : 2.1} />
                {railExpanded && <span className="truncate">{touchPanMode ? 'Exit pan' : 'Pan'}</span>}
              </span>
            </button>

            {/* Finger drawing / palm guard toggle */}
            <button
              type="button"
              onClick={toggleFingerDraw}
              data-tip={
                fingerDraw
                  ? 'Finger drawing on · tap to require pen/stylus'
                  : 'Finger drawing off · palm guard on'
              }
              aria-label="Allow finger drawing"
              aria-pressed={fingerDraw}
              className={cn(
                'tool-btn shrink-0 touch-manipulation active:scale-95',
                labelBtn,
                fingerDraw && 'border-teal bg-teal-soft text-teal-dark hover:bg-teal-soft hover:text-teal-dark',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Pencil className="h-[17px] w-[17px] shrink-0" strokeWidth={fingerDraw ? 2.35 : 2.1} />
                {railExpanded && <span className="truncate">Finger {fingerDraw ? 'on' : 'off'}</span>}
              </span>
            </button>

            <span className={divider} aria-hidden="true" />

            {/* Mirror symmetry toggles */}
            {(
              [
                ['horizontal', FlipHorizontal2, 'Mirror L↔R', 'M'],
                ['vertical', FlipVertical2, 'Mirror T↕B', '⇧M'],
              ] as const
            ).map(([axis, Icon, label, key]) => {
              const active = symmetry[axis];
              return (
                <button
                  key={axis}
                  type="button"
                  onClick={() => setSymmetry((s) => ({ ...s, [axis]: !s[axis] }))}
                  data-tip={`${label} · ${active ? 'On' : 'Off'} (${key})`}
                  aria-label={`Mirror draw ${axis === 'horizontal' ? 'left and right' : 'top and bottom'}`}
                  aria-pressed={active}
                  className={cn(
                    'tool-btn shrink-0 touch-manipulation active:scale-95',
                    labelBtn,
                    active && 'bg-teal-soft text-teal-dark hover:bg-teal-soft hover:text-teal-dark',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon className="h-[16px] w-[16px] shrink-0" strokeWidth={2.1} />
                    {railExpanded && <span className="truncate">{label}</span>}
                  </span>
                  {railExpanded && <kbd className="shrink-0 font-mono text-[10px] opacity-65">{key}</kbd>}
                </button>
              );
            })}
      </div>
    );
  };

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden bg-paper text-ink"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
    >
      {/* Header */}
      <header className="flex shrink-0 flex-col border-b border-line bg-cream">
        <div className="flex h-14 items-center gap-2 px-2.5 sm:gap-2.5 sm:px-3">
          {/* Left: Distinctive Back pill, brand mark, title & large Undo/Redo right after name */}
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
            {returnTo ? (
              <button
                type="button"
                onClick={openOrReturnGarment}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-teal px-3 text-[12.5px] font-bold text-white shadow-[0_2px_0_#16554e] transition hover:bg-teal-dark active:translate-y-[1px] whitespace-nowrap cursor-pointer"
                title="Return to Garment Studio (⌘⇧G)"
                aria-label="Return to Garment Studio"
              >
                <ChevronLeft className="h-[18px] w-[18px] -ml-1 shrink-0" strokeWidth={2.6} />
                <span className="hidden sm:inline">Garment</span>
              </button>
            ) : (
              <Link
                to="/"
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-ink px-3 text-[12.5px] font-bold text-cream shadow-[0_2px_0_#0b1416] transition hover:bg-ink/90 active:translate-y-[1px] whitespace-nowrap"
                aria-label="Back to all charts"
                title="Back to all charts"
              >
                <ChevronLeft className="h-[18px] w-[18px] -ml-1 shrink-0" strokeWidth={2.6} />
                <span className="hidden sm:inline">Charts</span>
              </Link>
            )}
            <BrandMark className="hidden h-7 w-7 shrink-0 sm:block" />
            <div className="flex min-w-0 max-w-[290px] flex-col justify-center">
              <input
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                onBlur={() => void saveTitle()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  if (e.key === 'Escape') {
                    setTitleInput(doc.title);
                    e.currentTarget.blur();
                  }
                }}
                className="w-full max-w-[200px] truncate rounded-md bg-transparent px-1.5 py-0 font-display text-[15px] leading-tight font-semibold outline-none transition hover:bg-ink/5 focus:bg-white focus:ring-2 focus:ring-teal/25 sm:max-w-[260px] sm:text-[16.5px]"
                aria-label="Chart title"
                maxLength={90}
              />
              <div className="flex min-w-0 items-center gap-1.5 px-1.5 text-[11px] leading-tight font-medium text-ink-soft">
                <span className="shrink-0 whitespace-nowrap">{meta.short}</span>
                <span aria-hidden="true" className="opacity-45">·</span>
                <span className="shrink-0 whitespace-nowrap tabular-nums">
                  {doc.width}×{doc.height}
                </span>
                <span aria-hidden="true" className="hidden opacity-45 md:inline">·</span>
                <span
                  className="hidden max-w-[120px] truncate md:inline"
                  title={`Active layer: ${activeLayer.name}`}
                >
                  {activeLayer.name}
                  {activeLayer.locked ? ' (locked)' : ''}
                  {!activeLayer.visible ? ' (hidden)' : ''}
                </span>
                {finishedSize && (
                  <>
                    <span aria-hidden="true" className="hidden opacity-45 xl:inline">·</span>
                    <span
                      className="hidden shrink-0 whitespace-nowrap tabular-nums text-teal-dark xl:inline"
                      title="Finished size calculated from your swatch gauge"
                    >
                      {formatFinishedSize(finishedSize)}
                    </span>
                  </>
                )}
                {presence.filter((p) => p.id !== clientIdRef.current).length > 0 && (
                  <>
                    <span aria-hidden="true" className="hidden opacity-45 sm:inline">·</span>
                    <span
                      className="hidden shrink-0 items-center gap-1 whitespace-nowrap text-teal-dark sm:inline-flex"
                      title={`Also editing: ${presence.filter((p) => p.id !== clientIdRef.current).map((p) => p.name).join(', ')}`}
                    >
                      <span className="inline-block h-1.5 w-1.5 rounded-full bg-teal" />
                      {presence.filter((p) => p.id !== clientIdRef.current).length} here
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="hidden opacity-45 sm:inline">·</span>
                <span className="hidden shrink-0 items-center gap-1 whitespace-nowrap sm:inline-flex">
                  {saving ? (
                    <>
                      <Loader2 className="h-3 w-3 animate-spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3 w-3 text-teal" /> Saved
                    </>
                  )}
                </span>
              </div>
            </div>
            {/* History cluster right after chart title with larger icons */}
            <div className="ml-1 inline-flex shrink-0 items-center gap-0.5 rounded-xl border border-line-strong bg-white p-0.5" role="group" aria-label="History">
              <button
                type="button"
                onClick={handleUndo}
                disabled={!canUndo}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink transition hover:bg-paper disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer qtip"
                data-tip={undoTip}
                aria-label={nextUndoLabel ? `Undo ${nextUndoLabel}` : 'Undo'}
              >
                <Undo2 className="h-[18px] w-[18px]" strokeWidth={2.25} />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!canRedo}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink transition hover:bg-paper disabled:cursor-not-allowed disabled:opacity-30 cursor-pointer qtip"
                data-tip={redoTip}
                aria-label={nextRedoLabel ? `Redo ${nextRedoLabel}` : 'Redo'}
              >
                <Redo2 className="h-[18px] w-[18px]" strokeWidth={2.25} />
              </button>
            </div>
          </div>

          {/* Right: primary controls + sidebar toggles */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {/* Quick transition to Garment Studio */}
            <button
              type="button"
              onClick={openOrReturnGarment}
              className="hidden h-9 shrink-0 touch-manipulation items-center gap-1.5 rounded-xl border border-line-strong bg-cream px-2.5 text-[12px] font-semibold text-ink transition active:scale-95 hover:border-teal/50 hover:bg-white sm:inline-flex cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40 whitespace-nowrap"
              title={returnTo ? 'Return to Garment Studio (⌘⇧G)' : 'Open in Garment Studio (⌘⇧G)'}
              aria-label={returnTo ? 'Return to Garment Studio' : 'Open in Garment Studio'}
            >
              <Shirt className="h-3.5 w-3.5 text-teal" />
              <span className="hidden lg:inline">{returnTo ? 'Garment' : 'Garment Studio'}</span>
            </button>

            {/* Arrange menu — whole-chart transforms */}
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => {
                  setArrangeOpen((v) => !v);
                  setExportOpen(false);
                  setViewOpen(false);
                  setMoreOpen(false);
                  setStudioMoreOpen(false);
                }}
                className={cn(
                  'inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border border-line-strong bg-cream px-2.5 text-[12px] font-semibold whitespace-nowrap transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
                  arrangeOpen ? 'border-ink bg-ink text-cream' : 'text-ink hover:border-ink/35 hover:bg-white',
                )}
                aria-haspopup="menu"
                aria-expanded={arrangeOpen}
                aria-label="Arrange whole chart"
                title="Arrange — mirror, rotate, resize, or import"
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                <span className="hidden md:inline">Arrange</span>
                <ChevronDown className={cn('hidden h-3.5 w-3.5 opacity-70 transition-transform duration-200 md:inline', arrangeOpen && 'rotate-180')} />
              </button>
              <SpringPopover
                open={arrangeOpen}
                onClose={() => setArrangeOpen(false)}
                placement="down"
                role="menu"
                aria-label="Arrange whole chart"
                className="fixed inset-x-2 top-16 mt-0 max-h-[calc(100dvh-80px)] overflow-y-auto rounded-2xl border border-line bg-cream p-1.5 shadow-pop sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:max-h-none sm:w-64"
              >
                    <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft">Whole chart</div>
                    <ArrangeItem
                      icon={FlipHorizontal2}
                      label="Mirror horizontally"
                      onClick={() => {
                        setArrangeOpen(false);
                        applyOpsAndSave([{ type: 'flip', axis: 'horizontal' }], 'Mirror horizontal');
                      }}
                    />
                    <ArrangeItem
                      icon={FlipVertical2}
                      label="Mirror vertically"
                      onClick={() => {
                        setArrangeOpen(false);
                        applyOpsAndSave([{ type: 'flip', axis: 'vertical' }], 'Mirror vertical');
                      }}
                    />
                    <ArrangeItem
                      icon={RotateCcw}
                      label="Rotate left"
                      onClick={() => {
                        setArrangeOpen(false);
                        setSelection(null);
                        applyOpsAndSave([{ type: 'rotateRegion', row1: 1, col1: 1, row2: doc.height, col2: doc.width, direction: 'ccw', allLayers: true }], 'Rotate left');
                      }}
                    />
                    <ArrangeItem
                      icon={RotateCw}
                      label="Rotate right"
                      onClick={() => {
                        setArrangeOpen(false);
                        setSelection(null);
                        applyOpsAndSave([{ type: 'rotateRegion', row1: 1, col1: 1, row2: doc.height, col2: doc.width, direction: 'cw', allLayers: true }], 'Rotate right');
                      }}
                    />
                    <ArrangeItem
                      icon={Move}
                      label="Move whole chart…"
                      onClick={() => {
                        setArrangeOpen(false);
                        setShiftOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={ScanSearch}
                      label="Find repeating pattern…"
                      onClick={() => {
                        setArrangeOpen(false);
                        openRepeatDetector();
                      }}
                    />
                    <div className="my-1 h-px bg-line" />
                    <ArrangeItem
                      icon={Scaling}
                      label="Rows, columns & canvas size…"
                      onClick={() => {
                        setArrangeOpen(false);
                        setResizeOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={ImageIcon}
                      label="Import from image…"
                      onClick={() => {
                        setArrangeOpen(false);
                        setImportError(null);
                        setImportPending(false);
                        setImportOpen(true);
                      }}
                    />
                    <div className="px-3 pt-1.5 pb-1 text-[10.5px] leading-relaxed text-ink-soft">
                      Rotation is anchored top-left and cell moves clip at the canvas edge — use Rows, columns &amp; canvas size… to make room.
                    </div>
                  </SpringPopover>
            </div>

            {/* Desktop secondary tools (progressive disclosure) */}
            <div className="hidden items-center gap-1 sm:flex">
              <button
                type="button"
                onClick={openRepeatDetector}
                className="icon-btn qtip touch-manipulation"
                data-tip="Find repeating pattern on active layer"
                aria-label="Find repeating pattern"
              >
                <ScanSearch className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={toggleToolLabels}
                className={cn('icon-btn qtip touch-manipulation', showToolLabels && 'bg-ink/8 text-ink')}
                data-tip={showToolLabels ? 'Hide tool labels sidebar' : 'Show tool labels sidebar'}
                aria-label="Toggle tool labels sidebar"
                aria-pressed={showToolLabels}
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowPanel((v) => !v)}
                className={cn('icon-btn qtip touch-manipulation', showPanel && 'bg-ink/8 text-ink')}
                data-tip={showPanel ? 'Hide details panel · \\' : 'Show details panel · \\'}
                aria-label="Toggle details panel"
                aria-pressed={showPanel}
              >
                <PanelRight className="h-4 w-4" />
              </button>
            </div>

            {/* Mobile overflow menu exposing hidden studio actions */}
            <div className="relative sm:hidden">
              <button
                type="button"
                onClick={() => {
                  setMoreOpen((v) => !v);
                  setViewOpen(false);
                  setArrangeOpen(false);
                  setExportOpen(false);
                }}
                className={cn('icon-btn', moreOpen && 'bg-ink text-cream hover:bg-ink hover:text-cream')}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                aria-label="More actions"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              <SpringPopover
                open={moreOpen}
                onClose={() => setMoreOpen(false)}
                placement="down"
                role="menu"
                aria-label="More actions"
                className="fixed inset-x-2 top-16 max-h-[calc(100dvh-80px)] overflow-y-auto rounded-2xl border border-line bg-cream p-1.5 shadow-pop"
              >
                    <div className="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft">Studio</div>
                    <ArrangeItem
                      icon={Search}
                      label="Quick actions & switch chart…"
                      onClick={() => {
                        setMoreOpen(false);
                        setCommandOpen(true);
                      }}
                    />
                    <Link
                      to="/make/$chartId"
                      params={{ chartId: doc.id }}
                      onClick={() => setMoreOpen(false)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold text-ink transition hover:bg-paper"
                    >
                      <Hand className="h-4 w-4 shrink-0 text-teal" strokeWidth={2.1} />
                      Make mode (row by row)
                    </Link>
                    <ArrangeItem
                      icon={Plus}
                      label="New chart"
                      onClick={() => {
                        setMoreOpen(false);
                        setNewChartOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={FileText}
                      label="Written instructions"
                      onClick={() => {
                        setMoreOpen(false);
                        setInstructionsOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={ListChecks}
                      label="Pattern check"
                      onClick={() => {
                        setMoreOpen(false);
                        setCheckOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={ScanSearch}
                      label="Find repeating pattern…"
                      onClick={() => {
                        setMoreOpen(false);
                        openRepeatDetector();
                      }}
                    />
                    <ArrangeItem
                      icon={Shirt}
                      label="Knit preview"
                      onClick={() => {
                        setMoreOpen(false);
                        setKnitOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={History}
                      label={`Version history (v${doc.version})`}
                      onClick={() => {
                        setMoreOpen(false);
                        setHistoryOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={PanelRight}
                      label={showPanel ? 'Hide details panel' : 'Show details panel'}
                      onClick={() => {
                        setMoreOpen(false);
                        setShowPanel((v) => !v);
                      }}
                    />
                    <div className="my-1 h-px bg-line" />
                    <div className="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft">Whole chart</div>
                    <ArrangeItem
                      icon={FlipHorizontal2}
                      label="Mirror horizontally"
                      onClick={() => {
                        setMoreOpen(false);
                        applyOpsAndSave([{ type: 'flip', axis: 'horizontal' }], 'Mirror horizontal');
                      }}
                    />
                    <ArrangeItem
                      icon={FlipVertical2}
                      label="Mirror vertically"
                      onClick={() => {
                        setMoreOpen(false);
                        applyOpsAndSave([{ type: 'flip', axis: 'vertical' }], 'Mirror vertical');
                      }}
                    />
                    <ArrangeItem
                      icon={RotateCcw}
                      label="Rotate left"
                      onClick={() => {
                        setMoreOpen(false);
                        setSelection(null);
                        applyOpsAndSave([{ type: 'rotateRegion', row1: 1, col1: 1, row2: doc.height, col2: doc.width, direction: 'ccw', allLayers: true }], 'Rotate left');
                      }}
                    />
                    <ArrangeItem
                      icon={RotateCw}
                      label="Rotate right"
                      onClick={() => {
                        setMoreOpen(false);
                        setSelection(null);
                        applyOpsAndSave([{ type: 'rotateRegion', row1: 1, col1: 1, row2: doc.height, col2: doc.width, direction: 'cw', allLayers: true }], 'Rotate right');
                      }}
                    />
                    <ArrangeItem
                      icon={Move}
                      label="Move whole chart…"
                      onClick={() => {
                        setMoreOpen(false);
                        setShiftOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={Scaling}
                      label="Rows, columns & canvas size…"
                      onClick={() => {
                        setMoreOpen(false);
                        setResizeOpen(true);
                      }}
                    />
                    <ArrangeItem
                      icon={ImageIcon}
                      label="Import from image…"
                      onClick={() => {
                        setMoreOpen(false);
                        setImportError(null);
                        setImportPending(false);
                        setImportOpen(true);
                      }}
                    />
                    <div className="my-1 h-px bg-line" />
                    <ArrangeItem
                      icon={Keyboard}
                      label="Keyboard shortcuts"
                      onClick={() => {
                        setMoreOpen(false);
                        setHelpOpen(true);
                      }}
                    />
                    <div className="my-1 h-px bg-line" />
                    <div className="px-2.5 pt-1 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft">Canvas</div>
                    <ArrangeItem
                      icon={Grid3x3}
                      label={viewOptions.showGrid ? 'Hide grid lines' : 'Show grid lines'}
                      onClick={() => {
                        updateViewOptions({ showGrid: !viewOptions.showGrid });
                        setMoreOpen(false);
                      }}
                    />
                    <ArrangeItem
                      icon={FlipHorizontal2}
                      label={symmetry.horizontal ? 'Mirror draw L↔R: On' : 'Mirror draw L↔R: Off'}
                      onClick={() => {
                        setSymmetry((s) => ({ ...s, horizontal: !s.horizontal }));
                        setMoreOpen(false);
                      }}
                    />
                    <ArrangeItem
                      icon={FlipVertical2}
                      label={symmetry.vertical ? 'Mirror draw T↕B: On' : 'Mirror draw T↕B: Off'}
                      onClick={() => {
                        setSymmetry((s) => ({ ...s, vertical: !s.vertical }));
                        setMoreOpen(false);
                      }}
                    />
                    <div className="grid grid-cols-3 gap-1 px-1.5 pt-1 pb-0.5">
                      <button
                        type="button"
                        onClick={() => zoom(-1)}
                        className="btn btn-outline h-8 px-2 py-0 text-xs"
                        aria-label="Zoom out"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          fitToScreen();
                          setMoreOpen(false);
                        }}
                        className="btn btn-outline h-8 px-2 py-0 text-xs tabular-nums"
                        aria-label="Fit to screen"
                      >
                        {Math.round((cellSize / 28) * 100)}%
                      </button>
                      <button
                        type="button"
                        onClick={() => zoom(1)}
                        className="btn btn-outline h-8 px-2 py-0 text-xs"
                        aria-label="Zoom in"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <div className="my-1 h-px bg-line" />
                    <Link
                      to="/features"
                      onClick={() => setMoreOpen(false)}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-teal-dark transition hover:bg-teal-soft/70"
                    >
                      <BookOpen className="h-4 w-4 shrink-0" /> Feature guide
                    </Link>
              </SpringPopover>
            </div>

            <Link
              to="/make/$chartId"
              params={{ chartId: doc.id }}
              className="btn btn-outline hidden h-9 shrink-0 px-3 py-0 text-[12px] md:inline-flex"
              title="Open make mode — follow the chart row by row"
            >
              <Hand className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Make</span>
            </Link>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  editorRef.current?.flushActiveStroke();
                  setExportOpen((v) => !v);
                  setArrangeOpen(false);
                  setViewOpen(false);
                  setMoreOpen(false);
                }}
                className="btn btn-dark h-9 shrink-0 px-3 py-0 text-[12.5px] shadow-[0_3px_0_#0a1517]"
                aria-haspopup="menu"
                aria-expanded={exportOpen}
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Export</span>
                <ChevronDown className={cn('hidden h-3.5 w-3.5 opacity-70 transition-transform duration-200 sm:inline', exportOpen && 'rotate-180')} />
              </button>
              <SpringPopover
                open={exportOpen}
                onClose={() => setExportOpen(false)}
                placement="down"
                role="menu"
                aria-label="Export chart"
                className="fixed inset-x-2 top-16 mt-0 max-h-[calc(100dvh-80px)] overflow-y-auto rounded-2xl border border-line bg-cream p-1.5 shadow-pop sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:max-h-none sm:w-72"
              >
                <div onClickCapture={handleExportMenuClickCapture}>
                    <button
                      type="button"
                      onClick={() => {
                        editorRef.current?.flushActiveStroke();
                        setExportOpen(false);
                        setExportDialogOpen(true);
                      }}
                      className="flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition hover:bg-paper cursor-pointer"
                    >
                      <SlidersHorizontal className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                      <span>
                        <span className="block text-[13px] font-semibold">Customize &amp; split export…</span>
                        <span className="block text-[11px] text-ink-soft">Border darkness, grid, options &amp; print pages</span>
                      </span>
                    </button>
                    <div className="my-1 h-px bg-line" />
                    <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft">Chart files</div>
                    <a
                      href={renderUrl(doc.id, { download: true, cellSize: 32, title: true })}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-coral" />
                      <span>
                        <span className="block text-[13px] font-semibold">Chart image · PNG</span>
                        <span className="block text-[11px] text-ink-soft">Numbered grid + color legend</span>
                      </span>
                    </a>
                    <a
                      href={renderUrl(doc.id, { download: true, cellSize: 48, title: true, format: 'png' })}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                      <span>
                        <span className="block text-[13px] font-semibold">Print-ready chart · high-res PNG</span>
                        <span className="block text-[11px] text-ink-soft">Large cells for printing or sharing</span>
                      </span>
                    </a>
                    <a
                      href={renderUrl(doc.id, { download: true, format: 'svg', cellSize: 28, title: true })}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <Braces className="mt-0.5 h-4 w-4 shrink-0 text-lilac" />
                      <span>
                        <span className="block text-[13px] font-semibold">Vector chart · SVG</span>
                        <span className="block text-[11px] text-ink-soft">Scales to any size</span>
                      </span>
                    </a>
                    <a
                      href={renderUrl(doc.id, { download: true, format: 'pdf', cellSize: 32, title: true })}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                      <span>
                        <span className="block text-[13px] font-semibold">Printable pattern sheet · PDF</span>
                        <span className="block text-[11px] text-ink-soft">Vector chart + legend, ready for A4 / Letter</span>
                      </span>
                    </a>
                    <a
                      href={renderUrl(doc.id, { download: true, format: 'xlsx', symbols: true })}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                      <span>
                        <span className="block text-[13px] font-semibold">Colored spreadsheet · XLSX</span>
                        <span className="block text-[11px] text-ink-soft">Chart + legend sheets for Excel / Numbers / Sheets</span>
                      </span>
                    </a>
                    <a
                      href={renderUrl(doc.id, { download: true, format: 'docx', title: true })}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                      <span>
                        <span className="block text-[13px] font-semibold">Pattern document · DOCX</span>
                        <span className="block text-[11px] text-ink-soft">Chart image, legend and written rows in Word</span>
                      </span>
                    </a>
                    <div className="my-1 h-px bg-line" />
                    <a
                      href={offlineChartUrl(doc.id)}
                      download={`${slug}-offline.html`}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                      <span>
                        <span className="block text-[13px] font-semibold">Offline chart · HTML</span>
                        <span className="block text-[11px] text-ink-soft">Interactive Make mode + pattern sheet, no internet needed</span>
                      </span>
                    </a>
                    <a
                      href={instructionsUrl(doc.id, 'markdown')}
                      download={`${slug}-instructions.md`}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <FileText className="mt-0.5 h-4 w-4 shrink-0 text-butter" />
                      <span>
                        <span className="block text-[13px] font-semibold">Written instructions · Markdown</span>
                        <span className="block text-[11px] text-ink-soft">Row-by-row pattern sheet</span>
                      </span>
                    </a>
                    <a
                      href={`/api/charts/${doc.id}`}
                      download={`${slug}.json`}
                      onClick={() => setExportOpen(false)}
                      className="flex items-start gap-2.5 rounded-xl px-2.5 py-2 transition hover:bg-paper"
                    >
                      <Braces className="mt-0.5 h-4 w-4 shrink-0 text-ink-soft" />
                      <span>
                        <span className="block text-[13px] font-semibold">Chart data · JSON</span>
                        <span className="block text-[11px] text-ink-soft">Palette + full cells matrix</span>
                      </span>
                    </a>
                    <div className="my-1 h-px bg-line" />
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyText(window.location.href);
                        setExportOpen(false);
                        notify(ok ? 'Share link copied to clipboard.' : 'Could not copy the link.', ok ? 'success' : 'error');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold transition hover:bg-paper cursor-pointer"
                    >
                      <Link2 className="h-4 w-4 shrink-0 text-ink-soft" /> Copy share link
                    </button>
                </div>
              </SpringPopover>
            </div>
          </div>
        </div>
      </header>

      {/* Tablet workspace mode switcher (640–1023px): Chart / Make / Preview */}
      <div className="hidden shrink-0 items-center justify-center border-b border-line bg-cream px-3 py-1.5 sm:flex lg:hidden">
        <div
          className="inline-flex items-center gap-1 rounded-2xl border border-line-strong bg-white p-1 shadow-xs"
          role="tablist"
          aria-label="Workspace mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tabletWorkspace === 'chart'}
            onClick={() => setTabletWorkspace('chart')}
            className={cn(
              'inline-flex h-10 touch-manipulation items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition active:scale-[0.98] cursor-pointer',
              tabletWorkspace === 'chart' ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-paper hover:text-ink',
            )}
          >
            <LayoutGrid className="h-4 w-4" /> Chart
          </button>
          <Link
            to="/make/$chartId"
            params={{ chartId: doc.id }}
            role="tab"
            aria-selected={false}
            className="inline-flex h-10 touch-manipulation items-center gap-1.5 rounded-xl px-4 text-xs font-semibold text-ink-soft transition hover:bg-paper hover:text-ink active:scale-[0.98]"
          >
            <Hand className="h-4 w-4" /> Make
          </Link>
          <button
            type="button"
            role="tab"
            aria-selected={tabletWorkspace === 'preview'}
            onClick={() => setTabletWorkspace('preview')}
            className={cn(
              'inline-flex h-10 touch-manipulation items-center gap-1.5 rounded-xl px-4 text-xs font-semibold transition active:scale-[0.98] cursor-pointer',
              tabletWorkspace === 'preview' ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-paper hover:text-ink',
            )}
          >
            <Shirt className="h-4 w-4" /> Preview
          </button>
        </div>
      </div>

      {/* Editor body */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {tabletWorkspace === 'preview' && (
          <div className="absolute inset-0 z-30 flex flex-col">
            <TabletPreviewWorkspace
              doc={doc}
              garment={knitGarment}
              sweaterFront={knitSweaterFront}
              onGarmentChange={setKnitGarment}
              onSweaterFrontChange={setKnitSweaterFront}
            />
          </div>
        )}
        {!verticalRailDock && toolDock === 'top' && (
          <div key="rail-top" className="hidden shrink-0 sm:block">
            {renderToolRail(true)}
          </div>
        )}
        <div key="editor-row" className="relative flex min-h-0 flex-1 overflow-hidden">
          {verticalRailDock && toolDock === 'left' && (
            <div key="rail-left" className="hidden shrink-0 sm:block">
              {renderToolRail(false)}
            </div>
          )}
        {/* Palette rail — the single palette on every screen size */}
        <PaletteRail
          orientation="vertical"
          doc={doc}
          stats={stats}
          selectedColorId={currentColor.id}
          onSelectColor={handleSelectColor}
          onOps={applyOpsAndSave}
          onSelectColorStitches={handlePaletteSelectColor}
          onNotify={notify}
          hasSelection={Boolean(selection)}
          onSwapInSelection={swapSelectionColors}
        />

        {/* Canvas viewport */}
        <div className="relative flex min-w-0 flex-1 flex-col">
          <div
            ref={viewportRef}
            className={cn(
              'editor-bg overscroll-contain relative min-h-0 flex-1 touch-none overflow-auto',
              (spaceHeld || touchPanMode) && 'select-none',
              (spaceHeld || touchPanMode) && !panning && '[&_canvas]:!cursor-grab',
              panning && '[&_canvas]:!cursor-grabbing',
            )}
            onPointerDownCapture={handleViewportPointerDownCapture}
            onPointerMoveCapture={handleViewportPointerMoveCapture}
            onPointerUpCapture={handleViewportPointerEndCapture}
            onPointerCancelCapture={handleViewportPointerEndCapture}
            onPointerMove={handleViewportPointerMove}
            onPointerUp={finishViewportPan}
            onPointerCancel={finishViewportPan}
            onLostPointerCapture={() => {
              if (panRef.current) {
                panRef.current = null;
                setPanning(false);
              }
            }}
          >
          {/* Floating overlays — kept out of layout flow so the canvas never shifts when they appear. */}
          <div className="pointer-events-none sticky inset-x-0 top-0 z-30 flex flex-col items-stretch" style={{ height: 0 }}>
          {repeatHintDetection && (
            <div className="pointer-events-auto w-full shrink-0 overflow-hidden rounded-b-2xl shadow-sm">
              <RepeatHintBanner
                detection={repeatHintDetection}
                kindLabel={repeatAutoMeta?.kindLabel}
                alternateCount={repeatAutoMeta?.alternateCount}
                onReview={() => {
                  if (!repeatHintDetection.match) return;
                  setRepeatTargetLayerId(repeatHintDetection.layerId);
                  setRepeatScope('layer');
                  setRepeatAllowTransforms(true);
                  setRepeatIgnoreBg(false);
                  setRepeatMinPartial(0.5);
                  setRepeatMinSimilarity(1);
                  setRepeatSelectedCandidateId(null);
                  setRepeatHoveredCopy(null);
                  setRepeatReview(repeatHintDetection);
                  setRepeatDialogOpen(true);
                }}
                onDismiss={dismissRepeatHint}
              />
            </div>
          )}

          {selectionToolbar && (
            <div
              className={cn(
                'pointer-events-none flex shrink-0 items-start px-3',
                selectionBarPinned ? 'pt-0' : 'pt-3',
                selectionBarVertical ? 'justify-end' : 'justify-center',
              )}
            >
              {selectionToolbar}
            </div>
          )}

          {/* Select shape & combine options strip */}
          {tool === 'select' && !pasteMode && (
            <div className="pointer-events-none flex shrink-0 items-start justify-center px-3 pt-2.5">
              <div className="card thin-scroll pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl bg-cream/95 p-1.5 shadow-pop backdrop-blur">
                <span className="mx-1.5 flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-ink">
                  <MousePointer2 className="h-3.5 w-3.5 text-coral" /> Select
                </span>
                {(
                  [
                    ['rect', 'Box', BoxSelect],
                    ['lasso', 'Lasso', Lasso],
                    ['brush', 'Paint', Paintbrush],
                  ] as const
                ).map(([shape, label, Icon]) => (
                  <button
                    key={shape}
                    type="button"
                    onClick={() => setSelectShape(shape)}
                    aria-pressed={selectShape === shape}
                    title={
                      shape === 'rect'
                        ? 'Drag rectangular boxes'
                        : shape === 'lasso'
                          ? 'Draw a freeform loop to select stitches'
                          : 'Click or paint individual squares'
                    }
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-semibold transition cursor-pointer',
                      selectShape === shape
                        ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]'
                        : 'text-ink-soft hover:bg-white hover:text-ink',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                  </button>
                ))}
                <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" aria-hidden="true" />
                {(
                  [
                    ['replace', 'New', 'Replace current selection'],
                    ['add', '+ Add', 'Add to selection (Shift-drag)'],
                    ['subtract', '− Sub', `Subtract from selection (${ALT_KEY_LABEL}-drag)`],
                    ['intersect', '∩ Keep', `Keep overlap only (Shift+${ALT_KEY_LABEL}-drag)`],
                  ] as const
                ).map(([op, label, tip]) => {
                  const active = selectOp === op;
                  const activeClass =
                    op === 'add'
                      ? 'bg-[#0f766e] text-white shadow-[0_2px_0_#0b5751]'
                      : op === 'subtract'
                        ? 'bg-[#dc2626] text-white shadow-[0_2px_0_#991b1b]'
                        : op === 'intersect'
                          ? 'bg-[#6d5bd0] text-white shadow-[0_2px_0_#4c3d99]'
                          : 'bg-coral text-white shadow-[0_2px_0_#b54527]';
                  return (
                    <button
                      key={op}
                      type="button"
                      onClick={() => setSelectOp(op)}
                      aria-pressed={active}
                      title={tip}
                      className={cn(
                        'shrink-0 rounded-lg px-2 py-1 text-[12px] font-semibold transition cursor-pointer',
                        active ? activeClass : 'text-ink-soft hover:bg-white hover:text-ink',
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
                {!selection && (
                  <>
                    <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={trimEmptyFromSelection}
                      title="Select all colored stitches on the active layer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white/80 px-2 py-1 text-[11px] font-semibold text-ink transition hover:bg-white cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3 text-teal" />
                      All stitches
                    </button>
                  </>
                )}
                <span className="mx-1.5 hidden shrink-0 text-[11px] whitespace-nowrap text-ink-soft xl:inline">
                  Shift-drag adds · {ALT_KEY_LABEL}-drag subtracts
                </span>
              </div>
            </div>
          )}

          {/* Wand options strip */}
          {tool === 'wand' && !pasteMode && (
            <div className="pointer-events-none flex shrink-0 items-start justify-center px-3 pt-2.5">
              <div className="card thin-scroll pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl bg-cream/95 p-1.5 shadow-pop backdrop-blur">
                <span className="mx-1.5 flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-ink">
                  <Wand2 className="h-3.5 w-3.5 text-teal" /> Wand
                </span>
                {(
                  [
                    ['same', 'Same color'],
                    ['similar', 'Similar colors'],
                    ['connected', 'Connected shape'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setWandMode(m)}
                    aria-pressed={wandMode === m}
                    className={cn(
                      'shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                      wandMode === m ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
                {selection && (
                  <>
                    <span className="mx-1 h-4 w-px shrink-0 bg-line-strong" aria-hidden="true" />
                    {(
                      [
                        ['selection', 'In selection', 'Only match stitches inside your current selection'],
                        ['layer', 'Whole layer', 'Match stitches across the entire active layer'],
                      ] as const
                    ).map(([scope, label, tip]) => (
                      <button
                        key={scope}
                        type="button"
                        onClick={() => setWandScope(scope)}
                        aria-pressed={wandScope === scope}
                        title={tip}
                        className={cn(
                          'shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold transition cursor-pointer',
                          wandScope === scope
                            ? 'bg-[#0f766e] text-white shadow-[0_2px_0_#0b5751]'
                            : 'text-ink-soft hover:bg-white hover:text-ink',
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </>
                )}
                {wandMode === 'similar' && (
                  <label className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/75 px-2 py-1 text-[11px] font-semibold text-ink-soft">
                    Tolerance
                    <input
                      type="range"
                      min={0}
                      max={SIMILAR_COLOR_MAX}
                      step={1}
                      value={wandTolerance}
                      onChange={(e) => setWandTolerance(Number(e.target.value))}
                      aria-label="Color similarity tolerance"
                      className="h-1 w-20 cursor-pointer accent-[#0f766e]"
                    />
                    <span className="w-5 text-right tabular-nums text-ink">{wandTolerance}</span>
                  </label>
                )}
                {renderWandSwatches()}
                <span className="mx-1.5 hidden shrink-0 text-[11px] whitespace-nowrap text-ink-soft xl:inline">
                  {selection && wandScope === 'selection'
                    ? `Click inside selection to narrow · Shift adds · ${ALT_KEY_LABEL} subtracts`
                    : `Click a cell · Shift-click adds · ${ALT_KEY_LABEL}-click subtracts`}
                </span>
              </div>
            </div>
          )}

          {/* Fill options strip */}
          {tool === 'fill' && (
            <div className="pointer-events-none flex shrink-0 items-start justify-center px-3 pt-3">
              <div className="card thin-scroll pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl bg-cream/95 p-1.5 shadow-pop backdrop-blur">
                <span className="mx-1.5 flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-ink">
                  <PaintBucket className="h-3.5 w-3.5 text-teal" /> Fill
                </span>
                {(
                  [
                    ['visible', 'Visible'],
                    ['active', 'Active layer'],
                  ] as const
                ).map(([b, label]) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => setFillBoundary(b)}
                    aria-pressed={fillBoundary === b}
                    title={
                      b === 'visible'
                        ? 'Use all visible layers as the fill boundary, write the result to the active layer'
                        : 'Use only the active layer as the fill boundary'
                    }
                    className={cn(
                      'shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                      fillBoundary === b ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
                <span className="mx-1 h-5 w-px shrink-0 bg-ink/10" aria-hidden="true" />
                {(
                  [
                    ['connected', 'Connected'],
                    ['all', 'All matching'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setFillMode(m)}
                    aria-pressed={fillMode === m}
                    title={m === 'all' ? 'Fill every matching cell in the selection/grid, not just the connected region' : 'Fill only the connected region'}
                    className={cn(
                      'shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                      fillMode === m ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
                <span className="mx-1 h-5 w-px shrink-0 bg-ink/10" aria-hidden="true" />
                {([4, 8] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setFillConnectivity(n)}
                    aria-pressed={fillConnectivity === n}
                    title={n === 4 ? '4-way connectivity (diagonal gaps block the fill)' : '8-way connectivity (fill also crosses diagonal gaps)'}
                    className={cn(
                      'shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                      fillConnectivity === n ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white hover:text-ink',
                    )}
                  >
                    {n}-way
                  </button>
                ))}
                <label className="flex shrink-0 items-center gap-1.5 rounded-lg bg-white/75 px-2 py-1 text-[11px] font-semibold text-ink-soft">
                  Tolerance
                  <input
                    type="range"
                    min={0}
                    max={SIMILAR_COLOR_MAX}
                    step={1}
                    value={fillTolerance}
                    onChange={(e) => setFillTolerance(Number(e.target.value))}
                    aria-label="Fill color similarity tolerance"
                    className="h-1 w-20 cursor-pointer accent-[#0f766e]"
                  />
                  <span className="w-5 text-right tabular-nums text-ink">{fillTolerance}</span>
                </label>
                <span className="mx-1.5 hidden shrink-0 text-[11px] whitespace-nowrap text-ink-soft xl:inline">
                  Writes to {activeLayer.name}
                  {selection ? ' · clipped to selection' : ' · hover preview'}
                </span>
              </div>
            </div>
          )}

          {/* Locked / hidden active layer safety banner */}
          {!pasteMode && (activeLayer.locked || !activeLayer.visible) && (
            <div className="pointer-events-none flex shrink-0 items-start justify-center px-3 pt-3">
              <div
                role="status"
                className={cn(
                  'card pointer-events-auto flex max-w-full items-center gap-2.5 rounded-2xl border px-3.5 py-2 text-xs font-semibold shadow-pop',
                  activeLayer.locked
                    ? 'border-coral/40 bg-coral-soft text-coral-dark'
                    : 'border-butter bg-butter-soft text-[#7a580c]',
                )}
              >
                {activeLayer.locked ? (
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  Layer “{activeLayer.name}” is {activeLayer.locked && !activeLayer.visible ? 'locked & hidden' : activeLayer.locked ? 'locked' : 'hidden'}
                </span>
                {activeLayer.locked && (
                  <button
                    type="button"
                    onClick={() =>
                      applyOpsAndSave([{ type: 'layerUpdate', id: activeLayer.id, locked: false }], `Unlock ${activeLayer.name}`)
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-coral-dark shadow-xs transition hover:bg-cream cursor-pointer"
                  >
                    <Unlock className="h-3 w-3" /> Unlock
                  </button>
                )}
                {!activeLayer.visible && (
                  <button
                    type="button"
                    onClick={() =>
                      applyOpsAndSave([{ type: 'layerUpdate', id: activeLayer.id, visible: true }], `Show ${activeLayer.name}`)
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-bold text-[#7a580c] shadow-xs transition hover:bg-cream cursor-pointer"
                  >
                    <Eye className="h-3 w-3" /> Show
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Paste placement banner */}
          {pasteMode && clipboard && (
            <div className="pointer-events-none flex shrink-0 items-start justify-center px-3 pt-3">
              <div className="card pointer-events-auto flex max-w-full items-center gap-3 overflow-x-auto rounded-2xl bg-ink px-4 py-2.5 text-cream shadow-pop">
                <ClipboardPaste className="h-4 w-4 shrink-0 text-butter" />
                <span className="text-[12.5px] font-semibold whitespace-nowrap">
                  Click a cell to place the copied{' '}
                  {clipboard.mask ? `${clipboard.mask.length} ${clipboard.mask.length === 1 ? 'cell' : 'cells'}` : `${clipboard.width}×${clipboard.height} section`}
                </span>
                <span className="hidden text-[11px] whitespace-nowrap text-cream/65 md:inline">anchored at its top-left corner</span>
                <button
                  type="button"
                  onClick={() => setPasteMode(false)}
                  className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition hover:bg-white/20 cursor-pointer"
                >
                  Cancel · Esc
                </button>
              </div>
            </div>
          )}
          </div>

          <div className="flex min-h-full w-max min-w-full items-center justify-center p-3 sm:p-6 lg:p-8">
            <EditorCanvas
              ref={editorRef}
              doc={doc}
              cellSize={cellSize}
              allowTouchInk={fingerDraw}
              onPenEvent={handlePenEvent}
              tool={tool}
              colorId={currentColor.id}
              showSymbols={showSymbols}
              view={viewOptions}
              selection={selection}
              paste={pasteMode ? clipboard : null}
              wandMode={wandMode}
              selectShape={selectShape}
              selectOp={selectOp}
              activeLayerId={visibleActiveLayerId}
              fillSettings={fillSettings}
              onOps={applyOpsAndSave}
              onNotify={notify}
              onPickColor={handlePickColor}
              onHover={setHoverCell}
              onSelectionChange={handleSelectionChange}
              onSelectionBox={handleSelectionBox}
              onSelectionCells={handleSelectionCells}
              onMoveSelection={moveSelection}
              onPasteAt={handlePasteAt}
              onColorWand={handleColorWand}
              symmetry={symmetry}
              onContextMenu={({ clientX, clientY, cell }) => {
                setViewOpen(false);
                setArrangeOpen(false);
                setExportOpen(false);
                setMoreOpen(false);
                setContextMenu({ x: clientX, y: clientY, cell });
              }}
              gestureActive={pinching}
              repeatPreview={repeatDialogOpen ? (activeRepeatCandidate?.match ?? repeatReview?.match ?? null) : null}
              hoveredRepeatCopy={repeatDialogOpen ? repeatHoveredCopy : null}
              repeatMismatches={repeatDialogOpen ? (activeRepeatCandidate?.mismatches ?? null) : null}
              layerHighlight={layerHighlight}
              layerHighlightStartedAt={layerHighlightPulse?.startedAt ?? null}
            />
          </div>

          {stats.totalStitches === 0 && !selection && !pasteMode && (
            <div className="pointer-events-none absolute inset-x-0 bottom-5 flex justify-center px-4">
              <div className="card animate-rise flex max-w-md items-center gap-3 px-4 py-3 text-xs leading-relaxed shadow-pop">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-coral-soft text-coral-dark">
                  <Pencil className="h-4 w-4" />
                </span>
                <span>
                  <strong className="font-semibold">Blank canvas.</strong> {toolHint[tool]} with{' '}
                  <span className="font-semibold">{currentColor.name}</span>. Or copy the agent prompt in the panel and let your
                  MCP-connected agent do it.
                </span>
              </div>
            </div>
          )}
          </div>

          {/* Mobile bottom toolbox — active tool feedback strip, tactile tool row, and palette rail */}
          <div
            className="flex shrink-0 flex-col gap-1.5 border-t border-line bg-cream px-2 py-1.5 sm:hidden"
            style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom))' }}
          >
            {/* Always-visible active tool & gesture hint strip */}
            <div
              className="flex items-center gap-2 rounded-xl border border-line/80 bg-white/85 px-2 py-1 shadow-xs"
              aria-live="polite"
            >
              <span
                key={touchPanMode ? 'pan' : `${tool}-${toolFlash}`}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-0.5 text-[11px] font-bold transition-transform',
                  touchPanMode
                    ? 'bg-teal-soft text-teal-dark ring-1 ring-teal/35'
                    : 'bg-ink text-cream ring-1 ring-ink/10',
                )}
              >
                {touchPanMode ? (
                  <>
                    <Hand className="h-3 w-3 shrink-0" strokeWidth={2.3} />
                    <span>Pan</span>
                  </>
                ) : (
                  <>
                    <activeToolDef.icon className="h-3 w-3 shrink-0" strokeWidth={2.3} />
                    <span>{mobileToolLabel[tool]}</span>
                    {showColorDot && (
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/75 shadow-xs"
                        style={{ background: currentColor.hex }}
                        aria-hidden="true"
                      />
                    )}
                  </>
                )}
              </span>
              <span
                className={cn(
                  'min-w-0 flex-1 truncate text-[11px] font-medium',
                  !touchPanMode && activeLayer.locked ? 'text-coral-dark' : 'text-ink-soft',
                )}
              >
                {touchPanMode
                  ? 'Drag to move · Pinch zooms'
                  : pasteMode
                    ? 'Tap a stitch to paste'
                    : activeLayer.locked
                      ? 'Layer locked · tap Unlock above'
                      : !fingerDraw
                        ? 'Finger drawing off · drag to pan · pinch to zoom'
                        : mobileToolHint[tool]}
              </span>
              <button
                type="button"
                onClick={toggleFingerDraw}
                aria-pressed={fingerDraw}
                aria-label={fingerDraw ? 'Turn finger drawing off (palm guard)' : 'Allow finger drawing'}
                title={penCapable ? 'Pen detected — keep this off for palm rejection' : 'Toggle finger drawing'}
                className={cn(
                  'inline-flex h-11 shrink-0 touch-manipulation items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition active:scale-95 cursor-pointer',
                  fingerDraw
                    ? 'border-teal bg-teal-soft text-teal-dark shadow-xs'
                    : 'border-line bg-paper text-ink hover:bg-cream',
                )}
              >
                <Pencil className="h-3.5 w-3.5" strokeWidth={2.2} />
                <span>Finger</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTouchPanMode((v) => !v);
                  setToolFlash((v) => v + 1);
                }}
                aria-pressed={touchPanMode}
                aria-label={touchPanMode ? 'Exit pan mode' : 'Pan canvas with one finger'}
                className={cn(
                  'inline-flex h-11 shrink-0 touch-manipulation items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition active:scale-95 cursor-pointer',
                  touchPanMode
                    ? 'border-teal bg-teal text-white shadow-xs'
                    : 'border-line bg-paper text-ink hover:bg-cream',
                )}
              >
                <Hand className="h-3.5 w-3.5" strokeWidth={2.2} />
                <span>{touchPanMode ? 'Done' : 'Pan'}</span>
              </button>
            </div>

            <div className="thin-scroll flex items-center gap-0.5 overflow-x-auto">
              {TOOLS.map((t) => {
                const isSelected = !touchPanMode && tool === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => selectTool(t.id)}
                    data-tip={`${t.label} · ${t.key}`}
                    data-alt-tip={t.altTip}
                    aria-label={t.label}
                    aria-pressed={isSelected}
                    className={cn(
                      'tool-btn relative h-11 w-11 shrink-0 touch-manipulation rounded-xl px-0 transition active:scale-95',
                      isSelected && 'tool-btn-active ring-2 ring-coral/35',
                    )}
                  >
                    <t.icon className="h-[18px] w-[18px]" strokeWidth={isSelected ? 2.4 : 2.05} />
                    {isSelected && (
                      <span
                        className="absolute bottom-1 h-1 w-1 rounded-full bg-coral"
                        aria-hidden="true"
                      />
                    )}
                    {altHeld && (
                      <span className="pointer-events-none absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-md border border-ink/20 bg-cream px-0.5 font-mono text-[9px] font-bold text-ink shadow-xs">
                        {t.key}
                      </span>
                    )}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={fitToScreen}
                data-tip="Fit to screen · 0"
                className="tool-btn h-11 w-11 shrink-0 touch-manipulation rounded-xl px-0 transition active:scale-95"
                aria-label="Fit to screen"
              >
                <Maximize2 className="h-[17px] w-[17px]" strokeWidth={2.1} />
              </button>
              <button
                type="button"
                onClick={() => setShowSymbols((v) => !v)}
                data-tip={`Stitch symbols · T · ${showSymbols ? 'On' : 'Off'}`}
                className={cn(
                  'tool-btn h-11 w-11 shrink-0 touch-manipulation rounded-xl px-0 transition active:scale-95',
                  showSymbols && 'bg-teal-soft text-teal-dark ring-1 ring-teal/30 hover:bg-teal-soft hover:text-teal-dark',
                )}
                aria-label="Toggle symbols"
                aria-pressed={showSymbols}
              >
                <Type className="h-[17px] w-[17px]" strokeWidth={2.2} />
              </button>
            </div>
            <PaletteRail
              orientation="horizontal"
              doc={doc}
              stats={stats}
              selectedColorId={currentColor.id}
              onSelectColor={handleSelectColor}
              onOps={applyOpsAndSave}
              onSelectColorStitches={handlePaletteSelectColor}
              onNotify={notify}
              hasSelection={Boolean(selection)}
              onSwapInSelection={swapSelectionColors}
            />
          </div>
        </div>

          {verticalRailDock && toolDock === 'right' && (
            <div key="rail-right" className="hidden shrink-0 sm:block">
              {renderToolRail(false)}
            </div>
          )}

        {/* Mobile backdrop for right details panel */}
        <div
          className={cn(
            'fixed inset-0 top-14 z-15 bg-ink/20 backdrop-blur-[1px] transition-opacity duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] lg:hidden',
            showPanel ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          onClick={() => setShowPanel(false)}
          aria-hidden="true"
        />
        {showPanel && (
          <ResizeHandle
            side="left"
            width={panelWidth}
            minWidth={240}
            maxWidth={480}
            defaultWidth={300}
            onWidthChange={updatePanelWidth}
            onDraggingChange={setDraggingPanel}
            label="Resize details panel"
          />
        )}
        {/* Right details panel with smooth slide & opacity transitions */}
        <div
          style={{ '--panel-w': `${panelWidth}px`, width: showPanel ? undefined : 0 } as CSSProperties}
          aria-hidden={!showPanel}
          className={cn(
            'absolute top-0 right-0 bottom-0 z-20 max-w-[90vw] overflow-hidden lg:static lg:z-auto lg:h-full lg:max-w-none lg:shrink-0',
            draggingPanel ? 'transition-none' : 'transition-[width,opacity,transform] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
            showPanel
              ? 'w-[min(320px,90vw)] translate-x-0 opacity-100 shadow-pop sm:w-[344px] lg:[width:var(--panel-w)] lg:shadow-none'
              : 'pointer-events-none w-0 translate-x-full opacity-0 lg:w-0 lg:translate-x-0',
          )}
        >
          <aside
            style={{ '--panel-w': `${panelWidth}px` } as CSSProperties}
            className={cn(
              'thin-scroll h-full w-[min(320px,90vw)] overflow-x-hidden overflow-y-auto border-l border-line bg-cream [-webkit-overflow-scrolling:touch] sm:w-[344px] lg:[width:var(--panel-w)]',
              draggingPanel ? 'transition-none' : 'transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
              showPanel ? 'lg:translate-x-0' : 'lg:translate-x-4',
            )}
          >
            <div className="flex items-center justify-between border-b border-line px-3 py-2 lg:hidden">
              <span className="text-[12.5px] font-semibold text-ink">Chart details</span>
              <button
                type="button"
                onClick={() => setShowPanel(false)}
                aria-label="Close details panel"
                className="flex h-9 w-9 touch-manipulation items-center justify-center rounded-xl text-ink-soft transition active:scale-95 hover:bg-ink/7 hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <SidebarAccordion
              storageKey="layers"
              title="Layers"
              icon={Layers}
              badge={`${resolvedLayers.layers.length}`}
              defaultOpen
            >
              <LayersPanel
                doc={doc}
                activeLayerId={visibleActiveLayerId}
                selectedGroupId={visibleSelectedGroupId}
                onSelectLayer={selectLayer}
                onSelectGroup={selectLayerGroup}
                onOps={applyOpsAndSave}
                embedded
                hasSelection={Boolean(rectSel || cellsSel)}
                selectionLabel={selectionSummary}
                onMoveSelectionToLayer={moveSelectionToNewLayer}
                onCopySelectionToLayer={copySelectionToNewLayer}
                onFindRepeats={openRepeatDetector}
                onNotify={notify}
              />
            </SidebarAccordion>
            <SidebarAccordion storageKey="inspector" title="Stats & agent" icon={Sparkles} badge={`${stats.totalStitches} st`}>
              <InspectorPanel doc={doc} stats={stats} onCopyAgentPrompt={() => void copyAgentPrompt()} embedded />
            </SidebarAccordion>
          </aside>
        </div>
        </div>
        {!verticalRailDock && toolDock === 'bottom' && (
          <div key="rail-bottom" className="hidden shrink-0 sm:block">
            {renderToolRail(true)}
          </div>
        )}
      </div>

      {/* Status bar */}
      {tabletWorkspace !== 'preview' && (
      <footer className="relative z-20 flex h-10 shrink-0 items-center justify-between gap-3 border-t border-line bg-cream px-3 text-[11px] font-medium text-ink-soft">
        <span className="flex min-w-0 items-center gap-1.5 truncate">
          <span
            className={cn(
              'hidden shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-bold sm:inline-flex',
              touchPanMode ? 'bg-teal text-white' : 'bg-ink text-cream',
            )}
          >
            {touchPanMode ? (
              <>
                <Hand className="h-2.5 w-2.5 shrink-0" strokeWidth={2.4} />
                <span>Pan</span>
              </>
            ) : (
              <>
                <activeToolDef.icon className="h-2.5 w-2.5 shrink-0" strokeWidth={2.4} />
                <span>{mobileToolLabel[tool]}</span>
                <span className="font-mono text-[9.5px] opacity-65">{activeToolDef.key}</span>
                {showColorDot && (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full border border-white/75"
                    style={{ backgroundColor: currentColor.hex }}
                    aria-hidden="true"
                  />
                )}
              </>
            )}
          </span>
          {rectSel ? (
            <span className="truncate">
              <span className="font-semibold text-ink">Selection</span> · {selW} × {selH} · r{gridRowLabel(rectSel.row1, doc.height, viewOptions.startRow)} c{gridColLabel(rectSel.col1, doc.width, viewOptions.startCol)} → r{gridRowLabel(rectSel.row2, doc.height, viewOptions.startRow)} c{gridColLabel(rectSel.col2, doc.width, viewOptions.startCol)}
            </span>
          ) : cellsSel ? (
            <span className="truncate">
              <span className="font-semibold text-ink">Selection</span> · {cellsSel.cells.length} cells{cellsSel.label ? ` · ${cellsSel.label}` : ''}
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              {hoverCell && (
                <span
                  className={cn(
                    'inline-block h-3 w-3 shrink-0 rounded-[3px] border',
                    hoverColor ? 'border-ink/25' : 'border-dashed border-ink/35 bg-white',
                  )}
                  style={hoverColor ? { backgroundColor: hoverColor.hex } : undefined}
                  aria-hidden="true"
                />
              )}
              <span className="truncate">{hoverInfo}</span>
            </span>
          )}
          <span className="hidden truncate text-ink-soft/70 md:inline xl:hidden">
            {' '}· {touchPanMode ? 'Drag to move · Pinch zooms' : mobileToolHint[tool]}
          </span>
          <span className="hidden truncate text-ink-soft/60 xl:inline">
            {' '}· {touchPanMode ? 'Drag to move the canvas · Pinch to zoom · Pick any tool to exit Pan' : toolHint[tool]}
          </span>
        </span>
        <span className="hidden shrink-0 items-center gap-2 sm:flex">
          {(symmetry.horizontal || symmetry.vertical) && (
            <>
              <span className="font-semibold text-teal-dark">
                {symmetry.horizontal && symmetry.vertical
                  ? '4-way mirror'
                  : symmetry.horizontal
                    ? 'Mirror L↔R'
                    : 'Mirror T↕B'}
              </span>
              <span className="text-ink-soft/40">·</span>
            </>
          )}
          {selectedGroup && (
            <>
              <span
                className="inline-flex items-center gap-1 rounded-md bg-[#ece7f8] px-1.5 py-0.5 font-bold text-[#5b478f]"
                title={`Selected group: ${selectedGroup.name} — ${layerHighlight?.count ?? 0} highlighted ${layerHighlight?.count === 1 ? 'square' : 'squares'}`}
              >
                <Layers className="h-2.5 w-2.5" />
                <span className="max-w-[120px] truncate">{selectedGroup.name}</span>
              </span>
              <span className="text-ink-soft/40">·</span>
            </>
          )}
          <button
            type="button"
            onClick={() => setShowPanel(true)}
            title="Open layers in chart details"
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 transition cursor-pointer',
              activeLayer.locked
                ? 'bg-coral-soft font-bold text-coral-dark'
                : !activeLayer.visible
                  ? 'bg-butter-soft font-bold text-[#7a580c]'
                  : 'hover:bg-paper hover:text-ink',
            )}
          >
            {activeLayer.locked && <Lock className="h-2.5 w-2.5" />}
            {!activeLayer.visible && <EyeOff className="h-2.5 w-2.5" />}
            <span>{activeLayer.name}</span>
          </button>
          <span className="text-ink-soft/40">·</span>
          <span className="tabular-nums">
            {doc.width}×{doc.height}
          </span>
          {finishedSize && (
            <>
              <span className="text-ink-soft/40">·</span>
              <span className="font-semibold text-teal-dark tabular-nums">{formatFinishedSize(finishedSize)}</span>
            </>
          )}
          <span className="hidden tabular-nums xl:inline">{stats.totalStitches} sts</span>
          <span className="hidden text-ink-soft/40 xl:inline">·</span>
          <span className="hidden tabular-nums md:inline">v{doc.version}</span>
          <span className="hidden h-4 w-px bg-line sm:inline-block" aria-hidden="true" />
          {/* View menu */}
          <EditorViewMenu
            open={viewOpen}
            onOpenChange={(next) => {
              setViewOpen(next);
              if (next) {
                setArrangeOpen(false);
                setExportOpen(false);
                setMoreOpen(false);
                setStudioMoreOpen(false);
              }
            }}
            options={viewOptions}
            onChange={updateViewOptions}
            showSymbols={showSymbols}
            onShowSymbolsChange={setShowSymbols}
            selectionBarPinned={selectionBarPinned}
            onSelectionBarPinnedChange={setSelectionBarPinned}
            selectionBarLabels={selectionBarLabels}
            onSelectionBarLabelsChange={setSelectionBarLabels}
            toolDock={toolDock}
            onToolDockChange={changeToolDock}
            placement="up"
            compact
          />
          {/* Zoom pill */}
          <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-line-strong bg-white p-0.5 transition-shadow duration-200 focus-within:shadow-sm hover:border-ink/30">
            <button
              type="button"
              onClick={() => zoom(-1)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-soft transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:bg-paper hover:text-ink active:scale-90 cursor-pointer"
              title="Zoom out (-)"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToScreen}
              className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-ink tabular-nums transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:bg-paper active:scale-95 cursor-pointer"
              title="Fit chart to screen (0)"
            >
              <Maximize2 className="h-2.5 w-2.5 text-ink-soft" />
              {Math.round((cellSize / 28) * 100)}%
            </button>
            <button
              type="button"
              onClick={() => zoom(1)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-soft transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:bg-paper hover:text-ink active:scale-90 cursor-pointer"
              title="Zoom in (+)"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
          {/* More tools menu (opens upward above footer) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setStudioMoreOpen((v) => !v);
                setArrangeOpen(false);
                setViewOpen(false);
                setExportOpen(false);
              }}
              className={cn(
                'inline-flex h-7 w-7 items-center justify-center rounded-lg border transition cursor-pointer',
                studioMoreOpen
                  ? 'border-ink bg-ink text-cream'
                  : 'border-line-strong bg-white text-ink-soft hover:border-ink/35 hover:text-ink',
              )}
              aria-haspopup="menu"
              aria-expanded={studioMoreOpen}
              aria-label="More studio tools"
              title="More tools (instructions, check, history, drafts, preview)"
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
            </button>
            <SpringPopover
              open={studioMoreOpen}
              onClose={() => setStudioMoreOpen(false)}
              placement="up"
              role="menu"
              className="absolute right-0 bottom-full mb-2 w-64 rounded-2xl border border-line bg-cream p-1.5 shadow-pop"
            >
                  <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold tracking-wide text-ink-soft">Inspect &amp; history</div>
                  <ArrangeItem
                    icon={FileText}
                    label="Written instructions"
                    onClick={() => {
                      setStudioMoreOpen(false);
                      setInstructionsOpen(true);
                    }}
                  />
                  <ArrangeItem
                    icon={ListChecks}
                    label="Pattern check"
                    onClick={() => {
                      setStudioMoreOpen(false);
                      setCheckOpen(true);
                    }}
                  />
                  <ArrangeItem
                    icon={ScanSearch}
                    label="Find repeating pattern…"
                    onClick={() => {
                      setStudioMoreOpen(false);
                      openRepeatDetector();
                    }}
                  />
                  <ArrangeItem
                    icon={Shirt}
                    label="Knit preview mockup"
                    onClick={() => {
                      setStudioMoreOpen(false);
                      setKnitOpen(true);
                    }}
                  />
                  <div className="my-1 h-px bg-line" />
                  <ArrangeItem
                    icon={GitBranch}
                    label="Review draft branches"
                    onClick={() => {
                      setStudioMoreOpen(false);
                      setDraftsOpen(true);
                    }}
                  />
                  <ArrangeItem
                    icon={History}
                    label={`Version history (v${doc.version})`}
                    onClick={() => {
                      setStudioMoreOpen(false);
                      setHistoryOpen(true);
                    }}
                  />
                  <div className="my-1 h-px bg-line" />
                  <ArrangeItem
                    icon={Keyboard}
                    label="Keyboard shortcuts (?)"
                    onClick={() => {
                      setStudioMoreOpen(false);
                      setHelpOpen(true);
                    }}
                  />
            </SpringPopover>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft transition hover:bg-paper hover:text-ink cursor-pointer"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>
        </span>
      </footer>
      )}

      <InstructionsDrawer
        open={instructionsOpen}
        onClose={() => setInstructionsOpen(false)}
        doc={doc}
        onDocChange={applyDoc}
      />
      <PatternCheckDrawer
        open={checkOpen}
        onClose={() => setCheckOpen(false)}
        chartId={doc.id}
        title={doc.title}
        version={doc.version}
      />
      <HistoryDrawer
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        chartId={doc.id}
        currentVersion={doc.version}
        onRestored={handleRestored}
        onError={(m) => notify(m, 'error')}
      />
      <DraftReviewDrawer
        open={draftsOpen}
        onClose={() => setDraftsOpen(false)}
        chartId={doc.id}
        currentVersion={doc.version}
        onMerged={(chart) => {
          handleRestored(chart, chart.version);
          notify(`Merged draft into chart → v${chart.version}`, 'success');
        }}
        onError={(m) => notify(m, 'error')}
      />
      <ResizeDialog open={resizeOpen} onClose={() => setResizeOpen(false)} doc={doc} onApply={resizeAndSave} />
      {newChartOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-[2px]"
          onClick={() => setNewChartOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Create new chart"
            className="animate-pop w-full max-w-sm rounded-2xl border border-line bg-cream p-5 shadow-[0_24px_60px_-18px_rgba(29,43,47,0.45)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-paper text-ink">
                  <Plus className="h-4 w-4" strokeWidth={2.3} />
                </span>
                <div>
                  <h2 className="text-[15px] font-bold leading-tight text-ink">New chart</h2>
                  <p className="text-[11px] text-ink-soft">Start a blank chart without losing your current work.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNewChartOpen(false)}
                className="icon-btn h-8 w-8"
                aria-label="Close new chart dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <QuickCreateChartPanel
              crafts={Object.values(CRAFTS)}
              defaultCraft={doc.craft}
              currentPalette={doc.palette}
              onCreated={() => setNewChartOpen(false)}
            />
          </div>
        </div>
      )}
      <ShiftChartDialog
        open={shiftOpen}
        onClose={() => setShiftOpen(false)}
        width={doc.width}
        height={doc.height}
        onApply={(dRow, dCol, label) => {
          setSelection(null);
          setPasteMode(false);
          applyOpsAndSave([{ type: 'shift', dRow, dCol }], label);
        }}
      />
      <RepeatDialog
        open={repeatOpen}
        onClose={() => setRepeatOpen(false)}
        selection={rectSel}
        chartWidth={doc.width}
        chartHeight={doc.height}
        onApply={repeatSelection}
      />
      <RepeatSplitDialog
        open={repeatDialogOpen}
        detection={repeatReview}
        report={repeatReport}
        selectedCandidateId={activeRepeatCandidate?.id ?? null}
        onSelectCandidate={(id) => {
          setRepeatSelectedCandidateId(id);
          setRepeatHoveredCopy(null);
        }}
        layerSummaries={repeatLayerSummaries}
        targetLayerId={effectiveRepeatLayerId}
        onSelectLayer={(id) => {
          setRepeatTargetLayerId(id);
          setRepeatSelectedCandidateId(null);
          setRepeatHoveredCopy(null);
          setRepeatIgnoreBg(false);
        }}
        hasSelection={Boolean(rectSel)}
        scope={repeatScope}
        onScopeChange={(s) => {
          setRepeatScope(s);
          setRepeatSelectedCandidateId(null);
          setRepeatHoveredCopy(null);
        }}
        allowTransforms={repeatAllowTransforms}
        onAllowTransformsChange={(v) => {
          setRepeatAllowTransforms(v);
          setRepeatSelectedCandidateId(null);
        }}
        ignoreBackground={repeatIgnoreBg}
        onIgnoreBackgroundChange={(v) => {
          setRepeatIgnoreBg(v);
          setRepeatSelectedCandidateId(null);
        }}
        minPartialFraction={repeatMinPartial}
        onMinPartialFractionChange={(v) => {
          setRepeatMinPartial(v);
          setRepeatSelectedCandidateId(null);
        }}
        minSimilarity={repeatMinSimilarity}
        onMinSimilarityChange={(v) => {
          setRepeatMinSimilarity(v);
          setRepeatSelectedCandidateId(null);
        }}
        hoveredCopyIndex={repeatHoveredCopy}
        onHoverCopy={setRepeatHoveredCopy}
        onSelectMotif={(copy) => {
          setSelection({ row1: copy.row1, col1: copy.col1, row2: copy.row2, col2: copy.col2 });
          setTool('select');
          setRepeatDialogOpen(false);
          setRepeatHoveredCopy(null);
          notify(`Selected Copy ${copy.index} (r${copy.row1}–${copy.row2}, c${copy.col1}–${copy.col2}).`, 'info');
        }}
        onClose={() => {
          setRepeatDialogOpen(false);
          setRepeatReview(null);
          setRepeatHoveredCopy(null);
        }}
        onSplit={() => applyRepeatSplit(activeRepeatCandidate)}
      />
      <ImportImageDialog
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          setImportPending(false);
          setImportError(null);
        }}
        craft={doc.craft}
        palette={doc.palette}
        gauge={doc.gauge ?? null}
        pending={importPending}
        error={importError}
        onApply={importImageIntoChart}
      />
      <ExportDialog open={exportDialogOpen} onClose={() => setExportDialogOpen(false)} doc={doc} selection={rectSel} />
      <KnitPreviewModal
        open={knitOpen}
        onClose={() => setKnitOpen(false)}
        doc={doc}
        garment={knitGarment}
        sweaterFront={knitSweaterFront}
        onGarmentChange={setKnitGarment}
        onSweaterFrontChange={setKnitSweaterFront}
      />
      <ShortcutsHelpDialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        groups={editorShortcutGroups}
        subtitle="Chart editor shortcuts, mouse actions and trackpad gestures."
      />
      <CanvasContextMenu
        open={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        title={contextMenuTitle}
        subtitle={contextMenuSubtitle}
        entries={contextMenuEntries}
        onClose={() => setContextMenu(null)}
      />
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        items={(() => {
          const list: CommandItem[] = [
            // Tools
            ...TOOLS.map((t) => ({
              id: `tool-${t.id}`,
              group: 'Tools',
              label: t.label,
              icon: t.icon,
              shortcut: t.key,
              active: tool === t.id,
              onSelect: () => selectTool(t.id),
            })),
            // Studio & previews
            {
              id: 'nav-garment-studio',
              group: 'Studio & previews',
              label: returnTo ? 'Return to Garment Studio' : 'Open in Garment Studio',
              description: returnTo
                ? 'Jump back to your garment project with the updated motif'
                : 'Place and size this motif on a beanie, sweater, or mittens',
              icon: Shirt,
              shortcut: formatShortcutChord('Mod+Shift+G'),
              keywords: 'garment studio beanie sweater mittens fit place motif',
              onSelect: openOrReturnGarment,
            },
            {
              id: 'nav-make',
              group: 'Studio & previews',
              label: 'Open Make mode',
              description: 'Follow-along row, column & diagonal tracker',
              icon: Hand,
              keywords: 'track row progress knit crochet',
              onSelect: () => void navigate({ to: '/make/$chartId', params: { chartId: doc.id } }).catch(() => {}),
            },
            {
              id: 'open-knit',
              group: 'Studio & previews',
              label: 'Open Knit preview modal',
              description: 'Full sweater & beanie mockup with 6 placements',
              icon: Shirt,
              keywords: 'sweater beanie hem yoke pocket',
              onSelect: () => setKnitOpen(true),
            },
            {
              id: 'sidebar-new-chart',
              group: 'Studio & previews',
              label: 'New chart',
              description: 'Create another chart without leaving the editor',
              icon: Plus,
              keywords: 'new chart create blank craft',
              onSelect: () => {
                setNewChartOpen(true);
                window.setTimeout(() => document.getElementById('sidebar-new-title')?.focus(), 50);
              },
            },
            {
              id: 'nav-profile',
              group: 'Studio & previews',
              label: 'Open profile & API keys',
              description: 'Manage display name, password, keys and paired clients',
              icon: SlidersHorizontal,
              keywords: 'profile account api keys clients status',
              onSelect: () => void navigate({ to: '/profile' }).catch(() => {}),
            },
            {
              id: 'open-instructions',
              group: 'Studio & previews',
              label: 'Written instructions',
              icon: FileText,
              onSelect: () => setInstructionsOpen(true),
            },
            {
              id: 'open-check',
              group: 'Studio & previews',
              label: 'Pattern check',
              icon: ListChecks,
              keywords: 'stitch balance validate',
              onSelect: () => setCheckOpen(true),
            },
            {
              id: 'open-repeats',
              group: 'Studio & previews',
              label: 'Find repeating pattern…',
              description: 'Detect a repeating motif on the active layer and split it into layers',
              icon: ScanSearch,
              keywords: 'repeat pattern motif tile layer split mirrored rotated',
              onSelect: () => openRepeatDetector(),
            },
            {
              id: 'open-export',
              group: 'Studio & previews',
              label: 'Export chart & split pages…',
              icon: Download,
              shortcut: formatShortcutChord('Mod+E'),
              keywords: 'png svg pdf xlsx docx html offline',
              onSelect: () => setExportDialogOpen(true),
            },
            {
              id: 'open-history',
              group: 'Studio & previews',
              label: 'Version history',
              icon: History,
              onSelect: () => setHistoryOpen(true),
            },
            // View & guides
            {
              id: 'view-fit',
              group: 'View & guides',
              label: 'Fit chart to screen',
              icon: Maximize2,
              shortcut: '0',
              onSelect: fitToScreen,
            },
            {
              id: 'view-symbols',
              group: 'View & guides',
              label: showSymbols ? 'Hide symbols' : 'Show symbols',
              icon: Type,
              shortcut: 'T',
              active: showSymbols,
              onSelect: () => setShowSymbols((v) => !v),
            },
            {
              id: 'view-grid',
              group: 'View & guides',
              label: viewOptions.showGrid ? 'Hide grid lines' : 'Show grid lines',
              icon: Grid3x3,
              shortcut: formatShortcutChord('Shift+G'),
              active: viewOptions.showGrid,
              onSelect: () => updateViewOptions({ showGrid: !viewOptions.showGrid }),
            },
            {
              id: 'view-guide',
              group: 'View & guides',
              label: viewOptions.showCrosshair ? 'Hide row & column guide' : 'Show row & column guide',
              icon: Ruler,
              shortcut: formatShortcutChord('Shift+C'),
              active: viewOptions.showCrosshair,
              onSelect: () => updateViewOptions({ showCrosshair: !viewOptions.showCrosshair }),
            },
            {
              id: 'mirror-h',
              group: 'View & guides',
              label: symmetry.horizontal ? 'Turn off mirror L↔R' : 'Enable mirror L↔R symmetry',
              icon: FlipHorizontal2,
              shortcut: 'M',
              active: symmetry.horizontal,
              onSelect: () => setSymmetry((s) => ({ ...s, horizontal: !s.horizontal })),
            },
            {
              id: 'mirror-v',
              group: 'View & guides',
              label: symmetry.vertical ? 'Turn off mirror T↕B' : 'Enable mirror T↕B symmetry',
              icon: FlipVertical2,
              shortcut: formatShortcutChord('Shift+M'),
              active: symmetry.vertical,
              onSelect: () => setSymmetry((s) => ({ ...s, vertical: !s.vertical })),
            },
            {
              id: 'toggle-panel',
              group: 'View & guides',
              label: showPanel ? 'Hide chart details panel' : 'Show chart details panel',
              icon: PanelRight,
              shortcut: '\\',
              active: showPanel,
              onSelect: () => setShowPanel((v) => !v),
            },
            // Selection refine & color selection
            {
              id: 'sel-all-stitches',
              group: 'Selection',
              label: selection ? 'Trim empty cells from selection' : 'Select all filled stitches',
              description: 'Keep only colored stitches on the active layer',
              icon: Sparkles,
              keywords: 'select stitches filled non empty trim',
              onSelect: trimEmptyFromSelection,
            },
            {
              id: 'sel-empty-cells',
              group: 'Selection',
              label: selection ? 'Keep empty cells in selection' : 'Select all empty cells',
              description: 'Keep only unpainted cells on the active layer',
              icon: Eraser,
              keywords: 'select empty blank unpainted background cells',
              onSelect: selectEmptyInSelection,
            },
            {
              id: 'sel-current-color',
              group: 'Selection',
              label: `Select all ${currentColor.name} stitches`,
              description: 'Select every stitch matching the active yarn/palette color',
              icon: Wand2,
              keywords: 'wand color select matching palette',
              onSelect: () => handlePaletteSelectColor(currentColor.id),
            },
            ...(selection
              ? ([
                  {
                    id: 'sel-invert',
                    group: 'Selection',
                    label: 'Invert selection',
                    icon: Contrast,
                    shortcut: formatShortcutChord('Mod+Shift+I'),
                    keywords: 'invert flip mask',
                    onSelect: invertSelection,
                  },
                  {
                    id: 'sel-grow',
                    group: 'Selection',
                    label: 'Grow selection (+1 stitch)',
                    icon: Maximize2,
                    keywords: 'expand grow dilate selection',
                    onSelect: growSelection,
                  },
                  {
                    id: 'sel-shrink',
                    group: 'Selection',
                    label: 'Shrink selection (−1 stitch)',
                    icon: Minimize2,
                    keywords: 'contract shrink erode selection',
                    onSelect: shrinkSelection,
                  },
                  {
                    id: 'sel-outline',
                    group: 'Selection',
                    label: 'Keep selection outline (1-stitch edge)',
                    icon: Frame,
                    keywords: 'outline perimeter border boundary mask',
                    onSelect: outlineSelection,
                  },
                  ...(cellsSel
                    ? [
                        {
                          id: 'sel-fill-holes',
                          group: 'Selection',
                          label: 'Fill enclosed holes in selection',
                          icon: Square,
                          keywords: 'fill holes enclosed gap mask',
                          onSelect: fillHolesInSelection,
                        },
                        {
                          id: 'sel-to-box',
                          group: 'Selection',
                          label: 'Convert selection to bounding box',
                          icon: BoxSelect,
                          keywords: 'bounding box rect rectangle',
                          onSelect: selectionToBox,
                        },
                      ]
                    : []),
                  {
                    id: 'sel-clear',
                    group: 'Selection',
                    label: 'Deselect',
                    icon: X,
                    shortcut: 'Esc',
                    onSelect: clearSelection,
                  },
                ] satisfies CommandItem[])
              : []),
            // Arrange & layers
            {
              id: 'arrange-flip-h',
              group: 'Arrange & layers',
              label: 'Mirror whole chart horizontally',
              icon: FlipHorizontal2,
              onSelect: () => applyOpsAndSave([{ type: 'flip', axis: 'horizontal' }], 'Mirror horizontal'),
            },
            {
              id: 'arrange-flip-v',
              group: 'Arrange & layers',
              label: 'Mirror whole chart vertically',
              icon: FlipVertical2,
              onSelect: () => applyOpsAndSave([{ type: 'flip', axis: 'vertical' }], 'Mirror vertical'),
            },
            {
              id: 'arrange-rot-ccw',
              group: 'Arrange & layers',
              label: 'Rotate whole chart left',
              icon: RotateCcw,
              onSelect: () => {
                setSelection(null);
                applyOpsAndSave([{ type: 'rotateRegion', row1: 1, col1: 1, row2: doc.height, col2: doc.width, direction: 'ccw', allLayers: true }], 'Rotate left');
              },
            },
            {
              id: 'arrange-rot-cw',
              group: 'Arrange & layers',
              label: 'Rotate whole chart right',
              icon: RotateCw,
              onSelect: () => {
                setSelection(null);
                applyOpsAndSave([{ type: 'rotateRegion', row1: 1, col1: 1, row2: doc.height, col2: doc.width, direction: 'cw', allLayers: true }], 'Rotate right');
              },
            },
            {
              id: 'arrange-shift',
              group: 'Arrange & layers',
              label: 'Move whole chart…',
              icon: Move,
              onSelect: () => setShiftOpen(true),
            },
            {
              id: 'arrange-resize',
              group: 'Arrange & layers',
              label: 'Canvas size & borders…',
              icon: Scaling,
              onSelect: () => setResizeOpen(true),
            },
            {
              id: 'arrange-import',
              group: 'Arrange & layers',
              label: 'Import from image…',
              icon: ImageIcon,
              onSelect: () => {
                setImportError(null);
                setImportPending(false);
                setImportOpen(true);
              },
            },
            {
              id: 'layer-add',
              group: 'Arrange & layers',
              label: 'Add blank layer',
              icon: Plus,
              onSelect: () => applyOpsAndSave([{ type: 'layerAdd', name: `Layer ${resolvedLayers.layers.length + 1}` }], 'Add layer'),
            },
            {
              id: 'layer-lock',
              group: 'Arrange & layers',
              label: activeLayer.locked ? `Unlock layer “${activeLayer.name}”` : `Lock layer “${activeLayer.name}”`,
              icon: activeLayer.locked ? Unlock : Lock,
              onSelect: () => applyOpsAndSave([{ type: 'layerUpdate', id: activeLayer.id, locked: !activeLayer.locked }], activeLayer.locked ? `Unlock ${activeLayer.name}` : `Lock ${activeLayer.name}`),
            },
            {
              id: 'layer-vis',
              group: 'Arrange & layers',
              label: activeLayer.visible ? `Hide layer “${activeLayer.name}”` : `Show layer “${activeLayer.name}”`,
              icon: activeLayer.visible ? EyeOff : Eye,
              onSelect: () => applyOpsAndSave([{ type: 'layerUpdate', id: activeLayer.id, visible: !activeLayer.visible }], activeLayer.visible ? `Hide ${activeLayer.name}` : `Show ${activeLayer.name}`),
            },
            // Help & agent
            {
              id: 'copy-agent',
              group: 'Help',
              label: 'Copy agent prompt',
              icon: Sparkles,
              onSelect: () => void copyAgentPrompt(),
            },
            {
              id: 'open-shortcuts',
              group: 'Help',
              label: 'Keyboard shortcuts',
              icon: Keyboard,
              shortcut: '?',
              onSelect: () => setHelpOpen(true),
            },
            {
              id: 'nav-features',
              group: 'Help',
              label: 'Open interactive feature guide',
              icon: BookOpen,
              onSelect: () => void navigate({ to: '/features' }).catch(() => {}),
            },
            ...(canUndo
              ? [
                  {
                    id: 'hist-undo',
                    group: 'History',
                    label: nextUndoLabel ? `Undo: ${nextUndoLabel}` : 'Undo last edit',
                    icon: Undo2,
                    shortcut: formatShortcutChord('Mod+Z'),
                    onSelect: handleUndo,
                  } satisfies CommandItem,
                ]
              : []),
            ...(canRedo
              ? [
                  {
                    id: 'hist-redo',
                    group: 'History',
                    label: nextRedoLabel ? `Redo: ${nextRedoLabel}` : 'Redo last edit',
                    icon: Redo2,
                    shortcut: formatShortcutChord('Mod+Shift+Z'),
                    onSelect: handleRedo,
                  } satisfies CommandItem,
                ]
              : []),
            ...otherCharts.map(
              (c): CommandItem => ({
                id: `switch-${c.id}`,
                group: 'Switch chart',
                label: c.title,
                description: `${CRAFT_META[c.craft]?.short ?? c.craft} · ${c.width}×${c.height} · ${c.stitches} sts`,
                icon: LayoutGrid,
                keywords: `open chart switch ${c.craft} ${CRAFT_META[c.craft]?.short ?? ''}`,
                onSelect: () => void navigate({ to: '/charts/$chartId', params: { chartId: c.id } }).catch(() => {}),
              }),
            ),
          ];
          return list;
        })()}
      />

      {conflict && (
        <div
          role="alert"
          className="animate-pop fixed top-16 left-1/2 z-[70] flex w-[min(92vw,620px)] -translate-x-1/2 items-start gap-3 rounded-2xl border border-amber-300 bg-[#fff8e6] px-4 py-3 text-[12.5px] text-[#5c4300] shadow-pop"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Concurrent edit detected</p>
            <p className="mt-0.5 leading-snug">{conflict.message}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {conflict.canRetry && (
                <button type="button" onClick={retryOnLatest} className="btn btn-dark px-3 py-1.5 text-[11.5px]">
                  Re-apply my change on latest
                </button>
              )}
              <button type="button" onClick={dismissConflict} className="btn btn-outline px-3 py-1.5 text-[11.5px]">
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SelectionAction({
  icon: Icon,
  label,
  hint,
  onClick,
  disabled,
  danger,
  active,
  showLabel,
}: {
  icon: typeof Copy;
  label: string;
  hint?: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  active?: boolean;
  showLabel?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-tip={showLabel ? undefined : hint ? `${label} · ${hint}` : label}
      title={showLabel ? (hint ? `${label} · ${hint}` : label) : undefined}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        showLabel
          ? 'inline-flex h-8 shrink-0 items-center justify-start gap-1.5 rounded-lg px-2 text-[11.5px] font-semibold whitespace-nowrap transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40 disabled:opacity-35 disabled:cursor-not-allowed'
          : 'qtip qtip-immediate inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40 disabled:opacity-35 disabled:cursor-not-allowed',
        danger
          ? 'text-coral-dark hover:bg-coral-soft'
          : active
            ? 'bg-ink text-cream hover:bg-ink hover:text-cream'
            : 'text-ink-soft hover:bg-white hover:text-ink',
      )}
    >
      <Icon className="h-[17px] w-[17px] shrink-0" strokeWidth={2.1} />
      {showLabel && <span>{label}</span>}
    </button>
  );
}

function ToolbarSep({ vertical }: { vertical: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'shrink-0 bg-line',
        vertical ? 'my-0.5 h-px w-5 max-sm:mx-0.5 max-sm:my-0 max-sm:h-5 max-sm:w-px' : 'mx-0.5 h-5 w-px',
      )}
    />
  );
}

function ArrangeItem({ icon: Icon, label, onClick }: { icon: typeof Copy; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] font-semibold text-ink transition hover:bg-paper cursor-pointer"
    >
      <Icon className="h-4 w-4 shrink-0 text-ink-soft" strokeWidth={2.1} />
      {label}
    </button>
  );
}
