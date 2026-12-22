import type { FinishedSize } from '@stitchgrid/core';

export function formatFinishedSize(size: FinishedSize): string {
  const w = Math.round(size.widthCm * 10) / 10;
  const h = Math.round(size.heightCm * 10) / 10;
  return `${w} × ${h} cm`;
}
