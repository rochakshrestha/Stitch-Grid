import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { useHotkeys } from '@tanstack/react-hotkeys';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Download,
  Grid3x3,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Ruler,
  Shirt,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  RIB_OPTIONS,
  analyzeImage,
  composeMotifPlacements,
  crownDecreaseSchedule,
  gaugeMetrics,
  longestFloatInRow,
  motifHeightForWidth,
  nearestMultiple,
  planPanelGrid,
  ribStitchMultiple,
  scaleMotifCells,
  wrapIndex,
  type GaugeSpec,
  type PaletteColor,
  type PanelPlan,
  type RibType,
  type RgbaImage,
} from '@stitchgrid/core';
import { Brand } from '@/components/Brand';
import { CylinderView } from '@/components/beanie/CylinderView';
import { FlatPlacementCanvas } from '@/components/beanie/FlatPlacementCanvas';
import { StaticGridPreview } from '@/components/beanie/StaticGridPreview';
import { readImageDimensions } from '@/lib/imageDimensions';
import { cn } from '@/lib/utils';

/* ------------------------------------------------------------------ */
/* Sample motif                                                        */
/* ------------------------------------------------------------------ */

const SAMPLE_PALETTE: PaletteColor[] = [
  { id: 'pine', name: 'Deep Pine', hex: '#1f4a45', symbol: 'P' },
  { id: 'coral', name: 'Ember Coral', hex: '#e0603c', symbol: 'C' },
  { id: 'butter', name: 'Marigold', hex: '#f5c95b', symbol: 'B' },
  { id: 'teal', name: 'Spruce Teal', hex: '#2c8a80', symbol: 'T' },
];

const DEFAULT_BASE_YARN = '#f4ecd9';
const NEUTRAL_BASE_YARNS = [
  { name: 'Oat cream', hex: DEFAULT_BASE_YARN },
  { name: 'Charcoal', hex: '#2a3236' },
  { name: 'Heather gray', hex: '#b8b2a6' },
];

function makeSampleMotif(): number[][] {
  const size = 24;
  const cells: number[][] = [];
  for (let y = 0; y < size; y++) {
    const row: number[] = [];
    for (let x = 0; x < size; x++) {
      const dx = Math.abs(x - 11.5);
      const dy = Math.abs(y - 11.5);
      const sum = dx + dy;
      const max = Math.max(dx, dy);
      const min = Math.min(dx, dy);
      const diff = Math.abs(dx - dy);
      let v = -1;
      if (sum <= 1.1) v = 2;
      else if (sum <= 2.6) v = 1;
      else if (sum <= 3.6) v = 3;
      else if (min <= 1.1 && max <= 10.5) v = max >= 9.6 ? 1 : max >= 4.6 && max <= 5.6 ? 2 : 0;
      else if (min <= 2.6 && min > 1.1 && max >= 5.6 && max <= 6.6) v = 3;
      else if (diff <= 0.6 && max <= 7.6 && max > 3.6) v = max >= 6.6 ? 1 : 3;
      else if (dx >= 9.6 && dy >= 9.6 && sum <= 21.6) v = 3;
      row.push(v);
    }
    cells.push(row);
  }
  return cells;
}

const SAMPLE_MOTIF = makeSampleMotif();

/* ------------------------------------------------------------------ */
/* Domain types & constants                                            */
/* ------------------------------------------------------------------ */

interface MotifSource {
  id: string;
  title: string;
  cells: number[][];
  palette: PaletteColor[];
  /** Visual width / height of the source artwork. */
  aspect: number;
  sample?: boolean;
}

interface Placement {
  id: string;
  sourceId: string;
  label: string;
  col: number;
  row: number;
  width: number;
  repeatGroupId?: string;
  repeatCount?: number;
}

interface ResolvedPlacement extends Placement {
  height: number;
  source: MotifSource;
  /** Scaled motif cells re-indexed into the shared project palette. */
  paletteCells: number[][];
}

interface PlanOk {
  ok: true;
  plan: PanelPlan;
  totalHeight: number;
  brimRows: number;
  bodyRows: number;
  crownRows: number;
}

interface PlanErr {
  ok: false;
  error: string;
}

type FitPresetId = 'snug' | 'classic' | 'relaxed';

const FIT_PRESETS: Array<{ id: FitPresetId; label: string; easeCm: number }> = [
  { id: 'snug', label: 'Snug', easeCm: 6 },
  { id: 'classic', label: 'Classic', easeCm: 4 },
  { id: 'relaxed', label: 'Relaxed', easeCm: 2 },
];

const HEAD_PRESETS = [
  { label: 'Child', cm: 50 },
  { label: 'Adult', cm: 56 },
  { label: 'Large', cm: 60 },
];

const GAUGE_PRESETS = [
  { label: 'Chunky', stitches: 12, rows: 16 },
  { label: 'Worsted', stitches: 18, rows: 24 },
  { label: 'DK', stitches: 21, rows: 30 },
  { label: 'Fingering', stitches: 28, rows: 36 },
];

const WEDGE_OPTIONS = [6, 8, 10, 12];

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

