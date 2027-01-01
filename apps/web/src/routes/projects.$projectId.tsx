import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useHotkey, useHotkeys } from '@tanstack/react-hotkeys';
import { useGesture } from '@use-gesture/react';
import { toast as sonnerToast } from 'sonner';
import {
  ArrowLeft,
  Check,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Keyboard,
  Layers,
  Loader2,
  Minus,
  MousePointer2,
  Pencil,
  Plus,
  Shirt,
  X,
} from 'lucide-react';
import { garmentTypeLabel } from '@stitchgrid/core';
import { Brand } from '@/components/Brand';
import { GaugeSettingCard } from '@/components/GaugeForm';
import { ShortcutsHelpDialog } from '@/components/ShortcutsHelpDialog';
import { api, garmentRenderUrl, projectInstructionsUrl, projectRenderUrl, type GaugeSpec, type ProjectOp, type ProjectPartView, type ProjectView } from '@/lib/api';
import { formatFinishedSize } from '@/lib/gauge';
import { projectShortcutGroups } from '@/lib/shortcuts';
import { cn, relativeTime } from '@/lib/utils';
import { clampProjectZoom } from '@/lib/zoom';

export const Route = createFileRoute('/projects/$projectId')({
  component: ProjectWorkspacePage,
});

interface CellRef {
  chartId: string;
  row: number;
  col: number;
}

interface CellChange extends CellRef {
  /** Palette index inside the owning part, or -1 to erase. */
  value: number;
}

