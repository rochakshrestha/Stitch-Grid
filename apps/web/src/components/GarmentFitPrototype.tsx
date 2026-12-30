import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Link } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  Grid3x3,
  Image as ImageIcon,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Ruler,
  Shirt,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  analyzeImage,
  gaugeMetrics,
  planPanelGrid,
  resampleGrid,
  type GaugeSpec,
  type PaletteColor,
  type PanelFitMode,
  type PanelPlan,
  type RgbaImage,
  type ResampledGrid,
} from '@stitchgrid/core';
import { Brand } from '@/components/Brand';
import { cn } from '@/lib/utils';

/* ------------------------------------------------------------------ */
/* Built-in sample artwork: a 24×24 Nordic snowflake motif             */
/* ------------------------------------------------------------------ */

const SAMPLE_PALETTE: PaletteColor[] = [
  { id: 'pine', name: 'Deep Pine', hex: '#1f4a45', symbol: 'P' },
  { id: 'coral', name: 'Ember Coral', hex: '#e0603c', symbol: 'C' },
  { id: 'butter', name: 'Marigold', hex: '#f5c95b', symbol: 'B' },
  { id: 'teal', name: 'Spruce Teal', hex: '#2c8a80', symbol: 'T' },
];

const DEFAULT_BASE_YARN = '#f4ecd9';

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
      if (sum <= 1.1) v = 2; // butter center
      else if (sum <= 2.6) v = 1; // coral ring
      else if (sum <= 3.6) v = 3; // teal ring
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
/* Source artwork & beanie config                                      */
/* ------------------------------------------------------------------ */

interface SourceArt {
  title: string;
  cells: number[][];
  palette: PaletteColor[];
  aspect: number;
}

interface BeanieConfig {
  /** Finished circumference around the head (cm) — the width of the opened tube. */
  circumference: number;
  /** Ribbed brim/cuff height (cm). */
  brimHeight: number;
  /** Patterned body height (cm). */
  bodyHeight: number;
  /** Crown/top band height (cm). */
  crownHeight: number;
  /** How the source artwork wraps around the tube/body band. */
  mode: PanelFitMode;
  /** Repeats around the circumference (tile mode). */
  repeatX: number;
  /** Repeats down the body band (tile mode). */
  repeatY: number;
}

const DEFAULT_BEANIE: BeanieConfig = {
  circumference: 52,
  brimHeight: 5,
  bodyHeight: 12,
  crownHeight: 7,
  mode: 'tile',
  repeatX: 8,
  repeatY: 2,
};

const GAUGE_PRESETS = [
  { label: 'Chunky', stitches: 12, rows: 16 },
  { label: 'Worsted', stitches: 18, rows: 24 },
  { label: 'DK', stitches: 21, rows: 30 },
  { label: 'Fingering', stitches: 28, rows: 36 },
];

const BEANIE_FIT_MODES: Array<{ value: PanelFitMode; label: string; hint: string }> = [
  { value: 'contain', label: 'Front motif', hint: 'Center one motif on the front of the beanie; the rest of the tube is base yarn.' },
  { value: 'stretch', label: 'Wrap once', hint: 'Stretch one copy of the artwork once around the entire circumference.' },
  { value: 'tile', label: 'Repeat around', hint: 'Repeat the motif evenly around the circumference — seamless in the round.' },
];

function modeLabel(mode: PanelFitMode): string {
  return mode === 'contain' ? 'Front motif' : mode === 'stretch' ? 'Wrap once' : 'Repeat around';
}

/* ------------------------------------------------------------------ */
/* Color helpers                                                       */
/* ------------------------------------------------------------------ */

