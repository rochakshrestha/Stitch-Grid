import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns3,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Hand,
  Keyboard,
  Loader2,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Rows3,
  SlidersHorizontal,
  Triangle,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  defaultProgress,
  generateInstructions,
  gridColLabel,
  gridRowLabel,
  maxCursorForGrid,
  normalizeProgress,
  type ChartDoc,
  type ChartProgress,
  type InstructionRow,
  type MakeDimMode,
  type MakeDirection,
} from '@stitchgrid/core';
import { api, offlineChartUrl } from '@/lib/api';
import { CRAFT_META, cn, contrastText } from '@/lib/utils';

export const Route = createFileRoute('/make/$chartId')({
  component: MakeModePage,
});

const MIN_CELL = 12;
const MAX_CELL = 52;
const ZOOM_STEP = 4;

interface ActiveChunk {
  colorId: string | null;
  name: string;
  hex: string | null;
  symbol: string;
  count: number;
  stitch?: string | null;
  noStitch?: boolean;
}

function cellKey(r: number, c: number): string {
  return `${r + 1},${c + 1}`;
}

function isCellInActiveLine(
  r: number,
  c: number,
  direction: MakeDirection,
  cursor: number,
  start: 'start' | 'end',
  width: number,
  height: number,
): boolean {
  if (direction === 'row') {
    const targetRow = start === 'start' ? height - cursor : cursor - 1;
    return r === targetRow;
  }
  if (direction === 'column') {
    const targetCol = start === 'start' ? width - cursor : cursor - 1;
    return c === targetCol;
  }
  // diagonal
  if (start === 'start') {
    // Bottom-right corner is diagonal 1
    return height - 1 - r + (width - 1 - c) === cursor - 1;
  }
  // Top-left corner is diagonal 1
  return r + c === cursor - 1;
}

function getActiveLineCoords(
  direction: MakeDirection,
  cursor: number,
  start: 'start' | 'end',
  width: number,
  height: number,
): Array<[number, number]> {
  const coords: Array<[number, number]> = [];
  if (direction === 'row') {
    const r = start === 'start' ? height - cursor : cursor - 1;
    if (r >= 0 && r < height) {
      // Order right-to-left on start='start' (working edge), left-to-right otherwise
      if (start === 'start') {
        for (let c = width - 1; c >= 0; c--) coords.push([r, c]);
      } else {
        for (let c = 0; c < width; c++) coords.push([r, c]);
      }
    }
    return coords;
  }
  if (direction === 'column') {
    const c = start === 'start' ? width - cursor : cursor - 1;
    if (c >= 0 && c < width) {
      if (start === 'start') {
        for (let r = height - 1; r >= 0; r--) coords.push([r, c]);
      } else {
        for (let r = 0; r < height; r++) coords.push([r, c]);
      }
    }
    return coords;
  }
  // diagonal
  const target = cursor - 1;
  if (start === 'start') {
    for (let r = height - 1; r >= 0; r--) {
      const c = width - 1 - (target - (height - 1 - r));
      if (c >= 0 && c < width) coords.push([r, c]);
    }
  } else {
    for (let r = 0; r < height; r++) {
      const c = target - r;
      if (c >= 0 && c < width) coords.push([r, c]);
    }
  }
  return coords;
}

function buildChunksFromCoords(doc: ChartDoc, coords: Array<[number, number]>): ActiveChunk[] {
  const chunks: ActiveChunk[] = [];
  for (const [r, c] of coords) {
    const idx = doc.cells[r]?.[c] ?? -1;
    const color = idx >= 0 ? doc.palette[idx] ?? null : null;
    const id = color?.id ?? null;
    const prev = chunks[chunks.length - 1];
    if (prev && prev.colorId === id) {
      prev.count += 1;
    } else {
      chunks.push({
        colorId: id,
        name: color?.name ?? 'Empty',
        hex: color?.hex ?? null,
        symbol: color?.symbol ?? '',
        count: 1,
        stitch: color?.stitch?.code ?? null,
        noStitch: color?.stitch?.noStitch ?? false,
      });
    }
  }
  return chunks;
}

function directionLabel(dir: MakeDirection): string {
  if (dir === 'column') return 'Column';
  if (dir === 'diagonal') return 'Diagonal';
  return 'Row';
}

function startEdgeLabel(dir: MakeDirection, start: 'start' | 'end'): string {
  if (dir === 'row') return start === 'start' ? 'Bottom ↑' : 'Top ↓';
  if (dir === 'column') return start === 'start' ? 'Right ←' : 'Left →';
  return start === 'start' ? 'Bottom-right ↖' : 'Top-left ↘';
}

function dimLabel(dim: MakeDimMode): string {
  switch (dim) {
    case 'except-current':
      return 'Focus active';
    case 'done':
      return 'Dim done';
    case 'todo':
      return 'Dim todo';
    case 'none':
      return 'No dim';
  }
}

function computeFitCellSize(doc: ChartDoc, containerWidth: number, containerHeight: number): number {
  const gutter = 40;
  const padding = 48;
  const availW = Math.max(180, containerWidth - gutter - padding);
  const availH = Math.max(180, containerHeight - gutter - padding - 64);
  const fitW = Math.floor(availW / Math.max(1, doc.width));
  const fitH = Math.floor(availH / Math.max(1, doc.height));
  return Math.max(MIN_CELL, Math.min(34, Math.min(fitW, fitH)));
}

