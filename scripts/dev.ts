/**
 * Runs the API (Elysia, port 3001) and the web editor (Vite, port 5173) together.
 *   bun run dev
 */
import { resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');

console.log('🧵 StitchGrid dev');
console.log('   Web editor   http://0.0.0.0:3000');
console.log('   API          http://127.0.0.1:3001/api/health');
console.log('   API docs     http://127.0.0.1:3001/docs');
console.log('   MCP server   bun run mcp  (stdio)\n');

const api = Bun.spawn(['bun', '--hot', 'apps/api/src/index.ts'], {
  cwd: root,
  stdout: 'inherit',
  stderr: 'inherit',
  env: { ...process.env, PORT: '3001', FORCE_COLOR: '1' },
});
const web = Bun.spawn(['bun', 'run', '--cwd', 'apps/web', 'dev'], {
  cwd: root,
  stdout: 'inherit',
  stderr: 'inherit',
  env: { ...process.env, PORT: '3000', FORCE_COLOR: '1' },
});

function shutdown() {
  try {
    api.kill();
  } catch {}
  try {
    web.kill();
  } catch {}
}
process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});

const code = await Promise.race([api.exited, web.exited]);
shutdown();
process.exit(code ?? 0);
