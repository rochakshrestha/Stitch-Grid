import { useCallback, useEffect, useRef, useState } from 'react';
import { CRAFTS, type ChartRecord, type MakeDimMode, type MakeDirection } from '@stitchgrid/core';
import { cellKey, cellOnCursorLine, lineIndexForCell, shouldDimCell } from '@/lib/make';
import { cn, contrastText } from '@/lib/utils';

interface MakeCanvasProps {
  doc: ChartRecord;
  cellSize: number;
  cursor: number;
  direction: MakeDirection;
  start: 'start' | 'end';
  dim: MakeDimMode;
  brightness: number;
  done: Set<string>;
  showSymbols: boolean;
  onToggleCell: (row: number, col: number) => void;
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
}

const BG = '#fbfaf7';

export function MakeCanvas({
  doc,
  cellSize,
  cursor,
  direction,
  start,
  dim,
  brightness,
  done,
  showSymbols,
  onToggleCell,
  scrollContainerRef,
}: MakeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({ doc, cellSize, cursor, direction, start, dim, brightness, done, showSymbols, onToggleCell });
  propsRef.current = { doc, cellSize, cursor, direction, start, dim, brightness, done, showSymbols, onToggleCell };
  const dragRef = useRef<{ visited: Set<string>; pointerId: number } | null>(null);
  const [hover, setHover] = useState<{ row: number; col: number } | null>(null);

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

    // Cells
    for (let r = 0; r < d.height; r++) {
      for (let c = 0; c < d.width; c++) {
        const idx = d.cells[r]?.[c] ?? -1;
        const x = c * cs;
        const y = r * cs;
        if (idx >= 0 && idx < d.palette.length) {
          ctx.fillStyle = d.palette[idx]!.hex;
          ctx.fillRect(x, y, cs, cs);
        }
      }
    }

    // Active line tint + outline
    for (let r = 1; r <= d.height; r++) {
      for (let c = 1; c <= d.width; c++) {
        if (!cellOnCursorLine(r, c, d.width, d.height, p.direction, p.start, p.cursor)) continue;
        const x = (c - 1) * cs;
        const y = (r - 1) * cs;
        ctx.fillStyle = 'rgba(245,201,91,0.24)';
        ctx.fillRect(x, y, cs, cs);
      }
    }

    // Dimming
    if (p.dim !== 'none') {
      ctx.fillStyle = `rgba(20,35,40,${p.brightness.toFixed(3)})`;
      for (let r = 1; r <= d.height; r++) {
        for (let c = 1; c <= d.width; c++) {
          if (!shouldDimCell(r, c, d.width, d.height, p.direction, p.start, p.cursor, p.dim)) continue;
          ctx.fillRect((c - 1) * cs, (r - 1) * cs, cs, cs);
        }
      }
    }

    // Grid
    if (cs >= 4) {
      ctx.lineWidth = Math.max(0.5, cs / 42);
      for (let i = 1; i < d.width; i++) {
        const bold = i % 10 === 0;
        const mid = i % 5 === 0;
        ctx.strokeStyle = `rgba(29,43,47,${bold ? 0.34 : mid ? 0.18 : 0.07})`;
        ctx.beginPath();
        ctx.moveTo(i * cs, 0);
        ctx.lineTo(i * cs, cssH);
        ctx.stroke();
      }
      for (let i = 1; i < d.height; i++) {
        const bold = i % 10 === 0;
        const mid = i % 5 === 0;
        ctx.strokeStyle = `rgba(29,43,47,${bold ? 0.34 : mid ? 0.18 : 0.07})`;
        ctx.beginPath();
        ctx.moveTo(0, i * cs);
        ctx.lineTo(cssW, i * cs);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(29,43,47,0.6)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0.75, 0.75, Math.max(0, cssW - 1.5), Math.max(0, cssH - 1.5));

    // Active line outline (along line cells)
    if (cs >= 3) {
      ctx.save();
      ctx.strokeStyle = '#e0603c';
      ctx.lineWidth = Math.max(1.5, Math.min(3, cs * 0.12));
      ctx.setLineDash([Math.max(4, cs * 0.4), Math.max(3, cs * 0.25)]);
      for (let r = 1; r <= d.height; r++) {
        for (let c = 1; c <= d.width; c++) {
          if (!cellOnCursorLine(r, c, d.width, d.height, p.direction, p.start, p.cursor)) continue;
          ctx.strokeRect((c - 1) * cs + 1, (r - 1) * cs + 1, Math.max(0, cs - 2), Math.max(0, cs - 2));
        }
      }
      ctx.restore();
    }

    // Symbols
    const stitchSymbols = p.showSymbols && (cs >= 12 || CRAFTS[d.craft].showSymbols);
    if (stitchSymbols && cs >= 12) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.max(8, Math.floor(cs * 0.48))}px "DM Sans Variable", "DM Sans", system-ui, sans-serif`;
      for (let r = 0; r < d.height; r++) {
        for (let c = 0; c < d.width; c++) {
          const idx = d.cells[r]?.[c] ?? -1;
          if (idx < 0 || idx >= d.palette.length) continue;
          const color = d.palette[idx]!;
          ctx.fillStyle = contrastText(color.hex);
          ctx.fillText(color.symbol, c * cs + cs / 2, r * cs + cs / 2 + 1);
        }
      }
    }

    // Marked cells
    if (cs >= 6) {
      for (const key of p.done) {
        const m = /^(\d+),(\d+)$/.exec(key);
        if (!m) continue;
        const r = Number(m[1]);
        const c = Number(m[2]);
        if (r < 1 || r > d.height || c < 1 || c > d.width) continue;
        const x = (c - 1) * cs;
        const y = (r - 1) * cs;
        const idx = d.cells[r - 1]?.[c - 1] ?? -1;
        if (idx < 0) continue;
        ctx.fillStyle = 'rgba(20,55,51,0.34)';
        ctx.fillRect(x, y, cs, cs);
        const pad = Math.max(2, cs * 0.17);
        ctx.strokeStyle = '#fffcf5';
        ctx.lineWidth = Math.max(1.6, cs * 0.11);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(x + cs * 0.28, y + cs * 0.52);
        ctx.lineTo(x + cs * 0.44, y + cs * 0.68);
        ctx.lineTo(x + cs * 0.74, y + cs * 0.32);
        ctx.stroke();
        void pad;
      }
    }

    // Hover outline
    const hv = hover;
    if (hv && hv.row >= 1 && hv.row <= d.height && hv.col >= 1 && hv.col <= d.width) {
      const x = (hv.col - 1) * cs;
      const y = (hv.row - 1) * cs;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, cs - 3), Math.max(0, cs - 3));
      ctx.strokeStyle = 'rgba(29,43,47,0.8)';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(x + 1.5, y + 1.5, Math.max(0, cs - 3), Math.max(0, cs - 3));
    }
  }, [hover]);

  useEffect(() => {
    redraw();
  }, [redraw, doc, cellSize, cursor, direction, start, dim, brightness, done, showSymbols]);

  // Keep the active line in view when the cursor changes.
  useEffect(() => {
    const container = scrollContainerRef?.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const d = propsRef.current.doc;
    const cs = cellSize;
    let topY: number;
    let leftX: number;
    if (direction === 'row') {
      const r = start === 'start' ? cursor : d.height - cursor + 1;
      topY = (r - 1) * cs;
      leftX = container.scrollLeft;
    } else if (direction === 'column') {
      const c = start === 'start' ? cursor : d.width - cursor + 1;
      leftX = (c - 1) * cs;
      topY = container.scrollTop;
    } else {
      const canvasRect = canvas.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const offsetLeft = canvasRect.left - containerRect.left + container.scrollLeft;
      const offsetTop = canvasRect.top - containerRect.top + container.scrollTop;
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let r = 1; r <= d.height; r++) {
        for (let c = 1; c <= d.width; c++) {
          if (!cellOnCursorLine(r, c, d.width, d.height, direction, start, cursor)) continue;
          minX = Math.min(minX, (c - 1) * cs);
          maxX = Math.max(maxX, c * cs);
          minY = Math.min(minY, (r - 1) * cs);
          maxY = Math.max(maxY, r * cs);
        }
      }
      if (!Number.isFinite(minX)) return;
      leftX = offsetLeft + (minX + maxX) / 2 - container.clientWidth / 2;
      topY = offsetTop + (minY + maxY) / 2 - container.clientHeight / 2;
      container.scrollTo({ left: Math.max(0, leftX), top: Math.max(0, topY), behavior: 'smooth' });
      return;
    }
    const canvasRect = canvas.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const offsetLeft = canvasRect.left - containerRect.left + container.scrollLeft;
    const offsetTop = canvasRect.top - containerRect.top + container.scrollTop;
    const targetLeft = offsetLeft + leftX + cs / 2 - container.clientWidth / 2;
    const targetTop = offsetTop + topY + cs / 2 - container.clientHeight / 2;
    container.scrollTo({
      left: direction === 'column' ? Math.max(0, targetLeft) : container.scrollLeft,
      top: direction === 'row' ? Math.max(0, targetTop) : container.scrollTop,
      behavior: 'smooth',
    });
  }, [cursor, direction, start, cellSize, scrollContainerRef]);

  // Redraw on resize of cell size handled by effect. Recompute hover cleanup.
  useEffect(
    () => () => {
      dragRef.current = null;
    },
    [],
  );

  const cellFromEvent = (e: React.PointerEvent<HTMLCanvasElement>): { row: number; col: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const x = ((e.clientX - rect.left) / rect.width) * doc.width;
    const y = ((e.clientY - rect.top) / rect.height) * doc.height;
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return null;
    return { row: Math.floor(y) + 1, col: Math.floor(x) + 1 };
  };

  const toggleAt = (row: number, col: number) => {
    const idx = propsRef.current.doc.cells[row - 1]?.[col - 1] ?? -1;
    if (idx < 0) return;
    propsRef.current.onToggleCell(row, col);
  };

  return (
    <div className="relative select-none">
      <canvas
        ref={canvasRef}
        data-make-canvas
        className={cn('block cursor-pointer touch-none rounded-sm shadow-[0_10px_30px_-12px_rgba(20,55,51,0.35)]', hover && 'cursor-crosshair')}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === 'mouse') return;
          const cell = cellFromEvent(e);
          if (!cell) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          const visited = new Set<string>([cellKey(cell.row, cell.col)]);
          dragRef.current = { visited, pointerId: e.pointerId };
          toggleAt(cell.row, cell.col);
        }}
        onPointerMove={(e) => {
          const cell = cellFromEvent(e);
          setHover(cell);
          const drag = dragRef.current;
          if (!drag || drag.pointerId !== e.pointerId || !cell) return;
          const key = cellKey(cell.row, cell.col);
          if (drag.visited.has(key)) return;
          drag.visited.add(key);
          toggleAt(cell.row, cell.col);
        }}
        onPointerUp={(e) => {
          if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onPointerLeave={() => setHover(null)}
        aria-label="Chart grid — tap or drag over stitches to mark them done"
      />
    </div>
  );
}
