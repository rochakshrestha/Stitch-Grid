import { describe, expect, test } from 'bun:test';
import { createChartDoc } from '../src/chart.ts';
import { detectParts, type RgbaImage } from '../src/import.ts';
import { projectBounds, projectStats, renderProjectSVG, type ProjectDoc } from '../src/project.ts';
import { renderProjectPNG } from '../src/render.ts';

function makeTwoBandMockup(): RgbaImage {
  const w = 190;
  const h = 130;
  const data = new Uint8ClampedArray(w * h * 4);
  const set = (x: number, y: number, r: number, g: number, b: number) => {
    const i = (y * w + x) * 4;
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) set(x, y, 255, 255, 255);
  // Cap-like band: 16 × 6 cells at 10 px.
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 16; c++) {
      const [cr, cg, cb] = (r + c) % 2 ? [70, 40, 20] : [180, 130, 90];
      for (let dy = 0; dy < 10; dy++) for (let dx = 0; dx < 10; dx++) set(10 + c * 10 + dx, 10 + r * 10 + dy, cr, cg, cb);
    }
  }
  // Cuff-like band: 32 × 9 cells at 5 px (different gauge).
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 32; c++) {
      const [cr, cg, cb] = (r + c) % 2 ? [30, 80, 160] : [220, 200, 150];
      for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) set(10 + c * 5 + dx, 75 + r * 5 + dy, cr, cg, cb);
    }
  }
  return { width: w, height: h, data };
}

describe('detectParts', () => {
  test('proposes separate parts for horizontal bands with different cell gauges', () => {
    const parts = detectParts(makeTwoBandMockup());
    expect(parts).toHaveLength(2);
    expect(parts[0]!.crop).toEqual({ x: 10, y: 10, width: 160, height: 60 });
    expect(parts[0]!.grid.cols).toBe(16);
    expect(parts[0]!.grid.rows).toBe(6);
    expect(parts[0]!.grid.cellWidth).toBeCloseTo(10, 1);
    expect(parts[0]!.grid.cellHeight).toBeCloseTo(10, 1);
    expect(parts[1]!.crop).toEqual({ x: 10, y: 75, width: 160, height: 45 });
    expect(parts[1]!.grid.cols).toBe(32);
    expect(parts[1]!.grid.rows).toBe(9);
    expect(parts[1]!.grid.cellWidth).toBeCloseTo(5, 1);
    expect(parts[1]!.grid.cellHeight).toBeCloseTo(5, 1);
    expect(parts[0]!.confidence).toBeGreaterThan(0.5);
    expect(parts[1]!.confidence).toBeGreaterThan(0.5);
  });

  test('returns an empty list for tiny images', () => {
    expect(detectParts({ width: 4, height: 4, data: new Uint8ClampedArray(64) })).toEqual([]);
  });

  test('proposes parts for subtle-pitch and half-cell-offset cuff bands without false-splitting uniform grids', () => {
    const w = 240;
    const h = 360;
    const fillBeanie = (shiftedCuff: boolean): RgbaImage => {
      const data = new Uint8ClampedArray(w * h * 4);
      const fillRect = (x0: number, y0: number, rw: number, rh: number, r: number, g: number, b: number) => {
        for (let y = Math.max(0, y0); y < Math.min(h, y0 + rh); y++) {
          for (let x = Math.max(0, x0); x < Math.min(w, x0 + rw); x++) {
            const i = (y * w + x) * 4;
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
            data[i + 3] = 255;
          }
        }
      };
      fillRect(0, 0, w, h, 255, 255, 255);
      // Body: rows 0..19 (20 rows) at 12 px pitch
      for (let r = 0; r < 20; r++) {
        for (let c = 0; c < 18; c++) {
          const x = 12 + c * 12;
          const y = 12 + r * 12;
          const fill = (r + c) % 2 === 0 ? [30, 50, 90] : [200, 210, 195];
          fillRect(x, y, 12, 12, fill[0]!, fill[1]!, fill[2]!);
          fillRect(x, y, 1, 12, 20, 20, 20);
        }
        fillRect(12, 12 + r * 12, 18 * 12, 1, 20, 20, 20);
      }
      // Cuff: 7 rows below body, same or +0.5 cell phase shift on alternating motif rows
      for (let r = 0; r < 7; r++) {
        const y = 12 + 20 * 12 + r * 12;
        const shift = shiftedCuff && r >= 2 && r <= 4 ? 6 : 0;
        for (let c = 0; c < 18; c++) {
          const x = 12 + c * 12 + shift;
          const fill = shiftedCuff
            ? (c % 2 === 0 ? [225, 110, 155] : [30, 50, 90])
            : ((r + c) % 2 === 0 ? [30, 50, 90] : [200, 210, 195]);
          fillRect(x, y, 12, 12, fill[0]!, fill[1]!, fill[2]!);
          fillRect(x, y, 1, 12, 20, 20, 20);
        }
        fillRect(12, y, 18 * 12, 1, 20, 20, 20);
      }
      return { width: w, height: h, data };
    };

    const uniformParts = detectParts(fillBeanie(false));
    expect(uniformParts.length).toBeLessThan(2);

    const shiftedParts = detectParts(fillBeanie(true));
    expect(shiftedParts).toHaveLength(2);
    expect(shiftedParts[0]!.label).toBe('Part 1');
    expect(shiftedParts[1]!.label).toBe('Part 2');
    expect(shiftedParts[1]!.crop.y).toBeGreaterThan(shiftedParts[0]!.crop.y);
  });
});

