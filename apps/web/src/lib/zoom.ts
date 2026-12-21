export const MIN_CELL_SIZE = 0.5;
export const MAX_CELL_SIZE = 64;

/** Keep low-zoom cell sizes smooth so large charts can be fitted completely on screen. */
export function clampCellSize(n: number): number {
  return Math.max(MIN_CELL_SIZE, Math.min(MAX_CELL_SIZE, Math.round(n * 100) / 100));
}

/**
 * Convert a wheel delta into a smooth multiplicative zoom factor.
 * Used for trackpad pinch gestures and Ctrl/Cmd + scroll wheel zoom,
 * where browsers report the pinch as a ctrl+wheel event with small deltas.
 */
export function wheelZoomFactor(deltaY: number, deltaMode = 0): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 100 : deltaY;
  const clamped = Math.max(-120, Math.min(120, px));
  return Math.exp(-clamped * 0.0025);
}

/** Next chart cell size for a ctrl/meta+wheel or trackpad pinch event. */
export function zoomCellSizeByWheel(current: number, deltaY: number, deltaMode = 0): number {
  return clampCellSize(current * wheelZoomFactor(deltaY, deltaMode));
}

/** Clamp a free project preview zoom multiplier to the supported range. */
export function clampProjectZoom(zoom: number): number {
  return Math.max(0.25, Math.min(3, Math.round(zoom * 100) / 100));
}
