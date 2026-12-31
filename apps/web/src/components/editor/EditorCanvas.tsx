import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { flattenLayers, gridColLabel, gridRowLabel, resolveChartLayers, type ChartOp, type ChartRecord, type RepeatMatch } from '@stitchgrid/core';
import { cn, contrastText, linePoints } from '@/lib/utils';
import { GRID_CONTRAST_STYLES, numberIndexesForMode, type EditorViewOptions } from '@/lib/editor-view';
import { clampMoveOffset, isCellsSelection, keyOf, parseKey, planNonOverwritingMove, rasterizePolygonCells, selectionBounds, type CellsSelectionMode, type RectSelection, type SelectCombineOp, type SelectShapeMode, type Selection, type WandMode } from '@/lib/selection';
import { layerHighlightBlink, type LayerHighlight } from '@/lib/layer-highlight';
import { DEFAULT_FILL_SETTINGS, mirroredFillTargets as mirroredCells, planFill, type FillSettings } from '@/lib/fill';
import { PointerOwnership, coalescedPointerSamples } from '@/lib/tablet-input';

export type { Selection } from '@/lib/selection';

export type Tool = 'draw' | 'erase' | 'select' | 'wand' | 'fill' | 'line' | 'rect' | 'eyedrop';

export interface SymmetryMode {
  /** Mirror left ↔ right across the vertical center axis. */
  horizontal: boolean;
  /** Mirror top ↕ bottom across the horizontal center axis. */
  vertical: boolean;
}

const NO_SYMMETRY: SymmetryMode = { horizontal: false, vertical: false };

export interface ClipboardData {
  width: number;
  height: number;
  /** rows x cols of palette color ids (null = empty cell) */
  cells: Array<Array<string | null>>;
  /**
   * Optional 0-based "row,col" offsets for an irregular pixel-set copy. When present only these
   * cells are rendered and pasted, so holes in the shape never overwrite existing stitches.
   */
  mask?: string[];
  mode?: CellsSelectionMode;
  colorId?: string;
  colorIds?: string[];
  label?: string;
}

interface Cell {
  row: number;
  col: number;
}

interface StrokeState {
  colorId: string | null;
  cells: Map<string, { row: number; col: number; colorId: string | null }>;
  last: Cell;
}

interface DraftState {
  tool: 'line' | 'rect';
  start: Cell;
  end: Cell;
}

interface EditorCanvasProps {
  doc: ChartRecord;
  cellSize: number;
  tool: Tool;
  colorId: string;
  showSymbols: boolean;
  view: EditorViewOptions;
  selection: Selection | null;
  /** Non-null while the editor is in “click to place” paste mode. */
  paste: ClipboardData | null;
  wandMode: WandMode;
  /** Shape mode for the Select tool (box, freeform lasso, or paint single cells). */
  selectShape?: SelectShapeMode;
  /** Combine mode for the Select tool (replace, add, subtract, or intersect). */
  selectOp?: SelectCombineOp;
  /** Active editing layer (used for accurate move previews and fills). */
  activeLayerId?: string;
  /** Fill tool boundary/matching options (defaults to visible-layer boundaries, connected, exact color). */
  fillSettings?: FillSettings;
  /** True during a two-finger pinch/pan gesture; cancels in-progress drawing. */
  gestureActive?: boolean;
  onOps: (ops: ChartOp[], label: string) => void;
  onNotify?: (text: string, kind?: 'info' | 'success' | 'error') => void;
  onPickColor: (paletteIndex: number) => void;
  onHover: (cell: Cell | null) => void;
  onSelectionChange: (sel: Selection | null) => void;
  /** Optional modifier-aware box selection commit (add / subtract / intersect). */
  onSelectionBox?: (sel: RectSelection, op: SelectCombineOp) => void;
  /** Optional freeform lasso / brush cell selection commit. */
  onSelectionCells?: (keys: string[], mode: 'lasso' | 'brush', op: SelectCombineOp) => void;
  onMoveSelection: (dRow: number, dCol: number, allowOutside?: boolean, copy?: boolean) => void;
  onPasteAt: (row: number, col: number) => void;
  onColorWand: (row: number, col: number, modifiers?: { add?: boolean; subtract?: boolean }) => void;
  /** Live preview hook: reports un-committed stroke / shape cells while dragging (null when done). */
  onLiveStroke?: (cells: Array<{ row: number; col: number; colorId: string | null }> | null) => void;
  /** Optional mirror symmetry drawing modifiers. */
  symmetry?: SymmetryMode;
  /** Optional right-click context menu handler with pointer position and 1-based cell (if inside grid). */
  onContextMenu?: (info: { clientX: number; clientY: number; cell: Cell | null }) => void;
  /** Whether touch/finger input may ink directly. When false, touch pans instead (pen-first tablets). */
  allowTouchInk?: boolean;
  /** Fires on pen input so the parent can suppress palm touches around pen use. Argument is whether the pen owns a drag. */
  onPenEvent?: (active: boolean) => void;
  /** Optional detected repeat overlay (motif copy outlines + copy numbers) shown while reviewing a split. */
  repeatPreview?: RepeatMatch | null;
  /** Optional 1-based copy index hovered in the repeat review drawer to spotlight on canvas. */
  hoveredRepeatCopy?: number | null;
  /** Optional 1-based cells that differ in a near-exact repeat match. */
  repeatMismatches?: Array<{ row: number; col: number }> | null;
  /** Selected layer/group highlight overlay on the canvas. */
  layerHighlight?: LayerHighlight | null;
  /** High-resolution timestamp of when the highlight was triggered, used for the blink animation. */
  layerHighlightStartedAt?: number | null;
}

export interface EditorCanvasHandle {
  /** Commit any in-flight stroke/shape/selection drag before an external action (undo, redo, export). */
  flushActiveStroke: () => void;
  /** Discard any in-flight gesture and release pointer capture. */
  cancelActiveStroke: () => void;
  /** True while a pointer owns an uncommitted stroke/shape/selection gesture. */
  hasActiveStroke: () => boolean;
}

const BG = '#fbfaf7';

function normalizeSel(a: Cell, b: Cell): RectSelection {
  return {
    row1: Math.min(a.row, b.row),
    col1: Math.min(a.col, b.col),
    row2: Math.max(a.row, b.row),
    col2: Math.max(a.col, b.col),
  };
}

function insideSel(cell: Cell, sel: RectSelection): boolean {
  return cell.row >= sel.row1 && cell.row <= sel.row2 && cell.col >= sel.col1 && cell.col <= sel.col2;
}

