import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  Copy,
  FolderPlus,
  Loader2,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  Shirt,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  motifHeightForWidth,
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
  makeMotifId,
  resolveGarmentGrid,
  swapGarmentColor,
  type GarmentWarning,
  type GarmentWarningFix,
} from '@/lib/garmentStudio';
import { GarmentLeftRail } from '@/components/garment/GarmentLeftRail';
import { GarmentGridCanvas } from '@/components/garment/GarmentGridCanvas';
import { GarmentRightRail } from '@/components/garment/GarmentRightRail';
import { QuickEditMotifModal } from '@/components/garment/QuickEditMotifModal';
import {
  DEFAULT_BASE_YARNS,
  estimateGarmentYarnWeight,
  type BaseYarnSwatch,
  type StudioGarmentMode,
} from '@/lib/garmentPrefs';
import { cn } from '@/lib/utils';

const GARMENT_SWITCH_OPTIONS: Array<{ id: StudioGarmentMode; label: string }> = [
  { id: 'beanie', label: 'Beanie' },
  { id: 'sweater', label: 'Sweater' },
  { id: 'mittens', label: 'Mittens' },
  { id: 'free', label: 'Free' },
];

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
  const [createdChart, setCreatedChart] = useState<ChartRecord | null>(null);
  const [createdProject, setCreatedProject] = useState<GarmentRecord | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editingMotifId, setEditingMotifId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const effectiveGarment: StudioGarmentMode = layout.garment;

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
      setSaveStatus('error');
      setSaveError(err instanceof Error ? err.message : 'Could not save layout');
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
        void persistRef.current(latestLayoutRef.current);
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

  // Keyboard shortcuts for undo/redo and arrow nudging
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      const cur = latestLayoutRef.current;
      if (!cur.selectedMotifId) return;
      const sel = cur.motifs.find((m) => m.id === cur.selectedMotifId);
      if (!sel || sel.locked) return;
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
  }, [commitLayout, handleUndo, handleRedo]);

  const composed = useMemo(
    () => composeGarmentStudio(layout, primaryDoc, sourcesById),
    [layout, primaryDoc, sourcesById],
  );

  const garmentColors = useMemo(
    () => collectGarmentColors(layout, primaryDoc, sourcesById),
    [layout, primaryDoc, sourcesById],
  );

  const weightEstimate = useMemo(
    () =>
      estimateGarmentYarnWeight({
        garmentMode: layout.garment,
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
      commitLayout({ ...cur, ...patch });
    },
    [commitLayout],
  );

  const handleSwapGarmentColor = useCallback(
    (fromHex: string, toHex: string) => {
      const cur = latestLayoutRef.current;
      const next = swapGarmentColor(cur, primaryDoc, sourcesById, fromHex, toHex);
      if (next !== cur) commitLayout(next);
    },
    [primaryDoc, sourcesById, commitLayout],
  );

  const handleSwitchGarment = useCallback(
    (nextMode: StudioGarmentMode) => {
      const cur = latestLayoutRef.current;
      if (cur.garment === nextMode) return;

      if (nextMode === 'beanie') {
        commitLayout({
          ...cur,
          garment: 'beanie',
          targetSize: { widthCm: 54, heightCm: 22 },
          gridOverrides: { cols: null, rows: null },
          rib: { type: '2x2', rows: 10 },
          wrapX: true,
          borShiftCols: 0,
        });
      } else if (nextMode === 'sweater') {
        commitLayout({
          ...cur,
          garment: 'sweater',
          targetSize: { widthCm: 52, heightCm: 62 },
          gridOverrides: { cols: null, rows: null },
          rib: { type: '1x1', rows: 12 },
          wrapX: false,
          borShiftCols: 0,
        });
      } else if (nextMode === 'mittens') {
        commitLayout({
          ...cur,
          garment: 'mittens',
          targetSize: { widthCm: 21, heightCm: 21 },
          gridOverrides: { cols: null, rows: null },
          rib: { type: '1x1', rows: 8 },
          wrapX: true,
          borShiftCols: 0,
        });
      } else {
        commitLayout({
          ...cur,
          garment: 'free',
          targetSize:
            cur.targetSize.widthCm > 0 && cur.targetSize.heightCm > 0
              ? cur.targetSize
              : { widthCm: 40, heightCm: 40 },
          wrapX: false,
          borShiftCols: 0,
        });
      }
      setHighlightedWarning(null);
    },
    [commitLayout],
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

  const addMotifFromChart = useCallback(
    (src: ChartRecord) => {
      const cur = latestLayoutRef.current;
      const grid = resolveGarmentGrid(cur);
      const srcAspect = src.width / Math.max(1, src.height);
      const w = Math.max(6, Math.min(src.width, Math.round(grid.cols * 0.26)));
      const h = Math.max(4, Math.min(Math.max(4, grid.rows - cur.rib.rows), motifHeightForWidth(w, srcAspect, grid.cellAspect)));
      const offset = (cur.motifs.length % 4) * 3;
      const item: GarmentMotifItem = {
        id: makeMotifId(),
        sourceChartId: src.id,
        label: src.title,
        visible: true,
        locked: false,
        col: Math.round((grid.cols - w) / 2) + offset,
        row: Math.max(0, Math.round((grid.rows - cur.rib.rows - h) / 2) + offset),
        widthStitches: w,
        heightRounds: h,
        lockAspect: true,
        repeatX: 1,
        gapCols: 2,
        presetZone: 'custom',
        flipX: false,
        flipY: false,
        colorMap: {},
      };
      setSourcesById((prev) => ({ ...prev, [src.id]: src }));
      commitLayout({ ...cur, motifs: [...cur.motifs, item], selectedMotifId: item.id });
    },
    [commitLayout],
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
    } catch (err) {
      setTitleDraft(title);
      setSaveStatus('error');
      setSaveError(err instanceof Error ? err.message : 'Could not rename');
    }
  };

  const saveAsChartMutation = useMutation({
    mutationFn: async () => {
      const modeTitle =
        effectiveGarment === 'beanie'
          ? 'Beanie'
          : effectiveGarment === 'sweater'
            ? 'Sweater'
            : effectiveGarment === 'mittens'
              ? 'Mittens'
              : 'Free Size';
      return api.createChart({
        title: `${title} — ${modeTitle}`,
        craft: 'knitting',
        width: composed.grid.cols,
        height: composed.grid.rows,
        palette: composed.doc.palette.map((c) => ({
          id: c.id,
          name: c.name,
          hex: c.hex,
          symbol: c.symbol,
          stitch: c.stitch,
        })),
        cells: composed.cells,
        gauge: layout.gauge,
        note: `Created in Garment Studio (${composed.grid.actualWidthCm} × ${composed.grid.actualHeightCm} cm ${modeTitle.toLowerCase()}).`,
      });
    },
    onSuccess: (created) => {
      setCreateError(null);
      setCreatedProject(null);
      setCreatedChart(created);
      void queryClient.invalidateQueries({ queryKey: ['charts'] });
    },
    onError: (err) => {
      setCreateError(err instanceof Error ? err.message : 'Could not create chart');
    },
  });

  const saveAsProjectMutation = useMutation({
    mutationFn: async () => {
      if (!onSaveAsProject) throw new Error('Unavailable');
      return onSaveAsProject(latestLayoutRef.current);
    },
    onSuccess: (created) => {
      setCreateError(null);
      setCreatedChart(null);
      setCreatedProject(created);
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
    },
    onError: (err) => {
      setCreateError(err instanceof Error ? err.message : 'Could not save as garment project');
    },
  });

  const duplicateProjectMutation = useMutation({
    mutationFn: async () => {
      if (!onDuplicateProject) throw new Error('Unavailable');
      return onDuplicateProject();
    },
    onSuccess: (copy) => {
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
      void navigate({ to: '/garments/$garmentId', params: { garmentId: copy.id } });
    },
    onError: (err) => {
      setCreateError(err instanceof Error ? err.message : 'Could not duplicate garment');
    },
  });

  const deleteProjectMutation = useMutation({
    mutationFn: async () => {
      if (!onDeleteProject) throw new Error('Unavailable');
      return onDeleteProject();
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
      void navigate({ to: '/' });
    },
    onError: (err) => {
      setConfirmDelete(false);
      setCreateError(err instanceof Error ? err.message : 'Could not delete garment');
    },
  });

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#f4f5f7] text-[#161e24]">
      {/* Top Bar */}
      <header className="relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-[#e4e7ec] bg-white px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          {backLink.kind === 'chart' ? (
            <Link
              to="/charts/$chartId"
              params={{ chartId: backLink.chartId }}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#e4e7ec] bg-white text-[#475467] transition hover:border-[#cbd2dc] hover:bg-[#f6f7f9] hover:text-[#161e24]"
              title="Back to chart editor"
              aria-label="Back to chart editor"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
          ) : (
            <Link
              to="/"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#e4e7ec] bg-white text-[#475467] transition hover:border-[#cbd2dc] hover:bg-[#f6f7f9] hover:text-[#161e24]"
              title="Back to studio"
              aria-label="Back to studio"
            >
              <ArrowLeft className="h-4 w-4" />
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
        </div>

        {/* Center Garment Switcher */}
        <div
          className="flex rounded-lg border border-[#e4e7ec] bg-[#eef0f3] p-0.5"
          role="group"
          aria-label="Garment type"
        >
          {GARMENT_SWITCH_OPTIONS.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => handleSwitchGarment(g.id)}
              aria-pressed={effectiveGarment === g.id}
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
            title="Toggle setup & motifs rail"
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
            title="Toggle knit preview & checks"
            aria-label="Toggle preview and checks panel"
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <div className="hidden items-center rounded-lg border border-[#e4e7ec] bg-white p-0.5 sm:inline-flex">
            <button
              type="button"
              onClick={handleUndo}
              disabled={pastRef.current.length === 0}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#475467] transition hover:bg-[#f2f4f7] hover:text-[#161e24] disabled:cursor-not-allowed disabled:opacity-35"
              title="Undo (⌘Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={futureRef.current.length === 0}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#475467] transition hover:bg-[#f2f4f7] hover:text-[#161e24] disabled:cursor-not-allowed disabled:opacity-35"
              title="Redo (⌘⇧Z)"
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {mode === 'project' && onDuplicateProject && (
            <button
              type="button"
              onClick={() => duplicateProjectMutation.mutate()}
              disabled={duplicateProjectMutation.isPending}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#dce1e8] bg-white text-[#475467] transition hover:border-[#b8c0cc] hover:bg-[#f6f7f9] hover:text-[#161e24] disabled:opacity-50"
              title="Duplicate garment project"
              aria-label="Duplicate garment project"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}

          {mode === 'project' && onDeleteProject && (
            confirmDelete ? (
              <div className="inline-flex items-center gap-1 rounded-lg border border-[#f2c6bc] bg-[#fef3f0] px-2 py-1 text-[11px]">
                <span className="font-semibold text-[#b43d22] whitespace-nowrap">Delete?</span>
                <button
                  type="button"
                  disabled={deleteProjectMutation.isPending}
                  onClick={() => deleteProjectMutation.mutate()}
                  className="rounded bg-[#b43d22] px-2 py-0.5 font-semibold text-white hover:bg-[#96321b] disabled:opacity-50"
                >
                  {deleteProjectMutation.isPending ? '…' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded px-1.5 py-0.5 font-semibold text-[#475467] hover:bg-white"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#dce1e8] bg-white text-[#475467] transition hover:border-[#f2c6bc] hover:bg-[#fef3f0] hover:text-[#b43d22]"
                title="Delete garment project"
                aria-label="Delete garment project"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )
          )}

          {mode === 'chart' && onSaveAsProject && (
            <button
              type="button"
              onClick={() => saveAsProjectMutation.mutate()}
              disabled={saveAsProjectMutation.isPending}
              className="hidden items-center gap-1.5 rounded-lg border border-[#dce1e8] bg-white px-3 py-1.5 text-xs font-semibold text-[#161e24] transition hover:border-[#22736c] hover:text-[#1b5c56] disabled:opacity-50 whitespace-nowrap lg:inline-flex"
              title="Copy into a standalone garment project so you can mix motifs freely"
            >
              {saveAsProjectMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderPlus className="h-3.5 w-3.5 text-[#22736c]" />
              )}
              Save as project
            </button>
          )}

          <button
            type="button"
            onClick={() => saveMutation.mutate(layout)}
            disabled={saveMutation.isPending}
            className="hidden items-center gap-1.5 rounded-lg border border-[#dce1e8] bg-white px-3 py-1.5 text-xs font-semibold text-[#161e24] transition hover:border-[#b8c0cc] hover:bg-[#f6f7f9] disabled:opacity-50 whitespace-nowrap md:inline-flex"
            title="Save layout now"
          >
            <Save className="h-3.5 w-3.5" /> Save
          </button>

          <button
            type="button"
            onClick={() => saveAsChartMutation.mutate()}
            disabled={saveAsChartMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#22736c] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1b5c56] disabled:opacity-50 whitespace-nowrap"
          >
            {saveAsChartMutation.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            Save as new chart
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {showLeft && (
          <GarmentLeftRail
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
            onSelectMotif={(id) => handlePatchLayout({ selectedMotifId: id })}
            onAddCurrentChart={() => addMotifFromChart(primaryDoc)}
            onAddLibraryChart={(id) => void handleAddLibraryChart(id)}
            onDuplicateMotif={handleDuplicateMotif}
            onDeleteMotif={handleDeleteMotif}
            onReorderMotif={handleReorderMotif}
            onEditMotif={(id) => setEditingMotifId(id)}
            hasPrimaryChart={primaryDoc.id !== EMPTY_PRIMARY_DOC.id}
            garmentColors={garmentColors}
            onSwapGarmentColor={handleSwapGarmentColor}
          />
        )}

        <GarmentGridCanvas
          layout={layout}
          garmentMode={effectiveGarment}
          composed={composed}
          primaryDoc={primaryDoc}
          sourcesById={sourcesById}
          selectedMotifId={layout.selectedMotifId}
          highlightedWarning={highlightedWarning}
          onSelectMotif={(id) => handlePatchLayout({ selectedMotifId: id })}
          onUpdateMotif={handleUpdateMotif}
          onPatchLayout={handlePatchLayout}
          onBeginDrag={handleBeginDrag}
          onClearHighlight={() => setHighlightedWarning(null)}
        />

        {showRight && (
          <GarmentRightRail
            layout={layout}
            garmentMode={effectiveGarment}
            composed={composed}
            highlightedWarningId={highlightedWarning?.id ?? null}
            baseYarns={layout.baseYarnSwatches}
            weightEstimate={weightEstimate}
            onAddBaseYarn={handleAddBaseYarn}
            onRemoveBaseYarn={handleRemoveBaseYarn}
            onResetBaseYarns={handleResetBaseYarns}
            onPatchLayout={handlePatchLayout}
            onHighlightWarning={setHighlightedWarning}
            onApplyFix={handleApplyFix}
          />
        )}
      </div>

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
        if (!editingMotifId) return null;
        const editingMotif = layout.motifs.find((m) => m.id === editingMotifId);
        if (!editingMotif) return null;
        const editingSource =
          sourcesById[editingMotif.sourceChartId] ??
          (editingMotif.sourceChartId === primaryDoc.id ? primaryDoc : null);
        if (!editingSource) return null;
        const sharedCount = layout.motifs.filter((m) => m.sourceChartId === editingSource.id).length;
        return (
          <QuickEditMotifModal
            motif={editingMotif}
            source={editingSource}
            sharedCount={sharedCount}
            onClose={() => setEditingMotifId(null)}
            onSavedSource={handleSavedSource}
            onSavedCopy={handleSavedCopy}
          />
        );
      })()}
    </div>
  );
}
