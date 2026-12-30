import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Check,
  Grid3x3,
  Image as ImageIcon,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  ScanSearch,
  Sparkles,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  analyzeImage,
  cropRgba,
  detectGrid,
  detectParts,
  finishedSizeForGrid,
  type CraftDef,
  type CraftId,
  type ImageCrop,
  type ImportAnalysis,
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
import { readImageDimensions } from '@/lib/imageDimensions';
import { CRAFT_META, cn } from '@/lib/utils';

const PART_COLORS = ['#0f766e', '#e07a5f', '#7c3aed', '#b45309', '#0369a1', '#be123c', '#4d7c0f', '#a21caf'];
const MAX_ANALYSIS_SIDE = 2000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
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
}

interface AnalyzedPart {
  ok: true;
  analysis: ImportAnalysis;
  grid: { offsetX: number; offsetY: number; cellWidth: number; cellHeight: number; cols: number; rows: number };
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

function fallbackPart(img: RgbaImage, index: number): EditablePart {
  const crop: ImageCrop = { x: 0, y: 0, width: img.width, height: img.height };
  let cols = clamp(Math.round(img.width / 10), 1, 200);
  let rows = clamp(Math.round(img.height / 10), 1, 200);
  try {
    const detected = detectGrid(img);
    if (detected.cols >= 1 && detected.rows >= 1 && detected.cols <= 200 && detected.rows <= 200) {
      cols = detected.cols;
      rows = detected.rows;
    }
  } catch {
    /* keep default 10px cells */
  }
  return { key: nextPartKey(), label: `Part ${index + 1}`, crop, cols, rows };
}

function partFromDrawnBox(img: RgbaImage, rect: ImageCrop, labelIndex: number): EditablePart {
  const crop = normalizeCrop(rect, img);
  let cols = clamp(Math.round(crop.width / 10), 1, 200);
  let rows = clamp(Math.round(crop.height / 10), 1, 200);
  try {
    const detected = detectGrid(cropRgba(img, crop));
    if (detected.cols >= 1 && detected.rows >= 1 && detected.cols <= 200 && detected.rows <= 200) {
      cols = detected.cols;
      rows = detected.rows;
    }
  } catch {
    /* keep default */
  }
  return { key: nextPartKey(), label: `Part ${labelIndex + 1}`, crop, cols, rows };
}

function partsFromProposals(img: RgbaImage): EditablePart[] {
  let regions: ReturnType<typeof detectParts> = [];
  try {
    regions = detectParts(img);
  } catch {
    regions = [];
  }
  if (regions.length === 0) return [fallbackPart(img, 0)];
  return regions.map((r, i) => ({
    key: nextPartKey(),
    label: r.label || `Part ${i + 1}`,
    crop: normalizeCrop(r.crop, img),
    cols: clamp(r.grid.cols, 1, 200),
    rows: clamp(r.grid.rows, 1, 200),
  }));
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
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  suffix?: string;
}) {
  const formatVal = (v: number) => (Number.isFinite(v) ? (integer ? String(Math.round(v)) : String(round2(v))) : '');
  const [text, setText] = useState(() => formatVal(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setText(formatVal(value));
  }, [value, integer]);

  const commit = (raw: string): number | null => {
    if (raw.trim() === '') return null;
    const n = Number(raw);
    if (!Number.isFinite(n)) return null;
    const next = integer ? Math.round(clamp(n, min, max)) : clamp(n, min, max);
    onChange(next);
    return next;
  };

  return (
    <label className="block">
      <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">{label}</span>
      <span className="relative flex items-center">
        <input
          type="number"
          value={text}
          min={min}
          max={max}
          step={step}
          onFocus={(e) => {
            focusedRef.current = true;
            e.currentTarget.select();
          }}
          onBlur={(e) => {
            focusedRef.current = false;
            const committed = commit(e.target.value);
            setText(formatVal(committed ?? value));
          }}
          onChange={(e) => {
            setText(e.target.value);
            commit(e.target.value);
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

function PartMiniPreview({ analysis }: { analysis: ImportAnalysis | null }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !analysis) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#fbfaf7';
    ctx.fillRect(0, 0, W, H);
    const scale = Math.min(W / analysis.width, H / analysis.height);
    const cw = (W - analysis.width * scale) / 2;
    const ch = (H - analysis.height * scale) / 2;
    for (let r = 0; r < analysis.height; r++) {
      for (let c = 0; c < analysis.width; c++) {
        const v = analysis.cells[r]![c]!;
        if (v < 0) continue;
        const color = analysis.palette[v];
        if (!color) continue;
        ctx.fillStyle = color.hex;
        ctx.fillRect(cw + c * scale, ch + r * scale, Math.max(1, scale), Math.max(1, scale));
      }
    }
  }, [analysis]);
  if (!analysis) {
    return <div className="flex h-[96px] w-[128px] items-center justify-center rounded-xl border border-line bg-paper/60 text-[10px] text-ink-soft">No preview</div>;
  }
  return (
    <canvas
      ref={canvasRef}
      width={192}
      height={144}
      className="h-[96px] w-[128px] shrink-0 rounded-xl border border-line bg-white object-contain shadow-[0_4px_10px_-6px_rgba(29,43,47,0.35)]"
      aria-label="Quantized part preview"
    />
  );
}

export function ProjectImportStudio({ crafts }: { crafts: CraftDef[] }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [title, setTitle] = useState('');
  const [craft, setCraft] = useState<CraftId>('pixel');
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [fileName, setFileName] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);
  const loadSeqRef = useRef(0);
  const [sourceZoom, setSourceZoom] = useState(1);
  const [fileError, setFileError] = useState<string | null>(null);

  const [maxColors, setMaxColors] = useState(12);
  const [sample, setSample] = useState<'majority' | 'center'>('majority');
  const [backgroundMode, setBackgroundMode] = useState<'auto' | 'keep'>('auto');
  const [bgTolerance, setBgTolerance] = useState(36);
  const [gaugeDraft, setGaugeDraft] = useState(() => gaugeDraftFromGauge(null));

  const [parts, setParts] = useState<EditablePart[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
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
  type DragState =
    | { mode: 'draw'; startX: number; startY: number }
    | { mode: 'move'; partKey: string; startX: number; startY: number; original: ImageCrop }
    | { mode: 'resize'; partKey: string; startX: number; startY: number; handle: CropHandle; original: ImageCrop };
  const dragRef = useRef<DragState | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        target.blur();
      }
      dragRef.current = null;
      dragRectRef.current = null;
      setDragRect(null);
      dragTargetKeyRef.current = null;
      setDragTargetKey(null);
      setSelectedKey(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const [pending, setPending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [detecting, setDetecting] = useState(false);

  const runAutoDetect = useCallback((img: RgbaImage, seq?: number) => {
    setDetecting(true);
    // Defer one frame so the loading state paints before synchronous detection runs.
    window.setTimeout(() => {
      if (seq !== undefined && loadSeqRef.current !== seq) return;
      try {
        const next = partsFromProposals(img);
        if (seq !== undefined && loadSeqRef.current !== seq) return;
        setParts(next);
        setSelectedKey(next[0]?.key ?? null);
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
      if (!/^image\//.test(file.type) && !/\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(file.name)) {
        setFileError('Choose an image file (PNG, JPG, WebP, GIF, BMP).');
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFileError('Image file is too large (maximum 30 MB).');
        return;
      }
      const seq = ++loadSeqRef.current;
      setLoadingFile(true);
      try {
        const img = await fileToRgba(file);
        if (loadSeqRef.current !== seq) return;
        setSource(img);
        setFileName(file.name || 'pasted-image.png');
        setSourceZoom(1);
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
    [runAutoDetect],
  );

  const clearSource = useCallback(() => {
    loadSeqRef.current += 1;
    dragRef.current = null;
    setLoadingFile(false);
    setDetecting(false);
    setSource(null);
    setFileName('');
    setParts([]);
    setSelectedKey(null);
    setSourceZoom(1);
    setFileError(null);
    setSubmitError(null);
    updateDragRect(null);
    updateDragTargetKey(null);
  }, []);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgFile = Array.from(files).find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name));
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
    if (!source || backgroundMode === 'keep') return 'none';
    try {
      const full = analyzeImage(source, { sample: 'center', maxColors: 1, background: 'auto', backgroundTolerance: bgTolerance });
      return full.background ?? 'none';
    } catch {
      return 'auto';
    }
  }, [source, backgroundMode, bgTolerance]);

  const analyzed: Array<AnalyzedPart | ErroredPart> = useMemo(() => {
    if (!source) return [];
    return parts.map((part) => {
      try {
        const grid = {
          offsetX: 0,
          offsetY: 0,
          cellWidth: part.crop.width / Math.max(1, part.cols),
          cellHeight: part.crop.height / Math.max(1, part.rows),
          cols: part.cols,
          rows: part.rows,
        };
        const analysis = analyzeImage(source, {
          crop: part.crop,
          grid,
          sample,
          maxColors,
          background: backgroundMode === 'keep' ? 'none' : autoBg,
          backgroundTolerance: bgTolerance,
        });
        return { ok: true, analysis, grid };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'Invalid grid.' };
      }
    });
  }, [source, parts, sample, maxColors, backgroundMode, autoBg, bgTolerance]);

  const drawOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    const img = source;
    if (!canvas || !img) return;
    if (canvas.width !== img.width) canvas.width = img.width;
    if (canvas.height !== img.height) canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (sourceCanvasRef.current) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sourceCanvasRef.current, 0, 0, img.width, img.height);
    }
    const lineBase = Math.max(1.5, Math.min(img.width, img.height) / 260);
    const fontSize = Math.max(12, Math.min(28, Math.round(img.width / 32)));
    const displayScale = img.width / Math.max(1, canvas.clientWidth || img.width);
    const handleSize = Math.max(7, Math.min(26, displayScale * 9));
    parts.forEach((part, i) => {
      const color = PART_COLORS[i % PART_COLORS.length]!;
      const selected = part.key === selectedKey;
      const crop = dragTargetKey === part.key && dragRect ? dragRect : part.crop;
      ctx.save();
      ctx.fillStyle = `${color}${selected ? '26' : '12'}`;
      ctx.fillRect(crop.x, crop.y, crop.width, crop.height);
      ctx.strokeStyle = color;
      ctx.lineWidth = selected ? lineBase * 2.4 : lineBase * 1.4;
      ctx.setLineDash(selected ? [] : [lineBase * 5, lineBase * 4]);
      ctx.strokeRect(crop.x, crop.y, crop.width, crop.height);
      ctx.setLineDash([]);
      if (selected) {
        drawCropHandles(ctx, crop.x, crop.y, crop.width, crop.height, handleSize, color);
      }
      const tag = `${part.label} · ${part.cols}×${part.rows}`;
      ctx.font = `700 ${fontSize}px "DM Sans", system-ui, sans-serif`;
      const padX = Math.max(5, fontSize * 0.45);
      const textW = ctx.measureText(tag).width;
      const boxH = fontSize + Math.max(6, fontSize * 0.5);
      const bx = clamp(crop.x + lineBase, 0, Math.max(0, img.width - textW - padX * 2));
      const by = clamp(crop.y - boxH - 2, 2, img.height - boxH - 2);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(bx, by, textW + padX * 2, boxH, 5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(tag, bx + padX, by + boxH / 2 + 1);
      ctx.restore();
    });
    if (dragRect && !dragTargetKey) {
      ctx.save();
      ctx.fillStyle = 'rgba(29,43,47,0.12)';
      ctx.fillRect(dragRect.x, dragRect.y, dragRect.width, dragRect.height);
      ctx.strokeStyle = '#1d2b2f';
      ctx.lineWidth = lineBase * 1.8;
      ctx.setLineDash([lineBase * 4, lineBase * 3]);
      ctx.strokeRect(dragRect.x, dragRect.y, dragRect.width, dragRect.height);
      ctx.restore();
    }
  }, [source, parts, selectedKey, dragRect, dragTargetKey]);

  useEffect(() => {
    drawOverlay();
  }, [drawOverlay]);

  const pointFromEvent = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = overlayCanvasRef.current;
    if (!canvas || !source) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp(((e.clientX - rect.left) / rect.width) * source.width, 0, source.width),
      y: clamp(((e.clientY - rect.top) / rect.height) * source.height, 0, source.height),
    };
  };

  const overlayTolerance = (canvas: HTMLCanvasElement, img: RgbaImage) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = img.width / Math.max(1, rect.width);
    const scaleY = img.height / Math.max(1, rect.height);
    return 8 * Math.max(scaleX, scaleY);
  };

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
    e.preventDefault();
    const canvas = e.currentTarget;
    canvas.setPointerCapture(e.pointerId);
    const p = pointFromEvent(e);
    const tolerance = overlayTolerance(canvas, source);
    // Shift/Option-drag always draws a new box, even over an existing part.
    if (!e.shiftKey && !e.altKey) {
      // Give the selected part's handles priority (handles can sit just outside the box).
      const selected = parts.find((part) => part.key === selectedKey);
      const selectedHit = selected ? cropHandleAt(selected.crop, p.x, p.y, tolerance) : null;
      if (selected && selectedHit) {
        beginDrag(canvas, selected, selectedHit, p);
        return;
      }
      // Otherwise hit-test the topmost part containing the point.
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
    const p = pointFromEvent(e);
    const state = dragRef.current;
    if (!state) {
      const tolerance = overlayTolerance(e.currentTarget, source);
      const selected = parts.find((part) => part.key === selectedKey);
      let hit = selected ? cropHandleAt(selected.crop, p.x, p.y, tolerance) : null;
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
    if (state.mode === 'draw') {
      updateDragRect({
        x: Math.min(state.startX, p.x),
        y: Math.min(state.startY, p.y),
        width: Math.abs(p.x - state.startX),
        height: Math.abs(p.y - state.startY),
      });
      return;
    }
    if (state.mode === 'move') {
      updateDragRect(moveCrop(state.original, p.x - state.startX, p.y - state.startY, bounds));
      e.currentTarget.style.cursor = 'move';
      return;
    }
    updateDragRect(resizeCrop(state.original, state.handle, p.x, p.y, bounds, 4));
    e.currentTarget.style.cursor = cursorForCropHit(state.handle);
  };

  const onOverlayPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const state = dragRef.current;
    const rect = dragRectRef.current;
    const targetKey = dragTargetKeyRef.current;
    dragRef.current = null;
    updateDragRect(null);
    updateDragTargetKey(null);
    if (!source || !state) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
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

  const updateCrop = (key: string, patch: Partial<ImageCrop>) => {
    if (!source) return;
    setParts((prev) => prev.map((p) => (p.key === key ? { ...p, crop: normalizeCrop({ ...p.crop, ...patch }, source) } : p)));
  };

  const removePart = (key: string) => {
    setParts((prev) => {
      const next = prev.filter((p) => p.key !== key);
      if (selectedKey === key) setSelectedKey(next[0]?.key ?? null);
      return next;
    });
  };

  const gaugeError = gaugeDraftError(gaugeDraft);
  const gauge = parseGaugeDraft(gaugeDraft);
  const validCount = analyzed.filter((a) => a.ok).length;
  const canSubmit =
    Boolean(source) && parts.length > 0 && validCount === parts.length && !pending && !loadingFile && !detecting && !gaugeError;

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
      navigate({ to: '/projects/$projectId', params: { projectId: project.id } });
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
      className="relative p-5 sm:p-7"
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
      <div className="mb-4 grid gap-3 border-b border-line pb-4 md:grid-cols-[1.1fr_1fr]">
        <div>
          <label htmlFor="project-import-title" className="sr-only">
            Project title
          </label>
          <input
            id="project-import-title"
            className="input"
            placeholder="Project title — e.g. Fair Isle beanie"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={90}
          />
        </div>
        <div>
          <div className="label">Craft</div>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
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
                    'flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] font-semibold transition cursor-pointer',
                    selected ? 'border-ink bg-white shadow-soft' : 'border-line bg-cream/70 hover:border-line-strong hover:bg-white',
                  )}
                >
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', meta.chipClass)} />
                  <span className="truncate">{def.name}</span>
                  {selected && <Check className="ml-auto h-3 w-3 shrink-0 text-teal" strokeWidth={2.6} />}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/avif"
        className="hidden"
        onChange={handleFileInput}
      />

      {!source ? (
        <div
          className={cn(
            'flex min-h-[340px] flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition',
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
                <Layers className="h-6 w-6" strokeWidth={2.2} />
              </span>
              <h3 className="mt-4 font-display text-xl font-semibold">Drop a multi-part mockup here</h3>
              <p className="mt-1 max-w-md text-[13px] leading-relaxed text-ink-soft">
                For images that stack different stitch gauges — like a 50-column cap body above an 80-column cuff. Drop or paste (⌘/Ctrl+V) a mockup,
                and StitchGrid proposes a separate chart for each band.
              </p>
              <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-primary mt-4 px-4 py-2.5 text-[13px]">
                <ImageIcon className="h-4 w-4" />
                Choose image
              </button>
              <p className="mt-3 text-[11px] text-ink-soft/75">Stays on this machine · max ~30 MB · detected parts are confirmed by you</p>
            </>
          )}
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1.08fr_0.92fr]">
          {/* Left: source overlay + global settings */}
          <div className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-soft">
                <span className="inline-flex max-w-[220px] items-center gap-1.5 truncate rounded-full border border-line bg-paper/70 px-2.5 py-1 font-semibold text-ink">
                  <ImageIcon className="h-3 w-3 shrink-0 text-coral" />
                  <span className="truncate">{fileName}</span>
                </span>
                <span className="tabular-nums">
                  {source.width}×{source.height}px
                </span>
                <span className="text-ink-soft/40">·</span>
                <span>{parts.length} parts</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1 rounded-full border border-line bg-paper/70 px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => setSourceZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}
                    disabled={sourceZoom <= 1}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-ink-soft transition hover:bg-white hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    aria-label="Zoom out mockup"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceZoom(1)}
                    className="min-w-[38px] rounded-full px-1 text-[10.5px] font-semibold text-ink tabular-nums hover:bg-white cursor-pointer"
                    title="Reset zoom to fit"
                  >
                    {sourceZoom === 1 ? 'Fit' : `${Math.round(sourceZoom * 100)}%`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceZoom((z) => Math.min(4, Math.round((z + 0.5) * 10) / 10))}
                    disabled={sourceZoom >= 4}
                    className="flex h-6 w-6 items-center justify-center rounded-full text-ink-soft transition hover:bg-white hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    aria-label="Zoom in mockup"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => runAutoDetect(source)}
                  disabled={detecting}
                  className="btn btn-dark px-3 py-1.5 text-[12px]"
                >
                  {detecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanSearch className="h-3.5 w-3.5" />}
                  Re-detect parts
                </button>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="btn btn-outline px-3 py-1.5 text-[12px]">
                  <RefreshCw className="h-3.5 w-3.5" />
                  Replace
                </button>
                <button
                  type="button"
                  onClick={clearSource}
                  className="btn btn-outline px-2.5 py-1.5 text-[12px] hover:border-coral/50 hover:text-coral-dark"
                  title="Clear current image and return to upload"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>
            </div>

            <div className={cn('thin-scroll rounded-2xl border border-line bg-[#1a2426] p-1.5 shadow-soft', sourceZoom === 1 ? 'overflow-hidden' : 'max-h-[72vh] overflow-auto')}>
              <canvas
                ref={overlayCanvasRef}
                onPointerDown={onOverlayPointerDown}
                onPointerMove={onOverlayPointerMove}
                onPointerUp={onOverlayPointerUp}
                onPointerCancel={onOverlayPointerUp}
                onPointerLeave={(e) => {
                  if (!dragRef.current) e.currentTarget.style.cursor = 'crosshair';
                }}
                style={
                  sourceZoom > 1
                    ? { width: `${sourceZoom * 100}%`, imageRendering: sourceZoom >= 2 ? 'pixelated' : 'auto' }
                    : undefined
                }
                className={cn(
                  'mx-auto block h-auto cursor-crosshair touch-none rounded-xl select-none',
                  sourceZoom === 1 ? 'max-h-[72vh] w-auto max-w-full' : 'max-w-none',
                )}
                aria-label="Mockup with proposed part boxes — drag a box to move it, drag its handles to resize, or drag empty image to add a new part"
              />
            </div>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-ink-soft">
              <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                <Plus className="h-3.5 w-3.5 text-teal" />
                Drag a box to move · handles resize
              </span>
              <span className="text-ink-soft/50">·</span>
              <span>Drag empty image to draw a new part (Shift-drag over a box) · click a card to tune crop, label and grid cells · Esc clears selection.</span>
            </p>

            <div className="rounded-2xl border border-line bg-paper/50 p-3.5">
              <div className="label mb-2.5 flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-coral" />
                Shared sampling &amp; colors (applied to every part)
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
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
                <label className="block">
                  <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Background</span>
                  <select
                    value={backgroundMode}
                    onChange={(e) => setBackgroundMode(e.target.value as 'auto' | 'keep')}
                    className="input px-2 py-1 text-[12px] font-semibold"
                  >
                    <option value="auto">Auto → empty</option>
                    <option value="keep">Keep background</option>
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block text-[10.5px] font-semibold tracking-wide text-ink-soft uppercase">Tolerance</span>
                  <span className="flex h-[30px] items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={140}
                      step={1}
                      value={bgTolerance}
                      disabled={backgroundMode === 'keep'}
                      onChange={(e) => setBgTolerance(Number(e.target.value))}
                      className="h-4 min-w-0 flex-1 accent-[#0f766e]"
                    />
                    <span className="w-6 text-right font-mono text-[11px] text-ink tabular-nums">{bgTolerance}</span>
                  </span>
                </label>
              </div>
            </div>

            <GaugeForm
              draft={gaugeDraft}
              onChange={setGaugeDraft}
              previews={parts.map((part, i) => ({
                label: part.label.trim() || `Part ${i + 1}`,
                cols: part.cols,
                rows: part.rows,
              }))}
              description="Optional: count one yarn swatch (e.g. 10 × 10 cm = 21 stitches × 30 rows) and apply it to every part to see finished widths and lengths in cm."
            />
          </div>

          {/* Right: editable part list + submit */}
          <div className="flex min-w-0 flex-col">
            <div className="mb-2 flex items-center justify-between">
              <div className="label mb-0">Parts to create</div>
              <span className="rounded-full bg-ink/6 px-2.5 py-1 text-[11px] font-semibold text-ink-soft tabular-nums">
                {parts.length} part{parts.length === 1 ? '' : 's'} · {analyzed.reduce((sum, a) => sum + (a.ok ? a.analysis.stats.filledCells : 0), 0)} stitches
              </span>
            </div>

            <div className="thin-scroll max-h-[540px] space-y-3 overflow-y-auto pr-1">
              {parts.length === 0 && (
                <div className="rounded-2xl border border-dashed border-line-strong bg-paper/50 p-5 text-center text-[12px] text-ink-soft">
                  No parts yet. Drag a box over the image to add one.
                </div>
              )}
              {parts.map((part, i) => {
                const res = analyzed[i];
                const color = PART_COLORS[i % PART_COLORS.length]!;
                const selected = part.key === selectedKey;
                const analysis = res && res.ok ? res.analysis : null;
                const partFinishedSize = gauge ? finishedSizeForGrid(part.cols, part.rows, gauge) : null;
                return (
                  <div
                    key={part.key}
                    onClick={() => setSelectedKey(part.key)}
                    className={cn(
                      'rounded-2xl border p-3 transition cursor-pointer',
                      selected ? 'border-ink bg-white shadow-soft' : 'border-line bg-cream/55 hover:border-line-strong hover:bg-white/80',
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 shrink-0 rounded-full ring-2 ring-white" style={{ background: color }} aria-hidden="true" />
                      <input
                        value={part.label}
                        onChange={(e) => updatePart(part.key, { label: e.target.value })}
                        maxLength={60}
                        placeholder={`Part ${i + 1}`}
                        aria-label={`Label for part ${i + 1}`}
                        className="input min-w-0 flex-1 px-2 py-1 text-[13px] font-semibold"
                        onFocus={() => setSelectedKey(part.key)}
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${part.label || `Part ${i + 1}`}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          removePart(part.key);
                        }}
                        disabled={parts.length <= 1}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-cream/70 text-ink-soft transition hover:border-coral/40 hover:text-coral-dark disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="mt-3 flex gap-3">
                      <PartMiniPreview analysis={analysis} />
                      <div className="min-w-0 flex-1">
                        {analysis ? (
                          <>
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-ink-soft">
                              <span className="font-semibold text-ink tabular-nums">
                                {analysis.width}×{analysis.height}
                              </span>
                              <span>cells</span>
                              <span className="text-ink-soft/40">·</span>
                              <span>{analysis.stats.filledCells.toLocaleString()} stitches</span>
                              <span className="text-ink-soft/40">·</span>
                              <span>{analysis.stats.colorsUsed} colors</span>
                            </div>
                            <div className="mt-1 text-[10.5px] text-ink-soft">
                              pitch <span className="font-mono">{round2(part.crop.width / part.cols)}×{round2(part.crop.height / part.rows)}px</span>
                              {partFinishedSize && (
                                <>
                                  {' '}· finished <span className="font-semibold text-teal-dark">{formatFinishedSize(partFinishedSize)}</span>
                                </>
                              )}
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {analysis.palette.slice(0, 10).map((c) => (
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

                    <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                      <NumIn label="Crop X" value={part.crop.x} min={0} max={source.width - 1} integer onChange={(v) => updateCrop(part.key, { x: v })} />
                      <NumIn label="Crop Y" value={part.crop.y} min={0} max={source.height - 1} integer onChange={(v) => updateCrop(part.key, { y: v })} />
                      <NumIn label="Width" value={part.crop.width} min={1} max={source.width} integer onChange={(v) => updateCrop(part.key, { width: v })} />
                      <NumIn label="Height" value={part.crop.height} min={1} max={source.height} integer onChange={(v) => updateCrop(part.key, { height: v })} />
                      <NumIn label="Cols" value={part.cols} min={1} max={200} integer onChange={(v) => updatePart(part.key, { cols: clamp(Math.round(v), 1, 200) })} />
                      <NumIn label="Rows" value={part.rows} min={1} max={200} integer onChange={(v) => updatePart(part.key, { rows: clamp(Math.round(v), 1, 200) })} />
                    </div>
                  </div>
                );
              })}
            </div>

            {shownError && (
              <p className="mt-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
            )}

            <div className="mt-4 pt-2">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!canSubmit}
                className="btn btn-primary w-full py-3 text-[15px]"
              >
                {pending || loadingFile || detecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" strokeWidth={2.4} />}
                Create project ({parts.length} part{parts.length === 1 ? '' : 's'})
                <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
              </button>
              <p className="mt-2.5 text-center text-[11px] leading-relaxed text-ink-soft/80">
                Each part becomes its own editable chart, placed at its source crop so the composite stays true to the mockup.
              </p>
              <button
                type="button"
                onClick={() => {
                  setParts([fallbackPart(source!, parts.length)]);
                  setSelectedKey(null);
                }}
                className="mx-auto mt-2 flex items-center gap-1.5 text-[11.5px] font-semibold text-ink-soft underline-offset-2 hover:text-ink hover:underline"
              >
                <Grid3x3 className="h-3.5 w-3.5" />
                Or add a whole-image single part
              </button>
            </div>
          </div>
        </div>
      )}

      {!source && shownError && (
        <p className="mt-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">{shownError}</p>
      )}
    </div>
  );
}
