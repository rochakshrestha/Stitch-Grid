import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  Crop,
  Grid3x3,
  Hand,
  Image as ImageIcon,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Move,
  Pipette,
  RefreshCw,
  Repeat2,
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
  fitTargetDimensions,
  parseSvgGrid,
  type AnalyzeImageOptions,
  type DitherMode,
  type GaugeSpec,
  type GridSpec,
  type ImportAnalysis,
  type ImageCrop,
  type PaletteColor,
  type RgbaImage,
} from '@stitchgrid/core';
import { GaugeForm } from '@/components/GaugeForm';
import { gaugeDraftError, gaugeDraftFromGauge, parseGaugeDraft } from '@/lib/gauge';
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
  suggestSafeBackgroundMode,
  type GraphGridDetection,
} from '@/lib/graph-grid-detect';
import { readImageDimensions } from '@/lib/imageDimensions';
import {
  assessMultiPartFit,
  detectMultiPartRegions,
  type MultiPartTransferPayload,
} from '@/lib/multi-part-detect';
import { cn } from '@/lib/utils';

export interface ImportedImagePayload {
  width: number;
  height: number;
  palette: PaletteColor[];
  cells: number[][];
  symbolRows: string[];
  grid: GridSpec;
  background: string | null;
  gauge?: GaugeSpec | null;
}

interface ImageImportStudioProps {
  craft: string;
  /** Existing chart palette — when provided the user can quantize into it instead of detecting new colors. */
  existingPalette?: PaletteColor[] | null;
  /** Existing swatch/gauge when importing into an existing chart. */
  initialGauge?: GaugeSpec | null;
  /** Optional title / craft fields shown above the controls (dashboard flow). */
  header?: ReactNode;
  submitLabel?: string;
  pending?: boolean;
  error?: string | null;
  onClearError?: () => void;
  onSubmit: (payload: ImportedImagePayload) => void | Promise<void>;
  onCancel?: () => void;
  onTransferToMultiPart?: (payload: MultiPartTransferPayload) => void;
}

interface CachedSource {
  source: RgbaImage;
  canvas: HTMLCanvasElement;
}

const MAX_ANALYSIS_SIDE = 2000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
const MAX_SVG_FILE_BYTES = 5 * 1024 * 1024;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, '').trim();
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      Number.parseInt(clean[0]! + clean[0]!, 16),
      Number.parseInt(clean[1]! + clean[1]!, 16),
      Number.parseInt(clean[2]! + clean[2]!, 16),
    ];
  }
  const n = Number.parseInt(clean.slice(0, 6), 16);
  if (!Number.isFinite(n)) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function contrastTextForHex(hex: string): string {
  const [r, g, b] = parseHexRgb(hex);
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  return luminance > 165 ? '#1d2b2f' : '#ffffff';
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Layout metrics for the quantized preview canvas (cells + label gutter + border). */
function previewGridMetrics(width: number, height: number): { cell: number; gutter: number; canvasWidth: number; canvasHeight: number } {
  const maxDim = Math.max(1, width, height);
  const cell = Math.max(8, Math.min(48, Math.floor(1200 / maxDim)));
  const gutter = Math.max(16, Math.min(42, Math.round(cell * 1.15)));
  return { cell, gutter, canvasWidth: width * cell + gutter, canvasHeight: height * cell + gutter };
}

function recomputeStats(analysis: ImportAnalysis, nextCells: number[][]): ImportAnalysis {
  const colorCounts = new Array<number>(analysis.palette.length).fill(0);
  let filledCells = 0;
  for (const row of nextCells) {
    for (const v of row) {
      if (v >= 0 && v < colorCounts.length) {
        colorCounts[v]! += 1;
        filledCells += 1;
      }
    }
  }
  const totalCells = analysis.width * analysis.height;
  const symbolRows = nextCells.map((row) =>
    row.map((v) => (v >= 0 && analysis.palette[v] ? analysis.palette[v]!.symbol : '.')).join(''),
  );
  return {
    ...analysis,
    cells: nextCells,
    symbolRows,
    stats: {
      totalCells,
      filledCells,
      emptyCells: totalCells - filledCells,
      colorsUsed: colorCounts.filter((n) => n > 0).length,
      colorCounts,
    },
  };
}

/**
 * Apply user palette edits (merges/deletes) on top of an analyzed grid while
 * preserving cell indices, preview rendering, stats and the submitted payload.
 */
function applyPaletteEdits(
  base: ImportAnalysis,
  merges: Record<string, string>,
  deleted: string[],
): ImportAnalysis {
  const hasMerges = Object.keys(merges).length > 0;
  if (!hasMerges && deleted.length === 0) return base;

  const deletedSet = new Set(deleted.map((h) => h.toLowerCase()));
  const normalizedMerges: Record<string, string> = {};
  for (const [from, to] of Object.entries(merges)) {
    normalizedMerges[from.toLowerCase()] = to.toLowerCase();
  }
  const resolveHex = (hex: string): string | null => {
    let cur = hex.toLowerCase();
    const seen = new Set<string>();
    while (normalizedMerges[cur] && !seen.has(cur)) {
      seen.add(cur);
      cur = normalizedMerges[cur]!;
    }
    return deletedSet.has(cur) ? null : cur;
  };

  const baseByHex = new Map(base.palette.map((c) => [c.hex.toLowerCase(), c]));
  const nextPalette: PaletteColor[] = [];
  const hexToNewIndex = new Map<string, number>();
  for (const color of base.palette) {
    const target = resolveHex(color.hex);
    if (!target || !baseByHex.has(target) || hexToNewIndex.has(target)) continue;
    hexToNewIndex.set(target, nextPalette.length);
    nextPalette.push({ ...baseByHex.get(target)! });
  }

  const oldToNew = base.palette.map((color) => {
    const target = resolveHex(color.hex);
    if (!target) return -1;
    return hexToNewIndex.get(target) ?? -1;
  });
  const nextCells = base.cells.map((row) =>
    row.map((v) => (v >= 0 && v < oldToNew.length ? oldToNew[v]! : -1)),
  );
  const remapped: ImportAnalysis = { ...base, palette: nextPalette, cells: nextCells };
  return recomputeStats(remapped, nextCells);
}

/** Build a clean per-cell raster so an imported SVG grid can reuse the live preview + palette controls. */
function svgAnalysisToRaster(analysis: ImportAnalysis): { image: RgbaImage; cellPx: number } {
  const cellPx = Math.max(1, Math.min(12, Math.floor(MAX_ANALYSIS_SIDE / Math.max(analysis.width, analysis.height))));
  const width = analysis.width * cellPx;
  const height = analysis.height * cellPx;
  const data = new Uint8ClampedArray(width * height * 4);
  const paletteRgb = analysis.palette.map((c) => parseHexRgb(c.hex));
  for (let r = 0; r < analysis.height; r++) {
    for (let c = 0; c < analysis.width; c++) {
      const v = analysis.cells[r]?.[c] ?? -1;
      if (v < 0 || !paletteRgb[v]) continue;
      const [pr, pg, pb] = paletteRgb[v]!;
      for (let y = r * cellPx; y < (r + 1) * cellPx; y++) {
        for (let x = c * cellPx; x < (c + 1) * cellPx; x++) {
          const i = (y * width + x) * 4;
          data[i] = pr;
          data[i + 1] = pg;
          data[i + 2] = pb;
          data[i + 3] = 255;
        }
      }
    }
  }
  return { image: { width, height, data }, cellPx };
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
  const imageData = ctx.getImageData(0, 0, width, height);
  return { width, height, data: imageData.data };
}

function formatNumeric(value: number, integer: boolean): string {
  return integer ? String(Math.round(value)) : String(round2(value));
}

function NumericField({
  label,
  value,
  onCommit,
  min,
  max,
  step = 1,
  integer = false,
  disabled,
  suffix,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  disabled?: boolean;
  suffix?: string;
}) {
  const [text, setText] = useState(() => formatNumeric(value, integer));
  const focusedRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!focusedRef.current) setText(formatNumeric(value, integer));
  }, [value, integer]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const clampValue = (raw: string): number | null => {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    let next = integer ? Math.round(n) : n;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    return next;
  };

  const commitNow = (raw: string): number | null => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const next = clampValue(raw);
    if (next === null) return null;
    onCommit(next);
    return next;
  };

  return (
    <label className={cn('block', disabled && 'opacity-45')}>
      <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">{label}</span>
      <div className="relative">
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
            setText(formatNumeric(committed ?? value, integer));
          }}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            if (timerRef.current !== null) window.clearTimeout(timerRef.current);
            const next = clampValue(raw);
            if (next !== null) {
              timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                onCommit(next);
              }, 260);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
          className="input px-2.5 py-1.5 pr-6 text-[13px] font-semibold tabular-nums"
        />
        {suffix && <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-[10px] font-medium text-ink-soft/70">{suffix}</span>}
      </div>
    </label>
  );
}