export const EditorCanvas = forwardRef<EditorCanvasHandle, EditorCanvasProps>(function EditorCanvas(props, ref) {
  const { doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, selectShape = 'rect', selectOp = 'replace', activeLayerId, fillSettings = DEFAULT_FILL_SETTINGS, gestureActive = false, onOps, onNotify, onPickColor, onHover, onSelectionChange, onSelectionBox, onSelectionCells, onMoveSelection, onPasteAt, onColorWand, onLiveStroke, symmetry = NO_SYMMETRY, onContextMenu, allowTouchInk = false, onPenEvent, repeatPreview = null, hoveredRepeatCopy = null, repeatMismatches = null, layerHighlight = null, layerHighlightStartedAt = null } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<Cell | null>(null);
  const strokeRef = useRef<StrokeState | null>(null);
  const draftRef = useRef<DraftState | null>(null);
  const selDraftRef = useRef<{ anchor: Cell; current: Cell; op: SelectCombineOp } | null>(null);
  const lassoDraftRef = useRef<{ points: Cell[]; op: SelectCombineOp } | null>(null);
  const brushDraftRef = useRef<{ cells: Set<string>; last: Cell; op: SelectCombineOp } | null>(null);
  const moveRef = useRef<{ start: Cell; sel: Selection; copy: boolean } | null>(null);
  const moveOffsetRef = useRef<{ dRow: number; dCol: number } | null>(null);
  const colDragRef = useRef<{ anchor: number; last: number } | null>(null);
  const rowDragRef = useRef<{ anchor: number; last: number } | null>(null);
  const hoverRef = useRef<Cell | null>(null);
  const rafRef = useRef<number | null>(null);
  const ownershipRef = useRef(new PointerOwnership());
  const flushRef = useRef<() => void>(() => {});
  /** Cached canvas box; refreshed on pointerdown, resize/scroll, and doc/zoom changes. Avoids layout reads in move handlers. */
  const rectRef = useRef<DOMRect | null>(null);
  /** Offscreen committed-cells layer (background + doc fills + symbols); live stroke/overlays blit it. */
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const baseDepsRef = useRef<{ doc: ChartRecord; cellSize: number; showSymbols: boolean; cssW: number; cssH: number; dpr: number } | null>(null);
  const propsRef = useRef({ doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, selectShape, selectOp, activeLayerId, fillSettings, gestureActive, onOps, onNotify, onPickColor, onHover, onSelectionChange, onSelectionBox, onSelectionCells, onMoveSelection, onPasteAt, onColorWand, onLiveStroke, symmetry, onContextMenu, allowTouchInk, onPenEvent, repeatPreview, hoveredRepeatCopy, repeatMismatches, layerHighlight, layerHighlightStartedAt });
  propsRef.current = { doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, selectShape, selectOp, activeLayerId, fillSettings, gestureActive, onOps, onNotify, onPickColor, onHover, onSelectionChange, onSelectionBox, onSelectionCells, onMoveSelection, onPasteAt, onColorWand, onLiveStroke, symmetry, onContextMenu, allowTouchInk, onPenEvent, repeatPreview, hoveredRepeatCopy, repeatMismatches, layerHighlight, layerHighlightStartedAt };
  const fillPreviewCacheRef = useRef<{
    doc: ChartRecord;
    activeLayerId?: string;
    selection: Selection | null;
    fillSettings: FillSettings;
    symmetry: SymmetryMode;
    row: number;
    col: number;
    colorId: string;
    cells: Array<[number, number]>;
  } | null>(null);

  const refreshRect = useCallback(() => {
    rectRef.current = canvasRef.current?.getBoundingClientRect() ?? null;
    return rectRef.current;
  }, []);

  const getRect = useCallback(() => {
    if (rectRef.current) return rectRef.current;
    rectRef.current = canvasRef.current?.getBoundingClientRect() ?? null;
    return rectRef.current;
  }, []);

  const emitPen = useCallback((active: boolean) => {
    propsRef.current.onPenEvent?.(active);
  }, []);

  useEffect(() => {
    rectRef.current = null;
  }, [doc, cellSize]);

  useEffect(() => {
    const invalidate = () => {
      rectRef.current = null;
    };
    window.addEventListener('scroll', invalidate, true);
    window.addEventListener('resize', invalidate);
    return () => {
      window.removeEventListener('scroll', invalidate, true);
      window.removeEventListener('resize', invalidate);
    };
  }, []);

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      propsRef.current.onLiveStroke?.(null);
      if (propsRef.current.onPenEvent) propsRef.current.onPenEvent(false);
    },
    [],
  );

  const setHoverCell = useCallback((cell: Cell | null) => {
    const prev = hoverRef.current;
    if (prev?.row === cell?.row && prev?.col === cell?.col) return;
    hoverRef.current = cell;
    setHover(cell);
    propsRef.current.onHover(cell);
  }, []);

  /** Convert viewport client coordinates to a 1-based cell. Outside the grid → null (or clamped when requested). */
  const cellFromClientPoint = useCallback(
    (clientX: number, clientY: number, clamp = false): Cell | null => {
      const { doc: d } = propsRef.current;
      const rect = getRect();
      if (!rect || rect.width === 0 || rect.height === 0) return null;
      let x = ((clientX - rect.left) / rect.width) * d.width;
      let y = ((clientY - rect.top) / rect.height) * d.height;
      if (clamp) {
        x = Math.min(Math.max(x, 0), d.width - 0.0001);
        y = Math.min(Math.max(y, 0), d.height - 0.0001);
      } else if (x < 0 || y < 0 || x >= d.width || y >= d.height) {
        return null;
      }
      return { row: Math.floor(y) + 1, col: Math.floor(x) + 1 };
    },
    [getRect],
  );

  /** Convert a pointer event to a 1-based cell. Outside the grid → null (or clamped when requested). */
  const cellFromEvent = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, clamp = false): Cell | null => cellFromClientPoint(e.clientX, e.clientY, clamp),
    [cellFromClientPoint],
  );

  /** Like cellFromEvent, but keeps counting cells past the grid edges (negative / oversized indices). */
  const cellFromEventUnbounded = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>): Cell | null => {
      const { doc: d } = propsRef.current;
      const rect = getRect();
      if (!rect || rect.width === 0 || rect.height === 0) return null;
      const x = ((e.clientX - rect.left) / rect.width) * d.width;
      const y = ((e.clientY - rect.top) / rect.height) * d.height;
      return { row: Math.floor(y) + 1, col: Math.floor(x) + 1 };
    },
    [getRect],
  );

  /** Paint the committed document (background, filled cells, symbols) to an offscreen layer. */
  const ensureBaseLayer = useCallback(
    (d: ChartRecord, cs: number, cssW: number, cssH: number, dpr: number, symbols: boolean) => {
      const deps = baseDepsRef.current;
      if (
        !deps ||
        deps.doc !== d ||
        deps.cellSize !== cs ||
        deps.showSymbols !== symbols ||
        deps.cssW !== cssW ||
        deps.cssH !== cssH ||
        deps.dpr !== dpr
      ) {
        let base = baseCanvasRef.current;
        if (!base) {
          base = document.createElement('canvas');
          baseCanvasRef.current = base;
        }
        const bw = Math.max(1, Math.round(cssW * dpr));
        const bh = Math.max(1, Math.round(cssH * dpr));
        if (base.width !== bw || base.height !== bh) {
          base.width = bw;
          base.height = bh;
        }
        const bctx = base.getContext('2d');
        if (!bctx) return null;
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        bctx.clearRect(0, 0, cssW, cssH);
        bctx.fillStyle = BG;
        bctx.fillRect(0, 0, cssW, cssH);
        for (let r = 0; r < d.height; r++) {
          for (let c = 0; c < d.width; c++) {
            const idx = d.cells[r]?.[c] ?? -1;
            if (idx < 0 || idx >= d.palette.length) continue;
            bctx.fillStyle = d.palette[idx]!.hex;
            bctx.fillRect(c * cs, r * cs, cs, cs);
          }
        }
        if (symbols && cs >= 12) {
          bctx.textAlign = 'center';
          bctx.textBaseline = 'middle';
          bctx.font = `700 ${Math.max(8, Math.floor(cs * 0.5))}px "DM Sans Variable", "DM Sans", system-ui, sans-serif`;
          for (let r = 0; r < d.height; r++) {
            for (let c = 0; c < d.width; c++) {
              const idx = d.cells[r]?.[c] ?? -1;
              if (idx < 0 || idx >= d.palette.length) continue;
              const color = d.palette[idx]!;
              bctx.fillStyle = contrastText(color.hex);
              bctx.fillText(color.symbol, c * cs + cs / 2, r * cs + cs / 2 + 1);
            }
          }
        }
        baseDepsRef.current = { doc: d, cellSize: cs, showSymbols: symbols, cssW, cssH, dpr };
      }
      return baseCanvasRef.current;
    },
    [],
  );

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const p = propsRef.current;
    const d = p.doc;
    const cs = p.cellSize;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = d.width * cs;
    const cssH = d.height * cs;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colorById = new Map(d.palette.map((c) => [c.id, c] as const));
    const symbols = p.showSymbols && cs >= 12;
    const symbolFont = `700 ${Math.max(8, Math.floor(cs * 0.5))}px "DM Sans Variable", "DM Sans", system-ui, sans-serif`;
    const stroke = strokeRef.current;
    const strokeMap = stroke?.cells;
    const shape = draftRef.current;
    const shapeSet = new Set<string>();
    if (shape) {
      const sym = p.symmetry;
      const addShapeCell = (r: number, c: number) => {
        for (const m of mirroredCells(r, c, d.width, d.height, sym)) shapeSet.add(`${m.row - 1},${m.col - 1}`);
      };
      if (shape.tool === 'line') {
        for (const [r, c] of linePoints(shape.start.row, shape.start.col, shape.end.row, shape.end.col)) addShapeCell(r, c);
      } else {
        const r1 = Math.min(shape.start.row, shape.end.row);
        const r2 = Math.max(shape.start.row, shape.end.row);
        const c1 = Math.min(shape.start.col, shape.end.col);
        const c2 = Math.max(shape.start.col, shape.end.col);
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) addShapeCell(r, c);
      }
    }

    // Move preview shifts the active layer's cells and flattens all layers so lower layers show through.
    const moveOff = moveOffsetRef.current;
    const moveActive = Boolean(moveRef.current && moveOff && (moveOff.dRow !== 0 || moveOff.dCol !== 0));
    let movePreviewCells: number[][] | null = null;
    if (moveActive && moveRef.current && moveOff) {
      const resolved = resolveChartLayers(d);
      const target =
        resolved.layers.find((l) => l.id === (p.activeLayerId ?? resolved.activeLayerId)) ??
        resolved.layers[resolved.layers.length - 1]!;
      const source = target.cells.map((row) => row.slice());
      const next = target.cells;
      const s = moveRef.current.sel;
      const plan = planNonOverwritingMove(source, d.width, d.height, s, moveOff.dRow, moveOff.dCol, moveRef.current.copy);
      for (const [key, idx] of plan.changes) {
        const [r, c] = parseKey(key);
        if (next[r - 1]) next[r - 1]![c - 1] = idx;
      }
      movePreviewCells = flattenLayers(resolved.layers, d.width, d.height);
    }

    // Paste preview anchored at the hovered cell (top-left of the pasted block)
    const paste = p.paste;
    const hv = hoverRef.current;
    let pasteMap: Map<string, string | null> | null = null;
    if (paste && hv) {
      pasteMap = new Map();
      const pasteMask = paste.mask ? new Set(paste.mask) : null;
      for (let i = 0; i < paste.height; i++) {
        for (let j = 0; j < paste.width; j++) {
          if (pasteMask && !pasteMask.has(`${i},${j}`)) continue;
          const nr = hv.row + i;
          const nc = hv.col + j;
          if (nr < 1 || nr > d.height || nc < 1 || nc > d.width) continue;
          const cid = paste.cells[i]?.[j] ?? null;
          pasteMap.set(`${nr - 1},${nc - 1}`, cid && colorById.has(cid) ? cid : null);
        }
      }
    }

    // Fill hover preview: use the exact same planner as the click so layers, selection clipping and options match.
    let fillPreviewCells: Array<[number, number]> | null = null;
    if (p.tool === 'fill' && hv && p.colorId && !paste && !shape && !(strokeMap && strokeMap.size > 0)) {
      const cached = fillPreviewCacheRef.current;
      if (
        cached &&
        cached.doc === d &&
        cached.activeLayerId === p.activeLayerId &&
        cached.selection === (p.selection ?? null) &&
        cached.fillSettings === p.fillSettings &&
        cached.symmetry === p.symmetry &&
        cached.row === hv.row &&
        cached.col === hv.col &&
        cached.colorId === p.colorId
      ) {
        fillPreviewCells = cached.cells;
      } else {
        const targets = mirroredCells(hv.row, hv.col, d.width, d.height, p.symmetry);
        const plan = planFill(d, p.activeLayerId, targets, p.colorId, p.selection ?? null, p.fillSettings);
        const cells = plan.ops.length > 0 ? plan.previewCells : [];
        fillPreviewCacheRef.current = {
          doc: d,
          activeLayerId: p.activeLayerId,
          selection: p.selection ?? null,
          fillSettings: p.fillSettings,
          symmetry: p.symmetry,
          row: hv.row,
          col: hv.col,
          colorId: p.colorId,
          cells,
        };
        fillPreviewCells = cells;
      }
    }

    const drawSymbol = (rx: number, ry: number, color: { hex: string; symbol: string }) => {
      if (!symbols) return;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = symbolFont;
      ctx.fillStyle = contrastText(color.hex);
      ctx.fillText(color.symbol, rx + cs / 2, ry + cs / 2 + 1);
    };

    /** Fill an overridden cell (opaque background first so base content never shows through). */
    const paintOverlayCell = (rx: number, ry: number, cid: string | null, alpha = 1) => {
      ctx.fillStyle = BG;
      ctx.fillRect(rx, ry, cs, cs);
      if (!cid) return;
      const color = colorById.get(cid);
      if (!color) return;
      ctx.fillStyle = color.hex;
      if (alpha !== 1) ctx.globalAlpha = alpha;
      ctx.fillRect(rx, ry, cs, cs);
      ctx.globalAlpha = 1;
      drawSymbol(rx, ry, color);
    };

    const drawGridAndBorder = () => {
      // Grid lines — single cells, every 5th, every 10th with increasing contrast
      if (p.view.showGrid) {
        const gridStyle = GRID_CONTRAST_STYLES[p.view.gridContrast] ?? GRID_CONTRAST_STYLES.standard;
        const scale = Math.max(0.7, Math.min(1.5, cs / 24));
        const minorWidth = Math.max(0.35, gridStyle.minorWidth * scale);
        const midWidth = Math.max(0.45, gridStyle.midWidth * scale);
        const majorWidth = Math.max(0.6, gridStyle.majorWidth * scale);
        const drawVertical = (i: number, kind: 'minor' | 'mid' | 'major') => {
          const opacity = kind === 'major' ? gridStyle.majorOpacity : kind === 'mid' ? gridStyle.midOpacity : gridStyle.minorOpacity;
          ctx.strokeStyle = `rgba(29,43,47,${opacity.toFixed(3)})`;
          ctx.lineWidth = kind === 'major' ? majorWidth : kind === 'mid' ? midWidth : minorWidth;
          ctx.beginPath();
          ctx.moveTo(i * cs, 0);
          ctx.lineTo(i * cs, cssH);
          ctx.stroke();
        };
        const drawHorizontal = (i: number, kind: 'minor' | 'mid' | 'major') => {
          const opacity = kind === 'major' ? gridStyle.majorOpacity : kind === 'mid' ? gridStyle.midOpacity : gridStyle.minorOpacity;
          ctx.strokeStyle = `rgba(29,43,47,${opacity.toFixed(3)})`;
          ctx.lineWidth = kind === 'major' ? majorWidth : kind === 'mid' ? midWidth : minorWidth;
          ctx.beginPath();
          ctx.moveTo(0, i * cs);
          ctx.lineTo(cssW, i * cs);
          ctx.stroke();
        };
        if (cs >= 12) {
          for (let i = 1; i < d.width; i++) drawVertical(i, i % 10 === 0 ? 'major' : i % 5 === 0 ? 'mid' : 'minor');
          for (let i = 1; i < d.height; i++) drawHorizontal(i, i % 10 === 0 ? 'major' : i % 5 === 0 ? 'mid' : 'minor');
        } else if (cs >= 2) {
          for (let i = 5; i < d.width; i += 5) drawVertical(i, i % 10 === 0 ? 'major' : 'mid');
          for (let i = 5; i < d.height; i += 5) drawHorizontal(i, i % 10 === 0 ? 'major' : 'mid');
        }
      }
      ctx.strokeStyle = 'rgba(29,43,47,0.6)';
      ctx.lineWidth = cs < 2 ? 1 : 1.5;
      ctx.strokeRect(0.5, 0.5, Math.max(0, cssW - 1), Math.max(0, cssH - 1));
    };

    const drawLayerHighlight = (hl: LayerHighlight, elapsedMs: number) => {
      const selected = new Set(hl.cells);
      const has = (r: number, c: number) => selected.has(`${r},${c}`);
      const rgb = hl.kind === 'group' ? '109,89,176' : '34,115,108';
      const pulse = layerHighlightBlink(elapsedMs);
      const points: Array<[number, number]> = [];
      for (const key of hl.cells) {
        const [r, c] = parseKey(key);
        if (r >= 1 && r <= d.height && c >= 1 && c <= d.width) points.push([r, c]);
      }
      // Dim coloured squares that do not belong to the selected layer/group.
      ctx.save();
      ctx.fillStyle = 'rgba(29,43,47,0.26)';
      for (let r = 1; r <= d.height; r++) {
        for (let c = 1; c <= d.width; c++) {
          if ((d.cells[r - 1]?.[c - 1] ?? -1) >= 0 && !has(r, c)) {
            ctx.fillRect((c - 1) * cs, (r - 1) * cs, cs, cs);
          }
        }
      }
      // Blink the selected squares bright, then tint them and trace the outside boundary.
      ctx.fillStyle = `rgba(255,255,255,${(0.3 * pulse).toFixed(3)})`;
      for (const [r, c] of points) {
        ctx.fillRect((c - 1) * cs, (r - 1) * cs, cs, cs);
      }
      ctx.fillStyle = `rgba(${rgb},${(0.1 + 0.2 * pulse).toFixed(3)})`;
      ctx.beginPath();
      for (const [r, c] of points) {
        const x = (c - 1) * cs;
        const y = (r - 1) * cs;
        ctx.fillRect(x, y, cs, cs);
        if (!has(r - 1, c)) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + cs, y);
        }
        if (!has(r + 1, c)) {
          ctx.moveTo(x, y + cs);
          ctx.lineTo(x + cs, y + cs);
        }
        if (!has(r, c - 1)) {
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + cs);
        }
        if (!has(r, c + 1)) {
          ctx.moveTo(x + cs, y);
          ctx.lineTo(x + cs, y + cs);
        }
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(2.4, Math.min(3.4, cs * 0.11));
      ctx.strokeStyle = `rgba(255,255,255,${(0.55 + 0.45 * pulse).toFixed(3)})`;
      ctx.stroke();
      ctx.lineWidth = Math.max(1.3, Math.min(2, cs * 0.065));
      ctx.strokeStyle = `rgba(${rgb},${(0.5 + 0.5 * pulse).toFixed(3)})`;
      ctx.stroke();
      ctx.restore();
    };

    if (moveActive) {
      // Rare selection-move path needs lower layers flattened; repaint the cell field in full.
      const cells = movePreviewCells ?? d.cells;
      ctx.fillStyle = BG;
      ctx.fillRect(0, 0, cssW, cssH);
      for (let r = 0; r < d.height; r++) {
        for (let c = 0; c < d.width; c++) {
          const idx = cells[r]?.[c] ?? -1;
          if (idx < 0 || idx >= d.palette.length) continue;
          ctx.fillStyle = d.palette[idx]!.hex;
          ctx.fillRect(c * cs, r * cs, cs, cs);
        }
      }
      drawGridAndBorder();
      if (symbols) {
        for (let r = 0; r < d.height; r++) {
          for (let c = 0; c < d.width; c++) {
            const idx = cells[r]?.[c] ?? -1;
            if (idx < 0 || idx >= d.palette.length) continue;
            drawSymbol(c * cs, r * cs, d.palette[idx]!);
          }
        }
      }
    } else {
      // Fast path: blit the cached committed layer, then draw only previews and overlays on top.
      const base = ensureBaseLayer(d, cs, cssW, cssH, dpr, p.showSymbols);
      if (base) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(base, 0, 0);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else {
        ctx.fillStyle = BG;
        ctx.fillRect(0, 0, cssW, cssH);
      }
      if (pasteMap) {
        for (const [key, cid] of pasteMap) {
          const [r, c] = key.split(',').map(Number) as [number, number];
          paintOverlayCell(c * cs, r * cs, cid, 0.82);
        }
      }
      if (shapeSet.size > 0) {
        for (const key of shapeSet) {
          const [r, c] = key.split(',').map(Number) as [number, number];
          paintOverlayCell(c * cs, r * cs, p.colorId);
        }
      }
      if (strokeMap) {
        for (const cell of strokeMap.values()) {
          paintOverlayCell((cell.col - 1) * cs, (cell.row - 1) * cs, cell.colorId);
        }
      }
      if (fillPreviewCells && fillPreviewCells.length > 0) {
        const previewColor = d.palette.find((c) => c.id === p.colorId);
        if (previewColor) {
          ctx.save();
          ctx.globalAlpha = 0.42;
          ctx.fillStyle = previewColor.hex;
          for (const [r, c] of fillPreviewCells) {
            ctx.fillRect(c * cs, r * cs, cs, cs);
          }
          ctx.restore();
        }
      }
      drawGridAndBorder();
      if (fillPreviewCells && fillPreviewCells.length > 0) {
        const previewSet = new Set(fillPreviewCells.map(([r, c]) => `${r},${c}`));
        ctx.save();
        ctx.beginPath();
        for (const [r, c] of fillPreviewCells) {
          const x = c * cs;
          const y = r * cs;
          if (!previewSet.has(`${r - 1},${c}`)) {
            ctx.moveTo(x, y);
            ctx.lineTo(x + cs, y);
          }
          if (!previewSet.has(`${r + 1},${c}`)) {
            ctx.moveTo(x, y + cs);
            ctx.lineTo(x + cs, y + cs);
          }
          if (!previewSet.has(`${r},${c - 1}`)) {
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + cs);
          }
          if (!previewSet.has(`${r},${c + 1}`)) {
            ctx.moveTo(x + cs, y);
            ctx.lineTo(x + cs, y + cs);
          }
        }
        ctx.lineWidth = Math.max(1.5, Math.min(2.4, cs * 0.09));
        ctx.strokeStyle = 'rgba(224,96,60,0.95)';
        ctx.setLineDash([5, 3]);
        ctx.stroke();
        ctx.restore();
      }
    }

    const hl = p.layerHighlight;
    if (hl && hl.cells.length > 0 && !moveActive && !paste && !shape && !(strokeMap && strokeMap.size > 0)) {
      const startedAt = p.layerHighlightStartedAt;
      const elapsedMs = startedAt != null ? Math.max(0, performance.now() - startedAt) : 0;
      drawLayerHighlight(hl, elapsedMs);
    }

    const drawSelBox = (sel: RectSelection, dim: boolean, strokeColor = '#e0603c') => {
      const x = (sel.col1 - 1) * cs;
      const y = (sel.row1 - 1) * cs;
      const w = (sel.col2 - sel.col1 + 1) * cs;
      const h = (sel.row2 - sel.row1 + 1) * cs;
      if (dim) {
        ctx.save();
        ctx.fillStyle = 'rgba(29,43,47,0.30)';
        ctx.beginPath();
        ctx.rect(0, 0, cssW, cssH);
        ctx.rect(x, y, w, h);
        ctx.fill('evenodd');
        ctx.restore();
      }
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, w - 3), Math.max(0, h - 3));
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = strokeColor;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, w - 3), Math.max(0, h - 3));
      ctx.restore();
    };

    // Pixel-set selection overlay: dim everything except the selected cells and outline each one.
    const drawCellsSel = (keys: string[], dim: boolean) => {
      const pts: Array<[number, number]> = [];
      for (const k of keys) {
        const [r, c] = parseKey(k);
        if (r >= 1 && r <= d.height && c >= 1 && c <= d.width) pts.push([r, c]);
      }
      if (pts.length === 0) return;
      if (dim) {
        ctx.save();
        ctx.fillStyle = 'rgba(29,43,47,0.30)';
        ctx.beginPath();
        ctx.rect(0, 0, cssW, cssH);
        for (const [r, c] of pts) ctx.rect((c - 1) * cs, (r - 1) * cs, cs, cs);
        ctx.fill('evenodd');
        ctx.restore();
      }
      ctx.save();
      for (const [r, c] of pts) {
        const x = (c - 1) * cs;
        const y = (r - 1) * cs;
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffffff';
        ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, cs - 3), Math.max(0, cs - 3));
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#e0603c';
        ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, cs - 3), Math.max(0, cs - 3));
      }
      ctx.restore();
    };

    // Selection overlay (marquee/lasso/brush draft, dragging move, or committed selection)
    const opStrokeColor = (op: SelectCombineOp) =>
      op === 'add' ? '#0f766e' : op === 'subtract' ? '#dc2626' : op === 'intersect' ? '#6d5bd0' : '#e0603c';
    const opFillColor = (op: SelectCombineOp) =>
      op === 'add'
        ? 'rgba(15,118,110,0.22)'
        : op === 'subtract'
          ? 'rgba(220,38,38,0.22)'
          : op === 'intersect'
            ? 'rgba(109,91,208,0.22)'
            : 'rgba(224,96,60,0.18)';

    if (!paste) {
      if (p.selection && (p.tool === 'select' || p.tool === 'wand') && (selDraftRef.current?.op !== 'replace' || lassoDraftRef.current || brushDraftRef.current) && !moveActive) {
        if (isCellsSelection(p.selection)) drawCellsSel(p.selection.cells, true);
        else drawSelBox(p.selection, true);
      }

      if (selDraftRef.current) {
        const sd = selDraftRef.current;
        const box = normalizeSel(sd.anchor, sd.current);
        if (sd.op === 'replace') {
          drawSelBox(box, true);
        } else {
          ctx.save();
          ctx.fillStyle = opFillColor(sd.op);
          ctx.fillRect((box.col1 - 1) * cs, (box.row1 - 1) * cs, (box.col2 - box.col1 + 1) * cs, (box.row2 - box.row1 + 1) * cs);
          ctx.restore();
          drawSelBox(box, false, opStrokeColor(sd.op));
        }
      } else if (lassoDraftRef.current) {
        const ld = lassoDraftRef.current;
        if (ld.points.length > 0) {
          const previewKeys = rasterizePolygonCells(ld.points, d.width, d.height);
          ctx.save();
          ctx.fillStyle = opFillColor(ld.op);
          for (const k of previewKeys) {
            const [r, c] = parseKey(k);
            ctx.fillRect((c - 1) * cs, (r - 1) * cs, cs, cs);
          }
          ctx.beginPath();
          ld.points.forEach((pt, idx) => {
            const px = (pt.col - 0.5) * cs;
            const py = (pt.row - 0.5) * cs;
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          if (ld.points.length >= 3) ctx.closePath();
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(255,255,255,0.9)';
          ctx.stroke();
          ctx.lineWidth = 1.8;
          ctx.strokeStyle = opStrokeColor(ld.op);
          ctx.setLineDash([5, 4]);
          ctx.stroke();
          ctx.restore();
        }
      } else if (brushDraftRef.current) {
        const bd = brushDraftRef.current;
        if (bd.cells.size > 0) {
          ctx.save();
          const stroke = opStrokeColor(bd.op);
          ctx.fillStyle = opFillColor(bd.op);
          for (const k of bd.cells) {
            const [r, c] = parseKey(k);
            const x = (c - 1) * cs;
            const y = (r - 1) * cs;
            ctx.fillRect(x, y, cs, cs);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = stroke;
            ctx.strokeRect(x + 0.75, y + 0.75, Math.max(0, cs - 1.5), Math.max(0, cs - 1.5));
          }
          ctx.restore();
        }
      } else if (moveActive && moveRef.current && moveOff) {
        const s = moveRef.current.sel;
        if (isCellsSelection(s)) {
          const shifted = s.cells.map((k) => {
            const [r, c] = parseKey(k);
            return `${r + moveOff.dRow},${c + moveOff.dCol}`;
          });
          drawCellsSel(shifted, true);
        } else {
          drawSelBox({ row1: s.row1 + moveOff.dRow, col1: s.col1 + moveOff.dCol, row2: s.row2 + moveOff.dRow, col2: s.col2 + moveOff.dCol }, true);
        }
      } else if (p.selection && (p.tool === 'select' || p.tool === 'wand' || p.tool === 'fill')) {
        if (isCellsSelection(p.selection)) drawCellsSel(p.selection.cells, true);
        else drawSelBox(p.selection, true);
      }
    }

    // Repeat-split preview: outline each detected copy, tint transformed/clipped copies, spotlight hovered copy, and mark near-match diffs.
    if (p.repeatPreview) {
      const m = p.repeatPreview;
      const hasHovered = p.hoveredRepeatCopy != null;
      for (const copy of m.copies) {
        const x = (copy.col1 - 1) * cs;
        const y = (copy.row1 - 1) * cs;
        const w = (copy.col2 - copy.col1 + 1) * cs;
        const h = (copy.row2 - copy.row1 + 1) * cs;
        const transformed = copy.transform !== 'identity';
        const isHovered = hasHovered && p.hoveredRepeatCopy === copy.index;
        const color = copy.clipped ? '#c98a12' : transformed ? '#6d5bd0' : '#0f766e';
        ctx.save();
        if (hasHovered && !isHovered) ctx.globalAlpha = 0.35;
        ctx.fillStyle = copy.clipped
          ? isHovered ? 'rgba(201,138,18,0.28)' : 'rgba(201,138,18,0.15)'
          : transformed
            ? isHovered ? 'rgba(109,91,208,0.28)' : 'rgba(109,91,208,0.15)'
            : isHovered ? 'rgba(15,118,110,0.24)' : 'rgba(15,118,110,0.12)';
        ctx.fillRect(x, y, w, h);
        ctx.setLineDash(copy.clipped ? [6, 4] : []);
        ctx.lineWidth = isHovered ? 6 : 4;
        ctx.strokeStyle = 'rgba(255,255,255,0.95)';
        ctx.strokeRect(x + 2, y + 2, Math.max(0, w - 4), Math.max(0, h - 4));
        ctx.lineWidth = isHovered ? 3 : 2;
        ctx.strokeStyle = color;
        ctx.strokeRect(x + 2, y + 2, Math.max(0, w - 4), Math.max(0, h - 4));
        const label = String(copy.index);
        const badgeR = Math.max(7, Math.min(isHovered ? 13 : 11, cs * 0.42));
        if (w >= 14 && h >= 14) {
          const bx = x + 2 + badgeR + 2;
          const by = y + 2 + badgeR + 2;
          ctx.setLineDash([]);
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.lineWidth = isHovered ? 2 : 1.5;
          ctx.strokeStyle = '#ffffff';
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = `700 ${Math.max(8, Math.round(badgeR * 1.15))}px "DM Sans Variable", "DM Sans", system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, bx, by + 0.5);
        } else if (w >= 4 && h >= 4) {
          ctx.fillStyle = color;
          ctx.fillRect(x + 2, y + 2, 4, 4);
        }
        ctx.restore();
      }

      if (p.repeatMismatches && p.repeatMismatches.length > 0) {
        ctx.save();
        for (const mm of p.repeatMismatches) {
          const mx = (mm.col - 1) * cs;
          const my = (mm.row - 1) * cs;
          ctx.fillStyle = 'rgba(217, 79, 59, 0.28)';
          ctx.fillRect(mx, my, cs, cs);
          ctx.strokeStyle = '#c83e2b';
          ctx.lineWidth = Math.max(1.5, Math.min(2.5, cs * 0.12));
          ctx.strokeRect(mx + 1, my + 1, Math.max(0, cs - 2), Math.max(0, cs - 2));
          if (cs >= 10) {
            ctx.beginPath();
            ctx.moveTo(mx + 3, my + 3);
            ctx.lineTo(mx + cs - 3, my + cs - 3);
            ctx.moveTo(mx + cs - 3, my + 3);
            ctx.lineTo(mx + 3, my + cs - 3);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // Paste target outline
    if (paste && hv) {
      const r1 = Math.max(1, hv.row);
      const c1 = Math.max(1, hv.col);
      const r2 = Math.min(d.height, hv.row + paste.height - 1);
      const c2 = Math.min(d.width, hv.col + paste.width - 1);
      if (r1 <= r2 && c1 <= c2) drawSelBox({ row1: r1, col1: c1, row2: r2, col2: c2 }, false, '#22736c');
    }

    // Subtle row & column crosshair guide
    const suppressHover = Boolean(strokeRef.current || draftRef.current);
    if (hv && p.view.showCrosshair && !paste && !moveActive && !suppressHover) {
      ctx.save();
      ctx.fillStyle = 'rgba(34, 115, 108, 0.08)';
      ctx.fillRect(0, (hv.row - 1) * cs, cssW, cs);
      ctx.fillRect((hv.col - 1) * cs, 0, cs, cssH);
      ctx.restore();
    }

    // Mirror symmetry center axes
    if (p.symmetry.horizontal || p.symmetry.vertical) {
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 115, 108, 0.78)';
      ctx.lineWidth = Math.max(1.5, Math.min(2.4, cs * 0.08));
      ctx.setLineDash([6, 4]);
      if (p.symmetry.horizontal) {
        const midX = cssW / 2;
        ctx.beginPath();
        ctx.moveTo(midX, 0);
        ctx.lineTo(midX, cssH);
        ctx.stroke();
      }
      if (p.symmetry.vertical) {
        const midY = cssH / 2;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(cssW, midY);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Hover highlight for drawing tools (+ mirrored ghost outlines when symmetry is active)
    if (hv && !paste && p.tool !== 'select' && !shape && !suppressHover) {
      const x = (hv.col - 1) * cs;
      const y = (hv.row - 1) * cs;
      ctx.strokeStyle = '#e0603c';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, cs - 2, cs - 2);
      if (p.tool === 'erase') {
        ctx.fillStyle = 'rgba(224,96,60,0.12)';
        ctx.fillRect(x, y, cs, cs);
      }
      if ((p.symmetry.horizontal || p.symmetry.vertical) && (p.tool === 'draw' || p.tool === 'erase' || p.tool === 'fill' || p.tool === 'line' || p.tool === 'rect')) {
        const ghosts = mirroredCells(hv.row, hv.col, d.width, d.height, p.symmetry).slice(1);
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 115, 108, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([3, 2]);
        for (const g of ghosts) {
          const gx = (g.col - 1) * cs;
          const gy = (g.row - 1) * cs;
          ctx.strokeRect(gx + 1, gy + 1, cs - 2, cs - 2);
          if (p.tool === 'erase') {
            ctx.fillStyle = 'rgba(34, 115, 108, 0.1)';
            ctx.fillRect(gx, gy, cs, cs);
          }
        }
        ctx.restore();
      }
    }
  }, [ensureBaseLayer]);

  const scheduleRedraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      redraw();
    });
  }, [redraw]);

  // Redraw when visual props or hover cell change (avoids full repaints on unrelated parent renders).
  useEffect(() => {
    redraw();
  }, [redraw, doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, selectShape, selectOp, activeLayerId, fillSettings, symmetry, gestureActive, hover, repeatPreview, hoveredRepeatCopy, repeatMismatches, layerHighlight, layerHighlightStartedAt]);

  // Animate the alternating blink on the selected layer's squares while the highlight is showing.
  const highlightAnimating = Boolean(layerHighlight && layerHighlight.cells.length > 0 && layerHighlightStartedAt != null);
  useEffect(() => {
    if (!highlightAnimating) return;
    let frame = 0;
    let lastDraw = 0;
    const tick = (now: number) => {
      // Blink is a slow pulse; cap repaints so large charts don't redraw the whole canvas at 60fps.
      if (now - lastDraw >= 50) {
        lastDraw = now;
        redraw();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [highlightAnimating, layerHighlightStartedAt, redraw]);

  const addStrokeCell = (cell: Cell) => {
    const stroke = strokeRef.current;
    if (!stroke) return;
    const p = propsRef.current;
    const targets = mirroredCells(cell.row, cell.col, p.doc.width, p.doc.height, p.symmetry);
    let changed = false;
    for (const t of targets) {
      const key = `${t.row - 1},${t.col - 1}`;
      if (!stroke.cells.has(key)) {
        stroke.cells.set(key, { row: t.row, col: t.col, colorId: stroke.colorId });
        changed = true;
      }
    }
    if (changed) {
      // Report un-committed stroke cells so the live knit preview updates while dragging.
      const cb = p.onLiveStroke;
      if (cb) cb([...stroke.cells.values()].map((c) => ({ row: c.row, col: c.col, colorId: c.colorId })));
    }
  };

  /** Report un-committed line / rectangle cells for the live preview while dragging a shape. */
  const emitDraftPreview = (dr: DraftState | null) => {
    const cb = propsRef.current.onLiveStroke;
    if (!cb) return;
    if (!dr) {
      cb(null);
      return;
    }
    const { doc: d, colorId: cid, symmetry: sym } = propsRef.current;
    const seen = new Set<string>();
    const cells: Array<{ row: number; col: number; colorId: string | null }> = [];
    const push = (r: number, c: number) => {
      for (const m of mirroredCells(r, c, d.width, d.height, sym)) {
        const k = `${m.row},${m.col}`;
        if (seen.has(k)) continue;
        seen.add(k);
        cells.push({ row: m.row, col: m.col, colorId: cid });
      }
    };
    if (dr.tool === 'line') {
      for (const [r, c] of linePoints(dr.start.row, dr.start.col, dr.end.row, dr.end.col)) push(r, c);
    } else {
      const r1 = Math.max(1, Math.min(dr.start.row, dr.end.row));
      const r2 = Math.min(d.height, Math.max(dr.start.row, dr.end.row));
      const c1 = Math.max(1, Math.min(dr.start.col, dr.end.col));
      const c2 = Math.min(d.width, Math.max(dr.start.col, dr.end.col));
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) push(r, c);
    }
    cb(cells.length > 0 ? cells : null);
  };

  const clearTransient = () => {
    strokeRef.current = null;
    draftRef.current = null;
    selDraftRef.current = null;
    lassoDraftRef.current = null;
    brushDraftRef.current = null;
    moveRef.current = null;
    moveOffsetRef.current = null;
    propsRef.current.onLiveStroke?.(null);
  };

  const releaseCapture = (pointerId: number | null) => {
    const canvas = canvasRef.current;
    if (!canvas || pointerId === null) return;
    try {
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    } catch {
      /* ignore */
    }
  };

  /** Commit the current transient gesture (if any) into the document/history. */
  const finalizeActive = (activePointerType: string | null, finalCell: Cell | null) => {
    const isTouch = activePointerType === 'touch';
    const stroke = strokeRef.current;
    if (stroke) {
      strokeRef.current = null;
      const cells = [...stroke.cells.values()].map((c) => [c.row, c.col, c.colorId] as [number, number, string | null]);
      propsRef.current.onLiveStroke?.(null);
      if (isTouch) setHoverCell(null);
      redraw();
      if (cells.length > 0) propsRef.current.onOps([{ type: 'set', cells }], stroke.colorId === null ? 'Erase' : 'Draw');
      return;
    }
    const dr = draftRef.current;
    if (dr) {
      const end = finalCell ?? dr.end;
      draftRef.current = null;
      propsRef.current.onLiveStroke?.(null);
      if (isTouch) setHoverCell(null);
      redraw();
      const { colorId: cid, onOps: emit, doc: d, symmetry: sym } = propsRef.current;
      if (!cid) return;
      if (sym.horizontal || sym.vertical) {
        const seen = new Set<string>();
        const cells: Array<[number, number, string]> = [];
        const push = (r: number, c: number) => {
          for (const m of mirroredCells(r, c, d.width, d.height, sym)) {
            const k = `${m.row},${m.col}`;
            if (seen.has(k)) continue;
            seen.add(k);
            cells.push([m.row, m.col, cid]);
          }
        };
        if (dr.tool === 'line') {
          for (const [r, c] of linePoints(dr.start.row, dr.start.col, end.row, end.col)) push(r, c);
        } else {
          const r1 = Math.max(1, Math.min(dr.start.row, end.row));
          const r2 = Math.min(d.height, Math.max(dr.start.row, end.row));
          const c1 = Math.max(1, Math.min(dr.start.col, end.col));
          const c2 = Math.min(d.width, Math.max(dr.start.col, end.col));
          for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) push(r, c);
        }
        if (cells.length > 0) emit([{ type: 'set', cells }], dr.tool === 'line' ? 'Mirrored line' : 'Mirrored rectangle');
      } else if (dr.tool === 'line') {
        emit([{ type: 'line', row1: dr.start.row, col1: dr.start.col, row2: end.row, col2: end.col, color: cid }], 'Line');
      } else {
        emit([{ type: 'rect', row1: dr.start.row, col1: dr.start.col, row2: end.row, col2: end.col, color: cid }], 'Rectangle');
      }
      return;
    }
    const mv = moveRef.current;
    if (mv) {
      const off = moveOffsetRef.current ?? { dRow: 0, dCol: 0 };
      const copy = mv.copy;
      moveRef.current = null;
      moveOffsetRef.current = null;
      if (isTouch) setHoverCell(null);
      redraw();
      if (off.dRow !== 0 || off.dCol !== 0) {
        propsRef.current.onMoveSelection(off.dRow, off.dCol, true, copy);
      } else if (copy) {
        // Alt/Option-click without a drag keeps its original click action instead of copying.
        const p = propsRef.current;
        if (p.tool === 'select' && p.selection && isCellsSelection(p.selection)) {
          p.onColorWand(mv.start.row, mv.start.col, { add: false, subtract: true });
        } else {
          const idx = p.doc.cells[mv.start.row - 1]?.[mv.start.col - 1] ?? -1;
          if (idx >= 0) p.onPickColor(idx);
        }
      }
      return;
    }
    const sd = selDraftRef.current;
    if (sd) {
      const finalSelCell = finalCell ?? sd.current;
      const op = sd.op;
      selDraftRef.current = null;
      const sel = normalizeSel(sd.anchor, finalSelCell);
      if (isTouch) setHoverCell(null);
      redraw();
      if (propsRef.current.onSelectionBox) propsRef.current.onSelectionBox(sel, op);
      else propsRef.current.onSelectionChange(sel);
      return;
    }
    const ld = lassoDraftRef.current;
    if (ld) {
      const { points, op } = ld;
      lassoDraftRef.current = null;
      if (isTouch) setHoverCell(null);
      redraw();
      const { doc: d, onSelectionCells } = propsRef.current;
      const keys = rasterizePolygonCells(points, d.width, d.height);
      if (keys.length > 0) onSelectionCells?.(keys, 'lasso', op);
      return;
    }
    const bd = brushDraftRef.current;
    if (bd) {
      const { cells, op } = bd;
      brushDraftRef.current = null;
      if (isTouch) setHoverCell(null);
      redraw();
      const keys = [...cells];
      if (keys.length > 0) propsRef.current.onSelectionCells?.(keys, 'brush', op);
      return;
    }
    if (isTouch) setHoverCell(null);
  };

  const hasAnyTransient = () =>
    Boolean(
      strokeRef.current ||
        draftRef.current ||
        moveRef.current ||
        selDraftRef.current ||
        lassoDraftRef.current ||
        brushDraftRef.current ||
        ownershipRef.current.hasActive,
    );

  const flushActiveStroke = () => {
    const own = ownershipRef.current;
    if (!hasAnyTransient()) return;
    const activeType = own.activePointerType;
    const activeId = own.activePointerId;
    own.cancel();
    releaseCapture(activeId);
    if (activeType === 'pen') emitPen(false);
    finalizeActive(activeType, null);
  };
  flushRef.current = flushActiveStroke;

  const cancelActiveStroke = () => {
    const own = ownershipRef.current;
    const activeType = own.activePointerType;
    const activeId = own.activePointerId;
    own.cancel();
    releaseCapture(activeId);
    if (activeType === 'pen') emitPen(false);
    clearTransient();
    if (hoverRef.current) setHoverCell(null);
    redraw();
  };

  useImperativeHandle(ref, () => ({
    flushActiveStroke,
    cancelActiveStroke,
    hasActiveStroke: hasAnyTransient,
  }));

  // Commit a live stroke when the tab/app goes to the background (iOS dismisses pointers instead of firing pointerup).
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushRef.current();
    };
    const onPageHide = () => flushRef.current();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, []);

  // Drop any partially drawn stroke / draft / selection drag when a two-finger gesture begins.
  useEffect(() => {
    if (!gestureActive) return;
    const own = ownershipRef.current;
    if (own.activePointerType === 'pen') emitPen(false);
    own.cancel();
    clearTransient();
    if (hoverRef.current) setHoverCell(null);
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gestureActive, redraw]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || propsRef.current.gestureActive) return;
    const now = performance.now();
    const own = ownershipRef.current;
    own.observe(e, now);
    if (e.pointerType === 'pen') emitPen(own.activePointerType === 'pen');
    refreshRect();
    const cell = cellFromEvent(e, false);
    if (!cell) return;
    const p = propsRef.current;
    const begun = own.begin(e, { now, allowTouchInk: p.allowTouchInk });
    if (!begun) return;
    if (begun === 'replaced') clearTransient();
    if (e.pointerType === 'pen') emitPen(true);

    // Paste placement mode takes priority
    if (p.paste) {
      p.onPasteAt(cell.row, cell.col);
      return;
    }
    // Magic wand: select all stitches of the clicked color / similar shades / connected shape.
    // Shift adds to the current pixel-set selection; Alt subtracts from it.
    if (p.tool === 'wand') {
      p.onColorWand(cell.row, cell.col, { add: e.shiftKey, subtract: e.altKey });
      return;
    }
    // Resolve boolean combine op for the Select tool: modifiers override the toolbar button.
    const resolvedSelectOp: SelectCombineOp =
      e.shiftKey && e.altKey
        ? 'intersect'
        : e.shiftKey
          ? 'add'
          : e.altKey
            ? 'subtract'
            : p.selectOp;

    // Selecting inside an existing selection starts a move only in Box+Replace mode without Shift/Alt.
    if (p.tool === 'select' && p.selection && p.selectShape === 'rect' && resolvedSelectOp === 'replace') {
      const sel = p.selection;
      const inside = isCellsSelection(sel)
        ? sel.cells.includes(`${cell.row},${cell.col}`)
        : insideSel(cell, sel);
      if (inside) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        moveRef.current = {
          start: cell,
          sel: isCellsSelection(sel) ? { ...sel, cells: [...sel.cells] } : { ...sel },
          copy: e.altKey,
        };
        moveOffsetRef.current = { dRow: 0, dCol: 0 };
        scheduleRedraw();
        return;
      }
    }
    // Start a box, freeform lasso, or single-cell paint selection gesture (supporting add/subtract/intersect).
    if (p.tool === 'select') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      if (p.selectShape === 'lasso') {
        lassoDraftRef.current = { points: [cell], op: resolvedSelectOp };
      } else if (p.selectShape === 'brush') {
        const set = new Set<string>([keyOf(cell.row, cell.col)]);
        brushDraftRef.current = { cells: set, last: cell, op: resolvedSelectOp };
      } else {
        selDraftRef.current = { anchor: cell, current: cell, op: resolvedSelectOp };
      }
      scheduleRedraw();
      return;
    }
    // Alt-click picks a color from any tool
    if (e.altKey || p.tool === 'eyedrop') {
      const idx = p.doc.cells[cell.row - 1]![cell.col - 1]!;
      if (idx >= 0) p.onPickColor(idx);
      return;
    }
    if (p.tool === 'fill') {
      if (!p.colorId) return;
      const targets = mirroredCells(cell.row, cell.col, p.doc.width, p.doc.height, p.symmetry);
      const plan = planFill(
        p.doc,
        p.activeLayerId,
        targets,
        p.colorId,
        p.selection ?? null,
        p.fillSettings,
      );
      if (plan.ops.length === 0) {
        if (plan.noopReason === 'outside-selection') {
          p.onNotify?.('Fill is limited to the active selection — click inside it or press Esc to clear.', 'info');
        } else if (plan.noopReason === 'already-filled') {
          p.onNotify?.('Nothing to fill — that area already uses the active color.', 'info');
        }
        return;
      }
      p.onOps(plan.ops, plan.ops.length > 1 ? 'Mirrored fill' : 'Fill');
      return;
    }
    if (p.tool === 'draw' || p.tool === 'erase') {
      if (p.tool === 'draw' && !p.colorId) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      strokeRef.current = { colorId: p.tool === 'erase' ? null : p.colorId, cells: new Map(), last: cell };
      addStrokeCell(cell);
      scheduleRedraw();
      return;
    }
    if (p.tool === 'line' || p.tool === 'rect') {
      if (!p.colorId) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      draftRef.current = { tool: p.tool, start: cell, end: cell };
      emitDraftPreview(draftRef.current);
      scheduleRedraw();
      return;
    }
    if (p.tool === 'select') {
      return;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = propsRef.current;
    const own = ownershipRef.current;
    const now = performance.now();
    if (e.pointerType === 'pen') {
      own.observe(e, now);
      emitPen(own.activePointerType === 'pen');
    }
    if (p.gestureActive) return;
    // While a gesture is owned, ignore moves from every other pointer (palm, second finger, stray pen).
    if (own.hasActive && !own.owns(e)) return;

    const isTouch = e.pointerType === 'touch';
    const isDragging = Boolean(strokeRef.current || draftRef.current || moveRef.current || selDraftRef.current || lassoDraftRef.current || brushDraftRef.current);

    if (strokeRef.current) {
      const stroke = strokeRef.current;
      const native = e.nativeEvent;
      const samples = coalescedPointerSamples(
        native,
        typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents : undefined,
      );
      let dirty = false;
      for (const ev of samples) {
        const raw = cellFromClientPoint(ev.clientX, ev.clientY, false);
        const clamped = raw ?? cellFromClientPoint(ev.clientX, ev.clientY, true);
        if (!clamped) continue;
        if (stroke.last.row !== clamped.row || stroke.last.col !== clamped.col) {
          const pts = linePoints(stroke.last.row, stroke.last.col, clamped.row, clamped.col);
          for (let i = 1; i < pts.length; i++) addStrokeCell({ row: pts[i]![0], col: pts[i]![1] });
          stroke.last = clamped;
          dirty = true;
        }
      }
      if (dirty) scheduleRedraw();
      return;
    }

    const raw = cellFromEvent(e, false);
    if (!isTouch && !isDragging) setHoverCell(raw);
    const clamped = raw ?? cellFromEvent(e, true);

    if (draftRef.current && clamped) {
      const dr = draftRef.current;
      if (dr.end.row !== clamped.row || dr.end.col !== clamped.col) {
        dr.end = clamped;
        emitDraftPreview(dr);
        scheduleRedraw();
      }
      return;
    }
    if (moveRef.current) {
      // Let the dragged selection travel past the grid edges; cells outside stay alive in the
      // preview and reappear if the pointer comes back inside.
      const m = moveRef.current;
      const ext = cellFromEventUnbounded(e);
      if (!ext) return;
      const dRow = ext.row - m.start.row;
      const dCol = ext.col - m.start.col;
      const prev = moveOffsetRef.current;
      if (!prev || prev.dRow !== dRow || prev.dCol !== dCol) {
        moveOffsetRef.current = { dRow, dCol };
        scheduleRedraw();
      }
      return;
    }
    if (selDraftRef.current && clamped) {
      const sd = selDraftRef.current;
      if (sd.current.row !== clamped.row || sd.current.col !== clamped.col) {
        selDraftRef.current = { anchor: sd.anchor, current: clamped, op: sd.op };
        scheduleRedraw();
      }
      return;
    }
    if (lassoDraftRef.current && clamped) {
      const ld = lassoDraftRef.current;
      const last = ld.points[ld.points.length - 1];
      if (!last || last.row !== clamped.row || last.col !== clamped.col) {
        ld.points.push(clamped);
        scheduleRedraw();
      }
      return;
    }
    if (brushDraftRef.current && clamped) {
      const bd = brushDraftRef.current;
      if (bd.last.row !== clamped.row || bd.last.col !== clamped.col) {
        const pts = linePoints(bd.last.row, bd.last.col, clamped.row, clamped.col);
        for (let i = 1; i < pts.length; i++) {
          const [rr, cc] = pts[i]!;
          if (rr >= 1 && rr <= p.doc.height && cc >= 1 && cc <= p.doc.width) {
            bd.cells.add(keyOf(rr, cc));
          }
        }
        bd.last = clamped;
        scheduleRedraw();
      }
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const own = ownershipRef.current;
    const activeType = own.activePointerType;
    if (own.hasActive) {
      if (!own.owns(e)) return; // palm/finger lifted mid-pen stroke: never commit or release the owner
      own.end(e);
      if (activeType === 'pen') emitPen(false);
      releaseCapture(e.pointerId);
      finalizeActive(activeType, cellFromEvent(e, true));
      return;
    }
    releaseCapture(e.pointerId);
    if (e.pointerType === 'touch') setHoverCell(null);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const own = ownershipRef.current;
    if (own.hasActive) {
      if (!own.owns(e)) return;
      const activeType = own.activePointerType;
      own.cancel();
      if (activeType === 'pen') emitPen(false);
    }
    clearTransient();
    if (e.pointerType === 'touch') setHoverCell(null);
    redraw();
  };

  const handleLostPointerCapture = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const own = ownershipRef.current;
    if (!own.hasActive || !own.owns(e)) return;
    const activeType = own.activePointerType;
    own.cancel();
    if (activeType === 'pen') emitPen(false);
    clearTransient();
    if (hoverRef.current) setHoverCell(null);
    redraw();
  };

  // Cursor
  let cursor = 'crosshair';
  if (paste) cursor = 'copy';
  else if (tool === 'eyedrop') cursor = 'copy';
  else if (tool === 'fill') cursor = 'cell';
  else if (tool === 'wand') cursor = 'cell';
  else if (tool === 'select') {
    if (selectShape === 'brush') cursor = 'cell';
    else if (selectShape === 'lasso') cursor = 'crosshair';
    else if (selectOp === 'replace' && hover && selection) {
      if (isCellsSelection(selection)) {
        if (selection.cells.includes(`${hover.row},${hover.col}`)) cursor = 'move';
      } else if (insideSel(hover, selection)) {
        cursor = 'move';
      }
    }
  }

  // Row / column number gutters around the canvas. Numbering mode and start values are user-configurable.
  // Clicking or dragging the numbers selects whole columns / rows (or several at once).
  const cssW = doc.width * cellSize;
  const cssH = doc.height * cellSize;
  const gutter = cellSize >= 14 ? Math.max(20, Math.min(28, Math.round(cellSize * 0.6))) : 16;
  const numberFont = cellSize >= 14 ? 10.5 : 9;
  const numberClass = (n: number) =>
    n % 10 === 0 ? 'font-bold text-ink' : n % 5 === 0 ? 'font-semibold text-ink-soft' : 'font-medium text-ink-soft/70';
  const colsTop = view.showColumnNumbers
    ? numberIndexesForMode(doc.width, view.numberMode, cellSize, view.startCol, view.colRtl)
    : [];
  const colsBottom = view.showColBottom
    ? numberIndexesForMode(doc.width, view.numberMode, cellSize, view.startCol, view.colRtl)
    : [];
  const rowsLeft = view.showRowNumbers
    ? numberIndexesForMode(doc.height, view.numberMode, cellSize, view.startRow, view.rowBottomToTop)
    : [];
  const rowsRight = view.showRowRight
    ? numberIndexesForMode(doc.height, view.numberMode, cellSize, view.startRow, view.rowBottomToTop)
    : [];

  /** Map a pointer position on a number gutter to a 1-based column or row index. */
  const axisIndexFromEvent = (e: React.PointerEvent<HTMLDivElement>, count: number, horizontal: boolean): number => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = horizontal ? (e.clientX - rect.left) / Math.max(1, rect.width) : (e.clientY - rect.top) / Math.max(1, rect.height);
    return Math.min(count, Math.max(1, Math.floor(ratio * count) + 1));
  };

  const emitAxisSelection = (kind: 'col' | 'row', a: number, b: number) => {
    const d = propsRef.current.doc;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const sel: Selection =
      kind === 'col'
        ? { row1: 1, col1: lo, row2: d.height, col2: hi }
        : { row1: lo, col1: 1, row2: hi, col2: d.width };
    propsRef.current.onSelectionChange(sel);
  };

  const startAxisDrag = (kind: 'col' | 'row', e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const own = ownershipRef.current;
    const now = performance.now();
    own.observe(e, now);
    if (e.pointerType === 'pen') emitPen(own.activePointerType === 'pen');
    if (!own.begin(e, { now, allowTouchInk: propsRef.current.allowTouchInk })) return;
    if (e.pointerType === 'pen') emitPen(true);
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const d = propsRef.current.doc;
    const idx = axisIndexFromEvent(e, kind === 'col' ? d.width : d.height, kind === 'col');
    if (kind === 'col') colDragRef.current = { anchor: idx, last: idx };
    else rowDragRef.current = { anchor: idx, last: idx };
    emitAxisSelection(kind, idx, idx);
  };

  const moveAxisDrag = (kind: 'col' | 'row', e: React.PointerEvent<HTMLDivElement>) => {
    const drag = kind === 'col' ? colDragRef.current : rowDragRef.current;
    if (!drag) return;
    const d = propsRef.current.doc;
    const idx = axisIndexFromEvent(e, kind === 'col' ? d.width : d.height, kind === 'col');
    if (idx !== drag.last) {
      drag.last = idx;
      emitAxisSelection(kind, drag.anchor, idx);
    }
  };

  const endAxisDrag = (kind: 'col' | 'row', e: React.PointerEvent<HTMLDivElement>) => {
    const own = ownershipRef.current;
    if (own.hasActive && !own.owns(e)) return;
    const wasPen = own.activePointerType === 'pen';
    own.end(e);
    if (wasPen) emitPen(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (kind === 'col') colDragRef.current = null;
    else rowDragRef.current = null;
  };

  const selectWholeChart = () => {
    const d = propsRef.current.doc;
    propsRef.current.onSelectionChange({ row1: 1, col1: 1, row2: d.height, col2: d.width });
  };

  const selBounds = selection ? selectionBounds(selection) : null;

  const renderAxisLabels = (kind: 'col' | 'row', side: 'start' | 'end') => {
    const isCol = kind === 'col';
    const numbers = isCol ? (side === 'start' ? colsTop : colsBottom) : (side === 'start' ? rowsLeft : rowsRight);
    const selLo = selBounds ? (isCol ? selBounds.col1 : selBounds.row1) : -1;
    const selHi = selBounds ? (isCol ? selBounds.col2 : selBounds.row2) : -1;
    // For a full-column selection only the column headers light up, and for a full-row band only
    // the row headers — like a spreadsheet. Rectangular selections highlight both axes.
    const fullWidth = selBounds ? selBounds.col1 === 1 && selBounds.col2 === doc.width : false;
    const fullHeight = selBounds ? selBounds.row1 === 1 && selBounds.row2 === doc.height : false;
    const axisHighlight = isCol ? !(fullWidth && !fullHeight) : !(fullHeight && !fullWidth);
    return (
      <div
        className="relative touch-none select-none"
        style={isCol ? { width: cssW, height: gutter } : { width: gutter, height: cssH }}
        onPointerDown={(e) => startAxisDrag(kind, e)}
        onPointerMove={(e) => moveAxisDrag(kind, e)}
        onPointerUp={(e) => endAxisDrag(kind, e)}
        onPointerCancel={(e) => endAxisDrag(kind, e)}
      >
        {numbers.map((n) => {
          const label = isCol
            ? (view.colRtl ? gridColLabel(n, doc.width, view.startCol) : view.startCol + n - 1)
            : (view.rowBottomToTop ? gridRowLabel(n, doc.height, view.startRow) : view.startRow + n - 1);
          const active = axisHighlight && n >= selLo && n <= selHi;
          const hovered = Boolean(view.showCrosshair && hover && (isCol ? hover.col === n : hover.row === n));
          return (
            <button
              key={n}
              type="button"
              tabIndex={side === 'start' ? 0 : -1}
              title={isCol ? `Select column ${label}` : `Select row ${label}`}
              aria-label={isCol ? `Select column ${label}` : `Select row ${label}`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  emitAxisSelection(kind, n, n);
                }
              }}
              className={cn(
                'absolute flex h-5 min-w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-md px-1 font-mono tabular-nums transition-colors cursor-pointer',
                active
                  ? 'bg-coral font-bold text-white shadow-soft'
                  : hovered
                    ? 'bg-teal-soft font-semibold text-teal-dark'
                    : cn(numberClass(label), 'hover:bg-ink/10 hover:text-ink'),
              )}
              style={isCol ? { left: (n - 0.5) * cellSize, top: '50%', fontSize: numberFont } : { top: (n - 0.5) * cellSize, left: '50%', fontSize: numberFont }}
            >
              {label}
            </button>
          );
        })}
      </div>
    );
  };

  const cornerButton = (key: string, interactive: boolean) => (
    <button
      key={key}
      type="button"
      tabIndex={interactive ? 0 : -1}
      title="Select whole chart"
      aria-label="Select whole chart"
      onClick={selectWholeChart}
      className="group flex items-center justify-center rounded-lg transition hover:bg-ink/8 cursor-pointer"
    >
      <span className="block h-2.5 w-2.5 rounded-[2px] border border-ink-soft/50 transition group-hover:border-coral group-hover:bg-coral/15" />
    </button>
  );

  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns: `${gutter}px ${cssW}px ${gutter}px`,
        gridTemplateRows: `${gutter}px ${cssH}px ${gutter}px`,
      }}
    >
      {cornerButton('tl', true)}
      {renderAxisLabels('col', 'start')}
      {cornerButton('tr', false)}
      {renderAxisLabels('row', 'start')}
      <div className="relative overflow-hidden rounded-xl shadow-[0_14px_40px_-14px_rgba(29,43,47,0.45)] ring-1 ring-ink/10">
        <canvas
          ref={canvasRef}
          data-editor-canvas
          className="block touch-none rounded-xl select-none [-webkit-touch-callout:none]"
          style={{ cursor }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={handlePointerCancel}
          onLostPointerCapture={handleLostPointerCapture}
          onPointerLeave={() => {
            if (!strokeRef.current && !draftRef.current && !moveRef.current && !selDraftRef.current) setHoverCell(null);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            const cell = cellFromClientPoint(e.clientX, e.clientY, false);
            propsRef.current.onContextMenu?.({ clientX: e.clientX, clientY: e.clientY, cell });
          }}
          aria-label={`Chart grid ${doc.width} by ${doc.height}`}
        />
      </div>
      {renderAxisLabels('row', 'end')}
      {cornerButton('bl', false)}
      {renderAxisLabels('col', 'end')}
      {cornerButton('br', false)}
    </div>
  );
});
