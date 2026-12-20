import { useEffect, useRef } from 'react';
import type { PaletteColor } from '@stitchgrid/core';
import { cn } from '@/lib/utils';

function hexToRgba(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return [0, 0, 0];
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Lightweight static pixel-grid canvas used for motif library thumbnails and list swatches. */
export function StaticGridPreview({
  cells,
  palette,
  className,
  label,
  maxDimension = 260,
  emptyColor,
}: {
  cells: number[][];
  palette: PaletteColor[];
  className?: string;
  label?: string;
  maxDimension?: number;
  emptyColor?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rows = cells.length;
    const cols = rows > 0 ? Math.max(0, ...cells.map((r) => r.length)) : 0;
    if (cols === 0 || rows === 0) {
      canvas.width = 1;
      canvas.height = 1;
      return;
    }
    const scale = maxDimension / Math.max(cols, rows);
    canvas.width = Math.max(1, Math.round(cols * scale));
    canvas.height = Math.max(1, Math.round(rows * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const rgba = palette.map((p) => hexToRgba(p.hex));
    const emptyRgba = emptyColor ? hexToRgba(emptyColor) : null;
    const off = document.createElement('canvas');
    off.width = cols;
    off.height = rows;
    const octx = off.getContext('2d');
    if (!octx) return;
    const img = octx.createImageData(cols, rows);
    for (let r = 0; r < rows; r++) {
      const row = cells[r]!;
      for (let c = 0; c < cols; c++) {
        const idx = row[c] ?? -1;
        const color = idx >= 0 && idx < rgba.length ? rgba[idx]! : emptyRgba;
        if (!color) continue;
        const o = (r * cols + c) * 4;
        img.data[o] = color[0];
        img.data[o + 1] = color[1];
        img.data[o + 2] = color[2];
        img.data[o + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
  }, [cells, palette, maxDimension, emptyColor]);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={label}
      className={cn('block rounded-md', className)}
      style={{
        backgroundImage: emptyColor ? undefined : 'repeating-conic-gradient(#f7f1e5 0% 25%, #ebe3d3 0% 50%)',
        backgroundSize: emptyColor ? undefined : '10px 10px',
      }}
    />
  );
}
