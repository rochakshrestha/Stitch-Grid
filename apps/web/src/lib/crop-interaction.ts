import type { ImageCrop } from '@stitchgrid/core';

export type CropHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';
export type CropHit = 'move' | CropHandle;

export interface CropBounds {
  width: number;
  height: number;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function cropHandleAt(crop: ImageCrop, x: number, y: number, tolerance = 8): CropHit | null {
  const left = crop.x;
  const right = crop.x + crop.width;
  const top = crop.y;
  const bottom = crop.y + crop.height;
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  const t = Math.max(1, tolerance);

  const corners: Array<[CropHandle, number, number]> = [
    ['nw', left, top],
    ['ne', right, top],
    ['sw', left, bottom],
    ['se', right, bottom],
  ];
  for (const [handle, hx, hy] of corners) {
    if (Math.abs(x - hx) <= t && Math.abs(y - hy) <= t) return handle;
  }

  const edges: Array<[CropHandle, number, number]> = [
    ['n', midX, top],
    ['s', midX, bottom],
    ['w', left, midY],
    ['e', right, midY],
  ];
  for (const [handle, hx, hy] of edges) {
    if (Math.abs(x - hx) <= t && Math.abs(y - hy) <= t) return handle;
  }

  if (y >= top - t && y <= bottom + t) {
    if (Math.abs(x - left) <= t) return 'w';
    if (Math.abs(x - right) <= t) return 'e';
  }
  if (x >= left - t && x <= right + t) {
    if (Math.abs(y - top) <= t) return 'n';
    if (Math.abs(y - bottom) <= t) return 's';
  }

  if (x >= left && x <= right && y >= top && y <= bottom) return 'move';
  return null;
}

export function cursorForCropHit(hit: CropHit | null): string {
  switch (hit) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    case 'move':
      return 'move';
    default:
      return 'crosshair';
  }
}

export function moveCrop(original: ImageCrop, dx: number, dy: number, bounds: CropBounds): ImageCrop {
  const width = clamp(Math.round(original.width), 1, Math.max(1, bounds.width));
  const height = clamp(Math.round(original.height), 1, Math.max(1, bounds.height));
  const x = clamp(Math.round(original.x + dx), 0, Math.max(0, bounds.width - width));
  const y = clamp(Math.round(original.y + dy), 0, Math.max(0, bounds.height - height));
  return { x, y, width, height };
}

export function resizeCrop(
  original: ImageCrop,
  handle: CropHandle,
  x: number,
  y: number,
  bounds: CropBounds,
  minSize = 4,
): ImageCrop {
  const minW = Math.min(Math.max(1, minSize), Math.max(1, bounds.width));
  const minH = Math.min(Math.max(1, minSize), Math.max(1, bounds.height));

  let left = original.x;
  let right = original.x + original.width;
  let top = original.y;
  let bottom = original.y + original.height;

  const px = clamp(Math.round(x), 0, bounds.width);
  const py = clamp(Math.round(y), 0, bounds.height);

  if (handle.includes('w')) left = Math.min(px, right - minW);
  if (handle.includes('e')) right = Math.max(px, left + minW);
  if (handle.includes('n')) top = Math.min(py, bottom - minH);
  if (handle.includes('s')) bottom = Math.max(py, top + minH);

  left = clamp(left, 0, Math.max(0, bounds.width - minW));
  top = clamp(top, 0, Math.max(0, bounds.height - minH));
  right = clamp(right, left + minW, bounds.width);
  bottom = clamp(bottom, top + minH, bounds.height);

  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function drawCropHandles(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  size: number,
  color: string,
): void {
  const s = Math.max(4, size);
  const half = s / 2;
  const right = x + width;
  const bottom = y + height;
  const midX = x + width / 2;
  const midY = y + height / 2;

  const points: Array<[number, number]> = [
    [x, y],
    [midX, y],
    [right, y],
    [right, midY],
    [right, bottom],
    [midX, bottom],
    [x, bottom],
    [x, midY],
  ];

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.25, s * 0.22);
  for (const [px, py] of points) {
    ctx.beginPath();
    ctx.rect(px - half, py - half, s, s);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
