import { describe, expect, test } from 'bun:test';
import { applyOps, computeStats, convertGenericImage, createChartDoc, type RgbaImage } from '../src/index.ts';

describe('perceptual palette ordering', () => {
  test('paletteReorder remaps layer cells and stats', () => {
    const doc = createChartDoc({
      craft: 'pixel',
      width: 3,
      height: 1,
      palette: [
        { id: 'a', name: 'A', hex: '#ff0000' },
        { id: 'b', name: 'B', hex: '#00ff00' },
        { id: 'c', name: 'C', hex: '#0000ff' },
      ],
      cells: [[0, 1, 2]],
    });
    const next = applyOps(doc, [{ type: 'paletteReorder', id: 'a', toIndex: 2 }]);
    expect(next.palette.map((c) => c.id)).toEqual(['b', 'c', 'a']);
    expect(next.cells).toEqual([[2, 0, 1]]);
    const stats = computeStats(next);
    expect(stats.palette.map((c) => [c.id, c.count])).toEqual([
      ['b', 1],
      ['c', 1],
      ['a', 1],
    ]);
  });
});

function gradientImage(width: number, height: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = Math.round((x / Math.max(1, width - 1)) * 255);
      data[i + 1] = Math.round((y / Math.max(1, height - 1)) * 255);
      data[i + 2] = Math.round(((x + y) / Math.max(1, width + height - 2)) * 255);
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

describe('image-q dithering', () => {
  const palette = [
    { id: 'black', name: 'Black', hex: '#111111' },
    { id: 'mid', name: 'Mid', hex: '#888888' },
    { id: 'white', name: 'White', hex: '#eeeeee' },
  ];

  for (const dither of ['none', 'floyd-steinberg', 'atkinson', 'sierra', 'bayer'] as const) {
    test(`convertGenericImage supports ${dither}`, () => {
      const analysis = convertGenericImage(gradientImage(24, 12), {
        targetWidth: 12,
        targetHeight: 6,
        palette,
        background: 'none',
        dither,
      });
      expect(analysis.width).toBe(12);
      expect(analysis.height).toBe(6);
      expect(analysis.cells).toHaveLength(6);
      expect(analysis.cells.every((row) => row.length === 12)).toBe(true);
      expect(analysis.stats.filledCells).toBe(72);
      expect(analysis.stats.colorsUsed).toBeGreaterThan(0);
      expect(analysis.stats.colorsUsed).toBeLessThanOrEqual(palette.length);
      for (const row of analysis.cells) {
        for (const v of row) expect(v).toBeGreaterThanOrEqual(0);
      }
    });
  }
  test('mask-aware dithering keeps transparent cells empty', () => {
    const width = 12;
    const height = 6;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        if (x < width / 2) continue;
        data[i] = Math.round(((x - width / 2) / (width / 2 - 1)) * 255);
        data[i + 1] = 128;
        data[i + 2] = 64;
        data[i + 3] = 255;
      }
    }
    const analysis = convertGenericImage(
      { width, height, data },
      { targetWidth: width, targetHeight: height, palette, background: 'none', dither: 'floyd-steinberg' },
    );
    for (const row of analysis.cells) {
      expect(row.slice(0, width / 2).every((v) => v === -1)).toBe(true);
      expect(row.slice(width / 2).every((v) => v >= 0)).toBe(true);
    }
  });

});
