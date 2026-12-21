import { describe, expect, test } from 'bun:test';
import {
  createChartDoc,
  defaultProgress,
  generateInstructions,
  renderChartOfflineHTML,
  type ChartProgress,
} from '../src/index.ts';

function extractPayload(html: string): any {
  const match = /<script type="application\/json" id="stitchgrid-data">([\s\S]*?)<\/script>/.exec(html);
  if (!match) throw new Error('missing offline payload script');
  return JSON.parse(match[1]!);
}

function extractInlineScript(html: string): string {
  const scripts = [...html.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/g)].filter(
    (match) => !match[0].includes('type="application/json"'),
  );
  if (!scripts.length) throw new Error('missing inline app script');
  return scripts[scripts.length - 1]![1]!;
}

describe('offline chart HTML', () => {
  test('embeds the chart, instructions and an interactive offline app with no external dependencies', () => {
    const doc = createChartDoc({
      id: 'offline-test',
      title: 'Offline Fox & Friends',
      craft: 'cross-stitch',
      width: 4,
      height: 3,
      rows: ['R..R', 'RBBR', '.RR.'],
    });
    const html = renderChartOfflineHTML(doc);

    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>Offline Fox &amp; Friends — StitchGrid offline</title>');
    expect(html).not.toContain('<script src=');
    expect(html).not.toContain('<link ');
    expect(html).not.toContain('fetch(');
    expect(html).not.toContain('XMLHttpRequest');
    expect(html).not.toContain('http://');
    expect(html).not.toContain('https://');

    const payload = extractPayload(html);
    expect(payload.chart.id).toBe('offline-test');
    expect(payload.chart.cells).toEqual(doc.cells);
    expect(payload.chart.palette).toEqual(doc.palette);
    expect(payload.instructions).toEqual(generateInstructions(doc));
    expect(payload.instructions.totalStitches).toBe(8);
    expect(payload.instructions.colors).toHaveLength(2);

    // The inline application script must at least parse cleanly as JavaScript.
    expect(() => new Function(extractInlineScript(html))).not.toThrow();
  });

  test('escapes user-controlled titles and payloads safely', () => {
    const title = '</script><script>alert("xss")</script>';
    const doc = createChartDoc({
      id: 'unsafe-title',
      title,
      craft: 'pixel',
      width: 2,
      height: 2,
      rows: ['R.', '.R'],
    });
    const html = renderChartOfflineHTML(doc);

    // Only the two real closing script tags (payload + app) should exist.
    expect(html.match(/<\/script>/g)?.length).toBe(2);
    expect(html).not.toContain('</script><script>alert');
    expect(html).toContain('&lt;/script&gt;&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
    expect(extractPayload(html).chart.title).toBe(title);
  });

  test('embeds optional initial make progress for continuing offline', () => {
    const doc = createChartDoc({
      id: 'progress-test',
      title: 'Progress',
      craft: 'pixel',
      width: 4,
      height: 3,
      rows: ['R...', '.RR.', '...R'],
    });
    const initialProgress: ChartProgress = {
      ...defaultProgress(),
      direction: 'column',
      cursor: 2,
      start: 'end',
      dim: 'done',
      brightness: 0.6,
      done: ['1,1', '2,2'],
    };
    const html = renderChartOfflineHTML(doc, { initialProgress });
    expect(extractPayload(html).initialProgress).toEqual(initialProgress);

    const noProgress = extractPayload(renderChartOfflineHTML(doc));
    expect(noProgress.initialProgress).toBeUndefined();
  });

  test('includes stitch-aware written instructions for knitting charts', () => {
    const doc = createChartDoc({
      id: 'knit-offline',
      title: 'Knit offline',
      craft: 'knitting',
      width: 3,
      height: 2,
      rows: ['KPK', 'KPK'],
    });
    const payload = extractPayload(renderChartOfflineHTML(doc));
    expect(payload.instructions.stitchAware).toBe(true);
    expect(payload.instructions.rows[0].text).toContain('k');
    expect(payload.instructions.colors[0].stitch.code).toBe('k');
  });
});
