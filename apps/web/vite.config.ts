import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [tanstackRouter({ target: 'react', autoCodeSplitting: true }), react(), tailwindcss()],
  resolve: {
    alias: { '@': resolve(import.meta.dirname, 'src') },
    dedupe: ['react', 'react-dom'],
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react/jsx-dev-runtime',
      '@tanstack/react-form',
      '@tanstack/react-hotkeys',
      '@tanstack/react-query',
      '@tanstack/react-router',
      'lucide-react',
    ],
  },
  define: {
    __MCP_ENTRY__: JSON.stringify(resolve(import.meta.dirname, '../mcp/src/index.ts')),
  },
  build: {
    // Keep hashed chunks from previous builds so already-open tabs can still lazy-load them.
    emptyOutDir: false,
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
