import type { ImageCrop } from '@stitchgrid/core';

export type CropHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export type CropHit = CropHandle | 'move' | null;

export interface CropBounds {
  width: number;
  height: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Find which part of a crop rectangle is under a pointer, in image pixels.
 * `tolerance` should be roughly 7–9 CSS pixels converted to image pixels so handles stay easy to grab.
 */
export function cropHandleAt(rect: ImageCrop, x: number, y: number, tolerance: number): CropHit {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  if (x < rect.x - tolerance || x > right + tolerance || y < rect.y - tolerance || y > bottom + tolerance) return null;
  const nearL = Math.abs(x - rect.x) <= tolerance;
  const nearR = Math.abs(x - right) <= tolerance;
  const nearT = Math.abs(y - rect.y) <= tolerance;
  const nearB = Math.abs(y - bottom) <= tolerance;
  if (nearT && nearL) return 'nw';
  if (nearT && nearR) return 'ne';
  if (nearB && nearL) return 'sw';
  if (nearB && nearR) return 'se';
  if (nearT) return 'n';
  if (nearB) return 's';
  if (nearL) return 'w';
  if (nearR) return 'e';
  if (x >= rect.x && x <= right && y >= rect.y && y <= bottom) return 'move';
  return null;
}

/** Resize a crop rectangle by dragging one of its edges/corners, clamped inside the image. */
export function resizeCrop(
  rect: ImageCrop,
  handle: CropHandle,
  px: number,
  py: number,
  bounds: CropBounds,
  minSize = 4,
): ImageCrop {
  const min = Math.max(1, Math.min(minSize, bounds.width, bounds.height));
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;
  const x = clamp(px, 0, bounds.width);
  const y = clamp(py, 0, bounds.height);
  if (handle.includes('w')) left = clamp(x, 0, Math.max(0, right - min));
  if (handle.includes('e')) right = clamp(x, Math.min(bounds.width, left + min), bounds.width);
  if (handle.includes('n')) top = clamp(y, 0, Math.max(0, bottom - min));
  if (handle.includes('s')) bottom = clamp(y, Math.min(bounds.height, top + min), bounds.height);
  return { x: left, y: top, width: Math.max(min, right - left), height: Math.max(min, bottom - top) };
}

/** Move a crop rectangle while keeping it fully inside the image. */
export function moveCrop(rect: ImageCrop, dx: number, dy: number, bounds: CropBounds): ImageCrop {
  return {
    x: clamp(rect.x + dx, 0, Math.max(0, bounds.width - rect.width)),
    y: clamp(rect.y + dy, 0, Math.max(0, bounds.height - rect.height)),
    width: rect.width,
    height: rect.height,
  };
}

export function cursorForCropHit(hit: CropHit): string {
  switch (hit) {
    case 'move':
      return 'move';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    default:
      return 'crosshair';
  }
}

/** Draw eight square resize handles around a crop rectangle (canvas backing coordinates). */
export function drawCropHandles(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  size: number,
  stroke: string,
  fill = '#fffdf7',
): void {
  const half = size / 2;
  const xs = [x, x + width / 2, x + width];
  const ys = [y, y + height / 2, y + height];
  const maxX = ctx.canvas?.width ?? Number.POSITIVE_INFINITY;
  const maxY = ctx.canvas?.height ?? Number.POSITIVE_INFINITY;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = Math.max(1, size * 0.16);
  for (let iy = 0; iy < ys.length; iy++) {
    for (let ix = 0; ix < xs.length; ix++) {
      // Only the 8 perimeter handles (skip the centre).
      if (ix === 1 && iy === 1) continue;
      // Keep the full handle visible inside the canvas even when a crop touches the image edge.
      const hx = clamp(xs[ix]! - half, 0, Math.max(0, maxX - size));
      const hy = clamp(ys[iy]! - half, 0, Math.max(0, maxY - size));
      ctx.beginPath();
      ctx.rect(hx, hy, size, size);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
}
