import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Check,
  Loader2,
  PanelLeft,
  PanelRight,
  Redo2,
  Save,
  Shirt,
  Undo2,
  X,
} from 'lucide-react';
import {
  motifHeightForWidth,
  type ChartRecord,
  type GarmentLayoutState,
  type GarmentMotifItem,
  type GarmentType,
} from '@stitchgrid/core';
import { api } from '@/lib/api';
import {
  applyWarningFix,
  composeGarmentStudio,
  makeMotifId,
  resolveGarmentGrid,
  seedInitialGarmentLayout,
  type GarmentWarning,
  type GarmentWarningFix,
} from '@/lib/garmentStudio';
import { GarmentLeftRail } from '@/components/garment/GarmentLeftRail';
import { GarmentGridCanvas } from '@/components/garment/GarmentGridCanvas';
import { GarmentRightRail } from '@/components/garment/GarmentRightRail';
import { QuickEditMotifModal } from '@/components/garment/QuickEditMotifModal';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/garment/$chartId')({
  component: GarmentStudioPage,
});

const MAX_UNDO = 40;

function GarmentStudioPage() {
  const { chartId } = Route.useParams();
  const queryClient = useQueryClient();

  const chartQuery = useQuery({
    queryKey: ['chart', chartId],
    queryFn: () => api.getChart(chartId),
  });
  const garmentQuery = useQuery({
    queryKey: ['garment', chartId],
    queryFn: () => api.getGarmentLayout(chartId),
  });
  const libraryQuery = useQuery({
    queryKey: ['charts'],
    queryFn: () => api.listCharts(),
  });

  const [layout, setLayout] = useState<GarmentLayoutState | null>(null);
  const [sourcesById, setSourcesById] = useState<Record<string, ChartRecord>>({});
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [loadingMotifChartId, setLoadingMotifChartId] = useState<string | null>(null);
  const [highlightedWarning, setHighlightedWarning] = useState<GarmentWarning | null>(null);
  const [showLeft, setShowLeft] = useState<boolean>(() => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : true));
  const [showRight, setShowRight] = useState<boolean>(() => (typeof window !== 'undefined' ? window.innerWidth >= 1200 : true));
  const [createdChart, setCreatedChart] = useState<ChartRecord | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editingMotifId, setEditingMotifId] = useState<string | null>(null);

  const pastRef = useRef<GarmentLayoutState[]>([]);
  const futureRef = useRef<GarmentLayoutState[]>([]);
  const latestLayoutRef = useRef<GarmentLayoutState | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, setHistoryTick] = useState(0);

  const primaryDoc = chartQuery.data;

  // Hydrate initial state from DB (or seed practical default when first opened)
  useEffect(() => {
    if (!primaryDoc || !garmentQuery.isFetched || layout !== null) return;
    setSourcesById((prev) => ({ ...prev, [primaryDoc.id]: primaryDoc }));
    const saved = garmentQuery.data?.state;
    const initial = saved ?? seedInitialGarmentLayout(primaryDoc, 'beanie');
    setLayout(initial);
    latestLayoutRef.current = initial;
    if (saved) setSaveStatus('saved');
  }, [primaryDoc, garmentQuery.isFetched, garmentQuery.data, layout]);

  // Fetch any secondary motif charts referenced in the saved layout
  useEffect(() => {
    if (!layout) return;
    const missingIds = Array.from(
      new Set(layout.motifs.map((m) => m.sourceChartId).filter((id) => id !== chartId && !sourcesById[id])),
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
  }, [layout, chartId, sourcesById]);

  const saveMutation = useMutation({
    mutationFn: (next: GarmentLayoutState) => api.saveGarmentLayout(chartId, next),
    onMutate: () => {
      setSaveStatus('saving');
      setSaveError(null);
    },
    onSuccess: (res) => {
      queryClient.setQueryData(['garment', chartId], res);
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
        if (latestLayoutRef.current) saveMutation.mutate(latestLayoutRef.current);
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
        if (latestLayoutRef.current) {
          void api.saveGarmentLayout(chartId, latestLayoutRef.current);
        }
      }
    };
  }, [chartId]);

  const pushHistory = useCallback((snapshot: GarmentLayoutState) => {
    pastRef.current.push(snapshot);
    if (pastRef.current.length > MAX_UNDO) pastRef.current.shift();
    futureRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const commitLayout = useCallback(
    (next: GarmentLayoutState, opts?: { recordHistory?: boolean; debounceMs?: number }) => {
      const prev = latestLayoutRef.current;
      if (prev && opts?.recordHistory !== false) pushHistory(prev);
      latestLayoutRef.current = next;
      setLayout(next);
      scheduleSave(next, opts?.debounceMs ?? 600);
    },
    [pushHistory, scheduleSave],
  );

  const handleUndo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev || !latestLayoutRef.current) return;
    futureRef.current.push(latestLayoutRef.current);
    latestLayoutRef.current = prev;
    setLayout(prev);
    setHistoryTick((t) => t + 1);
    scheduleSave(prev, 250);
  }, [scheduleSave]);

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next || !latestLayoutRef.current) return;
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
      if (!cur || !cur.selectedMotifId) return;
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
        motifs: cur.motifs.map((m) => (m.id === sel.id ? { ...m, row: sel.row + dRow, col: nextCol, presetZone: 'custom' } : m)),
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commitLayout, handleUndo, handleRedo]);

  const composed = useMemo(() => {
    if (!layout || !primaryDoc) return null;
    return composeGarmentStudio(layout, primaryDoc, sourcesById);
  }, [layout, primaryDoc, sourcesById]);

  const handlePatchLayout = useCallback(
    (patch: Partial<GarmentLayoutState>) => {
      const cur = latestLayoutRef.current;
      if (!cur) return;
      commitLayout({ ...cur, ...patch });
    },
    [commitLayout],
  );

  const handleSwitchGarment = useCallback(
    (nextGarment: GarmentType) => {
      const cur = latestLayoutRef.current;
      if (!cur || cur.garment === nextGarment) return;
      const targetSize = nextGarment === 'beanie' ? { widthCm: 54, heightCm: 22 } : { widthCm: 52, heightCm: 62 };
      const rib = { type: nextGarment === 'beanie' ? ('2x2' as const) : ('1x1' as const), rows: nextGarment === 'beanie' ? 10 : 12 };
      commitLayout({
        ...cur,
        garment: nextGarment,
        targetSize,
        gridOverrides: { cols: null, rows: null },
        rib,
        wrapX: nextGarment === 'beanie',
        borShiftCols: 0,
      });
      setHighlightedWarning(null);
    },
    [commitLayout],
  );

  const handleBeginDrag = useCallback(() => {
    if (latestLayoutRef.current) pushHistory(latestLayoutRef.current);
  }, [pushHistory]);

  const handleUpdateMotif = useCallback(
    (id: string, patch: Partial<GarmentMotifItem>, commit = true) => {
      const cur = latestLayoutRef.current;
      if (!cur) return;
      const next: GarmentLayoutState = {
        ...cur,
        motifs: cur.motifs.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      };
      if (!commit) {
        latestLayoutRef.current = next;
        setLayout(next);
        return;
      }
      // If called right after drag pointerup with empty patch, just persist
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
      if (!cur) return;
      const grid = resolveGarmentGrid(cur);
      const srcAspect = src.width / Math.max(1, src.height);
      const w = Math.max(6, Math.min(src.width, Math.round(grid.cols * 0.26)));
      const h = Math.max(4, Math.min(grid.rows - cur.rib.rows, motifHeightForWidth(w, srcAspect, grid.cellAspect)));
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
      if (!cur) return;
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
      };
      commitLayout({ ...cur, motifs: [...cur.motifs, copy], selectedMotifId: copy.id });
    },
    [commitLayout],
  );

  const handleDeleteMotif = useCallback(
    (id: string) => {
      const cur = latestLayoutRef.current;
      if (!cur) return;
      const nextMotifs = cur.motifs.filter((m) => m.id !== id);
      commitLayout({
        ...cur,
        motifs: nextMotifs,
        selectedMotifId: cur.selectedMotifId === id ? (nextMotifs[nextMotifs.length - 1]?.id ?? null) : cur.selectedMotifId,
      });
    },
    [commitLayout],
  );

  const handleReorderMotif = useCallback(
    (id: string, dir: 'up' | 'down') => {
      const cur = latestLayoutRef.current;
      if (!cur) return;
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
      if (!cur || !composed) return;
      commitLayout(applyWarningFix(cur, composed.grid, fix));
      setHighlightedWarning(null);
    },
    [composed, commitLayout],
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
      if (cur) {
        commitLayout({
          ...cur,
          motifs: cur.motifs.map((m) =>
            m.id === motifId ? { ...m, sourceChartId: created.id, label: created.title } : m,
          ),
        });
      }
      setEditingMotifId(null);
    },
    [queryClient, commitLayout],
  );

  const saveAsChartMutation = useMutation({
    mutationFn: async () => {
      if (!composed || !primaryDoc || !layout) throw new Error('Studio is still loading.');
      return api.createChart({
        title: `${primaryDoc.title} — ${layout.garment === 'beanie' ? 'Beanie' : 'Sweater'}`,
        craft: 'knitting',
        width: composed.grid.cols,
        height: composed.grid.rows,
        palette: composed.doc.palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol, stitch: c.stitch })),
        cells: composed.cells,
        gauge: layout.gauge,
        note: `Created in Garment Studio (${composed.grid.actualWidthCm} × ${composed.grid.actualHeightCm} cm ${layout.garment}).`,
      });
    },
    onSuccess: (created) => {
      setCreateError(null);
      setCreatedChart(created);
      void queryClient.invalidateQueries({ queryKey: ['charts'] });
    },
    onError: (err) => {
      setCreateError(err instanceof Error ? err.message : 'Could not create chart');
    },
  });

  if (chartQuery.isPending || garmentQuery.isPending || (primaryDoc && !layout)) {
    return (
      <div className="paper-dots flex min-h-screen items-center justify-center">
        <span className="inline-flex items-center gap-2 rounded-2xl border border-line bg-cream px-5 py-3 text-sm font-medium text-ink shadow-soft">
          <Loader2 className="h-4 w-4 animate-spin text-teal" /> Loading Garment Studio…
        </span>
      </div>
    );
  }

  if (chartQuery.isError || !primaryDoc || !layout || !composed) {
    return (
      <div className="paper-dots flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">Could not open Garment Studio</h1>
        <p className="max-w-sm text-sm text-ink-soft">The source chart could not be loaded right now.</p>
        <Link to="/" className="btn btn-outline">
          Back to studio
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper text-ink">
      {/* Top Bar */}
      <header className="relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-cream px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            to="/charts/$chartId"
            params={{ chartId: primaryDoc.id }}
            className="icon-btn border border-line bg-white hover:border-ink/30"
            title="Back to chart editor"
            aria-label="Back to chart editor"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Shirt className="hidden h-4 w-4 shrink-0 text-teal sm:block" />
              <h1 className="truncate font-display text-base font-semibold leading-tight text-ink">
                {primaryDoc.title}
              </h1>
            </div>
            <p className="flex items-center gap-1.5 text-[11px] text-ink-soft whitespace-nowrap">
              <span>Garment Studio</span>
              <span aria-hidden="true">·</span>
              <span className={cn(saveStatus === 'error' ? 'text-coral-dark font-semibold' : saveStatus === 'saved' ? 'text-teal-dark' : '')}>
                {saveStatus === 'saving'
                  ? 'Saving to DB…'
                  : saveStatus === 'error'
                    ? saveError || 'Save failed'
                    : saveStatus === 'saved'
                      ? 'Saved to DB'
                      : 'Ready'}
              </span>
            </p>
          </div>
        </div>

        {/* Center Garment Toggle */}
        <div className="flex rounded-xl bg-paper p-1" role="group" aria-label="Garment type">
          {(['beanie', 'sweater'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => handleSwitchGarment(g)}
              aria-pressed={layout.garment === g}
              className={cn(
                'rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition whitespace-nowrap',
                layout.garment === g ? 'bg-ink text-cream shadow-sm' : 'text-ink-soft hover:text-ink',
              )}
            >
              {g}
            </button>
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowLeft((v) => !v)}
            className={cn(
              'icon-btn border',
              showLeft ? 'border-ink/25 bg-paper text-ink' : 'border-line bg-white text-ink-soft',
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
              'icon-btn border',
              showRight ? 'border-ink/25 bg-paper text-ink' : 'border-line bg-white text-ink-soft',
            )}
            title="Toggle knit preview & warnings"
            aria-label="Toggle preview and warnings panel"
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <div className="toolbar-group hidden sm:inline-flex">
            <button
              type="button"
              onClick={handleUndo}
              disabled={pastRef.current.length === 0}
              className="icon-btn h-8 w-8 sm:h-8 sm:w-8"
              title="Undo (⌘Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={futureRef.current.length === 0}
              className="icon-btn h-8 w-8 sm:h-8 sm:w-8"
              title="Redo (⌘⇧Z)"
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => saveMutation.mutate(layout)}
            disabled={saveMutation.isPending}
            className="btn btn-outline hidden px-3 py-1.5 text-xs md:inline-flex"
            title="Save layout now"
          >
            <Save className="h-3.5 w-3.5" /> Save
          </button>

          <button
            type="button"
            onClick={() => saveAsChartMutation.mutate()}
            disabled={saveAsChartMutation.isPending}
            className="btn btn-primary px-3.5 py-1.5 text-xs"
          >
            {saveAsChartMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Save as new chart
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {showLeft && (
          <GarmentLeftRail
            layout={layout}
            grid={composed.grid}
            primaryDoc={primaryDoc}
            sourcesById={sourcesById}
            libraryCharts={libraryQuery.data?.charts ?? []}
            loadingMotifChartId={loadingMotifChartId}
            onPatchLayout={handlePatchLayout}
            onUpdateMotif={handleUpdateMotif}
            onSelectMotif={(id) => handlePatchLayout({ selectedMotifId: id })}
            onAddCurrentChart={() => addMotifFromChart(primaryDoc)}
            onAddLibraryChart={(id) => void handleAddLibraryChart(id)}
            onDuplicateMotif={handleDuplicateMotif}
            onDeleteMotif={handleDeleteMotif}
            onReorderMotif={handleReorderMotif}
            onEditMotif={(id) => setEditingMotifId(id)}
          />
        )}

        <GarmentGridCanvas
          layout={layout}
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
            composed={composed}
            highlightedWarningId={highlightedWarning?.id ?? null}
            onPatchLayout={handlePatchLayout}
            onHighlightWarning={setHighlightedWarning}
            onApplyFix={handleApplyFix}
          />
        )}
      </div>

      {/* Created Chart Toast / Confirmation Banner */}
      {(createdChart || createError) && (
        <div className="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl border border-line-strong bg-cream px-4 py-3 text-xs shadow-pop">
          {createdChart ? (
            <>
              <span className="font-semibold text-ink">Saved “{createdChart.title}”</span>
              <Link
                to="/charts/$chartId"
                params={{ chartId: createdChart.id }}
                className="font-semibold text-teal-dark hover:underline whitespace-nowrap"
              >
                Open editor
              </Link>
              <Link
                to="/make/$chartId"
                params={{ chartId: createdChart.id }}
                className="font-semibold text-coral-dark hover:underline whitespace-nowrap"
              >
                Make mode
              </Link>
            </>
          ) : (
            <span className="font-semibold text-coral-dark">{createError}</span>
          )}
          <button
            type="button"
            onClick={() => {
              setCreatedChart(null);
              setCreateError(null);
            }}
            className="icon-btn h-6 w-6 sm:h-6 sm:w-6"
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
          sourcesById[editingMotif.sourceChartId] ?? (editingMotif.sourceChartId === primaryDoc.id ? primaryDoc : null);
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
