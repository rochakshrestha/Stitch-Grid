import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useHotkey, useHotkeys } from '@tanstack/react-hotkeys';
import { useGesture } from '@use-gesture/react';
import { toast as sonnerToast } from 'sonner';
import {
  ArrowLeft,
  BookOpen,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Eye,
  EyeOff,
  Keyboard,
  Loader2,
  Maximize2,
  Minus,
  MoveDiagonal2,
  Pencil,
  Plus,
  RotateCcw,
  Rows3,
  WifiOff,
  X,
} from 'lucide-react';
import {
  CRAFTS,
  computeStats,
  defaultProgress,
  maxCursorForGrid,
  type ChartProgress,
  type MakeDimMode,
  type MakeDirection,
} from '@stitchgrid/core';
import { api, offlineChartUrl } from '@/lib/api';
import { cursorLabel, markedCount, maxCursorFor } from '@/lib/make';
import { MakeCanvas } from '@/components/make/MakeCanvas';
import { ShortcutsHelpDialog } from '@/components/ShortcutsHelpDialog';
import { makeShortcutGroups } from '@/lib/shortcuts';
import { CRAFT_META, cn, contrastText } from '@/lib/utils';

interface MakeModeProps {
  chartId: string;
}

const DIM_OPTIONS: Array<{ value: MakeDimMode; label: string; hint: string }> = [
  { value: 'except-current', label: 'Focus line', hint: 'Dim everything except the active row / column / diagonal' },
  { value: 'done', label: 'Finished', hint: 'Dim lines you have already worked' },
  { value: 'todo', label: 'Upcoming', hint: 'Dim lines you still have to work' },
  { value: 'none', label: 'Off', hint: 'No dimming' },
];

const DIRECTION_OPTIONS: Array<{ value: MakeDirection; label: string; icon: typeof Rows3 }> = [
  { value: 'row', label: 'Rows', icon: Rows3 },
  { value: 'column', label: 'Columns', icon: Columns3 },
  { value: 'diagonal', label: 'Diagonal', icon: MoveDiagonal2 },
];

function localKey(chartId: string) {
  return `stitchgrid:progress:${chartId}`;
}

function readLocalProgress(chartId: string): ChartProgress | null {
  try {
    const raw = window.localStorage.getItem(localKey(chartId));
    if (!raw) return null;
    return JSON.parse(raw) as ChartProgress;
  } catch {
    return null;
  }
}

