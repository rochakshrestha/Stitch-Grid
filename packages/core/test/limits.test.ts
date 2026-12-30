import { describe, expect, test } from 'bun:test';
import {
  ChartError,
  LIMITS,
  applyOps,
  createChartDoc,
  generateInstructions,
  instructionsToMarkdown,
  parseSymbolRows,
  parseSvgGrid,
  planPages,
} from '../src/index.ts';
import { renderChartPNG } from '../src/render.ts';
import { renderProjectSVG } from '../src/project.ts';

function doc(width = 4, height = 4) {
  return createChartDoc({ id: 'limits', title: 'Limits', craft: 'pixel', width, height });
}

describe('resource limits', () => {
  test('applyOps rejects batches over LIMITS.maxOps', () => {
    const ops = Array.from({ length: LIMITS.maxOps + 1 }, () => ({ type: 'flip' as const, axis: 'horizontal' as const }));
    expect(() => applyOps(doc(), ops)).toThrow(/maximum/);
  });

  test('layerAdd stops at LIMITS.maxLayers', () => {
    let current = doc();
    for (let i = 1; i < LIMITS.maxLayers; i++) {
      current = applyOps(current, [{ type: 'layerAdd' }]);
    }
    expect(current.layers?.length).toBe(LIMITS.maxLayers);
    expect(() => applyOps(current, [{ type: 'layerAdd' }])).toThrow(/at most/);
  });

  test('planPages rejects excessive page counts', () => {
    expect(planPages(8, 6, 5, 4).totalPages).toBe(4);
    expect(() => planPages(200, 200, 1, 1)).toThrow(ChartError);
    expect(() => planPages(200, 200, 1, 1)).toThrow(/maximum/);
  });

  test('renderChartPNG rejects oversized output pixel area', () => {
    expect(() => renderChartPNG(doc(200, 200), { cellSize: 80 })).toThrow(/too large/);
  });

  test('parseSymbolRows rejects oversized grids before allocating cells', () => {
    expect(() => parseSymbolRows(Array.from({ length: LIMITS.maxSide + 1 }, () => 'R'), createChartDoc({ craft: 'pixel' }).palette)).toThrow(
      /too many rows/,
    );
    expect(() => parseSymbolRows(['R'.repeat(LIMITS.maxSide + 1)], createChartDoc({ craft: 'pixel' }).palette)).toThrow(
      /too wide/,
    );
  });

  test('parseSvgGrid rejects oversized SVG source', () => {
    const huge = `<svg><g id="Grid">${' '.repeat(5 * 1024 * 1024)}</g></svg>`;
    expect(() => parseSvgGrid(huge)).toThrow(/too large/);
  });

  test('Markdown instructions escape user-controlled text', () => {
    const chart = createChartDoc({
      title: '<script>alert(1)</script>',
      craft: 'pixel',
      width: 2,
      height: 2,
      palette: [{ name: '<b>Red</b>|x', hex: '#ff0000', symbol: 'R' }],
      pattern: { notes: 'note [link](https://example.com)' },
      rows: ['R.', 'RR'],
    });
    const md = instructionsToMarkdown(generateInstructions(chart));
    expect(md).not.toContain('<script>');
    expect(md).toContain('&lt;script&gt;');
    expect(md).toContain('&lt;b&gt;Red&lt;/b&gt;\\|x');
    expect((md.match(/```/g) ?? []).length).toBe(2);
  });

  test('renderProjectSVG rejects extreme output dimensions', () => {
    const chart = doc(1, 1);
    const project = {
      id: 'p',
      title: 'Tall',
      craft: 'pixel' as const,
      sourceWidth: 1,
      sourceHeight: 1_000_000,
      parts: [
        {
          chart,
          label: 'Part',
          x: 0,
          y: 0,
          width: 1,
          height: 1_000_000,
          order: 0,
        },
      ],
    };
    expect(() => renderProjectSVG(project, { width: 16 })).toThrow(/too large/);
  });
});
