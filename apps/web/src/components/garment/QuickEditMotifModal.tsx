import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Copy,
  Eraser,
  ExternalLink,
  Loader2,
  PaintBucket,
  Paintbrush,
  Pipette,
  Plus,
  Redo2,
  Save,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { LIMITS, computeFillCells, type ChartRecord, type GarmentMotifItem, type PaletteColor } from '@stitchgrid/core';
import { AnimatedDialog } from '@/components/AnimatedDialog';
import { api } from '@/lib/api';
import { cn, contrastText } from '@/lib/utils';

type QuickTool = 'paint' | 'erase' | 'fill' | 'eyedropper';

interface QuickEditMotifModalProps {
  open?: boolean;
  motif: GarmentMotifItem;
  source: ChartRecord;
  sharedCount: number;
  onClose: () => void;
  onSavedSource: (updated: ChartRecord) => void;
  onSavedCopy: (motifId: string, created: ChartRecord) => void;
  onOpenFullEditor?: () => void;
}

const SYMBOLS = '●▲■◆★♦♣♠♥○△□◇☆+×=/\\*#%&@ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function cloneCells(cells: number[][]): number[][] {
  return cells.map((row) => [...row]);
}

function nextUniqueSymbol(palette: PaletteColor[]): string {
  const used = new Set(palette.map((p) => p.symbol));
  for (const ch of SYMBOLS) {
    if (!used.has(ch)) return ch;
  }
  return '?';
}

function nextUniqueId(palette: PaletteColor[], base: string): string {
  const used = new Set(palette.map((p) => p.id));
  const clean = base.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'color';
  if (!used.has(clean)) return clean;
  let i = 2;
  while (used.has(`${clean}-${i}`)) i++;
  return `${clean}-${i}`;
}

function floodFill(cells: number[][], startR: number, startC: number, nextVal: number): boolean {
  const target = cells[startR]?.[startC] ?? -1;
  if (target === nextVal) return false;
  const region = computeFillCells(cells, startR, startC);
  if (region.length === 0) return false;
  for (const [r, c] of region) cells[r]![c] = nextVal;
  return true;
}

