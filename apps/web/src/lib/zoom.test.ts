import { describe, expect, test } from 'bun:test';
import { MAX_CELL_SIZE, MIN_CELL_SIZE, clampCellSize, clampProjectZoom, wheelZoomFactor, zoomCellSizeByWheel } from './zoom.ts';

describe('wheel zoom helpers', () => {
  test('clamps cell sizes to the supported range and rounds to 2 decimals', () => {
    expect(clampCellSize(1000)).toBe(MAX_CELL_SIZE);
    expect(clampCellSize(0)).toBe(MIN_CELL_SIZE);
    expect(clampCellSize(17.123)).toBe(17.12);
  });

  test('zoom in and zoom out move in opposite directions', () => {
    expect(wheelZoomFactor(-10)).toBeGreaterThan(1);
    expect(wheelZoomFactor(10)).toBeLessThan(1);
    expect(wheelZoomFactor(0)).toBe(1);
  });

  test('large trackpad/scroll deltas are clamped for predictable zoom speed', () => {
    expect(wheelZoomFactor(-5000)).toBeCloseTo(Math.exp(120 * 0.0025), 5);
    expect(wheelZoomFactor(5000)).toBeCloseTo(Math.exp(-120 * 0.0025), 5);
  });

  test('line and page delta modes normalize into pixel deltas', () => {
    expect(wheelZoomFactor(-1, 1)).toBeCloseTo(wheelZoomFactor(-16), 5);
    expect(wheelZoomFactor(-1, 2)).toBeCloseTo(wheelZoomFactor(-100), 5);
  });

  test('cell size zoom stays clamped even at the edges', () => {
    expect(zoomCellSizeByWheel(MIN_CELL_SIZE, 9999)).toBe(MIN_CELL_SIZE);
    expect(zoomCellSizeByWheel(MAX_CELL_SIZE, -9999)).toBe(MAX_CELL_SIZE);
    expect(zoomCellSizeByWheel(24, -20)).toBeGreaterThan(24);
  });

  test('project zoom stays within 25%..300%', () => {
    expect(clampProjectZoom(0.01)).toBe(0.25);
    expect(clampProjectZoom(9)).toBe(3);
    expect(clampProjectZoom(1.234)).toBe(1.23);
  });
});
