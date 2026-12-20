import { useEffect, useRef } from 'react';
import type { PaletteColor } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

export interface CylinderHighlight {
  col: number;
  row: number;
  width: number;
  height: number;
}

function hexToRgba(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Stylized cylindrical beanie preview showing one half of the seamless tube:
 * front view = 180° centred on 25% of the flat chart; back view = 180° centred on 75%.
 */
export function CylinderView({
  cells,
  palette,
  baseColorHex,
  crownRows,
  brimRows,
  centerFraction,
  highlight,
  className,
  label,
}: {
  cells: number[][];
  palette: PaletteColor[];
  baseColorHex: string;
  crownRows: number;
  brimRows: number;
  centerFraction: number;
  highlight?: CylinderHighlight | null;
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

    const paletteCss = palette.map((p) => {
      const [r, g, b] = hexToRgba(p.hex);
      return `rgb(${r} ${g} ${b})`;
    });
    const baseCss = `rgb(${hexToRgba(baseColorHex).join(' ')})`;

    const cx = BW / 2;
    const yTop = 102;
    const totalPx = 532;
    const rowPx = totalPx / H;
    const bodyR = 252;
    const brimR = bodyR * 1.055;

    const visibleSpan = W / 2;
    const centerCol = W * centerFraction;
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
      visible.push({
        c: ((j % W) + W) % W,
        sin0: Math.sin((s0 - 0.5) * Math.PI),
        sin1: Math.sin((s1 - 0.5) * Math.PI),
      });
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

    // Selected placement footprint outline (curved with the tube, follows crown taper)
    if (highlight) {
      const hCol = ((Math.round(highlight.col) % W) + W) % W;
      const rStart = Math.max(0, Math.round(highlight.row));
      const rEnd = Math.min(H, Math.round(highlight.row + highlight.height));
      const intervals: Array<[number, number]> = [];
      if (highlight.width >= W) {
        intervals.push([startF, endF]);
      } else {
        for (let k = -2; k <= 2; k++) {
          const a = hCol + k * W;
          const b = a + highlight.width;
          const lo = Math.max(a, startF);
          const hi = Math.min(b, endF);
          if (hi > lo) intervals.push([lo, hi]);
        }
        intervals.sort((x, y) => x[0] - y[0]);
      }
      if (rEnd > rStart && intervals.length > 0) {
        for (const [lo, hi] of intervals) {
          const s0 = (lo - startF) / visibleSpan;
          const s1 = (hi - startF) / visibleSpan;
          const sin0 = Math.sin((s0 - 0.5) * Math.PI);
          const sin1 = Math.sin((s1 - 0.5) * Math.PI);
          const r0 = radiusForRow(rStart);
          const y0 = yTop + rStart * rowPx;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(cx + r0 * sin0, y0);
          ctx.lineTo(cx + r0 * sin1, y0);
          for (let r = rStart; r < rEnd; r++) {
            const rad = radiusForRow(r);
            const yt = yTop + r * rowPx;
            const yb = yTop + (r + 1) * rowPx;
            ctx.lineTo(cx + rad * sin1, yt);
            ctx.lineTo(cx + rad * sin1, yb);
          }
          for (let r = rEnd - 1; r >= rStart; r--) {
            const rad = radiusForRow(r);
            const yt = yTop + r * rowPx;
            const yb = yTop + (r + 1) * rowPx;
            ctx.lineTo(cx + rad * sin0, yb);
            ctx.lineTo(cx + rad * sin0, yt);
          }
          ctx.closePath();
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(255, 252, 245, 0.9)';
          ctx.lineWidth = 3.2;
          ctx.stroke();
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = 'rgba(224, 96, 60, 0.95)';
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }, [cells, palette, baseColorHex, crownRows, brimRows, centerFraction, highlight]);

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