function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: Array<{ value: T; label: string; hint?: string }>;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className={cn('inline-flex w-full rounded-xl border border-line bg-paper/70 p-0.5', disabled && 'opacity-45')}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          title={opt.hint}
          disabled={disabled}
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={cn(
            'flex-1 rounded-[10px] px-2 py-1.5 text-[11px] font-semibold leading-tight whitespace-nowrap transition cursor-pointer disabled:cursor-not-allowed',
            value === opt.value ? 'bg-ink text-cream shadow-[0_2px_0_#0a1517]' : 'text-ink-soft hover:bg-white/70 hover:text-ink',
          )}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function ImageImportStudio({
  craft,
  existingPalette,
  initialGauge = null,
  header,
  submitLabel = 'Import',
  pending = false,
  error: submitError = null,
  onClearError,
  onSubmit,
  onCancel,
  onTransferToMultiPart,
}: ImageImportStudioProps) {
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [isSvgSource, setIsSvgSource] = useState(false);
  const [dismissedMultiPart, setDismissedMultiPart] = useState(false);
  const [showFields, setShowFields] = useState(false);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [visibleSubmitError, setVisibleSubmitError] = useState<string | null>(submitError ?? null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const loadSeqRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [crop, setCrop] = useState<ImageCrop>({ x: 0, y: 0, width: 0, height: 0 });
  const [grid, setGrid] = useState<GridSpec>({ offsetX: 0, offsetY: 0, cellWidth: 10, cellHeight: 10, cols: 10, rows: 10 });
  const [sample, setSample] = useState<'majority' | 'center'>('majority');
  const [maxColors, setMaxColors] = useState(12);
  const [clarity, setClarity] = useState(35);
  const deferredClarity = useDeferredValue(clarity);
  const [paletteMode, setPaletteMode] = useState<'detect' | 'existing'>('detect');
  const [backgroundMode, setBackgroundMode] = useState<'auto' | 'keep' | 'custom'>('auto');
  const [bgColor, setBgColor] = useState('#ffffff');
  const [bgTolerance, setBgTolerance] = useState(36);
  const deferredBgTolerance = useDeferredValue(bgTolerance);
  const [gaugeDraft, setGaugeDraft] = useState(() => gaugeDraftFromGauge(initialGauge));

  const [boxMode, setBoxMode] = useState(false);
  const [eyedropperMode, setEyedropperMode] = useState(false);
  const [eyedropperHover, setEyedropperHover] = useState<{ x: number; y: number; hex: string } | null>(null);
  const [panMode, setPanMode] = useState(false);
  const spaceDownRef = useRef(false);
  const panDragRef = useRef<{ pointerId: number; startX: number; startY: number; scrollLeft: number; scrollTop: number } | null>(null);
  const [calibratedBox, setCalibratedBox] = useState<ImageCrop | null>(null);
  const [boxCols, setBoxCols] = useState(1);
  const [boxRows, setBoxRows] = useState(1);
  const [snapMeasuredBox, setSnapMeasuredBox] = useState(true);
  const [boxWasSnapped, setBoxWasSnapped] = useState(false);
  const [sourceZoom, setSourceZoom] = useState(1);
  const [sourceViewport, setSourceViewport] = useState({ width: 0, height: 0 });
  const [resultZoom, setResultZoom] = useState(1);
  const [resultViewport, setResultViewport] = useState({ width: 0, height: 0 });
  const [resultHoverCell, setResultHoverCell] = useState<{ row: number; col: number; color: PaletteColor | null } | null>(null);
  const [soloView, setSoloView] = useState<'source' | 'result' | null>(null);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
  const [loupePos, setLoupePos] = useState<{ x: number; y: number } | null>(null);
  const [loupeHidden, setLoupeHidden] = useState(false);
  const loupeDragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number } | null>(null);
  const [colorMerges, setColorMerges] = useState<Record<string, string>>({});
  const [deletedColors, setDeletedColors] = useState<string[]>([]);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [graphGridMatch, setGraphGridMatch] = useState<GraphGridDetection | null>(null);
  const [excludeGridLines, setExcludeGridLines] = useState(false);

  const [importMode, setImportMode] = useState<'auto' | 'grid' | 'generic'>('auto');
  const [bandAware, setBandAware] = useState(true);
  const [snapToTile, setSnapToTile] = useState(false);
  const [cleanSpecks, setCleanSpecks] = useState(false);
  const [showConfidence, setShowConfidence] = useState(false);
  const [targetWidth, setTargetWidth] = useState(60);
  const [targetHeight, setTargetHeight] = useState(60);
  const [lockAspect, setLockAspect] = useState(true);
  const [ditherMode, setDitherMode] = useState<DitherMode>('none');

  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceViewportRef = useRef<HTMLDivElement | null>(null);
  const sourceStageRef = useRef<HTMLDivElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeWindowRef = useRef<HTMLDivElement | null>(null);
  const resultCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const resultViewportRef = useRef<HTMLDivElement | null>(null);
  const cacheRef = useRef<CachedSource | null>(null);

  useEffect(() => {
    setVisibleSubmitError(submitError ?? null);
  }, [submitError]);
  type DragState =
    | { mode: 'draw'; startX: number; startY: number }
    | { mode: 'box'; startX: number; startY: number }
    | { mode: 'move'; startX: number; startY: number; original: ImageCrop }
    | { mode: 'resize'; startX: number; startY: number; handle: CropHandle; original: ImageCrop }
    | { mode: 'box-move'; startX: number; startY: number; original: ImageCrop }
    | { mode: 'box-resize'; startX: number; startY: number; handle: CropHandle; original: ImageCrop };
  const dragRef = useRef<DragState | null>(null);
  const dragRectRef = useRef<ImageCrop | null>(null);
  const [dragRect, setDragRect] = useState<ImageCrop | null>(null);
  const updateDragRect = (rect: ImageCrop | null) => {
    dragRectRef.current = rect;
    setDragRect(rect);
  };
  const boxDragRectRef = useRef<ImageCrop | null>(null);
  const [boxDragRect, setBoxDragRect] = useState<ImageCrop | null>(null);
  const updateBoxDragRect = (rect: ImageCrop | null) => {
    boxDragRectRef.current = rect;
    setBoxDragRect(rect);
  };

  const hasExisting = Boolean(existingPalette && existingPalette.length > 0);
  const canUseExisting = hasExisting;
  const effectivePaletteMode = canUseExisting ? paletteMode : 'detect';

  const runDetect = useCallback(
    (img: RgbaImage, region: ImageCrop, opts?: { autoCrop?: boolean; updateSampling?: boolean }) => {
      try {
        const sub = cropRgba(img, region);
        const match = detectGraphGrid(sub);
        if (match && match.isGraphGrid) {
          const absCrop: ImageCrop = {
            x: region.x + match.crop.x,
            y: region.y + match.crop.y,
            width: match.crop.width,
            height: match.crop.height,
          };
          setGraphGridMatch({ ...match, crop: absCrop });
          if (opts?.autoCrop) {
            setCrop(absCrop);
            setGrid(match.grid);
          } else {
            setGrid({
              ...match.grid,
              offsetX: Math.round((match.crop.x + match.grid.offsetX) * 10000) / 10000,
              offsetY: Math.round((match.crop.y + match.grid.offsetY) * 10000) / 10000,
            });
          }
          if (opts?.updateSampling !== false) {
            setExcludeGridLines(true);
          }
          setFileError(null);
          return;
        }
        setGraphGridMatch(null);
        if (opts?.updateSampling !== false) setExcludeGridLines(false);
        const detected = detectGrid(sub);
        setGrid(detected);
        setFileError(null);
      } catch (err) {
        setGraphGridMatch(null);
        setFileError(err instanceof Error ? err.message : 'Could not detect the grid — adjust the values manually.');
      }
    },
    [],
  );

  const loadFile = useCallback(
    async (file: File) => {
      const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
      if (
        !isSvg &&
        !file.type.startsWith('image/') &&
        !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)
      ) {
        setFileError('Please choose an image file (PNG, JPG, WebP, GIF, BMP) or a Stitch Fiddle SVG.');
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError('File is too large (maximum 30 MB).');
        return;
      }
      if (isSvg && file.size > MAX_SVG_FILE_BYTES) {
        setFileError('SVG file is too large (maximum 5 MB).');
        return;
      }
      const seq = ++loadSeqRef.current;
      setLoadingFile(true);
      setFileError(null);
      setVisibleSubmitError(null);
      onClearError?.();
      try {
        if (isSvg) {
          const svgText = await file.text();
          if (loadSeqRef.current !== seq) return;
          if (svgText.length > MAX_SVG_FILE_BYTES) {
            throw new Error('SVG file is too large (maximum 5 MB).');
          }
          const parsed = parseSvgGrid(svgText);
          const { image: img, cellPx } = svgAnalysisToRaster(parsed);
          const full: ImageCrop = { x: 0, y: 0, width: img.width, height: img.height };
          cacheRef.current = null;
          setSource(img);
          setIsSvgSource(true);
          setDismissedMultiPart(false);
          setFileName(file.name || 'pasted-chart.svg');
          setCrop(full);
          setGraphGridMatch(null);
          setExcludeGridLines(false);
          setImportMode('grid');
          setSnapToTile(false);
          setCleanSpecks(false);
          setShowConfidence(false);
          setBoxMode(false);
          setEyedropperMode(false);
          setEyedropperHover(null);
          setPanMode(false);
          const svgDims = fitTargetDimensions(img.width, img.height, 60);
          setTargetWidth(svgDims.cols);
          setTargetHeight(svgDims.rows);
          setCalibratedBox(null);
          setBoxCols(1);
          setBoxRows(1);
          setBoxWasSnapped(false);
          setSourceZoom(1);
          setResultZoom(1);
          setResultHoverCell(null);
          updateDragRect(null);
          updateBoxDragRect(null);
          setGrid({ offsetX: 0, offsetY: 0, cellWidth: cellPx, cellHeight: cellPx, cols: parsed.width, rows: parsed.height });
          setSample('center');
          // SVG cells are exact fills; transparent cells stay empty and filled border cells must not be removed.
          setBackgroundMode('keep');
          setPaletteMode('detect');
          setMaxColors(Math.max(2, Math.min(64, Math.max(12, parsed.palette.length))));
          setBgTolerance(36);
          return;
        }
        const img = await fileToRgba(file);
        if (loadSeqRef.current !== seq) return;
        const full: ImageCrop = { x: 0, y: 0, width: img.width, height: img.height };
        cacheRef.current = null;
        setSource(img);
        setIsSvgSource(false);
        setDismissedMultiPart(false);
        setFileName(file.name || 'pasted-image.png');
        setCrop(full);
        setImportMode('auto');
        setSnapToTile(false);
        setCleanSpecks(false);
        setShowConfidence(false);
        setBoxMode(false);
        setEyedropperMode(false);
        setEyedropperHover(null);
        setPanMode(false);
        const photoDims = fitTargetDimensions(img.width, img.height, 60);
        setTargetWidth(photoDims.cols);
        setTargetHeight(photoDims.rows);
        setCalibratedBox(null);
        setBoxCols(1);
        setBoxRows(1);
        setBoxWasSnapped(false);
        setSourceZoom(1);
        setResultZoom(1);
        setResultHoverCell(null);
        updateDragRect(null);
        updateBoxDragRect(null);
        setBackgroundMode('auto');
        // Sensible starting tolerance for dark/light background colors.
        setBgTolerance(36);
        try {
          const graphMatch = detectGraphGrid(img);
          if (graphMatch && graphMatch.isGraphGrid) {
            setGraphGridMatch(graphMatch);
            setCrop(graphMatch.crop);
            setGrid(graphMatch.grid);
            setExcludeGridLines(true);
            if (graphMatch.kind === 'pixel-grid') {
              const bgHint = suggestSafeBackgroundMode(img);
              setBackgroundMode(bgHint.mode);
              if (bgHint.mode === 'custom') setBgColor(bgHint.color);
            }
            setMaxColors((m) => Math.max(2, Math.min(m, 24)));
          } else {
            setGraphGridMatch(null);
            setExcludeGridLines(false);
            const detected = detectGrid(img);
            setGrid(detected);
            setMaxColors((m) => Math.max(2, Math.min(m, 24)));
          }
        } catch {
          setGraphGridMatch(null);
          setExcludeGridLines(false);
          setGrid({ offsetX: 0, offsetY: 0, cellWidth: Math.max(1, img.width / 50), cellHeight: Math.max(1, img.height / 50), cols: 50, rows: 50 });
        }
      } catch (err) {
        if (loadSeqRef.current === seq) {
          setFileError(err instanceof Error ? err.message : 'Could not load that image.');
        }
      } finally {
        if (loadSeqRef.current === seq) {
          setLoadingFile(false);
        }
      }
    },
    [onClearError],
  );

  const clearSource = useCallback(() => {
    loadSeqRef.current += 1;
    cacheRef.current = null;
    dragRef.current = null;
    panDragRef.current = null;
    setLoadingFile(false);
    setSource(null);
    setIsSvgSource(false);
    setDismissedMultiPart(false);
    setFileName('');
    setFileError(null);
    setVisibleSubmitError(null);
    onClearError?.();
    setGraphGridMatch(null);
    setCalibratedBox(null);
    setBoxMode(false);
    setEyedropperMode(false);
    setEyedropperHover(null);
    setPanMode(false);
    setSourceZoom(1);
    setResultZoom(1);
    setResultHoverCell(null);
    setSoloView(null);
    updateDragRect(null);
    updateBoxDragRect(null);
  }, [onClearError]);

  const multiPartAssessment = useMemo(() => {
    if (!source || isSvgSource || !onTransferToMultiPart) return null;
    return assessMultiPartFit(source, graphGridMatch);
  }, [source, isSvgSource, onTransferToMultiPart, graphGridMatch]);

  const handleTransferToMultiPart = useCallback(() => {
    if (!source || !onTransferToMultiPart) return;
    const parts =
      multiPartAssessment && multiPartAssessment.parts.length > 0
        ? multiPartAssessment.parts
        : detectMultiPartRegions(source);
    const parsedGauge = parseGaugeDraft(gaugeDraft);
    onTransferToMultiPart({
      transferId: Date.now(),
      source,
      fileName: fileName || 'imported-image.png',
      parts,
      sample,
      maxColors,
      clarity,
      backgroundMode,
      bgColor,
      bgTolerance,
      gauge: parsedGauge && !gaugeDraftError(gaugeDraft) ? parsedGauge : null,
      excludeGridLines,
      bandAware,
      cleanSpecks,
      snapToTile,
      colorMerges,
      deletedColors,
    });
  }, [
    source,
    onTransferToMultiPart,
    multiPartAssessment,
    gaugeDraft,
    fileName,
    sample,
    maxColors,
    clarity,
    backgroundMode,
    bgColor,
    bgTolerance,
    excludeGridLines,
    bandAware,
    cleanSpecks,
    snapToTile,
    colorMerges,
    deletedColors,
  ]);

  /* ------------------------------ Analysis ------------------------------ */

  const cropped = useMemo(() => (source ? cropRgba(source, crop) : null), [source, crop]);
  const isGenericMode = importMode === 'generic';

  const detectedBands = useMemo(() => {
    if (!cropped || isGenericMode || !bandAware) return [];
    if (!graphGridMatch?.isGraphGrid && !excludeGridLines) return [];
    return detectShiftedBands(cropped, grid);
  }, [cropped, isGenericMode, bandAware, graphGridMatch, excludeGridLines, grid]);

  const shiftedBandCount = useMemo(() => detectedBands.filter((b) => b.isShifted).length, [detectedBands]);

  const confidenceInfo = useMemo(() => {
    if (!cropped || isGenericMode) return null;
    if (!showConfidence && !graphGridMatch?.isGraphGrid && !excludeGridLines) return null;
    const map = computeCellConfidenceMap(cropped, grid);
    let lowCount = 0;
    for (const row of map) {
      for (const v of row) {
        if (v < 0.78) lowCount += 1;
      }
    }
    return { map, lowCount };
  }, [cropped, isGenericMode, showConfidence, graphGridMatch, excludeGridLines, grid]);

  const analysisState = useMemo(():
    | {
        ok: true;
        analysis: ImportAnalysis;
        tileInfo: { periodX: number; periodY: number; confidence: number; applied: boolean; changedCells: number } | null;
        cleanedCells: number;
      }
    | { ok: false; error: string }
    | null => {
    if (!cropped) return null;
    try {
      const targetPalette =
        effectivePaletteMode === 'existing' && existingPalette
          ? existingPalette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol }))
          : undefined;
      const background = backgroundMode === 'auto' ? 'auto' : backgroundMode === 'keep' ? 'none' : bgColor;

      let baseAnalysis: ImportAnalysis;
      if (isGenericMode) {
        baseAnalysis = convertGenericImage(cropped, {
          targetWidth,
          targetHeight: lockAspect ? undefined : targetHeight,
          maxColors,
          clarity: deferredClarity,
          background,
          backgroundTolerance: deferredBgTolerance,
          dither: ditherMode,
          ...(targetPalette ? { palette: targetPalette } : {}),
        });
      } else if (excludeGridLines) {
        // Sample each cell's clean inset interior color (and align shifted bands when detected).
        const cellRaster =
          bandAware && shiftedBandCount > 0
            ? sampleBandAwareCellRaster(cropped, grid, detectedBands)
            : sampleCleanCellRaster(cropped, grid);
        const options: AnalyzeImageOptions = {
          grid: { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: cellRaster.width, rows: cellRaster.height },
          sample: 'center',
          maxColors,
          clarity: deferredClarity,
          background,
          backgroundTolerance: deferredBgTolerance,
          ...(targetPalette ? { palette: targetPalette } : {}),
        };
        const raw = analyzeImage(cellRaster, options);
        baseAnalysis = { ...raw, grid };
      } else {
        const options: AnalyzeImageOptions = {
          grid,
          sample,
          maxColors,
          clarity: deferredClarity,
          background,
          backgroundTolerance: deferredBgTolerance,
          ...(targetPalette ? { palette: targetPalette } : {}),
        };
        baseAnalysis = analyzeImage(cropped, options);
      }

      let tileInfo: { periodX: number; periodY: number; confidence: number; applied: boolean; changedCells: number } | null = null;
      if (snapToTile) {
        const recon = reconstructRepeatingPattern(baseAnalysis.cells);
        if (recon.applied) baseAnalysis = recomputeStats(baseAnalysis, recon.cells);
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
          baseAnalysis = recomputeStats(baseAnalysis, cleaned.cells);
          cleanedCells = cleaned.cleaned;
        }
      }

      return { ok: true, analysis: baseAnalysis, tileInfo, cleanedCells };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not analyze the image with these settings.' };
    }
  }, [
    cropped,
    isGenericMode,
    targetWidth,
    targetHeight,
    lockAspect,
    ditherMode,
    grid,
    sample,
    maxColors,
    deferredClarity,
    backgroundMode,
    bgColor,
    deferredBgTolerance,
    effectivePaletteMode,
    existingPalette,
    excludeGridLines,
    bandAware,
    shiftedBandCount,
    detectedBands,
    snapToTile,
    cleanSpecks,
  ]);

  const rawAnalysis = analysisState && analysisState.ok ? analysisState.analysis : null;
  const basePaletteKey = rawAnalysis ? rawAnalysis.palette.map((c) => c.hex.toLowerCase()).join(',') : '';
  useEffect(() => {
    setColorMerges({});
    setDeletedColors([]);
    setMergeTargets({});
  }, [source, basePaletteKey]);
  const analysis = useMemo(
    () => (rawAnalysis ? applyPaletteEdits(rawAnalysis, colorMerges, deletedColors) : null),
    [rawAnalysis, colorMerges, deletedColors],
  );
  const paletteEditsActive = Object.keys(colorMerges).length > 0 || deletedColors.length > 0;
  const previewMetrics = useMemo(() => (analysis ? previewGridMetrics(analysis.width, analysis.height) : null), [analysis]);
  const tileInfo = analysisState && analysisState.ok ? analysisState.tileInfo : null;
  const cleanedCells = analysisState && analysisState.ok ? analysisState.cleanedCells : 0;

  /* ------------------------------ Source canvas ------------------------------ */

  useEffect(() => {
    const el = sourceViewportRef.current;
    if (!el || !source) return;
    const update = () => setSourceViewport({ width: el.clientWidth, height: el.clientHeight });
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [source, soloView, showFields]);

  useEffect(() => {
    const el = resultViewportRef.current;
    if (!el || !source) return;
    const update = () => setResultViewport({ width: el.clientWidth, height: el.clientHeight });
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [source, soloView, showFields]);

  // Ctrl/Cmd + Wheel zooms the source image without zooming the entire page.
  useEffect(() => {
    const el = sourceViewportRef.current;
    if (!el || !source) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.5 : -0.5;
      setSourceZoom((z) => clamp(Math.round((z + delta) * 10) / 10, 1, 6));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [source]);

  // Paste image from clipboard (screenshots / copied images) directly into the studio.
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

  // Capture-phase Esc cancels active modes/drags before parent modal hotkeys close the dialog; Space toggles pan while zoomed.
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
          setBoxMode(false);
          setEyedropperMode(false);
          setEyedropperHover(null);
          setPanMode(false);
        }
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

  // Draw the source image + crop dimming + adjustable grid overlay.
  useEffect(() => {
    const canvas = sourceCanvasRef.current;
    if (!canvas || !source) return;
    if (!cacheRef.current || cacheRef.current.source !== source) {
      const base = document.createElement('canvas');
      base.width = source.width;
      base.height = source.height;
      const bctx = base.getContext('2d');
      if (!bctx) return;
      const data = new Uint8ClampedArray(source.data);
      bctx.putImageData(new ImageData(data, source.width, source.height), 0, 0);
      cacheRef.current = { source, canvas: base };
    }
    const base = cacheRef.current.canvas;
    // Keep the canvas backing store at least as large as its on-screen size (including
    // zoom and device pixel ratio) so the image, grid overlay and handles stay crisp.
    const maxBacking = 4096;
    const maxSourceDim = Math.max(source.width, source.height);
    const cssWidth = canvas.clientWidth || sourceViewport.width || source.width;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const desiredScale = Math.max(1, (cssWidth * dpr) / source.width);
    const scale = Math.min(maxBacking / maxSourceDim, desiredScale);
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(base, 0, 0, canvas.width, canvas.height);

    const sx = canvas.width / source.width;
    const sy = canvas.height / source.height;
    const activeCrop = dragRect ?? crop;
    const displayWidth = canvas.clientWidth || canvas.width;
    const cssScale = canvas.width / displayWidth;

    // Dim everything outside the crop region (use committed crop while drawing a single cell box).
    const frameRect = boxMode ? crop : activeCrop;
    ctx.fillStyle = 'rgba(16, 28, 31, 0.55)';
    const cx0 = frameRect.x * sx;
    const cy0 = frameRect.y * sy;
    const cw = frameRect.width * sx;
    const ch = frameRect.height * sy;
    ctx.fillRect(0, 0, canvas.width, Math.max(0, cy0));
    ctx.fillRect(0, cy0 + ch, canvas.width, Math.max(0, canvas.height - cy0 - ch));
    ctx.fillRect(0, cy0, Math.max(0, cx0), ch);
    ctx.fillRect(cx0 + cw, cy0, Math.max(0, canvas.width - cx0 - cw), ch);

    // Grid overlay + optional low-confidence heatmap (hidden in generic photo mode).
    if (!isGenericMode && (!dragRect || boxMode)) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx0, cy0, cw, ch);
      ctx.clip();
      const gx = (crop.x + grid.offsetX) * sx;
      const gy = (crop.y + grid.offsetY) * sy;
      const gw = grid.cellWidth * sx;
      const gh = grid.cellHeight * sy;

      if (showConfidence && confidenceInfo) {
        const map = confidenceInfo.map;
        ctx.fillStyle = 'rgba(244, 63, 94, 0.42)';
        for (let r = 0; r < map.length; r++) {
          const row = map[r]!;
          for (let c = 0; c < row.length; c++) {
            if (row[c]! < 0.78) {
              ctx.fillRect(gx + c * gw, gy + r * gh, gw, gh);
            }
          }
        }
      }

      const top = gy;
      const bottom = gy + grid.rows * gh;
      const left = gx;
      const right = gx + grid.cols * gw;
      const strokeLines = () => {
        ctx.beginPath();
        for (let c = 0; c <= grid.cols; c++) {
          const x = gx + c * gw;
          ctx.moveTo(x, top);
          ctx.lineTo(x, bottom);
        }
        for (let r = 0; r <= grid.rows; r++) {
          const y = gy + r * gh;
          ctx.moveTo(left, y);
          ctx.lineTo(right, y);
        }
        ctx.stroke();
      };
      ctx.lineWidth = Math.max(1, cssScale * 2.2);
      ctx.strokeStyle = 'rgba(8, 20, 22, 0.55)';
      strokeLines();
      ctx.lineWidth = Math.max(1, cssScale * 1.1);
      ctx.strokeStyle = 'rgba(45, 212, 191, 0.95)';
      strokeLines();
      ctx.restore();
    }

    // Highlight the calibration box while measuring, dragging/resizing, or after selection.
    const shownBox = !isGenericMode ? (boxMode && dragRect ? dragRect : boxDragRect ?? calibratedBox) : null;
    if (shownBox && shownBox.width >= 2 && shownBox.height >= 2) {
      const bx = shownBox.x * sx;
      const by = shownBox.y * sy;
      const bw = shownBox.width * sx;
      const bh = shownBox.height * sy;
      ctx.save();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.lineWidth = Math.max(1.5, cssScale * 2);
      ctx.strokeStyle = '#f59e0b';
      ctx.strokeRect(bx, by, bw, bh);
      if (!boxMode) {
        drawCropHandles(ctx, bx, by, bw, bh, Math.max(7, cssScale * 8), '#f59e0b');
      }
      ctx.restore();
    }

    // Crop border + interactive resize handles.
    ctx.lineWidth = Math.max(1.5, cssScale * 2.5);
    ctx.strokeStyle = '#fffdf7';
    ctx.strokeRect(cx0 + 0.75, cy0 + 0.75, Math.max(0, cw - 1.5), Math.max(0, ch - 1.5));
    ctx.lineWidth = Math.max(1, cssScale * 1.2);
    ctx.strokeStyle = '#e0603c';
    ctx.strokeRect(cx0 + 0.75, cy0 + 0.75, Math.max(0, cw - 1.5), Math.max(0, ch - 1.5));
    drawCropHandles(ctx, cx0, cy0, cw, ch, Math.max(6, cssScale * 8), '#e0603c');
  }, [source, sourceViewport, crop, grid, dragRect, boxDragRect, boxMode, calibratedBox, sourceZoom, isGenericMode, showConfidence, confidenceInfo]);

  // Draw the zoomed loupe while measuring or after a measure box is selected.
  // Once a box exists it stays visible and frames the whole box plus surrounding context.
  useEffect(() => {
    const loupe = loupeCanvasRef.current;
    if (!loupe || !source || (!boxMode && !calibratedBox) || !cacheRef.current) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    const size = 272;
    loupe.width = size;
    loupe.height = size;

    const liveBox = boxMode && dragRect && dragRect.width >= 1 && dragRect.height >= 1 ? dragRect : null;
    const shown = liveBox ?? boxDragRect ?? calibratedBox;
    const focus = shown
      ? { x: shown.x + shown.width / 2, y: shown.y + shown.height / 2 }
      : hoverPoint;

    ctx.fillStyle = '#141d1f';
    ctx.fillRect(0, 0, size, size);
    if (!focus) {
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 12px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Hover over the image to zoom', size / 2, size / 2);
      return;
    }

    const minPixelSpan = Math.max(22, Math.min(64, Math.round(Math.max(grid.cellWidth, grid.cellHeight) * 2.6)));
    let span = minPixelSpan;
    if (shown) {
      // Include generous surrounding pattern so the user can see where the selected box sits.
      const pad = Math.max(8, Math.max(shown.width, shown.height) * 0.45);
      span = Math.max(minPixelSpan, Math.max(shown.width, shown.height) + pad * 2);
    }
    const view = Math.max(1, Math.min(span, source.width, source.height));
    const sx = clamp(Math.floor(focus.x - view / 2), 0, Math.max(0, source.width - view));
    const sy = clamp(Math.floor(focus.y - view / 2), 0, Math.max(0, source.height - view));
    const sw = Math.min(view, source.width - sx);
    const sh = Math.min(view, source.height - sy);

    ctx.imageSmoothingEnabled = view > size * 1.25;
    ctx.drawImage(cacheRef.current.canvas, sx, sy, sw, sh, 0, 0, size, size);

    const zx = size / sw;
    const zy = size / sh;

    // Show the live or selected amber calibration box inside the loupe.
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
      // Corner ticks make the selected area easy to locate in the wider context view.
      ctx.moveTo(bx, by + tick); ctx.lineTo(bx, by); ctx.lineTo(bx + tick, by);
      ctx.moveTo(bx + bw - tick, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + tick);
      ctx.moveTo(bx + bw, by + bh - tick); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw - tick, by + bh);
      ctx.moveTo(bx + tick, by + bh); ctx.lineTo(bx, by + bh); ctx.lineTo(bx, by + bh - tick);
      ctx.stroke();
      ctx.restore();
    }

    // Crisp crosshair at cursor position when the pointer is over the loupe view.
    if (hoverPoint) {
      const px = (hoverPoint.x - sx) * zx;
      const py = (hoverPoint.y - sy) * zy;
      if (px >= 0 && px <= size && py >= 0 && py <= size) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, size);
        ctx.moveTo(0, py);
        ctx.lineTo(size, py);
        ctx.stroke();
      }
    }
  }, [source, boxMode, calibratedBox, boxDragRect, hoverPoint, dragRect, grid.cellWidth, grid.cellHeight, soloView, loupePos !== null, loupeHidden]);

  /* ------------------------------ Result canvas ------------------------------ */

  useEffect(() => {
    const canvas = resultCanvasRef.current;
    if (!canvas || !analysis || !previewMetrics) return;
    const { cell, gutter, canvasWidth, canvasHeight } = previewMetrics;
    const maxBacking = 4096;
    const cssWidth = canvas.clientWidth || Math.max(canvasWidth, (resultViewport.width - 32) * resultZoom);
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

    // Inner grid lines.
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

    // Outer grid border.
    ctx.strokeStyle = '#1d2b2f';
    ctx.lineWidth = Math.max(2, Math.round(cell * 0.12));
    ctx.strokeRect(gutter + ctx.lineWidth / 2, gutter + ctx.lineWidth / 2, analysis.width * cell - ctx.lineWidth, analysis.height * cell - ctx.lineWidth);
    ctx.restore();

    // Row and column numbers in the label gutter.
    const fontSize = Math.max(8, Math.min(15, Math.round(cell * 0.42)));
    ctx.save();
    ctx.fillStyle = '#3c4b4e';
    ctx.font = `600 ${fontSize}px "DM Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < analysis.width; c++) {
      ctx.fillText(String(c + 1), gutter + (c + 0.5) * cell, gutter / 2);
    }
    for (let r = 0; r < analysis.height; r++) {
      ctx.fillText(String(r + 1), gutter / 2, gutter + (r + 0.5) * cell);
    }
    ctx.restore();
    ctx.restore();
  }, [analysis, previewMetrics, resultZoom, resultViewport.width, soloView, showFields]);

  /* ------------------------------ Source interactions ------------------------------ */

  const pointFromEvent = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = sourceCanvasRef.current;
    if (!canvas || !source) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clamp(((e.clientX - rect.left) / rect.width) * source.width, 0, source.width);
    const y = clamp(((e.clientY - rect.top) / rect.height) * source.height, 0, source.height);
    return { x, y };
  };

  const cropTolerance = (canvas: HTMLCanvasElement, img: RgbaImage) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = img.width / Math.max(1, rect.width);
    const scaleY = img.height / Math.max(1, rect.height);
    return 8 * Math.max(scaleX, scaleY);
  };

  const clampCropToImage = (rect: ImageCrop, img: RgbaImage): ImageCrop => {
    const x = clamp(Math.round(rect.x), 0, img.width - 1);
    const y = clamp(Math.round(rect.y), 0, img.height - 1);
    const width = clamp(Math.round(rect.width), 1, img.width - x);
    const height = clamp(Math.round(rect.height), 1, img.height - y);
    return { x, y, width, height };
  };

  const clampBoxToCrop = (rect: ImageCrop): ImageCrop => {
    const minW = Math.min(2, crop.width);
    const minH = Math.min(2, crop.height);
    const width = clamp(Math.round(rect.width), minW, crop.width);
    const height = clamp(Math.round(rect.height), minH, crop.height);
    const x = clamp(Math.round(rect.x), crop.x, crop.x + crop.width - width);
    const y = clamp(Math.round(rect.y), crop.y, crop.y + crop.height - height);
    return { x, y, width, height };
  };

  const sampleHexAt = (img: RgbaImage, x: number, y: number): string => {
    const px = clamp(Math.floor(x), 0, img.width - 1);
    const py = clamp(Math.floor(y), 0, img.height - 1);
    const i = (py * img.width + px) * 4;
    return rgbToHex(img.data[i] ?? 255, img.data[i + 1] ?? 255, img.data[i + 2] ?? 255);
  };

  const onSourcePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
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
    const p = pointFromEvent(e);
    if (!p) return;
    e.preventDefault();
    if (eyedropperMode) {
      const hex = sampleHexAt(source, p.x, p.y);
      setBackgroundMode('custom');
      setBgColor(hex);
      setEyedropperMode(false);
      setEyedropperHover(null);
      return;
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (boxMode) {
      setLoupeHidden(false);
      dragRef.current = { mode: 'box', startX: p.x, startY: p.y };
      updateDragRect({ x: p.x, y: p.y, width: 0, height: 0 });
      e.currentTarget.style.cursor = 'crosshair';
      return;
    }
    const tolerance = cropTolerance(e.currentTarget, source);
    // The selected measurement box can be moved or resized with its handles before crop controls.
    if (!e.shiftKey && !e.altKey && calibratedBox) {
      const boxHit = cropHandleAt(calibratedBox, p.x, p.y, tolerance);
      if (boxHit) {
        setLoupeHidden(false);
        dragRef.current =
          boxHit === 'move'
            ? { mode: 'box-move', startX: p.x, startY: p.y, original: calibratedBox }
            : { mode: 'box-resize', startX: p.x, startY: p.y, handle: boxHit, original: calibratedBox };
        updateBoxDragRect(calibratedBox);
        e.currentTarget.style.cursor = cursorForCropHit(boxHit);
        return;
      }
    }
    const fullImage = crop.x === 0 && crop.y === 0 && crop.width === source.width && crop.height === source.height;
    const hit = e.shiftKey || e.altKey ? null : cropHandleAt(crop, p.x, p.y, tolerance);
    // With the default full-image crop there is nothing to move — dragging inside draws a fresh crop.
    if (hit === 'move') {
      if (!fullImage) {
        dragRef.current = { mode: 'move', startX: p.x, startY: p.y, original: crop };
        updateDragRect(crop);
        e.currentTarget.style.cursor = 'move';
        return;
      }
    } else if (hit) {
      dragRef.current = { mode: 'resize', startX: p.x, startY: p.y, handle: hit, original: crop };
      updateDragRect(crop);
      e.currentTarget.style.cursor = cursorForCropHit(hit);
      return;
    }
    dragRef.current = { mode: 'draw', startX: p.x, startY: p.y };
    updateDragRect({ x: p.x, y: p.y, width: 0, height: 0 });
    e.currentTarget.style.cursor = 'crosshair';
  };

  const onSourcePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!source) return;
    const pan = panDragRef.current;
    if (pan && pan.pointerId === e.pointerId && sourceViewportRef.current) {
      sourceViewportRef.current.scrollLeft = pan.scrollLeft - (e.clientX - pan.startX);
      sourceViewportRef.current.scrollTop = pan.scrollTop - (e.clientY - pan.startY);
      e.currentTarget.style.cursor = 'grabbing';
      return;
    }
    const p = pointFromEvent(e);
    if (!p) return;
    if (eyedropperMode) {
      setEyedropperHover({ x: Math.floor(p.x), y: Math.floor(p.y), hex: sampleHexAt(source, p.x, p.y) });
      e.currentTarget.style.cursor = 'crosshair';
      return;
    }
    if (boxMode || calibratedBox) setHoverPoint(p);
    const state = dragRef.current;
    const tolerance = cropTolerance(e.currentTarget, source);
    if (!state) {
      if ((panMode || spaceDownRef.current) && sourceZoom > 1) {
        e.currentTarget.style.cursor = 'grab';
        return;
      }
      if (boxMode) {
        e.currentTarget.style.cursor = 'crosshair';
        return;
      }
      const boxHit = !e.shiftKey && !e.altKey && calibratedBox ? cropHandleAt(calibratedBox, p.x, p.y, tolerance) : null;
      e.currentTarget.style.cursor = cursorForCropHit(boxHit ?? cropHandleAt(crop, p.x, p.y, tolerance));
      return;
    }
    const bounds = { width: source.width, height: source.height };
    if (state.mode === 'draw' || state.mode === 'box') {
      const x = Math.floor(Math.min(state.startX, p.x));
      const y = Math.floor(Math.min(state.startY, p.y));
      const width = Math.max(1, Math.ceil(Math.abs(p.x - state.startX)));
      const height = Math.max(1, Math.ceil(Math.abs(p.y - state.startY)));
      updateDragRect({ x, y, width, height });
      return;
    }
    if (state.mode === 'box-move') {
      updateBoxDragRect(clampBoxToCrop(moveCrop(state.original, p.x - state.startX, p.y - state.startY, bounds)));
      e.currentTarget.style.cursor = 'move';
      return;
    }
    if (state.mode === 'box-resize') {
      updateBoxDragRect(clampBoxToCrop(resizeCrop(state.original, state.handle, p.x, p.y, bounds, 4)));
      e.currentTarget.style.cursor = cursorForCropHit(state.handle);
      return;
    }
    if (state.mode === 'move') {
      const next = moveCrop(state.original, p.x - state.startX, p.y - state.startY, bounds);
      updateDragRect(next);
      e.currentTarget.style.cursor = 'move';
      return;
    }
    const next = resizeCrop(state.original, state.handle, p.x, p.y, bounds, 4);
    updateDragRect(next);
    e.currentTarget.style.cursor = cursorForCropHit(state.handle);
  };

  const applySampleBox = useCallback(
    (box: ImageCrop, snap: boolean, colsInBox: number, rowsInBox: number) => {
      if (!source || !cropped) return;
      setLoupeHidden(false);
      const width = Math.max(2, box.width);
      const height = Math.max(2, box.height);
      const cols = Math.max(1, Math.min(200, Math.round(colsInBox)));
      const rows = Math.max(1, Math.min(200, Math.round(rowsInBox)));
      const refined = refineGridFromSampleBox(
        cropped,
        { x: box.x - crop.x, y: box.y - crop.y, width, height },
        { snap, cols, rows },
      );
      setCalibratedBox({ x: box.x, y: box.y, width, height });
      setBoxWasSnapped(refined.snapped);
      setGrid(refined.grid);
      setExcludeGridLines(true);
    },
    [source, cropped, crop.x, crop.y],
  );

  const updateBoxCounts = (patch: { cols?: number; rows?: number }) => {
    const cols = patch.cols !== undefined ? clamp(Math.round(patch.cols), 1, 200) : boxCols;
    const rows = patch.rows !== undefined ? clamp(Math.round(patch.rows), 1, 200) : boxRows;
    setBoxCols(cols);
    setBoxRows(rows);
    if (calibratedBox && !boxMode) applySampleBox(calibratedBox, snapMeasuredBox, cols, rows);
  };

  const onSourcePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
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
    dragRef.current = null;
    if (!state || !source) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (state.mode === 'box') {
      const rect = dragRectRef.current;
      updateDragRect(null);
      if (!rect || rect.width < 3 || rect.height < 3) return;
      applySampleBox(rect, snapMeasuredBox, boxCols, boxRows);
      setBoxMode(false);
      return;
    }
    if (state.mode === 'box-move' || state.mode === 'box-resize') {
      const rect = boxDragRectRef.current ?? state.original;
      updateBoxDragRect(null);
      applySampleBox(clampBoxToCrop(rect), snapMeasuredBox, boxCols, boxRows);
      return;
    }
    if (state.mode === 'draw') {
      const rect = dragRectRef.current;
      if (!rect || rect.width < 6 || rect.height < 6) {
        updateDragRect(null);
        return;
      }
      const next = clampCropToImage(rect, source);
      updateDragRect(null);
      setCalibratedBox(null);
      setBoxWasSnapped(false);
      setCrop(next);
      // Re-detect the grid for the newly cropped region right away.
      runDetect(source, next);
      return;
    }
    const rect = dragRectRef.current ?? state.original;
    const next = clampCropToImage(rect, source);
    updateDragRect(null);
    if (
      next.x === state.original.x &&
      next.y === state.original.y &&
      next.width === state.original.width &&
      next.height === state.original.height
    ) {
      return;
    }
    setCalibratedBox(null);
    setBoxWasSnapped(false);
    setCrop(next);
    runDetect(source, next);
  };

  const updateCropField = (patch: Partial<ImageCrop>) => {
    if (!source) return;
    let x = crop.x;
    let y = crop.y;
    let width = crop.width;
    let height = crop.height;
    if (patch.width !== undefined) width = clamp(Math.round(patch.width), 1, source.width - x);
    if (patch.height !== undefined) height = clamp(Math.round(patch.height), 1, source.height - y);
    if (patch.x !== undefined) x = clamp(Math.round(patch.x), 0, Math.max(0, source.width - width));
    if (patch.y !== undefined) y = clamp(Math.round(patch.y), 0, Math.max(0, source.height - height));
    const next: ImageCrop = { x, y, width, height };
    updateDragRect(null);
    setCalibratedBox(null);
    setBoxWasSnapped(false);
    setCrop(next);
    runDetect(source, next);
  };

  const handleAutoDetect = () => {
    if (!source) return;
    setCalibratedBox(null);
    setBoxWasSnapped(false);
    runDetect(source, crop, { autoCrop: false, updateSampling: true });
  };

  const handleTrimToGraphGrid = () => {
    if (!source || !graphGridMatch) return;
    updateDragRect(null);
    setCalibratedBox(null);
    setBoxWasSnapped(false);
    setCrop(graphGridMatch.crop);
    setGrid(graphGridMatch.grid);
    if (graphGridMatch.kind === 'lined-grid') setExcludeGridLines(true);
  };

  const handleFitToCrop = () => {
    if (!source) return;
    setCalibratedBox(null);
    setBoxWasSnapped(false);
    setGrid((g) => ({
      ...g,
      offsetX: 0,
      offsetY: 0,
      cellWidth: crop.width / Math.max(1, g.cols),
      cellHeight: crop.height / Math.max(1, g.rows),
    }));
  };

  const handleResetCrop = () => {
    if (!source) return;
    const full: ImageCrop = { x: 0, y: 0, width: source.width, height: source.height };
    updateDragRect(null);
    setCalibratedBox(null);
    setBoxWasSnapped(false);
    setCrop(full);
    runDetect(source, full, { autoCrop: false, updateSampling: false });
  };

  const setGridField = (key: keyof GridSpec, value: number) => {
    setGrid((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'cols') {
        const cols = clamp(Math.round(value), 1, 200);
        next.cols = cols;
        const available = crop.width - prev.offsetX;
        if (available > 0) next.cellWidth = available / cols;
      }
      if (key === 'rows') {
        const rows = clamp(Math.round(value), 1, 200);
        next.rows = rows;
        const available = crop.height - prev.offsetY;
        if (available > 0) next.cellHeight = available / rows;
      }
      return next;
    });
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void loadFile(file);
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

  const submit = () => {
    if (!analysis || gaugeDraftError(gaugeDraft)) return;
    setVisibleSubmitError(submitError ?? null);
    void onSubmit({
      width: analysis.width,
      height: analysis.height,
      palette: analysis.palette.map((c) => ({ ...c })),
      cells: analysis.cells,
      symbolRows: analysis.symbolRows,
      grid: analysis.grid,
      background: analysis.background,
      gauge: parseGaugeDraft(gaugeDraft),
    });
  };

  const backgroundSwatch =
    backgroundMode === 'auto' ? analysis?.background : backgroundMode === 'custom' ? bgColor : null;
  const gaugeError = gaugeDraftError(gaugeDraft);
  const canSubmit = Boolean(analysis) && !pending && !loadingFile && !gaugeError;
  const zeroStitches = Boolean(analysis && analysis.stats.filledCells === 0);
  const analysisError = analysisState && !analysisState.ok ? analysisState.error : null;
  const shownError = fileError ?? analysisError ?? visibleSubmitError;
  const sourceFitWidth =
    source && sourceViewport.width > 0 && sourceViewport.height > 0
      ? Math.min(sourceViewport.width, sourceViewport.height * (source.width / source.height))
      : null;
  const resultFitWidth =
    previewMetrics && resultViewport.width > 32 && resultViewport.height > 32
      ? Math.min(
          resultViewport.width - 32,
          (resultViewport.height - 32) * (previewMetrics.canvasWidth / previewMetrics.canvasHeight),
        )
      : null;
  const loupeBox =
    boxMode && dragRect && dragRect.width >= 1 && dragRect.height >= 1
      ? dragRect
      : boxDragRect ?? calibratedBox;
  const loupeAnchorX = loupeBox ? loupeBox.x + loupeBox.width / 2 : hoverPoint?.x ?? (source ? source.width : 0);
  const tileLoops =
    tileInfo && analysis
      ? {
          x: Math.max(1, Math.floor(analysis.width / Math.max(1, tileInfo.periodX))),
          y: Math.max(1, Math.floor(analysis.height / Math.max(1, tileInfo.periodY))),
        }
      : null;
  const loupeVisible = Boolean(source) && (boxMode || Boolean(calibratedBox)) && soloView !== 'result' && !loupeHidden;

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
    if (!loupeVisible) return;
    const onResize = () => {
      setLoupePos((prev) => {
        if (!prev) return prev;
        const lw = loupeWindowRef.current?.offsetWidth || 278;
        const lh = loupeWindowRef.current?.offsetHeight || 334;
        return {
          x: clamp(prev.x, 8, Math.max(8, window.innerWidth - lw - 8)),
          y: clamp(prev.y, 8, Math.max(8, window.innerHeight - lh - 8)),
        };
      });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [loupeVisible]);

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

  const onResultPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = resultCanvasRef.current;
    if (!canvas || !analysis || !previewMetrics) return;
    const rect = canvas.getBoundingClientRect();
    const scaleX = previewMetrics.canvasWidth / Math.max(1, rect.width);
    const scaleY = previewMetrics.canvasHeight / Math.max(1, rect.height);
    const cx = (e.clientX - rect.left) * scaleX - previewMetrics.gutter;
    const cy = (e.clientY - rect.top) * scaleY - previewMetrics.gutter;
    const col = Math.floor(cx / previewMetrics.cell);
    const row = Math.floor(cy / previewMetrics.cell);
    if (col < 0 || col >= analysis.width || row < 0 || row >= analysis.height) {
      setResultHoverCell(null);
      return;
    }
    const idx = analysis.cells[row]?.[col] ?? -1;
    const color = idx >= 0 && analysis.palette[idx] ? analysis.palette[idx]! : null;
    setResultHoverCell({ row: row + 1, col: col + 1, color });
  };

  const mergePaletteColor = (fromHexRaw: string, toHexRaw: string) => {
    const from = fromHexRaw.toLowerCase();
    const to = toHexRaw.toLowerCase();
    if (!from || !to || from === to) return;
    setDeletedColors((prev) => prev.filter((h) => h.toLowerCase() !== from));
    setColorMerges((prev) => {
      const next = { ...prev };
      for (const [key, value] of Object.entries(next)) {
        if (value.toLowerCase() === from) next[key] = to;
      }
      next[from] = to;
      return next;
    });
    setMergeTargets((prev) => {
      const next = { ...prev };
      delete next[from];
      return next;
    });
  };

  const deletePaletteColor = (hexRaw: string) => {
    const hex = hexRaw.toLowerCase();
    setColorMerges((prev) => {
      const next = { ...prev };
      delete next[hex];
      return next;
    });
    setDeletedColors((prev) => (prev.includes(hex) ? prev : [...prev, hex]));
    setMergeTargets((prev) => {
      const next = { ...prev };
      delete next[hex];
      return next;
    });
  };

  const resetPaletteEdits = () => {
    setColorMerges({});
    setDeletedColors([]);
    setMergeTargets({});
  };

  /* --------------------------------- Render --------------------------------- */

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative"
    >
      {source && draggingFile && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl border-2 border-dashed border-teal bg-cream/85 backdrop-blur-[2px]">
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-teal/40 bg-white px-6 py-4 shadow-pop">
            <Upload className="h-6 w-6 text-teal" />
            <span className="text-sm font-semibold text-ink">Drop image or SVG to replace</span>
          </div>
        </div>
      )}

      {header && <div className="px-5 pt-5 sm:px-6 sm:pt-6">{header}</div>}

      <div
        className={cn(
          'grid gap-0',
          source && showFields && 'lg:grid-cols-[minmax(0,1fr)_396px] xl:grid-cols-[minmax(0,1fr)_420px] 2xl:grid-cols-[minmax(0,1fr)_440px]',
        )}
      >
      {/* Left: source + quantized preview */}
      <div className={cn('min-w-0 p-5 sm:p-6', source && showFields && 'border-b border-line lg:border-r lg:border-b-0')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="label mb-0 flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-cream">1</span>
            Upload &amp; frame the artwork
          </div>
          {source && (
            <div className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-line bg-white/85 p-1 shadow-[0_1px_2px_rgba(29,43,47,0.04)]">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-semibold whitespace-nowrap text-ink transition hover:bg-paper/80 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5 text-ink-soft" />
                Replace
              </button>
              <button
                type="button"
                onClick={clearSource}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-semibold whitespace-nowrap text-ink-soft transition hover:bg-coral-soft hover:text-coral-dark cursor-pointer"
                title="Clear current image and return to upload"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
              <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line-strong/70" />
              <button
                type="button"
                onClick={() => setShowFields((v) => !v)}
                aria-pressed={showFields}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-semibold whitespace-nowrap transition cursor-pointer',
                  showFields ? 'bg-ink text-cream' : 'text-ink hover:bg-paper/80',
                )}
                title={showFields ? 'Hide tuning fields and expand the previews' : 'Show tuning fields'}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {showFields ? 'Hide fields' : 'Tune fields'}
              </button>
            </div>
          )}
        </div>
        <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif,image/svg+xml,.svg" className="hidden" onChange={handleFileInput} />

        {!source ? (
          <>
          <div
            className={cn(
              'mt-4 flex min-h-[340px] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors duration-150',
              draggingFile ? 'border-teal bg-teal-soft/55' : 'border-line-strong bg-paper/45 hover:border-coral/50 hover:bg-white/75',
            )}
          >
            {loadingFile ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-coral" />
                <p className="mt-3 text-sm font-semibold text-ink">Reading image…</p>
              </>
            ) : (
              <>
                {/* Inline schematic illustrating single unified grid import */}
                <div className="mb-5 flex items-center gap-4" aria-hidden="true">
                  <div className="flex h-16 w-20 items-center justify-center rounded-xl border border-line-strong bg-white shadow-soft">
                    <svg viewBox="0 0 64 48" className="h-11 w-14">
                      <rect x="6" y="6" width="52" height="36" rx="4" fill="#fbe6dc" stroke="#e0603c" strokeWidth="2" />
                      <path d="M18 32 L28 18 L38 28 L44 21 L52 32 Z" fill="#e0603c" opacity="0.7" />
                      <circle cx="22" cy="15" r="4" fill="#f5c95b" />
                    </svg>
                  </div>
                  <ArrowRight className="h-4 w-4 text-ink-soft/60" />
                  <div className="flex h-16 w-20 items-center justify-center rounded-xl border border-ink/25 bg-white shadow-soft">
                    <svg viewBox="0 0 64 48" className="h-11 w-14">
                      <g stroke="#d2c4a9" strokeWidth="0.9">
                        <rect x="6" y="6" width="52" height="36" fill="#fffcf5" />
                        <line x1="19" y1="6" x2="19" y2="42" />
                        <line x1="32" y1="6" x2="32" y2="42" />
                        <line x1="45" y1="6" x2="45" y2="42" />
                        <line x1="6" y1="18" x2="58" y2="18" />
                        <line x1="6" y1="30" x2="58" y2="30" />
                      </g>
                      <rect x="19" y="18" width="13" height="12" fill="#e0603c" />
                      <rect x="32" y="18" width="13" height="12" fill="#22736c" />
                      <rect x="19" y="6" width="13" height="12" fill="#f5c95b" />
                      <rect x="32" y="30" width="13" height="12" fill="#1d2b2f" />
                    </svg>
                  </div>
                </div>

                <h3 className="font-display text-xl font-semibold text-ink sm:text-2xl">
                  Drop a single mockup image or SVG
                </h3>
                <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-soft">
                  Maps one motif, photo, or Stitch Fiddle SVG onto a single editable stitch grid. Paste from clipboard with{' '}
                  <kbd className="rounded border border-line-strong bg-white px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                    ⌘/Ctrl+V
                  </kbd>
                  .
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-primary px-5 py-2.5 text-[13.5px]">
                    <ImageIcon className="h-4 w-4" />
                    Choose image or SVG
                  </button>
                  {onTransferToMultiPart && (
                    <span className="text-[11.5px] text-ink-soft">
                      Multi-panel mockup? We&apos;ll spot it automatically.
                    </span>
                  )}
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 border-t border-line/80 pt-4 text-[11.5px] text-ink-soft">
                  <span>01. Upload or paste</span>
                  <span aria-hidden="true">→</span>
                  <span>02. Tune grid &amp; palette</span>
                  <span aria-hidden="true">→</span>
                  <span>03. Save as 1 chart</span>
                </div>
                <p className="mt-2 text-[11px] text-ink-soft/75">PNG, JPG, WebP, GIF, SVG · processed locally · max 30 MB</p>
              </>
            )}
          </div>
          {!loadingFile && (
            <ul className="mt-4 grid gap-2.5 border-t border-line/70 pt-4 text-[12px] text-ink-soft sm:grid-cols-2 lg:grid-cols-3">
              {[
                'Import Stitch Fiddle SVG exports directly with exact Grid layers and empty cells.',
                'Crop to a single motif or cuff, or switch to Multi-part for stacked panels.',
                'Auto-detected grid pitch, majority vs center sampling, and live palette editing.',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.5} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          )}
          {shownError && (
            <p className="mt-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
          )}
        </>
        ) : (
          <div className="mt-3 space-y-3.5">
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-soft">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-coral" />
              <span className="max-w-[220px] truncate font-semibold text-ink">{fileName}</span>
              <span aria-hidden="true" className="text-ink-soft/40">·</span>
              <span className="tabular-nums">
                {source.width}×{source.height}px
              </span>
              <span aria-hidden="true" className="text-ink-soft/40">·</span>
              <span className="tabular-nums">
                crop {crop.width}×{crop.height} @ ({crop.x}, {crop.y})
              </span>
              {onTransferToMultiPart && !isSvgSource && (
                <>
                  <span aria-hidden="true" className="text-ink-soft/40">·</span>
                  <button
                    type="button"
                    onClick={handleTransferToMultiPart}
                    className="inline-flex items-center gap-1 font-semibold text-teal transition hover:text-teal-dark hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    title="Transfer this image to Multi-part import to split and align separate regions"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Split in multi-part
                  </button>
                </>
              )}
            </div>

            {multiPartAssessment?.recommended && !dismissedMultiPart && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal/35 bg-teal-soft/55 px-3.5 py-2.5 text-[12px] text-ink">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 font-semibold text-ink">
                    <Layers className="h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.3} />
                    <span>Better fit for multi-part import</span>
                  </div>
                  <p className="text-[11.5px] leading-snug text-ink-soft">{multiPartAssessment.summary}</p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-soft tabular-nums">
                    {multiPartAssessment.parts.map((part, idx) => (
                      <span key={`${part.label}-${idx}`} className="inline-flex items-center gap-1">
                        {idx > 0 && <span aria-hidden="true" className="text-ink-soft/40">·</span>}
                        <span className="font-medium text-ink">{part.label}</span>
                        <span>
                          ({part.cols}×{part.rows})
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleTransferToMultiPart}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-ink px-3 text-[11.5px] font-semibold text-cream shadow-[0_1px_2px_rgba(10,21,23,0.2)] transition hover:bg-forest whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Transfer to multi-part import
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.4} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedMultiPart(true)}
                    className="inline-flex h-8 items-center rounded-lg border border-line bg-white/80 px-2.5 text-[11.5px] font-semibold text-ink-soft transition hover:bg-white hover:text-ink whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Keep single chart
                  </button>
                </div>
              </div>
            )}

            {/* Unified canvas tool dock */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-paper/75 p-1.5">
                <button
                  type="button"
                  onClick={handleAutoDetect}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-ink px-2.5 text-[11.5px] font-semibold whitespace-nowrap text-cream shadow-[0_1px_2px_rgba(10,21,23,0.2)] transition hover:bg-forest cursor-pointer"
                  title="Automatically detect grid lines and stitch count"
                >
                  <ScanSearch className="h-3.5 w-3.5" />
                  Auto-detect grid
                </button>
                <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-line-strong/70 sm:inline-block" />
                <button
                  type="button"
                  onClick={() => {
                    const next = !boxMode;
                    setBoxMode(next);
                    setEyedropperMode(false);
                    setPanMode(false);
                    setHoverPoint(null);
                    if (next) setLoupeHidden(false);
                  }}
                  aria-pressed={boxMode}
                  className={cn(
                    'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-semibold whitespace-nowrap transition cursor-pointer',
                    boxMode
                      ? 'border-amber-500 bg-amber-500 text-white shadow-[0_1px_2px_rgba(245,158,11,0.3)]'
                      : 'border-transparent bg-white/80 text-ink hover:border-line hover:bg-white',
                  )}
                  title="Drag a box spanning several cells, then enter how many columns and rows it covers to calibrate the grid"
                >
                  <Grid3x3 className="h-3.5 w-3.5" />
                  {boxMode ? 'Cancel box' : 'Measure area'}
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
                    'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-semibold whitespace-nowrap transition cursor-pointer',
                    eyedropperMode
                      ? 'border-teal bg-teal text-white shadow-[0_1px_2px_rgba(34,115,108,0.28)]'
                      : 'border-transparent bg-white/80 text-ink hover:border-line hover:bg-white',
                  )}
                  title="Click any pixel in the source image to remove that color as background"
                >
                  <Pipette className="h-3.5 w-3.5" />
                  {eyedropperMode ? 'Cancel pick' : 'Pick bg color'}
                </button>
                <span aria-hidden="true" className="mx-0.5 hidden h-4 w-px bg-line-strong/70 sm:inline-block" />
                <button
                  type="button"
                  onClick={handleFitToCrop}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-transparent bg-white/80 px-2.5 text-[11.5px] font-semibold whitespace-nowrap text-ink transition hover:border-line hover:bg-white cursor-pointer"
                  title="Stretch current columns & rows evenly across the crop"
                >
                  <Grid3x3 className="h-3.5 w-3.5 text-ink-soft" />
                  Fit cells
                </button>
                <button
                  type="button"
                  onClick={handleResetCrop}
                  disabled={crop.x === 0 && crop.y === 0 && crop.width === source.width && crop.height === source.height}
                  className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-transparent bg-white/80 px-2.5 text-[11.5px] font-semibold whitespace-nowrap text-ink transition hover:border-line hover:bg-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  title="Reset crop to full image"
                >
                  <Crop className="h-3.5 w-3.5 text-ink-soft" />
                  Reset crop
                </button>

                <div className="ml-auto flex shrink-0 items-center gap-1.5">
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
                        'inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition cursor-pointer',
                        panMode
                          ? 'border-teal bg-teal text-white shadow-[0_1px_2px_rgba(34,115,108,0.28)]'
                          : 'border-line bg-white/85 text-ink-soft hover:text-ink hover:bg-white',
                      )}
                      title="Pan zoomed source image (or hold Space / middle-drag)"
                    >
                      <Hand className="h-3.5 w-3.5" />
                      Pan
                    </button>
                  )}
                  <div className="inline-flex h-7 items-center gap-0.5 rounded-lg border border-line bg-white/85 px-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSourceZoom((z) => {
                          const next = Math.max(1, Math.round((z === 1.5 ? 1 : z > 2 ? z - 1 : z - 0.5) * 10) / 10);
                          if (next <= 1) setPanMode(false);
                          return next;
                        });
                      }}
                      disabled={sourceZoom <= 1}
                      className="flex h-5 w-5 items-center justify-center rounded text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      aria-label="Zoom out source image"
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
                      aria-label="Zoom in source image"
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
                    ? 'Click any background pixel on the source image to set it as empty · Esc cancels'
                    : boxMode
                      ? `Drag a box over ${boxCols}×${boxRows} cells to measure grid spacing · Esc cancels`
                      : panMode
                        ? 'Drag anywhere on the source image to scroll · Esc exits pan mode'
                        : calibratedBox
                          ? `Ref ${Math.round(calibratedBox.width)}×${Math.round(calibratedBox.height)} px = ${boxCols}×${boxRows} cells${boxWasSnapped ? ` → snapped ${round2(grid.cellWidth)}×${round2(grid.cellHeight)} px/cell` : ''} → ${grid.cols}×${grid.rows} grid · drag amber handles to fine-tune`
                          : 'Drag crop handles to frame · Shift-drag draws new crop · ⌘/Ctrl+wheel zooms'}
                </span>
                {(eyedropperMode || boxMode || panMode) && (
                  <button
                    type="button"
                    onClick={() => {
                      setEyedropperMode(false);
                      setEyedropperHover(null);
                      setBoxMode(false);
                      setPanMode(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-black/15 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-ink transition hover:bg-paper cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                    Done
                  </button>
                )}
              </div>
            </div>

            <div className={cn('grid gap-4', soloView ? 'grid-cols-1' : 'lg:grid-cols-2')}>
              {soloView !== 'result' && (
              <div className="flex min-w-0 flex-col">
                <div className="mb-2 flex min-h-[22px] items-center justify-between gap-2">
                  <div className="label mb-0">Source image</div>
                  <div className="flex items-center gap-2">
                    <span className="hidden text-[10.5px] font-medium text-ink-soft sm:inline">
                      {eyedropperMode ? 'Click a background pixel to sample' : 'Drag edges & crop handles · ⌘/Ctrl+wheel zooms'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSoloView((v) => (v === 'source' ? null : 'source'))}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/85 px-2 py-1 text-[10.5px] font-semibold text-ink-soft transition hover:border-teal/50 hover:text-teal-dark cursor-pointer"
                      title={soloView === 'source' ? 'Show source and quantized preview together' : 'Show only the source image'}
                    >
                      {soloView === 'source' ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                      {soloView === 'source' ? 'Show both' : 'Source only'}
                    </button>
                  </div>
                </div>
                <div ref={sourceStageRef} className="relative flex h-[min(68vh,760px)] min-h-[360px] flex-col overflow-hidden rounded-2xl border border-line bg-[#1a2426] p-1.5 shadow-soft">
                  {eyedropperMode && (
                    <div className="pointer-events-none absolute top-3 left-3 z-10 flex items-center gap-2 rounded-full border border-white/15 bg-[#141d1f]/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg">
                      <span
                        className="h-3.5 w-3.5 rounded-full ring-1 ring-white/40"
                        style={{ background: eyedropperHover?.hex ?? bgColor }}
                      />
                      <span className="font-mono">{eyedropperHover ? `${eyedropperHover.hex} @ (${eyedropperHover.x}, ${eyedropperHover.y})` : 'Click pixel · Esc cancels'}</span>
                    </div>
                  )}
                  <div
                    ref={sourceViewportRef}
                    className={cn('thin-scroll flex-1 rounded-xl', sourceZoom === 1 ? 'flex items-center justify-center overflow-hidden' : 'overflow-auto')}
                  >
                    <canvas
                      ref={sourceCanvasRef}
                      onPointerDown={onSourcePointerDown}
                      onPointerMove={onSourcePointerMove}
                      onPointerUp={onSourcePointerUp}
                      onPointerCancel={onSourcePointerUp}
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
                      className="block h-auto max-w-none cursor-crosshair touch-none rounded-xl select-none"
                      aria-label="Source image with grid overlay — drag outside the crop to draw a new region, drag inside to move it, or drag handles to resize"
                    />
                  </div>
                </div>
              </div>
              )}

              {soloView !== 'source' && (
              <div className="flex min-w-0 flex-col">
                <div className="mb-2 flex min-h-[22px] flex-wrap items-center justify-between gap-2">
                  <div className="label mb-0 flex items-center gap-2">
                    <Sparkles className="h-3.5 w-3.5 text-coral" />
                    Quantized preview
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {resultHoverCell ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-ink ring-1 ring-line tabular-nums">
                        {resultHoverCell.color ? (
                          <span className="h-2.5 w-2.5 rounded-sm ring-1 ring-black/15" style={{ background: resultHoverCell.color.hex }} />
                        ) : null}
                        R{resultHoverCell.row} C{resultHoverCell.col} ·{' '}
                        {resultHoverCell.color ? `${resultHoverCell.color.name} (${resultHoverCell.color.symbol})` : 'Empty'}
                      </span>
                    ) : analysis ? (
                      <span className="rounded-full bg-ink/6 px-2.5 py-1 text-[11px] font-semibold text-ink-soft tabular-nums">
                        {analysis.width}×{analysis.height} · {analysis.stats.filledCells} stitches · {analysis.palette.length} colors
                      </span>
                    ) : null}
                    <div className="inline-flex items-center gap-0.5 rounded-lg border border-line bg-white/85 px-1 py-0.5">
                      <button
                        type="button"
                        onClick={() => setResultZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}
                        disabled={resultZoom <= 1}
                        className="flex h-5 w-5 items-center justify-center rounded text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        aria-label="Zoom out quantized preview"
                      >
                        <ZoomOut className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setResultZoom(1)}
                        className="min-w-[34px] rounded px-1 text-[10px] font-semibold text-ink tabular-nums hover:bg-paper cursor-pointer"
                        title="Reset quantized preview zoom"
                      >
                        {resultZoom === 1 ? 'Fit' : `${Math.round(resultZoom * 100)}%`}
                      </button>
                      <button
                        type="button"
                        onClick={() => setResultZoom((z) => Math.min(4, Math.round((z + 0.5) * 10) / 10))}
                        disabled={resultZoom >= 4}
                        className="flex h-5 w-5 items-center justify-center rounded text-ink-soft transition hover:bg-paper hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        aria-label="Zoom in quantized preview"
                      >
                        <ZoomIn className="h-3 w-3" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSoloView((v) => (v === 'result' ? null : 'result'))}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-white/85 px-2 py-1 text-[10.5px] font-semibold text-ink-soft transition hover:border-teal/50 hover:text-teal-dark cursor-pointer"
                      title={soloView === 'result' ? 'Show source and quantized preview together' : 'Show only the quantized preview'}
                    >
                      {soloView === 'result' ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                      {soloView === 'result' ? 'Show both' : 'Quantized only'}
                    </button>
                  </div>
                </div>
                <div
                  ref={resultViewportRef}
                  className={cn(
                    'editor-bg thin-scroll min-h-[360px] rounded-2xl border border-line p-4',
                    resultZoom === 1 ? 'flex items-center justify-center overflow-hidden' : 'overflow-auto',
                    soloView === 'result' ? 'h-[min(78vh,900px)]' : 'h-[min(68vh,760px)]',
                  )}
                >
                  {analysis ? (
                    <canvas
                      ref={resultCanvasRef}
                      onPointerMove={onResultPointerMove}
                      onPointerLeave={() => setResultHoverCell(null)}
                      className="mx-auto block h-auto max-w-none rounded-md shadow-[0_8px_24px_-10px_rgba(29,43,47,0.45)]"
                      style={
                        previewMetrics
                          ? {
                              width:
                                resultZoom === 1
                                  ? `min(100%, calc((${soloView === 'result' ? 'min(78vh, 900px)' : 'min(68vh, 760px)'} - 40px) * ${previewMetrics.canvasWidth / previewMetrics.canvasHeight}))`
                                  : resultFitWidth
                                    ? `${resultFitWidth * resultZoom}px`
                                    : `${resultZoom * 100}%`,
                            }
                          : undefined
                      }
                      aria-label="Quantized grid preview with grid lines and row/column numbers"
                    />
                  ) : (
                    <p className="max-w-xs px-4 py-6 text-center text-[12px] leading-relaxed text-ink-soft">
                      {analysisError ?? 'Adjust the grid so the preview can be computed.'}
                    </p>
                  )}
                </div>
              </div>
              )}
            </div>
            {zeroStitches && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-butter bg-butter-soft/75 px-3 py-2 text-[11.5px] text-ink">
                <span className="font-medium">
                  Every cell came out empty. If background removal swallowed the artwork, try a tighter tolerance or “Keep background”.
                </span>
                <button
                  type="button"
                  onClick={() => setBackgroundMode('keep')}
                  className="shrink-0 rounded-lg border border-ink/20 bg-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap text-ink transition hover:border-ink cursor-pointer"
                >
                  Keep background
                </button>
              </div>
            )}
            {boxMode && (
              <div className="flex flex-wrap items-end gap-3 rounded-xl border border-amber-400/60 bg-amber-50/90 px-3 py-2.5">
                <div className="min-w-[170px] flex-1">
                  <div className="text-[11px] font-semibold text-amber-950">Measure a grid area</div>
                  <div className="mt-0.5 text-[10.5px] text-amber-900/85">
                    Drag a box across a large block of cells, then enter how many columns and rows it spans.
                  </div>
                </div>
                <div className="w-28">
                  <NumericField label="Cols in box" value={boxCols} min={1} max={200} integer onCommit={(v) => updateBoxCounts({ cols: v })} />
                </div>
                <div className="w-28">
                  <NumericField label="Rows in box" value={boxRows} min={1} max={200} integer onCommit={(v) => updateBoxCounts({ rows: v })} />
                </div>
                <label className="inline-flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap text-amber-900 select-none">
                  <input
                    type="checkbox"
                    checked={snapMeasuredBox}
                    onChange={(e) => setSnapMeasuredBox(e.target.checked)}
                    className="h-3.5 w-3.5 accent-amber-600"
                  />
                  Snap edges
                </label>
              </div>
            )}
            {calibratedBox && !boxMode && (
              <div className="flex flex-wrap items-end gap-3 rounded-xl border border-amber-400/50 bg-amber-50/80 px-3 py-2.5">
                <div className="min-w-[170px] flex-1">
                  <div className="text-[11px] font-semibold text-amber-950">
                    Selected reference box <span className="font-normal text-amber-800/80">· drag inside to move, drag handles to resize</span>
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-amber-900/80 tabular-nums">
                    {Math.round(calibratedBox.width)}×{Math.round(calibratedBox.height)} px · {boxCols}×{boxRows} cells ·{' '}
                    {round2(grid.cellWidth)}×{round2(grid.cellHeight)} px/cell · grid {grid.cols}×{grid.rows}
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
                <div className="w-28 shrink-0">
                  <NumericField label="Cols in box" value={boxCols} min={1} max={200} integer onCommit={(v) => updateBoxCounts({ cols: v })} />
                </div>
                <div className="w-28 shrink-0">
                  <NumericField label="Rows in box" value={boxRows} min={1} max={200} integer onCommit={(v) => updateBoxCounts({ rows: v })} />
                </div>
                <label className="inline-flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap text-amber-900 select-none">
                  <input
                    type="checkbox"
                    checked={snapMeasuredBox}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setSnapMeasuredBox(next);
                      applySampleBox(calibratedBox, next, boxCols, boxRows);
                    }}
                    className="h-3.5 w-3.5 accent-amber-600"
                  />
                  Snap edges
                </label>
              </div>
            )}
            {!isGenericMode && graphGridMatch && graphGridMatch.isGraphGrid && (() => {
              const marginsAlreadyTrimmed =
                crop.x === graphGridMatch.crop.x &&
                crop.y === graphGridMatch.crop.y &&
                crop.width === graphGridMatch.crop.width &&
                crop.height === graphGridMatch.crop.height;
              const polarityText =
                graphGridMatch.kind === 'lined-grid'
                  ? graphGridMatch.linePolarity === 'dark'
                    ? 'dark grid lines'
                    : graphGridMatch.linePolarity === 'light'
                      ? 'light grid lines'
                      : 'grid lines'
                  : 'crisp square blocks';
              return (
                <div className="space-y-2 rounded-xl border border-teal/30 bg-teal-soft/55 px-3 py-2 text-[11.5px] text-ink">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Grid3x3 className="h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.3} />
                      <span className="truncate">
                        <strong className="font-semibold">Graph grid matched</strong> · {graphGridMatch.grid.cols}×{graphGridMatch.grid.rows} squares{' '}
                        <span className="text-ink-soft">
                          ({polarityText}
                          {marginsAlreadyTrimmed && graphGridMatch.hasMargins ? ' · margins trimmed' : ''}
                          {graphGridMatch.stats.hasSymbols ? ' · symbols ignored' : ''})
                        </span>
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {!marginsAlreadyTrimmed && graphGridMatch.hasMargins && (
                        <button
                          type="button"
                          onClick={handleTrimToGraphGrid}
                          className="rounded-lg border border-teal/35 bg-white/80 px-2 py-1 text-[11px] font-semibold text-teal transition hover:bg-white cursor-pointer"
                        >
                          Trim margins
                        </button>
                      )}
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/75 px-2 py-1 text-[11px] font-semibold text-ink select-none hover:bg-white">
                        <input
                          type="checkbox"
                          checked={excludeGridLines}
                          onChange={(e) => setExcludeGridLines(e.target.checked)}
                          className="h-3.5 w-3.5 accent-[#0f766e]"
                        />
                        Ignore grid lines
                      </label>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 border-t border-teal/15 pt-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/75 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                      <input
                        type="checkbox"
                        checked={bandAware}
                        onChange={(e) => setBandAware(e.target.checked)}
                        className="h-3 w-3 accent-[#0f766e]"
                      />
                      Align shifted bands
                      {shiftedBandCount > 0 && <span className="rounded bg-teal/15 px-1 text-[10px] text-teal tabular-nums">{shiftedBandCount}</span>}
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/75 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                      <input
                        type="checkbox"
                        checked={cleanSpecks}
                        onChange={(e) => setCleanSpecks(e.target.checked)}
                        className="h-3 w-3 accent-[#0f766e]"
                      />
                      Clean stray specks
                      {cleanedCells > 0 && <span className="rounded bg-teal/15 px-1 text-[10px] text-teal tabular-nums">{cleanedCells}</span>}
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white/75 px-2 py-1 text-[10.5px] font-semibold text-ink select-none hover:bg-white">
                      <input
                        type="checkbox"
                        checked={showConfidence}
                        onChange={(e) => setShowConfidence(e.target.checked)}
                        className="h-3 w-3 accent-rose-600"
                      />
                      Highlight noisy cells
                      {confidenceInfo && confidenceInfo.lowCount > 0 && (
                        <span className="rounded bg-rose-500/15 px-1 text-[10px] text-rose-700 tabular-nums">{confidenceInfo.lowCount}</span>
                      )}
                    </label>
                  </div>
                </div>
              );
            })()}
            <div className="grid gap-3 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] xl:items-end">
              <div className={cn('space-y-1.5 rounded-xl border border-line bg-paper/60 px-3 py-2.5', effectivePaletteMode === 'existing' && 'opacity-50')}>
                <div className="flex items-center gap-2.5">
                  <label htmlFor="import-image-clarity" className="shrink-0 text-[11px] font-semibold tracking-wide text-ink-soft uppercase">
                    Image clarity
                  </label>
                  <input
                    id="import-image-clarity"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={clarity}
                    disabled={effectivePaletteMode === 'existing'}
                    onChange={(e) => setClarity(Number(e.target.value))}
                    className="h-4 min-w-[90px] flex-1 accent-[#0f766e] disabled:cursor-not-allowed"
                  />
                  <span className="w-10 shrink-0 rounded-full bg-white px-1.5 py-0.5 text-center font-mono text-[10.5px] font-semibold text-ink tabular-nums">
                    {clarity}%
                  </span>
                </div>
                <p className="text-[10.5px] leading-snug text-ink-soft">
                  Merges small gradients &amp; near-identical shades so noisy cells don’t split into extra colors.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <NumericField label="Crop X" value={crop.x} min={0} max={Math.max(0, source.width - crop.width)} integer suffix="px" onCommit={(v) => updateCropField({ x: v })} />
                <NumericField label="Crop Y" value={crop.y} min={0} max={Math.max(0, source.height - crop.height)} integer suffix="px" onCommit={(v) => updateCropField({ y: v })} />
                <NumericField label="Crop W" value={crop.width} min={1} max={source.width} integer suffix="px" onCommit={(v) => updateCropField({ width: v })} />
                <NumericField label="Crop H" value={crop.height} min={1} max={source.height} integer suffix="px" onCommit={(v) => updateCropField({ height: v })} />
              </div>
            </div>
            {analysis && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-teal/25 bg-teal-soft/35 px-3 py-2">
                <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap text-ink select-none">
                  <input
                    type="checkbox"
                    checked={snapToTile}
                    onChange={(e) => setSnapToTile(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#0f766e]"
                  />
                  <Repeat2 className="h-3.5 w-3.5 text-teal" />
                  Loop repeating pattern
                </label>
                {tileInfo && tileLoops ? (
                  <>
                    <span className="shrink-0 rounded-full bg-white/75 px-2 py-0.5 font-mono text-[10px] font-semibold text-teal tabular-nums ring-1 ring-teal/20 whitespace-nowrap">
                      {tileLoops.x > 1 && tileLoops.y > 1
                        ? `${tileInfo.periodX}×${tileInfo.periodY} cell loop · ${tileLoops.x}×${tileLoops.y} repeats`
                        : tileLoops.x > 1
                          ? `${tileInfo.periodX} cell horizontal loop · ${tileLoops.x} repeats`
                          : tileLoops.y > 1
                            ? `${tileInfo.periodY} row vertical loop · ${tileLoops.y} repeats`
                            : `${tileInfo.periodX}×${tileInfo.periodY} cell repeat`}
                      {' · '}
                      {Math.round(tileInfo.confidence * 100)}% match
                    </span>
                    <span className="text-[10.5px] leading-snug text-ink-soft">
                      {tileInfo.applied
                        ? `Repeats synced across width & height${tileInfo.changedCells > 0 ? ` · ${tileInfo.changedCells} stray cells corrected` : ' · already clean'}.`
                        : 'Pattern repeat detected. Turn this on to loop the clean tile through the width and height.'}
                    </span>
                  </>
                ) : (
                  <span className="text-[10.5px] leading-snug text-ink-soft">
                    No strong horizontal/vertical repeat detected at this grid size. Try “Measure area” or adjust columns &amp; rows.
                  </span>
                )}
              </div>
            )}

          </div>
        )}
      </div>

      {/* Right: settings + palette + submit */}
      {source && showFields && (
      <div className="flex min-w-0 flex-col bg-cream/35 p-5 sm:p-6">
        <div className="label mb-2 flex items-center gap-2">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-cream">2</span>
          {isGenericMode ? 'Target chart size & dithering' : 'Tune grid & sampling'}
        </div>

            <div className="mb-3">
              <div className="label">Import mode</div>
              <Segmented
                value={importMode}
                onChange={(next) => {
                  setImportMode(next);
                  if (next === 'generic') {
                    setBoxMode(false);
                    const dims = fitTargetDimensions(crop.width, crop.height, targetWidth);
                    setTargetHeight(dims.rows);
                  }
                }}
                options={[
                  { value: 'auto', label: 'Auto', hint: 'Automatically detect graph-grid patterns or fall back to grid detection.' },
                  { value: 'grid', label: 'Grid pattern', hint: 'Treat the image as an existing square/stitch grid chart.' },
                  { value: 'generic', label: 'Photo / generic', hint: 'Downscale any photo or artwork using perceptual CIE Lab colors and optional dithering.' },
                ]}
              />
            </div>

            {isGenericMode ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <NumericField
                    label="Target width"
                    value={targetWidth}
                    min={1}
                    max={200}
                    integer
                    suffix="st"
                    onCommit={(v) => {
                      const nextW = clamp(Math.round(v), 1, 200);
                      setTargetWidth(nextW);
                      if (lockAspect && cropped) {
                        setTargetHeight(fitTargetDimensions(cropped.width, cropped.height, nextW).rows);
                      }
                    }}
                  />
                  <NumericField
                    label="Target height"
                    value={lockAspect && cropped ? fitTargetDimensions(cropped.width, cropped.height, targetWidth).rows : targetHeight}
                    min={1}
                    max={200}
                    integer
                    suffix="rows"
                    onCommit={(v) => {
                      const nextH = clamp(Math.round(v), 1, 200);
                      setTargetHeight(nextH);
                      if (lockAspect && cropped) {
                        setTargetWidth(fitTargetDimensions(cropped.width, cropped.height, undefined, nextH).cols);
                      }
                    }}
                  />
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 text-[11.5px] font-semibold text-ink select-none">
                  <input
                    type="checkbox"
                    checked={lockAspect}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setLockAspect(next);
                      if (next && cropped) {
                        setTargetHeight(fitTargetDimensions(cropped.width, cropped.height, targetWidth).rows);
                      }
                    }}
                    className="h-3.5 w-3.5 accent-[#0f766e]"
                  />
                  Lock aspect ratio
                </label>
                <div>
                  <div className="label">Dithering</div>
                  <Segmented
                    value={ditherMode}
                    onChange={setDitherMode}
                    options={[
                      { value: 'none', label: 'None', hint: 'Clean flat color blocks — easiest to stitch.' },
                      { value: 'floyd-steinberg', label: 'Floyd–Steinberg', hint: 'Smooth tonal blending for photos and portraits.' },
                      { value: 'atkinson', label: 'Atkinson', hint: 'Crisp, high-contrast error diffusion with cleaner darks.' },
                      { value: 'sierra', label: 'Sierra', hint: 'Soft three-row diffusion for gentle shading.' },
                      { value: 'bayer', label: 'Bayer 4×4', hint: 'Structured ordered dithering pattern.' },
                    ]}
                  />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft">
                    Area-averaged downscaling with perceptual CIEDE2000 color matching and image-q dithering keeps skin tones, skies, and subtle shades natural.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {analysisState && analysisState.ok && (
                  <p className="mb-2.5 text-[11px] leading-relaxed text-ink-soft">
                    {analysisState.analysis.grid.cols}×{analysisState.analysis.grid.rows} cells · pitch{' '}
                    <span className="font-mono">{round2(analysisState.analysis.grid.cellWidth)}×{round2(analysisState.analysis.grid.cellHeight)}px</span> ·
                    offset <span className="font-mono">{round2(analysisState.analysis.grid.offsetX)}, {round2(analysisState.analysis.grid.offsetY)}px</span>{' '}
                    (relative to crop)
                  </p>
                )}
                <div className="grid grid-cols-3 gap-2">
                  <NumericField label="Columns" value={grid.cols} min={1} max={200} integer onCommit={(v) => setGridField('cols', v)} />
                  <NumericField label="Rows" value={grid.rows} min={1} max={200} integer onCommit={(v) => setGridField('rows', v)} />
                  <NumericField label="Cell W" value={grid.cellWidth} min={0.5} max={1000} step={0.01} suffix="px" onCommit={(v) => setGridField('cellWidth', v)} />
                  <NumericField label="Cell H" value={grid.cellHeight} min={0.5} max={1000} step={0.01} suffix="px" onCommit={(v) => setGridField('cellHeight', v)} />
                  <NumericField label="Offset X" value={grid.offsetX} min={-1000} max={1000} step={0.1} suffix="px" onCommit={(v) => setGridField('offsetX', v)} />
                  <NumericField label="Offset Y" value={grid.offsetY} min={-1000} max={1000} step={0.1} suffix="px" onCommit={(v) => setGridField('offsetY', v)} />
                </div>

                <div className="mt-3">
                  <div className="label">Cell sampling</div>
                  <Segmented
                    value={sample}
                    onChange={(v) => {
                      setSample(v);
                      if (excludeGridLines) setExcludeGridLines(false);
                    }}
                    options={[
                      { value: 'majority', label: 'Majority area', hint: 'Classify every pixel in the cell and take the most common color — robust to antialiasing, outlines and seams.' },
                      { value: 'center', label: 'Nearest center', hint: 'Sample only the pixel at the cell center — best for crisp pixel art.' },
                    ]}
                  />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft">
                    {excludeGridLines
                      ? 'Sampling the clean interior of each detected square so grid lines and small printed symbols do not affect colors. Choose a mode above to switch back.'
                      : sample === 'majority'
                        ? 'Every pixel inside a cell votes; the most common color wins. Ties at half-covered edge cells stay empty.'
                        : 'Only the center pixel of each cell is classified — fast and exact for clean pixel grids.'}
                  </p>
                </div>
              </>
            )}

            <div className="my-4 h-px bg-line" />

            <GaugeForm
              draft={gaugeDraft}
              onChange={setGaugeDraft}
              cols={analysis?.width ?? grid.cols}
              rows={analysis?.height ?? grid.rows}
              description="Optional: count your yarn swatch to see the finished width and length in cm for this grid."
            />

            <div className="my-4 h-px bg-line" />

            <div className="label mb-2 flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-cream">3</span>
              Colors &amp; background
            </div>
            {canUseExisting && (
              <div className="mb-3">
                <Segmented
                  value={effectivePaletteMode}
                  onChange={(v) => setPaletteMode(v)}
                  options={[
                    { value: 'detect', label: 'Detect colors from image' },
                    { value: 'existing', label: `Use chart’s ${existingPalette!.length} colors` },
                  ]}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <NumericField
                label="Max colors"
                value={maxColors}
                min={1}
                max={64}
                integer
                disabled={effectivePaletteMode === 'existing'}
                onCommit={(v) => setMaxColors(clamp(Math.round(v), 1, 64))}
              />
              <div>
                <div className="label">Background → empty</div>
                <select
                  value={backgroundMode}
                  onChange={(e) => setBackgroundMode(e.target.value as 'auto' | 'keep' | 'custom')}
                  className="input px-2.5 py-1.5 text-[13px] font-semibold"
                >
                  <option value="auto">Auto-detect border color</option>
                  <option value="keep">Keep background (no empty)</option>
                  <option value="custom">Custom color…</option>
                </select>
              </div>
            </div>
            {backgroundMode !== 'keep' && (
              <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-paper/60 px-3 py-2.5">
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
                        if (next) setBoxMode(false);
                      }}
                      aria-pressed={eyedropperMode}
                      className={cn(
                        'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition cursor-pointer',
                        eyedropperMode ? 'border-teal bg-teal text-white' : 'border-line bg-white text-ink-soft hover:border-teal/50 hover:text-teal-dark',
                      )}
                      title="Pick background color directly from the source image"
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
                <label className="ml-auto flex min-w-[160px] flex-1 items-center gap-2 text-[11px] font-medium text-ink-soft">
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
                  <span className="w-7 text-right font-mono tabular-nums text-ink">{bgTolerance}</span>
                </label>
              </div>
            )}

            {analysis && (
              <div className="mt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="label mb-0">Palette preview</div>
                    {paletteEditsActive && (
                      <button
                        type="button"
                        onClick={resetPaletteEdits}
                        className="rounded-md border border-line bg-white px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft transition hover:border-coral/50 hover:text-coral-dark cursor-pointer"
                        title="Restore the detected palette and clear merges/deletes"
                      >
                        Reset colors
                      </button>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-ink-soft">
                    {analysis.stats.colorsUsed} of {analysis.palette.length} used
                  </span>
                </div>
                <p className="mb-2 text-[10.5px] leading-snug text-ink-soft">
                  Merge a color into another or delete it to clear those cells — the quantized preview updates immediately.
                </p>
                <div className="thin-scroll grid max-h-[340px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-1">
                  {analysis.palette.map((color, i) => {
                    const count = analysis.stats.colorCounts[i] ?? 0;
                    const hexKey = color.hex.toLowerCase();
                    const otherColors = analysis.palette.filter((c) => c.hex.toLowerCase() !== hexKey);
                    const mergeTo = mergeTargets[hexKey] ?? '';
                    const fg = contrastTextForHex(color.hex);
                    return (
                      <div
                        key={`${color.id}-${i}`}
                        className={cn(
                          'flex flex-col gap-1.5 rounded-xl border border-line bg-white/80 px-2.5 py-2 transition-[border-color,background-color] hover:border-line-strong hover:bg-white',
                          count === 0 && 'opacity-65',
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
                          <span className="shrink-0 rounded-full bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft tabular-nums">{count}</span>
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
                              <option key={target.id} value={target.hex.toLowerCase()}>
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
                            title="Remove this color and clear its cells"
                            aria-label={`Delete ${color.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {analysis.palette.length === 0 && (
                  <p className="rounded-xl border border-butter bg-butter-soft/60 px-3 py-2 text-[11px] text-ink">
                    All colors were removed. Reset colors to restore the palette.
                  </p>
                )}
              </div>
            )}

        {shownError && (
          <p className="mt-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
        )}

        <div className="sticky bottom-0 z-10 mt-auto -mx-5 border-t border-line bg-cream/95 px-5 pt-3.5 pb-2 backdrop-blur-sm sm:-mx-6 sm:px-6">
          {analysis && (
            <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-medium text-ink-soft tabular-nums">
              <span>
                {analysis.width} × {analysis.height} stitches
              </span>
              <span>
                {analysis.stats.colorsUsed} color{analysis.stats.colorsUsed === 1 ? '' : 's'} · {analysis.stats.filledCells.toLocaleString()} filled
              </span>
            </div>
          )}
          <div className="flex items-center gap-2">
            {onCancel && (
              <button type="button" onClick={onCancel} className="btn btn-outline shrink-0 px-4 py-2.5 text-[13px] whitespace-nowrap">
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit || zeroStitches || !source}
              className="btn btn-primary flex-1 py-2.5 text-[14.5px] whitespace-nowrap"
            >
              {pending || loadingFile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" strokeWidth={2.4} />}
              {submitLabel}
              <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
            </button>
          </div>
          <p className="mt-2 text-center text-[10.5px] leading-snug text-ink-soft/80">
            Preview is what gets saved · 1-based rows &amp; columns
          </p>
        </div>
      </div>
      )}

      {source && !showFields && (
        <div className="sticky bottom-0 z-10 border-t border-line bg-cream/95 px-5 py-3.5 backdrop-blur-sm sm:px-6">
          {shownError && (
            <p className="mb-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 text-[12px] text-ink-soft tabular-nums">
              {analysis ? (
                <>
                  <span className="font-semibold text-ink">
                    {analysis.width} × {analysis.height} stitches
                  </span>
                  {' · '}
                  {analysis.stats.colorsUsed} color{analysis.stats.colorsUsed === 1 ? '' : 's'}
                  {' · '}
                  Preview is exactly what gets saved
                </>
              ) : (
                'Preview is exactly what gets saved · rows & columns are 1-based in the editor'
              )}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {onCancel && (
                <button type="button" onClick={onCancel} className="btn btn-outline px-4 py-2.5 text-[13px] whitespace-nowrap">
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={submit}
                disabled={!canSubmit || zeroStitches || !source}
                className="btn btn-primary px-6 py-2.5 text-[14.5px] whitespace-nowrap sm:min-w-[220px]"
              >
                {pending || loadingFile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" strokeWidth={2.4} />}
                {submitLabel}
                <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      {loupeVisible && loupePos && typeof document !== 'undefined'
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
                  ? `${Math.round(loupeBox.width)}×${Math.round(loupeBox.height)} px · ${boxCols}×${boxRows} cells`
                  : hoverPoint
                    ? `(${Math.round(hoverPoint.x)}, ${Math.round(hoverPoint.y)}) · show area + context`
                    : 'Move over the image'}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}