export function QuickEditMotifModal({
  open = true,
  motif,
  source,
  sharedCount,
  onClose,
  onSavedSource,
  onSavedCopy,
  onOpenFullEditor,
}: QuickEditMotifModalProps) {
  const [cells, setCells] = useState<number[][]>(() => cloneCells(source.cells));
  const [palette, setPalette] = useState<PaletteColor[]>(() => source.palette.map((p) => ({ ...p })));
  const [activeColor, setActiveColor] = useState<number>(() => (source.palette.length > 0 ? 0 : -1));
  const [tool, setTool] = useState<QuickTool>('paint');
  const [newHex, setNewHex] = useState('#22736c');
  const [dirty, setDirty] = useState(false);
  const [savingMode, setSavingMode] = useState<'source' | 'copy' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hoverCell, setHoverCell] = useState<{ r: number; c: number } | null>(null);

  const pastRef = useRef<number[][][]>([]);
  const futureRef = useRef<number[][][]>([]);
  const [, setHistoryTick] = useState(0);
  const paintingRef = useRef(false);
  const strokeChangedRef = useRef(false);
  const cellsRef = useRef(cells);
  cellsRef.current = cells;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cellSize, setCellSize] = useState<number>(() => {
    const maxDim = Math.max(source.width, source.height, 1);
    return Math.max(8, Math.min(28, Math.floor(420 / maxDim)));
  });

  const width = source.width;
  const height = source.height;
  const boardW = width * cellSize;
  const boardH = height * cellSize;

  const fitZoom = useCallback(() => {
    const el = viewportRef.current;
    const availW = Math.max(240, (el?.clientWidth ?? 560) - 48);
    const availH = Math.max(220, (el?.clientHeight ?? 400) - 48);
    const fit = Math.floor(Math.min(availW / Math.max(1, width), availH / Math.max(1, height)));
    setCellSize(Math.max(6, Math.min(34, fit)));
  }, [width, height]);

  useEffect(() => {
    if (!open) return;
    setCells(cloneCells(source.cells));
    setPalette(source.palette.map((p) => ({ ...p })));
    setActiveColor(source.palette.length > 0 ? 0 : -1);
    setTool('paint');
    setDirty(false);
    setSavingMode(null);
    setError(null);
    setHoverCell(null);
    pastRef.current = [];
    futureRef.current = [];
    setHistoryTick((t) => t + 1);
    const raf = window.requestAnimationFrame(() => fitZoom());
    return () => window.cancelAnimationFrame(raf);
  }, [open, motif.id, source.id, source.version, source.cells, source.palette, fitZoom]);

  const pushHistory = useCallback((snapshot: number[][]) => {
    pastRef.current.push(cloneCells(snapshot));
    if (pastRef.current.length > 50) pastRef.current.shift();
    futureRef.current = [];
    setHistoryTick((t) => t + 1);
  }, []);

  const handleUndo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current.push(cloneCells(cellsRef.current));
    setCells(prev);
    setDirty(true);
    setHistoryTick((t) => t + 1);
  }, []);

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(cloneCells(cellsRef.current));
    setCells(next);
    setDirty(true);
    setHistoryTick((t) => t + 1);
  }, []);

  // Keyboard shortcuts (Esc close, Undo/Redo, Tools B/E/G/I, Zoom + / - / 0, Cycle colors [ / ])
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName ?? '';
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!savingMode) onClose();
        return;
      }
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && key === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (key === 'b') setTool('paint');
      else if (key === 'e') setTool('erase');
      else if (key === 'g') setTool('fill');
      else if (key === 'i') setTool('eyedropper');
      else if (e.key === '+' || e.key === '=') setCellSize((s) => Math.min(36, s + 3));
      else if (e.key === '-' || e.key === '_') setCellSize((s) => Math.max(6, s - 3));
      else if (e.key === '0') fitZoom();
      else if (e.key === '[' && palette.length > 0) {
        setActiveColor((idx) => (idx <= 0 ? palette.length - 1 : idx - 1));
        setTool('paint');
      } else if (e.key === ']' && palette.length > 0) {
        setActiveColor((idx) => (idx + 1) % palette.length);
        setTool('paint');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleUndo, handleRedo, onClose, savingMode, fitZoom, palette.length]);

  // Draw crisp pixel canvas with checkerboard background for empty cells
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(boardW * dpr);
    canvas.height = Math.round(boardH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (let r = 0; r < height; r++) {
      const y = r * cellSize;
      const row = cells[r];
      for (let c = 0; c < width; c++) {
        const x = c * cellSize;
        const idx = row?.[c] ?? -1;
        if (idx >= 0 && palette[idx]) {
          ctx.fillStyle = palette[idx]!.hex;
          ctx.fillRect(x, y, cellSize, cellSize);
        } else {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#f6f0e4' : '#ebe3d3';
          ctx.fillRect(x, y, cellSize, cellSize);
        }
      }
    }

    // Crisp grid lines when cells are large enough
    if (cellSize >= 6) {
      ctx.lineWidth = 1;
      for (let c = 0; c <= width; c++) {
        const x = Math.round(c * cellSize) + 0.5;
        ctx.strokeStyle = c % 5 === 0 ? 'rgba(29,43,47,0.28)' : 'rgba(29,43,47,0.09)';
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, boardH);
        ctx.stroke();
      }
      for (let r = 0; r <= height; r++) {
        const y = Math.round(r * cellSize) + 0.5;
        const fromBottom = height - r;
        ctx.strokeStyle = fromBottom % 5 === 0 ? 'rgba(29,43,47,0.28)' : 'rgba(29,43,47,0.09)';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(boardW, y);
        ctx.stroke();
      }
    }

    // Hover cell outline
    if (hoverCell && hoverCell.r >= 0 && hoverCell.r < height && hoverCell.c >= 0 && hoverCell.c < width) {
      ctx.strokeStyle = '#e0603c';
      ctx.lineWidth = 2;
      ctx.strokeRect(hoverCell.c * cellSize + 1, hoverCell.r * cellSize + 1, Math.max(1, cellSize - 2), Math.max(1, cellSize - 2));
    }
  }, [boardW, boardH, cellSize, cells, palette, width, height, hoverCell]);

  const pointToCell = useCallback(
    (clientX: number, clientY: number): { r: number; c: number } | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const c = Math.floor((clientX - rect.left) / cellSize);
      const r = Math.floor((clientY - rect.top) / cellSize);
      if (r < 0 || r >= height || c < 0 || c >= width) return null;
      return { r, c };
    },
    [cellSize, width, height],
  );

  const applyAtCell = useCallback(
    (r: number, c: number, firstClick: boolean) => {
      const cur = cellsRef.current;
      const val = cur[r]?.[c] ?? -1;

      if (tool === 'eyedropper') {
        if (val >= 0 && val < palette.length) {
          setActiveColor(val);
          setTool('paint');
        } else {
          setTool('erase');
        }
        return;
      }

      if (tool === 'fill') {
        if (!firstClick) return;
        const targetVal = activeColor >= 0 && activeColor < palette.length ? activeColor : -1;
        const next = cloneCells(cur);
        if (floodFill(next, r, c, targetVal)) {
          pushHistory(cur);
          setCells(next);
          setDirty(true);
        }
        return;
      }

      const paintVal = tool === 'erase' ? -1 : activeColor >= 0 && activeColor < palette.length ? activeColor : -1;
      if (val === paintVal) return;

      if (!strokeChangedRef.current) {
        pushHistory(cur);
        strokeChangedRef.current = true;
      }
      const next = cloneCells(cur);
      next[r]![c] = paintVal;
      setCells(next);
      setDirty(true);
    },
    [tool, activeColor, palette.length, pushHistory],
  );

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const cell = pointToCell(e.clientX, e.clientY);
    if (!cell) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore pointer capture errors on synthetic/unsupported pointers */
    }
    paintingRef.current = true;
    strokeChangedRef.current = false;
    applyAtCell(cell.r, cell.c, true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cell = pointToCell(e.clientX, e.clientY);
    setHoverCell(cell);
    if (!paintingRef.current || !cell) return;
    applyAtCell(cell.r, cell.c, false);
  };

  const handlePointerUp = () => {
    paintingRef.current = false;
    strokeChangedRef.current = false;
  };

  const handleAddColor = () => {
    if (palette.length >= LIMITS.maxPalette) return;
    const hex = newHex.toLowerCase();
    const existingIdx = palette.findIndex((p) => p.hex.toLowerCase() === hex);
    if (existingIdx >= 0) {
      setActiveColor(existingIdx);
      setTool('paint');
      return;
    }
    const added: PaletteColor = {
      id: nextUniqueId(palette, `color-${palette.length + 1}`),
      name: `Color ${palette.length + 1}`,
      hex,
      symbol: nextUniqueSymbol(palette),
    };
    const nextIdx = palette.length;
    setPalette((prev) => [...prev, added]);
    setActiveColor(nextIdx);
    setTool('paint');
    setDirty(true);
  };

  const handleSaveSource = async () => {
    setError(null);
    setSavingMode('source');
    try {
      const updated = await api.replaceState(
        source.id,
        {
          width,
          height,
          cells,
          palette: palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol, ...(c.stitch ? { stitch: c.stitch } : {}) })),
          note: 'Quick edit in Garment Studio',
          gauge: source.gauge ?? null,
        },
        source.version,
      );
      onSavedSource(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update source chart.');
    } finally {
      setSavingMode(null);
    }
  };

  const handleSaveCopy = async () => {
    setError(null);
    setSavingMode('copy');
    try {
      const baseTitle = source.title.replace(/\s*\(edited\)$/i, '').slice(0, 68);
      const created = await api.createChart({
        title: `${baseTitle} (edited)`,
        craft: source.craft,
        width,
        height,
        palette: palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol, ...(c.stitch ? { stitch: c.stitch } : {}) })),
        cells,
        gauge: source.gauge ?? null,
        note: `Detached copy edited from "${source.title}" in Garment Studio.`,
      });
      onSavedCopy(motif.id, created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save detached copy.');
    } finally {
      setSavingMode(null);
    }
  };

  const toolButtons: Array<{ id: QuickTool; label: string; shortcut: string; icon: typeof Paintbrush }> = useMemo(
    () => [
      { id: 'paint', label: 'Paint', shortcut: 'B', icon: Paintbrush },
      { id: 'erase', label: 'Erase', shortcut: 'E', icon: Eraser },
      { id: 'fill', label: 'Fill', shortcut: 'G', icon: PaintBucket },
      { id: 'eyedropper', label: 'Pick', shortcut: 'I', icon: Pipette },
    ],
    [],
  );

  return (
    <AnimatedDialog
      open={open}
      onClose={onClose}
      canClose={!savingMode}
      closeOnEscape={false}
      containerClassName="p-3 sm:p-6"
      backdropClassName="bg-ink/45 backdrop-blur-sm"
      panelClassName="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-line-strong bg-cream shadow-pop"
      aria-label={`Quick edit ${motif.label}`}
    >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate font-display text-lg font-semibold text-ink">
              Quick edit: {motif.label}
            </h2>
            <p className="mt-0.5 text-[11.5px] text-ink-soft tabular-nums">
              Source chart “{source.title}” · {width}×{height} px
              {sharedCount > 1 && (
                <span className="ml-1.5 font-semibold text-coral-dark">
                  · Shared by {sharedCount} motifs
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(savingMode)}
            onClick={onClose}
            className="icon-btn shrink-0"
            aria-label="Close quick editor"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Tools & Palette rail */}
          <div className="thin-scroll flex shrink-0 flex-col gap-4 border-b border-line bg-paper/45 p-4 md:w-64 md:overflow-y-auto md:border-b-0 md:border-r">
            {/* Tools */}
            <div>
              <div className="mb-1.5 text-[11px] font-semibold text-ink-soft">Tool</div>
              <div className="grid grid-cols-4 gap-1">
                {toolButtons.map(({ id, label, shortcut, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTool(id)}
                    aria-pressed={tool === id}
                    title={`${label} (${shortcut})`}
                    className={cn(
                      'flex flex-col items-center gap-0.5 rounded-xl border px-1.5 py-2 text-[10.5px] font-semibold transition',
                      tool === id
                        ? 'border-ink bg-ink text-cream'
                        : 'border-line bg-white text-ink-soft hover:border-ink/30 hover:text-ink',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                    <span className={cn('font-mono text-[9px]', tool === id ? 'text-cream/65' : 'text-ink-soft/65')}>
                      {shortcut}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Undo/Redo + Zoom */}
            <div className="flex items-center justify-between gap-2">
              <div className="toolbar-group">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={pastRef.current.length === 0}
                  className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
                  title="Undo (⌘Z)"
                  aria-label="Undo"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={futureRef.current.length === 0}
                  className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
                  title="Redo (⌘⇧Z)"
                  aria-label="Redo"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="toolbar-group">
                <button
                  type="button"
                  onClick={() => setCellSize((s) => Math.max(6, s - 3))}
                  className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 text-[10.5px] font-semibold text-ink tabular-nums">{cellSize}px</span>
                <button
                  type="button"
                  onClick={() => setCellSize((s) => Math.min(36, s + 3))}
                  className="icon-btn h-7 w-7 sm:h-7 sm:w-7"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Palette */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-ink-soft">Palette ({palette.length})</span>
                <button
                  type="button"
                  onClick={() => setTool('erase')}
                  className={cn(
                    'text-[10.5px] font-semibold hover:underline',
                    tool === 'erase' ? 'text-coral-dark' : 'text-ink-soft',
                  )}
                >
                  Empty (bg)
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {palette.map((sw, idx) => {
                  const active = tool !== 'erase' && activeColor === idx;
                  return (
                    <button
                      key={`${sw.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        setActiveColor(idx);
                        if (tool === 'erase') setTool('paint');
                      }}
                      title={`${sw.name} (${sw.hex})`}
                      aria-label={`Select color ${sw.name}`}
                      className={cn(
                        'flex h-8 w-8 items-center justify-center rounded-lg border text-[11px] font-bold transition',
                        active
                          ? 'scale-105 border-ink ring-2 ring-teal/50'
                          : 'border-ink/20 hover:scale-105',
                      )}
                      style={{ backgroundColor: sw.hex, color: contrastText(sw.hex) }}
                    >
                      {active ? '✓' : ''}
                    </button>
                  );
                })}
              </div>

              <div className="mt-2.5 flex items-center gap-1.5">
                <input
                  type="color"
                  value={newHex}
                  onChange={(e) => setNewHex(e.target.value)}
                  className="h-8 w-9 shrink-0 cursor-pointer rounded-lg border border-line bg-white p-0.5"
                  aria-label="Pick new yarn color"
                />
                <button
                  type="button"
                  onClick={handleAddColor}
                  disabled={palette.length >= LIMITS.maxPalette}
                  className="btn btn-outline flex-1 px-2.5 py-1.5 text-[11px]"
                >
                  <Plus className="h-3.5 w-3.5" /> Add color
                </button>
              </div>
            </div>

            {hoverCell && (
              <div className="mt-auto text-[11px] text-ink-soft tabular-nums">
                Row {height - hoverCell.r}, Col {hoverCell.c + 1}
              </div>
            )}
          </div>

          {/* Pixel Canvas Viewport */}
          <div
            ref={viewportRef}
            className="editor-bg thin-scroll flex min-h-[260px] flex-1 items-center justify-center overflow-auto p-5"
          >
            <div className="overflow-hidden rounded-xl border border-line-strong bg-white shadow-soft">
              <canvas
                ref={canvasRef}
                style={{ width: boardW, height: boardH }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onPointerLeave={() => {
                  setHoverCell(null);
                  handlePointerUp();
                }}
                className="block cursor-crosshair touch-none select-none"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-line bg-cream px-5 py-3">
          <div className="min-w-0 text-[11.5px]">
            {error ? (
              <span className="font-semibold text-coral-dark">{error}</span>
            ) : sharedCount > 1 ? (
              <span className="text-ink-soft">
                “Update source” refreshes all {sharedCount} placements of this chart.
              </span>
            ) : (
              <span className="text-ink-soft">
                {dirty ? 'Unsaved changes — sync back to Garment Studio on save.' : 'Click or drag on the grid to touch up stitches.'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenFullEditor && (
              <button
                type="button"
                disabled={Boolean(savingMode)}
                onClick={async () => {
                  if (dirty) {
                    setError(null);
                    setSavingMode('source');
                    try {
                      const updated = await api.replaceState(
                        source.id,
                        {
                          width,
                          height,
                          cells,
                          palette: palette.map((c) => ({
                            id: c.id,
                            name: c.name,
                            hex: c.hex,
                            symbol: c.symbol,
                            ...(c.stitch ? { stitch: c.stitch } : {}),
                          })),
                          note: 'Quick edit before opening full chart editor',
                          gauge: source.gauge ?? null,
                        },
                        source.version,
                      );
                      onSavedSource(updated);
                      onOpenFullEditor();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Could not save before opening editor.');
                      setSavingMode(null);
                    }
                    return;
                  }
                  onOpenFullEditor();
                }}
                className="btn btn-outline px-3 py-1.5 text-xs text-teal-dark hover:border-teal/50"
                title={dirty ? 'Save quick edits and open full Chart Editor' : 'Open motif in full Chart Editor for layers, shapes & resizing'}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                {dirty ? 'Save & open editor' : 'Open in Chart Editor'}
              </button>
            )}
            <button
              type="button"
              disabled={Boolean(savingMode)}
              onClick={onClose}
              className="btn btn-outline px-3 py-1.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={Boolean(savingMode)}
              onClick={() => void handleSaveCopy()}
              className="btn btn-outline px-3 py-1.5 text-xs"
              title="Create a new chart and switch only this motif to it"
            >
              {savingMode === 'copy' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
              Save as copy
            </button>
            <button
              type="button"
              disabled={Boolean(savingMode)}
              onClick={() => void handleSaveSource()}
              className="btn btn-primary px-3.5 py-1.5 text-xs"
              title="Save directly to the source chart and re-compose Garment Studio"
            >
              {savingMode === 'source' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
              Update source chart
            </button>
          </div>
        </div>
    </AnimatedDialog>
  );
}
