import { describe, expect, test } from 'bun:test';
import {
  composeMotifPlacements,
  crownDecreaseSchedule,
  longestFloatInRow,
  motifHeightForWidth,
  nearestMultiple,
  placementColumnSegments,
  ribStitchMultiple,
  scaleMotifCells,
  wrapIndex,
} from '../src/beanie.ts';

describe('beanie design helpers', () => {
  test('computes gauge-aware motif height and rounds it', () => {
    // Square source on a 21 st × 30 row / 10 cm gauge: cellAspect = 30/21.
    expect(motifHeightForWidth(24, 1, 30 / 21)).toBe(34);
    expect(motifHeightForWidth(24, 2, 1)).toBe(12);
    expect(() => motifHeightForWidth(0, 1, 1)).toThrow(/positive/);
    const scaled = scaleMotifCells(
      [
        [0, 1],
        [1, 0],
      ],
      4,
      4,
    );
    expect(scaled).toHaveLength(4);
    expect(scaled[0]).toEqual([0, 0, 1, 1]);
  });

  test('wraps coordinates and splits footprints across the tube seam', () => {
    expect(wrapIndex(-1, 10)).toBe(9);
    expect(wrapIndex(12, 10)).toBe(2);
    expect(placementColumnSegments(8, 4, 10)).toEqual([
      { startCol: 8, width: 2 },
      { startCol: 0, width: 2 },
    ]);
    expect(placementColumnSegments(2, 4, 10)).toEqual([{ startCol: 2, width: 4 }]);
    expect(placementColumnSegments(-2, 4, 10)).toEqual([
      { startCol: 8, width: 2 },
      { startCol: 0, width: 2 },
    ]);
    expect(placementColumnSegments(3, 20, 10)).toEqual([{ startCol: 0, width: 10 }]);
  });

  test('composes placements with horizontal wrap, clipping and overlap detection', () => {
    const base = [
      [-1, -1, -1, -1, -1],
      [-1, -1, -1, -1, -1],
      [-1, -1, -1, -1, -1],
    ];
    const motifA = [[0, 0]]; // 1 row × 2 cols
    const motifB = [
      [1],
      [1],
    ]; // 2 rows × 1 col
    const out = composeMotifPlacements(base, [
      { id: 'a', col: -1, row: 0, cells: motifA }, // wraps to cols 4 and 0
      { id: 'b', col: 0, row: 1, cells: motifB }, // overlaps a? a is row 0 only → no
      { id: 'c', col: 4, row: 2, cells: motifB }, // row 2 inside, row 3 clipped
    ]);
    expect(out.width).toBe(5);
    expect(out.cells[0]).toEqual([0, -1, -1, -1, 0]);
    expect(out.cells[1]![0]).toBe(1);
    expect(out.cells[2]![4]).toBe(1);
    expect(out.paintedCounts.a).toBe(2);
    expect(out.paintedCounts.b).toBe(2);
    expect(out.paintedCounts.c).toBe(1);
    expect(out.overlaps).toEqual([]);
    expect(out.owner[0]![0]).toBe('a');

    const overlapping = composeMotifPlacements(base, [
      { id: 'left', col: 1, row: 0, cells: [[2, 2]] },
      { id: 'right', col: 2, row: 0, cells: [[3, 3]] },
    ]);
    expect(overlapping.cells[0]![2]).toBe(3); // later placement wins
    expect(overlapping.overlaps).toEqual([{ a: 'left', b: 'right', count: 1 }]);
  });

  test('rounds to nearest multiple and computes crown decrease schedule', () => {
    expect(nearestMultiple(109.2, 8)).toBe(112);
    expect(nearestMultiple(101, 8)).toBe(104);
    expect(nearestMultiple(8, 8)).toBe(8);
    expect(ribStitchMultiple('2x2')).toBe(4);
    expect(ribStitchMultiple('3x2')).toBe(5);

    // 112 st ÷ 8 wedges = 14 st/wedge → 13 decrease rounds every other round = 25 rounds.
    expect(crownDecreaseSchedule(112, 8)).toEqual({ decreaseRounds: 13, totalRounds: 25 });
    // More wedges need fewer rounds.
    expect(crownDecreaseSchedule(108, 12)).toEqual({ decreaseRounds: 8, totalRounds: 15 });
  });

  test('measures circular float length per color', () => {
    expect(longestFloatInRow([0, 0, 1, 1, 1, 0], 0)).toBe(3);
    expect(longestFloatInRow([0, 0, 1, 1, 1, 0], 1)).toBe(3); // wrap-around run across the round join
    expect(longestFloatInRow([0, 0, 0], 2)).toBe(0); // color unused in row
  });
});
