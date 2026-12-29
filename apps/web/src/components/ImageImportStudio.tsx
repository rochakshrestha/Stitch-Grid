import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  Crop,
  Grid3x3,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ScanSearch,
  Sparkles,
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
  onSubmit: (payload: ImportedImagePayload) => void | Promise<void>;
  onCancel?: () => void;
}

interface CachedSource {
  source: RgbaImage;
  canvas: HTMLCanvasElement;
}

const MAX_ANALYSIS_SIDE = 2000;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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

/** Build a clean per-cell raster so an imported SVG grid can reuse the live preview + palette controls. */
function svgAnalysisToRaster(analysis: ImportAnalysis): { image: RgbaImage; cellPx: number } {
  const cellPx = Math.max(1, Math.min(12, Math.floor(MAX_ANALYSIS_SIDE / Math.max(analysis.width, analysis.height))));
  const width = analysis.width * cellPx;
  const height = analysis.height * cellPx;
  const data = new Uint8ClampedArray(width * height * 4);
  const paletteRgb = analysis.palette.map((c) => {
    const n = Number.parseInt(c.hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  });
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
  const [text, setText] = useState(() => (integer ? String(Math.round(value)) : String(round2(value))));
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!focusedRef.current) setText(integer ? String(Math.round(value)) : String(round2(value)));
  }, [value, integer]);

  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return;
    let next = integer ? Math.round(n) : n;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    onCommit(next);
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
            commit(e.target.value);
            setText(integer ? String(Math.round(Number(e.target.value))) : String(round2(Number(e.target.value))));
          }}
          onChange={(e) => {
            setText(e.target.value);
            commit(e.target.value);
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
            'flex-1 rounded-[10px] px-2 py-1.5 text-[11.5px] font-semibold transition cursor-pointer disabled:cursor-not-allowed',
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
  onSubmit,
  onCancel,
}: ImageImportStudioProps) {
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [fileName, setFileName] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [crop, setCrop] = useState<ImageCrop>({ x: 0, y: 0, width: 0, height: 0 });
  const [grid, setGrid] = useState<GridSpec>({ offsetX: 0, offsetY: 0, cellWidth: 10, cellHeight: 10, cols: 10, rows: 10 });
  const [sample, setSample] = useState<'majority' | 'center'>('majority');
  const [maxColors, setMaxColors] = useState(12);
  const [paletteMode, setPaletteMode] = useState<'detect' | 'existing'>('detect');
  const [backgroundMode, setBackgroundMode] = useState<'auto' | 'keep' | 'custom'>('auto');
  const [bgColor, setBgColor] = useState('#ffffff');
  const [bgTolerance, setBgTolerance] = useState(36);
  const [gaugeDraft, setGaugeDraft] = useState(() => gaugeDraftFromGauge(initialGauge));

  const [boxMode, setBoxMode] = useState(false);
  const [calibratedBox, setCalibratedBox] = useState<ImageCrop | null>(null);
  const [snapMeasuredBox, setSnapMeasuredBox] = useState(true);
  const [boxWasSnapped, setBoxWasSnapped] = useState(false);
  const [sourceZoom, setSourceZoom] = useState(1);
  const [hoverPoint, setHoverPoint] = useState<{ x: number; y: number } | null>(null);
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
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const resultCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cacheRef = useRef<CachedSource | null>(null);
  type DragState =
    | { mode: 'draw'; startX: number; startY: number }
    | { mode: 'box'; startX: number; startY: number }
    | { mode: 'move'; startX: number; startY: number; original: ImageCrop }
    | { mode: 'resize'; startX: number; startY: number; handle: CropHandle; original: ImageCrop };
  const dragRef = useRef<DragState | null>(null);
  const dragRectRef = useRef<ImageCrop | null>(null);
  const [dragRect, setDragRect] = useState<ImageCrop | null>(null);
  const updateDragRect = (rect: ImageCrop | null) => {
    dragRectRef.current = rect;
    setDragRect(rect);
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
        !/\.(png|jpe?g|webp|gif|bmp|tiff?)$/i.test(file.name)
      ) {
        setFileError('Please choose an image file (PNG, JPG, WebP) or a Stitch Fiddle SVG.');
        return;
      }
      setLoadingFile(true);
      setFileError(null);
      try {
        if (isSvg) {
          const parsed = parseSvgGrid(await file.text());
          const { image: img, cellPx } = svgAnalysisToRaster(parsed);
          const full: ImageCrop = { x: 0, y: 0, width: img.width, height: img.height };
          cacheRef.current = null;
          setSource(img);
          setFileName(file.name);
          setCrop(full);
          setGraphGridMatch(null);
          setExcludeGridLines(false);
          setImportMode('grid');
          setSnapToTile(false);
          setCleanSpecks(false);
          setShowConfidence(false);
          const svgDims = fitTargetDimensions(img.width, img.height, 60);
          setTargetWidth(svgDims.cols);
          setTargetHeight(svgDims.rows);
          setCalibratedBox(null);
          setBoxWasSnapped(false);
          setSourceZoom(1);
          updateDragRect(null);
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
        const full: ImageCrop = { x: 0, y: 0, width: img.width, height: img.height };
        cacheRef.current = null;
        setSource(img);
        setFileName(file.name);
        setCrop(full);
        setImportMode('auto');
        setSnapToTile(false);
        setCleanSpecks(false);
        setShowConfidence(false);
        const photoDims = fitTargetDimensions(img.width, img.height, 60);
        setTargetWidth(photoDims.cols);
        setTargetHeight(photoDims.rows);
        setCalibratedBox(null);
        setBoxWasSnapped(false);
        setSourceZoom(1);
        updateDragRect(null);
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
        setFileError(err instanceof Error ? err.message : 'Could not load that image.');
      } finally {
        setLoadingFile(false);
      }
    },
    [],
  );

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

      if (isGenericMode) {
        const analysis = convertGenericImage(cropped, {
          targetWidth,
          targetHeight: lockAspect ? undefined : targetHeight,
          maxColors,
          background,
          backgroundTolerance: bgTolerance,
          dither: ditherMode,
          ...(targetPalette ? { palette: targetPalette } : {}),
        });
        return { ok: true, analysis, tileInfo: null, cleanedCells: 0 };
      }

      let baseAnalysis: ImportAnalysis;
      if (excludeGridLines) {
        // Sample each cell's clean inset interior color (and align shifted bands when detected).
        const cellRaster =
          bandAware && shiftedBandCount > 0
            ? sampleBandAwareCellRaster(cropped, grid, detectedBands)
            : sampleCleanCellRaster(cropped, grid);
        const options: AnalyzeImageOptions = {
          grid: { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: cellRaster.width, rows: cellRaster.height },
          sample: 'center',
          maxColors,
          background,
          backgroundTolerance: bgTolerance,
          ...(targetPalette ? { palette: targetPalette } : {}),
        };
        const raw = analyzeImage(cellRaster, options);
        baseAnalysis = { ...raw, grid };
      } else {
        const options: AnalyzeImageOptions = {
          grid,
          sample,
          maxColors,
          background,
          backgroundTolerance: bgTolerance,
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
      } else if (graphGridMatch?.isGraphGrid || excludeGridLines) {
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
    backgroundMode,
    bgColor,
    bgTolerance,
    effectivePaletteMode,
    existingPalette,
    excludeGridLines,
    bandAware,
    shiftedBandCount,
    detectedBands,
    snapToTile,
    cleanSpecks,
    graphGridMatch,
  ]);

  const analysis = analysisState && analysisState.ok ? analysisState.analysis : null;
  const tileInfo = analysisState && analysisState.ok ? analysisState.tileInfo : null;
  const cleanedCells = analysisState && analysisState.ok ? analysisState.cleanedCells : 0;

  /* ------------------------------ Source canvas ------------------------------ */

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
    const maxBacking = 1400;
    const scale = Math.min(1, maxBacking / Math.max(source.width, source.height));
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

    // Highlight the single-cell calibration box when measuring or after measuring.
    const shownBox = !isGenericMode && (boxMode && dragRect ? dragRect : calibratedBox);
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
  }, [source, crop, grid, dragRect, boxMode, calibratedBox, sourceZoom, isGenericMode, showConfidence, confidenceInfo]);

  // Draw the zoomed pixel loupe while hovering or dragging in Measure 1 box mode.
  useEffect(() => {
    const loupe = loupeCanvasRef.current;
    if (!loupe || !source || !boxMode || !hoverPoint || !cacheRef.current) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    const size = 136;
    loupe.width = size;
    loupe.height = size;
    const span = Math.max(22, Math.min(48, Math.round(Math.max(grid.cellWidth, grid.cellHeight) * 2.6)));
    const half = span / 2;
    const sx = clamp(Math.floor(hoverPoint.x - half), 0, Math.max(0, source.width - span));
    const sy = clamp(Math.floor(hoverPoint.y - half), 0, Math.max(0, source.height - span));
    const sw = Math.min(span, source.width - sx);
    const sh = Math.min(span, source.height - sy);

    ctx.fillStyle = '#141d1f';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cacheRef.current.canvas, sx, sy, sw, sh, 0, 0, size, size);

    const zx = size / sw;
    const zy = size / sh;

    // Show live amber calibration box inside the loupe.
    const shown = dragRect && dragRect.width >= 1 && dragRect.height >= 1 ? dragRect : null;
    if (shown) {
      const bx = (shown.x - sx) * zx;
      const by = (shown.y - sy) * zy;
      const bw = shown.width * zx;
      const bh = shown.height * zy;
      ctx.fillStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#f59e0b';
      ctx.strokeRect(bx, by, bw, bh);
    }

    // Crisp crosshair at cursor position.
    const px = (hoverPoint.x - sx) * zx;
    const py = (hoverPoint.y - sy) * zy;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, size);
    ctx.moveTo(0, py);
    ctx.lineTo(size, py);
    ctx.stroke();
  }, [source, boxMode, hoverPoint, dragRect, grid.cellWidth, grid.cellHeight]);

  /* ------------------------------ Result canvas ------------------------------ */

  useEffect(() => {
    const canvas = resultCanvasRef.current;
    if (!canvas || !analysis) return;
    canvas.width = analysis.width;
    canvas.height = analysis.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (let r = 0; r < analysis.height; r++) {
      for (let c = 0; c < analysis.width; c++) {
        const idx = analysis.cells[r]?.[c] ?? -1;
        if (idx >= 0 && analysis.palette[idx]) {
          ctx.fillStyle = analysis.palette[idx]!.hex;
        } else {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f4efe4' : '#e7dfcf';
        }
        ctx.fillRect(c, r, 1, 1);
      }
    }
  }, [analysis]);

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

  const onSourcePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!source) return;
    const p = pointFromEvent(e);
    if (!p) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (boxMode) {
      dragRef.current = { mode: 'box', startX: p.x, startY: p.y };
      updateDragRect({ x: p.x, y: p.y, width: 0, height: 0 });
      e.currentTarget.style.cursor = 'crosshair';
      return;
    }
    const fullImage = crop.x === 0 && crop.y === 0 && crop.width === source.width && crop.height === source.height;
    const hit = e.shiftKey || e.altKey ? null : cropHandleAt(crop, p.x, p.y, cropTolerance(e.currentTarget, source));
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
    const p = pointFromEvent(e);
    if (!p) return;
    if (boxMode) setHoverPoint(p);
    const state = dragRef.current;
    if (!state) {
      e.currentTarget.style.cursor = boxMode
        ? 'crosshair'
        : cursorForCropHit(cropHandleAt(crop, p.x, p.y, cropTolerance(e.currentTarget, source)));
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
    (box: ImageCrop, snap: boolean) => {
      if (!source || !cropped) return;
      const cellW = Math.max(2, box.width);
      const cellH = Math.max(2, box.height);
      const refined = refineGridFromSampleBox(
        cropped,
        { x: box.x - crop.x, y: box.y - crop.y, width: cellW, height: cellH },
        { snap },
      );
      setCalibratedBox({ x: box.x, y: box.y, width: cellW, height: cellH });
      setBoxWasSnapped(refined.snapped);
      setGrid(refined.grid);
      setExcludeGridLines(true);
    },
    [source, cropped, crop.x, crop.y],
  );

  const onSourcePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = dragRef.current;
    dragRef.current = null;
    if (!state || !source) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (state.mode === 'box') {
      const rect = dragRectRef.current;
      updateDragRect(null);
      if (!rect || rect.width < 3 || rect.height < 3) return;
      applySampleBox(rect, snapMeasuredBox);
      setBoxMode(false);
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
    setCrop(next);
    runDetect(source, next);
  };

  const handleAutoDetect = () => {
    if (!source) return;
    runDetect(source, crop, { autoCrop: false, updateSampling: true });
  };

  const handleTrimToGraphGrid = () => {
    if (!source || !graphGridMatch) return;
    updateDragRect(null);
    setCalibratedBox(null);
    setCrop(graphGridMatch.crop);
    setGrid(graphGridMatch.grid);
    if (graphGridMatch.kind === 'lined-grid') setExcludeGridLines(true);
  };

  const handleFitToCrop = () => {
    if (!source) return;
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

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  const submit = () => {
    if (!analysis || gaugeDraftError(gaugeDraft)) return;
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
  const shownError = fileError ?? analysisError ?? submitError;

  /* --------------------------------- Render --------------------------------- */

  return (
    <div className="grid gap-0 lg:grid-cols-[1.02fr_0.98fr]">
      {/* Left: source + quantized preview */}
      <div className="border-b border-line p-5 sm:p-7 lg:border-r lg:border-b-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="label mb-0 flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-cream">1</span>
            Upload &amp; frame the artwork
          </div>
          {source && (
            <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-outline px-3 py-1.5 text-[12px]">
              <RefreshCw className="h-3.5 w-3.5" />
              Replace image
            </button>
          )}
        </div>
        <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/tiff,image/svg+xml,.svg" className="hidden" onChange={handleFileInput} />

        {!source ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDraggingFile(true);
            }}
            onDragLeave={() => setDraggingFile(false)}
            onDrop={handleDrop}
            className={cn(
              'mt-4 flex min-h-[340px] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition',
              draggingFile ? 'border-teal bg-teal-soft/60' : 'border-line-strong bg-paper/50 hover:border-ink/30 hover:bg-white/60',
            )}
          >
            {loadingFile ? (
              <>
                <Loader2 className="h-8 w-8 animate-spin text-coral" />
                <p className="mt-3 text-sm font-semibold text-ink">Reading image…</p>
              </>
            ) : (
              <>
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-soft text-coral-dark">
                  <Upload className="h-6 w-6" strokeWidth={2.2} />
                </span>
                <h3 className="mt-4 font-display text-xl font-semibold">Drop a mockup image or SVG here</h3>
                <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-ink-soft">
                  PNG, JPG, WebP, or a Stitch Fiddle SVG export. StitchGrid detects the cell grid and colors — or reads the SVG
                  <span className="font-mono"> Grid </span> layer exactly — and lets you nudge or crop before saving.
                </p>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-primary mt-4 px-4 py-2.5 text-[13px]">
                  <ImageIcon className="h-4 w-4" />
                  Choose image or SVG
                </button>
                <p className="mt-3 text-[11px] text-ink-soft/75">Stays on this machine · max ~30 MB</p>
              </>
            )}
          </div>
        ) : (
          <div className="mt-3 space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-soft">
              <span className="inline-flex max-w-[220px] items-center gap-1.5 truncate rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink">
                <ImageIcon className="h-3 w-3 shrink-0 text-coral" />
                <span className="truncate">{fileName}</span>
              </span>
              <span className="tabular-nums">
                {source.width}×{source.height}px
              </span>
              <span className="text-ink-soft/40">·</span>
              <span className="tabular-nums">
                crop {crop.width}×{crop.height} @ ({crop.x}, {crop.y})
              </span>
              <div className="ml-auto inline-flex items-center gap-1 rounded-full border border-line bg-paper/70 px-1 py-0.5">
                <button
                  type="button"
                  onClick={() => setSourceZoom((z) => Math.max(1, Math.round((z === 1.5 ? 1 : z > 2 ? z - 1 : z - 0.5) * 10) / 10))}
                  disabled={sourceZoom <= 1}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-ink-soft transition hover:bg-white hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Zoom out source image"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSourceZoom(1)}
                  className="min-w-[40px] rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold text-ink tabular-nums hover:bg-white cursor-pointer"
                  title="Reset zoom to fit"
                >
                  {sourceZoom === 1 ? 'Fit' : `${Math.round(sourceZoom * 100)}%`}
                </button>
                <button
                  type="button"
                  onClick={() => setSourceZoom((z) => Math.min(6, Math.round((z < 2 ? z + 0.5 : z + 1) * 10) / 10))}
                  disabled={sourceZoom >= 6}
                  className="flex h-6 w-6 items-center justify-center rounded-full text-ink-soft transition hover:bg-white hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                  aria-label="Zoom in source image"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="relative overflow-hidden rounded-2xl border border-line bg-[#1a2426] p-1.5 shadow-soft">
              <div className={cn('thin-scroll overflow-auto rounded-xl', sourceZoom > 1 && 'max-h-[540px]')}>
                <canvas
                  ref={sourceCanvasRef}
                  onPointerDown={onSourcePointerDown}
                  onPointerMove={onSourcePointerMove}
                  onPointerUp={onSourcePointerUp}
                  onPointerCancel={onSourcePointerUp}
                  onPointerLeave={(e) => {
                    setHoverPoint(null);
                    if (!dragRef.current) e.currentTarget.style.cursor = 'crosshair';
                  }}
                  style={{
                    width: `${sourceZoom * 100}%`,
                    imageRendering: sourceZoom >= 2 ? 'pixelated' : 'auto',
                  }}
                  className="block h-auto max-w-none cursor-crosshair touch-none rounded-xl select-none"
                  aria-label="Source image with grid overlay — drag outside the crop to draw a new region, drag inside to move it, or drag handles to resize"
                />
              </div>
              {boxMode && hoverPoint && (
                <div
                  className={cn(
                    'pointer-events-none absolute top-3 z-10 overflow-hidden rounded-xl border-2 border-amber-400 bg-[#141d1f] shadow-lg',
                    hoverPoint.x > source.width * 0.55 ? 'left-3' : 'right-3',
                  )}
                >
                  <canvas
                    ref={loupeCanvasRef}
                    width={136}
                    height={136}
                    className="block h-[136px] w-[136px]"
                    style={{ imageRendering: 'pixelated' }}
                  />
                  <div className="border-t border-white/10 bg-[#141d1f]/95 px-2 py-1 text-center font-mono text-[10px] font-semibold text-amber-300 tabular-nums">
                    {dragRect && dragRect.width >= 2 && dragRect.height >= 2
                      ? `${dragRect.width}×${dragRect.height} px`
                      : `(${Math.round(hoverPoint.x)}, ${Math.round(hoverPoint.y)})`}
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={handleAutoDetect} className="btn btn-dark px-3 py-1.5 text-[12px]" title="Automatically detect grid lines and stitch count">
                <ScanSearch className="h-3.5 w-3.5" />
                Auto-detect grid
              </button>
              <button
                type="button"
                onClick={() => {
                  setBoxMode((v) => !v);
                  setHoverPoint(null);
                }}
                aria-pressed={boxMode}
                className={cn(
                  'btn px-3 py-1.5 text-[12px]',
                  boxMode ? 'border-amber-500 bg-amber-500 text-white hover:bg-amber-600' : 'btn-outline',
                )}
                title="Zoom into one square and drag its border to apply that cell ratio to the whole image"
              >
                <Grid3x3 className="h-3.5 w-3.5" />
                {boxMode ? 'Cancel box' : 'Measure 1 box'}
              </button>
              <button type="button" onClick={handleFitToCrop} className="btn btn-outline px-3 py-1.5 text-[12px]" title="Stretch current columns & rows evenly across the crop">
                <Grid3x3 className="h-3.5 w-3.5" />
                Fit cells to crop
              </button>
              <button type="button" onClick={handleResetCrop} className="btn btn-outline px-3 py-1.5 text-[12px]" title="Reset crop to full image">
                <Crop className="h-3.5 w-3.5" />
                Reset crop
              </button>
              {calibratedBox && !boxMode && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-900 select-none">
                  <input
                    type="checkbox"
                    checked={snapMeasuredBox}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setSnapMeasuredBox(next);
                      applySampleBox(calibratedBox, next);
                    }}
                    className="h-3.5 w-3.5 accent-amber-600"
                  />
                  Snap edges
                </label>
              )}
              <span className="ml-auto hidden items-center gap-1.5 text-[11px] text-ink-soft sm:inline-flex">
                <Wand2 className="h-3.5 w-3.5 text-teal" />
                {boxMode
                  ? 'Use the loupe or Zoom + to trace 1 square precisely'
                  : calibratedBox
                    ? `Ref ${Math.round(calibratedBox.width)}×${Math.round(calibratedBox.height)} px${boxWasSnapped ? ` → snapped ${round2(grid.cellWidth)}×${round2(grid.cellHeight)}` : ''} → ${grid.cols}×${grid.rows}`
                    : 'Drag to crop · drag inside to move · handles resize · Shift-drag redraws'}
              </span>
            </div>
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
                        checked={snapToTile}
                        onChange={(e) => setSnapToTile(e.target.checked)}
                        className="h-3 w-3 accent-[#0f766e]"
                      />
                      Snap repeating tile
                      {tileInfo && (
                        <span className="rounded bg-teal/15 px-1 font-mono text-[10px] text-teal tabular-nums">
                          {tileInfo.periodX}×{tileInfo.periodY}
                          {tileInfo.applied && tileInfo.changedCells > 0 ? ` (${tileInfo.changedCells})` : ''}
                        </span>
                      )}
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
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <NumericField label="Crop X" value={crop.x} min={0} max={Math.max(0, source.width - crop.width)} integer suffix="px" onCommit={(v) => updateCropField({ x: v })} />
              <NumericField label="Crop Y" value={crop.y} min={0} max={Math.max(0, source.height - crop.height)} integer suffix="px" onCommit={(v) => updateCropField({ y: v })} />
              <NumericField label="Crop W" value={crop.width} min={1} max={source.width} integer suffix="px" onCommit={(v) => updateCropField({ width: v })} />
              <NumericField label="Crop H" value={crop.height} min={1} max={source.height} integer suffix="px" onCommit={(v) => updateCropField({ height: v })} />
            </div>

            <div>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="label mb-0 flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-coral" />
                  Quantized preview
                </div>
                {analysis && (
                  <span className="rounded-full bg-ink/6 px-2.5 py-1 text-[11px] font-semibold text-ink-soft tabular-nums">
                    {analysis.width}×{analysis.height} · {analysis.stats.filledCells} stitches · {analysis.palette.length} colors
                  </span>
                )}
              </div>
              <div className="editor-bg flex min-h-[180px] items-center justify-center overflow-hidden rounded-2xl border border-line p-3">
                {analysis ? (
                  <canvas
                    ref={resultCanvasRef}
                    className="block h-auto max-h-[360px] w-auto max-w-full rounded-md shadow-[0_8px_24px_-10px_rgba(29,43,47,0.45)]"
                    style={{ imageRendering: 'pixelated' }}
                    aria-label="Quantized grid preview"
                  />
                ) : (
                  <p className="max-w-xs px-4 py-6 text-center text-[12px] leading-relaxed text-ink-soft">
                    {analysisError ?? 'Adjust the grid so the preview can be computed.'}
                  </p>
                )}
              </div>
              {zeroStitches && (
                <p className="mt-2 rounded-xl border border-butter bg-butter-soft/70 px-3 py-2 text-[11.5px] font-medium text-ink">
                  Every cell came out empty. If the background removal swallowed the artwork, try a tighter tolerance, a different background color, or
                  “Keep background”.
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right: settings + palette + submit */}
      <div className="flex flex-col p-5 sm:p-7">
        {header}
        {!source ? (
          <div className="mt-6 flex flex-1 flex-col justify-center">
            <p className="text-[12.5px] leading-relaxed text-ink-soft">
              Once your image is loaded you can tune anything that affects the extracted grid:
            </p>
            <ul className="mt-3 space-y-2 text-[12.5px] text-ink-soft">
              {[
                'Drop a Stitch Fiddle SVG export to import its Grid layer exactly (cells, palette and empty cells).',
                'Drag on the source image to import only the cap body or cuff from a mixed mockup.',
                'Auto-suggested columns, rows, cell size and offset — nudge any value or choose majority vs centre sampling.',
                'Dominant palette detection (or quantize into this chart’s existing palette).',
                'Background color becomes empty cells; pick custom colors and tolerance.',
                'Preview the quantized grid before creating the chart.',
              ].map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" strokeWidth={2.5} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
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
                      { value: 'bayer', label: 'Bayer 4×4', hint: 'Structured ordered dithering pattern.' },
                    ]}
                  />
                  <p className="mt-1.5 text-[11px] leading-relaxed text-ink-soft">
                    Area-averaged downscaling with perceptual CIE Lab color matching keeps skin tones, skies, and subtle shades natural.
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
                <div className="mb-2 flex items-center justify-between">
                  <div className="label mb-0">Palette preview</div>
                  <span className="text-[11px] font-medium text-ink-soft">
                    {analysis.stats.colorsUsed} of {analysis.palette.length} used
                  </span>
                </div>
                <div className="thin-scroll grid max-h-[190px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                  {analysis.palette.map((color, i) => {
                    const count = analysis.stats.colorCounts[i] ?? 0;
                    return (
                      <div
                        key={`${color.id}-${i}`}
                        className={cn(
                          'flex items-center gap-2 rounded-xl border border-line bg-white/70 px-2 py-1.5',
                          count === 0 && 'opacity-50',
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
                        <span className="shrink-0 rounded-full bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft tabular-nums">{count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        {shownError && (
          <p className="mt-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
        )}

        <div className="mt-auto pt-6">
          <div className="flex items-center gap-2">
            {onCancel && (
              <button type="button" onClick={onCancel} className="btn btn-outline px-4 py-2.5 text-[13px]">
                Cancel
              </button>
            )}
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit || zeroStitches || !source}
              className="btn btn-primary flex-1 py-3 text-[15px]"
            >
              {pending || loadingFile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" strokeWidth={2.4} />}
              {submitLabel}
              <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
            </button>
          </div>
          <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-soft/80">
            {source
              ? 'The quantized grid preview above is exactly what gets saved · rows & columns are 1-based in the editor'
              : 'Adjustable grid overlay · cell sampling · palette detection · background to empty cells'}
          </p>
        </div>
      </div>
    </div>
  );
}


