import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

const VERSION_TOKEN = '__STITCHGRID_SW_VERSION__';
const PRECACHE_TOKEN = '__STITCHGRID_PRECACHE__';

interface WebManifestIcon {
  src?: string;
}

interface WebManifest {
  icons?: WebManifestIcon[];
  shortcuts?: Array<{ icons?: WebManifestIcon[] }>;
}

function manifestIconUrls(manifest: WebManifest): string[] {
  const urls = new Set<string>();
  for (const icon of manifest.icons ?? []) {
    if (icon.src?.startsWith('/')) urls.add(icon.src);
  }
  for (const shortcut of manifest.shortcuts ?? []) {
    for (const icon of shortcut.icons ?? []) {
      if (icon.src?.startsWith('/')) urls.add(icon.src);
    }
  }
  return Array.from(urls);
}

/**
 * Emits /sw.js after the web bundle is known, with a deterministic cache version
 * and a complete list of build assets to precache.
 */
export function pwaServiceWorkerPlugin(options: { templatePath: string; manifestPath: string }): Plugin {
  const templatePath = resolve(options.templatePath);
  const manifestPath = resolve(options.manifestPath);

  return {
    name: 'stitchgrid-pwa-service-worker',
    apply: 'build',
    enforce: 'post',
    generateBundle(_outputOptions, bundle) {
      const template = readFileSync(templatePath, 'utf8');
      if (!template.includes(VERSION_TOKEN) || !template.includes(PRECACHE_TOKEN)) {
        throw new Error('Service worker template is missing its build placeholders.');
      }

      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as WebManifest;
      const precache = new Set<string>([
        '/',
        '/favicon.svg',
        '/manifest.webmanifest',
        ...manifestIconUrls(manifest),
      ]);

      for (const fileName of Object.keys(bundle)) {
        if (fileName === 'index.html' || fileName.endsWith('.map')) continue;
        precache.add(`/${fileName.replace(/\\/g, '/')}`);
      }

      const precacheUrls = Array.from(precache).sort();
      const version = createHash('sha256')
        .update(template)
        .update(JSON.stringify(precacheUrls))
        .digest('hex')
        .slice(0, 12);
      const source = template
        .replaceAll(VERSION_TOKEN, version)
        .replaceAll(PRECACHE_TOKEN, JSON.stringify(precacheUrls, null, 2));

      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}
