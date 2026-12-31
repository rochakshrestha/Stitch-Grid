import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  Copy,
  Grid3x3,
  Hand,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Move,
  Pipette,
  Plus,
  RefreshCw,
  Repeat2,
  Ruler,
  ScanSearch,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  analyzeImage,
  convertGenericImage,
  cropRgba,
  detectGrid,
  finishedSizeForGrid,
  fitTargetDimensions,
  parseSvgGrid,
  type AnalyzeImageOptions,
  type CraftDef,
  type CraftId,
  type DitherMode,
  type GridSpec,
  type ImageCrop,
  type ImportAnalysis,
  type PaletteColor,
  type RgbaImage,
} from '@stitchgrid/core';
import { GaugeForm } from '@/components/GaugeForm';
import { api } from '@/lib/api';
import {
  formatFinishedSize,
  gaugeDraftError,
  gaugeDraftFromGauge,
  parseGaugeDraft,
} from '@/lib/gauge';
import {
  cropHandleAt,
  cursorForCropHit,
  drawCropHandles,
  moveCrop,
  resizeCrop,
  type CropHandle,
} from '@/lib/crop-interaction';
import {
  cleanIsolatedCells,
  computeCellConfidenceMap,
  detectGraphGrid,
  detectRepeatingTile,
  detectShiftedBands,
  reconstructRepeatingPattern,
  refineGridFromSampleBox,
  sampleBandAwareCellRaster,
  sampleCleanCellRaster,
  type GraphGridDetection,
} from '@/lib/graph-grid-detect';
import {
  applyPaletteEdits,
  contrastTextForHex,
  MAX_ANALYSIS_SIDE,
  MAX_FILE_BYTES,
  MAX_SVG_FILE_BYTES,
  previewGridMetrics,
  recomputeAnalysisStats,
  svgAnalysisToRaster,
} from '@/lib/import-helpers';
import { readImageDimensions } from '@/lib/imageDimensions';
import { detectMultiPartRegions, type MultiPartTransferPayload } from '@/lib/multi-part-detect';
import { CRAFT_META, cn } from '@/lib/utils';

const PART_COLORS = ['#0f766e', '#e07a5f', '#7c3aed', '#b45309', '#0369a1', '#be123c', '#4d7c0f', '#a21caf'];

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

async function fileToRgba(file: File): Promise<RgbaImage> {
  if (file.size > MAX_FILE_BYTES) {
    throw new Error('Image file is too large (maximum 30 MB).');
  }
  const dimensions = await readImageDimensions(file);
  if (dimensions && dimensions.width * dimensions.height > 40_000_000) {
    throw new Error('Image dimensions are too large (maximum 40 megapixels).');
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Could not read that image. Try a PNG, JPG or WebP file.');
  }
  const scale = Math.min(1, MAX_ANALYSIS_SIDE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    bitmap.close();
    throw new Error('Your browser could not decode the image.');
  }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

interface EditablePart {
  key: string;
  label: string;
  crop: ImageCrop;
  cols: number;
  rows: number;
  offsetX: number;
  offsetY: number;
  cellWidth: number;
  cellHeight: number;
  mode: 'grid' | 'generic';
  targetWidth: number;
  targetHeight: number;
  lockAspect: boolean;
  ditherMode: DitherMode;
  excludeGridLines: boolean;
  graphGridMatch: GraphGridDetection | null;
  calibratedBox: ImageCrop | null;
  boxCols: number;
  boxRows: number;
  boxWasSnapped: boolean;
}

interface PartTileInfo {
  periodX: number;
  periodY: number;
  confidence: number;
  applied: boolean;
  changedCells: number;
}

interface AnalyzedPart {
  ok: true;
  analysis: ImportAnalysis;
  rawAnalysis: ImportAnalysis;
  grid: GridSpec;
  shiftedBandCount: number;
  cleanedCells: number;
  tileInfo: PartTileInfo | null;
}
interface ErroredPart {
  ok: false;
  error: string;
}

let partKeyCounter = 0;
function nextPartKey(): string {
  partKeyCounter += 1;
  return `part-${Date.now().toString(36)}-${partKeyCounter}`;
}

function normalizeCrop(crop: ImageCrop, img: RgbaImage): ImageCrop {
  const x = clamp(Math.round(crop.x), 0, Math.max(0, img.width - 1));
  const y = clamp(Math.round(crop.y), 0, Math.max(0, img.height - 1));
  const width = clamp(Math.round(crop.width), 1, img.width - x);
  const height = clamp(Math.round(crop.height), 1, img.height - y);
  return { x, y, width, height };
}

function clampBoxToPart(rect: ImageCrop, crop: ImageCrop): ImageCrop {
  const minW = Math.min(2, crop.width);
  const minH = Math.min(2, crop.height);
  const width = clamp(Math.round(rect.width), minW, crop.width);
  const height = clamp(Math.round(rect.height), minH, crop.height);
  const x = clamp(Math.round(rect.x), crop.x, crop.x + crop.width - width);
  const y = clamp(Math.round(rect.y), crop.y, crop.y + crop.height - height);
  return { x, y, width, height };
}

function detectGridStateForCrop(
  img: RgbaImage,
  crop: ImageCrop,
  hintCols?: number,
  hintRows?: number,
): {
  cols: number;
  rows: number;
  offsetX: number;
  offsetY: number;
  cellWidth: number;
  cellHeight: number;
  excludeGridLines: boolean;
  graphGridMatch: GraphGridDetection | null;
} {
  try {
    const sub = cropRgba(img, crop);
    const match = detectGraphGrid(sub);
    if (match && match.isGraphGrid) {
      const cols = clamp(match.grid.cols, 1, 200);
      const rows = clamp(match.grid.rows, 1, 200);
      const absMatch: GraphGridDetection = {
        ...match,
        crop: {
          x: crop.x + match.crop.x,
          y: crop.y + match.crop.y,
          width: match.crop.width,
          height: match.crop.height,
        },
      };
      return {
        cols,
        rows,
        offsetX: Math.round((match.crop.x + match.grid.offsetX) * 10000) / 10000,
        offsetY: Math.round((match.crop.y + match.grid.offsetY) * 10000) / 10000,
        cellWidth: match.grid.cellWidth,
        cellHeight: match.grid.cellHeight,
        excludeGridLines: true,
        graphGridMatch: absMatch,
      };
    }
    if (hintCols !== undefined && hintRows !== undefined) {
      const cols = clamp(Math.round(hintCols), 1, 200);
      const rows = clamp(Math.round(hintRows), 1, 200);
      return {
        cols,
        rows,
        offsetX: 0,
        offsetY: 0,
        cellWidth: crop.width / cols,
        cellHeight: crop.height / rows,
        excludeGridLines: false,
        graphGridMatch: null,
      };
    }
    const detected = detectGrid(sub);
    const cols = clamp(detected.cols, 1, 200);
    const rows = clamp(detected.rows, 1, 200);
    return {
      cols,
      rows,
      offsetX: detected.offsetX,
      offsetY: detected.offsetY,
      cellWidth: detected.cellWidth,
      cellHeight: detected.cellHeight,
      excludeGridLines: false,
      graphGridMatch: null,
    };
  } catch {
    const cols = clamp(Math.round(hintCols ?? crop.width / 10), 1, 200);
    const rows = clamp(Math.round(hintRows ?? crop.height / 10), 1, 200);
    return {
      cols,
      rows,
      offsetX: 0,
      offsetY: 0,
      cellWidth: crop.width / cols,
      cellHeight: crop.height / rows,
      excludeGridLines: false,
      graphGridMatch: null,
    };
  }
}

function buildEditablePart(
  img: RgbaImage,
  cropInput: ImageCrop,
  label: string,
  opts?: {
    hintCols?: number;
    hintRows?: number;
    forceExcludeGridLines?: boolean;
  },
): EditablePart {
  const crop = normalizeCrop(cropInput, img);
  const gridState = detectGridStateForCrop(img, crop, opts?.hintCols, opts?.hintRows);
  const target = fitTargetDimensions(crop.width, crop.height, 60);
  return {
    key: nextPartKey(),
    label,
    crop,
    cols: gridState.cols,
    rows: gridState.rows,
    offsetX: gridState.offsetX,
    offsetY: gridState.offsetY,
    cellWidth: gridState.cellWidth,
    cellHeight: gridState.cellHeight,
    mode: 'grid',
    targetWidth: target.cols,
    targetHeight: target.rows,
    lockAspect: true,
    ditherMode: 'none',
    excludeGridLines: opts?.forceExcludeGridLines ?? gridState.excludeGridLines,
    graphGridMatch: gridState.graphGridMatch,
    calibratedBox: null,
    boxCols: 1,
    boxRows: 1,
    boxWasSnapped: false,
  };
}

function fallbackPart(img: RgbaImage, index: number): EditablePart {
  return buildEditablePart(img, { x: 0, y: 0, width: img.width, height: img.height }, `Part ${index + 1}`);
}

function partFromDrawnBox(img: RgbaImage, rect: ImageCrop, labelIndex: number): EditablePart {
  return buildEditablePart(img, rect, `Part ${labelIndex + 1}`);
}

function partsFromProposals(img: RgbaImage): EditablePart[] {
  const regions = detectMultiPartRegions(img);
  if (regions.length === 0) return [fallbackPart(img, 0)];
  return regions.map((r, i) =>
    buildEditablePart(img, r.crop, r.label || `Part ${i + 1}`, {
      hintCols: r.cols,
      hintRows: r.rows,
    }),
  );
}

function NumIn({
  label,
  value,
  onChange,
  min = 0,
  max = 100000,
  step = 1,
  integer = false,
  suffix,
  disabled = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  suffix?: string;
  disabled?: boolean;
}) {
  const formatVal = (v: number) => (Number.isFinite(v) ? (integer ? String(Math.round(v)) : String(round2(v))) : '');
  const [text, setText] = useState(() => formatVal(value));
  const focusedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusedRef.current) setText(formatVal(value));
  }, [value, integer]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const clampVal = (raw: string): number | null => {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    return integer ? Math.round(clamp(n, min, max)) : clamp(n, min, max);
  };

  const commitNow = (raw: string): number | null => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = clampVal(raw);
    if (next === null) return null;
    onChange(next);
    return next;
  };

  return (
    <label className={cn('block', disabled && 'opacity-45')}>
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
            const committed = commitNow(e.target.value);
            setText(formatVal(committed ?? value));
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            if (timerRef.current !== null) window.clearTimeout(timerRef.current);
            const next = clampVal(raw);
            if (next !== null) {
              timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                onChange(next);
              }, 260);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className="input appearance-none px-2 py-1 pr-6 text-[12px] font-semibold tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        {suffix && <span className="pointer-events-none absolute right-2 text-[10px] font-medium text-ink-soft">{suffix}</span>}
      </span>
    </label>
  );
}