type Tool = 'pencil' | 'eraser' | 'select';

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Match a colour against a part's own palette (exact hex first, else nearest RGB). */
function colorIndexForPart(part: ProjectPartView, hex: string): number {
  const exact = part.chart.palette.findIndex((c) => c.hex.toLowerCase() === hex.toLowerCase());
  if (exact >= 0) return exact;
  const [r, g, b] = hexToRgb(hex);
  let best = 0;
  let bestD = Infinity;
  part.chart.palette.forEach((c, i) => {
    const [cr, cg, cb] = hexToRgb(c.hex);
    const d = (r - cr) * (r - cr) + (g - cg) * (g - cg) + (b - cb) * (b - cb);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

function projectBounds(project: ProjectView): { width: number; height: number } {
  let width = project.sourceWidth ?? 0;
  let height = project.sourceHeight ?? 0;
  for (const part of project.parts) {
    width = Math.max(width, part.placement.x + part.placement.width);
    height = Math.max(height, part.placement.y + part.placement.height);
  }
  return { width: Math.max(1, width), height: Math.max(1, height) };
}

function applyLocalCells(project: ProjectView, changes: CellChange[]): ProjectView {
  if (changes.length === 0) return project;
  const byChart = new Map<string, CellChange[]>();
  for (const ch of changes) {
    const arr = byChart.get(ch.chartId);
    if (arr) arr.push(ch);
    else byChart.set(ch.chartId, [ch]);
  }
  return {
    ...project,
    parts: project.parts.map((part) => {
      const list = byChart.get(part.chartId);
      if (!list) return part;
      const cells = part.chart.cells.map((row) => row.slice());
      for (const ch of list) {
        const row = cells[ch.row];
        if (row && ch.col >= 0 && ch.col < row.length) row[ch.col] = ch.value;
      }
      return { ...part, chart: { ...part.chart, cells } };
    }),
  };
}

function ToolbarButton({
  active,
  onClick,
  title,
  children,
  disabled,
}: {
  active?: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold transition cursor-pointer disabled:cursor-not-allowed disabled:opacity-40',
        active ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

function ProjectWorkspacePage() {
  const { projectId } = Route.useParams();
  const query = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.getProject(projectId),
  });

  if (query.isLoading) {
    return (
      <div className="paper-dots flex min-h-screen flex-col items-center justify-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-coral" />
        <p className="text-sm font-semibold text-ink-soft">Opening project…</p>
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <div className="paper-dots flex min-h-screen flex-col items-center justify-center px-6 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-soft text-coral-dark">
          <Layers className="h-7 w-7" />
        </div>
        <h1 className="mt-4 font-display text-3xl font-semibold">Project not available</h1>
        <p className="mt-2 max-w-md text-sm text-ink-soft">
          {(query.error as Error)?.message ?? 'This project could not be found.'}
        </p>
        <Link to="/" className="btn btn-dark mt-6">
          <ArrowLeft className="h-4 w-4" />
          Back to studio
        </Link>
      </div>
    );
  }
  return <ProjectWorkspace project={query.data} />;
}

function ProjectWorkspace({ project }: { project: ProjectView }) {
  const queryClient = useQueryClient();
  const chartsLibraryQuery = useQuery({ queryKey: ['charts'], queryFn: api.listCharts });
  const projectsListQuery = useQuery({ queryKey: ['projects'], queryFn: api.listProjects });
  const garmentsLibraryQuery = useQuery({ queryKey: ['garments'], queryFn: api.listGarments });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageViewport, setStageViewport] = useState({ width: 0, height: 800 });
  const pointerRef = useRef<{ mode: 'select' | 'paint'; x: number; y: number } | null>(null);
  const strokeRef = useRef<{
    map: Map<string, CellChange>;
    add: (change: CellChange) => void;
  } | null>(null);

  const orderedParts = useMemo(() => [...project.parts].sort((a, b) => a.order - b.order), [project.parts]);
  const hasParts = orderedParts.length > 0;
  const bounds = useMemo(() => projectBounds(project), [project]);

  const availableCharts = useMemo(() => {
    const assigned = new Set<string>();
    for (const listed of projectsListQuery.data?.projects ?? []) {
      for (const part of listed.parts) assigned.add(part.chartId);
    }
    for (const part of project.parts) assigned.add(part.chartId);
    return (chartsLibraryQuery.data?.charts ?? []).filter((chart) => !assigned.has(chart.id));
  }, [chartsLibraryQuery.data, project.parts, projectsListQuery.data]);

  const availableGarments = useMemo(() => {
    const assigned = new Set<string>();
    for (const listed of projectsListQuery.data?.projects ?? []) {
      for (const garment of listed.garments ?? []) assigned.add(garment.id);
    }
    for (const garment of project.garments) assigned.add(garment.id);
    return (garmentsLibraryQuery.data?.garments ?? []).filter((garment) => !assigned.has(garment.id));
  }, [garmentsLibraryQuery.data, project.garments, projectsListQuery.data]);

  // Track the canvas stage so zoom is relative to the fitted (whole-pattern) size.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const style = window.getComputedStyle(el);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      setStageViewport({
        width: Math.max(1, el.clientWidth - padX),
        height: Math.max(1, window.innerHeight * 0.72),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener('resize', update);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [hasParts]);

  const [tool, setTool] = useState<Tool>('pencil');
  const [activeChartId, setActiveChartId] = useState(() => orderedParts[0]?.chartId ?? '');
  const [selectedHex, setSelectedHex] = useState(() => orderedParts[0]?.chart.palette[0]?.hex ?? '#000000');
  const [selection, setSelection] = useState<CellRef[]>([]);
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [helpOpen, setHelpOpen] = useState(false);
  const [showLabels, setShowLabels] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState('');
  const [chartToAttach, setChartToAttach] = useState('');
  const [garmentToAttach, setGarmentToAttach] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  // Trackpad pinch / Ctrl(⌘)+scroll and two-finger touch pinch zoom, anchored at the pointer.
  useGesture(
    {
      onPinch: ({ offset: [scale], origin, event }) => {
        event?.preventDefault?.();
        const stage = stageRef.current;
        const canvas = canvasRef.current;
        const next = clampProjectZoom(scale);
        if (next === zoomRef.current) return;
        const rect = canvas?.getBoundingClientRect();
        const fx = rect && rect.width > 0 ? (origin[0] - rect.left) / rect.width : 0.5;
        const fy = rect && rect.height > 0 ? (origin[1] - rect.top) / rect.height : 0.5;
        zoomRef.current = next;
        setZoom(next);
        if (!stage || !canvas || !rect) return;
        requestAnimationFrame(() => {
          const updated = canvasRef.current;
          if (!updated) return;
          const nextRect = updated.getBoundingClientRect();
          stage.scrollLeft += nextRect.left + fx * nextRect.width - origin[0];
          stage.scrollTop += nextRect.top + fy * nextRect.height - origin[1];
        });
      },
    },
    {
      target: stageRef,
      eventOptions: { passive: false },
      pinch: {
        from: () => [zoomRef.current, 0],
        scaleBounds: { min: 0.25, max: 12 },
        modifierKey: ['ctrlKey', 'metaKey'],
        pinchOnWheel: true,
      },
    },
  );

  const activePart = orderedParts.find((p) => p.chartId === activeChartId) ?? orderedParts[0] ?? null;
  const fitCanvasWidth =
    stageViewport.width > 0
      ? Math.min(stageViewport.width, stageViewport.height * (bounds.width / Math.max(1, bounds.height)))
      : 0;
  const displayCanvasWidth = fitCanvasWidth > 0 ? Math.max(1, fitCanvasWidth * zoom) : undefined;

  // Keep active part/color valid when parts change or after switching tabs.
  useEffect(() => {
    if (!activePart && orderedParts[0]) {
      setActiveChartId(orderedParts[0].chartId);
      setSelectedHex(orderedParts[0].chart.palette[0]?.hex ?? '#000000');
    }
  }, [activePart, orderedParts]);
  useEffect(() => {
    setLabelDraft(activePart?.label ?? '');
  }, [activePart?.chartId, activePart?.label]);
  useEffect(() => {
    if (!activePart) return;
    if (!activePart.chart.palette.some((c) => c.hex.toLowerCase() === selectedHex.toLowerCase())) {
      const idx = colorIndexForPart(activePart, selectedHex);
      setSelectedHex(activePart.chart.palette[idx]?.hex ?? activePart.chart.palette[0]?.hex ?? '#000000');
    }
  }, [activePart, selectedHex]);

  const setProjectCache = useCallback(
    (next: ProjectView) => {
      queryClient.setQueryData(['project', project.id], next);
    },
    [project.id, queryClient],
  );
  const versionRef = useRef(project.version);
  versionRef.current = project.version;
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const commitChanges = useCallback(
    async (changes: CellChange[], note: string) => {
      if (changes.length === 0) return;
      setError(null);
      const groups = new Map<string, CellChange[]>();
      for (const ch of changes) {
        const arr = groups.get(ch.chartId);
        if (arr) arr.push(ch);
        else groups.set(ch.chartId, [ch]);
      }
      const ops: ProjectOp[] = [];
      for (const [chartId, list] of groups) {
        const part = project.parts.find((p) => p.chartId === chartId);
        if (!part) continue;
        ops.push({
          part: chartId,
          type: 'set',
          cells: list.map((ch) => [ch.row + 1, ch.col + 1, ch.value < 0 ? null : (part.chart.palette[ch.value]?.id ?? null)]),
        });
      }
      if (ops.length === 0) return;
      const run = async () => {
        setSaving(true);
        try {
          const res = await api.projectOps(project.id, ops, note, versionRef.current);
          versionRef.current = res.project.version;
          setProjectCache(res.project);
          queryClient.invalidateQueries({ queryKey: ['projects'] });
          queryClient.invalidateQueries({ queryKey: ['charts'] });
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Could not save the edit.';
          setError(msg);
          sonnerToast.error(msg);
          queryClient.invalidateQueries({ queryKey: ['project', project.id] });
        } finally {
          setSaving(false);
        }
      };
      const next = saveQueueRef.current.then(run, run);
      saveQueueRef.current = next.then(() => undefined, () => undefined);
      await next;
    },
    [project.id, project.parts, queryClient, setProjectCache],
  );

  const hitTest = useCallback(
    (x: number, y: number): { part: ProjectPartView; row: number; col: number } | null => {
      for (let i = orderedParts.length - 1; i >= 0; i--) {
        const part = orderedParts[i]!;
        const p = part.placement;
        if (x < p.x || y < p.y || x >= p.x + p.width || y >= p.y + p.height) continue;
        const cw = p.width / part.chart.width;
        const ch = p.height / part.chart.height;
        const col = Math.floor((x - p.x) / cw);
        const row = Math.floor((y - p.y) / ch);
        if (row >= 0 && row < part.chart.height && col >= 0 && col < part.chart.width) return { part, row, col };
      }
      return null;
    },
    [orderedParts],
  );

  // ---------------- Canvas drawing ----------------

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const b = bounds;
    const baseScale = Math.min(2, 1800 / Math.max(b.width, b.height));
    const bw = Math.max(1, Math.round(b.width * baseScale));
    const bh = Math.max(1, Math.round(b.height * baseScale));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(canvas.width / b.width, 0, 0, canvas.height / b.height, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, b.width, b.height);

    for (const part of orderedParts) {
      const chart = part.chart;
      const p = part.placement;
      const cw = p.width / Math.max(1, chart.width);
      const ch = p.height / Math.max(1, chart.height);
      for (let r = 0; r < chart.height; r++) {
        const row = chart.cells[r]!;
        for (let c = 0; c < chart.width; c++) {
          const v = row[c]!;
          if (v < 0 || v >= chart.palette.length) continue;
          ctx.fillStyle = chart.palette[v]!.hex;
          ctx.fillRect(p.x + c * cw, p.y + r * ch, cw, ch);
        }
      }
      // Faint per-part cell grid
      ctx.strokeStyle = 'rgba(28,42,46,0.12)';
      ctx.lineWidth = Math.max(0.3, Math.min(cw, ch) * 0.05);
      ctx.beginPath();
      for (let c = 0; c <= chart.width; c++) {
        const x = p.x + c * cw;
        ctx.moveTo(x, p.y);
        ctx.lineTo(x, p.y + p.height);
      }
      for (let r = 0; r <= chart.height; r++) {
        const y = p.y + r * ch;
        ctx.moveTo(p.x, y);
        ctx.lineTo(p.x + p.width, y);
      }
      ctx.stroke();

      // Active part outline
      ctx.save();
      if (part.chartId === activeChartId) {
        ctx.strokeStyle = '#0f766e';
        ctx.lineWidth = Math.max(1.5, Math.min(cw, ch) * 0.28);
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = 'rgba(28,42,46,0.32)';
        ctx.lineWidth = Math.max(0.8, Math.min(cw, ch) * 0.1);
        ctx.setLineDash([]);
      }
      ctx.strokeRect(p.x, p.y, p.width, p.height);
      ctx.restore();

      if (showLabels) {
        const fontSize = Math.max(11, Math.min(26, b.width * 0.028));
        ctx.save();
        ctx.font = `700 ${fontSize}px "DM Sans", system-ui, sans-serif`;
        const tag = `${part.label} · ${chart.width}×${chart.height}`;
        const tw = ctx.measureText(tag).width;
        const padX = fontSize * 0.45;
        const boxH = fontSize + fontSize * 0.5;
        const bx = p.x + Math.max(2, fontSize * 0.25);
        const by = p.y + Math.max(2, fontSize * 0.25);
        ctx.fillStyle = part.chartId === activeChartId ? '#0f766e' : 'rgba(29,43,47,0.78)';
        ctx.beginPath();
        ctx.roundRect(bx, by, tw + padX * 2, boxH, fontSize * 0.25);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, bx + padX, by + boxH / 2 + 1);
        ctx.restore();
      }
    }

    // Selection highlight
    if (selection.length > 0) {
      const byChart = new Map<string, Set<number>>();
      for (const s of selection) {
        let set = byChart.get(s.chartId);
        if (!set) {
          set = new Set<number>();
          byChart.set(s.chartId, set);
        }
        set.add(s.row * 10000 + s.col);
      }
      for (const part of orderedParts) {
        const set = byChart.get(part.chartId);
        if (!set) continue;
        const p = part.placement;
        const cw = p.width / Math.max(1, part.chart.width);
        const ch = p.height / Math.max(1, part.chart.height);
        ctx.save();
        ctx.fillStyle = 'rgba(15,118,110,0.32)';
        ctx.strokeStyle = 'rgba(15,118,110,0.85)';
        ctx.lineWidth = Math.max(0.4, Math.min(cw, ch) * 0.08);
        for (const s of selection) {
          if (s.chartId !== part.chartId) continue;
          const x = p.x + s.col * cw;
          const y = p.y + s.row * ch;
          ctx.fillRect(x, y, cw, ch);
          ctx.strokeRect(x, y, cw, ch);
        }
        ctx.restore();
      }
    }

    // Marquee
    if (marquee) {
      const x = Math.min(marquee.x0, marquee.x1);
      const y = Math.min(marquee.y0, marquee.y1);
      const w = Math.abs(marquee.x1 - marquee.x0);
      const h = Math.abs(marquee.y1 - marquee.y0);
      ctx.save();
      ctx.fillStyle = 'rgba(224,122,95,0.14)';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#e07a5f';
      ctx.lineWidth = Math.max(1, b.width * 0.0022);
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }, [activeChartId, bounds, marquee, orderedParts, selection, showLabels]);

  useEffect(() => {
    draw();
  }, [draw]);

  // ---------------- Pointer interaction ----------------

  const pointFromEvent = (e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * bounds.width,
      y: ((e.clientY - rect.top) / rect.height) * bounds.height,
    };
  };

  const selectionInRect = useCallback(
    (x0: number, y0: number, x1: number, y1: number): CellRef[] => {
      const rx0 = Math.min(x0, x1);
      const rx1 = Math.max(x0, x1);
      const ry0 = Math.min(y0, y1);
      const ry1 = Math.max(y0, y1);
      const out: CellRef[] = [];
      if (rx1 - rx0 < 1 && ry1 - ry0 < 1) return out;
      for (const part of orderedParts) {
        const p = part.placement;
        if (rx1 <= p.x || rx0 >= p.x + p.width || ry1 <= p.y || ry0 >= p.y + p.height) continue;
        const cw = p.width / Math.max(1, part.chart.width);
        const ch = p.height / Math.max(1, part.chart.height);
        const c0 = Math.max(0, Math.floor((rx0 - p.x) / cw));
        const c1 = Math.min(part.chart.width - 1, Math.ceil((rx1 - p.x) / cw) - 1);
        const r0 = Math.max(0, Math.floor((ry0 - p.y) / ch));
        const r1 = Math.min(part.chart.height - 1, Math.ceil((ry1 - p.y) / ch) - 1);
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            const left = p.x + c * cw;
            const top = p.y + r * ch;
            if (left + cw > rx0 && left < rx1 && top + ch > ry0 && top < ry1) out.push({ chartId: part.chartId, row: r, col: c });
          }
        }
      }
      return out;
    },
    [orderedParts],
  );

  const beginPaintAt = (x: number, y: number, current: CellChange[], map: Map<string, CellChange>, erase: boolean) => {
    const hit = hitTest(x, y);
    if (!hit) return;
    if (hit.part.chartId !== activeChartId) {
      // Painting into another part activates it so the palette panel follows the pointer.
      setActiveChartId(hit.part.chartId);
    }
    const key = `${hit.part.chartId}:${hit.row}:${hit.col}`;
    if (map.has(key)) return;
    const existing = hit.part.chart.cells[hit.row]![hit.col]!;
    const value = erase ? -1 : colorIndexForPart(hit.part, selectedHex);
    const change: CellChange = { chartId: hit.part.chartId, row: hit.row, col: hit.col, value };
    map.set(key, change);
    current.push(change);
    // Optimistic local update while dragging; server confirms on pointerup.
    const cached = queryClient.getQueryData<ProjectView>(['project', project.id]) ?? project;
    queryClient.setQueryData(['project', project.id], applyLocalCells(cached, [change]));
    void existing;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const p = pointFromEvent(e);
    if (tool === 'select') {
      pointerRef.current = { mode: 'select', x: p.x, y: p.y };
      setMarquee({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      return;
    }
    const erase = tool === 'eraser';
    const map = new Map<string, CellChange>();
    const list: CellChange[] = [];
    pointerRef.current = { mode: 'paint', x: p.x, y: p.y };
    strokeRef.current = {
      map,
      add: (change) => {
        list.push(change);
      },
    };
    beginPaintAt(p.x, p.y, list, map, erase);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const p = pointFromEvent(e);
    if (pointerRef.current?.mode === 'select') {
      setMarquee({ x0: pointerRef.current.x, y0: pointerRef.current.y, x1: p.x, y1: p.y });
      return;
    }
    if (pointerRef.current?.mode === 'paint' && strokeRef.current) {
      const hit = hitTest(p.x, p.y);
      if (!hit) return;
      const key = `${hit.part.chartId}:${hit.row}:${hit.col}`;
      if (strokeRef.current.map.has(key)) return;
      const erase = tool === 'eraser';
      const value = erase ? -1 : colorIndexForPart(hit.part, selectedHex);
      const change: CellChange = { chartId: hit.part.chartId, row: hit.row, col: hit.col, value };
      strokeRef.current.map.set(key, change);
      strokeRef.current.add(change);
      const cached = queryClient.getQueryData<ProjectView>(['project', project.id]) ?? project;
      queryClient.setQueryData(['project', project.id], applyLocalCells(cached, [change]));
    }
  };

  const finishPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const ptr = pointerRef.current;
    const stroke = strokeRef.current;
    pointerRef.current = null;
    strokeRef.current = null;
    if (ptr?.mode === 'select') {
      const p = pointFromEvent(e);
      const x0 = ptr.x;
      const y0 = ptr.y;
      setMarquee(null);
      if (Math.abs(p.x - x0) < 1.5 && Math.abs(p.y - y0) < 1.5) {
        // Simple click clears the selection and selects the clicked part.
        setSelection([]);
        const hit = hitTest(p.x, p.y);
        if (hit) setActiveChartId(hit.part.chartId);
        return;
      }
      setSelection(selectionInRect(x0, y0, p.x, p.y));
      return;
    }
    if (stroke && stroke.map.size > 0) {
      const changes = [...stroke.map.values()];
      void commitChanges(changes, tool === 'eraser' ? 'Erase cells' : 'Draw cells');
    }
  };

  // Selection actions
  const fillSelection = () => {
    if (selection.length === 0) return;
    const changes: CellChange[] = selection.map((s) => {
      const part = project.parts.find((p) => p.chartId === s.chartId);
      const value = part ? colorIndexForPart(part, selectedHex) : 0;
      return { ...s, value };
    });
    setSelection([]);
    void commitChanges(changes, 'Fill selection');
  };

  const eraseSelection = () => {
    if (selection.length === 0) return;
    const changes: CellChange[] = selection.map((s) => ({ ...s, value: -1 }));
    setSelection([]);
    void commitChanges(changes, 'Erase selection');
  };

  // Keyboard shortcuts: Delete/Backspace erases selection, Escape clears selection/tool marquee.
  useHotkeys(
    [
      {
        hotkey: 'Escape',
        callback: () => {
          setSelection([]);
          setMarquee(null);
          pointerRef.current = null;
          strokeRef.current = null;
        },
      },
      {
        hotkey: 'Delete',
        callback: (e) => {
          e.preventDefault();
          eraseSelection();
        },
        options: { enabled: selection.length > 0, preventDefault: false },
      },
      {
        hotkey: 'Backspace',
        callback: (e) => {
          e.preventDefault();
          eraseSelection();
        },
        options: { enabled: selection.length > 0, preventDefault: false },
      },
      { hotkey: 'P', callback: () => setTool('pencil') },
      { hotkey: 'E', callback: () => setTool('eraser') },
      { hotkey: 'V', callback: () => setTool('select') },
      {
        hotkey: '=',
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z * 1.25));
        },
      },
      {
        hotkey: '+',
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z * 1.25));
        },
      },
      {
        hotkey: '-',
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z / 1.25));
        },
      },
      {
        hotkey: '_',
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z / 1.25));
        },
      },
      {
        hotkey: '0',
        callback: (e) => {
          e.preventDefault();
          setZoom(1);
        },
      },
      {
        hotkey: { key: '=', mod: true },
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z * 1.25));
        },
      },
      {
        hotkey: { key: '+', mod: true },
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z * 1.25));
        },
      },
      {
        hotkey: { key: '-', mod: true },
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z / 1.25));
        },
      },
      {
        hotkey: { key: '_', mod: true },
        callback: (e) => {
          e.preventDefault();
          setZoom((z) => clampProjectZoom(z / 1.25));
        },
      },
      {
        hotkey: { key: '0', mod: true },
        callback: (e) => {
          e.preventDefault();
          setZoom(1);
        },
      },
    ],
    { enabled: !helpOpen, ignoreInputs: true, preventDefault: false, stopPropagation: false, conflictBehavior: 'allow' },
  );

  useHotkey(
    '?',
    () => setHelpOpen(true),
    { enabled: !helpOpen, ignoreInputs: true, conflictBehavior: 'allow' },
  );

  useHotkey(
    'Mod+/',
    (e) => {
      e.preventDefault();
      setHelpOpen((v) => !v);
    },
    { enabled: !helpOpen, ignoreInputs: false, conflictBehavior: 'allow' },
  );

  const saveGauge = useCallback(
    async (gauge: GaugeSpec | null) => {
      setError(null);
      const updated = await api.patchProject(project.id, { gauge }, versionRef.current);
      versionRef.current = updated.version;
      setProjectCache(updated);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    [project.id, queryClient, setProjectCache],
  );

  const commitLabel = async () => {
    if (!activePart) return;
    const next = labelDraft.trim();
    if (!next || next === activePart.label) {
      setLabelDraft(activePart.label);
      return;
    }
    setError(null);
    try {
      const updated = await api.patchProjectPart(project.id, activePart.chartId, { label: next }, versionRef.current);
      versionRef.current = updated.version;
      setProjectCache(updated);
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      sonnerToast.success(`Renamed part to "${next}"`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not rename the part.';
      setError(msg);
      sonnerToast.error(msg);
      setLabelDraft(activePart.label);
    }
  };

  const attachChart = async () => {
    if (!chartToAttach || linkBusy) return;
    setError(null);
    setLinkBusy(true);
    try {
      const updated = await api.addProjectPart(project.id, { chartId: chartToAttach }, versionRef.current);
      versionRef.current = updated.version;
      setProjectCache(updated);
      setChartToAttach('');
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['charts'] });
      sonnerToast.success('Chart attached to project');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not attach the chart.';
      setError(msg);
      sonnerToast.error(msg);
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
    } finally {
      setLinkBusy(false);
    }
  };

  const detachChart = async (chartId: string) => {
    if (linkBusy) return;
    setError(null);
    setLinkBusy(true);
    try {
      const updated = await api.removeProjectPart(project.id, chartId, undefined, versionRef.current);
      versionRef.current = updated.version;
      setProjectCache(updated);
      if (activeChartId === chartId) {
        setActiveChartId(updated.parts[0]?.chartId ?? '');
        setSelection([]);
      }
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['charts'] });
      sonnerToast.success('Chart detached from project');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not detach the chart.';
      setError(msg);
      sonnerToast.error(msg);
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
    } finally {
      setLinkBusy(false);
    }
  };

  const attachGarment = async () => {
    if (!garmentToAttach || linkBusy) return;
    setError(null);
    setLinkBusy(true);
    try {
      const updated = await api.addProjectGarment(project.id, garmentToAttach, versionRef.current);
      versionRef.current = updated.version;
      setProjectCache(updated);
      setGarmentToAttach('');
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
      sonnerToast.success('Garment linked to project');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not attach the garment.';
      setError(msg);
      sonnerToast.error(msg);
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
    } finally {
      setLinkBusy(false);
    }
  };

  const detachGarment = async (garmentId: string) => {
    if (linkBusy) return;
    setError(null);
    setLinkBusy(true);
    try {
      const updated = await api.removeProjectGarment(project.id, garmentId, versionRef.current);
      versionRef.current = updated.version;
      setProjectCache(updated);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
      sonnerToast.success('Garment detached from project');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not detach the garment.';
      setError(msg);
      sonnerToast.error(msg);
      void queryClient.invalidateQueries({ queryKey: ['project', project.id] });
    } finally {
      setLinkBusy(false);
    }
  };

  const selectedPartsCount = new Set(selection.map((s) => s.chartId)).size;
  const selectionLabel =
    selection.length > 0
      ? `${selection.length.toLocaleString()} stitch${selection.length === 1 ? '' : 'es'} selected` +
        (selectedPartsCount > 1 ? ` across ${selectedPartsCount} parts` : '')
      : null;

  return (
    <div className="paper-dots min-h-screen">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <Link to="/" className="inline-flex items-center gap-2 text-xs font-semibold text-ink-soft transition hover:text-ink">
            <ArrowLeft className="h-3.5 w-3.5" />
            Studio
          </Link>
          <span className="text-ink-soft/30">/</span>
          <Brand />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate font-display text-xl leading-tight font-semibold sm:text-2xl">{project.title}</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-teal-soft px-2 py-0.5 text-[10px] font-bold tracking-wide text-teal-dark uppercase">
                <Layers className="h-3 w-3" />
                {project.partCount} chart{project.partCount === 1 ? '' : 's'}
              </span>
              {project.garmentCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-coral-soft px-2 py-0.5 text-[10px] font-bold tracking-wide text-coral-dark uppercase">
                  <Shirt className="h-3 w-3" />
                  {project.garmentCount} garment{project.garmentCount === 1 ? '' : 's'}
                </span>
              )}
              <span className="rounded-full bg-ink/5 px-2 py-0.5 text-[10.5px] font-semibold text-ink-soft">v{project.version}</span>
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-soft">
              <span>{project.totalStitches.toLocaleString()} stitches total</span>
              <span className="opacity-40">·</span>
              <span>{project.colorsUsed} colors</span>
              <span className="opacity-40">·</span>
              <span>Updated {relativeTime(project.updatedAt)}</span>
              {saving && (
                <>
                  <span className="opacity-40">·</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-teal-dark">
                    <Loader2 className="h-3 w-3 animate-spin" /> Saving…
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {project.partCount > 0 && (
              <a
                href={projectRenderUrl(project.id, { format: 'png', width: 1800, labels: showLabels, download: true })}
                className="btn btn-outline px-3 py-2 text-[12px]"
                title="Download composite PNG"
              >
                <Download className="h-3.5 w-3.5" />
                Composite PNG
              </a>
            )}
            <a href={projectInstructionsUrl(project.id, 'markdown')} target="_blank" rel="noreferrer" className="btn btn-outline px-3 py-2 text-[12px]">
              <FileText className="h-3.5 w-3.5" />
              Instructions
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1500px] gap-4 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-coral/30 bg-coral-soft px-3 py-2 text-[12px] font-medium text-coral-dark lg:col-span-2">
            <span className="flex-1">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss error" className="rounded p-0.5 hover:bg-black/5">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
        {/* Canvas column */}
        <section className="min-w-0 space-y-3">
          {!hasParts ? (
            <div className="card flex flex-col items-center justify-center border-dashed px-6 py-16 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-soft text-teal-dark">
                <Layers className="h-7 w-7" />
              </span>
              <h2 className="mt-4 font-display text-2xl font-semibold text-ink">No charts in this project yet</h2>
              <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-soft">
                Attach an existing chart from the sidebar to start a composite canvas, or group garments here without any charts.
              </p>
            </div>
          ) : (
            <>
          {/* Part tabs */}
          <div className="card flex flex-wrap items-center gap-1.5 p-2">
            <span className="px-2 text-[10.5px] font-bold tracking-wide text-ink-soft uppercase">Active part</span>
            {orderedParts.map((part) => {
              const active = part.chartId === activeChartId;
              return (
                <button
                  key={part.chartId}
                  type="button"
                  onClick={() => setActiveChartId(part.chartId)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                    active ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
                  )}
                >
                  {part.label}
                  <span className={cn('text-[10px] font-medium tabular-nums', active ? 'text-cream/75' : 'text-ink-soft/70')}>
                    {part.chart.width}×{part.chart.height}
                  </span>
                </button>
              );
            })}
            <span className="ml-auto hidden items-center gap-1.5 pr-1 text-[11px] text-ink-soft md:inline-flex">
              <MousePointer2 className="h-3.5 w-3.5 text-teal" />
              Draw on any part · select across parts
            </span>
          </div>

          {/* Tool bar */}
          <div className="card flex flex-wrap items-center gap-1.5 p-2">
            <ToolbarButton active={tool === 'pencil'} onClick={() => setTool('pencil')} title="Pencil — paint the selected color (P)">
              <Pencil className="h-3.5 w-3.5" />
              Pencil
            </ToolbarButton>
            <ToolbarButton active={tool === 'eraser'} onClick={() => setTool('eraser')} title="Eraser — clear cells (E)">
              <Eraser className="h-3.5 w-3.5" />
              Eraser
            </ToolbarButton>
            <ToolbarButton active={tool === 'select'} onClick={() => setTool('select')} title="Select — drag a marquee across one or more parts (V)">
              <MousePointer2 className="h-3.5 w-3.5" />
              Select
            </ToolbarButton>
            <span className="mx-1 hidden h-5 w-px bg-line sm:block" />
            <ToolbarButton onClick={() => setZoom((z) => Math.max(0.25, Math.round((z - 0.25) * 100) / 100))} title="Zoom out">
              <Minus className="h-3.5 w-3.5" />
            </ToolbarButton>
            <span className="min-w-[42px] text-center text-[11px] font-semibold text-ink-soft tabular-nums">{Math.round(zoom * 100)}%</span>
            <ToolbarButton onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))} title="Zoom in">
              <Plus className="h-3.5 w-3.5" />
            </ToolbarButton>
            <ToolbarButton onClick={() => setZoom(1)} title="Reset zoom to fit">
              Fit
            </ToolbarButton>
            <ToolbarButton onClick={() => setHelpOpen(true)} title="Keyboard shortcuts (?)">
              <Keyboard className="h-3.5 w-3.5" />
              <span className="sr-only">Shortcuts</span>
            </ToolbarButton>
            <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] font-semibold text-ink-soft hover:bg-ink/5">
              <input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} className="accent-[#0f766e]" />
              Labels
            </label>
          </div>

          {selectionLabel && (
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-teal/30 bg-teal-soft/70 px-3 py-2 text-[12px] font-semibold text-teal-dark">
              <Check className="h-4 w-4 shrink-0" />
              <span>{selectionLabel}</span>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <button type="button" onClick={fillSelection} className="btn btn-dark px-2.5 py-1 text-[11.5px]">
                  <Pencil className="h-3 w-3" />
                  Fill with {activePart?.chart.palette.find((c) => c.hex.toLowerCase() === selectedHex.toLowerCase())?.name ?? 'color'}
                </button>
                <button type="button" onClick={eraseSelection} className="btn btn-outline px-2.5 py-1 text-[11.5px]">
                  <Eraser className="h-3 w-3" />
                  Erase
                </button>
                <button type="button" onClick={() => setSelection([])} className="btn btn-outline px-2.5 py-1 text-[11.5px]">
                  <X className="h-3 w-3" />
                  Clear
                </button>
              </div>
            </div>
          )}

          <div ref={stageRef} className="card editor-bg overscroll-contain overflow-auto p-3 sm:p-4">
            <div className={cn(zoom > 1 ? 'mx-auto w-max' : 'flex w-full justify-center')}>
              <canvas
                ref={canvasRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={finishPointer}
                onPointerCancel={finishPointer}
                className={cn(
                  'block h-auto shrink-0 rounded-xl bg-white shadow-[0_10px_30px_-16px_rgba(29,43,47,0.5)] touch-none select-none',
                  displayCanvasWidth === undefined && 'mx-auto max-h-[72vh] w-auto max-w-full',
                  zoom > 1 ? 'mx-auto' : '',
                  tool === 'select' ? 'cursor-crosshair' : 'cursor-cell',
                )}
                style={{
                  width: displayCanvasWidth === undefined ? undefined : `${displayCanvasWidth}px`,
                  imageRendering: 'pixelated',
                }}
                aria-label="Composite project canvas — draw on the active part or drag with Select to select cells across parts"
              />
            </div>
          </div>
          <p className="text-[11.5px] leading-relaxed text-ink-soft">
            Click or drag with <strong className="font-semibold text-ink">Pencil / Eraser</strong> to edit cells — crossing into another part
            automatically targets that part. With <strong className="font-semibold text-ink">Select</strong>, drag a marquee across parts
            (workspace coordinates) to fill or erase every touched stitch in one atomic batch. Changes save automatically; each part keeps
            its own version history.
          </p>
            </>
          )}
        </section>

        {/* Sidebar */}
        <aside className="space-y-3">
          {/* Palette for active part */}
          <div className="card p-4">
            <div className="flex items-center justify-between">
              <div className="label mb-0 flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-teal" />
                Palette · {activePart?.label ?? 'No part'}
              </div>
              <span className="text-[10.5px] font-semibold text-ink-soft tabular-nums">
                {activePart ? `${activePart.chart.palette.length} colors` : ''}
              </span>
            </div>
            {activePart && (
              <>
                <div className="mt-3 grid grid-cols-2 gap-1.5">
                  {activePart.chart.palette.map((color) => {
                    const selected = color.hex.toLowerCase() === selectedHex.toLowerCase();
                    return (
                      <button
                        key={color.id}
                        type="button"
                        onClick={() => setSelectedHex(color.hex)}
                        aria-pressed={selected}
                        className={cn(
                          'flex items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition cursor-pointer',
                          selected ? 'border-ink bg-white shadow-soft' : 'border-line bg-paper/55 hover:border-line-strong hover:bg-white',
                        )}
                      >
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ring-1 ring-black/10"
                          style={{ background: color.hex, color: '#fff', textShadow: '0 0 2px rgba(0,0,0,0.65)' }}
                        >
                          {color.symbol}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-semibold text-ink">{color.name}</span>
                          <span className="block font-mono text-[10px] text-ink-soft">{color.hex}</span>
                        </span>
                        {selected && <Check className="h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.6} />}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2.5 text-[11px] leading-relaxed text-ink-soft">
                  Painting into another part maps this color to its nearest palette color.
                </p>
                <div className="mt-3 flex items-center gap-2 rounded-xl border border-line bg-paper/60 px-2.5 py-2">
                  <span className="h-5 w-5 rounded-md ring-1 ring-black/10" style={{ background: selectedHex }} />
                  <span className="flex-1 text-[11.5px] font-semibold text-ink">
                    Active color <span className="font-mono text-[10.5px] text-ink-soft">{selectedHex}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setTool('eraser')}
                    className={cn(
                      'rounded-lg px-2 py-1 text-[11px] font-semibold transition cursor-pointer',
                      tool === 'eraser' ? 'bg-ink text-cream' : 'text-ink-soft hover:bg-ink/5',
                    )}
                  >
                    Eraser
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Parts list / separate editing */}
          <div className="card p-4">
            <div className="label mb-0 flex items-center justify-between">
              <span>Parts · edit separately</span>
              <span className="text-[10.5px] font-semibold text-ink-soft tabular-nums">{project.partCount}</span>
            </div>
            <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto pr-1">
              {orderedParts.map((part) => {
                const active = part.chartId === activeChartId;
                return (
                  <div
                    key={part.chartId}
                    className={cn(
                      'rounded-2xl border p-2.5 transition',
                      active ? 'border-ink bg-white shadow-soft' : 'border-line bg-cream/55',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveChartId(part.chartId)}
                      className="flex w-full items-center gap-2 text-left cursor-pointer"
                    >
                      <span className={cn('h-2 w-2 rounded-full', active ? 'bg-teal' : 'bg-ink/20')} />
                      <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-ink">{part.label}</span>
                      <span className="rounded-full bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft tabular-nums">v{part.chart.version}</span>
                    </button>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10.5px] text-ink-soft">
                      <span className="font-semibold text-ink tabular-nums">
                        {part.chart.width}×{part.chart.height}
                      </span>
                      <span>·</span>
                      <span>{part.stitches.toLocaleString()} stitches</span>
                      <span>·</span>
                      <span>{part.colorsUsed} colors</span>
                    </div>
                    <div className="mt-1 text-[10px] text-ink-soft/80">
                      box ({part.placement.x}, {part.placement.y}) · {part.placement.width}×{part.placement.height}px · cell{' '}
                      {part.cellWidth}×{part.cellHeight}px
                    </div>
                    {part.finishedSize && (
                      <div className="mt-0.5 text-[10.5px] font-semibold text-teal-dark">
                        Finished {formatFinishedSize(part.finishedSize)}
                      </div>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Link
                        to="/charts/$chartId"
                        params={{ chartId: part.chartId }}
                        className="btn btn-outline px-2 py-1 text-[11px]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open chart editor
                      </Link>
                      <a
                        href={`/api/charts/${part.chartId}/instructions?format=markdown`}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-outline px-2 py-1 text-[11px]"
                      >
                        <FileText className="h-3 w-3" />
                        Sheet
                      </a>
                      <button
                        type="button"
                        onClick={() => void detachChart(part.chartId)}
                        disabled={linkBusy}
                        className="btn btn-outline px-2 py-1 text-[11px] disabled:opacity-50"
                        title="Detach this chart from the project; the chart stays in your library"
                      >
                        <X className="h-3 w-3" />
                        Detach
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {activePart && (
              <div className="mt-3 border-t border-line pt-3">
                <div className="label mb-1.5">Active part label</div>
                <div className="flex items-center gap-2">
                  <input
                    value={labelDraft}
                    onChange={(e) => setLabelDraft(e.target.value)}
                    onBlur={() => void commitLabel()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setLabelDraft(activePart.label);
                    }}
                    maxLength={60}
                    className="input px-2.5 py-1.5 text-[12.5px] font-semibold"
                    aria-label="Rename active part"
                  />
                </div>
                <p className="mt-1.5 text-[10.5px] text-ink-soft">Press Enter or click away to save.</p>
              </div>
            )}

            <div className="mt-3 border-t border-line pt-3">
              <div className="label mb-1.5">Attach existing chart</div>
              <div className="flex items-center gap-2">
                <select
                  value={chartToAttach}
                  onChange={(e) => setChartToAttach(e.target.value)}
                  className="input min-w-0 flex-1 px-2.5 py-1.5 text-[12px]"
                  aria-label="Choose chart to attach"
                  disabled={linkBusy || availableCharts.length === 0}
                >
                  <option value="">
                    {chartsLibraryQuery.isLoading
                      ? 'Loading charts…'
                      : availableCharts.length === 0
                        ? 'No ungrouped charts available'
                        : 'Choose a chart…'}
                  </option>
                  {availableCharts.map((chart) => (
                    <option key={chart.id} value={chart.id}>
                      {chart.title} · {chart.width}×{chart.height}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void attachChart()}
                  disabled={!chartToAttach || linkBusy}
                  className="btn btn-outline shrink-0 px-2.5 py-1.5 text-[11.5px] disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                  Attach
                </button>
              </div>
              <p className="mt-1.5 text-[10.5px] text-ink-soft">
                The chart becomes a composite part and stays editable in its own editor.
              </p>
            </div>
          </div>

          {/* Garments grouped in this project */}
          <div className="card p-4">
            <div className="label mb-0 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5">
                <Shirt className="h-3.5 w-3.5 text-coral-dark" />
                Garments
              </span>
              <span className="text-[10.5px] font-semibold text-ink-soft tabular-nums">{project.garmentCount}</span>
            </div>
            {project.garments.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-line px-3 py-3 text-[11.5px] leading-relaxed text-ink-soft">
                No garments grouped here yet. Attach a standalone Garment Studio project to keep it with this project.
              </p>
            ) : (
              <div className="mt-3 max-h-[360px] space-y-2 overflow-y-auto pr-1">
                {project.garments.map((garment) => (
                  <div key={garment.id} className="rounded-2xl border border-line bg-cream/55 p-2.5">
                    <div className="flex items-start gap-2.5">
                      <img
                        src={garmentRenderUrl(garment.id, {
                          format: 'svg',
                          view: 'mockup',
                          width: 120,
                          grid: false,
                          numbers: false,
                          legend: false,
                          title: false,
                          v: garment.version,
                        })}
                        alt={`Preview of ${garment.title}`}
                        className="h-14 w-14 shrink-0 rounded-lg border border-line bg-white object-contain p-1"
                      />
                      <div className="min-w-0 flex-1">
                        <Link
                          to="/garments/$garmentId"
                          params={{ garmentId: garment.id }}
                          className="block truncate text-[12.5px] font-semibold text-ink hover:text-coral-dark"
                        >
                          {garment.title}
                        </Link>
                        <div className="mt-0.5 text-[10.5px] text-ink-soft">
                          {garmentTypeLabel(garment.garment, garment.frontStyle)} · {garment.widthCm}×{garment.heightCm} cm
                        </div>
                        <div className="mt-0.5 text-[10px] text-ink-soft/80">
                          {garment.motifCount} motif{garment.motifCount === 1 ? '' : 's'}
                          {garment.stripeCount > 0 ? ` · ${garment.stripeCount} stripe${garment.stripeCount === 1 ? '' : 's'}` : ''} · v
                          {garment.version}
                        </div>
                      </div>
                      <span
                        className="mt-0.5 h-3 w-3 shrink-0 rounded-full border border-black/10"
                        style={{ backgroundColor: garment.baseYarnHex }}
                        aria-hidden="true"
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Link
                        to="/garments/$garmentId"
                        params={{ garmentId: garment.id }}
                        className="btn btn-outline px-2 py-1 text-[11px]"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open garment
                      </Link>
                      <button
                        type="button"
                        onClick={() => void detachGarment(garment.id)}
                        disabled={linkBusy}
                        className="btn btn-outline px-2 py-1 text-[11px] disabled:opacity-50"
                        title="Detach this garment from the project; the garment is kept"
                      >
                        <X className="h-3 w-3" />
                        Detach
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-3 border-t border-line pt-3">
              <div className="label mb-1.5">Attach existing garment</div>
              <div className="flex items-center gap-2">
                <select
                  value={garmentToAttach}
                  onChange={(e) => setGarmentToAttach(e.target.value)}
                  className="input min-w-0 flex-1 px-2.5 py-1.5 text-[12px]"
                  aria-label="Choose garment to attach"
                  disabled={linkBusy || availableGarments.length === 0}
                >
                  <option value="">
                    {garmentsLibraryQuery.isLoading
                      ? 'Loading garments…'
                      : availableGarments.length === 0
                        ? 'No ungrouped garments available'
                        : 'Choose a garment…'}
                  </option>
                  {availableGarments.map((garment) => (
                    <option key={garment.id} value={garment.id}>
                      {garment.title} · {garmentTypeLabel(garment.garment, garment.frontStyle)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void attachGarment()}
                  disabled={!garmentToAttach || linkBusy}
                  className="btn btn-outline shrink-0 px-2.5 py-1.5 text-[11.5px] disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                  Attach
                </button>
              </div>
              <p className="mt-1.5 text-[10.5px] text-ink-soft">Garments stay standalone and can be detached at any time.</p>
            </div>
          </div>

          <GaugeSettingCard
            value={project.gauge ?? null}
            previews={orderedParts.map((part) => ({
              label: part.label,
              cols: part.chart.width,
              rows: part.chart.height,
            }))}
            title="Project swatch & finished size"
            description="Applied to every part that doesn’t have its own swatch. Part finished sizes stay visible in the parts list."
            onSave={saveGauge}
          />

          <div className="card p-4 text-[11.282px] leading-relaxed text-ink-soft">
            <div className="label mb-1.5">Composite math</div>
            <div className="flex items-center justify-between">
              <span>Project bounds</span>
              <span className="font-mono text-[11px] text-ink">
                {bounds.width}×{bounds.height}px
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between">
              <span>Total stitches</span>
              <span className="font-semibold text-ink">{project.totalStitches.toLocaleString()}</span>
            </div>
            {project.garmentCount > 0 && (
              <div className="mt-1 flex items-center justify-between">
                <span>Grouped garments</span>
                <span className="font-semibold text-ink">{project.garmentCount}</span>
              </div>
            )}
            {project.parts
              .filter((part) => part.finishedSize)
              .map((part) => (
                <div key={part.chartId} className="mt-1 flex items-center justify-between gap-2">
                  <span className="truncate">{part.label} finished</span>
                  <span className="shrink-0 font-semibold text-teal-dark">{formatFinishedSize(part.finishedSize!)}</span>
                </div>
              ))}
            <div className="mt-1 flex items-center justify-between gap-2">
              <span>Shortcuts</span>
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                className="font-mono text-[10.5px] font-semibold text-teal-dark underline decoration-dotted underline-offset-2 hover:text-ink cursor-pointer"
                title="Open keyboard shortcuts (?)"
              >
                P · E · V · Del · Esc · ?
              </button>
            </div>
          </div>
        </aside>
      </main>
      <ShortcutsHelpDialog
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        groups={projectShortcutGroups}
        subtitle="Project workspace shortcuts and trackpad gestures."
      />
    </div>
  );
}
