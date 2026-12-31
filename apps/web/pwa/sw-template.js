/*
 * StitchGrid service worker template.
 *
 * The build plugin replaces the two placeholder tokens below with a content hash
 * and the exact list of emitted assets, then writes /sw.js. Only same-origin GET
 * app-shell/static requests are handled here — API calls and docs bypass the
 * worker so authenticated data is never cached or served stale.
 */
const SW_VERSION = '__STITCHGRID_SW_VERSION__';
const PRECACHE_URLS = __STITCHGRID_PRECACHE__;
const SHELL_CACHE = `stitchgrid-shell-${SW_VERSION}`;
const APP_SHELL_URL = '/';

const BYPASS_PATHS = new Set(['/api', '/docs', '/mcp', '/llms.txt', '/agent.md', '/sw.js']);
const BYPASS_PREFIXES = ['/api/', '/docs/', '/mcp/'];

const OFFLINE_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>StitchGrid is offline</title>
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f3ecdd; color: #1d2b2f; font: 16px/1.5 ui-sans-serif, system-ui, sans-serif; }
      main { max-width: 28rem; margin: 1.5rem; padding: 2rem; text-align: center; background: #fffcf5; border: 1px solid #e4dac6; border-radius: 1rem; }
      h1 { margin: 0 0 0.5rem; font: 600 1.75rem/1.2 Georgia, serif; }
      p { margin: 0 0 1.25rem; color: #5d7075; }
      a { display: inline-block; padding: 0.65rem 1rem; border-radius: 0.75rem; background: #1d2b2f; color: #fffcf5; font-weight: 600; text-decoration: none; }
    </style>
  </head>
  <body>
    <main>
      <h1>StitchGrid is offline</h1>
      <p>Reconnect to the internet, then try again to reopen your studio.</p>
      <a href="/">Try again</a>
    </main>
  </body>
</html>`;

function isBypassedPath(pathname) {
  return BYPASS_PATHS.has(pathname) || BYPASS_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function getShellCache() {
  return caches.open(SHELL_CACHE);
}

self.addEventListener('install', (event) => {
  // No skipWaiting(): a new worker activates once all app windows close, so an
  // open tab never loses lazy chunks that belonged to the previous shell.
  event.waitUntil(
    getShellCache().then((cache) =>
      cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' }))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('stitchgrid-shell-') && key !== SHELL_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.status < 500) return response;
    const cached = await getShellCache().then((cache) => cache.match(APP_SHELL_URL));
    return cached || response;
  } catch {
    const cached = await getShellCache().then((cache) => cache.match(APP_SHELL_URL));
    if (cached) return cached;
    return new Response(OFFLINE_HTML, {
      status: 503,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
}

async function handleStaticAsset(request) {
  const cache = await getShellCache();
  const cached = await cache.match(request);
  if (cached) return cached;
  return fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || isBypassedPath(url.pathname)) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(handleStaticAsset(request));
});
