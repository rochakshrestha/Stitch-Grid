import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { placementColumnSegments, type PaletteColor } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

export interface FlatPlacementView {
  id: string;
  col: number;
  row: number;
  width: number;
  height: number;
}

interface DragGhost {
  placementId: string;
  pointerId: number;
  offsetCol: number;
  offsetRow: number;
  originalCol: number;
  originalRow: number;
  rawCol: number;
  rawRow: number;
  snappedCol: number;
  snappedRow: number;
  moved: boolean;
  cells: number[][];
  width: number;
  height: number;
}

function hexToRgba(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function wrapFloat(v: number, m: number): number {
  return ((v % m) + m) % m;
}

interface FlatPlacementCanvasProps {
  cols: number;
  rows: number;
  cells: number[][];
  palette: PaletteColor[];
  baseColorHex: string;
  cellAspect: number;
  trueProportions: boolean;
  showGrid: boolean;
  crownRows: number;
  bodyRows: number;
  brimRows: number;
  /** Effective placements (includes the snapped drag target while dragging). */
  placements: FlatPlacementView[];
  /** Scaled motif cells per placement, indexed into the project palette. */
  placementCells: Record<string, number[][]>;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onDragPreview: (id: string, col: number, row: number) => void;
  onDragCommit: (id: string, col: number, row: number) => void;
  onDragCancel: () => void;
  className?: string;
}

/**
 * Interactive flat beanie chart:
 * — drag a motif smoothly; ghost follows the pointer while the target snaps to whole squares
 * — horizontal movement wraps around the tube; vertical target clamps to the chart
 * — front/back centre guides and band separators are drawn on the canvas
 */
export function FlatPlacementCanvas({
  cols,
  rows,
  cells,
  palette,
  baseColorHex,
  cellAspect,
  trueProportions,
  showGrid,
  crownRows,
  bodyRows,
  brimRows,
  placements,
  placementCells,
  selectedId,
  onSelect,
  onDragPreview,
  onDragCommit,
  onDragCancel,
  className,
}: FlatPlacementCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<DragGhost | null>(null);
  const [ghost, setGhost] = useState<DragGhost | null>(null);

  const toCell = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * cols,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * rows,
    };
  };

  const hitTest = (x: number, y: number): FlatPlacementView | null => {
    for (let i = placements.length - 1; i >= 0; i--) {
      const p = placements[i]!;
      if (y < p.row || y >= p.row + p.height) continue;
      const dx = wrapFloat(x - p.col, cols);
      if (dx < p.width) return p;
    }
    return null;
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const { x, y } = toCell(e);
    const hit = hitTest(x, y);
    if (!hit) {
      onSelect(null);
      return;
    }
    const cellsForHit = placementCells[hit.id];
    if (!cellsForHit) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointers / older browsers may not support capture here */
    }
    onSelect(hit.id);
    const offsetCol = hit.col - x;
    const offsetRow = hit.row - y;
    const rawCol = x + offsetCol;
    const rawRow = y + offsetRow;
    const maxRow = Math.max(0, rows - hit.height);
    const d: DragGhost = {
      placementId: hit.id,
      pointerId: e.pointerId,
      offsetCol,
      offsetRow,
      originalCol: hit.col,
      originalRow: hit.row,
      rawCol,
      rawRow,
      snappedCol: Math.round(rawCol),
      snappedRow: clamp(Math.round(rawRow), 0, maxRow),
      moved: false,
      cells: cellsForHit,
      width: hit.width,
      height: hit.height,
    };
    dragRef.current = d;
    setGhost(d);
    e.currentTarget.style.cursor = 'grabbing';
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = e.currentTarget;
    const d = dragRef.current;
    if (!d) {
      if (e.pointerType === 'mouse') {
        const { x, y } = toCell(e);
        canvas.style.cursor = hitTest(x, y) ? 'grab' : 'default';
      }
      return;
    }
    const { x, y } = toCell(e);
    d.rawCol = x + d.offsetCol;
    d.rawRow = y + d.offsetRow;
    const maxRow = Math.max(0, rows - d.height);
    const snappedCol = Math.round(d.rawCol);
    const snappedRow = clamp(Math.round(d.rawRow), 0, maxRow);
    const moved = snappedCol !== d.originalCol || snappedRow !== d.originalRow;
    if (snappedCol !== d.snappedCol || snappedRow !== d.snappedRow || moved !== d.moved) {
      d.snappedCol = snappedCol;
      d.snappedRow = snappedRow;
      d.moved = moved;
      if (moved) onDragPreview(d.placementId, snappedCol, snappedRow);
      else onDragCancel();
      setGhost({ ...d });
    }
    canvas.style.cursor = 'grabbing';
  };

  const finishDrag = (commit: boolean, e?: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    setGhost(null);
    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      e.currentTarget.style.cursor = 'grab';
    }
    if (commit && d.moved) onDragCommit(d.placementId, d.snappedCol, d.snappedRow);
    else onDragCancel();
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => finishDrag(true, e);
  const onPointerCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => finishDrag(false, e);

  // Esc cancels an in-progress drag and returns the motif to its original spot.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const d = dragRef.current;
      if (!d || e.key !== 'Escape') return;
      e.preventDefault();
      dragRef.current = null;
      setGhost(null);
      const canvas = canvasRef.current;
      if (canvas) {
        try {
          if (canvas.hasPointerCapture(d.pointerId)) canvas.releasePointerCapture(d.pointerId);
        } catch {
          /* ignore */
        }
        canvas.style.cursor = 'grab';
      }
      onDragCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDragCancel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (cols < 1 || rows < 1) {
      canvas.width = 1;
      canvas.height = 1;
      return;
    }
    const widthUnits = trueProportions ? cols * cellAspect : cols;
    const heightUnits = rows;
    const scale = 1200 / Math.max(widthUnits, heightUnits);
    const bw = Math.max(1, Math.round(widthUnits * scale));
    const bh = Math.max(1, Math.round(heightUnits * scale));
    canvas.width = bw;
    canvas.height = bh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, bw, bh);

    const rgba = palette.map((p) => hexToRgba(p.hex));
    const baseRgba = hexToRgba(baseColorHex);
    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const octx = off.getContext('2d');
    if (!octx) return;
    const img = octx.createImageData(cols, rows);
    for (let r = 0; r < rows; r++) {
      const row = cells[r];
      for (let c = 0; c < cols; c++) {
        const idx = row?.[c] ?? -1;
        const color = idx >= 0 && idx < rgba.length ? rgba[idx]! : baseRgba;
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

    // Band separators (crown / body / brim)
    const bandLineRows = [crownRows, crownRows + bodyRows].filter((r) => r > 0 && r < rows);
    for (const rowIndex of bandLineRows) {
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

    // Front / back centre guides on the unwrapped tube (front centre 25%, back centre 75%)
    const fontSize = Math.max(20, Math.min(32, Math.round(bw / 42)));
    const drawGuide = (fraction: number, label: string, color: string) => {
      const x = bw * fraction;
      ctx.save();
      ctx.setLineDash([9, 7]);
      ctx.strokeStyle = 'rgba(255, 252, 245, 0.85)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, bh);
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, bh);
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.font = `700 ${fontSize}px "DM Sans", system-ui, sans-serif`;
      const paddingX = 11;
      const textW = ctx.measureText(label).width;
      const boxW = textW + paddingX * 2;
      const boxH = fontSize + 13;
      const bx = clamp(x - boxW / 2, 8, bw - boxW - 8);
      const by = 9;
      ctx.fillStyle = 'rgba(255, 252, 245, 0.9)';
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 9);
      ctx.fill();
      ctx.fillStyle = '#1d2b2f';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + paddingX, by + boxH / 2 + 1);
      ctx.restore();
    };
    drawGuide(0.25, 'FRONT', 'rgba(15, 118, 110, 0.82)');
    drawGuide(0.75, 'BACK', 'rgba(224, 96, 60, 0.85)');

    // Selected / snapped-target outline
    const outline = placements.find((p) => p.id === selectedId);
    if (outline) {
      const segments = placementColumnSegments(outline.col, outline.width, cols);
      const r0 = Math.max(0, outline.row);
      const r1 = Math.min(rows, outline.row + outline.height);
      if (r1 > r0) {
        for (const seg of segments) {
          const x = seg.startCol * cw;
          const y = r0 * ch;
          const w = Math.max(1, seg.width * cw);
          const h = (r1 - r0) * ch;
          ctx.save();
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(255, 252, 245, 0.95)';
          ctx.lineWidth = 3.2;
          ctx.strokeRect(x, y, w, h);
          ctx.setLineDash([7, 5]);
          ctx.strokeStyle = '#e0603c';
          ctx.lineWidth = 1.8;
          ctx.strokeRect(x, y, w, h);
          ctx.restore();
        }
      }
    }

    // Smooth freehand ghost while dragging
    if (ghost) {
      const paletteCss = palette.map((p) => {
        const [r, g, b] = hexToRgba(p.hex);
        return `rgb(${r} ${g} ${b})`;
      });
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, bw, bh);
      ctx.clip();
      ctx.globalAlpha = 0.58;
      for (let mr = 0; mr < ghost.cells.length; mr++) {
        const motifRow = ghost.cells[mr]!;
        const y = (ghost.rawRow + mr) * ch;
        if (y + ch <= 0 || y >= bh) continue;
        for (let mc = 0; mc < motifRow.length; mc++) {
          const val = motifRow[mc] ?? -1;
          if (val < 0 || val >= paletteCss.length) continue;
          ctx.fillStyle = paletteCss[val]!;
          const rawX = (ghost.rawCol + mc) * cw;
          const x = wrapFloat(rawX, bw);
          ctx.fillRect(x, y, cw + 0.35, ch + 0.35);
          if (x + cw > bw) ctx.fillRect(x - bw, y, cw + 0.35, ch + 0.35);
        }
      }
      ctx.restore();
    }
  }, [
    cols,
    rows,
    cells,
    palette,
    baseColorHex,
    cellAspect,
    trueProportions,
    showGrid,
    crownRows,
    bodyRows,
    brimRows,
    placements,
    selectedId,
    ghost,
  ]);

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      role="img"
      aria-label="Flat beanie placement chart — drag motifs to move them around the tube"
      className={cn('block max-h-[520px] w-auto max-w-full touch-none rounded-xl select-none', className)}
      style={{ cursor: 'default', boxShadow: '0 12px 30px -18px rgba(29,47,45,0.5)' }}
    />
  );
}

export { clamp, wrapFloat };
export type { DragGhost };