function hexToRgba(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/* ------------------------------------------------------------------ */
/* Canvas grid preview (flat view / source)                            */
/* ------------------------------------------------------------------ */

function GridPreview({
  cells,
  palette,
  cellAspect = 1,
  trueProportions = true,
  showGrid = false,
  maxDimension = 1200,
  className,
  label,
  emptyColor,
  bandLines,
  repeatGuide,
}: {
  cells: number[][];
  palette: PaletteColor[];
  cellAspect?: number;
  trueProportions?: boolean;
  showGrid?: boolean;
  maxDimension?: number;
  className?: string;
  label?: string;
  /** When set, empty cells are filled with this color (base yarn) instead of transparent. */
  emptyColor?: string;
  /** Row indices where horizontal band separator guides are drawn. */
  bandLines?: number[];
  /** Vertical motif-repeat guides inside a band (tile mode). */
  repeatGuide?: { count: number; topRow: number; bottomRow: number } | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rows = cells.length;
    const cols = rows > 0 ? Math.max(0, ...cells.map((r) => r.length)) : 0;
    if (cols === 0 || rows === 0) {
      canvas.width = 1;
      canvas.height = 1;
      return;
    }
    const widthUnits = trueProportions ? cols * cellAspect : cols;
    const heightUnits = rows;
    const scale = maxDimension / Math.max(widthUnits, heightUnits);
    const bw = Math.max(1, Math.round(widthUnits * scale));
    const bh = Math.max(1, Math.round(heightUnits * scale));
    canvas.width = bw;
    canvas.height = bh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, bw, bh);

    const rgba = palette.map((p) => hexToRgba(p.hex));
    const emptyRgba = emptyColor ? hexToRgba(emptyColor) : null;
    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const octx = off.getContext('2d');
    if (!octx) return;
    const img = octx.createImageData(cols, rows);
    for (let r = 0; r < rows; r++) {
      const row = cells[r]!;
      for (let c = 0; c < cols; c++) {
        const idx = row[c] ?? -1;
        const color = idx >= 0 && idx < rgba.length ? rgba[idx]! : emptyRgba;
        if (!color) continue;
        const o = (r * cols + c) * 4;
        img.data[o] = color[0];
        img.data[o + 1] = color[1];
        img.data[o + 2] = color[2];
        img.data[o + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, bw, bh);

    const cw = bw / cols;
    const ch = bh / rows;

    if (showGrid && cw >= 3 && ch >= 2.5) {
      ctx.save();
      ctx.strokeStyle = 'rgba(29, 43, 47, 0.13)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let c = 0; c <= cols; c++) {
        const x = Math.round(c * cw) + 0.5;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, bh);
      }
      for (let r = 0; r <= rows; r++) {
        const y = Math.round(r * ch) + 0.5;
        ctx.moveTo(0, y);
        ctx.lineTo(bw, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    if (repeatGuide && repeatGuide.count > 1) {
      const y0 = (repeatGuide.topRow / rows) * bh;
      const y1 = (repeatGuide.bottomRow / rows) * bh;
      for (let k = 1; k < repeatGuide.count; k++) {
        const x = (k / repeatGuide.count) * bw;
        ctx.save();
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = 'rgba(255, 252, 245, 0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(15, 118, 110, 0.82)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (bandLines && bandLines.length > 0) {
      for (const rowIndex of bandLines) {
        if (rowIndex <= 0 || rowIndex >= rows) continue;
        const y = (rowIndex / rows) * bh;
        ctx.save();
        ctx.setLineDash([7, 4]);
        ctx.strokeStyle = 'rgba(255, 252, 245, 0.92)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(bw, y);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(29, 43, 47, 0.62)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(bw, y);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, [cells, palette, cellAspect, trueProportions, showGrid, maxDimension, emptyColor, bandLines, repeatGuide]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={label}
      role="img"
      className={cn('block rounded-lg shadow-[0_10px_28px_-14px_rgba(29,43,47,0.55)]', className)}
      style={{
        backgroundImage: emptyColor ? undefined : 'repeating-conic-gradient(#f7f1e5 0% 25%, #ebe3d3 0% 50%)',
        backgroundSize: emptyColor ? undefined : '12px 12px',
      }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Round view: seamless tube shown on a stylized 3D-ish beanie         */
/* ------------------------------------------------------------------ */

function BeanieRoundPreview({
  cells,
  palette,
  baseColorHex,
  crownRows,
  brimRows,
  rotationDeg,
  className,
  label,
}: {
  cells: number[][];
  palette: PaletteColor[];
  baseColorHex: string;
  crownRows: number;
  brimRows: number;
  rotationDeg: number;
  className?: string;
  label?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const BW = 840;
    const BH = 760;
    canvas.width = BW;
    canvas.height = BH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, BW, BH);

    const H = cells.length;
    const W = H > 0 ? Math.max(0, ...cells.map((r) => r.length)) : 0;
    if (H === 0 || W === 0) return;

    const paletteCss = palette.map((p) => `rgb(${hexToRgba(p.hex).join(' ')})`);
    const baseCss = `rgb(${hexToRgba(baseColorHex).join(' ')})`;

    const cx = BW / 2;
    const yTop = 102;
    const totalPx = 532;
    const rowPx = totalPx / H;
    const bodyR = 252;
    const brimR = bodyR * 1.055;

    // Map chart columns onto the visible front half of the tube. The chart's middle
    // (round join at the back) faces the camera by default; rotating shifts columns mod W.
    const visibleSpan = W / 2;
    const spin = (rotationDeg / 360) * W;
    const centerCol = W / 2 + spin;
    const startF = centerCol - visibleSpan / 2;
    const endF = centerCol + visibleSpan / 2;
    const visible: Array<{ c: number; sin0: number; sin1: number }> = [];
    const jStart = Math.floor(startF);
    const jEnd = Math.ceil(endF);
    for (let j = jStart; j < jEnd; j++) {
      const s0Raw = (j - startF) / visibleSpan;
      const s1Raw = (j + 1 - startF) / visibleSpan;
      const s0 = Math.max(0, Math.min(1, s0Raw));
      const s1 = Math.max(0, Math.min(1, s1Raw));
      if (s1 - s0 <= 1e-6) continue;
      const sin0 = Math.sin((s0 - 0.5) * Math.PI);
      const sin1 = Math.sin((s1 - 0.5) * Math.PI);
      visible.push({ c: ((j % W) + W) % W, sin0, sin1 });
    }

    const radiusForRow = (r: number): number => {
      if (r < crownRows) {
        const u = (r + 0.75) / Math.max(1, crownRows);
        return bodyR * Math.sqrt(Math.max(0.02, 1 - (1 - Math.min(1, u)) ** 2));
      }
      if (r >= H - brimRows) return brimR;
      return bodyR;
    };

    // Paint every visible stitch of every row.
    for (let r = 0; r < H; r++) {
      const radius = radiusForRow(r);
      const y = yTop + r * rowPx;
      const row = cells[r]!;
      for (const cell of visible) {
        const v = row[cell.c] ?? -1;
        ctx.fillStyle = v >= 0 && v < paletteCss.length ? paletteCss[v]! : baseCss;
        const x0 = cx + radius * cell.sin0;
        const x1 = cx + radius * cell.sin1;
        // Tiny overlap hides hairline seams between adjacent stitches.
        ctx.fillRect(x0, y - 0.2, Math.max(0.7, x1 - x0 + 0.45), rowPx + 0.5);
      }
    }

    // Cylindrical shading + rib texture, painted only over existing beanie pixels.
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';

    const hg = ctx.createLinearGradient(cx - bodyR * 1.08, 0, cx + bodyR * 1.08, 0);
    hg.addColorStop(0, 'rgba(15, 30, 25, 0.32)');
    hg.addColorStop(0.16, 'rgba(15, 30, 25, 0.09)');
    hg.addColorStop(0.35, 'rgba(255, 255, 255, 0.08)');
    hg.addColorStop(0.52, 'rgba(255, 255, 255, 0.16)');
    hg.addColorStop(0.7, 'rgba(255, 255, 255, 0.02)');
    hg.addColorStop(0.86, 'rgba(15, 30, 25, 0.14)');
    hg.addColorStop(1, 'rgba(15, 30, 25, 0.38)');
    ctx.fillStyle = hg;
    ctx.fillRect(0, 0, BW, BH);

    const vg = ctx.createLinearGradient(0, yTop, 0, yTop + totalPx);
    vg.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
    vg.addColorStop(0.72, 'rgba(0, 0, 0, 0)');
    vg.addColorStop(1, 'rgba(15, 30, 25, 0.13)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, BW, BH);

    if (brimRows > 0) {
      const brimStartY = yTop + (H - brimRows) * rowPx;
      const brimH = yTop + totalPx - brimStartY;
      for (let i = 0; i < visible.length; i++) {
        if (i % 2 !== 0) continue;
        const cell = visible[i]!;
        const x0 = cx + brimR * cell.sin0;
        const x1 = cx + brimR * cell.sin1;
        ctx.fillStyle = 'rgba(15, 30, 25, 0.055)';
        ctx.fillRect(x0, brimStartY, Math.max(0.8, x1 - x0), brimH + 1);
      }
      ctx.fillStyle = 'rgba(15, 30, 25, 0.18)';
      ctx.fillRect(cx - brimR, brimStartY - 1, brimR * 2, 2);
    }

    ctx.restore();
  }, [cells, palette, baseColorHex, crownRows, brimRows, rotationDeg]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={cn('block h-auto w-auto max-w-full', className)}
      style={{ filter: 'drop-shadow(0 24px 26px rgba(29, 47, 45, 0.22))' }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Small form controls                                                 */
/* ------------------------------------------------------------------ */

function NumberField({
  label,
  value,
  onChange,
  min = 0.1,
  max = 200,
  step = 1,
  suffix,
  className,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  className?: string;
}) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">{label}</span>
      <span className="relative flex items-center">
        <input
          type="number"
          value={Number.isFinite(value) ? value : ''}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onChange(n);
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

function ModePicker({ value, onChange }: { value: PanelFitMode; onChange: (mode: PanelFitMode) => void }) {
  return (
    <div className="inline-flex w-full rounded-xl border border-line bg-paper/70 p-0.5">
      {BEANIE_FIT_MODES.map((opt) => (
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
/* Image decode → quantized source grid                                */
/* ------------------------------------------------------------------ */

async function fileToRgba(file: File): Promise<RgbaImage> {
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

function sourceFromImage(file: File, image: RgbaImage): SourceArt {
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
    title: file.name,
    cells: analysis.cells,
    palette: analysis.palette,
    aspect: image.width / image.height,
  };
}

function sampleSource(): SourceArt {
  return {
    title: 'Nordic snowflake (sample)',
    cells: SAMPLE_MOTIF,
    palette: SAMPLE_PALETTE,
    aspect: 1,
  };
}

/* ------------------------------------------------------------------ */
/* Main prototype                                                      */
/* ------------------------------------------------------------------ */

interface BeanieFit {
  ok: true;
  plan: PanelPlan;
  crownRows: number;
  bodyRows: number;
  brimRows: number;
  /** Full tube chart, top-to-bottom: crown, body, brim. Empty = base yarn (-1). */
  cells: number[][];
  bodyCells: number[][];
  bodyFit: ResampledGrid;
  motifStitches: number;
  totalStitches: number;
  usedColors: number;
}

interface BeanieFitError {
  ok: false;
  error: string;
}

type ViewMode = 'flat' | 'round';

export function GarmentFitPrototype() {
  const [source, setSource] = useState<SourceArt>(() => sampleSource());
  const [beanie, setBeanie] = useState<BeanieConfig>(() => ({ ...DEFAULT_BEANIE }));
  const [baseColorHex, setBaseColorHex] = useState<string>(DEFAULT_BASE_YARN);
  const [viewMode, setViewMode] = useState<ViewMode>('flat');
  const [rotationDeg, setRotationDeg] = useState(0);
  const [trueProportions, setTrueProportions] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [gauge, setGauge] = useState({ swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30 });
  const [loadingSource, setLoadingSource] = useState(false);
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const fit = useMemo<BeanieFit | BeanieFitError>(() => {
    if (!gaugeState.gauge) return { ok: false, error: gaugeState.error ?? 'Invalid gauge.' };
    try {
      const { circumference, brimHeight, bodyHeight, crownHeight } = beanie;
      if (!(circumference > 0) || !(brimHeight > 0) || !(bodyHeight > 0) || !(crownHeight > 0)) {
        throw new Error('Circumference, brim, body and crown heights must all be positive.');
      }
      const totalHeight = brimHeight + bodyHeight + crownHeight;
      const plan = planPanelGrid({ widthCm: circumference, heightCm: totalHeight }, gaugeState.gauge);
      const brimRows = Math.max(1, Math.round(brimHeight * plan.rowsPerCm));
      const crownRows = Math.max(1, Math.round(crownHeight * plan.rowsPerCm));
      const bodyRows = plan.rows - brimRows - crownRows;
      if (bodyRows < 1) {
        throw new Error('Body height is too small for this gauge — reduce brim/crown or increase body height.');
      }
      const bodyFit = resampleGrid(source.cells, plan.cols, bodyRows, {
        mode: beanie.mode,
        sourceAspect: source.aspect,
        cellAspect: plan.cellAspect,
        repeatX: beanie.repeatX,
        repeatY: beanie.repeatY,
      });
      const baseRow = () => new Array<number>(plan.cols).fill(-1);
      const cells: number[][] = [
        ...Array.from({ length: crownRows }, baseRow),
        ...bodyFit.cells,
        ...Array.from({ length: brimRows }, baseRow),
      ];
      let motifStitches = 0;
      const used = new Set<number>();
      for (const row of cells) {
        for (const v of row) {
          if (v >= 0) {
            motifStitches++;
            used.add(v);
          }
        }
      }
      return {
        ok: true,
        plan,
        crownRows,
        bodyRows,
        brimRows,
        cells,
        bodyCells: bodyFit.cells,
        bodyFit,
        motifStitches,
        totalStitches: plan.cols * plan.rows,
        usedColors: used.size,
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not fit this beanie.' };
    }
  }, [beanie, gaugeState, source]);

  const updateBeanie = useCallback((patch: Partial<BeanieConfig>) => {
    setBeanie((prev) => ({ ...prev, ...patch }));
  }, []);

  const baseYarnOptions = useMemo(() => {
    const seen = new Set<string>();
    const options = [{ name: 'Oat cream', hex: DEFAULT_BASE_YARN }, ...source.palette.map((c) => ({ name: c.name, hex: c.hex }))];
    return options.filter((opt) => {
      const key = opt.hex.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [source.palette]);

  const loadFile = useCallback(async (file: File) => {
    setSourceError(null);
    if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(file.name)) {
      setSourceError('Choose an image file (PNG, JPG, WebP…).');
      return;
    }
    setLoadingSource(true);
    try {
      const rgba = await fileToRgba(file);
      const next = sourceFromImage(file, rgba);
      setSource(next);
      setBaseColorHex(DEFAULT_BASE_YARN);
    } catch (err) {
      setSourceError(err instanceof Error ? err.message : 'Could not read that image.');
    } finally {
      setLoadingSource(false);
    }
  }, []);

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void loadFile(file);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  const resetSample = () => {
    setSource(sampleSource());
    setBaseColorHex(DEFAULT_BASE_YARN);
    setSourceError(null);
  };

  const downloadChart = () => {
    if (!fit.ok) return;
    const { cells } = fit;
    const rows = cells.length;
    const cols = rows > 0 ? Math.max(0, ...cells.map((r) => r.length)) : 0;
    if (!rows || !cols) return;
    const cell = Math.max(2, Math.min(8, Math.floor(2400 / Math.max(cols, rows))));
    const pad = 16;
    const canvas = document.createElement('canvas');
    canvas.width = cols * cell + pad * 2;
    canvas.height = rows * cell + pad * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const baseCss = `rgb(${hexToRgba(baseColorHex).join(' ')})`;
    ctx.fillStyle = '#fffcf5';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = baseCss;
    ctx.fillRect(pad, pad, cols * cell, rows * cell);
    const paletteCss = source.palette.map((p) => `rgb(${hexToRgba(p.hex).join(' ')})`);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = cells[r]?.[c] ?? -1;
        if (idx < 0 || idx >= paletteCss.length) continue;
        ctx.fillStyle = paletteCss[idx]!;
        ctx.fillRect(pad + c * cell, pad + r * cell, cell, cell);
      }
    }
    const link = document.createElement('a');
    link.download = `stitchgrid-beanie-${cols}x${rows}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const totalHeightCm = beanie.brimHeight + beanie.bodyHeight + beanie.crownHeight;
  const bandRows = fit.ok
    ? [
        { id: 'crown', label: 'Crown', rows: fit.crownRows, cm: fit.crownRows / fit.plan.rowsPerCm, tag: 'Top' },
        { id: 'body', label: 'Body', rows: fit.bodyRows, cm: fit.bodyRows / fit.plan.rowsPerCm, tag: 'Pattern' },
        { id: 'brim', label: 'Brim', rows: fit.brimRows, cm: fit.brimRows / fit.plan.rowsPerCm, tag: 'Ribbed cuff' },
      ]
    : [];
  const bandPills = fit.ok
    ? [
        { label: 'Crown', rows: fit.crownRows, cm: fit.crownRows / fit.plan.rowsPerCm },
        { label: 'Body', rows: fit.bodyRows, cm: fit.bodyRows / fit.plan.rowsPerCm },
        { label: 'Brim', rows: fit.brimRows, cm: fit.brimRows / fit.plan.rowsPerCm },
      ]
    : [];

  return (
    <div className="paper-dots min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-5">
          <div className="flex items-center gap-3">
            <Brand />
            <span className="hidden rounded-full bg-butter-soft px-2.5 py-1 text-[11px] font-semibold text-[#8a6410] sm:inline-flex">
              Beanie fit · quick prototype
            </span>
          </div>
          <Link to="/" className="btn btn-outline px-3 py-2 text-[13px]">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to studio
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-7">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <span className="pill bg-teal-soft text-teal-dark">
              <Shirt className="h-3.5 w-3.5" />
              Knit beanies · seamless in the round
            </span>
            <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Seamless beanies, sized in the round.
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
              Set a yarn swatch and the finished circumference and band heights. StitchGrid solves the stitch count around the tube, resamples
              your motif into the seamless loop, and shows both the flat chart and how the pattern knits up on the round — with true knit
              proportions.
            </p>
          </div>
          <div className="hidden items-center gap-2 rounded-2xl border border-line bg-cream/80 px-3 py-2 text-[11px] leading-snug text-ink-soft lg:flex">
            <Info className="h-4 w-4 shrink-0 text-teal" />
            Prototype runs entirely in your browser.
            <br />
            Same core math powers the planned import + editor fits.
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[330px_minmax(0,1fr)]">
          {/* Left column: source + gauge */}
          <div className="space-y-5">
            <section className="card p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="label mb-0 flex items-center gap-2">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-cream">1</span>
                  Source motif
                </div>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-outline px-2.5 py-1 text-[11.5px]">
                  {source.title.startsWith('Nordic') ? <Upload className="h-3 w-3" /> : <RefreshCw className="h-3 w-3" />}
                  {source.title.startsWith('Nordic') ? 'Upload' : 'Replace'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/tiff"
                  className="hidden"
                  onChange={onFileChange}
                />
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={cn(
                  'editor-bg relative flex min-h-[220px] items-center justify-center overflow-hidden rounded-2xl border p-3 transition',
                  dragging ? 'border-teal ring-2 ring-teal/25' : 'border-line',
                )}
              >
                {loadingSource ? (
                  <div className="flex flex-col items-center gap-2 text-xs font-semibold text-ink-soft">
                    <Loader2 className="h-5 w-5 animate-spin text-coral" />
                    Quantizing…
                  </div>
                ) : (
                  <GridPreview
                    cells={source.cells}
                    palette={source.palette}
                    trueProportions={false}
                    maxDimension={360}
                    className="max-h-[190px] w-auto max-w-full"
                    label="Source artwork preview"
                  />
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-semibold text-ink">{source.title}</div>
                  <div className="text-[11px] text-ink-soft tabular-nums">
                    {source.cells.length} × {source.cells[0]?.length ?? 0} motif cells · {source.palette.length} colors
                  </div>
                </div>
                {!source.title.startsWith('Nordic') && (
                  <button type="button" onClick={resetSample} className="text-[11.5px] font-semibold text-teal-dark hover:underline">
                    Use sample
                  </button>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {source.palette.map((color) => (
                  <span
                    key={color.id}
                    title={`${color.name} · ${color.hex}`}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-white/70 py-0.5 pr-2 pl-1 text-[10.5px] font-semibold text-ink-soft"
                  >
                    <span className="h-3.5 w-3.5 rounded-full ring-1 ring-black/10" style={{ background: color.hex }} />
                    {color.hex}
                  </span>
                ))}
              </div>

              {sourceError && (
                <p className="mt-2.5 rounded-xl border border-coral/30 bg-coral-soft px-2.5 py-2 text-[11.5px] font-medium text-coral-dark">
                  {sourceError}
                </p>
              )}
              <p className="mt-2.5 text-[11px] leading-relaxed text-ink-soft/85">
                Upload any motif or pixel-art image. It’s quantized to a 40-cell source grid (transparent / border background becomes
                empty) and mapped around the beanie using only these colors.
              </p>
            </section>

            <section className="card p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="label mb-0 flex items-center gap-1.5">
                  <Ruler className="h-3.5 w-3.5 text-teal" />
                  Yarn swatch &amp; gauge
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <NumberField
                  label="Swatch W"
                  value={gauge.swatchWidthCm}
                  min={0.1}
                  max={100}
                  step={0.1}
                  suffix="cm"
                  onChange={(v) => setGauge((g) => ({ ...g, swatchWidthCm: v }))}
                />
                <NumberField
                  label="Swatch H"
                  value={gauge.swatchHeightCm}
                  min={0.1}
                  max={100}
                  step={0.1}
                  suffix="cm"
                  onChange={(v) => setGauge((g) => ({ ...g, swatchHeightCm: v }))}
                />
                <NumberField
                  label="Stitches"
                  value={gauge.stitches}
                  min={1}
                  max={200}
                  suffix="st"
                  onChange={(v) => setGauge((g) => ({ ...g, stitches: v }))}
                />
                <NumberField
                  label="Rows"
                  value={gauge.rows}
                  min={1}
                  max={200}
                  suffix="rows"
                  onChange={(v) => setGauge((g) => ({ ...g, rows: v }))}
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
                        onClick={() => setGauge((g) => ({ ...g, swatchWidthCm: 10, swatchHeightCm: 10, stitches: preset.stitches, rows: preset.rows }))}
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
                <p className="mt-2.5 rounded-xl border border-coral/30 bg-coral-soft px-2.5 py-2 text-[11.5px] font-medium text-coral-dark">
                  {gaugeState.error}
                </p>
              ) : gaugeInfo ? (
                <div className="mt-2.5 rounded-xl border border-teal/25 bg-teal-soft/50 px-3 py-2 text-[11.5px] text-teal-dark">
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
                      A square stitch grid is not square fabric — previews compensate automatically.
                    </span>
                  </div>
                </div>
              ) : null}
            </section>
          </div>

          {/* Right column: beanie controls + flat/round views */}
          <div className="space-y-5">
            <section className="card overflow-hidden">
              <div className="border-b border-line p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="label mb-0 flex items-center gap-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-cream">2</span>
                      Beanie shape &amp; seamless repeat
                    </div>
                    <p className="mt-1 max-w-xl text-[12px] leading-relaxed text-ink-soft">
                      Describe the finished beanie: circumference around the head and the height of each band. StitchGrid solves stitches
                      around × rounds at your gauge and wraps the motif seamlessly in the round.
                    </p>
                  </div>
                  {fit.ok && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-2.5 py-1 text-[11px] font-semibold text-teal-dark tabular-nums">
                      <Sparkles className="h-3.5 w-3.5" />
                      {fit.plan.cols} st around × {fit.plan.rows} rounds
                    </span>
                  )}
                </div>

                <div className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <NumberField
                    label="Finished circumference"
                    value={beanie.circumference}
                    min={10}
                    max={80}
                    step={1}
                    suffix="cm"
                    onChange={(v) => updateBeanie({ circumference: v })}
                  />
                  <NumberField
                    label="Brim height"
                    value={beanie.brimHeight}
                    min={1}
                    max={30}
                    step={1}
                    suffix="cm"
                    onChange={(v) => updateBeanie({ brimHeight: v })}
                  />
                  <NumberField
                    label="Body height"
                    value={beanie.bodyHeight}
                    min={1}
                    max={30}
                    step={1}
                    suffix="cm"
                    onChange={(v) => updateBeanie({ bodyHeight: v })}
                  />
                  <NumberField
                    label="Crown height"
                    value={beanie.crownHeight}
                    min={1}
                    max={30}
                    step={1}
                    suffix="cm"
                    onChange={(v) => updateBeanie({ crownHeight: v })}
                  />
                </div>
                <p className="mt-1.5 text-[11px] text-ink-soft">
                  Total finished height <span className="font-semibold text-ink">{totalHeightCm} cm</span> · typical adult finished
                  circumference is 50–56 cm (a few cm of negative ease). Folded brim? Use about 2× the visible cuff height for the brim band.
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <div>
                    <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Motif around the tube</span>
                    <ModePicker value={beanie.mode} onChange={(mode) => updateBeanie({ mode })} />
                  </div>
                  <span className="hidden pb-2 text-right text-[11px] leading-snug text-ink-soft sm:block">
                    Round join sits at the back,
                    <br />
                    so the front stays continuous.
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft">
                  {BEANIE_FIT_MODES.find((m) => m.value === beanie.mode)?.hint}
                </p>

                {beanie.mode === 'tile' && (
                  <div className="mt-3 flex flex-wrap items-end gap-2.5 rounded-2xl border border-line bg-paper/50 px-3 py-3">
                    <NumberField
                      label="Repeats around"
                      value={beanie.repeatX}
                      min={1}
                      max={30}
                      step={1}
                      className="w-28"
                      onChange={(v) => updateBeanie({ repeatX: Math.max(1, Math.round(v)) })}
                    />
                    <span className="pb-2 text-sm text-ink-soft">×</span>
                    <NumberField
                      label="Repeats on body"
                      value={beanie.repeatY}
                      min={1}
                      max={12}
                      step={1}
                      className="w-28"
                      onChange={(v) => updateBeanie({ repeatY: Math.max(1, Math.round(v)) })}
                    />
                    <p className="min-w-[190px] flex-1 pb-1.5 text-[11.5px] leading-relaxed text-ink-soft">
                      Each repeat tile fills 1/{beanie.repeatX} of the circumference and 1/{beanie.repeatY} of the body height, wrapping
                      seamlessly around the tube.
                    </p>
                  </div>
                )}

                <div className="mt-3.5">
                  <span className="mb-1.5 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">
                    Base yarn — background, brim &amp; crown
                  </span>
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
                </div>

                {fit.ok ? (
                  <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[11.5px]">
                    <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink tabular-nums">
                      Target {beanie.circumference} × {totalHeightCm} cm
                    </span>
                    <span className="rounded-full border border-teal/30 bg-teal-soft/60 px-2.5 py-1 font-semibold text-teal-dark tabular-nums">
                      Actual {fit.plan.actualWidthCm.toFixed(1)} cm around × {fit.plan.actualHeightCm.toFixed(1)} cm tall
                    </span>
                    <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink tabular-nums">
                      {fit.plan.cols} st around × {fit.plan.rows} rounds
                    </span>
                    <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink">
                      {modeLabel(beanie.mode)}
                      {beanie.mode === 'tile' ? ` ${beanie.repeatX} × ${beanie.repeatY}` : ''}
                    </span>
                    {(fit.plan.cols > 200 || fit.plan.rows > 200) && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-butter bg-butter-soft px-2.5 py-1 font-semibold text-[#8a6410]">
                        <AlertTriangle className="h-3 w-3" />
                        Above today’s 200-cell chart limit
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-[12px] font-medium text-coral-dark">
                    {fit.error}
                  </p>
                )}
              </div>

              {/* Flat / round preview */}
              <div className="p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-xl border border-line bg-paper/70 p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode('flat')}
                      aria-pressed={viewMode === 'flat'}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                        viewMode === 'flat' ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
                      )}
                    >
                      <Grid3x3 className="h-3.5 w-3.5" />
                      Flat view
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('round')}
                      aria-pressed={viewMode === 'round'}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-[12px] font-semibold transition cursor-pointer',
                        viewMode === 'round' ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
                      )}
                    >
                      <Shirt className="h-3.5 w-3.5" />
                      Round view
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {viewMode === 'flat' && (
                      <>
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
                      </>
                    )}
                    <button
                      type="button"
                      onClick={downloadChart}
                      disabled={!fit.ok}
                      className="btn btn-outline px-3 py-1.5 text-[12px] disabled:opacity-40"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download chart PNG
                    </button>
                  </div>
                </div>

                {viewMode === 'round' && (
                  <div className="mb-3 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-paper/50 px-3 py-2.5">
                    <span className="label mb-0 flex items-center gap-1.5">
                      <RotateCcw className="h-3.5 w-3.5 text-teal" />
                      Rotate tube
                    </span>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={rotationDeg}
                      onChange={(e) => setRotationDeg(Number(e.target.value))}
                      className="h-1.5 min-w-[150px] flex-1 cursor-pointer accent-[#0f766e]"
                      aria-label="Rotate beanie to inspect the round join"
                    />
                    <span className="w-11 text-right text-[11px] font-mono font-medium text-ink-soft tabular-nums">{rotationDeg}°</span>
                    <button
                      type="button"
                      onClick={() => setRotationDeg(0)}
                      className="rounded-lg border border-line bg-white/70 px-2 py-1 text-[11px] font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink cursor-pointer"
                    >
                      Front
                    </button>
                  </div>
                )}

                <div
                  className={cn(
                    'editor-bg flex items-center justify-center overflow-hidden rounded-2xl border border-line p-4',
                    viewMode === 'flat' ? 'min-h-[300px] sm:min-h-[360px]' : 'min-h-[470px] sm:min-h-[540px]',
                  )}
                >
                  {fit.ok ? (
                    viewMode === 'flat' ? (
                      <GridPreview
                        cells={fit.cells}
                        palette={source.palette}
                        cellAspect={fit.plan.cellAspect}
                        trueProportions={trueProportions}
                        showGrid={showGrid}
                        maxDimension={1200}
                        emptyColor={baseColorHex}
                        bandLines={[fit.crownRows, fit.crownRows + fit.bodyRows]}
                        repeatGuide={
                          beanie.mode === 'tile' && beanie.repeatX > 1
                            ? {
                                count: beanie.repeatX,
                                topRow: fit.crownRows,
                                bottomRow: fit.crownRows + fit.bodyRows,
                              }
                            : null
                        }
                        className="max-h-[460px] w-auto max-w-full"
                        label={`Flat beanie chart — ${fit.plan.cols} stitches around by ${fit.plan.rows} rounds`}
                      />
                    ) : (
                      <BeanieRoundPreview
                        cells={fit.cells}
                        palette={source.palette}
                        baseColorHex={baseColorHex}
                        crownRows={fit.crownRows}
                        brimRows={fit.brimRows}
                        rotationDeg={rotationDeg}
                        className="max-h-[520px]"
                        label={`Round beanie view rotated ${rotationDeg} degrees — seamless in the round`}
                      />
                    )
                  ) : (
                    <div className="flex max-w-xs flex-col items-center gap-2 px-4 text-center text-[12px] text-ink-soft">
                      <ImageIcon className="h-6 w-6 text-ink-soft/60" />
                      Adjust the beanie size or swatch to preview the chart.
                    </div>
                  )}
                </div>

                {fit.ok && (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                    {bandPills.map((band) => (
                      <span
                        key={band.label}
                        className="rounded-full border border-line bg-paper/70 px-2.5 py-1 text-[11px] font-semibold text-ink-soft tabular-nums"
                      >
                        {band.label} · {band.rows} rounds · {band.cm.toFixed(1)} cm
                      </span>
                    ))}
                  </div>
                )}

                <p className="mt-2 text-center text-[11px] leading-relaxed text-ink-soft/85">
                  {viewMode === 'flat' ? (
                    <>
                      Flat view: the seamless tube opened at the back — crown on top, body in the middle, ribbed brim at the bottom. Left and
                      right edges join seamlessly in the round.
                      {trueProportions
                        ? ' Cells are scaled by physical stitch width × round height.'
                        : ' Square chart cells are shown for counting on paper.'}
                    </>
                  ) : (
                    <>
                      Round view: front half of the tube knitted as one seamless loop. Rotate to inspect the join at the back — 0° shows
                      the front, ±180° puts the round join at the center.
                    </>
                  )}
                </p>
              </div>
            </section>

            {/* Construction breakdown */}
            <section className="card p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <div className="label mb-0 flex items-center gap-1.5">
                    <Shirt className="h-3.5 w-3.5 text-coral" />
                    Beanie construction
                  </div>
                  <h2 className="mt-0.5 font-display text-xl font-semibold">Crown, body &amp; brim at a glance</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                  {fit.ok && (
                    <>
                      <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink tabular-nums">
                        {fit.totalStitches.toLocaleString()} stitches total
                      </span>
                      <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink tabular-nums">
                        {fit.motifStitches.toLocaleString()} motif stitches
                      </span>
                      <span className="rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink">
                        {fit.usedColors} motif colors
                      </span>
                    </>
                  )}
                </div>
              </div>

              {fit.ok ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  {bandRows.map((band) => {
                    const description =
                      band.id === 'crown'
                        ? 'Solid base yarn — crown decrease wedge shaping is the next step.'
                        : band.id === 'body'
                          ? beanie.mode === 'tile'
                            ? `${modeLabel(beanie.mode)} · ${beanie.repeatX} around × ${beanie.repeatY} on body · seamless loop`
                            : `${modeLabel(beanie.mode)} · seamless in the round`
                          : 'Solid base yarn ribbed cuff — use ~2× height if you fold the brim up.';
                    return (
                      <div key={band.id} className="rounded-2xl border border-line bg-paper/40 p-2.5">
                        <div className="editor-bg mb-2.5 flex h-[68px] items-center justify-center overflow-hidden rounded-xl border border-line p-1.5">
                          {band.id === 'body' ? (
                            <GridPreview
                              cells={fit.bodyCells}
                              palette={source.palette}
                              cellAspect={fit.plan.cellAspect}
                              trueProportions
                              maxDimension={360}
                              emptyColor={baseColorHex}
                              className="max-h-[54px] w-auto max-w-full !rounded-sm !shadow-none"
                              label="Body band miniature"
                            />
                          ) : (
                            <div
                              className="h-full w-full rounded-md ring-1 ring-black/5"
                              style={{
                                background: baseColorHex,
                                backgroundImage:
                                  band.id === 'brim'
                                    ? 'repeating-linear-gradient(90deg, rgba(0,0,0,0.10) 0 1px, transparent 1px 5px)'
                                    : undefined,
                              }}
                            />
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12.5px] font-semibold text-ink">{band.label}</span>
                          <span className="shrink-0 rounded-full bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft">{band.tag}</span>
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-ink-soft tabular-nums">
                          {band.rows} rounds · {band.cm.toFixed(1)} cm
                        </div>
                        <div className="mt-0.5 text-[10.5px] leading-relaxed text-ink-soft/85">{description}</div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="rounded-xl border border-line bg-paper/50 px-3 py-2.5 text-[12px] text-ink-soft">
                  Enter valid dimensions and gauge to see the band breakdown.
                </p>
              )}

              <div className="mt-4 flex items-start gap-2 rounded-2xl border border-line bg-paper/50 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink-soft">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                <p>
                  Changing the swatch re-solves the beanie live in this prototype. In the planned editor flow, each beanie keeps its target
                  circumference and band heights and offers an explicit <strong className="font-semibold text-ink">Refit beanie</strong> action
                  so gauge edits never silently rewrite saved stitch counts.
                </p>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
