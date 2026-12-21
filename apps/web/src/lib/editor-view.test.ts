import { describe, expect, test } from 'bun:test';
import { numberIndexesForMode } from './editor-view';

describe('numberIndexesForMode', () => {
  test('picks printed multiples from the working edge (right/bottom)', () => {
    // 22 cells: printed labels are 22..1 left-to-right, so multiples of 5 are 20,15,10,5.
    expect(numberIndexesForMode(22, 'every5', 20)).toEqual([3, 8, 13, 18]);
    expect(numberIndexesForMode(12, 'every5', 20, 5)).toEqual([2, 7, 12]);
    expect(numberIndexesForMode(12, 'all', 20)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(numberIndexesForMode(12, 'every10', 20)).toEqual([3]);
  });
});