function PartMiniPreview({
  analysis,
  expanded = false,
}: {
  analysis: ImportAnalysis | null;
  expanded?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [hoverCell, setHoverCell] = useState<{ row: number; col: number; color: PaletteColor | null } | null>(null);
  const [fitWidth, setFitWidth] = useState<number | null>(null);

  useEffect(() => {
    if (!expanded) {
      setZoom(1);
      setHoverCell(null);
      return;
    }
    const el = viewportRef.current;
    if (!el || !analysis) return;
    const metrics = previewGridMetrics(analysis.width, analysis.height);
    const update = () => {
      const availW = Math.max(80, el.clientWidth - 16);
      const availH = Math.max(80, el.clientHeight - 16);
      setFitWidth(Math.min(availW, availH * (metrics.canvasWidth / metrics.canvasHeight)));
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [expanded, analysis]);

  const metrics = useMemo(
    () => (analysis ? previewGridMetrics(analysis.width, analysis.height) : null),
    [analysis],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analysis) return;

    if (!expanded) {
      const W = 192;
      const H = 144;
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#fbfaf7';
      ctx.fillRect(0, 0, W, H);
      const scale = Math.min(W / analysis.width, H / analysis.height);
      const cw = (W - analysis.width * scale) / 2;
      const ch = (H - analysis.height * scale) / 2;
      for (let r = 0; r < analysis.height; r++) {
        for (let c = 0; c < analysis.width; c++) {
          const v = analysis.cells[r]![c]!;
          if (v < 0) {
            ctx.fillStyle = (r + c) % 2 === 0 ? '#f4efe4' : '#ebe3d3';
            ctx.fillRect(cw + c * scale, ch + r * scale, Math.max(1, scale), Math.max(1, scale));
            continue;
          }
          const color = analysis.palette[v];
          if (!color) continue;
          ctx.fillStyle = color.hex;
          ctx.fillRect(cw + c * scale, ch + r * scale, Math.max(1, scale), Math.max(1, scale));
        }
      }
      ctx.restore();
      return;
    }

    if (!metrics) return;
    const { cell, gutter, canvasWidth, canvasHeight } = metrics;
    const maxBacking = 4096;
    const cssWidth = canvas.clientWidth || Math.max(canvasWidth, (fitWidth ?? canvasWidth) * zoom);
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const desiredScale = Math.max(1, (cssWidth * dpr) / canvasWidth);
    const scale = Math.min(maxBacking / Math.max(canvasWidth, canvasHeight), desiredScale);
    canvas.width = Math.max(1, Math.round(canvasWidth * scale));
    canvas.height = Math.max(1, Math.round(canvasHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    for (let r = 0; r < analysis.height; r++) {
      for (let c = 0; c < analysis.width; c++) {
        const idx = analysis.cells[r]?.[c] ?? -1;
        if (idx >= 0 && analysis.palette[idx]) {
          ctx.fillStyle = analysis.palette[idx]!.hex;
        } else {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f4efe4' : '#e7dfcf';
        }
        ctx.fillRect(gutter + c * cell, gutter + r * cell, cell, cell);
      }
    }

    ctx.save();
    ctx.strokeStyle = 'rgba(29, 43, 47, 0.24)';
    ctx.lineWidth = Math.max(1, Math.round(cell * 0.06));
    ctx.beginPath();
    for (let c = 0; c <= analysis.width; c++) {
      const x = Math.round(gutter + c * cell) + 0.5;
      ctx.moveTo(x, gutter);
      ctx.lineTo(x, gutter + analysis.height * cell);
    }
    for (let r = 0; r <= analysis.height; r++) {
      const y = Math.round(gutter + r * cell) + 0.5;
      ctx.moveTo(gutter, y);
      ctx.lineTo(gutter + analysis.width * cell, y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#1d2b2f';
    ctx.lineWidth = Math.max(2, Math.round(cell * 0.12));
    ctx.strokeRect(
      gutter + ctx.lineWidth / 2,
      gutter + ctx.lineWidth / 2,
      analysis.width * cell - ctx.lineWidth,
      analysis.height * cell - ctx.lineWidth,
    );
    ctx.restore();

    const fontSize = Math.max(8, Math.min(15, Math.round(cell * 0.42)));
    ctx.save();
    ctx.fillStyle = '#3c4b4e';
    ctx.font = `600 ${fontSize}px "DM Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const labelStep = analysis.width > 45 && zoom === 1 ? 5 : 1;
    for (let c = 0; c < analysis.width; c++) {
      if (labelStep === 1 || c === 0 || (c + 1) % labelStep === 0) {
        ctx.fillText(String(c + 1), gutter + (c + 0.5) * cell, gutter / 2);
      }
    }
    const rowStep = analysis.height > 45 && zoom === 1 ? 5 : 1;
    for (let r = 0; r < analysis.height; r++) {
      if (rowStep === 1 || r === 0 || (r + 1) % rowStep === 0) {
        ctx.fillText(String(r + 1), gutter / 2, gutter + (r + 0.5) * cell);
      }
    }
    ctx.restore();
    ctx.restore();
  }, [analysis, expanded, metrics, zoom, fitWidth]);

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!expanded || !canvas || !analysis || !metrics) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = metrics.canvasWidth / Math.max(1, rect.width);
    const scaleY = metrics.canvasHeight / Math.max(1, rect.height);
    const cx = (e.clientX - rect.left) * scaleX - metrics.gutter;
    const cy = (e.clientY - rect.top) * scaleY - metrics.gutter;
    const col = Math.floor(cx / metrics.cell);
    const row = Math.floor(cy / metrics.cell);
    if (col < 0 || row < 0 || col >= analysis.width || row >= analysis.height) {
      setHoverCell(null);
      return;
    }
    const idx = analysis.cells[row]?.[col] ?? -1;
    setHoverCell({ row: row + 1, col: col + 1, color: idx >= 0 ? analysis.palette[idx] ?? null : null });
  };

  if (!analysis) {
    return (
      <div
        className={cn(
          'flex items-center justify-center rounded-xl border border-line bg-paper/60 text-[10px] text-ink-soft',
          expanded ? 'h-[260px] w-full' : 'h-[96px] w-[128px] shrink-0',
        )}
      >
        No preview
      </div>
    );
  }

  if (!expanded) {
    return (
      <canvas
        ref={canvasRef}
        className="h-[96px] w-[128px] shrink-0 rounded-xl border border-line bg-white object-contain shadow-[0_4px_10px_-6px_rgba(29,43,47,0.35)]"
        aria-label="Quantized part preview"
      />
    );
  }

  return (
    <div
      className="space-y-1.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
        {hoverCell ? (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2 py-0.5 font-semibold text-ink tabular-nums">
            {hoverCell.color ? (
              <span className="h-2.5 w-2.5 rounded-sm ring-1 ring-black/15" style={{ background: hoverCell.color.hex }} />
            ) : null}
            R{hoverCell.row} C{hoverCell.col} ·{' '}
            {hoverCell.color ? `${hoverCell.color.name} (${hoverCell.color.symbol})` : 'Empty'}
          </span>
        ) : (
          <span className="text-ink-soft">Hover cell for row, column &amp; yarn color</span>
        )}
        <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-white px-1 py-0.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}
            disabled={zoom <= 1}
            className="flex h-5 w-5 items-center justify-center rounded text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            aria-label="Zoom out part preview"
          >
            <ZoomOut className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-w-[32px] rounded px-1 text-[10px] font-semibold text-ink tabular-nums hover:bg-paper cursor-pointer"
          >
            {zoom === 1 ? 'Fit' : `${Math.round(zoom * 100)}%`}
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(4, Math.round((z + 0.5) * 10) / 10))}
            disabled={zoom >= 4}
            className="flex h-5 w-5 items-center justify-center rounded text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
            aria-label="Zoom in part preview"
          >
            <ZoomIn className="h-3 w-3" />
          </button>
        </div>
      </div>
      <div
        ref={viewportRef}
        className={cn(
          'editor-bg thin-scroll h-[280px] w-full rounded-xl border border-line p-2',
          zoom === 1 ? 'flex items-center justify-center overflow-hidden' : 'overflow-auto',
        )}
      >
        <canvas
          ref={canvasRef}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHoverCell(null)}
          style={
            metrics && fitWidth
              ? {
                  width: `${Math.max(40, fitWidth * zoom)}px`,
                }
              : undefined
          }
          className="mx-auto block h-auto max-w-none rounded-md shadow-sm"
          aria-label="Expanded quantized part preview with grid numbers"
        />
      </div>
    </div>
  );
}

export function ProjectImportStudio({
  crafts,
  initialTransfer = null,
  onResetTransfer,
  onSwitchToSingleImage,
}: {
  crafts: CraftDef[];
  initialTransfer?: MultiPartTransferPayload | null;
  onResetTransfer?: () => void;
  onSwitchToSingleImage?: () => void;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceStageRef = useRef<HTMLDivElement | null>(null);
  const sourceViewportRef = useRef<HTMLDivElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeWindowRef = useRef<HTMLDivElement | null>(null);
  const lastTransferIdRef = useRef<number | null>(null);

  const [title, setTitle] = useState('');
  const [craft, setCraft] = useState<CraftId>('pixel');
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [fileName, setFileName] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const loadSeqRef = useRef(0);
  const [sourceZoom, setSourceZoom] = useState(1);
  const [sourceViewport, setSourceViewport] = useState({ width: 0, height: 0 });
  const [panMode, setPanMode] = useState(false);
  const spaceDownRef = useRef(false);
  const panDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  const [maxColors, setMaxColors] = useState(12);
  const [sample, setSample] = useState<'majority' | 'center'>('majority');
  const [clarity, setClarity] = useState(35);
  const deferredClarity = useDeferredValue(clarity);
  const [backgroundMode, setBackgroundMode] = useState<'auto' | 'keep' | 'custom'>('auto');
  const [bgColor, setBgColor] = useState('#ffffff');
  const [bgTolerance, setBgTolerance] = useState(36);
  const deferredBgTolerance = useDeferredValue(bgTolerance);
  const [eyedropperMode, setEyedropperMode] = useState(false);
  const [eyedropperHover, setEyedropperHover] = useState<{ x: number; y: number; hex: string } | null>(null);
  const [gaugeDraft, setGaugeDraft] = useState(() => gaugeDraftFromGauge(null));

  // Shared cleanup switches (parity with single-part import).
  const [bandAware, setBandAware] = useState(true);
  const [cleanSpecks, setCleanSpecks] = useState(false);
  const [snapToTile, setSnapToTile] = useState(false);
  const [showConfidence, setShowConfidence] = useState(false);

  // Project-wide interactive palette edits (merges/deletes across parts).
  const [colorMerges, setColorMerges] = useState<Record<string, string>>({});
  const [deletedColors, setDeletedColors] = useState<string[]>([]);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});

  const [parts, setParts] = useState<EditablePart[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [expandedPreviewKey, setExpandedPreviewKey] = useState<string | null>(null);
  const [fineGridOpenKeys, setFineGridOpenKeys] = useState<Record<string, boolean>>({});

  // Measure area calibration state (active for selected part).
  const [boxMode, setBoxMode] = useState(false);
  const [snapMeasuredBox, setSnapMeasuredBox] = useState(true);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const [boxDragRect, setBoxDragRect] = useState<ImageCrop | null>(null);
  const [loupePos, setLoupePos] = useState<{ x: number; y: number } | null>(null);
  const [loupeHidden, setLoupeHidden] = useState(false);
  const loupeDragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);
  const boxDragRectRef = useRef<ImageCrop | null>(null);

  const [dragRect, setDragRect] = useState<ImageCrop | null>(null);
  const [dragTargetKey, setDragTargetKey] = useState<string | null>(null);
  const dragRectRef = useRef<ImageCrop | null>(null);
  const dragTargetKeyRef = useRef<string | null>(null);
  const updateDragRect = (rect: ImageCrop | null) => {
    dragRectRef.current = rect;
    setDragRect(rect);
  };
  const updateDragTargetKey = (key: string | null) => {
    dragTargetKeyRef.current = key;
    setDragTargetKey(key);
  };
  const updateBoxDragRect = (rect: ImageCrop | null) => {
    boxDragRectRef.current = rect;
    setBoxDragRect(rect);
  };

  type DragState =
    | { mode: 'draw'; startX: number; startY: number }
    | { mode: 'box'; partKey: string; startX: number; startY: number }
    | { mode: 'box-move'; partKey: string; startX: number; startY: number; original: ImageCrop }
    | { mode: 'box-resize'; partKey: string; startX: number; startY: number; handle: CropHandle; original: ImageCrop }
    | { mode: 'move'; partKey: string; startX: number; startY: number; original: ImageCrop }
    | { mode: 'resize'; partKey: string; startX: number; startY: number; handle: CropHandle; original: ImageCrop };
  const dragRef = useRef<DragState | null>(null);

  const selectedPart = useMemo(() => parts.find((p) => p.key === selectedKey) ?? null, [parts, selectedKey]);

  useEffect(() => {
    const el = sourceViewportRef.current;
    if (!el || !source) return;
    const update = () => setSourceViewport({ width: el.clientWidth, height: el.clientHeight });
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [source]);

  // Ctrl/Cmd + Wheel zooms the mockup without zooming the entire page.
  useEffect(() => {
    const el = sourceViewportRef.current;
    if (!el || !source) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.5 : -0.5;
      setSourceZoom((z) => {
        const next = clamp(Math.round((z + delta) * 10) / 10, 1, 6);
        if (next <= 1) setPanMode(false);
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [source]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dragRef.current || panDragRef.current || boxMode || eyedropperMode || panMode) {
          e.preventDefault();
          e.stopImmediatePropagation();
          dragRef.current = null;
          panDragRef.current = null;
          updateDragRect(null);
          updateBoxDragRect(null);
          updateDragTargetKey(null);
          setBoxMode(false);
          setEyedropperMode(false);
          setEyedropperHover(null);
          setPanMode(false);
          return;
        }
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
          target.blur();
        }
        setSelectedKey(null);
        return;
      }
      if (e.code === 'Space' && !e.repeat && sourceZoom > 1) {
        const target = e.target as HTMLElement | null;
        if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
          return;
        }
        spaceDownRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [boxMode, eyedropperMode, panMode, sourceZoom]);

  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);

  const runAutoDetect = useCallback((img: RgbaImage, seq?: number) => {
    setDetecting(true);
    window.setTimeout(() => {
      if (seq !== undefined && loadSeqRef.current !== seq) return;
      try {
        const next = partsFromProposals(img);
        if (seq !== undefined && loadSeqRef.current !== seq) return;
        setParts(next);
        setSelectedKey(next[0]?.key ?? null);
        setExpandedPreviewKey(null);
        setBoxMode(false);
        setColorMerges({});
        setDeletedColors([]);
        setMergeTargets({});
      } catch (err) {
        if (seq === undefined || loadSeqRef.current === seq) {
          setFileError(err instanceof Error ? err.message : 'Could not detect parts.');
        }
      } finally {
        if (seq === undefined || loadSeqRef.current === seq) {
          setDetecting(false);
        }
      }
    }, 20);
  }, []);

  const loadFile = useCallback(
    async (file: File) => {
      setFileError(null);
      setSubmitError(null);
      const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
      if (
        !isSvg &&
        !file.type.startsWith('image/') &&
        !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)
      ) {
        setFileError('Choose an image file (PNG, JPG, WebP, GIF, BMP, AVIF) or a Stitch Fiddle SVG.');
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError('Image file is too large (maximum 30 MB).');
        return;
      }
      if (isSvg && file.size > MAX_SVG_FILE_BYTES) {
        setFileError('SVG file is too large (maximum 5 MB).');
        return;
      }
      const seq = ++loadSeqRef.current;
      setLoadingFile(true);
      try {
        if (isSvg) {
          const svgText = await file.text();
          if (loadSeqRef.current !== seq) return;
          if (svgText.length > MAX_SVG_FILE_BYTES) {
            throw new Error('SVG file is too large (maximum 5 MB).');
          }
          const parsed = parseSvgGrid(svgText);
          const { image: img, cellPx } = svgAnalysisToRaster(parsed);
          const fullCrop: ImageCrop = { x: 0, y: 0, width: img.width, height: img.height };
          const target = fitTargetDimensions(img.width, img.height, 60);
          const svgPart: EditablePart = {
            key: nextPartKey(),
            label: 'Part 1',
            crop: fullCrop,
            cols: clamp(parsed.width, 1, 200),
            rows: clamp(parsed.height, 1, 200),
            offsetX: 0,
            offsetY: 0,
            cellWidth: cellPx,
            cellHeight: cellPx,
            mode: 'grid',
            targetWidth: target.cols,
            targetHeight: target.rows,
            lockAspect: true,
            ditherMode: 'none',
            excludeGridLines: false,
            graphGridMatch: null,
            calibratedBox: null,
            boxCols: 1,
            boxRows: 1,
            boxWasSnapped: false,
          };
          setSource(img);
          setFileName(file.name || 'pasted-chart.svg');
          setParts([svgPart]);
          setSelectedKey(svgPart.key);
          setExpandedPreviewKey(null);
          setSample('center');
          setBackgroundMode('keep');
          setMaxColors(Math.max(2, Math.min(64, Math.max(12, parsed.palette.length))));
          setBgTolerance(36);
          setSnapToTile(false);
          setCleanSpecks(false);
          setShowConfidence(false);
          setBoxMode(false);
          setSourceZoom(1);
          setPanMode(false);
          setEyedropperMode(false);
          setEyedropperHover(null);
          setColorMerges({});
          setDeletedColors([]);
          setMergeTargets({});
          onResetTransfer?.();
          return;
        }
        const img = await fileToRgba(file);
        if (loadSeqRef.current !== seq) return;
        setSource(img);
        setFileName(file.name || 'pasted-image.png');
        setSourceZoom(1);
        setPanMode(false);
        setEyedropperMode(false);
        setEyedropperHover(null);
        setBoxMode(false);
        setSnapToTile(false);
        setCleanSpecks(false);
        setShowConfidence(false);
        setColorMerges({});
        setDeletedColors([]);
        setMergeTargets({});
        onResetTransfer?.();
        runAutoDetect(img, seq);
      } catch (err) {
        if (loadSeqRef.current === seq) {
          setFileError(err instanceof Error ? err.message : 'Could not read that image.');
        }
      } finally {
        if (loadSeqRef.current === seq) {
          setLoadingFile(false);
        }
      }
    },
    [onResetTransfer, runAutoDetect],
  );

  const clearSource = useCallback(() => {
    loadSeqRef.current += 1;
    dragRef.current = null;
    panDragRef.current = null;
    setLoadingFile(false);
    setDetecting(false);
    setSource(null);
    setFileName('');
    setParts([]);
    setSelectedKey(null);
    setExpandedPreviewKey(null);
    setFineGridOpenKeys({});
    setBoxMode(false);
    setHoverPoint(null);
    setSourceZoom(1);
    setPanMode(false);
    setEyedropperMode(false);
    setEyedropperHover(null);
    setFileError(null);
    setSubmitError(null);
    setColorMerges({});
    setDeletedColors([]);
    setMergeTargets({});
    updateDragRect(null);
    updateBoxDragRect(null);
    updateDragTargetKey(null);
    onResetTransfer?.();
  }, [onResetTransfer]);

  useEffect(() => {
    if (!initialTransfer || lastTransferIdRef.current === initialTransfer.transferId) return;
    lastTransferIdRef.current = initialTransfer.transferId;
    loadSeqRef.current += 1;
    dragRef.current = null;
    panDragRef.current = null;
    setLoadingFile(false);
    setDetecting(false);
    setFileError(null);
    setSubmitError(null);
    updateDragRect(null);
    updateBoxDragRect(null);
    updateDragTargetKey(null);
    setSource(initialTransfer.source);
    setFileName(initialTransfer.fileName || 'imported-image.png');
    if (initialTransfer.title?.trim()) setTitle(initialTransfer.title);
    if (initialTransfer.craft) setCraft(initialTransfer.craft);
    setSample(initialTransfer.sample);
    setMaxColors(clamp(initialTransfer.maxColors, 1, 64));
    setClarity(clamp(initialTransfer.clarity, 0, 100));
    setBackgroundMode(initialTransfer.backgroundMode);
    setBgColor(initialTransfer.bgColor);
    setBgTolerance(clamp(initialTransfer.bgTolerance, 0, 200));
    if (initialTransfer.gauge !== undefined) setGaugeDraft(gaugeDraftFromGauge(initialTransfer.gauge));
    if (initialTransfer.bandAware !== undefined) setBandAware(initialTransfer.bandAware);
    if (initialTransfer.cleanSpecks !== undefined) setCleanSpecks(initialTransfer.cleanSpecks);
    if (initialTransfer.snapToTile !== undefined) setSnapToTile(initialTransfer.snapToTile);
    setColorMerges(initialTransfer.colorMerges ?? {});
    setDeletedColors(initialTransfer.deletedColors ?? []);
    setMergeTargets({});
    setSourceZoom(1);
    setPanMode(false);
    setEyedropperMode(false);
    setEyedropperHover(null);
    setBoxMode(false);
    setExpandedPreviewKey(null);

    const proposed =
      initialTransfer.parts.length > 0
        ? initialTransfer.parts.map((r, i) =>
            buildEditablePart(initialTransfer.source, r.crop, r.label || `Part ${i + 1}`, {
              hintCols: r.cols,
              hintRows: r.rows,
              forceExcludeGridLines: initialTransfer.excludeGridLines,
            }),
          )
        : partsFromProposals(initialTransfer.source);
    setParts(proposed);
    setSelectedKey(proposed[0]?.key ?? null);
  }, [initialTransfer]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgFile = Array.from(files).find(
          (f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg|avif)$/i.test(f.name),
        );
        if (imgFile) {
          e.preventDefault();
          void loadFile(imgFile);
          return;
        }
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void loadFile(blob);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [loadFile]);

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void loadFile(file);
    e.target.value = '';
  };

  const hasDraggedFiles = (e: DragEvent<HTMLElement>) => Array.from(e.dataTransfer.types ?? []).includes('Files');

  const handleDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setDraggingFile(true);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    if (!draggingFile) setDraggingFile(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!hasDraggedFiles(e)) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0 || !e.currentTarget.contains(e.relatedTarget as Node | null)) {
      dragDepthRef.current = 0;
      setDraggingFile(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  // Build an offscreen canvas from the decoded RGBA source for overlay drawing.
  useEffect(() => {
    if (!source) {
      sourceCanvasRef.current = null;
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = new Uint8ClampedArray(source.data);
    ctx.putImageData(new ImageData(data, source.width, source.height), 0, 0);
    sourceCanvasRef.current = canvas;
  }, [source]);

  // Background color is detected from the whole image once, then reused for every tight
  // part crop (a tight crop's edges are all pattern colors and would mislead auto-detection).
  const autoBg = useMemo(() => {
    if (!source || backgroundMode !== 'auto') return 'none';
    try {
      const full = analyzeImage(source, {
        sample: 'center',
        maxColors: 1,
        background: 'auto',
        backgroundTolerance: deferredBgTolerance,
      });
      return full.background ?? 'none';
    } catch {
      return 'auto';
    }
  }, [source, backgroundMode, deferredBgTolerance]);

  const backgroundOption = backgroundMode === 'keep' ? 'none' : backgroundMode === 'custom' ? bgColor : autoBg;
  const backgroundSwatch =
    backgroundMode === 'custom' ? bgColor : backgroundMode === 'auto' && autoBg !== 'none' && autoBg !== 'auto' ? autoBg : null;

  const analyzed: Array<AnalyzedPart | ErroredPart> = useMemo(() => {
    if (!source) return [];
    return parts.map((part) => {
      try {
        const cropped = cropRgba(source, part.crop);
        const grid: GridSpec = {
          offsetX: part.offsetX,
          offsetY: part.offsetY,
          cellWidth: Math.max(0.25, part.cellWidth),
          cellHeight: Math.max(0.25, part.cellHeight),
          cols: part.cols,
          rows: part.rows,
        };

        let shiftedBandCount = 0;
        let baseAnalysis: ImportAnalysis;
        if (part.mode === 'generic') {
          baseAnalysis = convertGenericImage(cropped, {
            targetWidth: clamp(Math.round(part.targetWidth), 1, 200),
            targetHeight: part.lockAspect ? undefined : clamp(Math.round(part.targetHeight), 1, 200),
            maxColors,
            clarity: deferredClarity,
            background: backgroundOption,
            backgroundTolerance: deferredBgTolerance,
            dither: part.ditherMode,
          });
        } else if (part.excludeGridLines) {
          const bands = bandAware ? detectShiftedBands(cropped, grid) : [];
          shiftedBandCount = bands.filter((b) => b.isShifted).length;
          const cellRaster =
            bandAware && shiftedBandCount > 0
              ? sampleBandAwareCellRaster(cropped, grid, bands)
              : sampleCleanCellRaster(cropped, grid);
          const options: AnalyzeImageOptions = {
            grid: { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: cellRaster.width, rows: cellRaster.height },
            sample: 'center',
            maxColors,
            clarity: deferredClarity,
            background: backgroundOption,
            backgroundTolerance: deferredBgTolerance,
          };
          const raw = analyzeImage(cellRaster, options);
          baseAnalysis = { ...raw, grid };
        } else {
          baseAnalysis = analyzeImage(cropped, {
            grid,
            sample,
            maxColors,
            clarity: deferredClarity,
            background: backgroundOption,
            backgroundTolerance: deferredBgTolerance,
          });
        }

        let tileInfo: PartTileInfo | null = null;
        if (snapToTile) {
          const recon = reconstructRepeatingPattern(baseAnalysis.cells);
          if (recon.applied) baseAnalysis = recomputeAnalysisStats(baseAnalysis, recon.cells);
          if (recon.periodX > 0 && recon.periodY > 0) {
            tileInfo = {
              periodX: recon.periodX,
              periodY: recon.periodY,
              confidence: recon.confidence,
              applied: recon.applied,
              changedCells: recon.changedCells,
            };
          }
        } else {
          const detected = detectRepeatingTile(baseAnalysis.cells);
          if (detected) {
            tileInfo = {
              periodX: detected.periodX,
              periodY: detected.periodY,
              confidence: detected.confidence,
              applied: false,
              changedCells: 0,
            };
          }
        }

        let cleanedCells = 0;
        if (cleanSpecks) {
          const cleaned = cleanIsolatedCells(baseAnalysis.cells);
          if (cleaned.cleaned > 0) {
            baseAnalysis = recomputeAnalysisStats(baseAnalysis, cleaned.cells);
            cleanedCells = cleaned.cleaned;
          }
        }

        const edited = applyPaletteEdits(baseAnalysis, colorMerges, deletedColors);
        return {
          ok: true,
          analysis: edited,
          rawAnalysis: baseAnalysis,
          grid,
          shiftedBandCount,
          cleanedCells,
          tileInfo,
        };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Invalid grid.' };
      }
    });
  }, [
    source,
    parts,
    sample,
    maxColors,
    deferredClarity,
    backgroundOption,
    deferredBgTolerance,
    bandAware,
    snapToTile,
    cleanSpecks,
    colorMerges,
    deletedColors,
  ]);

  const selectedConfidence = useMemo(() => {
    if (!source || !selectedPart || selectedPart.mode === 'generic') return null;
    if (!showConfidence && !selectedPart.graphGridMatch?.isGraphGrid && !selectedPart.excludeGridLines) return null;
    try {
      const sub = cropRgba(source, selectedPart.crop);
      const grid: GridSpec = {
        offsetX: selectedPart.offsetX,
        offsetY: selectedPart.offsetY,
        cellWidth: Math.max(0.25, selectedPart.cellWidth),
        cellHeight: Math.max(0.25, selectedPart.cellHeight),
        cols: selectedPart.cols,
        rows: selectedPart.rows,
      };
      const map = computeCellConfidenceMap(sub, grid);
      let lowCount = 0;
      for (const row of map) {
        for (const v of row) {
          if (v < 0.78) lowCount += 1;
        }
      }
      return { partKey: selectedPart.key, map, lowCount };
    } catch {
      return null;
    }
  }, [source, selectedPart, showConfidence]);

  // Consolidated project palette summary for interactive color merge/delete across all parts.
  const projectPalette = useMemo(() => {
    const map = new Map<string, { hex: string; name: string; symbol: string; count: number }>();
    for (const res of analyzed) {
      if (!res.ok) continue;
      res.analysis.palette.forEach((c, idx) => {
        const key = c.hex.toLowerCase();
        const cnt = res.analysis.stats.colorCounts[idx] ?? 0;
        const existing = map.get(key);
        if (existing) {
          existing.count += cnt;
        } else {
          map.set(key, { hex: c.hex, name: c.name, symbol: c.symbol, count: cnt });
        }
      });
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [analyzed]);

  const paletteEditsActive = Object.keys(colorMerges).length > 0 || deletedColors.length > 0;

  const mergePaletteColor = (fromHex: string, toHex: string) => {
    const from = fromHex.toLowerCase();
    const to = toHex.toLowerCase();
    if (!to || from === to) return;
    setColorMerges((prev) => ({ ...prev, [from]: to }));
    setMergeTargets((prev) => {
      const next = { ...prev };
      delete next[from];
      return next;
    });
  };

  const deletePaletteColor = (hex: string) => {
    const key = hex.toLowerCase();
    setDeletedColors((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };

  const resetPaletteEdits = () => {
    setColorMerges({});
    setDeletedColors([]);
    setMergeTargets({});
  };

  const sourceFitWidth = useMemo(() => {
    if (!source || sourceViewport.width <= 0 || sourceViewport.height <= 0) return null;
    const availW = Math.max(1, sourceViewport.width - 4);
    const availH = Math.max(1, sourceViewport.height - 4);
    return Math.max(40, Math.floor(Math.min(availW, availH * (source.width / source.height))));
  }, [source, sourceViewport]);

  const drawOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    const img = source;
    if (!canvas || !img) return;
    const maxBacking = 4096;
    const maxSourceDim = Math.max(img.width, img.height);
    const cssWidth = canvas.clientWidth || sourceViewport.width || img.width;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const desiredScale = Math.max(1, (cssWidth * dpr) / img.width);
    const scale = Math.min(maxBacking / maxSourceDim, desiredScale);
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (sourceCanvasRef.current) {
      ctx.imageSmoothingEnabled = scale < 1;
      ctx.drawImage(sourceCanvasRef.current, 0, 0, canvas.width, canvas.height);
    }
    const sx = canvas.width / img.width;
    const sy = canvas.height / img.height;
    const displayWidth = canvas.clientWidth || canvas.width;
    const cssScale = canvas.width / displayWidth;
    const lineBase = cssScale * 1.4;
    const fontSize = Math.max(11, Math.round(12 * cssScale));
    const handleSize = (9 * cssScale) / Math.max(sx, sy);

    ctx.save();
    ctx.scale(sx, sy);
    parts.forEach((part, i) => {
      const color = PART_COLORS[i % PART_COLORS.length]!;
      const selected = part.key === selectedKey;
      const crop = dragTargetKey === part.key && dragRect ? dragRect : part.crop;
      ctx.save();
      ctx.fillStyle = `${color}${selected ? '1c' : '10'}`;
      ctx.fillRect(crop.x, crop.y, crop.width, crop.height);

      // Selected part grid lines + optional low-confidence highlight (when not actively dragging another part).
      if (
        selected &&
        part.mode === 'grid' &&
        (!dragRect || dragTargetKey !== part.key)
      ) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(crop.x, crop.y, crop.width, crop.height);
        ctx.clip();
        const gx = part.crop.x + part.offsetX;
        const gy = part.crop.y + part.offsetY;
        const gw = Math.max(0.25, part.cellWidth);
        const gh = Math.max(0.25, part.cellHeight);

        if (showConfidence && selectedConfidence && selectedConfidence.partKey === part.key) {
          ctx.fillStyle = 'rgba(244, 63, 94, 0.42)';
          for (let r = 0; r < selectedConfidence.map.length; r++) {
            const row = selectedConfidence.map[r]!;
            for (let c = 0; c < row.length; c++) {
              if (row[c]! < 0.78) {
                ctx.fillRect(gx + c * gw, gy + r * gh, gw, gh);
              }
            }
          }
        }

        const top = gy;
        const bottom = gy + part.rows * gh;
        const left = gx;
        const right = gx + part.cols * gw;
        const strokeLines = () => {
          ctx.beginPath();
          for (let c = 0; c <= part.cols; c++) {
            const x = gx + c * gw;
            ctx.moveTo(x, top);
            ctx.lineTo(x, bottom);
          }
          for (let r = 0; r <= part.rows; r++) {
            const y = gy + r * gh;
            ctx.moveTo(left, y);
            ctx.lineTo(right, y);
          }
          ctx.stroke();
        };
        ctx.lineWidth = (lineBase * 1.4) / Math.max(sx, sy);
        ctx.strokeStyle = 'rgba(8, 20, 22, 0.45)';
        strokeLines();
        ctx.lineWidth = (lineBase * 0.75) / Math.max(sx, sy);
        ctx.strokeStyle = 'rgba(45, 212, 191, 0.9)';
        strokeLines();
        ctx.restore();
      }

      ctx.strokeStyle = color;
      ctx.lineWidth = (selected ? lineBase * 2.1 : lineBase * 1.2) / Math.max(sx, sy);
      ctx.setLineDash(selected ? [] : [(lineBase * 4) / Math.max(sx, sy), (lineBase * 3) / Math.max(sx, sy)]);
      ctx.strokeRect(crop.x, crop.y, crop.width, crop.height);
      ctx.setLineDash([]);
      if (selected && !boxMode) {
        drawCropHandles(ctx, crop.x, crop.y, crop.width, crop.height, handleSize, color);
      }

      const dimText = part.mode === 'generic' ? `${part.targetWidth}×${part.targetHeight} photo` : `${part.cols}×${part.rows}`;
      const tag = `${part.label || `Part ${i + 1}`} · ${dimText}`;
      const fs = fontSize / Math.max(sx, sy);
      ctx.font = `700 ${fs}px "DM Sans", system-ui, sans-serif`;
      const padX = fs * 0.45;
      const textW = ctx.measureText(tag).width;
      const boxH = fs * 1.5;
      const bx = clamp(crop.x, 0, Math.max(0, img.width - textW - padX * 2));
      const by = clamp(crop.y - boxH - 2 / sy, 2 / sy, img.height - boxH - 2 / sy);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(bx, by, textW + padX * 2, boxH, 4 / sy);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, bx + padX, by + boxH / 2 + 0.5 / sy);
      ctx.restore();
    });

    // Active Measure area calibration box for selected part.
    const shownBox =
      selectedPart && selectedPart.mode === 'grid'
        ? boxMode && dragRect && dragTargetKey === selectedPart.key
          ? dragRect
          : boxDragRect ?? selectedPart.calibratedBox
        : null;
    if (shownBox && shownBox.width >= 2 && shownBox.height >= 2) {
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.fillRect(shownBox.x, shownBox.y, shownBox.width, shownBox.height);
      ctx.lineWidth = (lineBase * 1.6) / Math.max(sx, sy);
      ctx.strokeStyle = '#f59e0b';
      ctx.strokeRect(shownBox.x, shownBox.y, shownBox.width, shownBox.height);
      if (!boxMode) {
        drawCropHandles(ctx, shownBox.x, shownBox.y, shownBox.width, shownBox.height, handleSize * 0.9, '#f59e0b');
      }
      ctx.restore();
    }

    if (dragRect && !dragTargetKey) {
      ctx.save();
      ctx.fillStyle = 'rgba(29,43,47,0.12)';
      ctx.fillRect(dragRect.x, dragRect.y, dragRect.width, dragRect.height);
      ctx.strokeStyle = '#1d2b2f';
      ctx.lineWidth = (lineBase * 1.6) / Math.max(sx, sy);
      ctx.setLineDash([(lineBase * 4) / Math.max(sx, sy), (lineBase * 3) / Math.max(sx, sy)]);
      ctx.strokeRect(dragRect.x, dragRect.y, dragRect.width, dragRect.height);
      ctx.restore();
    }
    ctx.restore();
  }, [
    source,
    sourceViewport.width,
    sourceZoom,
    parts,
    selectedKey,
    selectedPart,
    dragRect,
    dragTargetKey,
    boxMode,
    boxDragRect,
    showConfidence,
    selectedConfidence,
  ]);

  useEffect(() => {
    drawOverlay();
  }, [drawOverlay]);

  const loupeBox =
    selectedPart && selectedPart.mode === 'grid'
      ? boxMode && dragRect && dragTargetKey === selectedPart.key && dragRect.width >= 1 && dragRect.height >= 1
        ? dragRect
        : boxDragRect ?? selectedPart.calibratedBox
      : null;
  const loupeAnchorX = loupeBox ? loupeBox.x + loupeBox.width / 2 : hoverPoint?.x ?? (source ? source.width : 0);
  const loupeVisible =
    Boolean(source) &&
    Boolean(selectedPart && selectedPart.mode === 'grid') &&
    (boxMode || Boolean(selectedPart?.calibratedBox)) &&
    !loupeHidden;

  useEffect(() => {
    if (!loupeVisible) {
      loupeDragRef.current = null;
      return;
    }
    setLoupePos((prev) => {
      if (prev) return prev;
      const rect = sourceStageRef.current?.getBoundingClientRect();
      const lw = 278;
      const lh = 334;
      const gap = 12;
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
      let x = vw - lw - 16;
      let y = rect ? rect.top + gap : 80;
      if (rect) {
        const boxOnRight = loupeAnchorX > (source?.width ?? 1) * 0.55;
        x = boxOnRight ? rect.left - lw - gap : rect.right + gap;
        if (x < 8 || x + lw > vw - 8) {
          x = boxOnRight ? rect.left + gap : rect.right - lw - gap;
        }
      }
      x = clamp(x, 8, Math.max(8, vw - lw - 8));
      y = clamp(y, 8, Math.max(8, vh - lh - 8));
      return { x, y };
    });
  }, [loupeVisible, loupeAnchorX, source]);

  useEffect(() => {
    const loupe = loupeCanvasRef.current;
    if (!loupe || !source || !selectedPart || (!boxMode && !selectedPart.calibratedBox) || !sourceCanvasRef.current) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    const size = 272;
    loupe.width = size;
    loupe.height = size;

    const shown = loupeBox;
    const focus = shown ? { x: shown.x + shown.width / 2, y: shown.y + shown.height / 2 } : hoverPoint;

    ctx.fillStyle = '#141d1f';
    ctx.fillRect(0, 0, size, size);
    if (!focus) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Hover over the selected part to zoom', size / 2, size / 2);
      return;
    }

    const minPixelSpan = Math.max(22, Math.min(64, Math.round(Math.max(selectedPart.cellWidth, selectedPart.cellHeight) * 2.6)));
    let span = minPixelSpan;
    if (shown) {
      const pad = Math.max(8, Math.max(shown.width, shown.height) * 0.45);
      span = Math.max(minPixelSpan, Math.max(shown.width, shown.height) + pad * 2);
    }
    const view = Math.max(1, Math.min(span, source.width, source.height));
    const sx = clamp(Math.floor(focus.x - view / 2), 0, Math.max(0, source.width - view));
    const sy = clamp(Math.floor(focus.y - view / 2), 0, Math.max(0, source.height - view));
    const sw = Math.min(view, source.width - sx);
    const sh = Math.min(view, source.height - sy);

    ctx.imageSmoothingEnabled = view > size * 1.25;
    ctx.drawImage(sourceCanvasRef.current, sx, sy, sw, sh, 0, 0, size, size);

    const zx = size / sw;
    const zy = size / sh;

    if (shown) {
      const bx = (shown.x - sx) * zx;
      const by = (shown.y - sy) * zy;
      const bw = shown.width * zx;
      const bh = shown.height * zy;
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.2)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#f59e0b';
      ctx.strokeRect(bx, by, bw, bh);
      const tick = Math.min(12, Math.max(4, Math.min(bw, bh) * 0.28));
      ctx.strokeStyle = '#fff7d6';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(bx, by + tick); ctx.lineTo(bx, by); ctx.lineTo(bx + tick, by);
      ctx.moveTo(bx + bw - tick, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + tick);
      ctx.moveTo(bx + bw, by + bh - tick); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw - tick, by + bh);
      ctx.moveTo(bx + tick, by + bh); ctx.lineTo(bx, by + bh); ctx.lineTo(bx, by + bh - tick);
      ctx.stroke();
      ctx.restore();
    }

    if (hoverPoint) {
      const px = (hoverPoint.x - sx) * zx;
      const py = (hoverPoint.y - sy) * zy;
      if (px >= 0 && px <= size && py >= 0 && py <= size) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, 0); ctx.lineTo(px, size);
        ctx.moveTo(0, py); ctx.lineTo(size, py);
        ctx.stroke();
      }
    }
  }, [source, selectedPart, boxMode, loupeBox, hoverPoint, loupePos !== null, loupeHidden]);

  const onLoupePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const rect = e.currentTarget.getBoundingClientRect();
    loupeDragRef.current = { pointerId: e.pointerId, offsetX: e.clientX - rect.left, offsetY: e.clientY - rect.top };
    e.currentTarget.style.cursor = 'grabbing';
  };

  const onLoupePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = loupeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const width = e.currentTarget.offsetWidth || 278;
    const height = e.currentTarget.offsetHeight || 334;
    const maxX = Math.max(8, window.innerWidth - width - 8);
    const maxY = Math.max(8, window.innerHeight - height - 8);
    setLoupePos({
      x: clamp(e.clientX - drag.offsetX, 8, maxX),
      y: clamp(e.clientY - drag.offsetY, 8, maxY),
    });
  };

  const onLoupePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = loupeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    loupeDragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    e.currentTarget.style.cursor = 'grab';
  };

  const pointFromEvent = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || !source) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - rect.left) / rect.width) * source.width, 0, source.width),
      y: clamp(((e.clientY - rect.top) / rect.height) * source.height, 0, source.height),
    };
  };

  const sampleHexAt = (img: RgbaImage, x: number, y: number): string => {
    const px = clamp(Math.floor(x), 0, img.width - 1);
    const py = clamp(Math.floor(y), 0, img.height - 1);
    const i = (py * img.width + px) * 4;
    return rgbToHex(img.data[i] ?? 255, img.data[i + 1] ?? 255, img.data[i + 2] ?? 255);
  };

  const overlayTolerance = (canvas: HTMLCanvasElement, img: RgbaImage) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = img.width / Math.max(1, rect.width);
    const scaleY = img.height / Math.max(1, rect.height);
    return 8 * Math.max(scaleX, scaleY);
  };

  const applySampleBoxToPart = useCallback(
    (partKey: string, box: ImageCrop, snap: boolean, colsInBox: number, rowsInBox: number) => {
      if (!source) return;
      setLoupeHidden(false);
      setParts((prev) =>
        prev.map((p) => {
          if (p.key !== partKey) return p;
          const clampedBox = clampBoxToPart(box, p.crop);
          const croppedSub = cropRgba(source, p.crop);
          const cols = clamp(Math.round(colsInBox), 1, 200);
          const rows = clamp(Math.round(rowsInBox), 1, 200);
          const refined = refineGridFromSampleBox(
            croppedSub,
            {
              x: clampedBox.x - p.crop.x,
              y: clampedBox.y - p.crop.y,
              width: Math.max(2, clampedBox.width),
              height: Math.max(2, clampedBox.height),
            },
            { snap, cols, rows },
          );
          return {
            ...p,
            cols: refined.grid.cols,
            rows: refined.grid.rows,
            offsetX: refined.grid.offsetX,
            offsetY: refined.grid.offsetY,
            cellWidth: refined.grid.cellWidth,
            cellHeight: refined.grid.cellHeight,
            excludeGridLines: true,
            calibratedBox: clampedBox,
            boxCols: cols,
            boxRows: rows,
            boxWasSnapped: refined.snapped,
          };
        }),
      );
    },
    [source],
  );

  const beginDrag = (
    canvas: HTMLCanvasElement,
    part: EditablePart,
    hit: 'move' | CropHandle,
    p: { x: number; y: number },
  ) => {
    setSelectedKey(part.key);
    updateDragTargetKey(part.key);
    updateDragRect(part.crop);
    if (hit === 'move') {
      dragRef.current = { mode: 'move', partKey: part.key, startX: p.x, startY: p.y, original: part.crop };
    } else {
      dragRef.current = { mode: 'resize', partKey: part.key, startX: p.x, startY: p.y, handle: hit, original: part.crop };
    }
    canvas.style.cursor = cursorForCropHit(hit);
  };

  const onOverlayPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!source) return;
    if ((e.button === 1 || panMode || spaceDownRef.current) && sourceZoom > 1 && sourceViewportRef.current) {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      panDragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scrollLeft: sourceViewportRef.current.scrollLeft,
        scrollTop: sourceViewportRef.current.scrollTop,
      };
      e.currentTarget.style.cursor = 'grabbing';
      return;
    }
    e.preventDefault();
    const canvas = e.currentTarget;
    const p = pointFromEvent(e);
    if (eyedropperMode) {
      const hex = sampleHexAt(source, p.x, p.y);
      setBackgroundMode('custom');
      setBgColor(hex);
      setEyedropperMode(false);
      setEyedropperHover(null);
      return;
    }
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (boxMode && selectedPart && selectedPart.mode === 'grid') {
      setLoupeHidden(false);
      dragRef.current = { mode: 'box', partKey: selectedPart.key, startX: p.x, startY: p.y };
      updateDragTargetKey(selectedPart.key);
      updateDragRect({ x: p.x, y: p.y, width: 0, height: 0 });
      canvas.style.cursor = 'crosshair';
      return;
    }

    const tolerance = overlayTolerance(canvas, source);
    if (!e.shiftKey && !e.altKey && selectedPart && selectedPart.mode === 'grid' && selectedPart.calibratedBox) {
      const boxHit = cropHandleAt(selectedPart.calibratedBox, p.x, p.y, tolerance);
      if (boxHit) {
        setLoupeHidden(false);
        dragRef.current =
          boxHit === 'move'
            ? { mode: 'box-move', partKey: selectedPart.key, startX: p.x, startY: p.y, original: selectedPart.calibratedBox }
            : { mode: 'box-resize', partKey: selectedPart.key, startX: p.x, startY: p.y, handle: boxHit, original: selectedPart.calibratedBox };
        updateBoxDragRect(selectedPart.calibratedBox);
        canvas.style.cursor = cursorForCropHit(boxHit);
        return;
      }
    }

    // Shift/Option-drag always draws a new box, even over an existing part.
    if (!e.shiftKey && !e.altKey) {
      const selectedHit = selectedPart ? cropHandleAt(selectedPart.crop, p.x, p.y, tolerance) : null;
      if (selectedPart && selectedHit) {
        beginDrag(canvas, selectedPart, selectedHit, p);
        return;
      }
      for (let i = parts.length - 1; i >= 0; i--) {
        const part = parts[i]!;
        const hit = cropHandleAt(part.crop, p.x, p.y, tolerance);
        if (hit) {
          beginDrag(canvas, part, hit, p);
          return;
        }
      }
    }
    dragRef.current = { mode: 'draw', startX: p.x, startY: p.y };
    updateDragTargetKey(null);
    updateDragRect({ x: p.x, y: p.y, width: 0, height: 0 });
    canvas.style.cursor = 'crosshair';
  };

  const onOverlayPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!source) return;
    const pan = panDragRef.current;
    if (pan && pan.pointerId === e.pointerId && sourceViewportRef.current) {
      sourceViewportRef.current.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
      sourceViewportRef.current.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
      e.currentTarget.style.cursor = 'grabbing';
      return;
    }
    const p = pointFromEvent(e);
    if (eyedropperMode) {
      setEyedropperHover({ x: Math.floor(p.x), y: Math.floor(p.y), hex: sampleHexAt(source, p.x, p.y) });
      e.currentTarget.style.cursor = 'crosshair';
      return;
    }
    if (boxMode || selectedPart?.calibratedBox) setHoverPoint(p);

    const state = dragRef.current;
    if (!state) {
      if ((panMode || spaceDownRef.current) && sourceZoom > 1) {
        e.currentTarget.style.cursor = 'grab';
        return;
      }
      if (boxMode) {
        e.currentTarget.style.cursor = 'crosshair';
        return;
      }
      const tolerance = overlayTolerance(e.currentTarget, source);
      if (!e.shiftKey && !e.altKey && selectedPart?.calibratedBox) {
        const boxHit = cropHandleAt(selectedPart.calibratedBox, p.x, p.y, tolerance);
        if (boxHit) {
          e.currentTarget.style.cursor = cursorForCropHit(boxHit);
          return;
        }
      }
      let hit = selectedPart ? cropHandleAt(selectedPart.crop, p.x, p.y, tolerance) : null;
      if (!hit) {
        for (let i = parts.length - 1; i >= 0; i--) {
          const part = parts[i]!;
          const partHit = cropHandleAt(part.crop, p.x, p.y, tolerance);
          if (partHit) {
            hit = partHit;
            break;
          }
        }
      }
      e.currentTarget.style.cursor = e.shiftKey || e.altKey ? 'crosshair' : cursorForCropHit(hit);
      return;
    }
    const bounds = { width: source.width, height: source.height };
    if (state.mode === 'draw' || state.mode === 'box') {
      updateDragRect({
        x: Math.min(state.startX, p.x),
        y: Math.min(state.startY, p.y),
        width: Math.abs(p.x - state.startX),
        height: Math.abs(p.y - state.startY),
      });
      return;
    }
    if (state.mode === 'box-move' && selectedPart) {
      updateBoxDragRect(clampBoxToPart(moveCrop(state.original, p.x - state.startX, p.y - state.startY, bounds), selectedPart.crop));
      e.currentTarget.style.cursor = 'move';
      return;
    }
    if (state.mode === 'box-resize' && selectedPart) {
      updateBoxDragRect(clampBoxToPart(resizeCrop(state.original, state.handle, p.x, p.y, bounds, 4), selectedPart.crop));
      e.currentTarget.style.cursor = cursorForCropHit(state.handle);
      return;
    }
    if (state.mode === 'move') {
      updateDragRect(moveCrop(state.original, p.x - state.startX, p.y - state.startY, bounds));
      e.currentTarget.style.cursor = 'move';
      return;
    }
    if (state.mode === 'resize') {
      updateDragRect(resizeCrop(state.original, state.handle, p.x, p.y, bounds, 4));
      e.currentTarget.style.cursor = cursorForCropHit(state.handle);
    }
  };

  const onOverlayPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const pan = panDragRef.current;
    if (pan && pan.pointerId === e.pointerId) {
      panDragRef.current = null;
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      e.currentTarget.style.cursor = panMode || spaceDownRef.current ? 'grab' : 'crosshair';
      return;
    }
    const state = dragRef.current;
    const rect = dragRectRef.current;
    const boxRect = boxDragRectRef.current;
    const targetKey = dragTargetKeyRef.current;
    dragRef.current = null;
    updateDragRect(null);
    updateBoxDragRect(null);
    updateDragTargetKey(null);
    if (!source || !state) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }

    if (state.mode === 'box') {
      if (rect && rect.width >= 3 && rect.height >= 3) {
        const part = parts.find((p) => p.key === state.partKey);
        if (part) {
          applySampleBoxToPart(state.partKey, rect, snapMeasuredBox, part.boxCols, part.boxRows);
        }
      }
      setBoxMode(false);
      return;
    }
    if (state.mode === 'box-move' || state.mode === 'box-resize') {
      const part = parts.find((p) => p.key === state.partKey);
      if (part) {
        const nextBox = clampBoxToPart(boxRect ?? state.original, part.crop);
        applySampleBoxToPart(state.partKey, nextBox, snapMeasuredBox, part.boxCols, part.boxRows);
      }
      return;
    }
    if (state.mode === 'draw') {
      if (rect && rect.width >= 6 && rect.height >= 6) {
        const created = partFromDrawnBox(source, rect, parts.length);
        setParts((prev) => [...prev, created]);
        setSelectedKey(created.key);
      }
      return;
    }
    if (rect && targetKey) {
      updateCrop(targetKey, rect);
    }
  };

  const updatePart = (key: string, patch: Partial<EditablePart>) => {
    setParts((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  };

  const updatePartGridField = (
    key: string,
    field: 'cols' | 'rows' | 'cellWidth' | 'cellHeight' | 'offsetX' | 'offsetY',
    value: number,
  ) => {
    setParts((prev) =>
      prev.map((p) => {
        if (p.key !== key) return p;
        const next = { ...p, [field]: value };
        if (field === 'cols') {
          const cols = clamp(Math.round(value), 1, 200);
          next.cols = cols;
          const avail = p.crop.width - p.offsetX;
          if (avail > 0) next.cellWidth = avail / cols;
        } else if (field === 'rows') {
          const rows = clamp(Math.round(value), 1, 200);
          next.rows = rows;
          const avail = p.crop.height - p.offsetY;
          if (avail > 0) next.cellHeight = avail / rows;
        } else if (field === 'cellWidth') {
          next.cellWidth = clamp(value, 0.25, 1000);
        } else if (field === 'cellHeight') {
          next.cellHeight = clamp(value, 0.25, 1000);
        } else if (field === 'offsetX') {
          next.offsetX = clamp(value, -1000, 1000);
        } else if (field === 'offsetY') {
          next.offsetY = clamp(value, -1000, 1000);
        }
        return next;
      }),
    );
  };

  const updateCrop = (key: string, patch: Partial<ImageCrop>) => {
    if (!source) return;
    setParts((prev) =>
      prev.map((p) => {
        if (p.key !== key) return p;
        const nextCrop = normalizeCrop({ ...p.crop, ...patch }, source);
        const target = fitTargetDimensions(nextCrop.width, nextCrop.height, p.targetWidth);
        return {
          ...p,
          crop: nextCrop,
          offsetX: 0,
          offsetY: 0,
          cellWidth: nextCrop.width / Math.max(1, p.cols),
          cellHeight: nextCrop.height / Math.max(1, p.rows),
          targetHeight: p.lockAspect ? target.rows : p.targetHeight,
          calibratedBox: null,
          boxWasSnapped: false,
        };
      }),
    );
  };

  const removePart = (key: string) => {
    setParts((prev) => {
      const next = prev.filter((p) => p.key !== key);
      if (selectedKey === key) setSelectedKey(next[0]?.key ?? null);
      if (expandedPreviewKey === key) setExpandedPreviewKey(null);
      return next;
    });
  };

  const detectPartGrid = (key: string) => {
    if (!source) return;
    const target = parts.find((p) => p.key === key);
    if (!target) return;
    const detected = detectGridStateForCrop(source, target.crop);
    updatePart(key, {
      cols: detected.cols,
      rows: detected.rows,
      offsetX: detected.offsetX,
      offsetY: detected.offsetY,
      cellWidth: detected.cellWidth,
      cellHeight: detected.cellHeight,
      excludeGridLines: detected.excludeGridLines,
      graphGridMatch: detected.graphGridMatch,
      calibratedBox: null,
      boxWasSnapped: false,
    });
    setSelectedKey(key);
  };

  const trimPartToGraphGrid = (key: string) => {
    if (!source) return;
    const target = parts.find((p) => p.key === key);
    if (!target || !target.graphGridMatch) return;
    const m = target.graphGridMatch;
    const nextCrop = normalizeCrop(m.crop, source);
    updatePart(key, {
      crop: nextCrop,
      cols: clamp(m.grid.cols, 1, 200),
      rows: clamp(m.grid.rows, 1, 200),
      offsetX: m.grid.offsetX,
      offsetY: m.grid.offsetY,
      cellWidth: m.grid.cellWidth,
      cellHeight: m.grid.cellHeight,
      excludeGridLines: m.kind === 'lined-grid' ? true : target.excludeGridLines,
      calibratedBox: null,
      boxWasSnapped: false,
    });
  };

  const fitPartCellsToCrop = (key: string) => {
    const target = parts.find((p) => p.key === key);
    if (!target) return;
    updatePart(key, {
      offsetX: 0,
      offsetY: 0,
      cellWidth: target.crop.width / Math.max(1, target.cols),
      cellHeight: target.crop.height / Math.max(1, target.rows),
      calibratedBox: null,
      boxWasSnapped: false,
    });
  };

  const duplicatePart = (key: string) => {
    const idx = parts.findIndex((p) => p.key === key);
    if (idx < 0) return;
    const orig = parts[idx]!;
    const copy: EditablePart = {
      ...orig,
      key: nextPartKey(),
      label: orig.label.trim() ? `${orig.label.trim()} copy` : `Part ${parts.length + 1}`,
      crop: { ...orig.crop },
      calibratedBox: orig.calibratedBox ? { ...orig.calibratedBox } : null,
    };
    setParts((prev) => [...prev.slice(0, idx + 1), copy, ...prev.slice(idx + 1)]);
    setSelectedKey(copy.key);
  };

  const appendFullImagePart = () => {
    if (!source) return;
    const created = fallbackPart(source, parts.length);
    setParts((prev) => [...prev, created]);
    setSelectedKey(created.key);
  };

  const gaugeError = gaugeDraftError(gaugeDraft);
  const gauge = parseGaugeDraft(gaugeDraft);
  const validCount = analyzed.filter((a) => a.ok).length;
  const totalStitches = analyzed.reduce((sum, a) => sum + (a.ok ? a.analysis.stats.filledCells : 0), 0);
  const zeroStitches = parts.length > 0 && validCount === parts.length && totalStitches === 0;
  const canSubmit =
    Boolean(source) &&
    parts.length > 0 &&
    validCount === parts.length &&
    !zeroStitches &&
    !pending &&
    !loadingFile &&
    !detecting &&
    !gaugeError;

  const submit = async () => {
    if (!source) return;
    setPending(true);
    setSubmitError(null);
    try {
      const builtParts = parts.map((part, i) => {
        const res = analyzed[i];
        if (!res || !res.ok) {
          throw new Error(`${part.label || `Part ${i + 1}`}: ${res && !res.ok ? res.error : 'invalid grid'}`);
        }
        const label = part.label.trim() || `Part ${i + 1}`;
        const projectTitle = title.trim() || 'Untitled project';
        return {
          label,
          placement: {
            x: Math.round(part.crop.x),
            y: Math.round(part.crop.y),
            width: Math.round(part.crop.width),
            height: Math.round(part.crop.height),
          },
          chart: {
            title: `${projectTitle} — ${label}`,
            craft,
            palette: res.analysis.palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol })),
            cells: res.analysis.cells,
          },
        };
      });
      const project = await api.createProject({
        title: title.trim() || undefined,
        craft,
        sourceWidth: source.width,
        sourceHeight: source.height,
        gauge: parseGaugeDraft(gaugeDraft),
        parts: builtParts,
      });
      queryClient.invalidateQueries({ queryKey: ['projects'] });
      queryClient.invalidateQueries({ queryKey: ['charts'] });
      void navigate({ to: '/projects/$projectId', params: { projectId: project.id } }).catch(() => {});
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not create the project.');
      setPending(false);
    }
  };

  const shownError = fileError ?? submitError;

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative p-5 sm:p-6"
    >
      {source && draggingFile && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-teal bg-cream/85 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-teal/40 bg-white px-6 py-4 shadow-pop">
            <Upload className="h-6 w-6 text-teal" />
            <span className="text-sm font-semibold text-ink">Drop image to replace</span>
          </div>
        </div>
      )}

      {/* Project meta */}
      <div className="mb-4 grid gap-3.5 border-b border-line pb-4 md:grid-cols-[minmax(240px,360px)_minmax(0,1fr)] md:items-end">
        <div>
          <label htmlFor="project-import-title" className="label">
            Project title <span className="font-normal tracking-normal normal-case text-ink-soft/75">optional</span>
          </label>
          <input
            id="project-import-title"
            className="input"
            placeholder="e.g. Fair Isle beanie + cuff"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={90}
          />
        </div>
        <div>
          <div className="label">Craft</div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 xl:grid-cols-6">
            {crafts.map((def) => {
              const selected = craft === def.id;
              const meta = CRAFT_META[def.id];
              return (
                <button
                  key={def.id}
                  type="button"
                  onClick={() => setCraft(def.id)}
                  aria-pressed={selected}
                  className={cn(
                    'flex min-w-0 items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-[12px] font-semibold transition cursor-pointer',
                    selected ? 'border-ink bg-white shadow-soft' : 'border-line bg-cream/70 hover:border-line-strong hover:bg-white',
                  )}
                >
                  <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', meta.dotClass)} />
                  <span className="truncate">{def.name}</span>
                  {selected && <Check className="ml-auto h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.6} />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml,image/avif,.svg"
        className="hidden"
        onChange={handleFileInput}
      />

      {!source ? (
        <div
          className={cn(
            'flex min-h-[340px] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors duration-150',
            draggingFile ? 'border-teal bg-teal-soft/55' : 'border-line-strong bg-paper/45 hover:border-teal/55 hover:bg-white/75',
          )}
        >
          {loadingFile ? (
            <>
              <Loader2 className="h-8 w-8 animate-spin text-teal" />
              <p className="mt-3 text-sm font-semibold text-ink">Reading image…</p>
            </>
          ) : (
            <>
              {/* Inline schematic illustrating multi-panel split into separate charts */}
              <div className="mb-5 flex items-center gap-4" aria-hidden="true">
                <div className="flex h-16 w-20 items-center justify-center rounded-xl border border-line-strong bg-white shadow-soft">
                  <svg viewBox="0 0 64 48" className="h-11 w-14">
                    <rect x="6" y="4" width="52" height="23" rx="3" fill="#dcefe9" stroke="#22736c" strokeWidth="1.8" strokeDasharray="3 2" />
                    <rect x="6" y="31" width="52" height="13" rx="3" fill="#fbe6dc" stroke="#e0603c" strokeWidth="1.8" strokeDasharray="3 2" />
                  </svg>
                </div>
                <ArrowRight className="h-4 w-4 text-ink-soft/60" />
                <div className="flex h-16 w-24 flex-col justify-center gap-1.5 rounded-xl border border-ink/25 bg-white px-2.5 shadow-soft">
                  <div className="flex items-center justify-between rounded bg-teal-soft px-1.5 py-1 text-[8px] font-bold text-teal-dark">
                    <span>Body</span>
                    <span className="font-mono">50×40</span>
                  </div>
                  <div className="flex items-center justify-between rounded bg-coral-soft px-1.5 py-0.5 text-[8px] font-bold text-coral-dark">
                    <span>Cuff</span>
                    <span className="font-mono">80×16</span>
                  </div>
                </div>
              </div>

              <h3 className="font-display text-xl font-semibold text-ink sm:text-2xl">
                Drop a multi-part mockup or pattern sheet
              </h3>
              <p className="mt-1.5 max-w-lg text-[13px] leading-relaxed text-ink-soft">
                For stacked regions with different stitch counts or gauges — like a 50-column beanie body above an 80-column cuff. Paste from clipboard with{' '}
                <kbd className="rounded border border-line-strong bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                  ⌘/Ctrl+V
                </kbd>
                .
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-primary px-5 py-2.5 text-[13.5px]">
                  <Layers className="h-4 w-4" />
                  Choose multi-part image or SVG
                </button>
                {onSwitchToSingleImage && (
                  <button
                    type="button"
                    onClick={onSwitchToSingleImage}
                    className="btn btn-outline px-4 py-2.5 text-[13px]"
                  >
                    <ImageIcon className="h-4 w-4" />
                    Import single chart instead
                  </button>
                )}
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-line/80 pt-4 text-[11.5px] text-ink-soft">
                <span>01. Upload or paste</span>
                <span aria-hidden="true">→</span>
                <span>02. Review boxes &amp; panel grids</span>
                <span aria-hidden="true">→</span>
                <span>03. Create 1 composite project</span>
              </div>
              <p className="mt-2 text-[11px] text-ink-soft/75">PNG, JPG, WebP, GIF, SVG · processed locally · max 30 MB · you confirm every detected panel</p>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_436px] 2xl:grid-cols-[minmax(0,1fr)_460px]">
          {/* Left: source overlay + cleanup + shared settings + palette */}
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-[12px] text-ink-soft">
                <ImageIcon className="h-3.5 w-3.5 shrink-0 text-coral" />
                <span className="max-w-[200px] truncate font-semibold text-ink">{fileName}</span>
                <span aria-hidden="true" className="text-ink-soft/40">·</span>
                <span className="tabular-nums">
                  {source.width}×{source.height}px
                </span>
                <span aria-hidden="true" className="text-ink-soft/40">·</span>
                <span className="tabular-nums">
                  {parts.length} part{parts.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="inline-flex items-center gap-1 rounded-xl border border-line bg-white/85 p-1 shadow-[0_1px_2px_rgba(29,43,47,0.04)]">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-semibold text-ink transition hover:bg-paper/80 cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-ink-soft" />
                  Replace
                </button>
                <button
                  type="button"
                  onClick={clearSource}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-semibold text-ink-soft transition hover:bg-coral-soft hover:text-coral-dark cursor-pointer whitespace-nowrap"
                  title="Clear current image and return to upload"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>
            </div>

            {/* Cohesive canvas tool dock */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-paper/75 p-1.5">
                <button
                  type="button"
                  onClick={() => runAutoDetect(source)}
                  disabled={detecting}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-ink px-2.5 text-[11.5px] font-semibold text-cream shadow-[0_1px_2px_rgba(10,21,23,0.2)] transition hover:bg-forest disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {detecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />}
                  Re-detect parts
                </button>
                <button
                  type="button"
                  disabled={!selectedPart || selectedPart.mode !== 'grid'}
                  onClick={() => {
                    const next = !boxMode;
                    setBoxMode(next);
                    if (next) {
                      setEyedropperMode(false);
                      setEyedropperHover(null);
                      setPanMode(false);
                      setLoupeHidden(false);
                    }
                  }}
                  aria-pressed={boxMode}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed',
                    boxMode
                      ? 'border-amber-500 bg-amber-500 text-white shadow-[0_1px_2px_rgba(217,119,6,0.3)]'
                      : 'border-transparent bg-white/80 text-ink hover:border-line hover:bg-white',
                  )}
                  title="Drag a box over a known block of cells in the selected part to calibrate grid pitch"
                >
                  <Ruler className="h-3.5 w-3.5" />
                  {boxMode ? 'Drawing area…' : 'Measure area'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = !eyedropperMode;
                    setEyedropperMode(next);
                    setEyedropperHover(null);
                    if (next) {
                      setBoxMode(false);
                      setPanMode(false);
                    }
                  }}
                  aria-pressed={eyedropperMode}
                  className={cn(
                    'inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap',
                    eyedropperMode
                      ? 'border-teal bg-teal text-white shadow-[0_1px_2px_rgba(34,115,108,0.28)]'
                      : 'border-transparent bg-white/80 text-ink hover:border-line hover:bg-white',
                  )}
                  title="Click any pixel in the mockup to remove that color as background"
                >
                  <Pipette className="h-3.5 w-3.5" />
                  {eyedropperMode ? 'Cancel pick' : 'Pick bg color'}
                </button>
                <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-line-strong/70 sm:inline-block" />
                <button
                  type="button"
                  disabled={!selectedPart || selectedPart.mode !== 'grid'}
                  onClick={() => {
                    if (selectedPart) fitPartCellsToCrop(selectedPart.key);
                  }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-transparent bg-white/80 px-2.5 text-[11.5px] font-semibold text-ink transition hover:border-line hover:bg-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                  title="Stretch the selected part's columns & rows evenly across its crop"
                >
                  <Grid3x3 className="h-3.5 w-3.5 text-ink-soft" />
                  Fit cells
                </button>
                <button
                  type="button"
                  onClick={appendFullImagePart}
                  className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-transparent bg-white/80 px-2.5 text-[11.5px] font-semibold text-ink transition hover:border-line hover:bg-white cursor-pointer whitespace-nowrap"
                  title="Append a new full-image part without replacing existing parts"
                >
                  <Plus className="h-3.5 w-3.5 text-teal" />
                  Add part
                </button>

                <div className="ml-auto flex items-center gap-1.5">
                  {sourceZoom > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !panMode;
                        setPanMode(next);
                        if (next) {
                          setBoxMode(false);
                          setEyedropperMode(false);
                          setEyedropperHover(null);
                        }
                      }}
                      aria-pressed={panMode}
                      className={cn(
                        'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition cursor-pointer whitespace-nowrap',
                        panMode
                          ? 'border-teal bg-teal text-white shadow-[0_1px_2px_rgba(34,115,108,0.28)]'
                          : 'border-line bg-white/85 text-ink-soft hover:text-ink hover:bg-white',
                      )}
                      title="Pan zoomed mockup (or hold Space / middle-drag)"
                    >
                      <Hand className="h-3.5 w-3.5" />
                      Pan
                    </button>
                  )}
                  <div className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-line bg-white/85 px-1">
                    <button
                      type="button"
                      onClick={() =>
                        setSourceZoom((z) => {
                          const next = Math.max(1, Math.round((z === 1.5 ? 1 : z > 2 ? z - 1 : z - 0.5) * 10) / 10);
                          if (next <= 1) setPanMode(false);
                          return next;
                        })
                      }
                      disabled={sourceZoom <= 1}
                      className="flex h-5 w-5 items-center justify-center rounded text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      aria-label="Zoom out mockup"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSourceZoom(1);
                        setPanMode(false);
                      }}
                      className="min-w-[38px] rounded px-1 text-[10.5px] font-semibold text-ink tabular-nums hover:bg-paper cursor-pointer"
                      title="Reset zoom to fit"
                    >
                      {sourceZoom === 1 ? 'Fit' : `${Math.round(sourceZoom * 100)}%`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSourceZoom((z) => Math.min(6, Math.round((z < 2 ? z + 0.5 : z + 1) * 10) / 10))}
                      disabled={sourceZoom >= 6}
                      className="flex h-5 w-5 items-center justify-center rounded text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      aria-label="Zoom in mockup"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div
                className={cn(
                  'flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11px]',
                  eyedropperMode || panMode
                    ? 'border border-teal/30 bg-teal-soft/45 text-teal-dark'
                    : boxMode
                      ? 'border border-amber-400/50 bg-amber-50/90 text-amber-950'
                      : 'bg-paper/45 text-ink-soft',
                )}
              >
                <span className="flex items-center gap-1.5">
                  <Wand2 className={cn('h-3.5 w-3.5 shrink-0', boxMode ? 'text-amber-600' : 'text-teal')} />
                  {eyedropperMode
                    ? 'Click any pixel on the mockup to set it as empty background · Esc cancels'
                    : boxMode && selectedPart
                      ? `Drag a box inside “${selectedPart.label || 'selected part'}” over ${selectedPart.boxCols}×${selectedPart.boxRows} cells · Esc cancels`
                      : panMode
                        ? 'Drag anywhere on the mockup to scroll · Esc exits pan mode'
                        : 'Drag a box to move · handles resize · drag empty area (or Shift-drag) to draw a new part · ⌘/Ctrl+wheel zooms'}
                </span>
                {(eyedropperMode || panMode || boxMode) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEyedropperMode(false);
                      setEyedropperHover(null);
                      setPanMode(false);
                      setBoxMode(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-teal/35 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-teal-dark transition hover:bg-teal-soft/40 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    Done
                  </button>
                )}
              </div>
            </div>

            <div ref={sourceStageRef} className="relative flex h-[min(64vh,680px)] min-h-[340px] flex-col overflow-hidden rounded-2xl border border-line bg-[#1a2426] p-1.5 shadow-soft">
              {eyedropperMode && (
                <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-full border border-white/15 bg-[#141d1f]/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg">
                  <span
                    className="h-3.5 w-3.5 rounded-full ring-1 ring-white/40"
                    style={{ background: eyedropperHover?.hex ?? bgColor }}
                  />
                  <span className="font-mono">
                    {eyedropperHover ? `${eyedropperHover.hex} @ (${eyedropperHover.x}, ${eyedropperHover.y})` : 'Click pixel · Esc cancels'}
                  </span>
                </div>
              )}
              <div
                ref={sourceViewportRef}
                className={cn('thin-scroll flex-1 rounded-xl', sourceZoom === 1 ? 'flex items-center justify-center overflow-hidden' : 'overflow-auto')}
              >
                <canvas
                  ref={overlayCanvasRef}
                  onPointerDown={onOverlayPointerDown}
                  onPointerMove={onOverlayPointerMove}
                  onPointerUp={onOverlayPointerUp}
                  onPointerCancel={onOverlayPointerUp}
                  onPointerLeave={(e) => {
                    setHoverPoint(null);
                    setEyedropperHover(null);
                    if (!dragRef.current && !panDragRef.current) e.currentTarget.style.cursor = 'crosshair';
                  }}
                  style={{
                    width:
                      sourceZoom === 1 && sourceFitWidth
                        ? `${sourceFitWidth}px`
                        : sourceFitWidth
                          ? `${sourceFitWidth * sourceZoom}px`
                          : `${sourceZoom * 100}%`,
                    imageRendering: sourceZoom >= 2 ? 'pixelated' : 'auto',
                  }}
                  className="mx-auto block h-auto max-w-none cursor-crosshair touch-none rounded-xl select-none"
                  aria-label="Mockup with proposed part boxes — drag a box to move it, drag its handles to resize, or drag empty image to add a new part"
                />
              </div>
            </div>

            {selectedPart && selectedPart.mode === 'grid' && (boxMode || selectedPart.calibratedBox) && (
              <div className="flex flex-wrap items-end gap-3 rounded-xl border border-amber-400/55 bg-amber-50/85 px-3 py-2.5">
                <div className="min-w-[170px] flex-1">
                  <div className="text-[11px] font-semibold text-amber-950">
                    {boxMode ? `Measure grid area — ${selectedPart.label || 'Selected part'}` : `Reference box — ${selectedPart.label || 'Selected part'}`}
                  </div>
                  <div className="mt-0.5 text-[10.5px] text-amber-900/85">
                    {boxMode
                      ? 'Drag across a clean block of stitches in the selected part, then set how many columns & rows it spans.'
                      : `${Math.round(selectedPart.calibratedBox!.width)}×${Math.round(selectedPart.calibratedBox!.height)} px · ${round2(selectedPart.cellWidth)}×${round2(selectedPart.cellHeight)} px/cell · grid ${selectedPart.cols}×${selectedPart.rows}`}
                  </div>
                </div>
                {loupeHidden && (
                  <button
                    type="button"
                    onClick={() => setLoupeHidden(false)}
                    className="h-[34px] shrink-0 rounded-lg border border-amber-400/70 bg-white px-2.5 text-[11px] font-semibold whitespace-nowrap text-amber-900 transition hover:bg-amber-100 cursor-pointer"
                  >
                    Show zoom
                  </button>
                )}
                <div className="w-24 shrink-0">
                  <NumIn
                    label="Cols in box"
                    value={selectedPart.boxCols}
                    min={1}
                    max={200}
                    integer
                    onChange={(v) => {
                      const cols = clamp(Math.round(v), 1, 200);
                      updatePart(selectedPart.key, { boxCols: cols });
                      if (selectedPart.calibratedBox && !boxMode) {
                        applySampleBoxToPart(selectedPart.key, selectedPart.calibratedBox, snapMeasuredBox, cols, selectedPart.boxRows);
                      }
                    }}
                  />
                </div>
                <div className="w-24 shrink-0">
                  <NumIn
                    label="Rows in box"
                    value={selectedPart.boxRows}
                    min={1}
                    max={200}
                    integer
                    onChange={(v) => {
                      const rows = clamp(Math.round(v), 1, 200);
                      updatePart(selectedPart.key, { boxRows: rows });
                      if (selectedPart.calibratedBox && !boxMode) {
                        applySampleBoxToPart(selectedPart.key, selectedPart.calibratedBox, snapMeasuredBox, selectedPart.boxCols, rows);
                      }
                    }}
                  />
                </div>
                <label className="inline-flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap text-amber-900 select-none">
                  <input
                    type="checkbox"
                    checked={snapMeasuredBox}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setSnapMeasuredBox(next);
                      if (selectedPart.calibratedBox && !boxMode) {
                        applySampleBoxToPart(selectedPart.key, selectedPart.calibratedBox, next, selectedPart.boxCols, selectedPart.boxRows);
                      }
                    }}
                    className="h-3.5 w-3.5 accent-amber-600"
                  />
                  Snap edges
                </label>
                {selectedPart.calibratedBox && !boxMode && (
                  <button
                    type="button"
                    onClick={() => updatePart(selectedPart.key, { calibratedBox: null, boxWasSnapped: false })}
                    className="h-[34px] shrink-0 rounded-lg border border-amber-400/60 bg-white px-2.5 text-[10.5px] font-semibold whitespace-nowrap text-amber-900 transition hover:bg-amber-100 cursor-pointer"
                  >
                    Clear box
                  </button>
                )}
              </div>
            )}

            {/* Selected graph-grid status & shared cleanup options */}
            {(() => {
              const selectedIdx = selectedPart ? parts.findIndex((p) => p.key === selectedPart.key) : -1;
              const selectedRes = selectedIdx >= 0 ? analyzed[selectedIdx] : undefined;
              const selectedAnalyzed = selectedRes && selectedRes.ok ? selectedRes : null;
              const graphMatch = selectedPart?.graphGridMatch;
              const marginsAlreadyTrimmed = Boolean(
                selectedPart &&
                  graphMatch &&
                  selectedPart.crop.x === graphMatch.crop.x &&
                  selectedPart.crop.y === graphMatch.crop.y &&
                  selectedPart.crop.width === graphMatch.crop.width &&
                  selectedPart.crop.height === graphMatch.crop.height,
              );
              const totalCleaned = analyzed.reduce((s, r) => s + (r.ok ? r.cleanedCells : 0), 0);
              const totalShifted = analyzed.reduce((s, r) => s + (r.ok ? r.shiftedBandCount : 0), 0);

              return (
                <div className="space-y-2 rounded-2xl border border-teal/25 bg-teal-soft/35 p-3 text-[11.5px] text-ink">
                  {selectedPart && selectedPart.mode === 'grid' && graphMatch && graphMatch.isGraphGrid && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal/15 pb-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <Grid3x3 className="h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.3} />
                        <span className="truncate">
                          <strong className="font-semibold">Graph grid matched</strong> ({selectedPart.label || `Part ${selectedIdx + 1}`}) ·{' '}
                          {graphMatch.grid.cols}×{graphMatch.grid.rows}{' '}
                          <span className="text-ink-soft">
                            ({graphMatch.kind === 'lined-grid' ? 'grid lines' : 'crisp squares'}
                            {graphMatch.stats.hasSymbols ? ' · symbols ignored' : ''})
                          </span>
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {!marginsAlreadyTrimmed && graphMatch.hasMargins && (
                          <button
                            type="button"
                            onClick={() => trimPartToGraphGrid(selectedPart.key)}
                            className="rounded-lg border border-teal/35 bg-white px-2 py-1 text-[11px] font-semibold text-teal transition hover:bg-teal-soft/30 cursor-pointer"
                          >
                            Trim margins
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {selectedPart && selectedPart.mode === 'grid' && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/80 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                        <input
                          type="checkbox"
                          checked={selectedPart.excludeGridLines}
                          onChange={(e) => updatePart(selectedPart.key, { excludeGridLines: e.target.checked })}
                          className="h-3 w-3 accent-[#0f766e]"
                        />
                        Ignore grid lines
                      </label>
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/80 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                      <input
                        type="checkbox"
                        checked={bandAware}
                        onChange={(e) => setBandAware(e.target.checked)}
                        className="h-3 w-3 accent-[#0f766e]"
                      />
                      Align shifted bands
                      {totalShifted > 0 && <span className="rounded bg-teal/15 px-1 text-[10px] text-teal tabular-nums">{totalShifted}</span>}
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/80 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                      <input
                        type="checkbox"
                        checked={cleanSpecks}
                        onChange={(e) => setCleanSpecks(e.target.checked)}
                        className="h-3 w-3 accent-[#0f766e]"
                      />
                      Clean stray specks
                      {totalCleaned > 0 && <span className="rounded bg-teal/15 px-1 text-[10px] text-teal tabular-nums">{totalCleaned}</span>}
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/80 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                      <input
                        type="checkbox"
                        checked={showConfidence}
                        onChange={(e) => setShowConfidence(e.target.checked)}
                        className="h-3 w-3 accent-rose-600"
                      />
                      Highlight noisy cells
                      {selectedConfidence && selectedConfidence.lowCount > 0 && (
                        <span className="rounded bg-rose-500/15 px-1 text-[10px] text-rose-700 tabular-nums">{selectedConfidence.lowCount}</span>
                      )}
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/80 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                      <input
                        type="checkbox"
                        checked={snapToTile}
                        onChange={(e) => setSnapToTile(e.target.checked)}
                        className="h-3 w-3 accent-[#0f766e]"
                      />
                      <Repeat2 className="h-3 w-3 text-teal" />
                      Loop repeating pattern
                      {selectedAnalyzed?.tileInfo && (
                        <span className="rounded bg-teal/15 px-1 font-mono text-[10px] text-teal tabular-nums">
                          {selectedAnalyzed.tileInfo.periodX}×{selectedAnalyzed.tileInfo.periodY}
                        </span>
                      )}
                    </label>
                  </div>
                </div>
              );
            })()}

            <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
              <div className="space-y-3 rounded-2xl border border-line bg-paper/50 p-3.5">
                <div className="label mb-0 flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-coral" />
                  Shared sampling &amp; colors (all parts)
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  <NumIn label="Max colors" value={maxColors} min={1} max={64} integer onChange={(v) => setMaxColors(clamp(Math.round(v), 1, 64))} />
                  <label className="block">
                    <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Sampling</span>
                    <select
                      value={sample}
                      onChange={(e) => setSample(e.target.value as 'majority' | 'center')}
                      className="input px-2 py-1 text-[12px] font-semibold"
                    >
                      <option value="majority">Majority area</option>
                      <option value="center">Nearest center</option>
                    </select>
                  </label>
                  <label className="block col-span-2 sm:col-span-1">
                    <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Background → empty</span>
                    <select
                      value={backgroundMode}
                      onChange={(e) => setBackgroundMode(e.target.value as 'auto' | 'keep' | 'custom')}
                      className="input px-2 py-1 text-[12px] font-semibold"
                    >
                      <option value="auto">Auto → empty</option>
                      <option value="keep">Keep background</option>
                      <option value="custom">Custom color…</option>
                    </select>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white/60 px-3 py-2">
                  <label htmlFor="project-import-clarity" className="shrink-0 text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">
                    Image clarity
                  </label>
                  <input
                    id="project-import-clarity"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={clarity}
                    onChange={(e) => setClarity(Number(e.target.value))}
                    className="h-4 min-w-[100px] flex-1 accent-[#0f766e]"
                  />
                  <span className="w-10 shrink-0 rounded-full bg-paper px-1.5 py-0.5 text-center font-mono text-[10.5px] font-semibold text-ink tabular-nums">
                    {clarity}%
                  </span>
                </div>

                {backgroundMode !== 'keep' && (
                  <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white/60 px-3 py-2">
                    {backgroundMode === 'custom' ? (
                      <div className="flex items-center gap-2">
                        <label className="flex items-center gap-2 text-[11.5px] font-semibold text-ink">
                          <input
                            type="color"
                            value={/^#[0-9a-f]{6}$/i.test(bgColor) ? bgColor : '#ffffff'}
                            onChange={(e) => setBgColor(e.target.value)}
                            className="h-7 w-9 cursor-pointer rounded-md border border-line-strong bg-transparent p-0.5"
                            aria-label="Background color to remove"
                          />
                          <span className="font-mono font-medium">{bgColor}</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const next = !eyedropperMode;
                            setEyedropperMode(next);
                            setEyedropperHover(null);
                            if (next) {
                              setPanMode(false);
                              setBoxMode(false);
                            }
                          }}
                          aria-pressed={eyedropperMode}
                          className={cn(
                            'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-semibold whitespace-nowrap transition cursor-pointer',
                            eyedropperMode ? 'border-teal bg-teal text-white' : 'border-line bg-white text-ink-soft hover:border-teal/50 hover:text-teal-dark',
                          )}
                          title="Pick background color directly from the mockup"
                        >
                          <Pipette className="h-3 w-3" />
                          {eyedropperMode ? 'Picking…' : 'Eyedropper'}
                        </button>
                      </div>
                    ) : (
                      <span className="flex items-center gap-2 text-[11.5px] font-semibold text-ink">
                        {backgroundSwatch ? (
                          <span className="h-5 w-5 rounded-md ring-1 ring-black/15" style={{ background: backgroundSwatch }} />
                        ) : (
                          <span className="h-5 w-5 rounded-md bg-[repeating-conic-gradient(#ddd_0%_25%,#fff_0%_50%)] bg-[length:8px_8px] ring-1 ring-black/15" />
                        )}
                        {backgroundSwatch ? (
                          <>
                            Removed <span className="font-mono font-medium">{backgroundSwatch}</span>
                          </>
                        ) : (
                          'Transparent pixels only'
                        )}
                      </span>
                    )}
                    <label className="ml-auto flex min-w-[140px] flex-1 items-center gap-2 text-[11px] font-medium text-ink-soft">
                      Tolerance
                      <input
                        type="range"
                        min={0}
                        max={140}
                        step={1}
                        value={bgTolerance}
                        onChange={(e) => setBgTolerance(Number(e.target.value))}
                        className="h-4 flex-1 accent-[#0f766e]"
                      />
                      <span className="w-7 text-right font-mono text-ink tabular-nums">{bgTolerance}</span>
                    </label>
                  </div>
                )}
              </div>

              <GaugeForm
                draft={gaugeDraft}
                onChange={setGaugeDraft}
                previews={parts.map((part, i) => {
                  const res = analyzed[i];
                  const dims = res && res.ok ? { cols: res.analysis.width, rows: res.analysis.height } : { cols: part.cols, rows: part.rows };
                  return {
                    label: part.label.trim() || `Part ${i + 1}`,
                    cols: dims.cols,
                    rows: dims.rows,
                  };
                })}
                description="Optional: count one yarn swatch (e.g. 10 × 10 cm = 21 stitches × 30 rows) and apply it to every part to see finished widths and lengths in cm."
              />
            </div>

            {/* Interactive project-wide palette editor */}
            {(projectPalette.length > 0 || paletteEditsActive) && (
              <div className="space-y-2 rounded-2xl border border-line bg-paper/50 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="label mb-0">Project palette preview</div>
                    {paletteEditsActive && (
                      <button
                        type="button"
                        onClick={resetPaletteEdits}
                        className="rounded-md border border-line bg-white px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft transition hover:border-coral/50 hover:text-coral-dark cursor-pointer"
                        title="Restore all merged and deleted colors across every part"
                      >
                        Reset colors
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-ink-soft tabular-nums">
                    {projectPalette.filter((c) => c.count > 0).length} of {projectPalette.length} used
                  </span>
                </div>
                <p className="text-[10.5px] leading-snug text-ink-soft">
                  Merge duplicate shades or delete a stray color across all parts at once — every part preview updates live.
                </p>
                <div className="thin-scroll grid max-h-[280px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {projectPalette.map((color, idx) => {
                    const hexKey = color.hex.toLowerCase();
                    const otherColors = projectPalette.filter((c) => c.hex.toLowerCase() !== hexKey);
                    const mergeTo = mergeTargets[hexKey] ?? '';
                    const fg = contrastTextForHex(color.hex);
                    return (
                      <div
                        key={`${hexKey}-${idx}`}
                        className={cn(
                          'flex flex-col gap-1.5 rounded-xl border border-line bg-white/85 px-2.5 py-2 transition-[border-color,background-color] hover:border-line-strong hover:bg-white',
                          color.count === 0 && 'opacity-60',
                        )}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold ring-1 ring-black/10"
                            style={{ background: color.hex, color: fg }}
                          >
                            {color.symbol}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] font-semibold text-ink">{color.name}</span>
                            <span className="block font-mono text-[10px] text-ink-soft">{color.hex}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10.5px] font-semibold text-ink-soft tabular-nums">
                            {color.count.toLocaleString()}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <select
                            value={mergeTo}
                            onChange={(e) => setMergeTargets((prev) => ({ ...prev, [hexKey]: e.target.value }))}
                            disabled={otherColors.length === 0}
                            className="h-7 min-w-0 flex-1 rounded-lg border border-line bg-white px-1.5 text-[10px] font-semibold text-ink-soft outline-none focus:border-teal disabled:opacity-40"
                            aria-label={`Merge ${color.name} into another color`}
                          >
                            <option value="">Merge into…</option>
                            {otherColors.map((target) => (
                              <option key={target.hex} value={target.hex.toLowerCase()}>
                                {target.name} ({target.hex})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            disabled={!mergeTo}
                            onClick={() => mergePaletteColor(hexKey, mergeTo)}
                            className="h-7 rounded-lg border border-line bg-white px-2 text-[10.5px] font-semibold text-ink-soft transition hover:border-teal/50 hover:text-teal-dark disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                          >
                            Merge
                          </button>
                          <button
                            type="button"
                            onClick={() => deletePaletteColor(hexKey)}
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-soft transition hover:border-coral/50 hover:bg-coral-soft hover:text-coral-dark cursor-pointer"
                            title="Remove this color from all parts"
                            aria-label={`Delete ${color.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {projectPalette.length === 0 && (
                  <p className="rounded-xl border border-butter bg-butter-soft/60 px-3 py-2 text-[11px] text-ink">
                    All colors were removed. Reset colors to restore the palette.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right: editable part list + sticky submit */}
          <div className="flex min-w-0 flex-col border-t border-line pt-5 lg:sticky lg:top-[76px] lg:self-start lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <div className="label mb-0">Parts to create</div>
              <div className="flex items-center gap-2 text-[11.5px] font-semibold text-ink-soft tabular-nums">
                <span>
                  {parts.length} part{parts.length === 1 ? '' : 's'}
                </span>
                <span aria-hidden="true" className="text-ink-soft/40">·</span>
                <span>{totalStitches.toLocaleString()} stitches</span>
              </div>
            </div>

            <div className="thin-scroll space-y-3 pb-2 lg:max-h-[calc(100vh-235px)] lg:min-h-[340px] lg:overflow-y-auto lg:pr-1">
              {parts.length === 0 && (
                <div className="rounded-2xl border border-dashed border-line-strong bg-paper/50 p-5 text-center text-[12px] text-ink-soft">
                  No parts yet. Drag a box over the mockup or click “Add part”.
                </div>
              )}
              {parts.map((part, i) => {
                const res = analyzed[i];
                const color = PART_COLORS[i % PART_COLORS.length]!;
                const selected = part.key === selectedKey;
                const expanded = expandedPreviewKey === part.key;
                const fineOpen = Boolean(fineGridOpenKeys[part.key]);
                const analysis = res && res.ok ? res.analysis : null;
                const partFinishedSize = gauge && analysis ? finishedSizeForGrid(analysis.width, analysis.height, gauge) : gauge ? finishedSizeForGrid(part.cols, part.rows, gauge) : null;
                return (
                  <div
                    key={part.key}
                    onClick={() => setSelectedKey(part.key)}
                    className={cn(
                      'rounded-2xl border p-3 transition-[box-shadow,border-color,background-color] duration-200 cursor-pointer',
                      selected
                        ? 'border-ink bg-white shadow-[0_8px_20px_-10px_rgba(29,43,47,0.28)]'
                        : 'border-line bg-cream/65 hover:border-line-strong hover:bg-white/90 hover:shadow-[0_6px_14px_-10px_rgba(29,43,47,0.18)]',
                    )}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white" style={{ background: color }} aria-hidden="true" />
                      <input
                        value={part.label}
                        onChange={(e) => updatePart(part.key, { label: e.target.value })}
                        maxLength={60}
                        placeholder={`Part ${i + 1}`}
                        aria-label={`Label for part ${i + 1}`}
                        className="input min-w-0 flex-1 px-2.5 py-1 text-[13px] font-semibold"
                        onFocus={() => setSelectedKey(part.key)}
                      />
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFineGridOpenKeys((prev) => ({ ...prev, [part.key]: !prev[part.key] }));
                            setSelectedKey(part.key);
                          }}
                          aria-pressed={fineOpen}
                          title="Fine grid offset, cell pitch & photo mode"
                          aria-label={`Toggle fine options for ${part.label || `Part ${i + 1}`}`}
                          className={cn(
                            'flex h-7 w-7 items-center justify-center rounded-lg border transition cursor-pointer',
                            fineOpen
                              ? 'border-teal bg-teal text-white'
                              : 'border-line bg-cream/70 text-ink-soft hover:border-teal/50 hover:bg-white hover:text-teal-dark',
                          )}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            detectPartGrid(part.key);
                          }}
                          title="Auto-detect grid columns and rows for this part"
                          aria-label={`Auto-detect grid for ${part.label || `Part ${i + 1}`}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-cream/70 text-ink-soft transition hover:border-teal/50 hover:bg-white hover:text-teal-dark cursor-pointer"
                        >
                          <ScanSearch className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            duplicatePart(part.key);
                          }}
                          title="Duplicate part"
                          aria-label={`Duplicate ${part.label || `Part ${i + 1}`}`}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-cream/70 text-ink-soft transition hover:border-line-strong hover:bg-white hover:text-ink cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${part.label || `Part ${i + 1}`}`}
                          title="Remove part"
                          onClick={(e) => {
                            e.stopPropagation();
                            removePart(part.key);
                          }}
                          disabled={parts.length <= 1}
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-cream/70 text-ink-soft transition hover:border-coral/40 hover:bg-coral-soft hover:text-coral-dark disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className={cn('mt-3 flex gap-3', expanded && 'flex-col')}>
                      <div className={cn('relative shrink-0', expanded && 'w-full')}>
                        <PartMiniPreview analysis={analysis} expanded={expanded} />
                        {analysis && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedPreviewKey((prev) => (prev === part.key ? null : part.key));
                            }}
                            title={expanded ? 'Collapse preview' : 'Expand preview with grid numbers & hover inspector'}
                            aria-label={expanded ? 'Collapse preview' : 'Expand preview'}
                            className={cn(
                              'flex h-6 w-6 items-center justify-center rounded-md border border-line bg-white/95 text-ink-soft shadow-sm transition hover:text-ink cursor-pointer',
                              expanded ? 'mt-1.5 ml-auto' : 'absolute right-1.5 bottom-1.5',
                            )}
                          >
                            {expanded ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                          </button>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        {analysis ? (
                          <>
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-ink-soft">
                              <span className="font-semibold text-ink tabular-nums">
                                {analysis.width}×{analysis.height}
                              </span>
                              <span>cells</span>
                              <span className="text-ink-soft/40">·</span>
                              <span className="tabular-nums">{analysis.stats.filledCells.toLocaleString()} stitches</span>
                              <span className="text-ink-soft/40">·</span>
                              <span className="tabular-nums">{analysis.stats.colorsUsed} colors</span>
                            </div>
                            <div className="mt-1 text-[10.5px] text-ink-soft">
                              {part.mode === 'generic' ? (
                                <span>Photo mode · {part.ditherMode === 'none' ? 'flat blocks' : part.ditherMode}</span>
                              ) : (
                                <>
                                  pitch <span className="font-mono tabular-nums">{round2(part.cellWidth)}×{round2(part.cellHeight)}px</span>
                                  {part.excludeGridLines ? ' · grid-line clean' : ''}
                                </>
                              )}
                              {partFinishedSize && (
                                <>
                                  {' '}· finished <span className="font-semibold text-teal-dark">{formatFinishedSize(partFinishedSize)}</span>
                                </>
                              )}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1">
                              {analysis.palette.slice(0, 12).map((c) => (
                                <span
                                  key={c.id}
                                  title={`${c.name} ${c.hex}`}
                                  className="h-4 w-4 rounded ring-1 ring-black/10"
                                  style={{ background: c.hex }}
                                />
                              ))}
                            </div>
                          </>
                        ) : (
                          <p className="text-[11.5px] font-medium text-coral-dark">{res && !res.ok ? res.error : 'No preview'}</p>
                        )}
                      </div>
                    </div>

                    {part.mode === 'grid' ? (
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        <NumIn label="Crop X" value={part.crop.x} min={0} max={source.width - 1} integer suffix="px" onChange={(v) => updateCrop(part.key, { x: v })} />
                        <NumIn label="Crop Y" value={part.crop.y} min={0} max={source.height - 1} integer suffix="px" onChange={(v) => updateCrop(part.key, { y: v })} />
                        <NumIn label="Cols" value={part.cols} min={1} max={200} integer suffix="st" onChange={(v) => updatePartGridField(part.key, 'cols', v)} />
                        <NumIn label="Width" value={part.crop.width} min={1} max={source.width} integer suffix="px" onChange={(v) => updateCrop(part.key, { width: v })} />
                        <NumIn label="Height" value={part.crop.height} min={1} max={source.height} integer suffix="px" onChange={(v) => updateCrop(part.key, { height: v })} />
                        <NumIn label="Rows" value={part.rows} min={1} max={200} integer suffix="r" onChange={(v) => updatePartGridField(part.key, 'rows', v)} />
                      </div>
                    ) : (
                      <div className="mt-3 space-y-2">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                          <NumIn label="Crop X" value={part.crop.x} min={0} max={source.width - 1} integer suffix="px" onChange={(v) => updateCrop(part.key, { x: v })} />
                          <NumIn label="Crop Y" value={part.crop.y} min={0} max={source.height - 1} integer suffix="px" onChange={(v) => updateCrop(part.key, { y: v })} />
                          <NumIn
                            label="Target W"
                            value={part.targetWidth}
                            min={1}
                            max={200}
                            integer
                            suffix="st"
                            onChange={(v) => {
                              const nextW = clamp(Math.round(v), 1, 200);
                              const dims = fitTargetDimensions(part.crop.width, part.crop.height, nextW);
                              updatePart(part.key, {
                                targetWidth: nextW,
                                targetHeight: part.lockAspect ? dims.rows : part.targetHeight,
                              });
                            }}
                          />
                          <NumIn label="Width" value={part.crop.width} min={1} max={source.width} integer suffix="px" onChange={(v) => updateCrop(part.key, { width: v })} />
                          <NumIn label="Height" value={part.crop.height} min={1} max={source.height} integer suffix="px" onChange={(v) => updateCrop(part.key, { height: v })} />
                          <NumIn
                            label="Target H"
                            value={part.lockAspect ? fitTargetDimensions(part.crop.width, part.crop.height, part.targetWidth).rows : part.targetHeight}
                            min={1}
                            max={200}
                            integer
                            suffix="r"
                            onChange={(v) => {
                              const nextH = clamp(Math.round(v), 1, 200);
                              const dims = fitTargetDimensions(part.crop.width, part.crop.height, undefined, nextH);
                              updatePart(part.key, {
                                targetHeight: nextH,
                                targetWidth: part.lockAspect ? dims.cols : part.targetWidth,
                              });
                            }}
                          />
                        </div>
                      </div>
                    )}

                    {fineOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-3 space-y-2.5 rounded-xl border border-line bg-paper/55 p-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Part mode &amp; alignment</span>
                          <div className="inline-flex rounded-lg border border-line bg-white p-0.5">
                            {(['grid', 'generic'] as const).map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => {
                                  const dims = fitTargetDimensions(part.crop.width, part.crop.height, part.targetWidth);
                                  updatePart(part.key, {
                                    mode: m,
                                    targetHeight: part.lockAspect ? dims.rows : part.targetHeight,
                                  });
                                  if (m === 'generic' && selectedPart?.key === part.key) setBoxMode(false);
                                }}
                                className={cn(
                                  'rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition cursor-pointer',
                                  part.mode === m ? 'bg-ink text-cream' : 'text-ink-soft hover:text-ink',
                                )}
                              >
                                {m === 'grid' ? 'Grid chart' : 'Photo / generic'}
                              </button>
                            ))}
                          </div>
                        </div>

                        {part.mode === 'grid' ? (
                          <>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                              <NumIn label="Cell W" value={part.cellWidth} min={0.25} max={1000} step={0.05} suffix="px" onChange={(v) => updatePartGridField(part.key, 'cellWidth', v)} />
                              <NumIn label="Cell H" value={part.cellHeight} min={0.25} max={1000} step={0.05} suffix="px" onChange={(v) => updatePartGridField(part.key, 'cellHeight', v)} />
                              <NumIn label="Offset X" value={part.offsetX} min={-1000} max={1000} step={0.1} suffix="px" onChange={(v) => updatePartGridField(part.key, 'offsetX', v)} />
                              <NumIn label="Offset Y" value={part.offsetY} min={-1000} max={1000} step={0.1} suffix="px" onChange={(v) => updatePartGridField(part.key, 'offsetY', v)} />
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-ink select-none">
                                <input
                                  type="checkbox"
                                  checked={part.excludeGridLines}
                                  onChange={(e) => updatePart(part.key, { excludeGridLines: e.target.checked })}
                                  className="h-3.5 w-3.5 accent-[#0f766e]"
                                />
                                Ignore grid lines
                              </label>
                              <button
                                type="button"
                                onClick={() => fitPartCellsToCrop(part.key)}
                                className="ml-auto rounded-lg border border-line bg-white px-2 py-1 text-[10.5px] font-semibold text-ink transition hover:border-ink cursor-pointer"
                              >
                                Fit cells to crop
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-ink select-none">
                              <input
                                type="checkbox"
                                checked={part.lockAspect}
                                onChange={(e) => {
                                  const next = e.target.checked;
                                  const dims = fitTargetDimensions(part.crop.width, part.crop.height, part.targetWidth);
                                  updatePart(part.key, { lockAspect: next, targetHeight: next ? dims.rows : part.targetHeight });
                                }}
                                className="h-3.5 w-3.5 accent-[#0f766e]"
                              />
                              Lock aspect ratio
                            </label>
                            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-soft">
                              Dithering
                              <select
                                value={part.ditherMode}
                                onChange={(e) => updatePart(part.key, { ditherMode: e.target.value as DitherMode })}
                                className="input h-7 px-2 py-0.5 text-[11px] font-semibold text-ink"
                              >
                                <option value="none">None (flat)</option>
                                <option value="floyd-steinberg">Floyd–Steinberg</option>
                                <option value="bayer">Bayer 4×4</option>
                              </select>
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {zeroStitches && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-butter bg-butter-soft/75 px-3 py-2 text-[11.5px] text-ink">
                <span className="font-medium">
                  Every cell came out empty — background removal may be matching the pattern.
                </span>
                <button
                  type="button"
                  onClick={() => setBackgroundMode('keep')}
                  className="rounded-lg border border-ink/20 bg-white px-2.5 py-1 text-[11px] font-semibold text-ink transition hover:border-ink cursor-pointer"
                >
                  Keep background
                </button>
              </div>
            )}

            {shownError && (
              <p className="mt-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
            )}

            <div className="mt-3 border-t border-line bg-cream/95 pt-3.5 pb-1 backdrop-blur-sm">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!canSubmit}
                className="btn btn-primary w-full py-2.5 text-[14.5px] whitespace-nowrap"
              >
                {pending || loadingFile || detecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" strokeWidth={2.4} />}
                Create project ({parts.length} part{parts.length === 1 ? '' : 's'})
                <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
              </button>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-ink-soft/80">
                <span>Each part becomes its own editable chart.</span>
                <button
                  type="button"
                  onClick={() => {
                    const single = fallbackPart(source, 0);
                    setParts([single]);
                    setSelectedKey(single.key);
                  }}
                  className="inline-flex items-center gap-1 font-semibold text-ink-soft underline-offset-2 whitespace-nowrap hover:text-ink hover:underline cursor-pointer"
                >
                  <Grid3x3 className="h-3 w-3" />
                  Reset to 1 full-image part
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {!source && shownError && (
        <p className="mt-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
      )}

      {loupeVisible && loupePos && selectedPart && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={loupeWindowRef}
              onPointerDown={onLoupePointerDown}
              onPointerMove={onLoupePointerMove}
              onPointerUp={onLoupePointerUp}
              onPointerCancel={onLoupePointerUp}
              style={{ left: loupePos.x, top: loupePos.y }}
              className="fixed z-[90] w-[278px] touch-none overflow-hidden rounded-xl border-2 border-amber-400 bg-[#141d1f] shadow-2xl select-none cursor-grab active:cursor-grabbing"
            >
              <div
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  setLoupeHidden(true);
                }}
                className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#182326] px-2.5 py-1.5 text-[10px] font-semibold text-amber-200"
              >
                <span className="inline-flex items-center gap-1.5">
                  <Move className="h-3 w-3" />
                  Measure zoom
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="font-normal text-white/45">Drag · double-click hides</span>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      setLoupeHidden(true);
                    }}
                    className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-md text-white/55 transition hover:bg-white/10 hover:text-white"
                    aria-label="Hide measure zoom"
                    title="Hide measure zoom"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              </div>
              <canvas
                ref={loupeCanvasRef}
                width={272}
                height={272}
                className="block h-[272px] w-[272px]"
                style={{ imageRendering: 'pixelated' }}
              />
              <div className="border-t border-white/10 bg-[#141d1f]/95 px-2 py-1 text-center font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                {loupeBox && loupeBox.width >= 1 && loupeBox.height >= 1
                  ? `${Math.round(loupeBox.width)}×${Math.round(loupeBox.height)} px · ${selectedPart.boxCols}×${selectedPart.boxRows} cells`
                  : hoverPoint
                    ? `(${Math.round(hoverPoint.x)}, ${Math.round(hoverPoint.y)}) · show area + context`
                    : 'Move over the selected part'}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