function MakeModePage() {
  const { chartId } = Route.useParams();
  const queryClient = useQueryClient();

  const chartQuery = useQuery({
    queryKey: ['chart', chartId],
    queryFn: () => api.getChart(chartId),
  });
  const progressQuery = useQuery({
    queryKey: ['progress', chartId],
    queryFn: () => api.getProgress(chartId),
  });

  const [state, setState] = useState<ChartProgress | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [cellSize, setCellSize] = useState<number>(24);
  const [hasAutoFit, setHasAutoFit] = useState(false);
  const [showSymbols, setShowSymbols] = useState(true);
  const [showPanel, setShowPanel] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [touchScrollMode, setTouchScrollMode] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [highlightColorId, setHighlightColorId] = useState<string | null>(null);

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const latestStateRef = useRef<ChartProgress | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragRef = useRef<{ active: boolean; mode: 'mark' | 'unmark'; dirty: boolean }>({
    active: false,
    mode: 'mark',
    dirty: false,
  });

  const doc = chartQuery.data;

  // Hydrate local progress state once loaded
  useEffect(() => {
    if (!doc || !progressQuery.data || state !== null) return;
    const normalized = normalizeProgress(progressQuery.data.state, (d) =>
      maxCursorForGrid(doc.width, doc.height, d),
    );
    setState(normalized);
    latestStateRef.current = normalized;
  }, [doc, progressQuery.data, state]);

  // Keep mobile default panel collapsed so the grid gets breathing room on narrow screens
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setShowPanel(false);
    }
  }, []);

  // Auto-fit cell size once chart & container are ready
  useEffect(() => {
    if (!doc || hasAutoFit) return;
    const el = canvasViewportRef.current;
    const w = el?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth - 360 : 800);
    const h = el?.clientHeight || (typeof window !== 'undefined' ? window.innerHeight - 120 : 600);
    setCellSize(computeFitCellSize(doc, w, h));
    setHasAutoFit(true);
  }, [doc, hasAutoFit]);

  // Close settings popover on outside click
  useEffect(() => {
    if (!showSettings) return;
    const onDown = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setShowSettings(false);
        setConfirmReset(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [showSettings]);

  const saveMutation = useMutation({
    mutationFn: (next: ChartProgress) => api.saveProgress(chartId, next),
    onMutate: () => setSaveStatus('saving'),
    onSuccess: (data) => {
      queryClient.setQueryData(['progress', chartId], data);
      setSaveStatus('saved');
    },
    onError: () => setSaveStatus('error'),
  });

  const commitState = useCallback(
    (next: ChartProgress, debounceMs = 0) => {
      latestStateRef.current = next;
      setState(next);
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (debounceMs > 0) {
        setSaveStatus('saving');
        saveTimerRef.current = setTimeout(() => {
          saveTimerRef.current = null;
          if (latestStateRef.current) saveMutation.mutate(latestStateRef.current);
        }, debounceMs);
      } else {
        saveMutation.mutate(next);
      }
    },
    [saveMutation],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  // Derived data
  const activeProgress = state ?? defaultProgress();
  const maxCursor = doc ? maxCursorForGrid(doc.width, doc.height, activeProgress.direction) : 1;
  const cursor = Math.max(1, Math.min(maxCursor, activeProgress.cursor));
  const doneSet = useMemo(() => new Set(activeProgress.done), [activeProgress.done]);

  const instructions = useMemo(() => (doc ? generateInstructions(doc) : null), [doc]);

  const totalNonEmpty = useMemo(() => {
    if (!doc) return 0;
    let count = 0;
    for (const row of doc.cells) {
      for (const idx of row) {
        if (idx >= 0) count += 1;
      }
    }
    return count;
  }, [doc]);

  const doneNonEmpty = useMemo(() => {
    if (!doc) return 0;
    let count = 0;
    for (const key of doneSet) {
      const [rs, cs] = key.split(',');
      const r = Number(rs) - 1;
      const c = Number(cs) - 1;
      if (r >= 0 && r < doc.height && c >= 0 && c < doc.width && (doc.cells[r]?.[c] ?? -1) >= 0) {
        count += 1;
      }
    }
    return count;
  }, [doc, doneSet]);

  const progressTotal = totalNonEmpty > 0 ? totalNonEmpty : doc ? doc.width * doc.height : 1;
  const progressDone = totalNonEmpty > 0 ? doneNonEmpty : doneSet.size;
  const progressPct = Math.min(100, Math.round((progressDone / Math.max(1, progressTotal)) * 100));

  const activeCoords = useMemo(() => {
    if (!doc) return [];
    return getActiveLineCoords(activeProgress.direction, cursor, activeProgress.start, doc.width, doc.height);
  }, [doc, activeProgress.direction, cursor, activeProgress.start]);

  const activeKeySet = useMemo(() => new Set(activeCoords.map(([r, c]) => cellKey(r, c))), [activeCoords]);

  const activeLineStats = useMemo(() => {
    if (!doc || activeCoords.length === 0) return { total: 0, done: 0, allDone: false, nonEmptyTotal: 0, nonEmptyDone: 0 };
    let done = 0;
    let nonEmptyTotal = 0;
    let nonEmptyDone = 0;
    for (const [r, c] of activeCoords) {
      const isDone = doneSet.has(cellKey(r, c));
      if (isDone) done += 1;
      if ((doc.cells[r]?.[c] ?? -1) >= 0) {
        nonEmptyTotal += 1;
        if (isDone) nonEmptyDone += 1;
      }
    }
    const allDone = activeCoords.length > 0 && done === activeCoords.length;
    return { total: activeCoords.length, done, allDone, nonEmptyTotal, nonEmptyDone };
  }, [doc, activeCoords, doneSet]);

  // Written row instruction for the current line
  const activeInstructionRow: InstructionRow | null = useMemo(() => {
    if (!doc || !instructions || activeProgress.direction !== 'row') return null;
    if (instructions.pattern.mode === 'c2c' && instructions.stitchAware) return null;
    const rowNum = activeProgress.start === 'start' ? cursor : doc.height - cursor + 1;
    return instructions.rows.find((r) => r.row === rowNum) ?? null;
  }, [doc, instructions, activeProgress.direction, activeProgress.start, cursor]);

  const activeChunks: ActiveChunk[] = useMemo(() => {
    if (!doc) return [];
    if (activeInstructionRow) {
      return activeInstructionRow.runs.map((run) => ({
        colorId: run.color?.id ?? null,
        name: run.color?.name ?? 'Empty',
        hex: run.color?.hex ?? null,
        symbol: run.color?.symbol ?? '',
        count: run.count,
        stitch: run.stitch ?? run.color?.stitch?.code ?? null,
        noStitch: run.noStitch ?? run.color?.stitch?.noStitch ?? false,
      }));
    }
    return buildChunksFromCoords(doc, activeCoords);
  }, [doc, activeInstructionRow, activeCoords]);

  const activeColorSummary = useMemo(() => {
    if (!doc) return [];
    const map = new Map<string, { id: string; name: string; hex: string; symbol: string; total: number; done: number; stitch?: string }>();
    for (const [r, c] of activeCoords) {
      const idx = doc.cells[r]?.[c] ?? -1;
      if (idx < 0) continue;
      const color = doc.palette[idx];
      if (!color) continue;
      const existing = map.get(color.id);
      const isDone = doneSet.has(cellKey(r, c));
      if (existing) {
        existing.total += 1;
        if (isDone) existing.done += 1;
      } else {
        map.set(color.id, {
          id: color.id,
          name: color.name,
          hex: color.hex,
          symbol: color.symbol,
          total: 1,
          done: isDone ? 1 : 0,
          stitch: color.stitch?.code,
        });
      }
    }
    return Array.from(map.values());
  }, [doc, activeCoords, doneSet]);

  // Actions
  const updateCursor = useCallback(
    (next: number) => {
      if (!doc) return;
      const cur = latestStateRef.current ?? defaultProgress();
      const max = maxCursorForGrid(doc.width, doc.height, cur.direction);
      const clamped = Math.max(1, Math.min(max, next));
      if (clamped === cur.cursor) return;
      setHighlightColorId(null);
      commitState({ ...cur, cursor: clamped });
    },
    [doc, commitState],
  );

  const updateSettings = useCallback(
    (patch: Partial<Pick<ChartProgress, 'direction' | 'start' | 'dim' | 'brightness'>>) => {
      if (!doc) return;
      const cur = latestStateRef.current ?? defaultProgress();
      const nextDir = patch.direction ?? cur.direction;
      const nextMax = maxCursorForGrid(doc.width, doc.height, nextDir);
      const nextCursor = Math.max(1, Math.min(nextMax, patch.direction ? 1 : cur.cursor));
      const nextBrightness =
        patch.brightness !== undefined ? Math.max(0.15, Math.min(0.75, Number(patch.brightness))) : cur.brightness;
      setHighlightColorId(null);
      commitState({
        ...cur,
        ...patch,
        direction: nextDir,
        cursor: nextCursor,
        brightness: nextBrightness,
      });
    },
    [doc, commitState],
  );

  const markLine = useCallback(
    (mode: 'mark' | 'unmark' | 'toggle') => {
      if (!doc) return;
      const cur = latestStateRef.current ?? defaultProgress();
      const coords = getActiveLineCoords(cur.direction, cur.cursor, cur.start, doc.width, doc.height);
      const nextDone = new Set(cur.done);
      const allMarked = coords.length > 0 && coords.every(([r, c]) => nextDone.has(cellKey(r, c)));
      const shouldMark = mode === 'mark' ? true : mode === 'unmark' ? false : !allMarked;
      for (const [r, c] of coords) {
        const k = cellKey(r, c);
        if (shouldMark) nextDone.add(k);
        else nextDone.delete(k);
      }
      commitState({ ...cur, done: Array.from(nextDone) });
    },
    [doc, commitState],
  );

  const resetAllProgress = useCallback(() => {
    const cur = latestStateRef.current ?? defaultProgress();
    setConfirmReset(false);
    commitState({ ...cur, cursor: 1, done: [] });
  }, [commitState]);

  const handleFit = useCallback(() => {
    if (!doc || !canvasViewportRef.current) return;
    setCellSize(computeFitCellSize(doc, canvasViewportRef.current.clientWidth, canvasViewportRef.current.clientHeight));
  }, [doc]);

  const applyDragCell = useCallback(
    (r: number, c: number, mode: 'mark' | 'unmark') => {
      const cur = latestStateRef.current;
      if (!cur) return;
      const k = cellKey(r, c);
      const nextDone = new Set(cur.done);
      const has = nextDone.has(k);
      if (mode === 'mark' && has) return;
      if (mode === 'unmark' && !has) return;
      if (mode === 'mark') nextDone.add(k);
      else nextDone.delete(k);
      const updated: ChartProgress = { ...cur, done: Array.from(nextDone) };
      latestStateRef.current = updated;
      setState(updated);
      dragRef.current.dirty = true;
    },
    [],
  );

  // Global pointer-up commits any dragged cell marks in one API call
  useEffect(() => {
    const finishDrag = () => {
      if (!dragRef.current.active) return;
      const wasDirty = dragRef.current.dirty;
      dragRef.current.active = false;
      dragRef.current.dirty = false;
      if (wasDirty && latestStateRef.current) {
        saveMutation.mutate(latestStateRef.current);
      }
    };
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [saveMutation]);

  // Auto-scroll active line into view when cursor changes
  useEffect(() => {
    if (!doc || activeCoords.length === 0 || !canvasViewportRef.current) return;
    const mid = activeCoords[Math.floor(activeCoords.length / 2)]!;
    const selector = `[data-make-cell="${mid[0]}-${mid[1]}"]`;
    const el = canvasViewportRef.current.querySelector(selector) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  }, [doc, cursor, activeProgress.direction, activeProgress.start]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'Escape') {
        setShowSettings(false);
        setShowShortcuts(false);
        setConfirmReset(false);
        setHighlightColorId(null);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
        e.preventDefault();
        updateCursor(cursor + 1);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
        e.preventDefault();
        updateCursor(cursor - 1);
        return;
      }
      if (e.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        updateCursor(cursor + 1);
        return;
      }
      if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        markLine('toggle');
        return;
      }
      if (e.key === 'Enter' && tag !== 'BUTTON' && tag !== 'A') {
        e.preventDefault();
        markLine('toggle');
        return;
      }
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setCellSize((s) => Math.min(MAX_CELL, s + ZOOM_STEP));
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        setCellSize((s) => Math.max(MIN_CELL, s - ZOOM_STEP));
        return;
      }
      if (e.key === '0') {
        e.preventDefault();
        handleFit();
        return;
      }
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        setShowSymbols((v) => !v);
        return;
      }
      if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setShowPanel((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [doc, cursor, updateCursor, markLine, handleFit]);

  if (chartQuery.isPending || progressQuery.isPending || (doc && !state)) {
    return (
      <div className="paper-dots flex min-h-screen items-center justify-center">
        <span className="inline-flex items-center gap-2 rounded-2xl border border-line bg-white px-5 py-3 text-sm font-medium text-ink shadow-soft">
          <Loader2 className="h-4 w-4 animate-spin text-teal" /> Loading make mode…
        </span>
      </div>
    );
  }

  if (chartQuery.isError || !doc) {
    return (
      <div className="paper-dots flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="font-display text-2xl font-semibold text-ink">Could not open chart</h1>
        <p className="max-w-sm text-sm text-ink-soft">
          The chart could not be loaded right now. Return to the studio and try again.
        </p>
        <Link to="/" className="btn btn-outline">
          Back to studio
        </Link>
      </div>
    );
  }

  const craftMeta = CRAFT_META[doc.craft];
  const gutterSize = Math.max(24, Math.min(34, Math.round(cellSize * 1.15)));
  const symbolFontSize = Math.max(8, Math.min(16, Math.round(cellSize * 0.44)));
  const dimAlpha = activeProgress.brightness;
  const activeDirWord = directionLabel(activeProgress.direction);
  const currentRowNumber =
    activeProgress.direction === 'row'
      ? activeProgress.start === 'start'
        ? cursor
        : doc.height - cursor + 1
      : null;

  // Adjacent rows for quick look-ahead/back in row mode
  const neighborRows =
    instructions && activeProgress.direction === 'row' && currentRowNumber !== null
      ? [currentRowNumber - 1, currentRowNumber, currentRowNumber + 1]
          .filter((n) => n >= 1 && n <= doc.height)
          .map((n) => instructions.rows.find((r) => r.row === n))
          .filter((r): r is InstructionRow => Boolean(r))
      : [];

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-paper text-ink">
      {/* Top header */}
      <header className="relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-line bg-white/95 px-3 py-2.5 backdrop-blur sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            to="/charts/$chartId"
            params={{ chartId: doc.id }}
            className="icon-btn border border-line bg-cream hover:border-ink/30"
            aria-label="Back to editor"
            title="Back to editor"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate font-display text-base font-semibold leading-tight text-ink sm:text-lg">
                {doc.title}
              </h1>
              <span className={cn('hidden rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider sm:inline-block', craftMeta.chipClass)}>
                {craftMeta.short}
              </span>
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-ink-soft tabular-nums">
              <span className="text-ink">
                {activeDirWord} {cursor} of {maxCursor}
              </span>
              <span>·</span>
              <span className="text-teal-dark font-semibold">
                {progressDone}/{progressTotal} ({progressPct}%)
              </span>
              <span className="hidden sm:inline">·</span>
              <span className="hidden sm:inline">
                {saveStatus === 'saving'
                  ? 'Saving…'
                  : saveStatus === 'error'
                    ? 'Save failed'
                    : saveStatus === 'saved'
                      ? 'Saved'
                      : 'Progress synced'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Zoom controls */}
          <div className="toolbar-group hidden md:inline-flex">
            <button
              type="button"
              onClick={() => setCellSize((s) => Math.max(MIN_CELL, s - ZOOM_STEP))}
              disabled={cellSize <= MIN_CELL}
              className="icon-btn h-8 w-8"
              title="Zoom out (−)"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFit}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-ink tabular-nums hover:bg-white cursor-pointer"
              title="Fit to screen (0)"
            >
              <Maximize2 className="h-3 w-3 text-ink-soft" />
              {cellSize}px
            </button>
            <button
              type="button"
              onClick={() => setCellSize((s) => Math.min(MAX_CELL, s + ZOOM_STEP))}
              disabled={cellSize >= MAX_CELL}
              className="icon-btn h-8 w-8"
              title="Zoom in (+)"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Symbols toggle */}
          <button
            type="button"
            onClick={() => setShowSymbols((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition cursor-pointer',
              showSymbols
                ? 'border-ink bg-ink text-cream'
                : 'border-line-strong bg-cream text-ink hover:bg-white',
            )}
            title="Toggle symbols (S)"
            aria-pressed={showSymbols}
          >
            {showSymbols ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Symbols</span>
          </button>

          {/* Settings popover */}
          <div ref={settingsRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setShowSettings((v) => !v);
                setConfirmReset(false);
              }}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition cursor-pointer',
                showSettings
                  ? 'border-teal bg-teal text-white'
                  : 'border-line-strong bg-cream text-ink hover:bg-white',
              )}
              aria-expanded={showSettings}
              title="Make mode settings"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Options</span>
            </button>

            {showSettings && (
              <div className="absolute right-0 top-10 z-50 w-72 rounded-2xl border border-line-strong bg-white p-4 shadow-pop">
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-display text-sm font-semibold text-ink">Follow-along options</span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      setConfirmReset(false);
                    }}
                    className="icon-btn h-6 w-6"
                    aria-label="Close options"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Direction */}
                <div className="mb-3.5">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-soft">Direction</p>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-paper/70 p-1">
                    {([
                      { id: 'row' as const, label: 'Row', icon: Rows3 },
                      { id: 'column' as const, label: 'Col', icon: Columns3 },
                      { id: 'diagonal' as const, label: 'Diag', icon: Triangle },
                    ]).map(({ id, label, icon: Icon }) => {
                      const active = activeProgress.direction === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => updateSettings({ direction: id })}
                          className={cn(
                            'inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer',
                            active ? 'bg-forest text-cream shadow-sm' : 'text-ink-soft hover:text-ink hover:bg-white/70',
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Start edge */}
                <div className="mb-3.5">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-soft">Start edge</p>
                  <div className="grid grid-cols-2 gap-1 rounded-xl bg-paper/70 p-1">
                    {(['start', 'end'] as const).map((edge) => {
                      const active = activeProgress.start === edge;
                      return (
                        <button
                          key={edge}
                          type="button"
                          onClick={() => updateSettings({ start: edge })}
                          className={cn(
                            'rounded-lg px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer',
                            active ? 'bg-teal text-white shadow-sm' : 'text-ink-soft hover:text-ink hover:bg-white/70',
                          )}
                        >
                          {startEdgeLabel(activeProgress.direction, edge)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Dim mode */}
                <div className="mb-3.5">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-soft">Dimming</p>
                  <div className="grid grid-cols-2 gap-1">
                    {(['except-current', 'done', 'todo', 'none'] as const).map((mode) => {
                      const active = activeProgress.dim === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => updateSettings({ dim: mode })}
                          className={cn(
                            'rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer',
                            active
                              ? 'border-coral bg-coral-soft text-coral-dark'
                              : 'border-line bg-cream text-ink-soft hover:border-line-strong hover:text-ink',
                          )}
                        >
                          {dimLabel(mode)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Brightness */}
                <div className="mb-4">
                  <div className="mb-1 flex items-center justify-between">
                    <label htmlFor="make-dim-brightness" className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                      Dim brightness
                    </label>
                    <span className="text-[11px] font-bold text-ink tabular-nums">
                      {Math.round(dimAlpha * 100)}%
                    </span>
                  </div>
                  <input
                    id="make-dim-brightness"
                    type="range"
                    min={0.15}
                    max={0.75}
                    step={0.05}
                    value={dimAlpha}
                    disabled={activeProgress.dim === 'none'}
                    onChange={(e) => updateSettings({ brightness: Number(e.target.value) })}
                    className="w-full accent-teal cursor-pointer disabled:opacity-40"
                  />
                </div>

                {/* Offline HTML + Reset */}
                <div className="flex flex-col gap-2 border-t border-line pt-3">
                  <a
                    href={offlineChartUrl(doc.id)}
                    className="btn btn-outline w-full justify-center py-2 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" /> Download offline HTML
                  </a>

                  {!confirmReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      disabled={doneSet.size === 0 && cursor === 1}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-semibold text-coral-dark transition hover:border-coral/40 hover:bg-coral-soft/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reset all progress
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 rounded-xl border border-coral/40 bg-coral-soft p-2">
                      <span className="flex-1 text-[11px] font-semibold text-coral-dark">Clear all marks?</span>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-ink hover:bg-cream cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={resetAllProgress}
                        className="rounded-lg bg-coral px-2.5 py-1 text-[11px] font-bold text-white hover:bg-coral-dark cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Offline quick link on desktop */}
          <a
            href={offlineChartUrl(doc.id)}
            className="hidden h-8 items-center gap-1.5 rounded-xl border border-line-strong bg-cream px-2.5 text-xs font-semibold text-ink transition hover:bg-white xl:inline-flex"
            title="Download self-contained offline HTML chart"
          >
            <Download className="h-3.5 w-3.5 text-teal" />
            Offline
          </a>

          {/* Shortcuts help */}
          <button
            type="button"
            onClick={() => setShowShortcuts(true)}
            className="hidden h-8 w-8 items-center justify-center rounded-xl border border-line bg-cream text-ink-soft transition hover:border-ink/30 hover:text-ink sm:inline-flex cursor-pointer"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <Keyboard className="h-3.5 w-3.5" />
          </button>

          {/* Written row panel toggle */}
          <button
            type="button"
            onClick={() => setShowPanel((v) => !v)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition cursor-pointer',
              showPanel
                ? 'border-forest bg-forest text-cream'
                : 'border-line-strong bg-cream text-ink hover:bg-white',
            )}
            title="Toggle written instructions panel (I)"
            aria-pressed={showPanel}
          >
            {showPanel ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
            <span className="hidden md:inline">Written</span>
          </button>
        </div>
      </header>

      {/* Subtle progress bar */}
      <div className="h-1.5 w-full shrink-0 bg-line/70" aria-label={`Overall progress ${progressPct}%`}>
        <div
          className="h-full bg-teal transition-all duration-300 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Main split workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Interactive grid canvas wrapper (anchors floating line controls to canvas width) */}
        <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
          <main
            ref={canvasViewportRef}
            className="editor-bg relative flex min-w-0 flex-1 flex-col overflow-auto p-4 pb-24 sm:p-8 sm:pb-28"
          >
          <div className="m-auto flex flex-col items-start">
            {/* Compact legend strip above grid */}
            <div className="mb-3 flex flex-wrap items-center gap-2 text-[11px] font-medium text-ink-soft">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-coral/35 bg-coral-soft px-2 py-0.5 font-bold text-coral-dark">
                {activeDirWord} {cursor}
              </span>
              <button
                type="button"
                onClick={() => setTouchScrollMode((v) => !v)}
                aria-pressed={touchScrollMode}
                className={cn(
                  'inline-flex touch-manipulation items-center gap-1 rounded-lg border px-2 py-0.5 font-semibold transition active:scale-95 cursor-pointer',
                  touchScrollMode
                    ? 'border-teal bg-teal text-white'
                    : 'border-line bg-white/85 text-ink-soft hover:border-line-strong hover:text-ink',
                )}
              >
                <Hand className="h-3 w-3" />
                {touchScrollMode ? 'Scroll mode · tap to mark' : 'Tap/drag to mark · Scroll'}
              </button>
              {highlightColorId && (
                <button
                  type="button"
                  onClick={() => setHighlightColorId(null)}
                  className="inline-flex touch-manipulation items-center gap-1 rounded-lg bg-butter-soft px-2 py-0.5 font-semibold text-[#7a580c] cursor-pointer hover:bg-butter"
                >
                  Highlighting one color <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Grid card with numbered gutters */}
            <div className="inline-block select-none rounded-2xl border border-line-strong bg-white p-3 shadow-pop">
              {/* Top column numbers */}
              <div className="flex" style={{ paddingLeft: gutterSize }}>
                {Array.from({ length: doc.width }, (_, c) => {
                  const colNum = gridColLabel(c + 1, doc.width);
                  const isActiveCol =
                    activeProgress.direction === 'column' &&
                    c === (activeProgress.start === 'start' ? doc.width - cursor : cursor - 1);
                  const isMajor = colNum % 5 === 0;
                  return (
                    <div
                      key={`col-top-${c}`}
                      className={cn(
                        'flex items-center justify-center rounded-t text-[9px] font-bold tabular-nums leading-none',
                        isActiveCol
                          ? 'bg-coral text-white'
                          : isMajor
                            ? 'text-ink'
                            : 'text-ink-soft/65',
                      )}
                      style={{ width: cellSize, height: 18 }}
                    >
                      {cellSize >= 18 || isActiveCol || isMajor ? colNum : ''}
                    </div>
                  );
                })}
              </div>

              {/* Rows with left gutter */}
              <div className="flex flex-col">
                {doc.cells.map((row, r) => {
                  const rowNum = gridRowLabel(r + 1, doc.height);
                  const isActiveRow =
                    activeProgress.direction === 'row' &&
                    r === (activeProgress.start === 'start' ? doc.height - cursor : cursor - 1);
                  const isMajorRow = rowNum % 5 === 0;

                  return (
                    <div key={`row-${r}`} className="flex items-center">
                      {/* Left row number */}
                      <div
                        className={cn(
                          'flex shrink-0 items-center justify-end rounded-l pr-1.5 text-[9px] font-bold tabular-nums leading-none',
                          isActiveRow
                            ? 'bg-coral text-white'
                            : isMajorRow
                              ? 'text-ink'
                              : 'text-ink-soft/65',
                        )}
                        style={{ width: gutterSize, height: cellSize }}
                      >
                        {cellSize >= 16 || isActiveRow || isMajorRow ? rowNum : ''}
                      </div>

                      {/* Cells */}
                      <div className="flex">
                        {row.map((idx, c) => {
                          const color = idx >= 0 ? doc.palette[idx] ?? null : null;
                          const k = cellKey(r, c);
                          const isDone = doneSet.has(k);
                          const isCurrent = activeKeySet.has(k);
                          const matchesHighlight = !highlightColorId || color?.id === highlightColorId;

                          // Compute opacity based on dim mode
                          let opacity = 1;
                          if (activeProgress.dim === 'except-current') {
                            opacity = isCurrent ? (isDone ? 0.62 : 1) : dimAlpha;
                          } else if (activeProgress.dim === 'done') {
                            opacity = isDone ? dimAlpha : 1;
                          } else if (activeProgress.dim === 'todo') {
                            opacity = isDone ? 1 : dimAlpha;
                          }
                          if (highlightColorId && !matchesHighlight) {
                            opacity = Math.min(opacity, 0.2);
                          }

                          // Active frame borders so the whole active line feels cohesive
                          const borderTop =
                            isCurrent && !isCellInActiveLine(r - 1, c, activeProgress.direction, cursor, activeProgress.start, doc.width, doc.height);
                          const borderBottom =
                            isCurrent && !isCellInActiveLine(r + 1, c, activeProgress.direction, cursor, activeProgress.start, doc.width, doc.height);
                          const borderLeft =
                            isCurrent && !isCellInActiveLine(r, c - 1, activeProgress.direction, cursor, activeProgress.start, doc.width, doc.height);
                          const borderRight =
                            isCurrent && !isCellInActiveLine(r, c + 1, activeProgress.direction, cursor, activeProgress.start, doc.width, doc.height);

                          const colLabel = gridColLabel(c + 1, doc.width);
                          const bg = color?.hex ?? '#f8f4ea';
                          const fg = color ? contrastText(color.hex) : '#7c8a8f';

                          return (
                            <button
                              key={k}
                              data-make-cell={`${r}-${c}`}
                              type="button"
                              onPointerDown={(e) => {
                                if (touchScrollMode) return;
                                if (e.button !== 0 && e.pointerType === 'mouse') return;
                                e.preventDefault();
                                const mode: 'mark' | 'unmark' = isDone ? 'unmark' : 'mark';
                                dragRef.current = { active: true, mode, dirty: false };
                                applyDragCell(r, c, mode);
                              }}
                              onPointerEnter={() => {
                                if (!dragRef.current.active) return;
                                applyDragCell(r, c, dragRef.current.mode);
                              }}
                              onClick={() => {
                                if (!touchScrollMode) return;
                                const cur = latestStateRef.current ?? defaultProgress();
                                const nextDone = new Set(cur.done);
                                const key = cellKey(r, c);
                                if (nextDone.has(key)) nextDone.delete(key);
                                else nextDone.add(key);
                                commitState({ ...cur, done: Array.from(nextDone) });
                              }}
                              aria-label={`Row ${rowNum}, Col ${colLabel}${color ? `, ${color.name}` : ', empty'}${isDone ? ', done' : ''}`}
                              aria-pressed={isDone}
                              title={`Row ${rowNum}, Col ${colLabel} · ${color ? `${color.name}${color.stitch?.code ? ` (${color.stitch.code})` : ''}` : 'Empty'}${isDone ? ' ✓' : ''}`}
                              className={cn(
                                'relative flex items-center justify-center border-b border-r border-ink/15 font-bold transition-opacity duration-100 focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal cursor-pointer',
                                touchScrollMode ? 'touch-auto' : 'touch-none',
                              )}
                              style={{
                                width: cellSize,
                                height: cellSize,
                                backgroundColor: bg,
                                color: fg,
                                opacity,
                                fontSize: symbolFontSize,
                                boxShadow: [
                                  borderTop ? 'inset 0 2px 0 #e0603c' : '',
                                  borderBottom ? 'inset 0 -2px 0 #e0603c' : '',
                                  borderLeft ? 'inset 2px 0 0 #e0603c' : '',
                                  borderRight ? 'inset -2px 0 0 #e0603c' : '',
                                ]
                                  .filter(Boolean)
                                  .join(', ') || undefined,
                                borderTopColor: r === 0 ? 'rgba(29,43,47,0.35)' : undefined,
                              }}
                            >
                              {showSymbols && color?.symbol ? (
                                <span className={cn('leading-none', isDone && 'opacity-55')}>{color.symbol}</span>
                              ) : null}
                              {isDone && (
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    'pointer-events-none absolute flex',
                                    showSymbols && cellSize >= 22
                                      ? 'right-0.5 top-0.5 items-start justify-end'
                                      : 'inset-0 items-center justify-center',
                                  )}
                                >
                                  <span
                                    className="flex items-center justify-center rounded-full bg-teal/90 text-white shadow-xs"
                                    style={{
                                      width:
                                        showSymbols && cellSize >= 22
                                          ? Math.max(9, Math.round(cellSize * 0.34))
                                          : Math.max(8, Math.round(cellSize * 0.42)),
                                      height:
                                        showSymbols && cellSize >= 22
                                          ? Math.max(9, Math.round(cellSize * 0.34))
                                          : Math.max(8, Math.round(cellSize * 0.42)),
                                    }}
                                  >
                                    <Check
                                      style={{
                                        width:
                                          showSymbols && cellSize >= 22
                                            ? Math.max(6, Math.round(cellSize * 0.22))
                                            : Math.max(6, Math.round(cellSize * 0.28)),
                                        height:
                                          showSymbols && cellSize >= 22
                                            ? Math.max(6, Math.round(cellSize * 0.22))
                                            : Math.max(6, Math.round(cellSize * 0.28)),
                                      }}
                                      strokeWidth={3}
                                    />
                                  </span>
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bottom column numbers */}
              <div className="flex" style={{ paddingLeft: gutterSize }}>
                {Array.from({ length: doc.width }, (_, c) => {
                  const colNum = gridColLabel(c + 1, doc.width);
                  const isActiveCol =
                    activeProgress.direction === 'column' &&
                    c === (activeProgress.start === 'start' ? doc.width - cursor : cursor - 1);
                  const isMajor = colNum % 5 === 0;
                  return (
                    <div
                      key={`col-bot-${c}`}
                      className={cn(
                        'flex items-center justify-center rounded-b text-[9px] font-bold tabular-nums leading-none',
                        isActiveCol
                          ? 'bg-coral text-white'
                          : isMajor
                            ? 'text-ink'
                            : 'text-ink-soft/65',
                      )}
                      style={{ width: cellSize, height: 18 }}
                    >
                      {cellSize >= 18 || isActiveCol || isMajor ? colNum : ''}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          </main>

          {/* Floating bottom line-control bar */}
          <div
            className="pointer-events-auto absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-2xl border border-line-strong bg-white/95 p-1.5 shadow-pop backdrop-blur"
            style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }}
          >
            <button
              type="button"
              onClick={() => updateCursor(cursor - 1)}
              disabled={cursor <= 1}
              className="btn btn-outline h-10 touch-manipulation px-3 py-0 text-xs sm:h-11 lg:h-9"
              title="Previous line (← / ↓)"
            >
              {activeProgress.direction === 'column' ? (
                <ChevronLeft className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">Prev</span>
            </button>

            <button
              type="button"
              onClick={() => markLine(activeLineStats.allDone ? 'unmark' : 'mark')}
              className={cn(
                'inline-flex h-10 touch-manipulation items-center gap-1.5 rounded-xl px-4 text-xs font-bold whitespace-nowrap transition cursor-pointer sm:h-11 lg:h-9 lg:px-3.5',
                activeLineStats.allDone
                  ? 'border border-teal bg-teal-soft text-teal-dark hover:bg-teal hover:text-white'
                  : 'bg-teal text-white shadow-[0_3px_0_#14504b] hover:bg-teal-dark active:translate-y-[1px] active:shadow-[0_2px_0_#14504b]',
              )}
              title="Mark / unmark entire active line (M)"
            >
              {activeLineStats.allDone ? <Eraser className="h-3.5 w-3.5" /> : <CheckCheck className="h-3.5 w-3.5" />}
              {activeLineStats.allDone ? 'Clear line' : `Mark ${activeDirWord.toLowerCase()} done`}
            </button>

            {activeColorSummary.length > 0 && (
              <div
                className="hidden max-w-[220px] items-center gap-1 overflow-hidden pl-1 md:flex xl:max-w-[320px]"
                aria-label={`Colors on ${activeDirWord} ${cursor}`}
              >
                {activeColorSummary.slice(0, 4).map((c) => (
                  <span
                    key={c.id}
                    title={`${c.name}: ${c.total} ${c.total === 1 ? 'stitch' : 'stitches'}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-cream px-1.5 py-1 text-[10px] font-bold text-ink"
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-sm border border-ink/20"
                      style={{ backgroundColor: c.hex }}
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">{c.total}</span>
                  </span>
                ))}
                {activeColorSummary.length > 4 && (
                  <span className="shrink-0 text-[10px] font-semibold text-ink-soft tabular-nums">
                    +{activeColorSummary.length - 4}
                  </span>
                )}
              </div>
            )}

            <span className="hidden px-1.5 text-[11px] font-bold text-ink-soft tabular-nums sm:inline">
              {activeLineStats.done}/{activeLineStats.total}
            </span>

            <button
              type="button"
              onClick={() => updateCursor(cursor + 1)}
              disabled={cursor >= maxCursor}
              className="btn btn-primary h-10 touch-manipulation px-3 py-0 text-xs sm:h-11 lg:h-9"
              title="Next line (→ / ↑ / Space)"
            >
              <span className="hidden sm:inline">Next</span>
              {activeProgress.direction === 'column' ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronUp className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Right rail: live written instructions (overlay with backdrop below lg) */}
        {showPanel && (
          <>
            <div
              className="absolute inset-0 z-20 bg-ink/20 backdrop-blur-[1px] lg:hidden"
              onClick={() => setShowPanel(false)}
              aria-hidden="true"
            />
            <aside className="absolute inset-y-0 right-0 z-25 flex w-full max-w-[360px] flex-col border-l border-line-strong bg-cream shadow-pop lg:static lg:z-10 lg:w-80 lg:shadow-none xl:w-[340px]">
            {/* Panel header */}
            <div className="flex items-center justify-between border-b border-line bg-forest px-4 py-3 text-cream">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-butter">
                  Active {activeDirWord}
                </p>
                <div className="flex items-center gap-2">
                  <h2 className="font-display text-lg font-semibold leading-tight tabular-nums">
                    {activeInstructionRow?.label ?? `${activeDirWord} ${cursor}`}
                  </h2>
                  {activeInstructionRow?.side && (
                    <span className="rounded bg-cream/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wider text-cream">
                      {activeInstructionRow.side}
                    </span>
                  )}
                  {activeInstructionRow?.direction && (
                    <span
                      className="inline-flex items-center rounded bg-butter/20 px-1.5 py-0.5 text-[11px] font-bold text-butter"
                      title={activeInstructionRow.direction === 'rtl' ? 'Work right to left' : 'Work left to right'}
                    >
                      {activeInstructionRow.direction === 'rtl' ? (
                        <ArrowLeft className="h-3 w-3" />
                      ) : (
                        <ArrowRight className="h-3 w-3" />
                      )}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPanel(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-cream/75 transition hover:bg-cream/10 hover:text-cream cursor-pointer"
                aria-label="Hide written panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Panel body */}
            <div className="flex-1 overflow-y-auto p-4">
              {/* Line completion mini-bar */}
              <div className="mb-4 rounded-xl border border-line bg-white p-3">
                <div className="mb-1.5 flex items-center justify-between text-[11px]">
                  <span className="font-bold text-ink">Line progress</span>
                  <span className="font-bold text-teal-dark tabular-nums">
                    {activeLineStats.done} / {activeLineStats.total} cells
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-paper">
                  <div
                    className="h-full rounded-full bg-teal transition-all duration-200"
                    style={{
                      width: `${activeLineStats.total > 0 ? Math.round((activeLineStats.done / activeLineStats.total) * 100) : 0}%`,
                    }}
                  />
                </div>
                {activeInstructionRow?.produced !== undefined && (
                  <p className="mt-2 text-[11px] text-ink-soft tabular-nums">
                    Stitch balance: <strong className="text-ink">{activeInstructionRow.used ?? activeInstructionRow.produced} used</strong> →{' '}
                    <strong className="text-ink">{activeInstructionRow.produced} sts</strong>
                    {typeof activeInstructionRow.diff === 'number' && activeInstructionRow.diff !== 0 && (
                      <span className={cn('ml-1.5 font-bold', activeInstructionRow.diff > 0 ? 'text-coral-dark' : 'text-teal-dark')}>
                        ({activeInstructionRow.diff > 0 ? `+${activeInstructionRow.diff}` : activeInstructionRow.diff})
                      </span>
                    )}
                  </p>
                )}
              </div>

              {/* Run-length written readout */}
              <div className="mb-5">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                    Written sequence
                  </h3>
                  <span className="text-[10px] text-ink-soft">
                    {activeChunks.length} {activeChunks.length === 1 ? 'run' : 'runs'}
                  </span>
                </div>
                {activeChunks.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line-strong bg-white/60 p-3 text-xs text-ink-soft">
                    No cells on this line.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {activeChunks.map((chunk, i) => {
                      const isHighlighted = chunk.colorId !== null && highlightColorId === chunk.colorId;
                      return (
                        <button
                          key={`${chunk.colorId ?? 'empty'}-${i}`}
                          type="button"
                          disabled={!chunk.colorId}
                          onClick={() =>
                            setHighlightColorId((prev) => (prev === chunk.colorId ? null : chunk.colorId))
                          }
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-semibold transition cursor-pointer disabled:cursor-default',
                            isHighlighted
                              ? 'border-ink bg-butter-soft text-ink ring-2 ring-butter'
                              : chunk.colorId
                                ? 'border-line bg-white text-ink hover:border-teal'
                                : 'border-dashed border-line-strong bg-paper/50 text-ink-soft',
                          )}
                          title={chunk.colorId ? 'Click to spotlight this color on the grid' : 'Unworked cells'}
                        >
                          {chunk.hex ? (
                            <span
                              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-ink/20 text-[9px] font-bold"
                              style={{ backgroundColor: chunk.hex, color: contrastText(chunk.hex) }}
                            >
                              {chunk.symbol}
                            </span>
                          ) : (
                            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-dashed border-ink/30 text-[9px] text-ink-soft">
                              ·
                            </span>
                          )}
                          <span className="font-bold tabular-nums">{chunk.count}</span>
                          <span className="max-w-[110px] truncate text-ink-soft">
                            {chunk.stitch ? `${chunk.stitch}` : chunk.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Colors used on this line */}
              {activeColorSummary.length > 0 && (
                <div className="mb-5">
                  <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                    Colors on this line
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    {activeColorSummary.map((c) => {
                      const active = highlightColorId === c.id;
                      const complete = c.done === c.total;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setHighlightColorId((prev) => (prev === c.id ? null : c.id))}
                          className={cn(
                            'flex items-center justify-between rounded-xl border px-2.5 py-2 text-left text-xs transition cursor-pointer',
                            active
                              ? 'border-ink bg-butter-soft'
                              : 'border-line bg-white hover:border-line-strong',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-ink/20 text-[10px] font-bold"
                              style={{ backgroundColor: c.hex, color: contrastText(c.hex) }}
                            >
                              {c.symbol}
                            </span>
                            <span className="truncate font-semibold text-ink">
                              {c.name}
                              {c.stitch && (
                                <span className="ml-1 font-mono text-[10px] font-normal text-ink-soft">
                                  ({c.stitch})
                                </span>
                              )}
                            </span>
                          </span>
                          <span
                            className={cn(
                              'ml-2 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                              complete ? 'bg-teal-soft text-teal-dark' : 'bg-paper text-ink-soft',
                            )}
                          >
                            {c.done}/{c.total}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Neighboring rows preview (row mode) */}
              {neighborRows.length > 0 && (
                <div className="mb-4">
                  <h3 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-ink-soft">
                    Nearby rows
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    {neighborRows.map((nr) => {
                      const isActive = nr.row === currentRowNumber;
                      const targetCursor = activeProgress.start === 'start' ? nr.row : doc.height - nr.row + 1;
                      return (
                        <button
                          key={nr.row}
                          type="button"
                          onClick={() => updateCursor(targetCursor)}
                          className={cn(
                            'rounded-xl border p-2.5 text-left transition cursor-pointer',
                            isActive
                              ? 'border-coral bg-coral-soft/60'
                              : 'border-line bg-white/75 hover:border-line-strong hover:bg-white',
                          )}
                        >
                          <div className="mb-0.5 flex items-center justify-between text-[11px]">
                            <span className={cn('font-bold tabular-nums', isActive ? 'text-coral-dark' : 'text-ink')}>
                              {nr.label ?? `Row ${nr.row}`}
                              {nr.side ? ` · ${nr.side}` : ''}
                            </span>
                            <span className="text-[10px] text-ink-soft tabular-nums">{nr.stitches} sts</span>
                          </div>
                          <p className="line-clamp-2 text-[11px] leading-snug text-ink-soft">{nr.text}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Panel footer: mobile zoom + quick reset */}
            <div className="flex items-center justify-between gap-2 border-t border-line bg-white px-4 py-2.5">
              <div className="flex items-center gap-1 md:hidden">
                <button
                  type="button"
                  onClick={() => setCellSize((s) => Math.max(MIN_CELL, s - ZOOM_STEP))}
                  className="icon-btn h-7 w-7 border border-line"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 text-[11px] font-bold tabular-nums">{cellSize}px</span>
                <button
                  type="button"
                  onClick={() => setCellSize((s) => Math.min(MAX_CELL, s + ZOOM_STEP))}
                  className="icon-btn h-7 w-7 border border-line"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
              <a
                href={offlineChartUrl(doc.id)}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-dark hover:underline"
              >
                <Download className="h-3.5 w-3.5" /> Offline HTML
              </a>
              <button
                type="button"
                onClick={() => setShowShortcuts(true)}
                className="hidden items-center gap-1 text-[11px] font-semibold text-ink-soft hover:text-ink lg:inline-flex cursor-pointer"
              >
                <Keyboard className="h-3.5 w-3.5" /> Shortcuts
              </button>
            </div>
          </aside>
          </>
        )}
      </div>

      {/* Shortcuts modal */}
      {showShortcuts && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-forest/50 p-4 backdrop-blur-xs"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line-strong bg-white p-5 shadow-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-ink">Make mode shortcuts</h2>
                <p className="text-xs text-ink-soft">Hands-free stepping while you craft</p>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                className="icon-btn h-8 w-8"
                aria-label="Close shortcuts"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="divide-y divide-line text-sm">
              {[
                { keys: ['↑', '→', 'Space'], desc: 'Next row / column / diagonal' },
                { keys: ['↓', '←'], desc: 'Previous row / column / diagonal' },
                { keys: ['M', 'Enter'], desc: 'Mark or clear active line' },
                { keys: ['+', '−'], desc: 'Zoom grid in / out' },
                { keys: ['0'], desc: 'Fit grid to screen' },
                { keys: ['S'], desc: 'Toggle chart symbols' },
                { keys: ['I'], desc: 'Toggle written instructions panel' },
                { keys: ['?'], desc: 'Toggle this shortcuts list' },
              ].map((item) => (
                <div key={item.desc} className="flex items-center justify-between gap-3 py-2.5">
                  <span className="text-xs font-medium text-ink">{item.desc}</span>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.keys.map((k) => (
                      <kbd
                        key={k}
                        className="rounded-md border border-line-strong bg-cream px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink shadow-xs"
                      >
                        {k}
                      </kbd>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