export function MakeMode({ chartId }: MakeModeProps) {
  const chartQuery = useQuery({
    queryKey: ['chart', chartId],
    queryFn: () => api.getChart(chartId),
    retry: false,
  });
  const doc = chartQuery.data ?? null;
  const stats = useMemo(() => (doc ? computeStats(doc) : null), [doc]);
  const instructionsQuery = useQuery({
    queryKey: ['instructions', chartId, doc?.version, JSON.stringify(doc?.pattern ?? null)],
    queryFn: () => api.instructions(chartId),
    enabled: Boolean(doc),
  });
  const progressQuery = useQuery({
    queryKey: ['progress', chartId],
    queryFn: () => api.getProgress(chartId),
    enabled: Boolean(doc),
    retry: false,
    staleTime: Infinity,
  });

  const [progress, setProgress] = useState<ChartProgress>(() => defaultProgress());
  const [loaded, setLoaded] = useState(false);
  const [cellSize, setCellSize] = useState(26);
  const [showSymbols, setShowSymbols] = useState(true);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'local'>('idle');
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const cellSizeRef = useRef(cellSize);
  cellSizeRef.current = cellSize;
  const saveTimer = useRef<number | null>(null);
  const loadedChartRef = useRef<string | null>(null);
  const warnedLocalRef = useRef(false);

  // Hydrate progress from the API (or local fallback) once per chart.
  useEffect(() => {
    if (!doc) return;
    if (loadedChartRef.current === chartId) return;
    if (progressQuery.isLoading) return;
    loadedChartRef.current = chartId;
    const serverState = progressQuery.data?.state ?? null;
    const local = readLocalProgress(chartId);
    // Prefer server state unless local has newer marks and server has none? Server is the sync source of truth.
    const initial = serverState ?? local ?? defaultProgress();
    const maxCursor = maxCursorForGrid(doc.width, doc.height, initial.direction);
    setProgress({
      ...defaultProgress(),
      ...initial,
      cursor: Math.max(1, Math.min(maxCursor, initial.cursor || 1)),
    });
    setShowSymbols(true);
    setLoaded(true);
  }, [doc, chartId, progressQuery.isLoading, progressQuery.data]);

  // Save progress locally immediately and to the API with a short debounce.
  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(localKey(chartId), JSON.stringify(progress));
    } catch {
      /* ignore storage errors */
    }
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    setSaveState('saving');
    saveTimer.current = window.setTimeout(async () => {
      try {
        await api.saveProgress(chartId, progress);
        warnedLocalRef.current = false;
        setSaveState('saved');
      } catch {
        setSaveState('local');
        if (!warnedLocalRef.current) {
          warnedLocalRef.current = true;
          sonnerToast.info('Progress saved on this device (offline)');
        }
      }
    }, 550);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
    // We only want to react to progress changes; chartId is stable for the route.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, loaded, chartId]);

  useEffect(
    () => () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    },
    [],
  );

  const maxCursor = useMemo(() => {
    if (!doc) return 1;
    return maxCursorFor(doc.width, doc.height, progress.direction);
  }, [doc, progress.direction]);

  const doneSet = useMemo(() => new Set(progress.done), [progress.done]);

  const setCursor = useCallback(
    (next: number) => {
      setProgress((prev) => ({
        ...prev,
        cursor: Math.max(1, Math.min(maxCursor, Math.round(next))),
      }));
    },
    [maxCursor],
  );

  const changeDirection = useCallback(
    (direction: MakeDirection) => {
      if (!doc) return;
      setProgress((prev) => {
        const max = maxCursorForGrid(doc.width, doc.height, direction);
        return { ...prev, direction, cursor: Math.max(1, Math.min(max, prev.cursor)) };
      });
    },
    [doc],
  );

  const toggleCell = useCallback((row: number, col: number) => {
    const key = `${row},${col}`;
    setProgress((prev) => {
      const next = new Set(prev.done);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { ...prev, done: [...next] };
    });
  }, []);

  const fitToView = useCallback(() => {
    if (!doc) return;
    const container = scrollRef.current;
    if (!container) return;
    const cs = Math.min(
      (container.clientWidth - 48) / doc.width,
      (container.clientHeight - 48) / doc.height,
    );
    setCellSize(Math.max(4, Math.min(56, Math.round(cs * 100) / 100)));
  }, [doc]);

  // Initial fit once the chart is loaded, plus refit on window resize if not manually zoomed much.
  useEffect(() => {
    if (!doc) return;
    const t = window.setTimeout(fitToView, 80);
    const onResize = () => {
      // keep current zoom unless it would clip the chart; user can press Fit anytime
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, [doc, fitToView]);

  const zoomBy = (direction: 1 | -1) => {
    setCellSize((s) => {
      const step = direction > 0 ? (s >= 12 ? 2 : 1) : s > 12 ? 2 : 1;
      return Math.max(4, Math.min(72, Math.round((s + direction * step) * 100) / 100));
    });
  };

  // Keyboard navigation and zoom shortcuts.
  useHotkeys(
    [
      { hotkey: 'ArrowRight', callback: () => setCursor(progress.cursor + 1) },
      { hotkey: 'ArrowDown', callback: () => setCursor(progress.cursor + 1) },
      { hotkey: 'ArrowLeft', callback: () => setCursor(progress.cursor - 1) },
      { hotkey: 'ArrowUp', callback: () => setCursor(progress.cursor - 1) },
      {
        hotkey: 'Space',
        callback: (e) => {
          const tag = (e.target as HTMLElement | null)?.tagName;
          if (tag === 'BUTTON' || tag === 'A') return;
          e.preventDefault();
          setCursor(progress.cursor + 1);
        },
      },
      {
        hotkey: 'Shift+Space',
        callback: (e) => {
          const tag = (e.target as HTMLElement | null)?.tagName;
          if (tag === 'BUTTON' || tag === 'A') return;
          e.preventDefault();
          setCursor(progress.cursor - 1);
        },
      },
      { hotkey: 'Home', callback: () => setCursor(1) },
      { hotkey: 'End', callback: () => setCursor(maxCursor) },
      {
        hotkey: '=',
        callback: (e) => {
          e.preventDefault();
          zoomBy(1);
        },
      },
      {
        hotkey: '+',
        callback: (e) => {
          e.preventDefault();
          zoomBy(1);
        },
      },
      {
        hotkey: '-',
        callback: (e) => {
          e.preventDefault();
          zoomBy(-1);
        },
      },
      {
        hotkey: '_',
        callback: (e) => {
          e.preventDefault();
          zoomBy(-1);
        },
      },
      {
        hotkey: '0',
        callback: (e) => {
          e.preventDefault();
          fitToView();
        },
      },
      {
        hotkey: { key: '=', mod: true },
        callback: (e) => {
          e.preventDefault();
          zoomBy(1);
        },
      },
      {
        hotkey: { key: '+', mod: true },
        callback: (e) => {
          e.preventDefault();
          zoomBy(1);
        },
      },
      {
        hotkey: { key: '-', mod: true },
        callback: (e) => {
          e.preventDefault();
          zoomBy(-1);
        },
      },
      {
        hotkey: { key: '_', mod: true },
        callback: (e) => {
          e.preventDefault();
          zoomBy(-1);
        },
      },
      {
        hotkey: { key: '0', mod: true },
        callback: (e) => {
          e.preventDefault();
          fitToView();
        },
      },
    ],
    { enabled: loaded && !helpOpen, ignoreInputs: true, stopPropagation: false, conflictBehavior: 'allow' },
  );

  useHotkey(
    '?',
    () => setHelpOpen(true),
    { enabled: loaded && !helpOpen, ignoreInputs: true, conflictBehavior: 'allow' },
  );

  useHotkey(
    'Mod+/',
    (e) => {
      e.preventDefault();
      setHelpOpen((v) => !v);
    },
    { enabled: loaded && !helpOpen, ignoreInputs: false, conflictBehavior: 'allow' },
  );

  // Trackpad pinch / Ctrl(⌘)+scroll and two-finger touch pinch zoom, anchored at the pointer.
  useGesture(
    {
      onPinch: ({ offset: [scale], origin, event }) => {
        event?.preventDefault?.();
        const vp = scrollRef.current;
        if (!vp) return;
        const canvas = vp.querySelector<HTMLCanvasElement>('[data-make-canvas]');
        const next = Math.max(4, Math.min(72, Math.round(scale * 100) / 100));
        if (next === cellSizeRef.current) return;
        const rect = canvas?.getBoundingClientRect();
        const fx = rect && rect.width > 0 ? (origin[0] - rect.left) / rect.width : 0.5;
        const fy = rect && rect.height > 0 ? (origin[1] - rect.top) / rect.height : 0.5;
        cellSizeRef.current = next;
        setCellSize(next);
        if (!canvas || !rect) return;
        requestAnimationFrame(() => {
          const updated = vp.querySelector<HTMLCanvasElement>('[data-make-canvas]');
          if (!updated) return;
          const nextRect = updated.getBoundingClientRect();
          vp.scrollLeft += nextRect.left + fx * nextRect.width - origin[0];
          vp.scrollTop += nextRect.top + fy * nextRect.height - origin[1];
        });
      },
    },
    {
      target: scrollRef,
      eventOptions: { passive: false },
      pinch: {
        from: () => [cellSizeRef.current, 0],
        scaleBounds: { min: 4, max: 72 },
        modifierKey: ['ctrlKey', 'metaKey'],
        pinchOnWheel: true,
      },
    },
  );

  if (chartQuery.isLoading || (!doc && !chartQuery.isError)) {
    return (
      <div className="paper-dots flex h-screen flex-col items-center justify-center gap-3 text-ink-soft">
        <Loader2 className="h-7 w-7 animate-spin text-coral" />
        <div className="font-display text-xl font-semibold text-ink">Opening make mode…</div>
      </div>
    );
  }

  if (!doc || !stats) {
    return (
      <div className="paper-dots flex min-h-screen items-center justify-center px-5">
        <div className="card max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-coral-soft text-coral-dark">
            <RotateCcw className="h-5 w-5" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-semibold">Chart not available</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            {chartQuery.error instanceof Error ? chartQuery.error.message : 'This chart could not be loaded.'}
          </p>
          <Link to="/" className="btn btn-dark mt-5">
            <ArrowLeft className="h-4 w-4" /> All charts
          </Link>
        </div>
      </div>
    );
  }

  const ins = instructionsQuery.data;
  const marked = markedCount(doc, doneSet);
  const percent = stats.totalStitches > 0 ? Math.round((marked / stats.totalStitches) * 100) : 0;
  const meta = CRAFT_META[doc.craft] ?? CRAFT_META.pixel;
  const startLabel =
    progress.direction === 'row'
      ? progress.start === 'start'
        ? 'Top'
        : 'Bottom'
      : progress.direction === 'column'
        ? progress.start === 'start'
          ? 'Left'
          : 'Right'
        : progress.start === 'start'
          ? 'Top-left'
          : 'Bottom-right';

  // Current written row for the active row/diagonal cursor.
  const currentWrittenRow = (() => {
    if (!ins) return null;
    if (ins.pattern.mode === 'c2c') {
      if (progress.direction === 'diagonal') return ins.rows.find((r) => r.row === progress.cursor) ?? null;
      return null;
    }
    if (progress.direction !== 'row') return null;
    // Written rows are numbered from the bottom up; map the progress cursor to that row number.
    const writtenRow = progress.start === 'start' ? doc.height - progress.cursor + 1 : progress.cursor;
    return ins.rows.find((r) => r.row === writtenRow) ?? null;
  })();

  const jumpToWrittenRow = (rowNumber: number) => {
    if (!ins) return;
    if (ins.pattern.mode === 'c2c') {
      setProgress((prev) => ({
        ...prev,
        direction: 'diagonal',
        cursor: Math.max(1, Math.min(maxCursorForGrid(doc.width, doc.height, 'diagonal'), rowNumber)),
      }));
      return;
    }
    const cursor = progress.start === 'start' ? doc.height - rowNumber + 1 : rowNumber;
    setProgress((prev) => ({
      ...prev,
      direction: 'row',
      cursor: Math.max(1, Math.min(doc.height, cursor)),
    }));
  };

  const savedLabel =
    saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : saveState === 'local' ? 'Saved on this device' : 'Ready';

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-paper text-ink">
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line bg-cream px-3 sm:px-4">
        <Link
          to="/charts/$chartId"
          params={{ chartId }}
          className="icon-btn qtip"
          data-tip="Back to editor"
          aria-label="Back to editor"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h1 className="truncate font-display text-[17px] leading-tight font-semibold">{doc.title}</h1>
            <span className={cn('pill hidden sm:inline-flex', meta.chipClass)}>{meta.short}</span>
          </div>
          <div className="flex items-center gap-2 truncate text-[11px] text-ink-soft">
            <span className="truncate">
              Make mode · {cursorLabel(progress.direction, progress.cursor, progress.start)}
            </span>
            <span className="hidden items-center gap-1 md:inline-flex">
              · {CRAFTS[doc.craft].name} · {doc.width}×{doc.height}
            </span>
          </div>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-ink/10">
            <div className="h-full rounded-full bg-teal transition-all" style={{ width: `${percent}%` }} />
          </div>
          <span className="text-[11px] font-semibold text-ink-soft tabular-nums">{percent}%</span>
        </div>
        <span
          className={cn(
            'hidden rounded-full px-2 py-1 text-[10.5px] font-semibold md:inline-flex',
            saveState === 'local' ? 'bg-butter-soft text-[#7a5a0d]' : 'bg-ink/5 text-ink-soft',
          )}
        >
          {savedLabel}
        </span>
        <button
          type="button"
          onClick={() => setHelpOpen(true)}
          className="icon-btn qtip"
          data-tip="Keyboard shortcuts · ?"
          aria-label="Keyboard shortcuts"
        >
          <Keyboard className="h-4 w-4" />
        </button>
        <a
          href={offlineChartUrl(chartId)}
          className="icon-btn qtip"
          data-tip="Save offline copy"
          aria-label="Save offline copy"
        >
          <WifiOff className="h-4 w-4" />
        </a>
        <button
          type="button"
          onClick={() => setInstructionsOpen((v) => !v)}
          className={cn('btn btn-outline px-3 py-1.5 text-[12px] xl:hidden', instructionsOpen && 'bg-ink text-cream')}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Pattern sheet</span>
        </button>
        <Link to="/charts/$chartId" params={{ chartId }} className="btn btn-dark hidden px-3 py-1.5 text-[12px] sm:inline-flex">
          <Pencil className="h-3.5 w-3.5" /> Edit chart
        </Link>
      </header>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* Controls */}
        <aside className="thin-scroll flex max-h-[34dvh] w-full shrink-0 flex-col gap-3.5 overflow-y-auto border-b border-line bg-cream p-3 sm:p-4 lg:max-h-none lg:w-[292px] lg:border-r lg:border-b-0">
          <section className="rounded-2xl border border-line bg-white/70 p-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Follow along</h2>
              <span className="rounded-full bg-teal-soft px-2 py-0.5 text-[10.5px] font-bold text-teal-dark tabular-nums">{percent}%</span>
            </div>
            <div className="mt-2 flex items-baseline justify-between gap-2">
              <div className="font-display text-2xl leading-tight font-semibold">{cursorLabel(progress.direction, progress.cursor, progress.start)}</div>
              <div className="text-[11px] font-medium text-ink-soft tabular-nums">
                {progress.cursor}/{maxCursor}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <button
                type="button"
                onClick={() => setCursor(progress.cursor - 1)}
                disabled={progress.cursor <= 1}
                className="btn btn-outline h-10 px-2 py-2 text-[12px]"
                aria-label="Previous line"
              >
                <ChevronLeft className="h-4 w-4" /> Prev
              </button>
              <input
                type="number"
                min={1}
                max={maxCursor}
                value={progress.cursor}
                onChange={(e) => setCursor(Number(e.target.value))}
                className="input h-10 w-[68px] px-2 py-2 text-center text-sm font-semibold tabular-nums"
                aria-label="Jump to line"
              />
              <button
                type="button"
                onClick={() => setCursor(progress.cursor + 1)}
                disabled={progress.cursor >= maxCursor}
                className="btn btn-primary h-10 px-2 py-2 text-[12px]"
                aria-label="Next line"
              >
                Next <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-2.5 flex items-center gap-1.5">
              <span className="text-[10.5px] font-medium text-ink-soft">Start from</span>
              <div className="ml-auto inline-flex rounded-lg border border-line bg-paper/70 p-0.5">
                {(['start', 'end'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setProgress((prev) => ({ ...prev, start: s }))}
                    aria-pressed={progress.start === s}
                    className={cn(
                      'rounded-md px-2 py-1 text-[10.5px] font-semibold transition cursor-pointer',
                      progress.start === s ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-white hover:text-ink',
                    )}
                  >
                    {s === 'start'
                      ? progress.direction === 'row'
                        ? 'Top'
                        : progress.direction === 'column'
                          ? 'Left'
                          : 'Top-left'
                      : progress.direction === 'row'
                        ? 'Bottom'
                        : progress.direction === 'column'
                          ? 'Right'
                          : 'Bottom-right'}
                  </button>
                ))}
              </div>
            </div>
            <p className="mt-2 text-[10.5px] leading-snug text-ink-soft">
              Arrow keys move the cursor · {startLabel} is line 1. Tap or drag on the chart to mark cells done.
            </p>
          </section>

          <section className="rounded-2xl border border-line bg-white/70 p-3.5">
            <h2 className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Cursor direction</h2>
            <div className="grid grid-cols-3 gap-1.5">
              {DIRECTION_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => changeDirection(option.value)}
                  aria-pressed={progress.direction === option.value}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[11px] font-semibold transition cursor-pointer',
                    progress.direction === option.value
                      ? 'border-ink bg-ink text-cream shadow-[0_2px_0_#0a1517]'
                      : 'border-line bg-cream text-ink-soft hover:border-line-strong hover:bg-white hover:text-ink',
                  )}
                >
                  <option.icon className="h-4 w-4" />
                  {option.label}
                </button>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-white/70 p-3.5">
            <h2 className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Dimming</h2>
            <div className="grid grid-cols-2 gap-1.5">
              {DIM_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setProgress((prev) => ({ ...prev, dim: option.value }))}
                  aria-pressed={progress.dim === option.value}
                  title={option.hint}
                  className={cn(
                    'rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition cursor-pointer',
                    progress.dim === option.value
                      ? 'border-teal bg-teal-soft text-teal-dark'
                      : 'border-line bg-cream text-ink-soft hover:border-line-strong hover:bg-white hover:text-ink',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <label className={cn('mt-3 block', progress.dim === 'none' && 'opacity-45')}>
              <span className="mb-1 flex items-center justify-between text-[10.5px] font-semibold text-ink-soft">
                <span>Dim strength</span>
                <span className="font-mono tabular-nums">{Math.round(progress.brightness * 100)}%</span>
              </span>
              <input
                type="range"
                min={0.15}
                max={0.75}
                step={0.05}
                value={progress.brightness}
                disabled={progress.dim === 'none'}
                onChange={(e) => setProgress((prev) => ({ ...prev, brightness: Number(e.target.value) }))}
                className="h-1.5 w-full cursor-pointer accent-[#22736c] disabled:cursor-not-allowed"
              />
            </label>
          </section>

          <section className="rounded-2xl border border-line bg-white/70 p-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Marked cells</h2>
              <span className="text-[11px] font-semibold text-ink tabular-nums">
                {marked}/{stats.totalStitches}
              </span>
            </div>
            <p className="mt-1.5 text-[10.5px] leading-snug text-ink-soft">
              Tap or drag across stitches to mark them done. Marks are saved to this chart and sync across devices using this server.
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setProgress((prev) => ({ ...prev, done: [] }))}
                disabled={doneSet.size === 0}
                className="btn btn-outline h-8 px-2.5 py-1.5 text-[11px]"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Clear marks
              </button>
              <span className="ml-auto inline-flex items-center gap-1 text-[10.5px] font-medium text-ink-soft">
                <CheckCheck className="h-3.5 w-3.5 text-teal" /> {marked} done
              </span>
            </div>
          </section>

          <div className="mt-auto grid grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border border-line bg-paper/60 px-2.5 py-2">
              <div className="font-display text-lg leading-tight font-semibold">{doc.width}×{doc.height}</div>
              <div className="text-[10px] font-medium tracking-wide text-ink-soft uppercase">Grid</div>
            </div>
            <div className="rounded-xl border border-line bg-paper/60 px-2.5 py-2">
              <div className="font-display text-lg leading-tight font-semibold">{stats.colorsUsed}</div>
              <div className="text-[10px] font-medium tracking-wide text-ink-soft uppercase">Colors</div>
            </div>
          </div>
        </aside>

        {/* Canvas workspace */}
        <main className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex min-h-12 shrink-0 flex-wrap items-center gap-1.5 border-b border-line bg-cream/80 px-3 py-2 backdrop-blur">
            <div className="flex items-center gap-1 rounded-xl border border-line bg-white/70 p-0.5">
              <button type="button" onClick={() => setCellSize((s) => Math.max(4, Math.round((s - (s > 12 ? 2 : 1)) * 100) / 100))} className="icon-btn h-8 w-8" aria-label="Zoom out">
                <Minus className="h-4 w-4" />
              </button>
              <span className="w-12 text-center font-mono text-[11px] font-semibold text-ink-soft tabular-nums">{Math.round(cellSize)}px</span>
              <button type="button" onClick={() => setCellSize((s) => Math.min(72, Math.round((s + (s >= 12 ? 2 : 1)) * 100) / 100))} className="icon-btn h-8 w-8" aria-label="Zoom in">
                <Plus className="h-4 w-4" />
              </button>
            </div>
            <button type="button" onClick={fitToView} className="btn btn-outline h-8 px-2.5 py-1.5 text-[11px]">
              <Maximize2 className="h-3.5 w-3.5" /> Fit
            </button>
            <button
              type="button"
              onClick={() => setShowSymbols((v) => !v)}
              className={cn('btn btn-outline h-8 px-2.5 py-1.5 text-[11px]', showSymbols && 'bg-ink/5')}
              aria-pressed={showSymbols}
            >
              {showSymbols ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              Symbols
            </button>
            <div className="ml-auto flex items-center gap-1.5 text-[11px] text-ink-soft">
              {currentWrittenRow ? (
                <span className="hidden max-w-[42vw] truncate rounded-full bg-butter-soft px-2.5 py-1 font-medium text-[#7a5a0d] md:inline-flex">
                  {currentWrittenRow.label ?? `Row ${currentWrittenRow.row}`}: {currentWrittenRow.text}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => setInstructionsOpen((v) => !v)}
                className="icon-btn xl:hidden"
                aria-label="Toggle pattern sheet"
              >
                <BookOpen className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div ref={scrollRef} className="editor-bg thin-scroll overscroll-contain relative min-h-0 flex-1 overflow-auto">
            <div className="flex min-h-full w-max min-w-full items-center justify-center p-3 sm:p-6">
              {loaded ? (
                <MakeCanvas
                  doc={doc}
                  cellSize={cellSize}
                  cursor={progress.cursor}
                  direction={progress.direction}
                  start={progress.start}
                  dim={progress.dim}
                  brightness={progress.brightness}
                  done={doneSet}
                  showSymbols={showSymbols}
                  onToggleCell={toggleCell}
                  scrollContainerRef={scrollRef}
                />
              ) : (
                <div className="flex items-center gap-2 text-sm text-ink-soft">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading your progress…
                </div>
              )}
            </div>
          </div>
          <footer className="flex h-8 shrink-0 items-center justify-between gap-3 border-t border-line bg-cream px-3 text-[11px] font-medium text-ink-soft">
            <span className="truncate">
              <span className="font-semibold text-ink">{cursorLabel(progress.direction, progress.cursor, progress.start)}</span>
              <span className="hidden sm:inline"> · tap / drag on stitches to mark them done · arrows move the cursor</span>
            </span>
            <span className="hidden shrink-0 items-center gap-2 sm:flex">
              <span>{stats.totalStitches} stitches</span>
              <span className="text-ink-soft/40">·</span>
              <span>{stats.colorsUsed} colors</span>
              <span className="text-ink-soft/40">·</span>
              <span>v{doc.version}</span>
            </span>
          </footer>
        </main>

        {/* Pattern sheet side panel */}
        {instructionsOpen && (
          <div className="fixed inset-0 z-20 bg-ink/25 backdrop-blur-[1px] xl:hidden" onClick={() => setInstructionsOpen(false)} />
        )}
        <aside
          className={cn(
            'thin-scroll fixed inset-y-0 right-0 z-30 flex w-[min(360px,92vw)] shrink-0 flex-col overflow-y-auto border-l border-line bg-cream shadow-pop transition-transform xl:static xl:z-auto xl:flex xl:w-[340px] xl:shadow-none',
            instructionsOpen ? 'translate-x-0' : 'translate-x-full xl:translate-x-0',
          )}
        >
          <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-[0.1em] text-teal uppercase">
                <BookOpen className="h-3.5 w-3.5" /> Pattern sheet
              </div>
              <h2 className="mt-0.5 font-display text-lg leading-tight font-semibold">{doc.title}</h2>
            </div>
            <button type="button" onClick={() => setInstructionsOpen(false)} className="icon-btn h-8 w-8 xl:hidden" aria-label="Close pattern sheet">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="space-y-4 p-4">
            {instructionsQuery.isLoading ? (
              <div className="flex items-center gap-2 text-xs text-ink-soft">
                <Loader2 className="h-4 w-4 animate-spin" /> Writing your pattern sheet…
              </div>
            ) : instructionsQuery.isError ? (
              <div className="rounded-xl border border-coral/30 bg-coral-soft p-3 text-xs text-coral-dark">
                {(instructionsQuery.error as Error).message}
              </div>
            ) : ins ? (
              <>
                <div className="rounded-2xl border border-ink/15 bg-white/80 p-3 shadow-soft">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Current line</span>
                    <span className="rounded-full bg-butter-soft px-2 py-0.5 text-[10px] font-bold text-[#7a5a0d]">
                      {cursorLabel(progress.direction, progress.cursor, progress.start)}
                    </span>
                  </div>
                  {currentWrittenRow ? (
                    <>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-display text-lg font-semibold">{currentWrittenRow.label ?? `Row ${currentWrittenRow.row}`}</span>
                        {currentWrittenRow.side && (
                          <span className="rounded bg-ink/6 px-1.5 py-0.5 text-[10px] font-bold text-ink-soft">{currentWrittenRow.side}</span>
                        )}
                        {currentWrittenRow.direction && (
                          <span className="text-[11px] text-ink-soft">{currentWrittenRow.direction === 'rtl' ? '←' : '→'}</span>
                        )}
                      </div>
                      <p className="mt-1.5 text-[13px] leading-relaxed font-medium text-ink">
                        {currentWrittenRow.text}
                      </p>
                      {currentWrittenRow.produced !== undefined && (
                        <p className="mt-1 text-[11px] text-ink-soft">
                          {currentWrittenRow.used ?? currentWrittenRow.stitches} used → {currentWrittenRow.produced} produced
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-xs leading-relaxed text-ink-soft">
                      {progress.direction === 'row' || ins.pattern.mode === 'c2c'
                        ? 'Switch to Row / Diagonal cursor mode to highlight the written row for the current cursor.'
                        : 'The written instruction for this line is shown in the full list below. Columns and diagonal cursors work directly on the chart.'}
                    </p>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-[10.5px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
                    {ins.stitchAware ? 'Written rows' : 'Color legend'}
                  </h3>
                  <div className="space-y-1.5">
                    {ins.colors.map((color) => (
                      <div key={color.id} className="flex items-center gap-2 rounded-xl border border-line bg-white/60 px-2 py-1.5">
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-bold ring-1 ring-black/10"
                          style={{ background: color.hex, color: contrastText(color.hex) }}
                        >
                          {color.symbol}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink">{color.name}</span>
                        {color.stitch && (
                          <span className="rounded bg-ink/6 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-soft">
                            {color.stitch.code}
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-ink-soft tabular-nums">{color.count}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h3 className="mb-2 text-[10.5px] font-semibold tracking-[0.1em] text-ink-soft uppercase">All rows</h3>
                  <div className="space-y-1">
                    {ins.rows.map((row) => {
                      const active = currentWrittenRow?.row === row.row;
                      return (
                        <button
                          key={row.row}
                          type="button"
                          onClick={() => jumpToWrittenRow(row.row)}
                          className={cn(
                            'flex w-full items-start gap-2 rounded-xl border px-2 py-1.5 text-left transition cursor-pointer',
                            active
                              ? 'border-ink bg-white shadow-soft'
                              : 'border-transparent hover:border-line hover:bg-white/70',
                          )}
                        >
                          <span className="w-6 shrink-0 pt-0.5 text-right font-mono text-[10px] leading-4 text-ink-soft">{row.row}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-[10px] font-semibold text-ink-soft">{row.label ?? `Row ${row.row}`}</span>
                            <span className="block text-[11.5px] leading-snug font-medium text-ink">{row.text}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </aside>
      </div>
      <ShortcutsHelpDialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        groups={makeShortcutGroups}
        subtitle="Make mode navigation and trackpad gestures."
      />
    </div>
  );
}
