import { useCallback, useEffect, useRef, useState } from 'react';
import { flattenLayers, gridColLabel, gridRowLabel, resolveChartLayers, type ChartOp, type ChartRecord } from '@stitchgrid/core';
import { cn, contrastText, linePoints } from '@/lib/utils';
import { GRID_CONTRAST_STYLES, numberIndexesForMode, type EditorViewOptions } from '@/lib/editor-view';
import { clampMoveOffset, isCellsSelection, parseKey, selectionBounds, type CellsSelectionMode, type RectSelection, type Selection, type WandMode } from '@/lib/selection';

export type { Selection } from '@/lib/selection';

export type Tool = 'draw' | 'erase' | 'select' | 'wand' | 'fill' | 'line' | 'rect' | 'eyedrop';

export interface SymmetryMode {
  /** Mirror left ↔ right across the vertical center axis. */
  horizontal: boolean;
  /** Mirror top ↕ bottom across the horizontal center axis. */
  vertical: boolean;
}

const NO_SYMMETRY: SymmetryMode = { horizontal: false, vertical: false };

function mirroredCells(row: number, col: number, width: number, height: number, sym: SymmetryMode): Cell[] {
  const out: Cell[] = [{ row, col }];
  const seen = new Set<string>([`${row},${col}`]);
  const push = (r: number, c: number) => {
    if (r < 1 || r > height || c < 1 || c > width) return;
    const k = `${r},${c}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ row: r, col: c });
  };
  if (sym.horizontal) push(row, width - col + 1);
  if (sym.vertical) push(height - row + 1, col);
  if (sym.horizontal && sym.vertical) push(height - row + 1, width - col + 1);
  return out;
}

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
  /** Active editing layer (used for accurate move previews). */
  activeLayerId?: string;
  /** True during a two-finger pinch/pan gesture; cancels in-progress drawing. */
  gestureActive?: boolean;
  onOps: (ops: ChartOp[], label: string) => void;
  onPickColor: (paletteIndex: number) => void;
  onHover: (cell: Cell | null) => void;
  onSelectionChange: (sel: Selection | null) => void;
  onMoveSelection: (dRow: number, dCol: number, allowOutside?: boolean) => void;
  onPasteAt: (row: number, col: number) => void;
  onColorWand: (row: number, col: number, modifiers?: { add?: boolean; subtract?: boolean }) => void;
  /** Live preview hook: reports un-committed stroke / shape cells while dragging (null when done). */
  onLiveStroke?: (cells: Array<{ row: number; col: number; colorId: string | null }> | null) => void;
  /** Optional mirror symmetry drawing modifiers. */
  symmetry?: SymmetryMode;
  /** Optional right-click context menu handler with pointer position and 1-based cell (if inside grid). */
  onContextMenu?: (info: { clientX: number; clientY: number; cell: Cell | null }) => void;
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

export function EditorCanvas(props: EditorCanvasProps) {
  const { doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, activeLayerId, gestureActive = false, onOps, onPickColor, onHover, onSelectionChange, onMoveSelection, onPasteAt, onColorWand, onLiveStroke, symmetry = NO_SYMMETRY, onContextMenu } = props;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hover, setHover] = useState<Cell | null>(null);
  const strokeRef = useRef<StrokeState | null>(null);
  const draftRef = useRef<DraftState | null>(null);
  const selDraftRef = useRef<{ anchor: Cell; current: Cell } | null>(null);
  const moveRef = useRef<{ start: Cell; sel: Selection } | null>(null);
  const moveOffsetRef = useRef<{ dRow: number; dCol: number } | null>(null);
  const colDragRef = useRef<{ anchor: number; last: number } | null>(null);
  const rowDragRef = useRef<{ anchor: number; last: number } | null>(null);
  const hoverRef = useRef<Cell | null>(null);
  const rafRef = useRef<number | null>(null);
  const propsRef = useRef({ doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, activeLayerId, gestureActive, onOps, onPickColor, onHover, onSelectionChange, onMoveSelection, onPasteAt, onColorWand, onLiveStroke, symmetry, onContextMenu });
  propsRef.current = { doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, activeLayerId, gestureActive, onOps, onPickColor, onHover, onSelectionChange, onMoveSelection, onPasteAt, onColorWand, onLiveStroke, symmetry, onContextMenu };

  useEffect(
    () => () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      propsRef.current.onLiveStroke?.(null);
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
  const cellFromClientPoint = useCallback((clientX: number, clientY: number, clamp = false): Cell | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const { doc: d } = propsRef.current;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    let x = ((clientX - rect.left) / rect.width) * d.width;
    let y = ((clientY - rect.top) / rect.height) * d.height;
    if (clamp) {
      x = Math.min(Math.max(x, 0), d.width - 0.0001);
      y = Math.min(Math.max(y, 0), d.height - 0.0001);
    } else if (x < 0 || y < 0 || x >= d.width || y >= d.height) {
      return null;
    }
    return { row: Math.floor(y) + 1, col: Math.floor(x) + 1 };
  }, []);

  /** Convert a pointer event to a 1-based cell. Outside the grid → null (or clamped when requested). */
  const cellFromEvent = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>, clamp = false): Cell | null => cellFromClientPoint(e.clientX, e.clientY, clamp),
    [cellFromClientPoint],
  );

  /** Like cellFromEvent, but keeps counting cells past the grid edges (negative / oversized indices). */
  const cellFromEventUnbounded = useCallback((e: React.PointerEvent<HTMLCanvasElement>): Cell | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const { doc: d } = propsRef.current;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = ((e.clientX - rect.left) / rect.width) * d.width;
    const y = ((e.clientY - rect.top) / rect.height) * d.height;
    return { row: Math.floor(y) + 1, col: Math.floor(x) + 1 };
  }, []);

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
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, cssW, cssH);

    const colorById = new Map(d.palette.map((c) => [c.id, c] as const));
    const selectedColor = colorById.get(p.colorId);

    // Stroke / shape previews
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

    // Move preview: shift the active layer's cells and flatten all layers so lower layers show through.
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
      if (isCellsSelection(s)) {
        for (const k of s.cells) {
          const [r, c] = parseKey(k);
          if (next[r - 1]) next[r - 1]![c - 1] = -1;
        }
        for (const k of s.cells) {
          const [r, c] = parseKey(k);
          const nr = r + moveOff.dRow;
          const nc = c + moveOff.dCol;
          if (nr < 1 || nr > d.height || nc < 1 || nc > d.width) continue;
          if (!next[nr - 1]) continue;
          next[nr - 1]![nc - 1] = source[r - 1]?.[c - 1] ?? -1;
        }
      } else {
        const block: number[][] = [];
        for (let r = s.row1; r <= s.row2; r++) block.push(source[r - 1]!.slice(s.col1 - 1, s.col2));
        for (let r = s.row1; r <= s.row2; r++) for (let c = s.col1; c <= s.col2; c++) next[r - 1]![c - 1] = -1;
        for (let i = 0; i < block.length; i++) {
          for (let j = 0; j < block[i]!.length; j++) {
            const nr = s.row1 + i + moveOff.dRow;
            const nc = s.col1 + j + moveOff.dCol;
            if (nr >= 1 && nr <= d.height && nc >= 1 && nc <= d.width) next[nr - 1]![nc - 1] = block[i]![j]!;
          }
        }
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

    // 1) Cell fills (base + live previews)
    for (let r = 0; r < d.height; r++) {
      for (let c = 0; c < d.width; c++) {
        const key = `${r},${c}`;
        const x = c * cs;
        const y = r * cs;
        let cid: string | null;
        let fromPaste = false;
        if (strokeMap && strokeMap.has(key)) {
          cid = strokeMap.get(key)!.colorId;
        } else if (shapeSet.has(key)) {
          cid = p.colorId;
        } else if (pasteMap && pasteMap.has(key)) {
          cid = pasteMap.get(key) ?? null;
          fromPaste = true;
        } else {
          const idx = (movePreviewCells ?? d.cells)[r]?.[c] ?? -1;
          cid = idx >= 0 && idx < d.palette.length ? d.palette[idx]!.id : null;
        }
        if (!cid) continue;
        const color = colorById.get(cid);
        if (!color) continue;
        if (fromPaste) ctx.globalAlpha = 0.82;
        ctx.fillStyle = color.hex;
        ctx.fillRect(x, y, cs, cs);
        if (fromPaste) ctx.globalAlpha = 1;
      }
    }

    // 2) Grid lines — single cells, every 5th, every 10th with increasing contrast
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

    // 3) Symbols
    if (p.showSymbols && cs >= 12) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.max(8, Math.floor(cs * 0.5))}px "DM Sans Variable", "DM Sans", system-ui, sans-serif`;
      for (let r = 0; r < d.height; r++) {
        for (let c = 0; c < d.width; c++) {
          const key = `${r},${c}`;
          let cid: string | null;
          if (strokeMap && strokeMap.has(key)) cid = strokeMap.get(key)!.colorId;
          else if (shapeSet.has(key)) cid = p.colorId;
          else if (pasteMap && pasteMap.has(key)) cid = pasteMap.get(key) ?? null;
          else {
            const idx = (movePreviewCells ?? d.cells)[r]?.[c] ?? -1;
            cid = idx >= 0 && idx < d.palette.length ? d.palette[idx]!.id : null;
          }
          if (!cid) continue;
          const color = colorById.get(cid);
          if (!color) continue;
          ctx.fillStyle = contrastText(color.hex);
          ctx.fillText(color.symbol, c * cs + cs / 2, r * cs + cs / 2 + 1);
        }
      }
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

    // 4) Selection overlay (marquee draft, dragging move, or committed selection)
    if (!paste) {
      if (selDraftRef.current) {
        drawSelBox(normalizeSel(selDraftRef.current.anchor, selDraftRef.current.current), true);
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
      } else if (p.selection && (p.tool === 'select' || p.tool === 'wand')) {
        if (isCellsSelection(p.selection)) drawCellsSel(p.selection.cells, true);
        else drawSelBox(p.selection, true);
      }
    }

    // 5) Paste target outline
    if (paste && hv) {
      const r1 = Math.max(1, hv.row);
      const c1 = Math.max(1, hv.col);
      const r2 = Math.min(d.height, hv.row + paste.height - 1);
      const c2 = Math.min(d.width, hv.col + paste.width - 1);
      if (r1 <= r2 && c1 <= c2) drawSelBox({ row1: r1, col1: c1, row2: r2, col2: c2 }, false, '#22736c');
    }

    // 5.5) Subtle row & column crosshair guide
    if (hv && p.view.showCrosshair && !paste && !moveActive) {
      ctx.save();
      ctx.fillStyle = 'rgba(34, 115, 108, 0.08)';
      ctx.fillRect(0, (hv.row - 1) * cs, cssW, cs);
      ctx.fillRect((hv.col - 1) * cs, 0, cs, cssH);
      ctx.restore();
    }

    // 5.6) Mirror symmetry center axes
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

    // 6) Hover highlight for drawing tools (+ mirrored ghost outlines when symmetry is active)
    if (hv && !paste && p.tool !== 'select' && !shape) {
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
    void selectedColor;
  }, []);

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
  }, [redraw, doc, cellSize, tool, colorId, showSymbols, view, selection, paste, wandMode, activeLayerId, symmetry, gestureActive, hover]);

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
    moveRef.current = null;
    moveOffsetRef.current = null;
    propsRef.current.onLiveStroke?.(null);
  };

  // Drop any partially drawn stroke / draft / selection drag when a two-finger gesture begins.
  useEffect(() => {
    if (!gestureActive) return;
    clearTransient();
    if (hoverRef.current) setHoverCell(null);
    redraw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gestureActive, redraw]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || propsRef.current.gestureActive) return;
    const cell = cellFromEvent(e, false);
    if (!cell) return;
    const p = propsRef.current;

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
    // With a pixel-set selected, Shift/Alt clicks keep acting like the wand (add / subtract).
    if ((e.shiftKey || e.altKey) && p.tool === 'select' && p.selection && isCellsSelection(p.selection)) {
      p.onColorWand(cell.row, cell.col, { add: e.shiftKey, subtract: e.altKey });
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
      const ops: ChartOp[] = [];
      for (const t of targets) {
        const curIdx = p.doc.cells[t.row - 1]![t.col - 1]!;
        if (curIdx >= 0 && p.doc.palette[curIdx]?.id === p.colorId) continue;
        ops.push({ type: 'fill', row: t.row, col: t.col, color: p.colorId });
      }
      if (ops.length > 0) p.onOps(ops, ops.length > 1 ? 'Mirrored fill' : 'Fill');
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
      if (e.pointerType !== 'touch') setHoverCell(cell);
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
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      const sel = p.selection;
      const inside = sel ? (isCellsSelection(sel) ? sel.cells.includes(`${cell.row},${cell.col}`) : insideSel(cell, sel)) : false;
      if (sel && inside) {
        // Drag to move the selected section (rectangle) or the selected cells
        moveRef.current = { start: cell, sel: isCellsSelection(sel) ? { ...sel, cells: [...sel.cells] } : { ...sel } };
        moveOffsetRef.current = { dRow: 0, dCol: 0 };
      } else {
        // Start a new marquee selection
        selDraftRef.current = { anchor: cell, current: cell };
      }
      scheduleRedraw();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (propsRef.current.gestureActive) return;
    const isTouch = e.pointerType === 'touch';
    const isDragging = Boolean(strokeRef.current || draftRef.current || moveRef.current || selDraftRef.current);

    if (strokeRef.current) {
      const stroke = strokeRef.current;
      const native = e.nativeEvent;
      const samples = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [native];
      let dirty = false;
      let latestRaw: Cell | null = null;
      for (const ev of samples.length > 0 ? samples : [native]) {
        const raw = cellFromClientPoint(ev.clientX, ev.clientY, false);
        latestRaw = raw;
        const clamped = raw ?? cellFromClientPoint(ev.clientX, ev.clientY, true);
        if (!clamped) continue;
        if (stroke.last.row !== clamped.row || stroke.last.col !== clamped.col) {
          const pts = linePoints(stroke.last.row, stroke.last.col, clamped.row, clamped.col);
          for (let i = 1; i < pts.length; i++) addStrokeCell({ row: pts[i]![0], col: pts[i]![1] });
          stroke.last = clamped;
          dirty = true;
        }
      }
      if (!isTouch) setHoverCell(latestRaw);
      if (dirty) scheduleRedraw();
      return;
    }

    const raw = cellFromEvent(e, false);
    if (!isTouch || !isDragging) setHoverCell(raw);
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
        selDraftRef.current = { anchor: sd.anchor, current: clamped };
        scheduleRedraw();
      }
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const isTouch = e.pointerType === 'touch';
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
      const end = cellFromEvent(e, true) ?? dr.end;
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
      moveRef.current = null;
      moveOffsetRef.current = null;
      if (isTouch) setHoverCell(null);
      redraw();
      if (off.dRow !== 0 || off.dCol !== 0) propsRef.current.onMoveSelection(off.dRow, off.dCol, true);
      return;
    }
    const sd = selDraftRef.current;
    if (sd) {
      const finalCell = cellFromEvent(e, true) ?? sd.current;
      selDraftRef.current = null;
      const sel = normalizeSel(sd.anchor, finalCell);
      if (isTouch) setHoverCell(null);
      redraw();
      propsRef.current.onSelectionChange(sel);
      return;
    }
    if (isTouch) setHoverCell(null);
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    clearTransient();
    if (e.pointerType === 'touch') setHoverCell(null);
    redraw();
  };

  // Cursor
  let cursor = 'crosshair';
  if (paste) cursor = 'copy';
  else if (tool === 'eyedrop') cursor = 'copy';
  else if (tool === 'fill') cursor = 'cell';
  else if (tool === 'wand') cursor = 'cell';
  else if (tool === 'select') {
    if (hover && selection) {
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
          className="block touch-none rounded-xl select-none"
          style={{ cursor }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishPointer}
          onPointerCancel={handlePointerCancel}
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
}
