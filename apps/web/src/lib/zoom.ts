export const MIN_CELL_SIZE = 4;
export const MAX_CELL_SIZE = 64;

export function clampCellSize(size: number): number {
  return Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, Math.round(size)));
}

export function zoomCellSizeByWheel(current: number, deltaY: number, deltaMode = 0): number {
  const unit = deltaMode === 1 ? 16 : deltaMode === 2 ? 100 : 1;
  const scaled = -deltaY * unit * 0.0025;
  const factor = Math.exp(Math.max(-0.35, Math.min(0.35, scaled)));
  const next = current * factor;
  if (Math.round(next) === current && Math.abs(deltaY) > 0) {
    return clampCellSize(current + (deltaY < 0 ? 1 : -1));
  }
  return clampCellSize(next);
}
