import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import { resolve } from 'node:path';
import { pwaServiceWorkerPlugin } from './pwa/vite-plugin-pwa-sw.ts';

export default defineConfig({
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    pwaServiceWorkerPlugin({
      templatePath: resolve(import.meta.dirname, 'pwa/sw-template.js'),
      manifestPath: resolve(import.meta.dirname, 'public/manifest.webmanifest'),
    }),
  ],
  resolve: {
    alias: { '@': resolve(import.meta.dirname, 'src') },
  },
  define: {
    __MCP_ENTRY__: JSON.stringify(resolve(import.meta.dirname, '../mcp/src/index.ts')),
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
    hmr: false,
    ws: false,
    proxy: {
      '/api': { target: 'http://127.0.0.1:3001', changeOrigin: true },
      '/docs': { target: 'http://127.0.0.1:3001', changeOrigin: true },
      '/llms.txt': { target: 'http://127.0.0.1:3001', changeOrigin: true },
      '/agent.md': { target: 'http://127.0.0.1:3001', changeOrigin: true },
    },
  },
});
