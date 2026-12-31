import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApi, type Api } from '../src/app.ts';

let api: Api;
let webDist = '';

beforeAll(() => {
  webDist = mkdtempSync(join(tmpdir(), 'stitchgrid-pwa-'));
  mkdirSync(join(webDist, 'icons'), { recursive: true });
  writeFileSync(join(webDist, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
  writeFileSync(join(webDist, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(
    join(webDist, 'manifest.webmanifest'),
    JSON.stringify({
      name: 'StitchGrid — Pattern Studio',
      short_name: 'StitchGrid',
      display: 'standalone',
      start_url: '/',
      icons: [
        { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
    }),
  );
  writeFileSync(join(webDist, 'sw.js'), "self.addEventListener('fetch', () => {});");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  writeFileSync(join(webDist, 'icons', 'icon-192.png'), png);
  writeFileSync(join(webDist, 'icons', 'icon-512.png'), png);
  writeFileSync(join(webDist, 'icons', 'apple-touch-icon.png'), png);
  writeFileSync(join(webDist, 'icons', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');

  api = createApi({ dbPath: ':memory:', webDist });
});

afterAll(() => {
  api.sqlite.close();
  rmSync(webDist, { recursive: true, force: true });
});

function get(path: string) {
  return api.app.handle(new Request(`http://localhost${path}`));
}

describe('PWA static assets', () => {
  test('serves the web manifest without auth and with the right content type', async () => {
    const res = await get('/manifest.webmanifest');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/manifest+json');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    const manifest = (await res.json()) as { name: string; display: string; icons: Array<{ src: string }> };
    expect(manifest.name).toContain('StitchGrid');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.map((icon) => icon.src)).toEqual(['/icons/icon-192.png', '/icons/icon-512.png']);
  });

  test('serves the service worker at the root scope with no-cache headers', async () => {
    const res = await get('/sw.js');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/javascript');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(res.headers.get('service-worker-allowed')).toBe('/');
    expect(await res.text()).toContain("addEventListener('fetch'");
  });

  test('serves PWA icons with image content types and rejects missing or unsafe names', async () => {
    const png = await get('/icons/icon-192.png');
    expect(png.status).toBe(200);
    expect(png.headers.get('content-type')).toBe('image/png');
    expect(png.headers.get('cache-control')).toContain('max-age=');
    expect(new Uint8Array(await png.arrayBuffer()).slice(0, 4)).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]));

    const apple = await get('/icons/apple-touch-icon.png');
    expect(apple.status).toBe(200);

    const svg = await get('/icons/icon.svg');
    expect(svg.status).toBe(200);
    expect(svg.headers.get('content-type')).toBe('image/svg+xml');

    expect((await get('/icons/missing.png')).status).toBe(404);
    expect((await get('/icons/not-an-icon.txt')).status).toBe(404);
    expect((await get('/icons/..%2Fsw.js')).status).toBe(404);
  });

  test('keeps serving the SPA shell alongside the PWA files', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(await res.text()).toContain('<div id="root"></div>');
  });
});
