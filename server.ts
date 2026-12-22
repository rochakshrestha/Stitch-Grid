import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createApi } from './apps/api/src/app.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === 'production';

async function loadVite(webRoot: string): Promise<typeof import('vite')> {
  const localViteEntry = resolve(webRoot, 'node_modules/vite/dist/node/index.js');
  if (existsSync(localViteEntry)) {
    return (await import(pathToFileURL(localViteEntry).href)) as typeof import('vite');
  }
  return await import('vite');
}

async function start() {
  const { app, webDist } = createApi({ serveWeb: false });
  const webRoot = resolve(__dirname, 'apps/web');
  let closeVite: (() => Promise<void>) | undefined;

  if (isProd && existsSync(join(webDist, 'index.html'))) {
    app.use(express.static(webDist));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(join(webDist, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await loadVite(webRoot);
    const vite = await createViteServer({
      root: webRoot,
      configFile: resolve(webRoot, 'vite.config.ts'),
      appType: 'custom',
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: false,
      },
    });
    closeVite = () => vite.close();
    app.use(vite.middlewares);

    app.get('/{*splat}', async (req, res, next) => {
      try {
        const url = req.originalUrl;
        const template = readFileSync(resolve(webRoot, 'index.html'), 'utf-8');
        const html = await vite.transformIndexHtml(url, template);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  }

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`StitchGrid running on http://0.0.0.0:${port} (${isProd ? 'production' : 'dev'})`);
  });

  const shutdown = () => {
    server.close(() => {
      void (closeVite ? closeVite().finally(() => process.exit(0)) : process.exit(0));
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  console.error('Failed to start StitchGrid server:', err);
  process.exit(1);
});