let idSeq = 0;
function nextId(prefix: string): string {
  idSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${idSeq}`;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y) {
    [x, y] = [y, x % y];
  }
  return x || 1;
}

function lcm(a: number, b: number): number {
  return Math.abs(Math.round(a) * Math.round(b)) / gcd(a, b);
}

function wrapFloat(v: number, m: number): number {
  return ((v % m) + m) % m;
}

function cmForStitchCount(stitches: number, stitchesPerCm: number): number {
  const base = round2(stitches / stitchesPerCm);
  for (const delta of [0, -0.01, 0.01, -0.02, 0.02, -0.03, 0.03]) {
    const cm = round2(base + delta);
    if (Math.round(cm * stitchesPerCm) === stitches) return cm;
  }
  return base;
}

function sourceTitleBase(title: string): string {
  return (
    title
      .replace(/\(sample\)/gi, '')
      .replace(/\.(png|jpe?g|webp|gif|bmp|tiff?)$/i, '')
      .trim()
      .slice(0, 18) || 'Motif'
  );
}

function nextPlacementLabel(source: MotifSource, existing: Placement[], sourceId: string): string {
  const base = sourceTitleBase(source.title);
  let n = existing.filter((p) => p.sourceId === sourceId).length + 1;
  let label = `${base} ${n}`;
  while (existing.some((p) => p.label === label)) {
    n += 1;
    label = `${base} ${n}`;
  }
  return label;
}

function makeSampleSource(): MotifSource {
  return {
    id: 'sample-snowflake',
    title: 'Nordic snowflake (sample)',
    cells: SAMPLE_MOTIF,
    palette: SAMPLE_PALETTE,
    aspect: 1,
    sample: true,
  };
}

function maxMotifWidth(source: MotifSource, plan: PanelPlan): number {
  const byHeight = Math.floor((plan.rows * source.aspect) / plan.cellAspect);
  return Math.max(1, Math.min(plan.cols, byHeight));
}

function describePosition(col: number, width: number, cols: number): string {
  if (cols <= 0) return '';
  const centerFrac = wrapFloat(col + width / 2, cols) / cols;
  const delta = wrapFloat(centerFrac - 0.25 + 0.5, 1) - 0.5; // -0.5..0.5 around the tube, 0 = front centre
  const deg = delta * 360;
  const a = Math.abs(deg);
  const side = deg >= 0 ? 'right' : 'left';
  if (a <= 18) return 'front centre';
  if (a >= 162) return 'back centre';
  if (a >= 72 && a <= 108) return `${side} side`;
  if (a < 72) return `front ${side}`;
  return `back ${side}`;
}

function describeEase(ease: number): string {
  if (ease < -0.05) return 'finished is larger than the head — will be loose';
  if (ease > 8.5) return 'very snug negative ease — may stretch a lot';
  if (ease >= 5.5) return 'snug negative ease';
  if (ease >= 3.5) return 'classic negative ease';
  if (ease >= 1.5) return 'relaxed negative ease';
  return 'very little negative ease';
}

/* ------------------------------------------------------------------ */
/* Image decode → quantized source motif                               */
/* ------------------------------------------------------------------ */

const MAX_SOURCE_FILE_BYTES = 30 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 40_000_000;

async function fileToRgba(file: File): Promise<RgbaImage> {
  if (file.size > MAX_SOURCE_FILE_BYTES) {
    throw new Error('Image file is too large (maximum 30 MB).');
  }
  const dimensions = await readImageDimensions(file);
  if (dimensions && dimensions.width * dimensions.height > MAX_SOURCE_PIXELS) {
    throw new Error('Image dimensions are too large (maximum 40 megapixels).');
  }
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error('Could not decode that image in this browser.');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

function sourceFromImage(file: File, image: RgbaImage): MotifSource {
  const longSide = 40;
  const cols = image.width >= image.height ? longSide : Math.max(1, Math.round((longSide * image.width) / image.height));
  const rows = image.height >= image.width ? longSide : Math.max(1, Math.round((longSide * image.height) / image.width));
  const analysis = analyzeImage(image, {
    grid: {
      offsetX: 0,
      offsetY: 0,
      cellWidth: image.width / cols,
      cellHeight: image.height / rows,
      cols,
      rows,
    },
    sample: 'majority',
    maxColors: 12,
    background: 'auto',
    backgroundTolerance: 36,
  });
  return {
    id: nextId('source'),
    title: file.name,
    cells: analysis.cells,
    palette: analysis.palette,
    aspect: image.width / image.height,
  };
}

/* ------------------------------------------------------------------ */
/* UI primitives                                                       */
/* ------------------------------------------------------------------ */

function NumberField({
  label,
  value,
  onCommit,
  min = 0.1,
  max = 500,
  step = 1,
  integer = false,
  suffix,
  disabled,
  className,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  suffix?: string;
  disabled?: boolean;
  className?: string;
}) {
  const format = (n: number) => {
    if (!Number.isFinite(n)) return '';
    if (integer) return String(Math.round(n));
    return String(Math.round(n * 100) / 100);
  };
  const [text, setText] = useState(() => format(value));
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!focusedRef.current) setText(format(value));
  }, [value, integer]);

  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return;
    onCommit(integer ? Math.round(n) : n);
  };

  return (
    <label className={cn('block', disabled && 'opacity-45', className)}>
      <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">{label}</span>
      <span className="relative flex items-center">
        <input
          type="number"
          value={text}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          onFocus={(e) => {
            focusedRef.current = true;
            e.currentTarget.select();
          }}
          onBlur={(e) => {
            focusedRef.current = false;
            commit(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value.trim() === '' || !Number.isFinite(n)) setText(format(value));
          }}
          onChange={(e) => {
            setText(e.target.value);
            commit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className="input px-2.5 py-1.5 pr-8 text-[13px] font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        {suffix && (
          <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-medium text-ink-soft">{suffix}</span>
        )}
      </span>
    </label>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string; hint?: string }>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex w-full rounded-xl border border-line bg-paper/70 p-0.5">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          title={opt.hint}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={cn(
            'flex-1 rounded-[10px] px-2 py-1.5 text-[11.5px] font-semibold whitespace-nowrap transition cursor-pointer',
            value === opt.value ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Advisories                                                          */
/* ------------------------------------------------------------------ */

interface Advisory {
  id: string;
  severity: 'warn' | 'info';
  title: string;
  detail: string;
  actionLabel?: string;
  onApply?: () => void;
}

function AdvisoryList({ items }: { items: Advisory[] }) {
  if (items.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-teal/25 bg-teal-soft/50 px-3 py-3 text-[12px] font-semibold text-teal-dark">
        <Check className="h-4 w-4 shrink-0" />
        No practical issues found with these settings.
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div
          key={item.id}
          className={cn(
            'rounded-2xl border px-3 py-2.5',
            item.severity === 'warn' ? 'border-coral/30 bg-coral-soft/45' : 'border-line bg-paper/50',
          )}
        >
          <div className="flex items-start gap-2">
            {item.severity === 'warn' ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-coral-dark" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
            )}
            <div className="min-w-0 flex-1">
              <div className={cn('text-[12.5px] font-semibold', item.severity === 'warn' ? 'text-coral-dark' : 'text-ink')}>
                {item.title}
              </div>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-soft">{item.detail}</p>
              {item.actionLabel && item.onApply && (
                <button
                  type="button"
                  onClick={item.onApply}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-ink bg-ink px-2.5 py-1.5 text-[11.5px] font-semibold text-cream shadow-[0_2px_0_#0a1517] transition hover:bg-forest cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  {item.actionLabel}
                </button>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main prototype                                                      */
/* ------------------------------------------------------------------ */

type Step = 1 | 2 | 3;

export function BeanieDesignPrototype() {
  const [step, setStep] = useState<Step>(1);

  // Step 2: size, fit & yarn gauge
  const [headCircumference, setHeadCircumference] = useState(56);
  const [fitPreset, setFitPreset] = useState<FitPresetId>('classic');
  const [finishedCircumference, setFinishedCircumference] = useState(52);
  const [brimHeight, setBrimHeight] = useState(5);
  const [bodyHeight, setBodyHeight] = useState(12);
  const [crownHeight, setCrownHeight] = useState(7);
  const [ribType, setRibType] = useState<RibType>('2x2');
  const [wedgeCount, setWedgeCount] = useState(8);
  const [gauge, setGauge] = useState({ swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30 });

  // Step 3: motif library, placements & base yarn
  const [sources, setSources] = useState<MotifSource[]>(() => [makeSampleSource()]);
  const [activeSourceId, setActiveSourceId] = useState('sample-snowflake');
  const [placements, setPlacements] = useState<Placement[]>([]);
  const [selectedPlacementId, setSelectedPlacementId] = useState<string | null>(null);
  const [previewMove, setPreviewMove] = useState<{ id: string; col: number; row: number } | null>(null);
  const [newMotifWidth, setNewMotifWidth] = useState(24);
  const [repeatAroundCount, setRepeatAroundCount] = useState(8);
  const [baseColorHex, setBaseColorHex] = useState(DEFAULT_BASE_YARN);
  const [trueProportions, setTrueProportions] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSource = sources.find((s) => s.id === activeSourceId) ?? sources[0]!;

  const gaugeState = useMemo((): { gauge: GaugeSpec | null; error: string | null } => {
    const values = [gauge.swatchWidthCm, gauge.swatchHeightCm, gauge.stitches, gauge.rows];
    if (!values.every((v) => Number.isFinite(v) && v > 0)) {
      return { gauge: null, error: 'Every swatch value must be a positive number.' };
    }
    return { gauge: { ...gauge }, error: null };
  }, [gauge]);

  const gaugeInfo = useMemo(() => {
    if (!gaugeState.gauge) return null;
    try {
      return gaugeMetrics(gaugeState.gauge);
    } catch {
      return null;
    }
  }, [gaugeState.gauge]);

  const planInfo = useMemo<PlanOk | PlanErr>(() => {
    if (!gaugeState.gauge) return { ok: false, error: gaugeState.error ?? 'Invalid gauge.' };
    try {
      if (![finishedCircumference, brimHeight, bodyHeight, crownHeight].every((v) => Number.isFinite(v) && v > 0)) {
        throw new Error('Finished circumference and band heights must all be positive.');
      }
      const totalHeight = brimHeight + bodyHeight + crownHeight;
      const plan = planPanelGrid({ widthCm: finishedCircumference, heightCm: totalHeight }, gaugeState.gauge);
      const brimRows = Math.max(1, Math.round(brimHeight * plan.rowsPerCm));
      const crownRows = Math.max(1, Math.round(crownHeight * plan.rowsPerCm));
      const bodyRows = plan.rows - brimRows - crownRows;
      if (bodyRows < 1) {
        throw new Error('Body height is too small for this gauge — reduce brim/crown or increase body height.');
      }
      return { ok: true, plan, totalHeight, brimRows, bodyRows, crownRows };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not solve this beanie size.' };
    }
  }, [finishedCircumference, brimHeight, bodyHeight, crownHeight, gaugeState]);

  const projectPalette = useMemo(() => {
    const list: PaletteColor[] = [];
    const seen = new Set<string>();
    for (const source of sources) {
      for (const color of source.palette) {
        const key = color.hex.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(color);
      }
    }
    return { list, indexByHex: new Map(list.map((c, i) => [c.hex.toLowerCase(), i])) };
  }, [sources]);

  const effectivePlacements = useMemo(
    () =>
      placements.map((p) =>
        previewMove && p.id === previewMove.id ? { ...p, col: previewMove.col, row: previewMove.row } : p,
      ),
    [placements, previewMove],
  );

  const resolvedPlacements = useMemo<ResolvedPlacement[]>(() => {
    if (!planInfo.ok) return [];
    const { plan } = planInfo;
    return effectivePlacements.map((p) => {
      const source = sources.find((s) => s.id === p.sourceId) ?? sources[0]!;
      const height = motifHeightForWidth(p.width, source.aspect, plan.cellAspect);
      const scaled = scaleMotifCells(source.cells, p.width, height);
      const remap = source.palette.map((c) => projectPalette.indexByHex.get(c.hex.toLowerCase()) ?? -1);
      const paletteCells = scaled.map((row) => row.map((v) => (v >= 0 ? (remap[v] ?? -1) : -1)));
      return { ...p, height, source, paletteCells };
    });
  }, [effectivePlacements, sources, planInfo, projectPalette]);

  const emptyBaseCells = useMemo(() => {
    if (!planInfo.ok) return [];
    return Array.from({ length: planInfo.plan.rows }, () => new Array<number>(planInfo.plan.cols).fill(-1));
  }, [planInfo]);

  const composition = useMemo(() => {
    if (!planInfo.ok || emptyBaseCells.length === 0) return null;
    return composeMotifPlacements(
      emptyBaseCells,
      resolvedPlacements.map((p) => ({ id: p.id, col: p.col, row: p.row, cells: p.paletteCells })),
      { wrapX: true },
    );
  }, [planInfo, emptyBaseCells, resolvedPlacements]);

  const placementCellsById = useMemo(() => {
    const map: Record<string, number[][]> = {};
    for (const p of resolvedPlacements) map[p.id] = p.paletteCells;
    return map;
  }, [resolvedPlacements]);

  const selectedResolved = resolvedPlacements.find((p) => p.id === selectedPlacementId) ?? null;

  const baseYarnOptions = useMemo(() => {
    const seen = new Set<string>();
    const options = [
      ...NEUTRAL_BASE_YARNS,
      ...projectPalette.list.map((c) => ({ name: c.name, hex: c.hex })),
    ];
    if (!options.some((o) => o.hex.toLowerCase() === baseColorHex.toLowerCase())) {
      options.unshift({ name: 'Custom base', hex: baseColorHex });
    }
    return options.filter((o) => {
      const key = o.hex.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [projectPalette, baseColorHex]);

  /* ------------------------------ Upload ------------------------------ */

  const handleFile = useCallback(
    async (file: File) => {
      setSourceError(null);
      if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(file.name)) {
        setSourceError('Choose an image file (PNG, JPG, WebP…).');
        return;
      }
      setLoadingSource(true);
      try {
        const rgba = await fileToRgba(file);
        const next = sourceFromImage(file, rgba);
        setSources((prev) => [...prev, next]);
        setActiveSourceId(next.id);
        if (planInfo.ok) {
          const maxW = maxMotifWidth(next, planInfo.plan);
          setNewMotifWidth(clamp(24, Math.min(4, maxW), maxW));
        }
      } catch (err) {
        setSourceError(err instanceof Error ? err.message : 'Could not read that image.');
      } finally {
        setLoadingSource(false);
      }
    },
    [planInfo],
  );

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void handleFile(file);
  };

  /* ------------------------------ Placement actions ------------------------------ */

  const addPlacement = () => {
    if (!planInfo.ok) return;
    const { plan, crownRows, bodyRows } = planInfo;
    const maxW = maxMotifWidth(activeSource, plan);
    const width = clamp(Math.round(newMotifWidth), Math.min(4, maxW), maxW);
    const height = motifHeightForWidth(width, activeSource.aspect, plan.cellAspect);
    const maxRow = Math.max(0, plan.rows - height);
    const col = wrapIndex(Math.round(plan.cols * 0.25 - width / 2), plan.cols);
    const row = clamp(crownRows + Math.floor((bodyRows - height) / 2), 0, maxRow);
    const placement: Placement = {
      id: nextId('place'),
      sourceId: activeSourceId,
      label: nextPlacementLabel(activeSource, placements, activeSourceId),
      col,
      row,
      width,
    };
    setPlacements((prev) => [...prev, placement]);
    setSelectedPlacementId(placement.id);
    setPreviewMove(null);
  };

  const updatePlacement = useCallback((id: string, patch: Partial<Placement>) => {
    setPlacements((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  }, []);

  const duplicateSelected = () => {
    if (!selectedResolved || !planInfo.ok) return;
    const { plan } = planInfo;
    const col = wrapIndex(selectedResolved.col + Math.min(plan.cols, selectedResolved.width + 2), plan.cols);
    const copy: Placement = {
      id: nextId('place'),
      sourceId: selectedResolved.sourceId,
      label: nextPlacementLabel(selectedResolved.source, placements, selectedResolved.sourceId),
      col,
      row: selectedResolved.row,
      width: selectedResolved.width,
    };
    setPlacements((prev) => [...prev, copy]);
    setSelectedPlacementId(copy.id);
  };

  const deleteSelected = () => {
    if (!selectedResolved) return;
    const id = selectedResolved.id;
    const groupId = selectedResolved.repeatGroupId;
    setPlacements((prev) =>
      prev
        .filter((p) => p.id !== id)
        .map((p) => (groupId && p.repeatGroupId === groupId ? { ...p, repeatGroupId: undefined, repeatCount: undefined } : p)),
    );
    setSelectedPlacementId(null);
    setPreviewMove(null);
  };

  const changeSelectedWidth = (raw: number) => {
    if (!selectedResolved || !planInfo.ok) return;
    const { plan } = planInfo;
    const maxW = maxMotifWidth(selectedResolved.source, plan);
    const width = clamp(Math.round(raw), Math.min(4, maxW), maxW);
    const nextHeight = motifHeightForWidth(width, selectedResolved.source.aspect, plan.cellAspect);
    const groupId = selectedResolved.repeatGroupId;
    setPlacements((prev) =>
      prev.map((p) => {
        if (p.id === selectedResolved.id) {
          return {
            ...p,
            width,
            row: clamp(p.row, 0, Math.max(0, plan.rows - nextHeight)),
            repeatGroupId: undefined,
            repeatCount: undefined,
          };
        }
        if (groupId && p.repeatGroupId === groupId) return { ...p, repeatGroupId: undefined, repeatCount: undefined };
        return p;
      }),
    );
  };

  const repeatSelectedAround = () => {
    if (!selectedResolved || !planInfo.ok) return;
    const { plan } = planInfo;
    const count = clamp(Math.round(repeatAroundCount), 2, 30);
    const groupId = selectedResolved.repeatGroupId ?? nextId('repeat');
    const baseCol = Math.round(plan.cols * 0.25 - selectedResolved.width / 2);
    const selectedId = selectedResolved.id;
    setPlacements((prev) => {
      const selectedOriginal = prev.find((p) => p.id === selectedId);
      if (!selectedOriginal) return prev;
      const others = prev.filter((p) => p.id !== selectedId && p.repeatGroupId !== groupId);
      const next: Placement[] = [...others];
      const first: Placement = { ...selectedOriginal, col: wrapIndex(baseCol, plan.cols), repeatGroupId: groupId, repeatCount: count };
      next.push(first);
      for (let k = 1; k < count; k++) {
        const label = nextPlacementLabel(selectedResolved.source, next, selectedResolved.sourceId);
        next.push({
          ...first,
          id: nextId('place'),
          label,
          col: wrapIndex(baseCol + Math.round((k * plan.cols) / count), plan.cols),
        });
      }
      return next;
    });
  };

  /* ------------------------------ Drag callbacks ------------------------------ */

  const handleSelect = useCallback((id: string | null) => {
    setSelectedPlacementId(id);
  }, []);

  const handleDragPreview = useCallback((id: string, col: number, row: number) => {
    setPreviewMove({ id, col, row });
  }, []);

  const handleDragCancel = useCallback(() => {
    setPreviewMove(null);
  }, []);

  const handleDragCommit = useCallback(
    (id: string, col: number, row: number) => {
      if (!planInfo.ok) {
        setPreviewMove(null);
        return;
      }
      const cols = planInfo.plan.cols;
      setPlacements((prev) => {
        const target = prev.find((p) => p.id === id);
        if (!target) return prev;
        const groupId = target.repeatGroupId;
        return prev.map((p) => {
          if (p.id === id) {
            return { ...p, col: wrapIndex(col, cols), row, repeatGroupId: undefined, repeatCount: undefined };
          }
          if (groupId && p.repeatGroupId === groupId) return { ...p, repeatGroupId: undefined, repeatCount: undefined };
          return p;
        });
      });
      setPreviewMove(null);
    },
    [planInfo],
  );

  // Arrow keys nudge the selected placement one square (Shift = 5 squares).
  const nudgeSelected = (dx: number, dy: number, amount: number) => {
    if (!selectedResolved || !planInfo.ok) return;
    const { plan } = planInfo;
    const maxRow = Math.max(0, plan.rows - selectedResolved.height);
    const nextCol = dx !== 0 ? wrapIndex(selectedResolved.col + dx * amount, plan.cols) : selectedResolved.col;
    const nextRow = clamp(selectedResolved.row + dy * amount, 0, maxRow);
    const targetId = selectedResolved.id;
    const groupId = selectedResolved.repeatGroupId;
    setPlacements((prev) =>
      prev.map((p) => {
        if (p.id === targetId) {
          return { ...p, col: nextCol, row: nextRow, repeatGroupId: undefined, repeatCount: undefined };
        }
        if (groupId && p.repeatGroupId === groupId) return { ...p, repeatGroupId: undefined, repeatCount: undefined };
        return p;
      }),
    );
  };

  const canNudge = step === 3 && !!selectedResolved && planInfo.ok && !previewMove;
  useHotkeys(
    [
      { hotkey: 'ArrowLeft', callback: () => nudgeSelected(-1, 0, 1) },
      { hotkey: 'ArrowRight', callback: () => nudgeSelected(1, 0, 1) },
      { hotkey: 'ArrowUp', callback: () => nudgeSelected(0, -1, 1) },
      { hotkey: 'ArrowDown', callback: () => nudgeSelected(0, 1, 1) },
      { hotkey: 'Shift+ArrowLeft', callback: () => nudgeSelected(-1, 0, 5) },
      { hotkey: 'Shift+ArrowRight', callback: () => nudgeSelected(1, 0, 5) },
      { hotkey: 'Shift+ArrowUp', callback: () => nudgeSelected(0, -1, 5) },
      { hotkey: 'Shift+ArrowDown', callback: () => nudgeSelected(0, 1, 5) },
    ],
    { enabled: canNudge, ignoreInputs: true, stopPropagation: false, conflictBehavior: 'allow' },
  );

  /* ------------------------------ Step 2 handlers ------------------------------ */

  const easePresetCfg = FIT_PRESETS.find((f) => f.id === fitPreset) ?? FIT_PRESETS[1]!;
  const suggestedFinished = round2(headCircumference - easePresetCfg.easeCm);
  const actualEase = headCircumference - finishedCircumference;

  const changeHead = (v: number) => {
    setHeadCircumference(v);
    if (Number.isFinite(v) && v > 0) setFinishedCircumference(round2(v - easePresetCfg.easeCm));
  };

  const selectFitPreset = (id: FitPresetId) => {
    const next = FIT_PRESETS.find((f) => f.id === id);
    if (!next) return;
    setFitPreset(id);
    if (Number.isFinite(headCircumference) && headCircumference > 0) {
      setFinishedCircumference(round2(headCircumference - next.easeCm));
    }
  };

  /* ------------------------------ Advisories ------------------------------ */

  const advisories: Advisory[] = [];
  if (planInfo.ok) {
    const { plan, crownRows, bodyRows, totalHeight } = planInfo;
    const { cols, rows, stitchesPerCm, rowsPerCm } = plan;

    // 1. Fit / ease
    if (actualEase < -0.5) {
      advisories.push({
        id: 'ease-negative',
        severity: 'warn',
        title: 'Finished beanie is larger than the head',
        detail: `Head ${headCircumference} cm − finished ${finishedCircumference} cm = ${actualEase.toFixed(1)} cm ease. A knitted beanie needs negative ease to grip the head.`,
        actionLabel: `Use ${easePresetCfg.label.toLowerCase()} fit (${suggestedFinished} cm)`,
        onApply: () => setFinishedCircumference(suggestedFinished),
      });
    } else if (Math.abs(actualEase - easePresetCfg.easeCm) > 1.5) {
      advisories.push({
        id: 'ease-off',
        severity: 'info',
        title: `Ease is ${actualEase.toFixed(1)} cm — ${easePresetCfg.label} suggests ${easePresetCfg.easeCm} cm`,
        detail: `Head ${headCircumference} cm with a ${easePresetCfg.label.toLowerCase()} fit suggests a finished circumference of ${suggestedFinished} cm.`,
        actionLabel: `Set finished to ${suggestedFinished} cm`,
        onApply: () => setFinishedCircumference(suggestedFinished),
      });
    }

    // 2. Rounded size vs target
    const widthDiff = plan.actualWidthCm - finishedCircumference;
    const heightDiff = plan.actualHeightCm - totalHeight;
    if (Math.abs(widthDiff) > 0.75 || Math.abs(heightDiff) > 0.75) {
      advisories.push({
        id: 'rounding',
        severity: 'info',
        title: 'Whole stitches / rounds shift the target size',
        detail: `Target ${finishedCircumference} × ${totalHeight} cm rounds to ${cols} st × ${rows} rounds = ${plan.actualWidthCm.toFixed(1)} × ${plan.actualHeightCm.toFixed(1)} cm (${widthDiff >= 0 ? '+' : ''}${widthDiff.toFixed(1)} cm around, ${heightDiff >= 0 ? '+' : ''}${heightDiff.toFixed(1)} cm tall).`,
      });
    }

    // 3. Rib & crown multiples
    const ribMult = ribStitchMultiple(ribType);
    const ribLabel = RIB_OPTIONS.find((r) => r.type === ribType)?.label ?? 'rib';
    const needMultiple = lcm(ribMult, wedgeCount);
    if (cols % ribMult !== 0 || cols % wedgeCount !== 0) {
      const nearest = nearestMultiple(cols, needMultiple);
      const nearestCm = cmForStitchCount(nearest, stitchesPerCm);
      const nearestActual = nearest / stitchesPerCm;
      const nearestEase = headCircumference - nearestActual;
      advisories.push({
        id: 'multiples',
        severity: 'warn',
        title: `${cols} stitches doesn't divide evenly for ${ribLabel} and ${wedgeCount} crown wedges`,
        detail: `${ribLabel} needs a stitch count that is a multiple of ${ribMult}${cols % wedgeCount !== 0 ? `, and ${wedgeCount} crown wedges need a multiple of ${wedgeCount}` : ''}. The nearest workable count is ${nearest} st = ${nearestActual.toFixed(1)} cm (${nearestEase.toFixed(1)} cm ease).`,
        actionLabel: `Auto-adjust to ${nearest} st (${nearestActual.toFixed(1)} cm)`,
        onApply: () => setFinishedCircumference(nearestCm),
      });
    }

    // 4. Crown decrease rounds
    if (cols % wedgeCount === 0) {
      const schedule = crownDecreaseSchedule(cols, wedgeCount);
      if (schedule.totalRounds > crownRows) {
        let suggestedCrown = Math.max(1, Math.ceil((schedule.totalRounds / rowsPerCm) * 2 - 1e-9) / 2);
        while (Math.round(suggestedCrown * rowsPerCm) < schedule.totalRounds) suggestedCrown += 0.5;
        advisories.push({
          id: 'crown-rounds',
          severity: 'warn',
          title: `Crown height may be short for ${wedgeCount} wedge decreases`,
          detail: `${cols} st ÷ ${wedgeCount} = ${cols / wedgeCount} st per wedge → ${schedule.decreaseRounds} decrease rounds every other round = ${schedule.totalRounds} rounds (${(schedule.totalRounds / rowsPerCm).toFixed(1)} cm). The crown band is ${crownRows} rounds (${(crownRows / rowsPerCm).toFixed(1)} cm).`,
          actionLabel: `Increase crown height to ${suggestedCrown} cm`,
          onApply: () => setCrownHeight(suggestedCrown),
        });
      }
    }

    // 5. Placement geometry checks (use resolved/effective positions so live during drag)
    for (const p of resolvedPlacements) {
      const maxW = maxMotifWidth(p.source, plan);
      if (p.width > maxW || p.height > rows) {
        const fixedWidth = maxW;
        const fixedHeight = motifHeightForWidth(fixedWidth, p.source.aspect, plan.cellAspect);
        advisories.push({
          id: `motif-too-big-${p.id}`,
          severity: 'warn',
          title: `${p.label} is too large for this beanie chart`,
          detail: `At ${p.width} st × ${p.height} rounds the motif is larger than the ${cols} × ${rows} chart. Shrink its width to ${fixedWidth} st (${fixedHeight} rounds).`,
          actionLabel: `Shrink to ${fixedWidth} st × ${fixedHeight} rounds`,
          onApply: () => {
            const groupId = p.repeatGroupId;
            setPlacements((prev) =>
              prev.map((q) => {
                if (q.id === p.id) {
                  return { ...q, width: fixedWidth, row: clamp(q.row, 0, Math.max(0, rows - fixedHeight)), repeatGroupId: undefined, repeatCount: undefined };
                }
                if (groupId && q.repeatGroupId === groupId) return { ...q, repeatGroupId: undefined, repeatCount: undefined };
                return q;
              }),
            );
          },
        });
        continue;
      }
      if (p.row < 0 || p.row + p.height > rows) {
        advisories.push({
          id: `bounds-${p.id}`,
          severity: 'warn',
          title: `${p.label} extends outside the beanie chart`,
          detail: `Move it fully inside the ${rows} rounds of the chart.`,
          actionLabel: 'Nudge inside the chart',
          onApply: () => updatePlacement(p.id, { row: clamp(p.row, 0, Math.max(0, rows - p.height)) }),
        });
        continue;
      }
      const bodyTop = crownRows;
      const bodyBottom = crownRows + bodyRows;
      const hitsCrown = p.row < bodyTop;
      const hitsBrim = p.row + p.height > bodyBottom;
      if (hitsCrown || hitsBrim) {
        const zones = [hitsCrown ? 'crown decrease zone' : null, hitsBrim ? 'ribbed brim' : null].filter(Boolean).join(' and ');
        const canFitBody = p.height <= bodyRows;
        const bodyRow = bodyTop + Math.floor((bodyRows - p.height) / 2);
        advisories.push({
          id: `band-${p.id}`,
          severity: 'warn',
          title: `${p.label} overlaps the ${zones}`,
          detail: hitsBrim
            ? 'Ribbing stretches and pulls motifs out of shape, and crown decreases distort pattern rows. You can keep it as a deliberate effect, or move the motif into the body band.'
            : 'Crown decrease rounds compress and skew motif rows. Move it into the body band for a clean motif, or keep it knowing rows will narrow toward the top.',
          actionLabel: canFitBody ? 'Move to body centre' : undefined,
          onApply: canFitBody
            ? () =>
                updatePlacement(p.id, {
                  row: bodyRow,
                  repeatGroupId: undefined,
                  repeatCount: undefined,
                })
            : undefined,
        });
      }
    }

    // Repeat-around groups that don't divide the circumference evenly
    const groups = new Map<string, ResolvedPlacement[]>();
    for (const p of resolvedPlacements) {
      if (!p.repeatGroupId || !p.repeatCount || p.repeatCount < 2) continue;
      const arr = groups.get(p.repeatGroupId);
      if (arr) arr.push(p);
      else groups.set(p.repeatGroupId, [p]);
    }
    for (const [groupId, members] of groups) {
      const count = members[0]?.repeatCount ?? 2;
      if (cols % count === 0) continue;
      const nearest = nearestMultiple(cols, count);
      const nearestCm = cmForStitchCount(nearest, stitchesPerCm);
      const nearestActual = nearest / stitchesPerCm;
      advisories.push({
        id: `repeat-${groupId}`,
        severity: 'warn',
        title: `Repeating × ${count} around doesn't divide ${cols} stitches evenly`,
        detail: `${cols} st ÷ ${count} leaves gaps that differ by a stitch around the tube. The nearest workable circumference is ${nearest} st = ${nearestActual.toFixed(1)} cm; apply it and re-space the repeats.`,
        actionLabel: `Adjust to ${nearest} st and respace repeats`,
        onApply: () => {
          setFinishedCircumference(nearestCm);
          setPreviewMove(null);
          setPlacements((prev) => {
            const groupMembers = prev.filter((p) => p.repeatGroupId === groupId);
            if (groupMembers.length === 0) return prev;
            const indexById = new Map(groupMembers.map((m, i) => [m.id, i]));
            const groupCount = groupMembers[0]?.repeatCount ?? count;
            const firstWidth = groupMembers[0]?.width ?? 0;
            const baseCol = Math.round(nearest * 0.25 - firstWidth / 2);
            return prev.map((p) => {
              if (p.repeatGroupId !== groupId) return p;
              const idx = indexById.get(p.id) ?? 0;
              return { ...p, col: wrapIndex(baseCol + Math.round((idx * nearest) / groupCount), nearest) };
            });
          });
        },
      });
    }

    // Overlap warnings
    if (composition && composition.overlaps.length > 0) {
      const labelById = new Map(resolvedPlacements.map((p) => [p.id, p.label]));
      const total = composition.overlaps.reduce((sum, o) => sum + o.count, 0);
      const pairText = composition.overlaps
        .slice(0, 3)
        .map((o) => `${labelById.get(o.a) ?? o.a} ↔ ${labelById.get(o.b) ?? o.b} (${o.count} st)`)
        .join('; ');
      advisories.push({
        id: 'overlap',
        severity: 'warn',
        title: `${total} stitch${total === 1 ? '' : 'es'} overlap between motifs`,
        detail: `${pairText}. Dragging them apart or resizing one fixes it — on overlapping cells the later-placed motif wins.`,
      });
    }

    // 6. Colorwork practicality + palette count
    if (composition) {
      const presentColors = new Set<number>();
      for (const row of composition.cells) for (const v of row) if (v >= 0) presentColors.add(v);
      let maxFloat = 0;
      const affectedRows = new Set<number>();
      if (presentColors.size > 0) {
        for (let r = 0; r < composition.height; r++) {
          const row = composition.cells[r]!;
          for (const color of presentColors) {
            const f = longestFloatInRow(row, color);
            if (f > 5) {
              affectedRows.add(r);
              if (f > maxFloat) maxFloat = f;
            }
          }
        }
      }
      if (maxFloat > 5) {
        const single = resolvedPlacements.length === 1;
        advisories.push({
          id: 'floats',
          severity: 'warn',
          title: `Long colorwork floats (up to ${maxFloat} stitches)`,
          detail: `${affectedRows.size} round${affectedRows.size === 1 ? '' : 's'} carry a color across more than 5 stitches. In-the-round colorwork is stranded knitting, not intarsia${single ? ' — a single motif is often easier duplicate-stitched after knitting' : ''}. Repeat motifs around to shorten floats, catch long floats, or simplify color placement.`,
        });
      }
      if (presentColors.size > 6) {
        advisories.push({
          id: 'color-count',
          severity: 'info',
          title: `Using ${presentColors.size} motif colors`,
          detail: 'Lots of colors means more yarn ends and color changes per round. Consider simplifying the palette if this is your first colorwork beanie.',
        });
      }
    }
  }

  const warnCount = advisories.filter((a) => a.severity === 'warn').length;

  /* ------------------------------ Derived UI helpers ------------------------------ */

  const steps: Array<{ n: Step; label: string }> = [
    { n: 1, label: 'Category' },
    { n: 2, label: 'Size & yarn' },
    { n: 3, label: 'Place pattern' },
  ];
  const canVisitStep = (n: Step) => n === 1 || n === 2 || (n === 3 && planInfo.ok && step >= 2);

  const maxNewW = planInfo.ok ? maxMotifWidth(activeSource, planInfo.plan) : 24;
  const newWClamped = clamp(Math.round(newMotifWidth), Math.min(4, maxNewW), Math.max(1, maxNewW));
  const newH = planInfo.ok ? motifHeightForWidth(newWClamped, activeSource.aspect, planInfo.plan.cellAspect) : 1;

  const selectedMaxW = selectedResolved && planInfo.ok ? maxMotifWidth(selectedResolved.source, planInfo.plan) : 40;

  const selectedHighlight =
    selectedResolved && planInfo.ok
      ? {
          col: selectedResolved.col,
          row: selectedResolved.row,
          width: selectedResolved.width,
          height: selectedResolved.height,
        }
      : null;

  const selectedPhysicalW = selectedResolved && planInfo.ok ? selectedResolved.width * planInfo.plan.stitchWidthCm : 0;
  const selectedPhysicalH = selectedResolved && planInfo.ok ? selectedResolved.height * planInfo.plan.rowHeightCm : 0;

  const downloadFinalChart = () => {
    if (!composition || !planInfo.ok) return;
    const rows = composition.height;
    const cols = composition.width;
    if (!rows || !cols) return;
    const cell = Math.max(2, Math.min(8, Math.floor(2400 / Math.max(cols, rows))));
    const pad = 16;
    const canvas = document.createElement('canvas');
    canvas.width = cols * cell + pad * 2;
    canvas.height = rows * cell + pad * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const parse = (hex: string): [number, number, number] => {
      const n = Number.parseInt(hex.replace('#', ''), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const paletteCss = projectPalette.list.map((c) => {
      const [r, g, b] = parse(c.hex);
      return `rgb(${r} ${g} ${b})`;
    });
    const [br, bg, bb] = parse(baseColorHex);
    ctx.fillStyle = '#fffcf5';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = `rgb(${br} ${bg} ${bb})`;
    ctx.fillRect(pad, pad, cols * cell, rows * cell);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = composition.cells[r]?.[c] ?? -1;
        if (idx < 0 || idx >= paletteCss.length) continue;
        ctx.fillStyle = paletteCss[idx]!;
        ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
      }
    }
    const link = document.createElement('a');
    link.download = `stitchgrid-beanie-design-${cols}x${rows}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const usedMotifColors = useMemo(() => {
    if (!composition) return 0;
    const set = new Set<number>();
    for (const row of composition.cells) for (const v of row) if (v >= 0) set.add(v);
    return set.size;
  }, [composition]);

  /* ------------------------------ Render ------------------------------ */

  return (
    <div className="paper-dots min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <div className="flex items-center gap-3">
            <Brand />
            <span className="hidden rounded-full bg-butter-soft px-2.5 py-1 text-[11px] font-semibold text-[#8a6410] sm:inline-flex">
              Beanie design · quick prototype
            </span>
          </div>
          <Link to="/" className="btn btn-outline px-3 py-2 text-[13px]">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to studio
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-6">
        {/* Stepper */}
        <ol className="mb-6 flex flex-wrap items-center gap-2">
          {steps.map((s, i) => {
            const active = step === s.n;
            const clickable = canVisitStep(s.n);
            const completed = step > s.n;
            return (
              <li key={s.n} className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!clickable}
                  onClick={() => clickable && setStep(s.n)}
                  className={cn(
                    'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition',
                    active
                      ? 'border-ink bg-ink text-cream shadow-[0_2px_0_#0a1517]'
                      : completed
                        ? 'border-teal/30 bg-teal-soft text-teal-dark cursor-pointer hover:bg-teal-soft/70'
                        : clickable
                          ? 'border-line bg-cream text-ink-soft cursor-pointer hover:border-line-strong hover:text-ink'
                          : 'border-line bg-cream/50 text-ink-soft/50 cursor-not-allowed',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold',
                      active ? 'bg-cream text-ink' : completed ? 'bg-teal text-cream' : 'bg-ink/8 text-ink-soft',
                    )}
                  >
                    {completed ? <Check className="h-3 w-3" /> : s.n}
                  </span>
                  {s.label}
                </button>
                {i < steps.length - 1 && <span className="h-px w-5 bg-line-strong" aria-hidden="true" />}
              </li>
            );
          })}
        </ol>

        {/* ============================== STEP 1 ============================== */}
        {step === 1 && (
          <section className="animate-rise">
            <div className="mb-6 max-w-2xl">
              <span className="pill bg-teal-soft text-teal-dark">
                <Shirt className="h-3.5 w-3.5" />
                Start with a category
              </span>
              <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">What are we making?</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                Pick the piece you want to knit. For this prototype we’re focusing on beanies — seamless, knitted in the round, with sizing,
                gauge, motif placement and practical hand-knitting checks.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="card group relative overflow-hidden p-5 text-left transition hover:-translate-y-0.5 hover:border-ink/30 hover:shadow-pop cursor-pointer"
              >
                <div className="absolute -top-8 -right-8 h-28 w-28 rounded-full bg-butter/30 transition group-hover:scale-110" aria-hidden="true" />
                <div className="relative flex items-start justify-between gap-3">
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-soft text-teal-dark">
                    <Shirt className="h-6 w-6" />
                  </span>
                  <span className="pill bg-teal-soft text-teal-dark">Available now</span>
                </div>
                <h2 className="relative mt-5 font-display text-2xl font-semibold">Beanie</h2>
                <p className="relative mt-1.5 text-[13px] leading-relaxed text-ink-soft">
                  Seamless in the round. Choose head size and yarn, add motifs from a library, drag them square-to-square on the flat chart,
                  and preview front &amp; back views side-by-side.
                </p>
                <div className="relative mt-5 flex flex-wrap gap-1.5 text-[10.5px] font-semibold text-ink-soft">
                  {['Head size + ease', 'Motif library', 'Freehand flat placement', 'Front + back views', 'Knitting advisor'].map((tag) => (
                    <span key={tag} className="rounded-full border border-line bg-white/70 px-2 py-0.5">
                      {tag}
                    </span>
                  ))}
                </div>
                <span className="relative mt-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-coral-dark">
                  Design a beanie
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </span>
              </button>

              {[
                { name: 'Headband', desc: 'Sized band with a seamless loop.' },
                { name: 'Mittens', desc: 'Hand + thumb shaping and pair layout.' },
                { name: 'Scarf', desc: 'Reversible lengthwise motif layout.' },
              ].map((item) => (
                <div key={item.name} className="card relative flex min-h-[250px] flex-col justify-between border-dashed bg-cream/55 p-5 opacity-80">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-paper text-ink-soft/70">
                        <Layers className="h-5 w-5" />
                      </span>
                      <span className="pill bg-paper text-ink-soft">Coming soon</span>
                    </div>
                    <h2 className="mt-5 font-display text-2xl font-semibold text-ink-soft">{item.name}</h2>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-ink-soft/80">{item.desc}</p>
                  </div>
                  <p className="text-[11.5px] text-ink-soft/70">Beanie is the focus for this prototype.</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* ============================== STEP 2 ============================== */}
        {step === 2 && (
          <section className="animate-rise">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div className="max-w-2xl">
                <span className="pill bg-teal-soft text-teal-dark">
                  <Ruler className="h-3.5 w-3.5" />
                  Step 2 · Size &amp; yarn
                </span>
                <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">Size the beanie and swatch your yarn.</h1>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  Enter the head circumference and fit you want, then add your yarn swatch. StitchGrid solves the stitches around and rounds for
                  the blank beanie graph — and flags the practical knitting math before you start placing motifs.
                </p>
              </div>
              <button type="button" onClick={() => setStep(1)} className="btn btn-outline px-3 py-2 text-[12.5px]">
                <ArrowLeft className="h-3.5 w-3.5" />
                Change category
              </button>
            </div>

            <div className="grid gap-5 md:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
              {/* Size & fit card */}
              <section className="card p-4 sm:p-5">
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-[11px] font-bold text-cream">1</span>
                  <h2 className="font-display text-xl font-semibold">Head size &amp; fit</h2>
                </div>

                <div className="mb-3 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">Head presets</span>
                  {HEAD_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => changeHead(preset.cm)}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer',
                        Math.abs(headCircumference - preset.cm) < 0.05
                          ? 'border-ink bg-ink text-cream'
                          : 'border-line bg-white/60 text-ink-soft hover:border-line-strong hover:text-ink',
                      )}
                    >
                      {preset.label} · {preset.cm} cm
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <NumberField
                    label="Head circumference"
                    value={headCircumference}
                    min={35}
                    max={70}
                    step={0.5}
                    suffix="cm"
                    onCommit={changeHead}
                  />
                  <div>
                    <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Fit / ease</span>
                    <Segmented
                      value={fitPreset}
                      onChange={selectFitPreset}
                      options={FIT_PRESETS.map((f) => ({
                        value: f.id,
                        label: `${f.label} −${f.easeCm}`,
                        hint: `${f.label}: finished beanie is ${f.easeCm} cm smaller than the head circumference.`,
                      }))}
                    />
                  </div>
                </div>

                <div className="mt-2.5 flex flex-wrap items-end gap-2.5 rounded-2xl border border-line bg-paper/50 px-3 py-2.5">
                  <NumberField
                    label="Finished circumference"
                    value={finishedCircumference}
                    min={30}
                    max={90}
                    step={0.5}
                    suffix="cm"
                    className="w-40"
                    onCommit={setFinishedCircumference}
                  />
                  <div className="min-w-[150px] flex-1 pb-1 text-[11.5px] leading-relaxed text-ink-soft">
                    Suggested for {easePresetCfg.label.toLowerCase()} fit:{' '}
                    <span className="font-semibold text-ink">{suggestedFinished} cm</span> (head − {easePresetCfg.easeCm} cm).
                    {Math.abs(finishedCircumference - suggestedFinished) > 0.05 && (
                      <button
                        type="button"
                        onClick={() => setFinishedCircumference(suggestedFinished)}
                        className="ml-1.5 font-semibold text-teal-dark hover:underline cursor-pointer"
                      >
                        Use suggested
                      </button>
                    )}
                    <span className="mt-0.5 block">
                      Actual ease <span className="font-semibold text-ink">{Number.isFinite(actualEase) ? actualEase.toFixed(1) : '—'} cm</span> ·{' '}
                      {Number.isFinite(actualEase) ? describeEase(actualEase) : '—'}
                    </span>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2.5">
                  <NumberField label="Brim height" value={brimHeight} min={1} max={30} step={0.5} suffix="cm" onCommit={setBrimHeight} />
                  <NumberField label="Body height" value={bodyHeight} min={1} max={30} step={0.5} suffix="cm" onCommit={setBodyHeight} />
                  <NumberField label="Crown height" value={crownHeight} min={1} max={30} step={0.5} suffix="cm" onCommit={setCrownHeight} />
                </div>
                <p className="mt-1.5 text-[11px] text-ink-soft">
                  Total finished height{' '}
                  <span className="font-semibold text-ink">{round2(brimHeight + bodyHeight + crownHeight)} cm</span> · folded brim? use about 2×
                  the visible cuff height.
                </p>

                <div className="mt-4 grid grid-cols-2 gap-2.5">
                  <label className="block">
                    <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Rib structure</span>
                    <select
                      value={ribType}
                      onChange={(e) => setRibType(e.target.value as RibType)}
                      className="input px-2.5 py-1.5 text-[13px] font-semibold"
                    >
                      {RIB_OPTIONS.map((opt) => (
                        <option key={opt.type} value={opt.type}>
                          {opt.label} (multiple of {opt.multiple})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Crown wedges</span>
                    <select
                      value={wedgeCount}
                      onChange={(e) => setWedgeCount(Number(e.target.value))}
                      className="input px-2.5 py-1.5 text-[13px] font-semibold"
                    >
                      {WEDGE_OPTIONS.map((w) => (
                        <option key={w} value={w}>
                          {w} wedges
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </section>

              {/* Gauge card */}
              <section className="card p-4 sm:p-5">
                <div className="mb-3 flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink text-[11px] font-bold text-cream">2</span>
                  <h2 className="font-display text-xl font-semibold">Yarn swatch &amp; gauge</h2>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <NumberField
                    label="Swatch W"
                    value={gauge.swatchWidthCm}
                    min={0.1}
                    max={100}
                    step={0.1}
                    suffix="cm"
                    onCommit={(v) => setGauge((g) => ({ ...g, swatchWidthCm: v }))}
                  />
                  <NumberField
                    label="Swatch H"
                    value={gauge.swatchHeightCm}
                    min={0.1}
                    max={100}
                    step={0.1}
                    suffix="cm"
                    onCommit={(v) => setGauge((g) => ({ ...g, swatchHeightCm: v }))}
                  />
                  <NumberField
                    label="Stitches"
                    value={gauge.stitches}
                    min={1}
                    max={200}
                    suffix="st"
                    onCommit={(v) => setGauge((g) => ({ ...g, stitches: v }))}
                  />
                  <NumberField
                    label="Rows"
                    value={gauge.rows}
                    min={1}
                    max={200}
                    suffix="rows"
                    onCommit={(v) => setGauge((g) => ({ ...g, rows: v }))}
                  />
                </div>

                <div className="stagger-preset-cards mt-3 grid grid-cols-2 gap-2">
                  {GAUGE_PRESETS.map((preset) => {
                    const active = gauge.stitches === preset.stitches && gauge.rows === preset.rows;
                    return (
                      <div key={preset.label} className="h-full">
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setGauge((g) => ({ ...g, swatchWidthCm: 10, swatchHeightCm: 10, stitches: preset.stitches, rows: preset.rows }))
                          }
                          className={cn(
                            'group flex h-full w-full flex-col items-start rounded-xl border px-3 py-2 text-left transition-[transform,box-shadow,border-color,background-color] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40 cursor-pointer',
                            active
                              ? 'border-ink bg-ink text-cream shadow-[0_8px_18px_-8px_rgba(10,21,23,0.48)] hover:shadow-[0_12px_22px_-8px_rgba(10,21,23,0.55)]'
                              : 'border-line bg-white/75 text-ink shadow-[0_1px_2px_rgba(29,43,47,0.05)] hover:border-line-strong hover:bg-white hover:shadow-[0_8px_18px_-8px_rgba(29,43,47,0.22)]',
                          )}
                          title={`${preset.stitches} stitches × ${preset.rows} rows over 10 × 10 cm`}
                        >
                          <span className="flex w-full items-center justify-between gap-1 text-[11.5px] font-semibold">
                            <span>{preset.label}</span>
                            {active && <Check className="h-3 w-3 shrink-0 text-butter" strokeWidth={2.5} />}
                          </span>
                          <span
                            className={cn(
                              'mt-0.5 font-mono text-[10.5px] tabular-nums transition-colors duration-200',
                              active ? 'text-cream/80' : 'text-ink-soft group-hover:text-ink',
                            )}
                          >
                            {preset.stitches}×{preset.rows} · 10 cm
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>

                {gaugeState.error ? (
                  <p className="mt-3 rounded-xl border border-coral/30 bg-coral-soft px-2.5 py-2 text-[11.5px] font-medium text-coral-dark">
                    {gaugeState.error}
                  </p>
                ) : gaugeInfo ? (
                  <div className="mt-3 rounded-xl border border-teal/25 bg-teal-soft/50 px-3 py-2.5 text-[11.5px] text-teal-dark">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Check className="h-3.5 w-3.5" />
                        Gauge
                      </span>
                      <span className="font-mono tabular-nums">
                        {gaugeInfo.stitchesPerCm.toFixed(2)} st/cm · {gaugeInfo.rowsPerCm.toFixed(2)} rounds/cm
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] leading-relaxed">
                      1 stitch = <span className="font-mono">{gaugeInfo.stitchWidthCm.toFixed(2)} cm</span> wide · 1 round ={' '}
                      <span className="font-mono">{gaugeInfo.rowHeightCm.toFixed(2)} cm</span> tall
                      <span className="mt-0.5 block text-[10.5px] opacity-80">
                        Circular stockinette is assumed for this seamless in-the-round beanie.
                      </span>
                    </div>
                  </div>
                ) : null}

                {planInfo.ok ? (
                  <div className="mt-3 rounded-2xl border border-line bg-paper/50 px-3 py-3">
                    <div className="label mb-1.5">Blank beanie graph</div>
                    <div className="grid grid-cols-2 gap-2 text-[11.5px]">
                      <div className="rounded-xl border border-line bg-white/60 px-2.5 py-2">
                        <div className="text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Around</div>
                        <div className="mt-0.5 text-[14px] font-semibold text-ink tabular-nums">
                          {planInfo.plan.cols} st{' '}
                          <span className="text-[11px] font-medium text-ink-soft">= {planInfo.plan.actualWidthCm.toFixed(1)} cm</span>
                        </div>
                      </div>
                      <div className="rounded-xl border border-line bg-white/60 px-2.5 py-2">
                        <div className="text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Height</div>
                        <div className="mt-0.5 text-[14px] font-semibold text-ink tabular-nums">
                          {planInfo.plan.rows} rounds{' '}
                          <span className="text-[11px] font-medium text-ink-soft">= {planInfo.plan.actualHeightCm.toFixed(1)} cm</span>
                        </div>
                      </div>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[10.5px] font-semibold text-ink-soft">
                      <span className="rounded-full border border-line bg-white/70 px-2 py-0.5 tabular-nums">
                        Crown {planInfo.crownRows} rounds · {(planInfo.crownRows / planInfo.plan.rowsPerCm).toFixed(1)} cm
                      </span>
                      <span className="rounded-full border border-line bg-white/70 px-2 py-0.5 tabular-nums">
                        Body {planInfo.bodyRows} rounds · {(planInfo.bodyRows / planInfo.plan.rowsPerCm).toFixed(1)} cm
                      </span>
                      <span className="rounded-full border border-line bg-white/70 px-2 py-0.5 tabular-nums">
                        Brim {planInfo.brimRows} rounds · {(planInfo.brimRows / planInfo.plan.rowsPerCm).toFixed(1)} cm
                      </span>
                    </div>
                    <p className="mt-2 font-mono text-[10.5px] text-ink-soft">
                      target {finishedCircumference} × {round2(brimHeight + bodyHeight + crownHeight)} cm → actual{' '}
                      {planInfo.plan.actualWidthCm.toFixed(1)} × {planInfo.plan.actualHeightCm.toFixed(1)} cm
                    </p>
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-[12px] font-medium text-coral-dark">
                    {planInfo.error}
                  </p>
                )}
              </section>
            </div>

            {/* Practical sizing advisor */}
            <section className="card mt-5 p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="label mb-0 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-coral" />
                    Knitting advisor
                  </div>
                  <h2 className="mt-0.5 font-display text-xl font-semibold">Practical checks before preparing the graph</h2>
                </div>
                <span
                  className={cn(
                    'rounded-full px-2.5 py-1 text-[11px] font-semibold',
                    warnCount > 0 ? 'bg-coral-soft text-coral-dark' : 'bg-teal-soft text-teal-dark',
                  )}
                >
                  {warnCount > 0 ? `${warnCount} to review` : 'All clear'}
                </span>
              </div>
              <AdvisoryList items={advisories} />
              <p className="mt-2 text-[11px] leading-relaxed text-ink-soft/80">
                Nothing changes unless you press an <strong className="font-semibold text-ink">Apply</strong> button. Info-only notices explain
                the hand-knitting trade-off and leave your numbers alone.
              </p>
            </section>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <button type="button" onClick={() => setStep(1)} className="btn btn-outline px-4 py-2.5 text-[13px]">
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <div className="flex flex-wrap items-center gap-3">
                {planInfo.ok && (
                  <span className="text-[11.5px] text-ink-soft tabular-nums">
                    Blank graph: {planInfo.plan.cols} st around × {planInfo.plan.rows} rounds
                  </span>
                )}
                <button
                  type="button"
                  disabled={!planInfo.ok}
                  onClick={() => setStep(3)}
                  className="btn btn-primary px-5 py-2.5 text-[14px] disabled:opacity-40"
                >
                  Prepare beanie graph
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </section>
        )}

        {/* ============================== STEP 3 ============================== */}
        {step === 3 && (
          <section className="animate-rise">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div className="max-w-2xl">
                <span className="pill bg-teal-soft text-teal-dark">
                  <Sparkles className="h-3.5 w-3.5" />
                  Step 3 · Place pattern
                </span>
                <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">Drag motifs on the beanie graph.</h1>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  Add motifs from your library, then drag them freely on the flat chart — they snap to whole squares on release and wrap
                  seamlessly around the tube. Front and back views update live as you move.
                </p>
              </div>
              <button type="button" onClick={() => setStep(2)} className="btn btn-outline px-3 py-2 text-[12.5px]">
                <ArrowLeft className="h-3.5 w-3.5" />
                Edit size &amp; yarn
              </button>
            </div>

            <div className="grid gap-5 md:grid-cols-[285px_minmax(0,1fr)]">
              {/* Sidebar */}
              <aside className="space-y-4">
                {/* Motif library */}
                <section className="card p-3.5">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div className="label mb-0 flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-coral" />
                      Motif library
                    </div>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="btn btn-outline px-2.5 py-1 text-[11.5px]"
                    >
                      {loadingSource ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                      Upload motif
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/tiff"
                      className="hidden"
                      onChange={onFileChange}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {sources.map((source) => {
                      const active = source.id === activeSourceId;
                      return (
                        <button
                          key={source.id}
                          type="button"
                          onClick={() => setActiveSourceId(source.id)}
                          aria-pressed={active}
                          title={source.title}
                          className={cn(
                            'rounded-xl border p-1.5 text-left transition cursor-pointer',
                            active ? 'border-ink bg-white shadow-soft' : 'border-line bg-paper/40 hover:border-line-strong hover:bg-white/70',
                          )}
                        >
                          <div className="editor-bg mb-1.5 flex h-[82px] items-center justify-center overflow-hidden rounded-lg border border-line p-1">
                            <StaticGridPreview
                              cells={source.cells}
                              palette={source.palette}
                              maxDimension={150}
                              className="max-h-[70px] w-auto max-w-full !rounded-sm"
                              label={`${source.title} preview`}
                            />
                          </div>
                          <div className="truncate text-[11px] font-semibold text-ink">{source.title}</div>
                          <div className="text-[10px] text-ink-soft tabular-nums">
                            {source.cells[0]?.length ?? 0}×{source.cells.length} · {source.palette.length} colors
                          </div>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex min-h-[128px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong bg-paper/30 p-2 text-center text-[11px] font-semibold text-ink-soft transition hover:border-ink/40 hover:bg-white/60 cursor-pointer"
                    >
                      {loadingSource ? <Loader2 className="h-4 w-4 animate-spin text-coral" /> : <Plus className="h-4 w-4" />}
                      Add motif image
                    </button>
                  </div>

                  {sourceError && (
                    <p className="mt-2 rounded-xl border border-coral/30 bg-coral-soft px-2.5 py-2 text-[11.5px] font-medium text-coral-dark">
                      {sourceError}
                    </p>
                  )}

                  <div className="mt-3 rounded-2xl border border-line bg-paper/50 p-3">
                    <div className="label mb-1.5">Add “{sourceTitleBase(activeSource.title)}”</div>
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5">
                      <NumberField
                        label="Motif width"
                        value={newMotifWidth}
                        min={4}
                        max={maxNewW}
                        integer
                        suffix="st"
                        onCommit={(v) =>
                          setNewMotifWidth(clamp(Math.round(v), Math.min(4, maxNewW), Math.max(1, maxNewW)))
                        }
                      />
                      <button
                        type="button"
                        disabled={!planInfo.ok}
                        onClick={addPlacement}
                        className="btn btn-dark px-3 py-2 text-[12px] disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add motif
                      </button>
                    </div>
                    {planInfo.ok && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft tabular-nums">
                        {newWClamped} st × {newH} rounds · {(newWClamped * planInfo.plan.stitchWidthCm).toFixed(1)} ×{' '}
                        {(newH * planInfo.plan.rowHeightCm).toFixed(1)} cm
                        <span className="block text-[10.5px] opacity-80">Height follows your gauge automatically (aspect locked).</span>
                      </p>
                    )}
                  </div>
                </section>

                {/* Placements & selected controls */}
                <section className="card p-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="label mb-0 flex items-center gap-1.5">
                      <Grid3x3 className="h-3.5 w-3.5 text-teal" />
                      Placements
                    </div>
                    <span className="rounded-full bg-ink/5 px-2 py-0.5 text-[10.5px] font-semibold text-ink-soft tabular-nums">
                      {placements.length}
                    </span>
                  </div>

                  {placements.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-line bg-paper/40 px-3 py-4 text-center text-[11.5px] leading-relaxed text-ink-soft">
                      No motifs placed yet. Add one from the library — it starts centred on the front of the beanie.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {resolvedPlacements.map((p) => {
                        const active = p.id === selectedResolved?.id;
                        const cols = planInfo.ok ? planInfo.plan.cols : 1;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedPlacementId(p.id)}
                            aria-pressed={active}
                            className={cn(
                              'flex w-full items-center gap-2 rounded-xl border px-2.5 py-2 text-left transition cursor-pointer',
                              active ? 'border-ink bg-white shadow-soft' : 'border-line bg-paper/40 hover:border-line-strong hover:bg-white/70',
                            )}
                          >
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-white">
                              <StaticGridPreview
                                cells={p.paletteCells}
                                palette={projectPalette.list}
                                maxDimension={32}
                                className="h-full w-full object-contain"
                                label={`${p.label} swatch`}
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center justify-between gap-2">
                                <span className="truncate text-[12px] font-semibold text-ink">{p.label}</span>
                                {p.repeatGroupId && p.repeatCount && (
                                  <span className="shrink-0 rounded-full bg-teal-soft px-1.5 py-0.5 text-[9.5px] font-semibold text-teal-dark">
                                    ×{p.repeatCount} around
                                  </span>
                                )}
                              </span>
                              <span className="mt-0.5 block text-[10.5px] text-ink-soft tabular-nums">
                                {p.width}×{p.height} st · col {wrapIndex(p.col, cols) + 1} · round {p.row + 1} ·{' '}
                                {describePosition(p.col, p.width, cols)}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {selectedResolved && planInfo.ok && (
                    <div className="mt-3 rounded-2xl border border-line bg-paper/50 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="text-[11px] font-semibold tracking-wide text-ink-soft uppercase">Selected placement</div>
                        <span className="truncate text-[11px] font-semibold text-ink">{selectedResolved.label}</span>
                      </div>

                      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2.5">
                        <NumberField
                          label="Width"
                          value={selectedResolved.width}
                          min={4}
                          max={selectedMaxW}
                          integer
                          suffix="st"
                          onCommit={changeSelectedWidth}
                        />
                        <div>
                          <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Size</span>
                          <div className="rounded-xl border border-line bg-white/70 px-2.5 py-2 text-[11.5px] font-semibold text-ink tabular-nums">
                            {selectedResolved.height} rounds
                            <span className="block text-[10px] font-medium text-ink-soft">
                              {selectedPhysicalW.toFixed(1)} × {selectedPhysicalH.toFixed(1)} cm
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <button type="button" onClick={duplicateSelected} className="btn btn-outline px-2.5 py-1.5 text-[11.5px]">
                          <Copy className="h-3.5 w-3.5" />
                          Duplicate
                        </button>
                        <button
                          type="button"
                          onClick={deleteSelected}
                          className="btn btn-outline px-2.5 py-1.5 text-[11.5px] text-coral-dark hover:border-coral/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </div>

                      <div className="mt-3 border-t border-line pt-3">
                        <div className="mb-1.5 text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Seamless repeat around</div>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
                          <NumberField
                            label="Copies around"
                            value={repeatAroundCount}
                            min={2}
                            max={30}
                            integer
                            onCommit={(v) => setRepeatAroundCount(clamp(Math.round(v), 2, 30))}
                          />
                          <button
                            type="button"
                            onClick={repeatSelectedAround}
                            className="btn btn-outline px-2.5 py-2 text-[11.5px]"
                            title="Create evenly-spaced copies of the selected motif around the whole circumference, starting with one centred on the front."
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            {selectedResolved.repeatGroupId ? 'Respace' : 'Repeat'}
                          </button>
                        </div>
                        <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-soft">
                          Replaces/repositions copies of this motif evenly around the tube (one centred on the front). The advisor checks whether
                          the circumference divides evenly.
                        </p>
                      </div>
                    </div>
                  )}
                </section>

                {/* Base yarn */}
                <section className="card p-3.5">
                  <div className="label mb-2 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-butter" />
                    Base yarn — background, brim &amp; crown
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {baseYarnOptions.map((opt) => {
                      const active = opt.hex.toLowerCase() === baseColorHex.toLowerCase();
                      return (
                        <button
                          key={opt.hex}
                          type="button"
                          title={`${opt.name} · ${opt.hex}`}
                          aria-pressed={active}
                          onClick={() => setBaseColorHex(opt.hex)}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-full border py-1 pr-2.5 pl-1.5 text-[11px] font-semibold transition cursor-pointer',
                            active ? 'border-ink bg-ink text-cream' : 'border-line bg-white/60 text-ink-soft hover:border-line-strong hover:text-ink',
                          )}
                        >
                          <span className="h-4 w-4 rounded-full ring-1 ring-black/15" style={{ background: opt.hex }} />
                          {opt.name}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </aside>

              {/* Main workspace */}
              <div className="space-y-5">
                {/* Summary bar */}
                {planInfo.ok && (
                  <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                      <span className="pill bg-teal-soft text-teal-dark">
                        <Shirt className="h-3.5 w-3.5" />
                        Beanie · seamless in the round
                      </span>
                      <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink tabular-nums">
                        {planInfo.plan.actualWidthCm.toFixed(1)} cm around × {planInfo.plan.actualHeightCm.toFixed(1)} cm tall
                      </span>
                      <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink tabular-nums">
                        {planInfo.plan.cols} st × {planInfo.plan.rows} rounds
                      </span>
                      <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-medium text-ink-soft">
                        head {headCircumference} cm · {actualEase.toFixed(1)} cm ease
                      </span>
                      <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-medium text-ink-soft">
                        {gauge.stitches} st × {gauge.rows} rows / {gauge.swatchWidthCm}×{gauge.swatchHeightCm} cm
                      </span>
                    </div>
                  </section>
                )}

                {/* Flat placement chart */}
                <section className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
                    <div>
                      <div className="label mb-0 flex items-center gap-1.5">
                        <Grid3x3 className="h-3.5 w-3.5 text-teal" />
                        Flat view — drag motifs freely
                      </div>
                      <p className="mt-0.5 text-[11.5px] text-ink-soft">
                        Ghost follows your pointer; release snaps to the nearest whole square. Drag across the sides to wrap around the tube.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-paper/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-ink">
                        <input
                          type="checkbox"
                          checked={trueProportions}
                          onChange={(e) => setTrueProportions(e.target.checked)}
                          className="accent-[#0f766e]"
                        />
                        True knit proportions
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-paper/70 px-2.5 py-1.5 text-[11.5px] font-semibold text-ink">
                        <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} className="accent-[#0f766e]" />
                        <Grid3x3 className="h-3 w-3 text-ink-soft" />
                        Grid lines
                      </label>
                    </div>
                  </div>

                  <div className="p-4">
                    {planInfo.ok && composition ? (
                      <>
                        <div className="editor-bg flex min-h-[260px] items-center justify-center overflow-hidden rounded-2xl border border-line p-3">
                          <FlatPlacementCanvas
                            cols={planInfo.plan.cols}
                            rows={planInfo.plan.rows}
                            cells={composition.cells}
                            palette={projectPalette.list}
                            baseColorHex={baseColorHex}
                            cellAspect={planInfo.plan.cellAspect}
                            trueProportions={trueProportions}
                            showGrid={showGrid}
                            crownRows={planInfo.crownRows}
                            bodyRows={planInfo.bodyRows}
                            brimRows={planInfo.brimRows}
                            placements={resolvedPlacements.map((p) => ({
                              id: p.id,
                              col: p.col,
                              row: p.row,
                              width: p.width,
                              height: p.height,
                            }))}
                            placementCells={placementCellsById}
                            selectedId={selectedResolved?.id ?? null}
                            onSelect={handleSelect}
                            onDragPreview={handleDragPreview}
                            onDragCommit={handleDragCommit}
                            onDragCancel={handleDragCancel}
                            className="max-h-[520px]"
                          />
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          {selectedResolved ? (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span className="rounded-full bg-ink px-2.5 py-1 font-semibold text-cream">{selectedResolved.label}</span>
                              <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink tabular-nums">
                                {selectedResolved.width} × {selectedResolved.height} st · {selectedPhysicalW.toFixed(1)} ×{' '}
                                {selectedPhysicalH.toFixed(1)} cm
                              </span>
                              <span className="rounded-full border border-teal/30 bg-teal-soft/60 px-2.5 py-1 font-semibold text-teal-dark tabular-nums">
                                col {wrapIndex(selectedResolved.col, planInfo.plan.cols) + 1} · round {selectedResolved.row + 1} ·{' '}
                                {describePosition(selectedResolved.col, selectedResolved.width, planInfo.plan.cols)}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-ink-soft">
                              Click a placed motif to select it, or drag it straight away.
                            </span>
                          )}
                          <span className="text-[10.5px] text-ink-soft/85">
                            Drag freely → snaps on release · Arrow keys nudge 1 square (Shift = 5) · Esc cancels drag
                          </span>
                        </div>
                      </>
                    ) : (
                      <p className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-3 text-[12px] font-medium text-coral-dark">
                        The beanie graph is not valid with the current settings. Go back to Size &amp; yarn to fix the error.
                      </p>
                    )}
                  </div>
                </section>

                {/* Front & back cylindrical views */}
                {planInfo.ok && composition && (
                  <div className="grid gap-4 md:grid-cols-2">
                    {[
                      { key: 'front', title: 'Front view', fraction: 0.25, note: '180° centred on front centre' },
                      { key: 'back', title: 'Back view', fraction: 0.75, note: '180° centred on back centre' },
                    ].map((view) => (
                      <section key={view.key} className="card overflow-hidden">
                        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
                          <div>
                            <div className="label mb-0 flex items-center gap-1.5">
                              <Shirt className="h-3.5 w-3.5 text-coral" />
                              {view.title}
                            </div>
                            <p className="mt-0.5 text-[11px] text-ink-soft">
                              {view.note} · updates live while dragging
                            </p>
                          </div>
                          <span className="rounded-full border border-line bg-paper/70 px-2 py-0.5 text-[10px] font-semibold text-ink-soft">
                            {view.key === 'front' ? '25%' : '75%'} of flat chart
                          </span>
                        </div>
                        <div className="editor-bg flex min-h-[300px] items-center justify-center overflow-hidden border-b border-line p-3">
                          <CylinderView
                            cells={composition.cells}
                            palette={projectPalette.list}
                            baseColorHex={baseColorHex}
                            crownRows={planInfo.crownRows}
                            brimRows={planInfo.brimRows}
                            centerFraction={view.fraction}
                            highlight={selectedHighlight}
                            className="max-h-[320px]"
                            label={`${view.title} — seamless beanie with selected motif ${selectedResolved ? 'outlined' : ''}`}
                          />
                        </div>
                        <p className="px-4 py-2.5 text-[11px] leading-relaxed text-ink-soft">
                          {selectedResolved
                            ? 'The selected motif is outlined in coral where it wraps into this side of the tube.'
                            : 'Motifs near the sides wrap into both the front and back views automatically.'}
                        </p>
                      </section>
                    ))}
                  </div>
                )}

                {/* Knitting advisor */}
                <section className="card p-4 sm:p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="label mb-0 flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-coral" />
                        Knitting advisor
                      </div>
                      <h2 className="mt-0.5 font-display text-xl font-semibold">Practical checks for this design</h2>
                    </div>
                    <span
                      className={cn(
                        'rounded-full px-2.5 py-1 text-[11px] font-semibold',
                        warnCount > 0 ? 'bg-coral-soft text-coral-dark' : 'bg-teal-soft text-teal-dark',
                      )}
                    >
                      {warnCount > 0 ? `${warnCount} to review` : 'All clear'}
                    </span>
                  </div>
                  <AdvisoryList items={advisories} />
                  <p className="mt-2 text-[11px] leading-relaxed text-ink-soft/80">
                    Checks cover ease &amp; rounding, rib/crown multiples, crown decrease rounds, placement bands &amp; overlaps, repeat spacing,
                    and colorwork floats. Apply buttons are suggestions — nothing changes silently.
                  </p>
                </section>

                {/* Final design summary */}
                {planInfo.ok && composition && (
                  <section className="card p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="label mb-0 flex items-center gap-1.5">
                          <Check className="h-3.5 w-3.5 text-teal" />
                          Final design
                        </div>
                        <h2 className="mt-0.5 font-display text-xl font-semibold">Beanie design summary</h2>
                        <p className="mt-1 max-w-lg text-[12px] leading-relaxed text-ink-soft">
                          Your flat chart, front &amp; back views and motif placements are in sync. Download the final chart as a PNG, or go back
                          to adjust size, gauge or placements.
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => setStep(2)} className="btn btn-outline px-3 py-2 text-[12.5px]">
                          <ArrowLeft className="h-3.5 w-3.5" />
                          Size &amp; yarn
                        </button>
                        <button type="button" onClick={downloadFinalChart} className="btn btn-primary px-4 py-2 text-[13px]">
                          <Download className="h-4 w-4" />
                          Download final chart PNG
                        </button>
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-2xl border border-line bg-paper/50 px-3 py-2.5">
                        <div className="text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Finished size</div>
                        <div className="mt-1 text-[15px] font-semibold text-ink tabular-nums">
                          {planInfo.plan.actualWidthCm.toFixed(1)} × {planInfo.plan.actualHeightCm.toFixed(1)} cm
                        </div>
                        <div className="text-[10.5px] text-ink-soft">actual after rounding</div>
                      </div>
                      <div className="rounded-2xl border border-line bg-paper/50 px-3 py-2.5">
                        <div className="text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Stitches</div>
                        <div className="mt-1 text-[15px] font-semibold text-ink tabular-nums">
                          {planInfo.plan.cols} × {planInfo.plan.rows}
                        </div>
                        <div className="text-[10.5px] text-ink-soft">around × rounds</div>
                      </div>
                      <div className="rounded-2xl border border-line bg-paper/50 px-3 py-2.5">
                        <div className="text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Placements</div>
                        <div className="mt-1 text-[15px] font-semibold text-ink tabular-nums">{resolvedPlacements.length}</div>
                        <div className="text-[10.5px] text-ink-soft">
                          {usedMotifColors} motif color{usedMotifColors === 1 ? '' : 's'}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-line bg-paper/50 px-3 py-2.5">
                        <div className="text-[10px] font-semibold tracking-wide text-ink-soft uppercase">Bands (rounds)</div>
                        <div className="mt-1 text-[12.5px] font-semibold text-ink tabular-nums">
                          {planInfo.crownRows} crown · {planInfo.bodyRows} body · {planInfo.brimRows} brim
                        </div>
                        <div className="text-[10.5px] text-ink-soft">
                          rib {ribType} · {wedgeCount} wedges
                        </div>
                      </div>
                    </div>
                  </section>
                )}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
