import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast as sonnerToast } from 'sonner';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronUp,
  Eye,
  EyeOff,
  Grid3x3,
  Keyboard,
  Loader2,
  Lock,
  Maximize2,
  Move,
  PanelLeft,
  PanelRight,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Shirt,
  SlidersHorizontal,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  garmentDisplayName,
  type ChartRecord,
  type GarmentLayoutState,
  type GarmentMotifItem,
  type GarmentRecord,
} from '@stitchgrid/core';
import { api } from '@/lib/api';
import {
  applyWarningFix,
  collectGarmentColors,
  composeGarmentStudio,
  computeExpandedGridForMotif,
  computeScaledToFit,
  getSleeveTargetSize,
  hasTopSleeves,
  isTailoredTopGarment,
  makeMotifId,
  resolveGarmentGrid,
  swapGarmentColor,
  type GarmentWarning,
  type GarmentWarningFix,
} from '@/lib/garmentStudio';
import { GarmentLeftRail } from '@/components/garment/GarmentLeftRail';
import {
  DEFAULT_GARMENT_GRID_VIEW,
  GARMENT_MAX_CELL_W,
  GARMENT_MIN_CELL_W,
  GarmentGridCanvas,
  loadGarmentGridView,
  saveGarmentGridView,
  type GarmentCanvasFooterStatus,
  type GarmentGridViewPrefs,
  type GarmentNumberMode,
} from '@/components/garment/GarmentGridCanvas';
import { GarmentRightRail } from '@/components/garment/GarmentRightRail';
import { SpringPopover } from '@/components/SpringPopover';
import { QuickEditMotifModal } from '@/components/garment/QuickEditMotifModal';
import { MotifFitModal } from '@/components/garment/MotifFitModal';
import { ShortcutsHelpDialog } from '@/components/ShortcutsHelpDialog';
import { ResizeHandle } from '@/components/ResizeHandle';
import { garmentShortcutGroups } from '@/lib/shortcuts';
import {
  DEFAULT_BASE_YARNS,
  defaultMittenOptionsForConstruction,
  estimateGarmentYarnWeight,
  loadGarmentConstructions,
  loadGarmentModePrefs,
  loadGarmentTrim,
  loadMittenOptions,
  saveGarmentConstructions,
  saveGarmentModePref,
  saveGarmentTrim,
  saveMittenOptions,
  type BaseYarnSwatch,
  type BeanieConstruction,
  type MittenConstruction,
  type StoredGarmentConstructions,
  type StoredGarmentTrim,
  type StoredMittenOptions,
  type StudioGarmentMode,
} from '@/lib/garmentPrefs';
import { cn } from '@/lib/utils';

const GARMENT_SWITCH_OPTIONS: Array<{ id: StudioGarmentMode; label: string }> = [
  { id: 'beanie', label: 'Beanie' },
  { id: 'sweater', label: 'Sweater' },
  { id: 'mittens', label: 'Mittens' },
  { id: 'free', label: 'Free' },
];

type CanvasPanel = 'body' | 'sleeves';

function buildSleeveViewLayout(layout: GarmentLayoutState): GarmentLayoutState {
  const size = getSleeveTargetSize(layout);
  const sleeveMotifs = layout.motifs.filter((m) => m.panel === 'sleeves');
  const selected = sleeveMotifs.find((m) => m.id === layout.selectedMotifId)?.id ?? null;
  const rowHeightCm = layout.gauge.swatchHeightCm / Math.max(1, layout.gauge.rows);
  const customCuffHeight = layout.measurements?.cuffHeightCm;
  const cuffRows =
    typeof customCuffHeight === 'number' && Number.isFinite(customCuffHeight)
      ? Math.max(0, Math.min(60, Math.round(customCuffHeight / Math.max(0.05, rowHeightCm))))
      : layout.rib.cuffRows;
  return {
    ...layout,
    garment: 'free',
    targetSize: size,
    gridOverrides: { cols: null, rows: null },
    wrapX: false,
    borShiftCols: 0,
    rib: { ...layout.rib, rows: cuffRows },
    motifs: sleeveMotifs,
    selectedMotifId: selected,
  };
}

function buildBodyViewLayout(layout: GarmentLayoutState): GarmentLayoutState {
  const bodyMotifs = layout.motifs.filter((m) => m.panel !== 'sleeves');
  const selected = bodyMotifs.find((m) => m.id === layout.selectedMotifId)?.id ?? null;
  return { ...layout, motifs: bodyMotifs, selectedMotifId: selected };
}

export const EMPTY_PRIMARY_DOC: ChartRecord = {
  id: '__empty__',
  title: 'Garment project',
  craft: 'knitting',
  width: 1,
  height: 1,
  palette: [],
  cells: [[-1]],
  version: 1,
  gauge: null,
  createdAt: '',
  updatedAt: '',
};

const MAX_UNDO = 40;

export interface GarmentStudioWorkspaceProps {
  mode: 'chart' | 'project';
  studioKey: string;
  title: string;
  primaryDoc: ChartRecord;
  initialLayout: GarmentLayoutState;
  initialSaved?: boolean;
  backLink:
    | { kind: 'chart'; chartId: string }
    | { kind: 'home' };
  onPersistLayout: (next: GarmentLayoutState) => Promise<unknown>;
  onRenameTitle?: (nextTitle: string) => Promise<unknown>;
  onSaveAsProject?: (layout: GarmentLayoutState) => Promise<GarmentRecord>;
  onDuplicateProject?: () => Promise<GarmentRecord>;
  onDeleteProject?: () => Promise<unknown>;
}