describe('projects', () => {
  function sampleProject(): ProjectDoc {
    const cap = createChartDoc({
      title: 'Cap',
      craft: 'pixel',
      width: 4,
      height: 2,
      palette: [
        { id: 'dark', name: 'Dark', hex: '#482810', symbol: 'D' },
        { id: 'tan', name: 'Tan', hex: '#b88858', symbol: 'T' },
      ],
      rows: ['DTDT', 'TDTD'],
    });
    const cuff = createChartDoc({
      title: 'Cuff',
      craft: 'pixel',
      width: 8,
      height: 2,
      palette: [
        { id: 'tan', name: 'Tan', hex: '#b88858', symbol: 'T' },
        { id: 'cream', name: 'Cream', hex: '#e8e0c8', symbol: 'C' },
      ],
      rows: ['TCTCTCTC', 'CTCTCTCT'],
    });
    return {
      id: 'proj-test',
      title: 'Test beanie',
      craft: 'pixel',
      sourceWidth: 80,
      sourceHeight: null,
      parts: [
        { chart: cap, label: 'Cap', x: 0, y: 0, width: 40, height: 20, order: 0 },
        { chart: cuff, label: 'Cuff', x: 0, y: 25, width: 80, height: 12, order: 1 },
      ],
    };
  }

  test('bounds and stats aggregate parts', () => {
    const project = sampleProject();
    expect(projectBounds(project)).toEqual({ width: 80, height: 37 });
    const stats = projectStats(project);
    expect(stats.partCount).toBe(2);
    expect(stats.totalStitches).toBe(8 + 16);
    expect(stats.colorsUsed).toBe(3);
    expect(stats.parts.map((p) => p.label)).toEqual(['Cap', 'Cuff']);
    expect(stats.parts[0]!.cellWidth).toBe(10);
    expect(stats.parts[1]!.cellHeight).toBe(6);
  });

  test('renders composite SVG and PNG at true physical scale', () => {
    const project = sampleProject();
    const svg = renderProjectSVG(project, { width: 160 });
    expect(svg).toContain('viewBox="0 0 80 37"');
    expect(svg).toContain('width="160"');
    expect(svg).toContain('data-part="' + project.parts[0]!.chart.id + '"');
    expect(svg).toContain('data-label="Cuff"');
    expect(svg).toContain('fill="#482810"');
    // Cuff cell is 10 × 6 px inside the 80 × 12 placement box.
    expect(svg).toContain('width="10" height="6"');
    expect(svg).toContain('x="0" y="25"');
    const png = renderProjectPNG(project, { width: 80 });
    expect(Array.from(png.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