export function GarmentStudioWorkspace({
  mode,
  studioKey,
  title,
  primaryDoc,
  initialLayout,
  initialSaved = false,
  backLink,
  onPersistLayout,
  onRenameTitle,
  onSaveAsProject,
  onDuplicateProject,
  onDeleteProject,
}: GarmentStudioWorkspaceProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const libraryQuery = useQuery({
    queryKey: ['charts'],
    queryFn: () => api.listCharts(),
  });

  const [layout, setLayout] = useState<GarmentLayoutState>(initialLayout);
  const [titleDraft, setTitleDraft] = useState(title);
  const [editingTitle, setEditingTitle] = useState(false);
  const [sourcesById, setSourcesById] = useState<Record<string, ChartRecord>>(() =>
    primaryDoc.id !== EMPTY_PRIMARY_DOC.id ? { [primaryDoc.id]: primaryDoc } : {},
  );
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    initialSaved ? 'saved' : 'idle',
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingMotifChartId, setLoadingMotifChartId] = useState<string | null>(null);
  const [highlightedWarning, setHighlightedWarning] = useState<GarmentWarning | null>(null);
  const [showLeft, setShowLeft] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [showRight, setShowRight] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : true,
  );
  const [leftWidth, setLeftWidth] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('stitchgrid:garment-left-width'));
      if (Number.isFinite(saved) && saved >= 260 && saved <= 520) return Math.round(saved);
    } catch {
      /* ignore */
    }
    return 344;
  });
  const [rightWidth, setRightWidth] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('stitchgrid:garment-right-width'));
      if (Number.isFinite(saved) && saved >= 250 && saved <= 480) return Math.round(saved);
    } catch {
      /* ignore */
    }
    return 320;
  });
  const updateLeftWidth = useCallback((w: number) => {
    setLeftWidth(w);
    try {
      window.localStorage.setItem('stitchgrid:garment-left-width', String(w));
    } catch {
      /* ignore */
    }
  }, []);
  const updateRightWidth = useCallback((w: number) => {
    setRightWidth(w);
    try {
      window.localStorage.setItem('stitchgrid:garment-right-width', String(w));
    } catch {
      /* ignore */
    }
  }, []);
  const [draggingLeft, setDraggingLeft] = useState(false);
  const [draggingRight, setDraggingRight] = useState(false);
  const [showGuides, setShowGuides] = useState(true);
  const [activePanel, setActivePanel] = useState<CanvasPanel>('body');
  const [showSymbols, setShowSymbols] = useState(false);
  const [loupeEnabled, setLoupeEnabled] = useState(false);
  const [dimBack, setDimBack] = useState(true);
  const [viewMenuOpen, setViewMenuOpen] = useState(false);
  const [gridView, setGridView] = useState<GarmentGridViewPrefs>(() => loadGarmentGridView());
  const updateGridView = useCallback((patch: Partial<GarmentGridViewPrefs>) => {
    setGridView((prev) => {
      const next = { ...prev, ...patch };
      saveGarmentGridView(next);
      return next;
    });
  }, []);
  const [canvasStatus, setCanvasStatus] = useState<GarmentCanvasFooterStatus>({
    hoverInfo: null,
    cellW: 12,
    isBackFocused: false,
  });
  const canvasFitRef = useRef<(() => void) | null>(null);
  const canvasZoomRef = useRef<((delta: number) => void) | null>(null);
  useEffect(() => {
    if (!viewMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewMenuOpen]);
  const [createdChart, setCreatedChart] = useState<ChartRecord | null>(null);
  const [createdProject, setCreatedProject] = useState<GarmentRecord | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editingMotifId, setEditingMotifId] = useState<string | null>(null);
  const lastQuickEditRef = useRef<{
    motif: GarmentMotifItem;
    source: ChartRecord;
    sharedCount: number;
  } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [aiPreviewLayout, setAiPreviewLayout] = useState<GarmentLayoutState | null>(null);
  const [pendingOversizedChart, setPendingOversizedChart] = useState<ChartRecord | null>(null);
  const [dismissedOverflowKey, setDismissedOverflowKey] = useState<string | null>(null);
  const [constructions, setConstructions] = useState<StoredGarmentConstructions>(() =>
    loadGarmentConstructions(studioKey),
  );
  const [trim, setTrim] = useState<StoredGarmentTrim>(() => loadGarmentTrim(studioKey));
  const [mittenOptions, setMittenOptions] = useState<StoredMittenOptions>(() =>
    loadMittenOptions(studioKey, loadGarmentConstructions(studioKey).mittens),
  );

  useEffect(() => {
    const nextConstructions = loadGarmentConstructions(studioKey);
    setConstructions(nextConstructions);
    setTrim(loadGarmentTrim(studioKey));
    setMittenOptions(loadMittenOptions(studioKey, nextConstructions.mittens));
  }, [studioKey]);

  const handleChangeBeanieConstruction = useCallback(
    (next: BeanieConstruction) => {
      setConstructions((prev) => {
        const updated = { ...prev, beanie: next };
        saveGarmentConstructions(studioKey, updated);
        return updated;
      });
    },
    [studioKey],
  );

  const handleChangeMittenConstruction = useCallback(
    (next: MittenConstruction) => {
      setConstructions((prev) => {
        const updated = { ...prev, mittens: next };
        saveGarmentConstructions(studioKey, updated);
        return updated;
      });
      // Sync sensible thumb/finger visibility & default sizes while keeping user colors
      setMittenOptions((prev) => {
        const preset = defaultMittenOptionsForConstruction(next);
        const updated: StoredMittenOptions = {
          ...preset,
          thumbColor: prev.thumbColor,
          fingerColor: prev.fingerColor,
          thumbStartRow: prev.thumbStartRow,
        };
        saveMittenOptions(studioKey, updated);
        return updated;
      });
    },
    [studioKey],
  );

  const handleChangeMittenOptions = useCallback(
    (patch: Partial<StoredMittenOptions>) => {
      setMittenOptions((prev) => {
        const nextTopMode =
          patch.topMode !== undefined
            ? patch.topMode
            : patch.hasFingers !== undefined
              ? patch.hasFingers
                ? 'fingers'
                : prev.topMode === 'fingers'
                  ? 'trim'
                  : prev.topMode
              : prev.topMode;
        const updated: StoredMittenOptions = {
          ...prev,
          ...patch,
          topMode: nextTopMode,
          hasFingers: nextTopMode === 'fingers',
        };
        saveMittenOptions(studioKey, updated);
        return updated;
      });
    },
    [studioKey],
  );

  const handleChangeBrimColor = useCallback(
    (next: string | null) => {
      setTrim((prev) => {
        const updated = { ...prev, brimColor: next ? next.toLowerCase() : null };
        saveGarmentTrim(studioKey, updated);
        return updated;
      });
    },
    [studioKey],
  );

  const handleChangeBeaniePom = useCallback(
    (next: boolean | null) => {
      setTrim((prev) => {
        const updated = { ...prev, beaniePom: next };
        saveGarmentTrim(studioKey, updated);
        return updated;
      });
    },
    [studioKey],
  );

  const handleChangeNeedleSizeMm = useCallback(
    (next: number | null) => {
      setTrim((prev) => {
        const updated = { ...prev, needleSizeMm: next };
        saveGarmentTrim(studioKey, updated);
        return updated;
      });
    },
    [studioKey],
  );

  const effectiveGarment: StudioGarmentMode = layout.garment;

  // Save current garment mode's user preferences whenever they change so switching or reloading keeps them
  useEffect(() => {
    saveGarmentModePref(studioKey, layout.garment, {
      widthCm: layout.targetSize.widthCm,
      heightCm: layout.targetSize.heightCm,
      ribType: layout.rib.type,
      ribRows: layout.rib.rows,
      ribCuffRows: layout.rib.cuffRows,
      ribNeckRows: layout.rib.neckRows,
      wrapX: layout.wrapX,
      brimColor: trim.brimColor,
    });
  }, [
    studioKey,
    layout.garment,
    layout.targetSize.widthCm,
    layout.targetSize.heightCm,
    layout.rib.type,
    layout.rib.rows,
    layout.rib.cuffRows,
    layout.rib.neckRows,
    layout.wrapX,
    trim.brimColor,
  ]);

  const pastRef = useRef<GarmentLayoutState[]>([]);
  const futureRef = useRef<GarmentLayoutState[]>([]);
  const latestLayoutRef = useRef<GarmentLayoutState>(initialLayout);
  const persistRef = useRef(onPersistLayout);
  persistRef.current = onPersistLayout;
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setHistoryTick] = useState(0);

  // Sync title when parent updates
  useEffect(() => {
    if (!editingTitle) setTitleDraft(title);
  }, [title, editingTitle]);

  // Keep primaryDoc fresh in sourcesById
  useEffect(() => {
    if (primaryDoc.id === EMPTY_PRIMARY_DOC.id) return;
    setSourcesById((prev) => ({ ...prev, [primaryDoc.id]: primaryDoc }));
  }, [primaryDoc]);

  // Fetch any secondary motif charts referenced in the layout
  useEffect(() => {
    const missingIds = Array.from(
      new Set(
        layout.motifs
          .map((m) => m.sourceChartId)
          .filter((id) => id !== primaryDoc.id && !sourcesById[id]),
      ),
    );
    if (missingIds.length === 0) return;
    let cancelled = false;
    for (const id of missingIds) {
      api
        .getChart(id)
        .then((rec) => {
          if (!cancelled) setSourcesById((prev) => ({ ...prev, [id]: rec }));
        })
        .catch(() => {
          /* ignore deleted motif sources; user can remove them from stack */
        });
    }
    return () => {
      cancelled = true;
    };
  }, [layout.motifs, primaryDoc.id, sourcesById]);

  const saveMutation = useMutation({
    mutationFn: (next: GarmentLayoutState) => persistRef.current(next),
    onMutate: () => {
      setSaveStatus('saving');
      setSaveError(null);
    },
    onSuccess: () => {
      setSaveStatus('saved');
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Could not save layout';
      setSaveStatus('error');
      setSaveError(msg);
      sonnerToast.error(msg);
    },
  });

  const scheduleSave = useCallback(
    (next: GarmentLayoutState, debounceMs = 600) => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (debounceMs <= 0) {
        saveMutation.mutate(next);
        return;
      }
      setSaveStatus('saving');
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        saveMutation.mutate(latestLayoutRef.current);
      }, debounceMs);
    },
    [saveMutation],
  );

  // Flush pending save on unmount
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void persistRef.current(latestLayoutRef.current).catch(() => {});
      }
    };
  }, [studioKey]);

  const pushHistory = useCallback((snapshot: GarmentLayoutState) => {
    pastRef.current.push(snapshot);
    if (pastRef.current.length > MAX_UNDO) pastRef.current.shift();
    futureRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const commitLayout = useCallback(
    (next: GarmentLayoutState, opts?: { recordHistory?: boolean; debounceMs?: number }) => {
      const prev = latestLayoutRef.current;
      if (opts?.recordHistory !== false) pushHistory(prev);
      latestLayoutRef.current = next;
      setLayout(next);
      setAiPreviewLayout(null);
      scheduleSave(next, opts?.debounceMs ?? 600);
    },
    [pushHistory, scheduleSave],
  );

  const handleUndo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current.push(latestLayoutRef.current);
    latestLayoutRef.current = prev;
    setLayout(prev);
    setHistoryTick((t) => t + 1);
    scheduleSave(prev, 250);
  }, [scheduleSave]);

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(latestLayoutRef.current);
    latestLayoutRef.current = next;
    setLayout(next);
    setHistoryTick((t) => t + 1);
    scheduleSave(next, 250);
  }, [scheduleSave]);

  const garmentReturnPath = useMemo(() => {
    if (studioKey.startsWith('project:')) return `/garments/${studioKey.slice('project:'.length)}`;
    if (studioKey.startsWith('chart:')) return `/garment/${studioKey.slice('chart:'.length)}`;
    return null;
  }, [studioKey]);

  const handleOpenMotifInChart = useCallback(
    (motifId: string) => {
      const target = latestLayoutRef.current.motifs.find((m) => m.id === motifId);
      if (!target) return;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        void persistRef.current(latestLayoutRef.current).catch(() => {});
      }
      void navigate({
        to: '/charts/$chartId',
        params: { chartId: target.sourceChartId },
        search: garmentReturnPath ? { returnTo: garmentReturnPath } : {},
      }).catch(() => {});
    },
    [navigate, garmentReturnPath],
  );

  // Full keyboard shortcuts for Garment Studio
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Allow help dialog / modal editors to own Escape and keys while open
      if (editingMotifId || pendingOversizedChart) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      const isInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key === '/') {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (isInput) return;
      if (e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      if (helpOpen) return;
      if (document.querySelector('[role="dialog"], [aria-modal="true"]')) return;

      const key = e.key.toLowerCase();
      const cur = latestLayoutRef.current;

      if (e.metaKey || e.ctrlKey) {
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
          return;
        }
        if (key === 'y') {
          e.preventDefault();
          handleRedo();
          return;
        }
        if (key === 's') {
          e.preventDefault();
          scheduleSave(cur, 0);
          return;
        }
        if (key === 'd' && cur.selectedMotifId) {
          e.preventDefault();
          const srcMotif = cur.motifs.find((m) => m.id === cur.selectedMotifId);
          if (srcMotif) {
            const copy: GarmentMotifItem = {
              ...srcMotif,
              id: makeMotifId(),
              label: `${srcMotif.label} copy`,
              col: srcMotif.col + 3,
              row: srcMotif.row + 2,
              locked: false,
              presetZone: 'custom',
              colorMap: { ...(srcMotif.colorMap ?? {}) },
            };
            commitLayout({ ...cur, motifs: [...cur.motifs, copy], selectedMotifId: copy.id });
          }
          return;
        }
        return;
      }

      if (e.altKey) return;

      if (e.key === 'Escape') {
        if (cur.selectedMotifId) {
          commitLayout({ ...cur, selectedMotifId: null }, { recordHistory: false, debounceMs: 0 });
        }
        return;
      }

      // Panel toggles & garment switcher
      if (key === 'm') {
        e.preventDefault();
        setShowLeft((v) => !v);
        return;
      }
      if (key === 'p') {
        e.preventDefault();
        setShowRight((v) => !v);
        return;
      }
      if (key === 'b' && cur.wrapX) {
        e.preventDefault();
        const grid = resolveGarmentGrid(cur);
        const half = Math.max(1, Math.round(grid.cols / 2));
        const nextShift = cur.borShiftCols === 0 ? half : 0;
        commitLayout({ ...cur, borShiftCols: nextShift }, { recordHistory: false, debounceMs: 200 });
        return;
      }
      if (key === '1' || key === '2' || key === '3' || key === '4') {
        const modeByKey: Record<string, StudioGarmentMode> = {
          '1': 'beanie',
          '2': 'sweater',
          '3': 'mittens',
          '4': 'free',
        };
        const targetMode = modeByKey[key]!;
        if (cur.garment !== targetMode) {
          e.preventDefault();
          const btn = document.querySelector<HTMLButtonElement>(`[data-garment-mode="${targetMode}"]`);
          btn?.click();
        }
        return;
      }

      // Cycle selected motif
      if ((e.key === '[' || e.key === ']') && cur.motifs.length > 0) {
        e.preventDefault();
        const idx = cur.motifs.findIndex((m) => m.id === cur.selectedMotifId);
        const nextIdx =
          idx < 0
            ? 0
            : e.key === ']'
              ? (idx + 1) % cur.motifs.length
              : (idx - 1 + cur.motifs.length) % cur.motifs.length;
        commitLayout({ ...cur, selectedMotifId: cur.motifs[nextIdx]!.id }, { recordHistory: false, debounceMs: 250 });
        return;
      }

      if (!cur.selectedMotifId) return;
      const sel = cur.motifs.find((m) => m.id === cur.selectedMotifId);
      if (!sel) return;

      if (key === 'e' && e.shiftKey) {
        e.preventDefault();
        handleOpenMotifInChart(sel.id);
        return;
      }
      if (key === 'e') {
        e.preventDefault();
        setEditingMotifId(sel.id);
        return;
      }
      if (key === 'l') {
        e.preventDefault();
        commitLayout({
          ...cur,
          motifs: cur.motifs.map((m) => (m.id === sel.id ? { ...m, locked: !m.locked } : m)),
        });
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const nextMotifs = cur.motifs.filter((m) => m.id !== sel.id);
        commitLayout({
          ...cur,
          motifs: nextMotifs,
          selectedMotifId: nextMotifs[nextMotifs.length - 1]?.id ?? null,
        });
        return;
      }
      if (sel.locked) return;
      if (key === 'h') {
        e.preventDefault();
        commitLayout({
          ...cur,
          motifs: cur.motifs.map((m) => (m.id === sel.id ? { ...m, flipX: !m.flipX } : m)),
        });
        return;
      }
      if (key === 'v') {
        e.preventDefault();
        commitLayout({
          ...cur,
          motifs: cur.motifs.map((m) => (m.id === sel.id ? { ...m, flipY: !m.flipY } : m)),
        });
        return;
      }

      const step = e.shiftKey ? 5 : 1;
      let dRow = 0;
      let dCol = 0;
      if (e.key === 'ArrowLeft') dCol = -step;
      else if (e.key === 'ArrowRight') dCol = step;
      else if (e.key === 'ArrowUp') dRow = -step;
      else if (e.key === 'ArrowDown') dRow = step;
      else return;
      e.preventDefault();
      const grid = resolveGarmentGrid(cur);
      const rawCol = sel.col + dCol;
      const nextCol = cur.wrapX ? ((rawCol % grid.cols) + grid.cols) % grid.cols : rawCol;
      commitLayout({
        ...cur,
        motifs: cur.motifs.map((m) =>
          m.id === sel.id ? { ...m, row: sel.row + dRow, col: nextCol, presetZone: 'custom' } : m,
        ),
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitLayout, handleUndo, handleRedo, scheduleSave, handleOpenMotifInChart, editingMotifId, pendingOversizedChart, helpOpen]);

  const isTopGarment = isTailoredTopGarment(effectiveGarment);
  const sleevesEnabled = hasTopSleeves(layout);
  const activeCanvasPanel: CanvasPanel = isTopGarment && sleevesEnabled ? activePanel : 'body';
  const bodyViewLayout = useMemo(() => buildBodyViewLayout(layout), [layout]);
  const sleeveViewLayout = useMemo(() => buildSleeveViewLayout(layout), [layout]);
  const composed = useMemo(
    () => composeGarmentStudio(bodyViewLayout, primaryDoc, sourcesById),
    [bodyViewLayout, primaryDoc, sourcesById],
  );
  const sleeveComposed = useMemo(
    () => composeGarmentStudio(sleeveViewLayout, primaryDoc, sourcesById),
    [sleeveViewLayout, primaryDoc, sourcesById],
  );

  const aiPanelLayout = useMemo(
    () =>
      aiPreviewLayout
        ? activeCanvasPanel === 'sleeves'
          ? buildSleeveViewLayout(aiPreviewLayout)
          : buildBodyViewLayout(aiPreviewLayout)
        : null,
    [aiPreviewLayout, activeCanvasPanel],
  );
  const displayComposed = useMemo(
    () =>
      aiPreviewLayout
        ? composeGarmentStudio(aiPanelLayout ?? buildBodyViewLayout(aiPreviewLayout), primaryDoc, sourcesById)
        : composed,
    [aiPreviewLayout, aiPanelLayout, primaryDoc, sourcesById, composed],
  );
  const canvasLayout = aiPanelLayout ?? (activeCanvasPanel === 'sleeves' ? sleeveViewLayout : bodyViewLayout);
  const canvasComposed = aiPreviewLayout ? displayComposed : activeCanvasPanel === 'sleeves' ? sleeveComposed : composed;
  const legacyBrimColor = trim.brimColor?.toLowerCase() ?? null;
  const partColors = layout.partColors ?? { hem: null, cuff: null, neck: null };
  const hemColor = partColors.hem ?? legacyBrimColor;
  const cuffColor = partColors.cuff ?? legacyBrimColor;

  const garmentColors = useMemo(
    () => collectGarmentColors(layout, primaryDoc, sourcesById),
    [layout, primaryDoc, sourcesById],
  );

  const weightEstimate = useMemo(
    () =>
      estimateGarmentYarnWeight({
        garmentMode: layout.garment,
        sleeveStyle: layout.sleeveStyle,
        sweaterFrontStyle: layout.sweater.frontStyle,
        swatchWidthCm: layout.gauge.swatchWidthCm,
        swatchHeightCm: layout.gauge.swatchHeightCm,
        swatchWeightG: layout.swatchWeightG,
        actualWidthCm: composed.grid.actualWidthCm,
        actualHeightCm: composed.grid.actualHeightCm,
        doc: composed.doc,
      }),
    [layout, composed],
  );

  const handlePatchLayout = useCallback(
    (patch: Partial<GarmentLayoutState>) => {
      const cur = latestLayoutRef.current;
      if (patch.sleeveStyle === 'sleeveless') setActivePanel('body');
      commitLayout({ ...cur, ...patch });
    },
    [commitLayout],
  );

  const handleSelectMotif = useCallback(
    (id: string | null) => {
      const cur = latestLayoutRef.current;
      const target = id ? cur.motifs.find((m) => m.id === id) : null;
      if (target && hasTopSleeves(cur)) {
        setActivePanel(target.panel === 'sleeves' ? 'sleeves' : 'body');
      }
      handlePatchLayout({ selectedMotifId: id });
    },
    [handlePatchLayout],
  );

  const handleSwapGarmentColor = useCallback(
    (fromHex: string, toHex: string) => {
      const cur = latestLayoutRef.current;
      const next = swapGarmentColor(cur, primaryDoc, sourcesById, fromHex, toHex);
      if (next !== cur) commitLayout(next);
    },
    [primaryDoc, sourcesById, commitLayout],
  );
  void garmentColors;
  void handleSwapGarmentColor;

  const handleSwitchGarment = useCallback(
    (nextMode: StudioGarmentMode) => {
      const cur = latestLayoutRef.current;
      if (cur.garment === nextMode) return;

      // Save the outgoing mode's exact selections first
      saveGarmentModePref(studioKey, cur.garment, {
        widthCm: cur.targetSize.widthCm,
        heightCm: cur.targetSize.heightCm,
        ribType: cur.rib.type,
        ribRows: cur.rib.rows,
        ribCuffRows: cur.rib.cuffRows,
        ribNeckRows: cur.rib.neckRows,
        wrapX: cur.wrapX,
        brimColor: trim.brimColor,
      });

      const saved = loadGarmentModePrefs(studioKey)[nextMode];

      if (saved && typeof saved.brimColor !== 'undefined') {
        setTrim((prev) => {
          const updated = { ...prev, brimColor: saved.brimColor ?? null };
          saveGarmentTrim(studioKey, updated);
          return updated;
        });
      }

      if (nextMode === 'beanie') {
        commitLayout({
          ...cur,
          garment: 'beanie',
          targetSize: {
            widthCm: saved?.widthCm && saved.widthCm > 0 ? saved.widthCm : 54,
            heightCm: saved?.heightCm && saved.heightCm > 0 ? saved.heightCm : 22,
          },
          gridOverrides: { cols: null, rows: null },
          rib: {
            type: saved?.ribType ?? '2x2',
            rows: typeof saved?.ribRows === 'number' ? saved.ribRows : 10,
            cuffRows: 0,
            neckRows: 0,
          },
          wrapX: typeof saved?.wrapX === 'boolean' ? saved.wrapX : true,
          borShiftCols: 0,
        });
      } else if (nextMode === 'sweater') {
        commitLayout({
          ...cur,
          garment: nextMode,
          targetSize: {
            widthCm: saved?.widthCm && saved.widthCm > 0 ? saved.widthCm : 52,
            heightCm: saved?.heightCm && saved.heightCm > 0 ? saved.heightCm : 62,
          },
          gridOverrides: { cols: null, rows: null },
          rib: {
            type: saved?.ribType ?? '1x1',
            rows: typeof saved?.ribRows === 'number' ? saved.ribRows : 12,
            cuffRows: typeof saved?.ribCuffRows === 'number' ? saved.ribCuffRows : 10,
            neckRows: typeof saved?.ribNeckRows === 'number' ? saved.ribNeckRows : 4,
          },
          wrapX: typeof saved?.wrapX === 'boolean' ? saved.wrapX : false,
          borShiftCols: 0,
        });
      } else if (nextMode === 'mittens') {
        commitLayout({
          ...cur,
          garment: 'mittens',
          targetSize: {
            widthCm: saved?.widthCm && saved.widthCm > 0 ? saved.widthCm : 21,
            heightCm: saved?.heightCm && saved.heightCm > 0 ? saved.heightCm : 21,
          },
          gridOverrides: { cols: null, rows: null },
          rib: {
            type: saved?.ribType ?? '1x1',
            rows: typeof saved?.ribRows === 'number' ? saved.ribRows : 8,
            cuffRows: typeof saved?.ribCuffRows === 'number' ? saved.ribCuffRows : 8,
            neckRows: typeof saved?.ribNeckRows === 'number' ? saved.ribNeckRows : 0,
          },
          wrapX: typeof saved?.wrapX === 'boolean' ? saved.wrapX : true,
          borShiftCols: 0,
        });
      } else {
        commitLayout({
          ...cur,
          garment: 'free',
          targetSize:
            saved?.widthCm && saved.widthCm > 0 && saved?.heightCm && saved.heightCm > 0
              ? { widthCm: saved.widthCm, heightCm: saved.heightCm }
              : cur.targetSize.widthCm > 0 && cur.targetSize.heightCm > 0
                ? cur.targetSize
                : { widthCm: 40, heightCm: 40 },
          rib: {
            type: saved?.ribType ?? cur.rib.type,
            rows: typeof saved?.ribRows === 'number' ? saved.ribRows : cur.rib.rows,
            cuffRows: typeof saved?.ribCuffRows === 'number' ? saved.ribCuffRows : cur.rib.cuffRows,
            neckRows: typeof saved?.ribNeckRows === 'number' ? saved.ribNeckRows : cur.rib.neckRows,
          },
          wrapX: typeof saved?.wrapX === 'boolean' ? saved.wrapX : false,
          borShiftCols: 0,
        });
      }
      setActivePanel('body');
      setHighlightedWarning(null);
    },
    [commitLayout, studioKey, trim.brimColor],
  );

  const handleChangeSwatchWeightG = useCallback(
    (g: number | null) => {
      const cur = latestLayoutRef.current;
      commitLayout({ ...cur, swatchWeightG: g });
    },
    [commitLayout],
  );

  const handleAddBaseYarn = useCallback(
    (swatch: { hex: string; label: string }) => {
      const cur = latestLayoutRef.current;
      const hex = swatch.hex.toLowerCase();
      if (cur.baseYarnSwatches.some((s) => s.hex.toLowerCase() === hex)) return;
      const nextSwatches: BaseYarnSwatch[] = [
        ...cur.baseYarnSwatches,
        { id: `y-${hex.slice(1)}-${Date.now().toString(36)}`, label: swatch.label, hex },
      ];
      commitLayout({ ...cur, baseYarnSwatches: nextSwatches, baseYarnHex: hex });
    },
    [commitLayout],
  );

  const handleRemoveBaseYarn = useCallback(
    (id: string) => {
      const cur = latestLayoutRef.current;
      if (cur.baseYarnSwatches.length <= 1) return;
      const removed = cur.baseYarnSwatches.find((s) => s.id === id);
      const nextSwatches = cur.baseYarnSwatches.filter((s) => s.id !== id);
      const nextHex =
        removed && cur.baseYarnHex.toLowerCase() === removed.hex.toLowerCase() && nextSwatches[0]
          ? nextSwatches[0].hex
          : cur.baseYarnHex;
      commitLayout({ ...cur, baseYarnSwatches: nextSwatches, baseYarnHex: nextHex });
    },
    [commitLayout],
  );

  const handleResetBaseYarns = useCallback(() => {
    const cur = latestLayoutRef.current;
    commitLayout({ ...cur, baseYarnSwatches: DEFAULT_BASE_YARNS.map((s) => ({ ...s })) });
  }, [commitLayout]);

  const handleBeginDrag = useCallback(() => {
    pushHistory(latestLayoutRef.current);
  }, [pushHistory]);

  const handleUpdateMotif = useCallback(
    (id: string, patch: Partial<GarmentMotifItem>, commit = true) => {
      const cur = latestLayoutRef.current;
      const next: GarmentLayoutState = {
        ...cur,
        motifs: cur.motifs.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      };
      if (!commit) {
        latestLayoutRef.current = next;
        setLayout(next);
        return;
      }
      if (Object.keys(patch).length === 0) {
        scheduleSave(next, 250);
        return;
      }
      commitLayout(next);
    },
    [commitLayout, scheduleSave],
  );

  const placeMotifFromChart = useCallback(
    (
      src: ChartRecord,
      opts?: { widthStitches?: number; heightRounds?: number; expandGrid?: { cols: number; rows: number } },
    ) => {
      const cur = latestLayoutRef.current;
      const baseLayout: GarmentLayoutState = opts?.expandGrid
        ? { ...cur, gridOverrides: { cols: opts.expandGrid.cols, rows: opts.expandGrid.rows } }
        : cur;
      const panelActive = activeCanvasPanel === 'sleeves' && hasTopSleeves(cur);
      const panelLayout = panelActive ? buildSleeveViewLayout(baseLayout) : buildBodyViewLayout(baseLayout);
      const grid = resolveGarmentGrid(panelLayout);
      const w = Math.max(1, opts?.widthStitches ?? src.width);
      const h = Math.max(1, opts?.heightRounds ?? src.height);
      const usableBottom = Math.max(1, grid.rows - panelLayout.rib.rows);
      const offset = (cur.motifs.length % 4) * (w <= grid.cols - 6 ? 3 : 0);
      const item: GarmentMotifItem = {
        id: makeMotifId(),
        sourceChartId: src.id,
        label: src.title,
        visible: true,
        locked: false,
        col: Math.round((grid.cols - w) / 2) + offset,
        row: Math.max(0, Math.round((usableBottom - h) / 2)),
        widthStitches: w,
        heightRounds: h,
        lockAspect: true,
        repeatX: 1,
        gapCols: 2,
        presetZone: 'custom',
        flipX: false,
        flipY: false,
        colorMap: {},
        panel: panelActive ? 'sleeves' : 'body',
      };
      setSourcesById((prev) => ({ ...prev, [src.id]: src }));
      commitLayout({ ...baseLayout, motifs: [...baseLayout.motifs, item], selectedMotifId: item.id });
    },
    [activeCanvasPanel, commitLayout],
  );

  const addMotifFromChart = useCallback(
    (src: ChartRecord) => {
      const cur = latestLayoutRef.current;
      const panelActive = activeCanvasPanel === 'sleeves' && hasTopSleeves(cur);
      const panelLayout = panelActive ? buildSleeveViewLayout(cur) : buildBodyViewLayout(cur);
      const grid = resolveGarmentGrid(panelLayout);
      const usableRows = Math.max(1, grid.rows - Math.max(0, panelLayout.rib.rows));
      // Never silently shrink the user's motif: ask explicitly when it exceeds garment capacity
      if (src.width > grid.cols || src.height > usableRows) {
        setPendingOversizedChart(src);
        return;
      }
      placeMotifFromChart(src);
    },
    [activeCanvasPanel, placeMotifFromChart],
  );

  const handleAddLibraryChart = useCallback(
    async (id: string) => {
      const cached = sourcesById[id];
      if (cached) {
        addMotifFromChart(cached);
        return;
      }
      setLoadingMotifChartId(id);
      try {
        const rec = await api.getChart(id);
        addMotifFromChart(rec);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not load chart motif.';
        setCreateError(msg);
        sonnerToast.error(msg);
      } finally {
        setLoadingMotifChartId(null);
      }
    },
    [sourcesById, addMotifFromChart],
  );

  const handleDuplicateMotif = useCallback(
    (id: string) => {
      const cur = latestLayoutRef.current;
      const target = cur.motifs.find((m) => m.id === id);
      if (!target) return;
      const copy: GarmentMotifItem = {
        ...target,
        id: makeMotifId(),
        label: `${target.label} copy`,
        col: target.col + 3,
        row: target.row + 2,
        locked: false,
        presetZone: 'custom',
        colorMap: { ...(target.colorMap ?? {}) },
      };
      commitLayout({ ...cur, motifs: [...cur.motifs, copy], selectedMotifId: copy.id });
    },
    [commitLayout],
  );

  const handleDeleteMotif = useCallback(
    (id: string) => {
      const cur = latestLayoutRef.current;
      const nextMotifs = cur.motifs.filter((m) => m.id !== id);
      commitLayout({
        ...cur,
        motifs: nextMotifs,
        selectedMotifId:
          cur.selectedMotifId === id ? (nextMotifs[nextMotifs.length - 1]?.id ?? null) : cur.selectedMotifId,
      });
    },
    [commitLayout],
  );

  const handleReorderMotif = useCallback(
    (id: string, dir: 'up' | 'down') => {
      const cur = latestLayoutRef.current;
      const idx = cur.motifs.findIndex((m) => m.id === id);
      if (idx < 0) return;
      const swap = dir === 'up' ? idx + 1 : idx - 1;
      if (swap < 0 || swap >= cur.motifs.length) return;
      const next = [...cur.motifs];
      [next[idx], next[swap]] = [next[swap]!, next[idx]!];
      commitLayout({ ...cur, motifs: next });
    },
    [commitLayout],
  );

  const handleApplyFix = useCallback(
    (fix: GarmentWarningFix) => {
      const cur = latestLayoutRef.current;
      commitLayout(applyWarningFix(cur, composed.grid, fix));
      setHighlightedWarning(null);
    },
    [composed.grid, commitLayout],
  );

  const handleSavedSource = useCallback(
    (updated: ChartRecord) => {
      setSourcesById((prev) => ({ ...prev, [updated.id]: updated }));
      queryClient.setQueryData(['chart', updated.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['charts'] });
      setEditingMotifId(null);
      sonnerToast.success(`Updated motif "${updated.title}"`);
    },
    [queryClient],
  );

  const handleSavedCopy = useCallback(
    (motifId: string, created: ChartRecord) => {
      setSourcesById((prev) => ({ ...prev, [created.id]: created }));
      queryClient.setQueryData(['chart', created.id], created);
      void queryClient.invalidateQueries({ queryKey: ['charts'] });
      const cur = latestLayoutRef.current;
      commitLayout({
        ...cur,
        motifs: cur.motifs.map((m) =>
          m.id === motifId ? { ...m, sourceChartId: created.id, label: created.title } : m,
        ),
      });
      setEditingMotifId(null);
      sonnerToast.success(`Saved motif copy "${created.title}"`);
    },
    [queryClient, commitLayout],
  );

  const commitTitleRename = async () => {
    setEditingTitle(false);
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === title || !onRenameTitle) {
      setTitleDraft(title);
      return;
    }
    try {
      setSaveStatus('saving');
      await onRenameTitle(trimmed);
      setSaveStatus('saved');
      sonnerToast.success(`Renamed to "${trimmed}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not rename';
      setTitleDraft(title);
      setSaveStatus('error');
      setSaveError(msg);
      sonnerToast.error(msg);
    }
  };

  void onSaveAsProject;
  void onDuplicateProject;
  void onDeleteProject;
  void setCreatedChart;
  void setCreatedProject;
  void setCreateError;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#f4f5f7] text-[#161e24]">
      {/* Top Bar */}
      <header className="relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e7ec] bg-white px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {backLink.kind === 'chart' ? (
            <Link
              to="/charts/$chartId"
              params={{ chartId: backLink.chartId }}
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[#22736c] px-3 text-[12.5px] font-bold text-white shadow-[0_2px_0_#16554e] transition hover:bg-[#1b5c56] active:translate-y-[1px] whitespace-nowrap"
              title="Back to chart editor"
              aria-label="Back to chart editor"
            >
              <ChevronLeft className="h-[18px] w-[18px] -ml-1 shrink-0" strokeWidth={2.6} />
              <span className="hidden sm:inline">Chart</span>
            </Link>
          ) : (
            <Link
              to="/"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-[#161e24] px-3 text-[12.5px] font-bold text-white shadow-[0_2px_0_#0b1116] transition hover:bg-[#232f38] active:translate-y-[1px] whitespace-nowrap"
              title="Back to studio"
              aria-label="Back to studio"
            >
              <ChevronLeft className="h-[18px] w-[18px] -ml-1 shrink-0" strokeWidth={2.6} />
              <span className="hidden sm:inline">Studio</span>
            </Link>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Shirt className="hidden h-4 w-4 shrink-0 text-[#22736c] sm:block" />
              {mode === 'project' && onRenameTitle && editingTitle ? (
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value.slice(0, 80))}
                  onBlur={() => void commitTitleRename()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void commitTitleRename();
                    if (e.key === 'Escape') {
                      setTitleDraft(title);
                      setEditingTitle(false);
                    }
                  }}
                  autoFocus
                  maxLength={80}
                  aria-label="Garment project title"
                  className="w-44 rounded-md border border-[#22736c] bg-white px-2 py-0.5 text-[14px] font-semibold text-[#161e24] outline-none ring-2 ring-[#22736c]/15 sm:w-60"
                />
              ) : mode === 'project' && onRenameTitle ? (
                <button
                  type="button"
                  onClick={() => setEditingTitle(true)}
                  className="truncate rounded px-1 -ml-1 text-left text-[15px] font-semibold leading-tight tracking-[-0.01em] text-[#161e24] transition hover:bg-[#f2f4f7]"
                  title="Click to rename garment project"
                >
                  {title}
                </button>
              ) : (
                <h1 className="truncate text-[15px] font-semibold leading-tight tracking-[-0.01em] text-[#161e24]">
                  {title}
                </h1>
              )}
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-[#667085] whitespace-nowrap">
              <span>{mode === 'project' ? 'Garment Project' : 'Garment Studio'}</span>
              <span aria-hidden="true">·</span>
              <span
                className={cn(
                  saveStatus === 'error'
                    ? 'font-semibold text-[#b43d22]'
                    : saveStatus === 'saved'
                      ? 'text-[#22736c]'
                      : '',
                )}
              >
                {saveStatus === 'saving'
                  ? 'Saving…'
                  : saveStatus === 'error'
                    ? saveError || 'Save failed'
                    : saveStatus === 'saved'
                      ? 'Saved'
                      : 'Ready'}
              </span>
            </p>
          </div>
          {/* Undo / Redo right after garment name with larger icons */}
          <div className="ml-1 hidden shrink-0 items-center gap-0.5 rounded-xl border border-[#dce1e8] bg-white p-0.5 sm:inline-flex" role="group" aria-label="History">
            <button
              type="button"
              onClick={handleUndo}
              disabled={pastRef.current.length === 0}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#161e24] transition hover:bg-[#f2f4f7] disabled:cursor-not-allowed disabled:opacity-30"
              title="Undo (⌘Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-[18px] w-[18px]" strokeWidth={2.25} />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={futureRef.current.length === 0}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#161e24] transition hover:bg-[#f2f4f7] disabled:cursor-not-allowed disabled:opacity-30"
              title="Redo (⌘⇧Z)"
              aria-label="Redo"
            >
              <Redo2 className="h-[18px] w-[18px]" strokeWidth={2.25} />
            </button>
          </div>
        </div>

        {/* Center Garment Switcher */}
        <div
          className="flex rounded-lg border border-[#e4e7ec] bg-[#eef0f3] p-0.5"
          role="group"
          aria-label="Garment type"
        >
          {GARMENT_SWITCH_OPTIONS.map((g, idx) => (
            <button
              key={g.id}
              type="button"
              data-garment-mode={g.id}
              onClick={() => handleSwitchGarment(g.id)}
              aria-pressed={effectiveGarment === g.id}
              title={`Switch to ${g.label} (${idx + 1})`}
              className={cn(
                'rounded-md px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap',
                effectiveGarment === g.id
                  ? 'bg-white text-[#161e24] shadow-[0_1px_2px_rgba(16,24,40,0.08)]'
                  : 'text-[#667085] hover:text-[#161e24]',
              )}
            >
              {g.label}
            </button>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLeft((v) => !v)}
            className={cn(
              'inline-flex h-8 w-8 items-center justify-center rounded-lg border transition',
              showLeft
                ? 'border-[#cbd2dc] bg-[#f2f4f7] text-[#161e24]'
                : 'border-[#e4e7ec] bg-white text-[#667085] hover:bg-[#f6f7f9] hover:text-[#161e24]',
            )}
            title="Toggle setup & motifs rail (M)"
            aria-label="Toggle setup panel"
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowRight((v) => !v)}
            className={cn(
              'inline-flex h-8 w-8 items-center justify-center rounded-lg border transition',
              showRight
                ? 'border-[#cbd2dc] bg-[#f2f4f7] text-[#161e24]'
                : 'border-[#e4e7ec] bg-white text-[#667085] hover:bg-[#f6f7f9] hover:text-[#161e24]',
            )}
            title="Toggle knit preview & checks (P)"
            aria-label="Toggle preview and checks panel"
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => saveMutation.mutate(layout)}
            disabled={saveMutation.isPending}
            className="btn btn-dark h-9 shrink-0 px-3.5 py-0 text-[12.5px] shadow-[0_3px_0_#0a1517] disabled:opacity-50 whitespace-nowrap"
            title="Save layout now (⌘S)"
          >
            {saveMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            <span>{saveMutation.isPending ? 'Saving…' : 'Save'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Mobile backdrop for left rail */}
        <div
          className={cn(
            'fixed inset-0 top-14 z-10 bg-ink/20 backdrop-blur-[1px] transition-opacity duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] lg:hidden',
            showLeft ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          onClick={() => setShowLeft(false)}
          aria-hidden="true"
        />
        {/* Left Sidebar with smooth slide transition */}
        <div
          style={{ width: showLeft ? leftWidth : 0 }}
          aria-hidden={!showLeft}
          className={cn(
            'fixed inset-y-0 top-14 left-0 z-20 h-[calc(100%-3.5rem)] max-w-[90vw] overflow-hidden lg:static lg:top-auto lg:z-auto lg:h-full lg:max-w-none lg:shrink-0',
            draggingLeft ? 'transition-none' : 'transition-[width,opacity,transform] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
            showLeft
              ? 'translate-x-0 opacity-100 shadow-pop lg:shadow-none'
              : 'pointer-events-none -translate-x-full opacity-0 lg:translate-x-0',
          )}
        >
          <div
            style={{ width: leftWidth }}
            className={cn(
              'h-full max-w-[90vw] lg:max-w-none',
              draggingLeft ? 'transition-none' : 'transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
              showLeft ? 'lg:translate-x-0' : 'lg:-translate-x-4',
            )}
          >
            <GarmentLeftRail
              width={leftWidth}
              layout={layout}
              garmentMode={effectiveGarment}
              grid={composed.grid}
              primaryDoc={primaryDoc}
              sourcesById={sourcesById}
              libraryCharts={libraryQuery.data?.charts ?? []}
              loadingMotifChartId={loadingMotifChartId}
              swatchWeightG={layout.swatchWeightG}
              onChangeSwatchWeightG={handleChangeSwatchWeightG}
              weightEstimate={weightEstimate}
              onPatchLayout={handlePatchLayout}
              onUpdateMotif={handleUpdateMotif}
              onSelectMotif={handleSelectMotif}
              activePanel={activeCanvasPanel}
              onAddCurrentChart={() => addMotifFromChart(primaryDoc)}
              onAddLibraryChart={(id) => void handleAddLibraryChart(id)}
              onDuplicateMotif={handleDuplicateMotif}
              onDeleteMotif={handleDeleteMotif}
              onReorderMotif={handleReorderMotif}
              onEditMotif={(id) => setEditingMotifId(id)}
              onOpenMotifInChart={handleOpenMotifInChart}
              hasPrimaryChart={primaryDoc.id !== EMPTY_PRIMARY_DOC.id}
              baseYarns={layout.baseYarnSwatches}
              onAddBaseYarn={handleAddBaseYarn}
              onRemoveBaseYarn={handleRemoveBaseYarn}
              onResetBaseYarns={handleResetBaseYarns}
              beanieConstruction={constructions.beanie}
              mittenConstruction={constructions.mittens}
              mittenOptions={mittenOptions}
              onChangeBeanieConstruction={handleChangeBeanieConstruction}
              onChangeMittenConstruction={handleChangeMittenConstruction}
              onChangeMittenOptions={handleChangeMittenOptions}
              brimColor={trim.brimColor}
              beaniePom={trim.beaniePom}
              needleSizeMm={trim.needleSizeMm}
              onChangeBrimColor={handleChangeBrimColor}
              onChangeBeaniePom={handleChangeBeaniePom}
              onChangeNeedleSizeMm={handleChangeNeedleSizeMm}
              dimBack={dimBack}
              onToggleDimBack={() => setDimBack((v) => !v)}
            />
          </div>
        </div>
        {showLeft && (
          <ResizeHandle
            side="right"
            width={leftWidth}
            minWidth={260}
            maxWidth={520}
            defaultWidth={344}
            onWidthChange={updateLeftWidth}
            onDraggingChange={setDraggingLeft}
            label="Resize setup & motifs panel"
          />
        )}

        <div className="relative flex min-w-0 flex-1 flex-col">
          {(() => {
            const activeOverflows = (displayComposed.overflows ?? []).filter((o) => o.exceedsSize);
            if (activeOverflows.length === 0) return null;
            const ov = activeOverflows[0]!;
            const ovKey = `${ov.motifId}|${ov.widthStitches}x${ov.heightRounds}|${displayComposed.grid.cols}x${displayComposed.grid.rows}|${effectiveGarment}`;
            if (dismissedOverflowKey === ovKey) return null;
            const expanded = computeExpandedGridForMotif(layout, composed.grid, ov.widthStitches, ov.heightRounds);
            const scaled = computeScaledToFit(
              ov.widthStitches,
              ov.heightRounds,
              composed.grid.cols,
              ov.usableRows,
              composed.grid.cellAspect,
            );
            const parts: string[] = [];
            if (ov.excessCols > 0) parts.push(`+${ov.excessCols} st wider`);
            if (ov.excessRows > 0) parts.push(`+${ov.excessRows} rows taller`);
            const garmentLabel = garmentDisplayName(layout);
            return (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0d3a8] bg-[#fff8ec] px-3.5 py-2 text-[11.5px] text-[#7c3f0c]">
                <div className="flex min-w-0 items-center gap-2">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#b45309]" />
                  <span className="min-w-0">
                    <strong className="font-semibold text-[#161e24]">“{ov.label}”</strong> ({ov.widthStitches}×{ov.heightRounds}) is{' '}
                    <span className="font-semibold text-[#b43d22]">{parts.join(', ')}</span> than this {garmentLabel} ({composed.grid.cols}×{ov.usableRows}). Motif kept at full size — excess shown transparently.
                    {activeOverflows.length > 1 && ` (+${activeOverflows.length - 1} more)`}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyFix({
                        label: 'Expand grid',
                        action: { type: 'set-grid', cols: expanded.cols, rows: expanded.rows },
                      })
                    }
                    className="rounded-md border border-[#22736c] bg-[#22736c] px-2 py-1 text-[11px] font-semibold text-white transition hover:bg-[#1b5c56] whitespace-nowrap"
                  >
                    Expand grid ({expanded.cols}×{expanded.rows})
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyFix({
                        label: 'Scale to fit',
                        action: { type: 'scale-motif-to-fit', motifId: ov.motifId, ...scaled },
                      })
                    }
                    className="rounded-md border border-[#dce1e8] bg-white px-2 py-1 text-[11px] font-semibold text-[#161e24] transition hover:border-[#b45309]/60 whitespace-nowrap"
                  >
                    Scale motif ({scaled.widthStitches}×{scaled.heightRounds})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedOverflowKey(ovKey)}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#7c3f0c] transition hover:bg-[#f6e3c2]"
                    title="Keep overflow visible and dismiss banner"
                    aria-label="Dismiss size warning"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })()}
          {aiPreviewLayout && (
            <div className="flex items-center justify-center gap-2 border-b border-[#cbe3df] bg-[#f0f7f6] px-3 py-1.5 text-[11px] font-medium text-[#1b5c56]">
              <span>Previewing AI Fit suggestion (not yet applied)</span>
              <button
                type="button"
                onClick={() => setAiPreviewLayout(null)}
                className="font-semibold underline hover:text-[#161e24]"
              >
                Hide
              </button>
            </div>
          )}
          {isTopGarment && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d6e4e1] bg-[#f3f9f8] px-3.5 py-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-semibold tracking-[0.05em] text-[#475467] uppercase">Canvas</span>
                <div
                  className="inline-flex items-center gap-0.5 rounded-lg border border-[#dce1e8] bg-white p-0.5"
                  role="group"
                  aria-label="Garment canvas panel"
                >
                  {(
                    [
                      { id: 'body' as const, label: 'Body', count: layout.motifs.filter((m) => m.panel !== 'sleeves').length },
                      ...(sleevesEnabled
                        ? [
                            {
                              id: 'sleeves' as const,
                              label: 'Sleeves',
                              count: layout.motifs.filter((m) => m.panel === 'sleeves').length,
                            },
                          ]
                        : []),
                    ] as const
                  ).map((panel) => (
                    <button
                      key={panel.id}
                      type="button"
                      onClick={() => setActivePanel(panel.id)}
                      aria-pressed={activeCanvasPanel === panel.id}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap',
                        activeCanvasPanel === panel.id
                          ? 'bg-[#161e24] text-white'
                          : 'text-[#667085] hover:text-[#161e24]',
                      )}
                    >
                      {panel.label}
                      {panel.count > 0 && (
                        <span
                          className={cn(
                            'rounded px-1 text-[9.5px] tabular-nums',
                            activeCanvasPanel === panel.id ? 'bg-white/20 text-white' : 'bg-[#eef0f3] text-[#667085]',
                          )}
                        >
                          {panel.count}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <span className="text-[10.5px] text-[#667085] tabular-nums">
                {activeCanvasPanel === 'sleeves'
                  ? `Sleeve panel ${sleeveViewLayout.targetSize.widthCm} cm long × ${sleeveViewLayout.targetSize.heightCm} cm wide · horizontal cuff-to-armhole layout · knit 2 identical sleeves (mirror)`
                  : sleevesEnabled
                    ? 'Front/back body panel · place sleeves separately in the Sleeves canvas'
                    : 'Sleeveless · front/back body panel only'}
              </span>
            </div>
          )}
          <GarmentGridCanvas
            layout={canvasLayout}
            garmentMode={effectiveGarment}
            composed={canvasComposed}
            primaryDoc={primaryDoc}
            sourcesById={sourcesById}
            selectedMotifId={canvasLayout.selectedMotifId}
            highlightedWarning={highlightedWarning}
            onSelectMotif={handleSelectMotif}
            onUpdateMotif={handleUpdateMotif}
            onPatchLayout={handlePatchLayout}
            onBeginDrag={handleBeginDrag}
            onClearHighlight={() => setHighlightedWarning(null)}
            onEditMotif={(id) => setEditingMotifId(id)}
            onOpenMotifInChart={handleOpenMotifInChart}
            onDuplicateMotif={handleDuplicateMotif}
            onDeleteMotif={handleDeleteMotif}
            beanieConstruction={constructions.beanie}
            mittenConstruction={constructions.mittens}
            mittenOptions={mittenOptions}
            brimColor={activeCanvasPanel === 'sleeves' ? cuffColor : hemColor}
            panelMode={activeCanvasPanel}
            onStatusChange={setCanvasStatus}
            fitActionRef={canvasFitRef}
            zoomActionRef={canvasZoomRef}
            showGuides={showGuides}
            onToggleGuides={() => setShowGuides((v) => !v)}
            showSymbols={showSymbols}
            onToggleSymbols={() => setShowSymbols((v) => !v)}
            loupeEnabled={loupeEnabled}
            onToggleLoupe={() => setLoupeEnabled((v) => !v)}
            dimBack={dimBack}
            onToggleDimBack={() => setDimBack((v) => !v)}
            gridView={gridView}
          />
        </div>

        {showRight && (
          <ResizeHandle
            side="left"
            width={rightWidth}
            minWidth={250}
            maxWidth={480}
            defaultWidth={320}
            onWidthChange={updateRightWidth}
            onDraggingChange={setDraggingRight}
            label="Resize preview & checks panel"
          />
        )}
        {/* Mobile backdrop for right rail */}
        <div
          className={cn(
            'fixed inset-0 top-14 z-10 bg-ink/20 backdrop-blur-[1px] transition-opacity duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] lg:hidden',
            showRight ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
          onClick={() => setShowRight(false)}
          aria-hidden="true"
        />
        {/* Right Sidebar with smooth slide transition */}
        <div
          style={{ width: showRight ? rightWidth : 0 }}
          aria-hidden={!showRight}
          className={cn(
            'fixed inset-y-0 top-14 right-0 z-20 h-[calc(100%-3.5rem)] max-w-[90vw] overflow-hidden lg:static lg:top-auto lg:z-auto lg:h-full lg:max-w-none lg:shrink-0',
            draggingRight ? 'transition-none' : 'transition-[width,opacity,transform] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
            showRight
              ? 'translate-x-0 opacity-100 shadow-pop lg:shadow-none'
              : 'pointer-events-none translate-x-full opacity-0 lg:translate-x-0',
          )}
        >
          <div
            style={{ width: rightWidth }}
            className={cn(
              'h-full max-w-[90vw] lg:max-w-none',
              draggingRight ? 'transition-none' : 'transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]',
              showRight ? 'lg:translate-x-0' : 'lg:translate-x-4',
            )}
          >
            <GarmentRightRail
              width={rightWidth}
              layout={layout}
              previewLayout={aiPreviewLayout}
              garmentMode={effectiveGarment}
              composed={composed}
              displayComposed={displayComposed}
              primaryDoc={primaryDoc}
              sourcesById={sourcesById}
              highlightedWarningId={highlightedWarning?.id ?? null}
              baseYarns={layout.baseYarnSwatches}
              weightEstimate={weightEstimate}
              onAddBaseYarn={handleAddBaseYarn}
              onRemoveBaseYarn={handleRemoveBaseYarn}
              onResetBaseYarns={handleResetBaseYarns}
              onPatchLayout={handlePatchLayout}
              onHighlightWarning={setHighlightedWarning}
              onApplyFix={handleApplyFix}
              onSetPreviewLayout={setAiPreviewLayout}
              onApplyAiLayout={(next) => {
                commitLayout(next, { debounceMs: 250 });
                setHighlightedWarning(null);
              }}
              beanieConstruction={constructions.beanie}
              mittenConstruction={constructions.mittens}
              mittenOptions={mittenOptions}
              brimColor={trim.brimColor}
              beaniePom={trim.beaniePom}
            />
          </div>
        </div>
      </div>

      {/* Full-width Status Bar Footer below sidebars and canvas, matching Chart Editor */}
      {(() => {
        const activeMotif = layout.motifs.find((m) => m.id === layout.selectedMotifId) ?? null;
        const warnCount = composed.warnings.filter((w) => w.severity === 'warn').length;
        const garmentLabel = effectiveGarment === 'free' ? 'Panel' : garmentDisplayName(layout);
        const rowUnit = effectiveGarment === 'beanie' || effectiveGarment === 'mittens' ? 'rnds' : 'rows';
        const rowWord = effectiveGarment === 'beanie' || effectiveGarment === 'mittens' ? 'Rnd' : 'Row';
        return (
          <footer className="relative z-20 flex h-10 shrink-0 items-center justify-between gap-3 border-t border-[#e4e7ec] bg-white px-3 text-[11px] font-medium text-[#667085]">
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <span className="hidden shrink-0 items-center gap-1 rounded-md bg-[#161e24] px-1.5 py-0.5 text-[10.5px] font-bold text-white sm:inline-flex">
                {activeMotif ? (
                  <>
                    {activeMotif.locked ? <Lock className="h-2.5 w-2.5 shrink-0" /> : <Move className="h-2.5 w-2.5 shrink-0" />}
                    <span className="max-w-[120px] truncate">{activeMotif.label}</span>
                  </>
                ) : (
                  <span>{garmentLabel}</span>
                )}
              </span>
              {canvasStatus.hoverInfo ? (
                <span className="flex min-w-0 items-center gap-1.5 truncate tabular-nums">
                  <span
                    className="inline-block h-3 w-3 shrink-0 rounded-[3px] border border-black/20"
                    style={{ backgroundColor: canvasStatus.hoverInfo.colorHex }}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-[#161e24]">
                    {rowWord} {canvasStatus.hoverInfo.displayRow}, St {canvasStatus.hoverInfo.realCol + 1}
                  </span>
                  <span className="truncate">{canvasStatus.hoverInfo.colorName}</span>
                  {canvasStatus.hoverInfo.motifLabel && (
                    <span className="truncate text-[#1b5c56]">
                      · {canvasStatus.hoverInfo.motifLabel}
                      {canvasStatus.hoverInfo.scaleLabel ? ` (${canvasStatus.hoverInfo.scaleLabel})` : ''}
                    </span>
                  )}
                </span>
              ) : activeMotif ? (
                <span className="truncate tabular-nums">
                  {activeMotif.widthStitches}×{activeMotif.heightRounds} st · col {activeMotif.col + 1}, row {composed.grid.rows - activeMotif.row}
                  {activeMotif.locked ? ' · Locked' : ''}
                  <span className="hidden text-[#98a2b3] xl:inline"> · Drag to move · E quick edit · Double-click for chart</span>
                </span>
              ) : (
                <span className="truncate text-[#98a2b3]">
                  Hover a stitch to inspect
                  <span className="hidden md:inline"> · Click a motif to adjust</span>
                </span>
              )}
            </span>

            <span className="flex shrink-0 items-center gap-1.5">
              {layout.wrapX && (
                <>
                  <span className="hidden font-semibold text-[#1b5c56] xl:inline">
                    {canvasStatus.isBackFocused ? 'Round · Back' : 'Round · Front'}
                  </span>
                  <span className="hidden text-[#d0d5dd] xl:inline">·</span>
                </>
              )}
              <span className="hidden tabular-nums lg:inline">
                {canvasComposed.grid.cols}×{canvasComposed.grid.rows} {rowUnit}
                {activeCanvasPanel === 'sleeves' ? ' · Sleeve' : ''}
              </span>
              <span className="hidden text-[#d0d5dd] lg:inline">·</span>
              <span className="hidden font-semibold text-[#1b5c56] tabular-nums lg:inline">
                {canvasComposed.grid.actualWidthCm}×{canvasComposed.grid.actualHeightCm} cm
                {layout.wrapX && activeCanvasPanel === 'body' && (
                  <span className="font-normal text-[#667085]">
                    {' '}(~{Math.round((canvasComposed.grid.actualWidthCm / 2) * 10) / 10} cm flat)
                  </span>
                )}
              </span>
              <span className="hidden text-[#d0d5dd] xl:inline">·</span>
              <span className={cn('hidden tabular-nums xl:inline', warnCount > 0 ? 'font-semibold text-[#b45309]' : '')}>
                {warnCount > 0
                  ? `${warnCount} warning${warnCount === 1 ? '' : 's'}`
                  : `${composed.doc.palette.length} color${composed.doc.palette.length === 1 ? '' : 's'}`}
              </span>
              <span className="hidden h-4 w-px bg-[#e4e7ec] lg:inline-block" aria-hidden="true" />

              {/* Focus zoom, Guides, Symbols */}
              <button
                type="button"
                onClick={() => setLoupeEnabled((v) => !v)}
                className={cn(
                  'hidden h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition whitespace-nowrap sm:inline-flex',
                  loupeEnabled
                    ? 'border-[#161e24] bg-[#161e24] text-white'
                    : 'border-[#e4e7ec] bg-white text-[#475467] hover:border-[#cfd4dc] hover:text-[#161e24]',
                )}
                aria-pressed={loupeEnabled}
                aria-label="Focus zoom"
                title="Magnify stitches under your cursor (F)"
              >
                <Search className="h-3 w-3" />
                <span className="hidden md:inline">Focus</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuides((v) => !v)}
                className={cn(
                  'hidden h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition whitespace-nowrap sm:inline-flex',
                  showGuides
                    ? 'border-teal/40 bg-teal-soft text-teal-dark'
                    : 'border-[#e4e7ec] bg-white text-[#475467] hover:border-[#cfd4dc] hover:text-[#161e24]',
                )}
                aria-pressed={showGuides}
                aria-label="Guides"
                title="Toggle shaping & ribbing zone guides (G)"
              >
                <Grid3x3 className="h-3 w-3" />
                <span className="hidden md:inline">Guides</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSymbols((v) => !v)}
                className={cn(
                  'hidden h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition whitespace-nowrap sm:inline-flex',
                  showSymbols
                    ? 'border-[#161e24] bg-[#161e24] text-white'
                    : 'border-[#e4e7ec] bg-white text-[#475467] hover:border-[#cfd4dc] hover:text-[#161e24]',
                )}
                aria-pressed={showSymbols}
                aria-label="Symbols"
                title="Show chart symbols when zoomed in (Y)"
              >
                {showSymbols ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span className="hidden md:inline">Symbols</span>
              </button>

              {/* View menu (opens upward above footer) */}
              <div className="relative hidden sm:block">
                <button
                  type="button"
                  onClick={() => setViewMenuOpen((v) => !v)}
                  className={cn(
                    'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition whitespace-nowrap',
                    viewMenuOpen
                      ? 'border-[#161e24] bg-[#161e24] text-white'
                      : 'border-[#e4e7ec] bg-white text-[#475467] hover:border-[#cfd4dc] hover:text-[#161e24]',
                  )}
                  aria-haspopup="menu"
                  aria-expanded={viewMenuOpen}
                  aria-label="View options"
                  title="View — row/column numbers, direction and alternate numbering"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span className="hidden md:inline">View</span>
                  <ChevronUp
                    className={cn(
                      'hidden h-3 w-3 opacity-70 transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] md:inline',
                      viewMenuOpen && 'rotate-180',
                    )}
                  />
                </button>
                <SpringPopover
                  open={viewMenuOpen}
                  onClose={() => setViewMenuOpen(false)}
                  placement="up"
                  className="absolute right-0 bottom-full mb-2 w-[264px] rounded-xl border border-[#dce1e8] bg-white p-2 shadow-[0_14px_34px_-12px_rgba(22,30,36,0.28)]"
                >
                      <div className="flex items-center justify-between px-1.5 pb-1.5">
                        <span className="text-[10px] font-bold tracking-[0.08em] text-[#667085] uppercase">Grid numbering</span>
                        <button
                          type="button"
                          onClick={() => updateGridView(DEFAULT_GARMENT_GRID_VIEW)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold text-[#667085] hover:bg-[#f2f4f7] hover:text-[#161e24]"
                          title="Reset numbering view options"
                        >
                          <RotateCcw className="h-2.5 w-2.5" /> Reset
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1 px-1 pb-2">
                        {([
                          ['showColTop', 'Top cols'],
                          ['showColBottom', 'Bottom cols'],
                          ['showRowLeft', 'Left rows'],
                          ['showRowRight', 'Right rows'],
                        ] as const).map(([key, label]) => (
                          <label
                            key={key}
                            className="flex cursor-pointer items-center gap-1.5 rounded-md border border-[#e4e7ec] bg-[#fafbfc] px-2 py-1 text-[11px] font-medium text-[#161e24] hover:bg-[#f2f4f7]"
                          >
                            <input
                              type="checkbox"
                              checked={gridView[key]}
                              onChange={(e) => updateGridView({ [key]: e.target.checked })}
                              className="h-3.5 w-3.5 accent-[#22736c]"
                            />
                            {label}
                          </label>
                        ))}
                      </div>

                      <div className="space-y-1 border-t border-[#e4e7ec] px-1 pt-2">
                        <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[11px] font-medium text-[#161e24] hover:bg-[#f2f4f7]">
                          <span>Right to left columns</span>
                          <input
                            type="checkbox"
                            checked={gridView.colRtl}
                            onChange={(e) => updateGridView({ colRtl: e.target.checked })}
                            className="h-3.5 w-3.5 accent-[#22736c]"
                          />
                        </label>
                        <label className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-1.5 py-1 text-[11px] font-medium text-[#161e24] hover:bg-[#f2f4f7]">
                          <span>Bottom to top rows</span>
                          <input
                            type="checkbox"
                            checked={gridView.rowBottomToTop}
                            onChange={(e) => updateGridView({ rowBottomToTop: e.target.checked })}
                            className="h-3.5 w-3.5 accent-[#22736c]"
                          />
                        </label>
                      </div>

                      <div className="border-t border-[#e4e7ec] px-1.5 pt-2 pb-1">
                        <label className="block">
                          <span className="mb-1 block text-[10px] font-semibold tracking-wide text-[#667085] uppercase">
                            Label density
                          </span>
                          <select
                            value={gridView.numberMode}
                            onChange={(e) => updateGridView({ numberMode: e.target.value as GarmentNumberMode })}
                            className="h-7 w-full rounded-md border border-[#dce1e8] bg-white px-2 text-[11px] font-semibold text-[#161e24] outline-none focus:border-[#22736c]"
                          >
                            <option value="auto">Auto (zoom based)</option>
                            <option value="all">Every stitch / row</option>
                            <option value="alternate">Alternate (every 2nd)</option>
                            <option value="every5">Every 5th</option>
                            <option value="every10">Every 10th</option>
                            <option value="hidden">Hidden</option>
                          </select>
                        </label>
                        {layout.wrapX && (
                          <p className="mt-1.5 text-[10px] leading-snug text-[#1b5c56]">
                            Wrapped view counts stitches starting from 1 across the visible grid.
                          </p>
                        )}
                      </div>
                    </SpringPopover>
              </div>

              {/* Zoom pill */}
              <div className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-[#e4e7ec] bg-white p-0.5 transition-shadow duration-200 focus-within:shadow-sm hover:border-[#cfd4dc]">
                <button
                  type="button"
                  onClick={() => canvasZoomRef.current?.(-2)}
                  disabled={canvasStatus.cellW <= GARMENT_MIN_CELL_W}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#667085] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:bg-[#f2f4f7] hover:text-[#161e24] active:scale-90 disabled:cursor-not-allowed disabled:opacity-35"
                  title="Zoom out grid (-)"
                  aria-label="Zoom out grid"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => canvasFitRef.current?.()}
                  className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-semibold text-[#161e24] tabular-nums transition-[transform,background-color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:bg-[#f2f4f7] active:scale-95"
                  title="Fit garment grid to canvas (0)"
                >
                  <Maximize2 className="h-2.5 w-2.5 text-[#667085]" />
                  {canvasStatus.cellW}px
                </button>
                <button
                  type="button"
                  onClick={() => canvasZoomRef.current?.(2)}
                  disabled={canvasStatus.cellW >= GARMENT_MAX_CELL_W}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-[#667085] transition-[transform,background-color,color] duration-150 ease-[cubic-bezier(0.34,1.56,0.64,1)] hover:bg-[#f2f4f7] hover:text-[#161e24] active:scale-90 disabled:cursor-not-allowed disabled:opacity-35"
                  title="Zoom in grid (+)"
                  aria-label="Zoom in grid"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                title="Keyboard shortcuts (?)"
                aria-label="Keyboard shortcuts"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[#667085] transition hover:bg-[#f2f4f7] hover:text-[#161e24]"
              >
                <Keyboard className="h-3.5 w-3.5" />
              </button>
            </span>
          </footer>
        );
      })()}

      {/* Toast / Confirmation Banner */}
      {(createdChart || createdProject || createError) && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl border border-[#dce1e8] bg-white px-4 py-3 text-xs shadow-[0_12px_32px_rgba(16,24,40,0.14)]">
          {createdProject ? (
            <>
              <span className="font-semibold text-[#161e24]">Saved project “{createdProject.title}”</span>
              <Link
                to="/garments/$garmentId"
                params={{ garmentId: createdProject.id }}
                className="font-semibold text-[#22736c] hover:underline whitespace-nowrap"
              >
                Open project
              </Link>
            </>
          ) : createdChart ? (
            <>
              <span className="font-semibold text-[#161e24]">Saved “{createdChart.title}”</span>
              <Link
                to="/charts/$chartId"
                params={{ chartId: createdChart.id }}
                className="font-semibold text-[#22736c] hover:underline whitespace-nowrap"
              >
                Open editor
              </Link>
              <Link
                to="/make/$chartId"
                params={{ chartId: createdChart.id }}
                className="font-semibold text-[#d95334] hover:underline whitespace-nowrap"
              >
                Make mode
              </Link>
            </>
          ) : (
            <span className="font-semibold text-[#b43d22]">{createError}</span>
          )}
          <button
            type="button"
            onClick={() => {
              setCreatedChart(null);
              setCreatedProject(null);
              setCreateError(null);
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[#667085] transition hover:bg-[#eef0f3] hover:text-[#161e24]"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Quick-Edit Motif Pixel Modal */}
      {(() => {
        const editingMotif = editingMotifId ? layout.motifs.find((m) => m.id === editingMotifId) ?? null : null;
        const editingSource = editingMotif
          ? sourcesById[editingMotif.sourceChartId] ??
            (editingMotif.sourceChartId === primaryDoc.id ? primaryDoc : null)
          : null;
        const activeTarget =
          editingMotif && editingSource
            ? {
                motif: editingMotif,
                source: editingSource,
                sharedCount: layout.motifs.filter((m) => m.sourceChartId === editingSource.id).length,
              }
            : null;
        if (activeTarget) lastQuickEditRef.current = activeTarget;
        const displayTarget = activeTarget ?? lastQuickEditRef.current;
        if (!displayTarget) return null;
        return (
          <QuickEditMotifModal
            open={Boolean(activeTarget)}
            motif={displayTarget.motif}
            source={displayTarget.source}
            sharedCount={displayTarget.sharedCount}
            onClose={() => setEditingMotifId(null)}
            onSavedSource={handleSavedSource}
            onSavedCopy={handleSavedCopy}
            onOpenFullEditor={() => handleOpenMotifInChart(displayTarget.motif.id)}
          />
        );
      })()}

      {/* Explicit dialog when an added motif exceeds the garment studio grid */}
      <MotifFitModal
        chart={pendingOversizedChart}
        layout={layout}
        garmentMode={effectiveGarment}
        grid={composed.grid}
        onCancel={() => setPendingOversizedChart(null)}
        onPlaceFullSize={(chart) => {
          setPendingOversizedChart(null);
          placeMotifFromChart(chart);
        }}
        onExpandGridAndPlace={(chart, cols, rows) => {
          setPendingOversizedChart(null);
          placeMotifFromChart(chart, { expandGrid: { cols, rows } });
        }}
        onScaleAndPlace={(chart, widthStitches, heightRounds) => {
          setPendingOversizedChart(null);
          placeMotifFromChart(chart, { widthStitches, heightRounds });
        }}
      />

      <ShortcutsHelpDialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        groups={garmentShortcutGroups}
        title="Garment Studio shortcuts"
        subtitle="Move motifs, switch views, and jump to the Chart Editor from your keyboard."
        tip="Tip: select a motif and press ⇧E (or double-click it) to edit it in the full Chart Editor."
      />
    </div>
  );
}
